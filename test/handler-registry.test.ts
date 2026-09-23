import { describe, expect, it } from 'vitest';
import { registeredKinds } from '../src/worker/handlers.js';

describe('worker handler registry', () => {
  it('registers the read and edit kinds by name, each exactly once', () => {
    expect(registeredKinds()).toEqual([
      'documentSymbols',
      'findImplementations',
      'findReferences',
      'gotoDefinition',
      'gotoTypeDefinition',
      'renamePreview',
      'symbolInfo',
      'typeHierarchy',
    ]);
  });
});
