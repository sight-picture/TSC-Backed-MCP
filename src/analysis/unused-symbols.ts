export type Site = {
  source: string; name: string; kind: string; start: number; length: number; line: number; character: number;
};

export type Binding = { edges: Set<Binding>; site?: Site; key?: string };
export type Entry = { execution: Binding; surface: Binding; executable: boolean };
export type CoverageGap = {
  reason: string; project?: string; source?: string; start?: number; target?: string; manifest?: string; field?: string;
};
export type Root = {
  project: string; source: string; role: 'public' | 'execution'; origin: 'explicit' | 'package';
  manifest?: string; field?: string;
};

export function reachable(entries: Binding[], declarations: Binding[]) {
  const equivalent = new Map<string, Binding[]>();
  for (const binding of declarations) {
    if (!binding.key) continue;
    const matches = equivalent.get(binding.key) ?? [];
    matches.push(binding);
    equivalent.set(binding.key, matches);
  }
  const visited = new Set<Binding>();
  const pending = [...entries];
  while (pending.length) {
    const binding = pending.pop()!;
    if (visited.has(binding)) continue;
    visited.add(binding);
    if (binding.key) {
      const matches = equivalent.get(binding.key);
      if (matches) {
        equivalent.delete(binding.key);
        for (const match of matches) pending.push(match);
      }
    }
    for (const edge of binding.edges) pending.push(edge);
  }
  return visited;
}

type Pattern = { prefix: string; suffix: string; wildcard: boolean };

function pattern(value: string, relative: boolean): Pattern | undefined {
  if (relative && !value.startsWith('./')) return;
  const path = value.startsWith('./') ? value.slice(2) : value;
  if (/[\\:\0]/.test(path) || path.split('/').some((part) =>
    !part || part === '.' || part === '..' || part.toLowerCase() === 'node_modules')) return;
  const star = path.indexOf('*');
  if (star < 0) return { prefix: path, suffix: '', wildcard: false };
  if (path.indexOf('*', star + 1) >= 0) return;
  return { prefix: path.slice(0, star), suffix: path.slice(star + 1), wildcard: true };
}

function capture(pattern: Pattern, path: string) {
  if (!pattern.wildcard) return path === pattern.prefix ? '' : undefined;
  if (!path.startsWith(pattern.prefix) || !path.endsWith(pattern.suffix) ||
      path.length <= pattern.prefix.length + pattern.suffix.length) return;
  return path.slice(pattern.prefix.length, path.length - pattern.suffix.length);
}

function overrides(other: Pattern, key: Pattern) {
  if (!other.wildcard) return key.wildcard;
  return other.prefix.length > key.prefix.length ||
    (other.prefix.length === key.prefix.length && other.suffix.length > key.suffix.length);
}

export function packageEntries(
  manifest: string, data: Record<string, unknown>, paths: Map<string, Root[]>, coverage: CoverageGap[],
) {
  const roots = new Map<string, Root>();
  const gap = (field: string, reason: string) => coverage.push({ manifest, field, reason });
  const record = (field: string, path: string) => {
    const origins = paths.get(path);
    if (!origins?.length) {
      gap(field, 'unresolved-entry');
      return;
    }
    if (new Set(origins.map((entry) => entry.source)).size > 1) {
      gap(field, 'ambiguous-entry');
      return;
    }
    for (const entry of origins) {
      const role = field === 'bin' ? 'execution' : 'public';
      roots.set(JSON.stringify([field, entry.project, entry.source]), { ...entry, manifest, field, role });
    }
  };
  for (const field of ['main', 'module', 'types', 'typings', 'bin', 'exports']) {
    const value = data[field];
    if (value === undefined) continue;
    if (field !== 'exports') {
      const values = field === 'bin' && value && typeof value === 'object' && !Array.isArray(value)
        ? Object.values(value) : [value];
      for (const target of values) {
        const parsed = typeof target === 'string' && pattern(target, false);
        if (!parsed || parsed.wildcard) gap(field, 'invalid-entry');
        else record(field, parsed.prefix);
      }
      continue;
    }
    const mappings: { key: Pattern; value: unknown }[] = [];
    const table = value && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value) : [];
    if (table.some(([key]) => key.startsWith('.'))) {
      for (const [name, target] of table) {
        const key = name === '.' ? { prefix: '', suffix: '', wildcard: false } : pattern(name, true);
        if (key) mappings.push({ key, value: target });
        else gap(field, 'invalid-entry');
      }
    } else {
      mappings.push({ key: { prefix: '', suffix: '', wildcard: false }, value });
    }
    for (const { key, value } of mappings) {
      const branches = [value];
      while (branches.length) {
        const branch = branches.pop();
        if (branch === null) continue;
        if (branch && typeof branch === 'object') {
          if (!Array.isArray(branch) && Object.keys(branch).some((name) => name.startsWith('.'))) {
            gap(field, 'invalid-entry');
            continue;
          }
          for (const child of Object.values(branch)) branches.push(child);
          continue;
        }
        const target = typeof branch === 'string' && pattern(branch, true);
        if (!target || (target.wildcard && !key.wildcard)) {
          gap(field, 'invalid-entry');
          continue;
        }
        if (!target.wildcard) {
          record(field, target.prefix);
          continue;
        }
        let matched = false;
        for (const path of paths.keys()) {
          const part = capture(target, path);
          if (part === undefined) continue;
          matched = true;
          const subpath = key.prefix + part + key.suffix;
          if (mappings.some(({ key: other }) => overrides(other, key) && capture(other, subpath) !== undefined)) continue;
          record(field, path);
        }
        if (!matched) gap(field, 'unresolved-entry');
      }
    }
  }
  return roots.values();
}
