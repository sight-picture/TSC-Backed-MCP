import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Runtime } from '../src/host/runtime.js';
import { createApplyIo } from '../src/tools/apply-io.js';

// Two sibling projects that see the same file with DIFFERENT compiler options. A rename answered
// from one project touches a file owned by the other; the before-diagnostics and the after-diagnostics
// must both be computed by that file's OWNER, or the delta reports errors the rename never touched.
let root: string;
let rt: Runtime;

function layout(strictA: boolean, strictB: boolean): void {
  const opts = (strict: boolean) =>
    `{ "strict": ${strict}, "target": "ES2022", "module": "ESNext", "moduleResolution": "Bundler", "noEmit": true }`;
  mkdirSync(join(root, 'src/a'), { recursive: true });
  mkdirSync(join(root, 'src/b'), { recursive: true });
  writeFileSync(join(root, 'tsconfig.json'), '{ "files": [], "references": [{ "path": "./tsconfig.a.json" }, { "path": "./tsconfig.b.json" }] }');
  writeFileSync(join(root, 'tsconfig.a.json'), `{ "compilerOptions": ${opts(strictA)}, "include": ["src/a"] }`);
  writeFileSync(join(root, 'tsconfig.b.json'), `{ "compilerOptions": ${opts(strictB)}, "include": ["src/b"] }`);
  // shared.ts (owner A) declares `token`; lib.ts (owner B) uses it; shared.ts pulls lib.ts into A's
  // program with a side-effect import so A's rename reaches it. lib.ts has an implicit-any parameter
  // that is an error ONLY under strict.
  writeFileSync(join(root, 'src/a/shared.ts'), "import '../b/lib';\nexport const token = 1;\n");
  writeFileSync(join(root, 'src/b/lib.ts'), "import { token } from '../a/shared';\nexport function implicitAny(y) {\n  return y;\n}\nexport const t = token;\n");
}

beforeEach(() => {
  root = mkdtempSync(join(resolve('test/fixtures'), '.tmp-mp-'));
  rt = new Runtime(createApplyIo);
});
afterEach(() => {
  rt.dispose();
  rmSync(root, { recursive: true, force: true });
});

async function renameToken() {
  const { workspaceId } = await rt.load(join(root, 'tsconfig.json'));
  const file = join(root, 'src/a/shared.ts');
  const p = await rt.renamePreview({ workspaceId, file, position: readFileSync(file, 'utf8').indexOf('token'), newName: 'tok' });
  expect(p.affectedFiles.map((f) => f.split('/').pop()).sort()).toEqual(['lib.ts', 'shared.ts']); // the rename really crosses projects
  return rt.renameApply({ workspaceId, editId: p.editId });
}

describe('diagnosticsDelta in a multi-project workspace', () => {
  it('strict owner of the renamed file, loose owner of the other: the rename fixed and broke nothing', async () => {
    layout(true, false);
    const r = await renameToken();
    expect(r.diagnosticsDelta).toEqual({ added: [], removed: [] });
    expect(r.warnings).toEqual([]);
  });

  it('loose owner of the renamed file, strict owner of the other: the same run, opposite direction', async () => {
    layout(false, true);
    const r = await renameToken();
    // lib.ts already has the strict-only TS7006 before AND after (its owner B checks it both times).
    expect(r.diagnosticsDelta).toEqual({ added: [], removed: [] });
  });
});
