// Decides the document type from the title page, in code, before the model
// reads the document. Left to the model, near-identical brochures were
// sometimes classified differently and checked against different rules.

export type DocType = 'ADV_FIRM' | 'ADV_WRAP' | 'ADV_SUPP' | 'CRS' | 'FUND' | 'OTHER';

export type DocTypeResult = {
  type: DocType;
  label: string;
  ruleGroups: string[];
};

const LABELS: Record<DocType, string> = {
  ADV_FIRM: 'Form ADV Part 2A firm brochure',
  ADV_WRAP: 'Form ADV Part 2A Appendix 1 wrap fee program brochure',
  ADV_SUPP: 'Form ADV Part 2B brochure supplement',
  CRS: 'Form CRS relationship summary',
  FUND: 'Fund prospectus or offering document',
  OTHER: 'Other document (treat as adviser marketing material if it promotes advisory services)',
};

const GROUPS: Record<DocType, string[]> = {
  ADV_FIRM: ['GEN', 'ADV'],
  ADV_WRAP: ['GEN', 'WRAP'],
  ADV_SUPP: ['GEN', 'SUPP'],
  CRS: ['GEN', 'CRS'],
  FUND: ['GEN', 'FUND'],
  OTHER: ['GEN', 'MKT'],
};

export function detectDocType(text: string): DocTypeResult {
  const head = text.slice(0, 6000).toLowerCase().replace(/\s+/g, ' ');
  const has = (re: RegExp) => re.test(head);

  let type: DocType;
  if (has(/appendix 1|wrap fee program brochure/)) type = 'ADV_WRAP';
  else if (has(/form crs|relationship summary/) && !has(/part 2a/)) type = 'CRS';
  else if (has(/part 2a|firm brochure|disclosure brochure|item 6:? ?performance[- ]based fees/)) type = 'ADV_FIRM';
  else if (has(/brochure supplement|part 2b/)) type = 'ADV_SUPP';
  else if (has(/prospectus|statement of additional information|offering memorandum|private placement memorandum|offering circular/)) type = 'FUND';
  else type = 'OTHER';

  const ruleGroups = [...GROUPS[type]];
  // Part 2A brochures are often filed with their Part 2B supplements attached.
  if ((type === 'ADV_FIRM' || type === 'ADV_WRAP') && /brochure supplement|part 2b/i.test(text)) {
    ruleGroups.push('SUPP');
  }

  return { type, label: LABELS[type], ruleGroups };
}
