import { echo, InvalidArgumentError } from '../core/request-errors.js';

const SOURCE_EXTENSION = /\.(?:(?:d\.)?[mc]?ts|tsx|[mc]?js|jsx)$/;

export function compileLayerRules(layers: unknown) {
  if (!Array.isArray(layers)) throw new InvalidArgumentError('layers must be an array of string arrays');
  const patterns = new Map<string, number>();
  for (const [layer, entries] of layers.entries()) {
    if (!Array.isArray(entries)) throw new InvalidArgumentError('layers must be an array of string arrays');
    for (const pattern of entries) {
      if (typeof pattern !== 'string') throw new InvalidArgumentError('layer patterns must be strings');
      const previous = patterns.get(pattern);
      if (previous !== undefined && previous !== layer) {
        throw new InvalidArgumentError(`Pattern "${echo(pattern)}" appears in layers ${previous} and ${layer}`);
      }
      patterns.set(pattern, layer);
    }
  }

  const unmatched = new Set(patterns.keys());
  function classify(path: string): number | undefined {
    const components = path.replace(SOURCE_EXTENSION, '').split('/');
    const dotted = components.join('.');
    let first: number | undefined;
    for (const [pattern, layer] of patterns) {
      const matches = pattern.includes('.')
        ? dotted === pattern || dotted.startsWith(pattern + '.')
        : components.includes(pattern);
      if (matches) {
        unmatched.delete(pattern);
        first ??= layer;
      }
    }
    return first;
  }
  return { classify, unmatched };
}

export function violatesLayerOrder(sourceLayer: number | undefined, targetLayer: number | undefined): boolean {
  return sourceLayer !== undefined && targetLayer !== undefined && sourceLayer > targetLayer;
}
