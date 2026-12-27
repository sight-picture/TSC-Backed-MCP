import { testReferenceFields, type TestReferenceArgs } from './schema.js';
import { testReferencesResult } from './shape.js';
import type { RawTestReferences } from '../worker/handlers/structure.js';
import type { ToolDescriptor } from './types.js';

export const testReferenceMapTool = {
  name: 'test_reference_map',
  readOnly: true,
  description:
    'Group direct static test references by test file. files selects tests. Both directions show test locations, declared symbols and import-only sites for pairs without uses. Defaults to *.test.*, *.spec.* and __tests__ files. testGlobs replaces defaults. Cap occurrences after deduplication (default 100, max 500). Check incompleteProjects and failed for gaps.',
  workerKind: 'testReferenceMap',
  inputSchema: testReferenceFields,
  run: async (rt, args: TestReferenceArgs) => {
    const { result, rootDir } = await rt.query<RawTestReferences>('testReferenceMap', args);
    return testReferencesResult(result, rootDir, 'test');
  },
} satisfies ToolDescriptor & { workerKind: string };
