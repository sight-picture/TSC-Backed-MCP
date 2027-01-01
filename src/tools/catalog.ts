import { formatDocumentPreviewTool, formatDocumentApplyTool, formatRangePreviewTool, formatRangeApplyTool } from './format.js';
import { refactorPreviewTool, refactorApplyTool, extractMethodPreviewTool, extractMethodApplyTool, extractVariablePreviewTool, extractVariableApplyTool } from './refactor.js';
import { organizeImportsPreviewTool, organizeImportsApplyTool, removeUnusedImportsPreviewTool, removeUnusedImportsApplyTool } from './import-cleanup.js';
import { isReadOnlyEnv } from '../core/read-only.js';
import { callersCalleesTool } from './callers-callees.js';
import { checkLayerViolationsTool } from './check-layer-violations.js';
import { addImportApplyTool, addImportPreviewTool, codeFixApplyTool, codeFixPreviewTool, diagnosticDetailsTool, fixAllApplyTool, fixAllPreviewTool } from './diagnostic-details.js';
import { documentSymbolsTool } from './document-symbols.js';
import { enclosingSymbolTool } from './enclosing-symbol.js';
import { findCircularImportsTool } from './find-circular-imports.js';
import { findDuplicatedCodeTool } from './find-duplicated-code.js';
import { testReferenceMapTool } from './test-reference-map.js';
import { testRelatedFilesTool } from './test-related-files.js';
import { typeCoverageTool } from './type-coverage.js';
import { findUnusedImportsTool } from './find-unused-imports.js';
import { findUnusedSymbolsTool } from './find-unused-symbols.js';
import { findReferencesTool } from './find-references.js';
import { getCohesionMetricsTool } from './get-cohesion-metrics.js';
import { getComplexityMetricsTool } from './get-complexity-metrics.js';
import { getCouplingMetricsTool } from './get-coupling-metrics.js';
import { getSyntaxTreeTool } from './get-syntax-tree.js';
import { gotoDefinitionTool } from './goto-definition.js';
import { findImplementationsTool } from './find-implementations.js';
import { gotoTypeDefinitionTool } from './goto-type-definition.js';
import { moduleDependenciesTool } from './module-dependencies.js';
import { projectGraphTool } from './project-graph.js';
import { projectDiagnosticsTool } from './project-diagnostics.js';
import { symbolInfoTool } from './symbol-info.js';
import { symbolSearchTool } from './symbol-search.js';
import { typeHierarchyTool } from './type-hierarchy.js';
import { applyWithVerifyTool, renameApplyTool, renamePreviewTool } from './rename.js';
import { revertApplyBySequenceTool, revertLastApplyTool } from './revert.js';
import { serverInfoTool } from './server-info.js';
import type { ToolDescriptor } from './types.js';
import { workspaceDiagnosticsTool } from './workspace-diagnostics.js';
import { workspaceCloseTool, workspaceListTool, workspaceLoadTool, workspaceStatusTool } from './workspace.js';

export const SPINE_TOOLS: readonly ToolDescriptor[] = [
  serverInfoTool,
  workspaceLoadTool,
  workspaceListTool,
  workspaceStatusTool,
  workspaceCloseTool,
  diagnosticDetailsTool,
  codeFixPreviewTool,
  codeFixApplyTool,
  fixAllPreviewTool,
  fixAllApplyTool,
  addImportPreviewTool,
  addImportApplyTool,
  formatDocumentPreviewTool,
  formatDocumentApplyTool,
  formatRangePreviewTool,
  formatRangeApplyTool,
  refactorPreviewTool,
  refactorApplyTool,
  extractMethodPreviewTool,
  extractMethodApplyTool,
  extractVariablePreviewTool,
  extractVariableApplyTool,
  documentSymbolsTool,
  findReferencesTool,
  getSyntaxTreeTool,
  gotoDefinitionTool,
  findImplementationsTool,
  gotoTypeDefinitionTool,
  symbolInfoTool,
  symbolSearchTool,
  typeHierarchyTool,
  callersCalleesTool,
  enclosingSymbolTool,
  projectDiagnosticsTool,
  projectGraphTool,
  moduleDependenciesTool,
  findCircularImportsTool,
  findDuplicatedCodeTool,
  findUnusedImportsTool,
  testReferenceMapTool,
  testRelatedFilesTool,
  typeCoverageTool,
  findUnusedSymbolsTool,
  checkLayerViolationsTool,
  getCohesionMetricsTool,
  getComplexityMetricsTool,
  getCouplingMetricsTool,
  workspaceDiagnosticsTool,
  organizeImportsPreviewTool,
  organizeImportsApplyTool,
  removeUnusedImportsPreviewTool,
  removeUnusedImportsApplyTool,
  renamePreviewTool,
  renameApplyTool,
  applyWithVerifyTool,
  revertLastApplyTool,
  revertApplyBySequenceTool,
];

// TS_MCP_READONLY hides mutating tools entirely (per isReadOnlyEnv()'s fail-closed rule — any
// value other than an explicit `0`/`false`/`no`/`off` enables it), so a read-only session cannot
// even see one (the guarantee a separate read-only server profile would have given). listTools()
// reads the env var on every call, but createServer() calls it ONCE at startup to register tools:
// the variable therefore takes effect when the server starts, not mid-session.
export function listTools(): readonly ToolDescriptor[] {
  return isReadOnlyEnv() ? SPINE_TOOLS.filter((t) => t.readOnly) : SPINE_TOOLS;
}
