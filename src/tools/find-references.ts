// Tool descriptors. Registration and workspaceId routing live in the tool layer (Task 20).
export const findReferencesTool = {
  name: 'find_references',
  readOnly: true,
  workerKind: 'findReferences',
} as const;
