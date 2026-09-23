import { describe, expect, it } from 'vitest';
import { registeredKinds } from '../src/worker/handlers.js';

describe('worker handler registry', () => {
  it('registers the read and edit kinds by name, each exactly once', () => {
    expect(registeredKinds()).toEqual([
      'callersCallees',
      'documentSymbols',
      'enclosingSymbol',
      'findImplementations',
      'findReferences',
      'gotoDefinition',
      'gotoTypeDefinition',
      'renamePreview',
      'symbolInfo',
      'symbolSearch',
      'typeHierarchy',
    ]);
  });
});
