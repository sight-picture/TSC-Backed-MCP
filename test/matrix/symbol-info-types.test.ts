import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Supervisor } from '../../src/host/supervisor.js';
import { at } from '../helpers/at.js';
import { VERSIONS, matrixCopy } from '../helpers/matrix.js';

const scratch: string[] = [];
afterAll(() => {
  for (const d of scratch.splice(0)) rmSync(d, { recursive: true, force: true });
});

const NAMES = Array.from({ length: 40 }, (_, i) => `m${i}`);
// Each emoji is two UTF-16 units and they start at an odd offset, so a cut at an even count splits one.
// A literal type, not property names: those print as ASCII `\u` escapes and could not be split.
const LONG = '😀'.repeat(5000);
const SOURCE = [
  `export declare function p40(): Promise<{ ${NAMES.map((n) => `${n}: string`).join('; ')} }>;`,
  `export declare const lit: "${LONG}";`,
  `export declare function litFn(): "${LONG}";`,
  `export declare function manyParams(${Array.from({ length: 400 }, (_, i) => `p${i}: string`).join(', ')}): void;`,
  'export function rec(d: number) { return { d, self: () => rec(d - 1) }; }',
  'export const chain = () => ({ again: chain, v: 1 });',
  'export const obj = { a: 1, get me() { return obj2; } };',
  'export const obj2 = { o: [obj] };',
  'export declare const us: unique symbol;',
].join('\n');

const MARKER = '… (truncated)';
type Info = { type: string; signatures: string[] };

describe.each(VERSIONS)('symbol_info rendered types on TypeScript %s', (version) => {
  // 5.6 has no length limit on writeType/writeSignature: it keeps eliding at its own default.
  const honorsLimit = !version.startsWith('5.6.');

  describe.each([false, true])('noErrorTruncation=%s', (noErrorTruncation) => {
    let sup: Supervisor;
    let file: string;
    const info = async (needle: string) => (await sup.request('ws_si', { kind: 'symbolInfo', ...at(file, needle) })) as Info;

    beforeAll(async () => {
      const dir = matrixCopy(version, 'oop', scratch, '.si-');
      file = join(dir, 'src/rendered.ts');
      writeFileSync(file, SOURCE);
      const compilerOptions = { strict: true, target: 'ES2022', noEmit: true, noErrorTruncation };
      writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify({ compilerOptions, files: ['src/rendered.ts'] }));
      sup = new Supervisor();
      await sup.spawn('ws_si', join(dir, 'tsconfig.json'));
    }, 120_000);
    afterAll(() => sup?.killAll());

    it.runIf(honorsLimit)('shows every member of a 40-member type and signature', async () => {
      const r = await info('p40()');
      for (const rendered of [r.type, ...r.signatures]) {
        for (const name of NAMES) expect(rendered).toContain(`${name}: string;`);
        expect(rendered).not.toContain('...');
      }
      expect(r.signatures).toHaveLength(1);
    });

    it.runIf(!honorsLimit)('still elides signature members on a compiler without the limit', async () => {
      const r = await info('p40()');
      expect(r.signatures[0]).toContain('more ...');
    });

    // 5.6 with noErrorTruncation prints these as `any`, as it did before the limit existed.
    it.runIf(honorsLimit || !noErrorTruncation)('never prints a recursive shape as `any`', async () => {
      for (const needle of ['rec(d', 'chain = ', 'obj = ', 'obj2 = ']) {
        const r = await info(needle);
        for (const rendered of [r.type, ...r.signatures]) expect(rendered, needle).not.toMatch(/\bany\b/);
      }
    });

    const expectCut = (rendered: string) => {
      expect(rendered.endsWith(MARKER)).toBe(true);
      expect(rendered.length).toBeGreaterThanOrEqual(4000 - 1 + MARKER.length);
      expect(rendered.length).toBeLessThanOrEqual(4000 + MARKER.length);
      expect(rendered).not.toMatch(/\p{Surrogate}/u);
    };

    // Every compiler renders these signatures whole (long literal, long parameter list): the cap cuts them.
    it('cuts an over-long signature with a marker, never inside a surrogate pair', async () => {
      for (const needle of ['litFn()', 'manyParams(']) {
        const { signatures } = await info(needle);
        expect(signatures, needle).toHaveLength(1);
        expectCut(signatures[0]!);
      }
    });

    // A `type` is elided by the compiler at its own short default unless it takes a limit (5.9+) or
    // `noErrorTruncation` is set, so only then does it reach the cap.
    it.runIf(honorsLimit || noErrorTruncation)('cuts an over-long type the same way', async () => {
      for (const needle of ['lit: ', 'litFn()', 'manyParams(']) expectCut((await info(needle)).type);
    });

    it('keeps `unique symbol`', async () => {
      expect((await info('us: unique')).type).toBe('unique symbol');
    });
  });
});
