import { documentSymbolsTool } from './document-symbols.js';
import { findReferencesTool } from './find-references.js';
import { gotoDefinitionTool } from './goto-definition.js';
import { renameApplyTool, renamePreviewTool } from './rename.js';
import { revertApplyBySequenceTool, revertLastApplyTool } from './revert.js';
import { serverInfoTool } from './server-info.js';
import type { ToolDescriptor } from './types.js';
import { workspaceCloseTool, workspaceListTool, workspaceLoadTool, workspaceStatusTool } from './workspace.js';

export const SPINE_TOOLS: readonly ToolDescriptor[] = [
  serverInfoTool,
  workspaceLoadTool,
  workspaceListTool,
  workspaceStatusTool,
  workspaceCloseTool,
  documentSymbolsTool,
  findReferencesTool,
  gotoDefinitionTool,
  renamePreviewTool,
  renameApplyTool,
  revertLastApplyTool,
  revertApplyBySequenceTool,
];

// TS_MCP_READONLY=1 hides mutating tools entirely, so a read-only session cannot even see one
// (the guarantee a separate read-only server profile would have given). listTools() reads the env
// var on every call, but createServer() calls it ONCE at startup to register tools: the variable
// therefore takes effect when the server starts, not mid-session.
export function listTools(): readonly ToolDescriptor[] {
  return process.env.TS_MCP_READONLY === '1' ? SPINE_TOOLS.filter((t) => t.readOnly) : SPINE_TOOLS;
}
