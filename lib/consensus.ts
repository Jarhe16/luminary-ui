// Majority vote across several independent audit runs of the same document.
// A finding is kept only if at least `minVotes` runs reported the same issue.
// Borderline findings (the ones that come and go between runs, and between
// near-identical documents) are dropped; solid findings stay.

export type Finding = {
  rule_id?: string;
  basis?: string;
  clause_found?: string;
  variance?: string;
  severity?: string;
};

const NOT_FOUND = /not found in document/i;

function words(s: string | undefined): Set<string> {
  return new Set(
    String(s ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9$%.]+/g, ' ')
      .split(' ')
      .map(w => w.replace(/^\.+|\.+$/g, ''))
      .filter(w => w.length > 2)
  );
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const w of a) if (b.has(w)) inter++;
  return inter / (a.size + b.size - inter);
}

function itemNumbers(s: string | undefined): Set<string> {
  return new Set([...String(s ?? '').matchAll(/\bitem\s+(\d+)/gi)].map(m => m[1]));
}

/** Do two findings from different runs describe the same issue? */
export function sameIssue(a: Finding, b: Finding): boolean {
  // Findings about entirely different Form ADV items are different issues.
  const ia = itemNumbers((a.variance ?? '') + ' ' + (a.clause_found ?? ''));
  const ib = itemNumbers((b.variance ?? '') + ' ' + (b.clause_found ?? ''));
  if (ia.size > 0 && ib.size > 0 && ![...ia].some(n => ib.has(n))) return false;

  const sameRule = (a.rule_id ?? '') === (b.rule_id ?? '');
  const aMissing = NOT_FOUND.test(a.clause_found ?? '');
  const bMissing = NOT_FOUND.test(b.clause_found ?? '');
  const variance = jaccard(words(a.variance), words(b.variance));

  // "Missing" findings have no quote to compare: same rule and a similar explanation.
  if (aMissing || bMissing) return sameRule && variance >= 0.4;

  const clause = jaccard(words(a.clause_found), words(b.clause_found));
  if (sameRule) return clause >= 0.5 || variance >= 0.3 || (clause >= 0.3 && variance >= 0.2);
  // The same issue is sometimes filed under a different rule: require the same quoted passage.
  return clause >= 0.6 && variance >= 0.2;
}

const RANK: Record<string, number> = { HIGH: 0, MED: 1, LOW: 2 };

export function majorityFindings(runs: Finding[][], minVotes: number): Finding[] {
  type Cluster = { members: { run: number; f: Finding }[] };
  const clusters: Cluster[] = [];

  runs.forEach((findings, run) => {
    for (const f of findings) {
      const home = clusters.find(
        c => !c.members.some(m => m.run === run) && c.members.some(m => sameIssue(m.f, f))
      );
      if (home) home.members.push({ run, f });
      else clusters.push({ members: [{ run, f }] });
    }
  });

  const kept: Finding[] = [];
  for (const c of clusters) {
    if (c.members.length < minVotes) continue;
    const rep = c.members[0].f;
    // Severity: the one most runs gave; on a tie, the representative's.
    const counts = new Map<string, number>();
    for (const m of c.members) {
      const s = String(m.f.severity ?? '').toUpperCase();
      counts.set(s, (counts.get(s) ?? 0) + 1);
    }
    let severity = String(rep.severity ?? '').toUpperCase();
    let best = counts.get(severity) ?? 0;
    for (const [s, n] of counts) if (n > best && s in RANK) { severity = s; best = n; }
    kept.push({ ...rep, severity });
  }

  kept.sort((a, b) => (RANK[a.severity ?? ''] ?? 3) - (RANK[b.severity ?? ''] ?? 3));
  return dedupe(kept);
}

/**
 * The same issue is sometimes filed under two rules in one report (for example
 * an AUM date mismatch under both GEN-01 and ADV-04). Two findings are the same
 * issue when they quote largely the same passage AND explain it in similar terms;
 * findings that quote the same passage for different problems are kept apart.
 * Input is sorted by severity, so the more severe copy is the one kept.
 */
export function isDuplicate(a: Finding, b: Finding): boolean {
  if (NOT_FOUND.test(a.clause_found ?? '') || NOT_FOUND.test(b.clause_found ?? '')) return false;
  return jaccard(words(a.clause_found), words(b.clause_found)) >= 0.6 &&
    jaccard(words(a.variance), words(b.variance)) >= 0.25;
}

function dedupe(findings: Finding[]): Finding[] {
  const out: Finding[] = [];
  for (const f of findings) if (!out.some(k => isDuplicate(k, f))) out.push(f);
  return out;
}
