# ADR 0003 — Supported package surface

**Status** Accepted by operator decision

## Context

The package ships implementation JavaScript and type declarations under `dist/`. Without an exports restriction, callers can deep-import these files. Their physical availability does not define which interfaces carry a compatibility commitment.

Apply warnings currently erase unchecked-file path identities by joining absolute paths into prose before the tool layer can format them. Retaining those identities requires changing raw internal warning types.

## Decision

The supported public surface is the MCP tools, stdio CLI, and documented configuration. Implementation deep imports, including host, compiler, core, and tool-shaping modules, are internal and are not stable supported library APIs. Keep package export behavior unchanged; this decision adds no exports restriction.

Retain unchecked paths in an internal `ApplyWarning` union: an ordinary string or `{ kind: 'unchecked-files'; files: string[] }`. Render the payload at the writer-result boundary using workspace-relative in-root paths and the existing external-path metadata. Keeping identity until rendering handles comma-containing filenames without parsing warning prose or altering opaque error text.

## Public compatibility and migration

Deliver this raw warning type change in the next minor release. This change does not itself bump the package version. Raw `ApplyResult` and `VerifyResult` warnings, and the `RawWriterResult` shaping input, change from `string[]` to `ApplyWarning[]`. Supported MCP clients still receive `warnings: string[]` without a schema change; unchecked in-root paths in those strings are now workspace-relative, and external paths remain absolute with the existing `external` metadata.

Integrations that deep-import internal host implementations should migrate to supported MCP calls. Callers deliberately continuing unsupported internal use must distinguish ordinary strings from the `unchecked-files` payload and render its `files` relative to the workspace before presentation. This guidance does not establish a supported deep-import API.
