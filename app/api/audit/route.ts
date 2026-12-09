import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import sql from '@/lib/db';
import { getMonthlyLimit, getNextTier, getExtraAuditPrice, TIER_LABELS, TIER_PRICES, TRIAL_DAYS, SINGLE_REPORT_PRICE } from '@/lib/tiers';
import { SYSTEM_DIRECTIVES, COMPLIANCE_RULES } from '@/lib/icm';
import { majorityFindings, type Finding } from '@/lib/consensus';
import { detectDocType } from '@/lib/docType';

// Three model runs (one, then two in parallel) can take a few minutes on long documents.
export const maxDuration = 300;
import Anthropic from '@anthropic-ai/sdk';

// Polyfill DOMMatrix for pdf-parse/pdfjs-dist in serverless Node.js
if (typeof (globalThis as any).DOMMatrix === 'undefined') {
  (globalThis as any).DOMMatrix = class DOMMatrix {
    constructor() {}
  };
}

// ── Text extraction helpers ──────────────────────────────────────────────────

async function extractText(buffer: Buffer, filename: string): Promise<string> {
  const ext = filename.split('.').pop()?.toLowerCase();

  if (ext === 'txt') {
    return buffer.toString('utf-8');
  }

  if (ext === 'pdf') {
    const { extractText: unpdfExtract } = await import('unpdf');
    const uint8 = new Uint8Array(buffer);
    const { text } = await unpdfExtract(uint8);
    return Array.isArray(text) ? text.join('\n') : text;
  }

  if (ext === 'docx') {
    const mammoth = await import('mammoth');
    const result = await mammoth.extractRawText({ buffer });
    return result.value;
  }

  throw new Error('Unsupported file type: .' + ext);
}

