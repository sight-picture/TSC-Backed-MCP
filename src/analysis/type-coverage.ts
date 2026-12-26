export type TypeSite = {
  kind: 'variable' | 'parameter' | 'property' | 'return';
  name: string | null;
  classification: 'explicit' | 'inferred' | null;
  start: number;
  length: number;
};

export function typeCoverage<T extends TypeSite>(sites: T[]) {
  let explicitAny = 0;
  let inferredAny = 0;
  const hits = [];
  for (const site of sites) {
    if (!site.classification) continue;
    if (site.classification === 'explicit') explicitAny++;
    else inferredAny++;
    hits.push({ ...site, classification: site.classification });
  }
  const total = sites.length;
  return { total, explicitAny, inferredAny, coverage: total ? (total - explicitAny - inferredAny) / total : null, hits };
}
