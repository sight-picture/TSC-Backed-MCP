export type ConfigNode = { path: string; references: string[]; fileNames: string[] };

export class TsconfigCycleError extends Error {
  constructor(readonly cycle: string[]) {
    super(`tsconfig reference cycle: ${cycle.join(' -> ')}`);
    this.name = 'TsconfigCycleError';
  }
}

export class EmptyGraphError extends Error {
  constructor(rootPath: string) {
    super(`${rootPath} resolved to zero file-bearing projects`);
    this.name = 'EmptyGraphError';
  }
}

export function resolveGraph(
  rootPath: string,
  readConfig: (p: string) => ConfigNode,
): ConfigNode[] {
  const out = new Map<string, ConfigNode>();
  const onPath: string[] = [];
  const done = new Set<string>();

  const visit = (p: string): void => {
    if (onPath.includes(p)) throw new TsconfigCycleError([...onPath.slice(onPath.indexOf(p)), p]);
    if (done.has(p)) return;
    onPath.push(p);
    const node = readConfig(p);
    // A solution-style root contributes no files of its own; only leaves do.
    if (node.fileNames.length > 0) out.set(p, node);
    for (const r of node.references) visit(r);
    onPath.pop();
    done.add(p);
  };

  visit(rootPath);
  if (out.size === 0) throw new EmptyGraphError(rootPath);
  return [...out.values()];
}
