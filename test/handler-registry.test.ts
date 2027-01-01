import { describe, expect, it } from 'vitest';
import { buildRegistry, registeredKinds } from '../src/worker/handlers.js';

describe('worker handler registry', () => {
  it('registers the read and edit kinds by name, each exactly once', () => {
    expect(registeredKinds()).toEqual([
      'addImportPreview',
      'callersCallees',
      'checkLayerViolations',
      'codeFixPreview',
      'diagnosticDetails',
      'documentSymbols',
      'enclosingSymbol',
      'extractMethodPreview',
      'extractVariablePreview',
      'findCircularImports',
      'findDuplicatedCode',
      'findImplementations',
      'findReferences',
      'findUnusedImports',
      'findUnusedSymbols',
      'fixAllPreview',
      'formatDocumentPreview',
      'formatRangePreview',
      'getCohesionMetrics',
      'getComplexityMetrics',
      'getCouplingMetrics',
      'gotoDefinition',
      'gotoTypeDefinition',
      'moduleDependencies',
      'organizeImportsPreview',
      'projectDiagnostics',
      'projectGraph',
      'refactorPreview',
      'removeUnusedImportsPreview',
      'renamePreview',
      'symbolInfo',
      'symbolSearch',
      'syntaxTree',
      'testReferenceMap',
      'testRelatedFiles',
      'typeCoverage',
      'typeHierarchy',
      'workspaceDiagnostics',
    ]);
  });

  it.each(['ping', 'info', 'scriptVersion', 'invalidate', 'reload', 'retainEdits', 'projects', 'diagnostics', 'boom', 'crash'])(
    'refuses a group handler for the reserved kind %s',
    (kind) => {
      const group = new Map([[kind, () => undefined]]);
      expect(() => buildRegistry([group])).toThrowError(
        expect.objectContaining({
          name: 'WorkerKindCollisionError',
          message: `worker handler kind collides with a lifecycle kind: ${kind}`,
        }),
      );
    },
  );
});
