import { testReferenceFields, type TestReferenceArgs } from './schema.js';
import { testReferencesResult } from './shape.js';
import type { RawTestReferences } from '../worker/handlers/structure.js';
import type { ToolDescriptor } from './types.js';

export const testRelatedFilesTool = {
  name: 'test_related_files',
  readOnly: true,
  description:
    'Group direct static test references by production file. files selects production files. Both directions show test locations, declared symbols and import-only sites for pairs without uses. Defaults to *.test.*, *.spec.* and __tests__ files. testGlobs replaces defaults. Cap occurrences after deduplication (default 100, max 500). Check incompleteProjects and failed for gaps.',
  workerKind: 'testRelatedFiles',
  inputSchema: testReferenceFields,
  run: async (rt, args: TestReferenceArgs) => {
    const { result, rootDir } = await rt.query<RawTestReferences>('testRelatedFiles', args);
    return testReferencesResult(result, rootDir, 'production');
  },
} satisfies ToolDescriptor & { workerKind: string };
