# ADR 0002 — MCP protocol error shapes

**Status** Accepted for the next minor release (operator-approved compatibility correction).

## Context

Unknown tools, including writers hidden in read-only mode, previously returned successful JSON-RPC responses containing `isError` tool results. Malformed canonical `tools/call` parameters that passed generic JSON-RPC validation previously became `InternalError` (`-32603`) responses with verbose schema diagnostics. Both classifications misled clients about how to recover.

## Decision

Return JSON-RPC `InvalidParams` (`-32602`) for unknown tools and malformed canonical call parameters reaching `tools/call`. Unknown-tool messages quote and bound the supplied name and direct clients to `tools/list`. Malformed-parameter messages are a concise single line.

Compose the SDK's canonical parameter schema with a throwing `catch` and register it through the public `setRequestHandler` seam. This preserves canonical parsing and stripping, the SDK's second request validation, and result validation. A handler-only catch cannot intercept parsing before invocation. Copying the parameter shape risks drift; forking the SDK or replacing the transport adds unnecessary machinery.

Generic invalid JSON-RPC frames retain transport handling. In particular, malformed `_meta` can fail before `tools/call` and is not covered by this correction. Valid calls are unchanged. Tool argument-validation and execution failures continue returning `isError` results with the existing SDK validation wording. No compatibility flag is introduced.

## Migration

Ship this approved compatibility correction in the next minor release; this change does not bump the version. Clients must catch protocol errors for unknown tools and malformed call parameters instead of inspecting a tool result or expecting `-32603`. Use `tools/list` to discover available tools, including when read-only mode hides writers. Continue inspecting `isError` for tool argument-validation and execution failures.
