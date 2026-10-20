# Task entry points; npm scripts remain the underlying commands.
set windows-shell := ["pwsh", "-NoProfile", "-Command"]

default:
    @just --list

build:
    npm run build

typecheck:
    npm run typecheck

test:
    npm test

ci: typecheck test

# Serialize agent validation across all participating repos on the Windows dev host.
machine-validate target="ci":
    node "{{home_directory()}}/.claude/scripts/validation-gate.mjs" -- just "{{target}}"{{ if os_family() == "windows" { '; exit $LASTEXITCODE' } else { '' } }}
