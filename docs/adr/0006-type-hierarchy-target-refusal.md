# ADR 0006 — type_hierarchy refuses targets without a hierarchy

**Status** Accepted by operator decision

## Context

`type_hierarchy` accepted any identifier. For a target that is not a type it answered successfully with empty `supers`, and `subs` held whatever the compiler listed as implementations (for a method, the overriding methods). A caller could not tell "this type has no ancestors" from "this is not a thing with a hierarchy".

## Decision

A target is answered when it is one of:

- a class, interface or type alias symbol (seen through imports);
- a value whose type, ignoring `null` and `undefined`, has construct signatures;
- a class-like node itself (an anonymous class has no symbol).

Everything else is refused with `InvalidArgument`, and the message names `find_implementations`.

## Compatibility and migration

This breaks callers that relied on the old success shape; deliver it in the next minor release. No version bump is included here.

| Newly refused target | Use instead |
|---|---|
| method, property | `find_implementations` |
| enum, enum member | `find_references` |
| type parameter | `symbol_info` |
| the `constructor` keyword | `type_hierarchy` on the class name |
| function or value without construct signatures, instances, values typed `any` | `symbol_info`, then `type_hierarchy` on the type's name |
| namespace, unresolved import | none; there is no hierarchy to report |
