// Tool descriptor. Registration and the workspaceId routing live in the tool layer (Task 20);
// the compiler work happens in the worker under this request kind.
export const documentSymbolsTool = {
  name: 'document_symbols',
  readOnly: true,
  workerKind: 'documentSymbols',
} as const;
