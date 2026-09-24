import { pathKey } from './paths.js';

// `options` is the parsed compilerOptions (opaque here: this module stays compiler-free).
export type ConfigNode = { path: string; references: string[]; fileNames: string[]; options?: unknown };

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
  // Identity is pathKey(p), never the raw string: two spellings of one tsconfig are one project.
  const out = new Map<string, ConfigNode>();
  // onPath keeps the raw spellings in traversal order (what a cycle report names);
  // onPathIndex maps each entry's pathKey to its position, so membership is O(1).
  const onPath: string[] = [];
  const onPathIndex = new Map<string, number>();
  const done = new Set<string>();

  const visit = (p: string): void => {
    const k = pathKey(p);
    const at = onPathIndex.get(k);
    if (at !== undefined) throw new TsconfigCycleError([...onPath.slice(at), p]);
    if (done.has(k)) return;
    onPathIndex.set(k, onPath.length);
    onPath.push(p);
    const node = readConfig(p);
    // A solution-style root contributes no files of its own; only leaves do.
    if (node.fileNames.length > 0) out.set(k, node);
    for (const r of node.references) visit(r);
    onPath.pop();
    onPathIndex.delete(k);
    done.add(k);
  };

  visit(rootPath);
  if (out.size === 0) throw new EmptyGraphError(rootPath);
  return [...out.values()];
}