// ── Audit handler ────────────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ success: false, error: 'Unauthorized.' }, { status: 401 });
  }

  // Fetch fresh user record for tier info
  const userId = session.user.id as string;
  const rows = await sql`SELECT tier, created_at, audit_credits FROM users WHERE id = ${userId}`;
  const user = rows[0] as any;
  const tier = user?.tier ?? 'foundation';
  const limit = getMonthlyLimit(tier);

  // Count audits this calendar month
  const now = new Date();
  const monthStart = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-01';

  // Trial audits count across the whole trial; paid tiers count per calendar month
  const isTrial = tier === 'trial';
  const countRows = isTrial
    ? await sql`SELECT COUNT(*) as count FROM audit_runs WHERE user_id = ${userId}`
    : await sql`
        SELECT COUNT(*) as count
        FROM audit_runs
        WHERE user_id = ${userId}
          AND created_at >= ${monthStart}
      `;
  const count = Number((countRows[0] as any).count);

  // Trial expires TRIAL_DAYS after signup
  const trialExpired = isTrial && user?.created_at &&
    Date.now() > new Date(user.created_at).getTime() + TRIAL_DAYS * 24 * 60 * 60 * 1000;

  // Enforce tier limit. Over the limit, a prepaid audit credit is used if one is available.
  const overLimit = trialExpired || (limit !== null && count >= limit);
  let usedCredit = false;
  if (overLimit) {
    const reserved = await sql`
      UPDATE users SET audit_credits = audit_credits - 1
      WHERE id = ${userId} AND audit_credits > 0
      RETURNING audit_credits
    `;
    usedCredit = reserved.length > 0;
  }

  if (overLimit && !usedCredit) {
    const nextTier = getNextTier(tier);
    let title = 'Monthly Limit Reached';
    let message = `Your ${TIER_LABELS[tier as keyof typeof TIER_LABELS]} plan includes ${limit} audits per month. You've used all ${count} this month.`;
    if (isTrial) {
      title = 'Your Free Trial Has Ended';
      message = trialExpired
        ? `Your ${TRIAL_DAYS}-day free trial has ended. Choose a plan to keep running audits.`
        : `You've used all ${limit} free trial audits. Choose a plan to keep running audits.`;
    } else if (tier === 'inactive') {
      title = 'No Active Plan';
      message = 'Your subscription is no longer active. Choose a plan to keep running audits.';
    }
    return NextResponse.json({
      success: false,
      limitReached: true,
      title,
      message,
      tier,
      tierLabel: TIER_LABELS[tier as keyof typeof TIER_LABELS],
      used: count,
      limit,
      nextTier,
      nextTierLabel: nextTier ? TIER_LABELS[nextTier] : null,
      nextTierPrice: nextTier ? TIER_PRICES[nextTier] : null,
      extraAuditPrice: isTrial || tier === 'inactive' ? null : getExtraAuditPrice(tier),
      singleReportPrice: SINGLE_REPORT_PRICE,
    }, { status: 429 });
  }

  // If a credit was reserved and the audit does not complete, give it back.
  let succeeded = false;
  try {
    // Two ways in: small files are uploaded whole (multipart); large files have
    // their text read in the browser and sent as JSON, since Vercel rejects
    // request bodies over about 4.5 MB.
    let fileName: string;
    let fileSizeKb: number;
    let documentText: string;

    if ((req.headers.get('content-type') ?? '').includes('application/json')) {
      const body = await req.json();
      fileName = String(body?.filename ?? '').slice(0, 255);
      fileSizeKb = Math.max(0, Number(body?.fileSizeKb) || 0);
      documentText = typeof body?.text === 'string' ? body.text : '';
      if (!fileName) {
        return NextResponse.json({ success: false, error: 'No file uploaded.' }, { status: 400 });
      }
    } else {
      const formData = await req.formData();
      const file = formData.get('file') as File | null;

      if (!file) {
        return NextResponse.json({ success: false, error: 'No file uploaded.' }, { status: 400 });
      }

      // Extract text from uploaded file
      const buffer = Buffer.from(await file.arrayBuffer());
      fileName = file.name;
      fileSizeKb = Math.round(file.size / 1024 * 10) / 10;
      documentText = await extractText(buffer, file.name);
    }

    if (documentText.trim().length < 200) {
      return NextResponse.json({
        success: false,
        error: 'We could not read enough text in this file to audit it. If it is a scanned PDF (an image of pages), please upload a text-based version. This attempt was not counted.',
      }, { status: 400 });
    }

    // Keep the document within what the model can read in one pass
    // (about 150,000 tokens of text, roughly 300+ pages).
    const MAX_CHARS = 600_000;
    if (documentText.length > MAX_CHARS) {
      return NextResponse.json({
        success: false,
        error: 'This document is too long to audit in one pass. Please split it into smaller parts (for example, the brochure and the brochure supplements separately) and audit each. This attempt was not counted.',
      }, { status: 400 });
    }

    // Assemble ICM prompt
    const systemPrompt = [
      SYSTEM_DIRECTIVES,
      COMPLIANCE_RULES,
      '',
      'RESPONSE FORMAT INSTRUCTIONS:',
      'You must respond with valid JSON only — no markdown, no explanation outside the JSON.',
      'Return a JSON object with this exact structure:',
      '{',
      '  "status": "Audit Complete",',
      '  "findings": [',
      '    {',
      '      "rule_id": "<RULE_ID>",',
      '      "basis": "MISSING | CONFLICT | UNCLEAR | SATISFIED",',
      '      "clause_found": "<exact quoted text from the document>",',
      '      "variance": "<explanation of the finding and what to review>",',
      '      "severity": "HIGH | MED | LOW"',
      '    }',
      '  ]',
      '}',
      'basis: MISSING = an element the rule lists is absent; CONFLICT = two statements in the document disagree; UNCLEAR = the text can reasonably be read two different ways by a client; SATISFIED = the element is present and adequate, or the difference is intentional or harmless. Two different fee types or products with different figures, or a range described as "approximately", are not a conflict: basis SATISFIED. If you are tempted to write "appears present", "appears consistent", "appropriately", "not necessarily inconsistent" or "confirm this is adequate", the basis is SATISFIED.',
      'Judge only against the elements each rule lists. Never ask for disclosures, examples, tables or figures the rule does not list.',
      'If there are no findings, return an empty findings array.',
    ].join('\n');

    // Document type is decided in code from the title page, so near-identical
    // documents are always checked against the same rule groups.
    const docType = detectDocType(documentText);
    const userPrompt =
      'DOCUMENT TYPE (set by Arayus from the title page; do not re-classify): ' + docType.label + '. ' +
      'Apply only these rule groups: ' + docType.ruleGroups.join(', ') + '. Do not apply any other rule group' +
      (docType.ruleGroups.includes('SUPP') ? '; apply SUPP rules only to brochure supplements actually contained in the document' : '') +
      '.\n\n' +
      'Analyze the following document text against the active compliance rules. ' +
      'Report every item that is MISSING, CONFLICT or UNCLEAR under the rules that apply to this document type. Return only the JSON object described.\n\n' +
      documentText;

    // Call Claude three times and keep only the findings at least two runs agree on.
    // Run 1 writes the document to the prompt cache; runs 2 and 3 then read it from
    // the cache in parallel, so the wait is about two calls, not three.
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

    // Drops items the model itself classed as satisfied, and items whose own
    // explanation concedes there is no problem (filler)
    const CONCEDES = /no actual (conflict|inconsistency|issue)|no (conflict|inconsistency|issue) (was |is )?found|appears (to be )?(compliant|adequate|sufficient)|(may|appears to|which may) satisf(y|ies) the requirement|requirement (appears to be|is) (met|satisfied)/i;

    const runAudit = async (): Promise<Finding[]> => {
      const message = await client.messages.create({
        model: 'claude-opus-4-5',
        max_tokens: 4096,
        temperature: 0.5,
        system: systemPrompt,
        messages: [{
          role: 'user',
          content: [{ type: 'text', text: userPrompt, cache_control: { type: 'ephemeral' } }],
        }],
      });
      let raw = ((message.content[0] as { text?: string }).text ?? '').trim();
      const fence = '\x60\x60\x60';
      if (raw.startsWith(fence)) {
        raw = raw.replace(/^\x60{3}[a-z]*\n?/, '').replace(/\x60{3}$/, '').trim();
      }
      const parsed = JSON.parse(raw);
      return (Array.isArray(parsed?.findings) ? parsed.findings : []).filter(
        (f: Finding) =>
          String(f.basis ?? '').toUpperCase() !== 'SATISFIED' && !CONCEDES.test(String(f.variance ?? ''))
      );
    };

    const first = await runAudit().catch((err) => { console.error('Audit run 1 failed', err); return null; });
    const rest = await Promise.all([
      runAudit().catch((err) => { console.error('Audit run 2 failed', err); return null; }),
      runAudit().catch((err) => { console.error('Audit run 3 failed', err); return null; }),
    ]);
    const runs = [first, ...rest].filter((r): r is Finding[] => r !== null);

    if (runs.length === 0) {
      return NextResponse.json({ success: false, error: 'Failed to parse audit response.' }, { status: 500 });
    }

    // With one usable run there is nothing to vote on; otherwise require two runs to agree.
    const findings: Finding[] = runs.length === 1 ? runs[0] : majorityFindings(runs, 2);
    const auditData: { status: string; findings: Finding[] } = { status: 'Audit Complete', findings };
    const high = findings.filter((f: any) => f.severity === 'HIGH').length;
    const med  = findings.filter((f: any) => f.severity === 'MED').length;
    const low  = findings.filter((f: any) => f.severity === 'LOW').length;

    await sql`
      INSERT INTO audit_runs
        (user_id, filename, file_size_kb, finding_count, high_count, med_count, low_count, findings_json)
      VALUES (
        ${userId},
        ${fileName},
        ${fileSizeKb},
        ${findings.length},
        ${high}, ${med}, ${low},
        ${JSON.stringify(findings)}
      )
    `;

    succeeded = true;
    const creditRows = await sql`SELECT audit_credits FROM users WHERE id = ${userId}`;
    return NextResponse.json({
      success: true,
      ...auditData,
      usage: {
        used: count + 1, limit, tier,
        tierLabel: TIER_LABELS[tier as keyof typeof TIER_LABELS],
        usedCredit,
        credits: Number((creditRows[0] as any)?.audit_credits ?? 0),
      },
    });

  } catch (error: any) {
    console.error('Audit Error:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Audit failed.' },
      { status: 500 }
    );
  } finally {
    if (usedCredit && !succeeded) {
      await sql`UPDATE users SET audit_credits = audit_credits + 1 WHERE id = ${userId}`;
    }
  }
}
