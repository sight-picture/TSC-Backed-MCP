import type { ConfigNode } from './tsconfig-graph.js';
import { pathKey } from './paths.js';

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

export function resolveOwner(file: string, projects: ConfigNode[]): ConfigNode {
  const want = pathKey(file);
  // Ownership = the file is a CONFIG-DERIVED root of the project. Files pulled
  // in transitively as imports are deliberately not counted.
  const owners = projects.filter((p) => p.fileNames.some((f) => pathKey(f) === want));
  if (owners.length === 1) return owners[0]!;
  if (owners.length > 1) throw new AmbiguousOwnerError(file, owners.map((o) => o.path));
  throw new NoOwnerError(file, projects.map((p) => p.path));
}
