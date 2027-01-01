// Names below are taken from the INSTALLED typescript.d.ts, never from LSP or
// Jedi vocabulary. `getRenameInfo` is the real member; `prepareRename` is an
// LSP name and does not exist on ts.LanguageService in 5.6-6.0.
export const TS_API_MEMBERS = [
  'getProgram',
  'getRenameInfo',
  'findRenameLocations',
  'getDefinitionAtPosition',
  'getTypeDefinitionAtPosition',
  'getReferencesAtPosition',
  'getNavigationTree',
  'getSemanticDiagnostics',
  'getSuggestionDiagnostics',
  'getSyntacticDiagnostics',
  'organizeImports',
  'getCodeFixesAtPosition',
  'getCombinedCodeFix',
  'getApplicableRefactors',
  'getEditsForRefactor',
  'getEditsForFileRename',
  'getFormattingEditsForDocument',
  'getFormattingEditsForRange',
  'prepareCallHierarchy',
  'provideCallHierarchyIncomingCalls',
  'provideCallHierarchyOutgoingCalls',
  'getNavigateToItems',
  'getQuickInfoAtPosition',
  'getImplementationAtPosition',
] as const;

export type TsApiMember = (typeof TS_API_MEMBERS)[number];
