export function coupling(adjacency: ReadonlyMap<string, ReadonlySet<string>>) {
  const importers = new Map<string, number>();
  for (const targets of adjacency.values()) {
    for (const target of targets) importers.set(target, (importers.get(target) ?? 0) + 1);
  }
  const metrics = new Map<string, { ca: number; ce: number; instability: number | null }>();
  for (const [source, targets] of adjacency) {
    const ca = importers.get(source) ?? 0;
    const ce = targets.size;
    metrics.set(source, { ca, ce, instability: ca + ce === 0 ? null : ce / (ca + ce) });
  }
  return metrics;
}
