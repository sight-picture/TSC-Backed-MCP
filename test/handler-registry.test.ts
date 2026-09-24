import { describe, expect, it } from 'vitest';
import { registeredKinds } from '../src/worker/handlers.js';

describe('worker handler registry', () => {
  it('registers the read and edit kinds by name, each exactly once', () => {
    expect(registeredKinds()).toEqual([
      'callersCallees',
      'diagnosticDetails',
      'documentSymbols',
      'enclosingSymbol',
      'findImplementations',
      'findReferences',
      'gotoDefinition',
      'gotoTypeDefinition',
      'projectDiagnostics',
      'renamePreview',
      'symbolInfo',
      'symbolSearch',
      'syntaxTree',
      'typeHierarchy',
      'workspaceDiagnostics',
    ]);
  });
});
