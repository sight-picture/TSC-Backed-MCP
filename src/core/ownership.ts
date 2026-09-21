import type { ConfigNode } from './tsconfig-graph.js';

export class AmbiguousOwnerError extends Error {
  constructor(file: string, readonly candidates: string[]) {
    super(`${file} is owned by ${candidates.length} projects: ${candidates.join(', ')}. Pass an explicit project.`);
    this.name = 'AmbiguousOwnerError';
  }
}

export class NoOwnerError extends Error {
  constructor(file: string, readonly registered: string[]) {
    super(`No registered project owns ${file}. Registered: ${registered.join(', ')}`);
    this.name = 'NoOwnerError';
  }
}

function key(p: string): string {
  const norm = p.replace(/\\/g, '/');
  return process.platform === 'win32' ? norm.toLowerCase() : norm;
}

export function resolveOwner(file: string, projects: ConfigNode[]): ConfigNode {
  const want = key(file);
  // Ownership = the file is a CONFIG-DERIVED root of the project. Files pulled
  // in transitively as imports are deliberately not counted.
  const owners = projects.filter((p) => p.fileNames.some((f) => key(f) === want));
  if (owners.length === 1) return owners[0]!;
  if (owners.length > 1) throw new AmbiguousOwnerError(file, owners.map((o) => o.path));
  throw new NoOwnerError(file, projects.map((p) => p.path));
}
