import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Runtime } from '../src/host/runtime.js';
import { createApplyIo } from '../src/tools/apply-io.js';
import { normalizePath } from '../src/core/paths.js';

// Three sibling projects. A owns lib.ts (declares `shared`). B owns consumer.ts, which imports
// `shared` from A via a NORMAL import — B never lists lib.ts as a config root, but B's own
// Program pulls it in transitively (the shape find_references/rename_preview previously missed:
// only the OWNER was ever asked). C owns other.ts, which declares its own UNRELATED `shared` and
// imports nothing from A or B: a search on A's `shared` must reach B (Program membership) and
// must never touch C's same-named-but-unrelated symbol.
let root: string;
let rt: Runtime;

function layout(): void {
  const opts = '{ "strict": true, "target": "ES2022", "module": "ESNext", "moduleResolution": "Bundler", "noEmit": true }';
  mkdirSync(join(root, 'src/a'), { recursive: true });
  mkdirSync(join(root, 'src/b'), { recursive: true });
  mkdirSync(join(root, 'src/c'), { recursive: true });
  writeFileSync(
    join(root, 'tsconfig.json'),
    '{ "files": [], "references": [{ "path": "./tsconfig.a.json" }, { "path": "./tsconfig.b.json" }, { "path": "./tsconfig.c.json" }] }',
  );
  writeFileSync(join(root, 'tsconfig.a.json'), `{ "compilerOptions": ${opts}, "include": ["src/a"] }`);
  writeFileSync(join(root, 'tsconfig.b.json'), `{ "compilerOptions": ${opts}, "include": ["src/b"] }`);
  writeFileSync(join(root, 'tsconfig.c.json'), `{ "compilerOptions": ${opts}, "include": ["src/c"] }`);
  writeFileSync(join(root, 'src/a/lib.ts'), "export function shared(): string {\n  return 'a';\n}\n");
  writeFileSync(join(root, 'src/b/consumer.ts'), "import { shared } from '../a/lib';\nexport const label = shared();\n");
  writeFileSync(join(root, 'src/c/other.ts'), "export function shared(): string {\n  return 'c';\n}\n");
}

beforeEach(() => {
  root = mkdtempSync(join(resolve('test/fixtures'), '.tmp-xproj-'));
  rt = new Runtime(createApplyIo);
});
afterEach(() => {
  rt.dispose();
  rmSync(root, { recursive: true, force: true });
});

describe('cross-project find_references / rename_preview', () => {
  it('find_references from the declaring project reaches a sibling that only IMPORTS the file (never owns it)', async () => {
    layout();
    const { workspaceId } = await rt.load(join(root, 'tsconfig.json'));
    const libFile = join(root, 'src/a/lib.ts');
    const r = (await rt.query<{ items: { file: string }[]; total: number; projects: string[] }>('findReferences', {
      workspaceId,
      file: libFile,
      position: readFileSync(libFile, 'utf8').indexOf('shared'),
    })).result;
    expect(r.projects.map(normalizePath).sort()).toEqual(
      [normalizePath(join(root, 'tsconfig.a.json')), normalizePath(join(root, 'tsconfig.b.json'))].sort(),
    );
    const files = new Set(r.items.map((i) => i.file.split('/').pop()));
    expect(files).toEqual(new Set(['lib.ts', 'consumer.ts'])); // declaration (A) + import binding & call (B)
    expect(files.has('other.ts')).toBe(false); // C never sees lib.ts: its unrelated `shared` must not appear
  });

  it('rename_preview renames the identifier in every seeing project and reports both as affected', async () => {
    layout();
    const { workspaceId } = await rt.load(join(root, 'tsconfig.json'));
    const libFile = join(root, 'src/a/lib.ts');
    const p = await rt.renamePreview({
      workspaceId,
      file: libFile,
      position: readFileSync(libFile, 'utf8').indexOf('shared'),
      newName: 'renamedShared',
    });
    expect(p.affectedFiles.map((f) => f.split('/').pop()).sort()).toEqual(['consumer.ts', 'lib.ts']);
    const consumerChange = p.fileChanges.find((fc) => fc.fileName.endsWith('consumer.ts'))!;
    expect(consumerChange.textChanges.every((tc) => tc.newText.includes('renamedShared'))).toBe(true);
  });

  it("a same-named symbol in a non-seeing project is untouched by the cross-project rename", async () => {
    layout();
    const { workspaceId } = await rt.load(join(root, 'tsconfig.json'));
    const libFile = join(root, 'src/a/lib.ts');
    const p = await rt.renamePreview({
      workspaceId,
      file: libFile,
      position: readFileSync(libFile, 'utf8').indexOf('shared'),
      newName: 'renamedShared',
    });
    expect(p.affectedFiles.some((f) => f.endsWith('other.ts'))).toBe(false);

    // C's own `shared` is a fully separate symbol: querying it directly only ever consults C.
    const otherFile = join(root, 'src/c/other.ts');
    const r = (await rt.query<{ items: { file: string }[]; total: number; projects: string[] }>('findReferences', {
      workspaceId,
      file: otherFile,
      position: readFileSync(otherFile, 'utf8').indexOf('shared'),
    })).result;
    expect(r.projects.map(normalizePath)).toEqual([normalizePath(join(root, 'tsconfig.c.json'))]);
    expect(r.items.every((i) => i.file.endsWith('other.ts'))).toBe(true);
  });
});
