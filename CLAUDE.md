# ai-audit

## Project Overview
A production-ready TypeScript monorepo that audits AI coding ecosystems (Cursor, Claude Code, Gemini CLI, VSCode extensions, MCP servers). It discovers rules, skills, prompts, hooks, and MCP configs — then analyzes them for security issues, duplication, unused artifacts, broken references, and misconfigurations.

## Quick Commands
- Install: `pnpm install`
- Build all: `pnpm build`
- Dev watch: `pnpm dev`
- Run CLI: `node apps/cli/dist/index.js`
- Typecheck: `pnpm typecheck`
- Clean: `pnpm clean`

## Monorepo Structure
```
packages/types/       — All shared TypeScript types (no runtime code)
packages/utils/       — Pure utility functions (file I/O, hashing, paths)
packages/core/        — AuditEngine orchestrator
packages/scanners/    — One package per AI ecosystem
packages/analyzers/   — Cross-ecosystem analysis
packages/renderers/   — Output format renderers
apps/cli/             — CLI entrypoint and commands
tooling/tsconfig/     — Shared tsconfig bases
tooling/eslint/       — Shared ESLint config
```

## Key Interfaces
All in `packages/types/src/index.ts`:
- `IScanner` — `scan(options) → ScannerResult`
- `IAnalyzer` — `analyze(results[]) → AnalyzerResult`
- `IRenderer` — `render(report, options) → string`
- `AuditReport` — The final combined report
- `ScanFinding` — A single issue with severity, category, location, suggestion
- `ArtifactMap` — All discovered AI artifacts (rules, skills, prompts, agents, mcpConfigs, hooks, settings)

## Critical Rules

### Package dependency direction
```
types ← utils ← scanners ↘
                 analyzers → core → cli
                 renderers ↗
```
Scanners NEVER import other scanners. Analyzers NEVER import scanners directly (receive results as args).

### Scanners must never throw
Use try/catch inside scan methods. Push errors as `findings` with severity 'high'. Return an empty result rather than crashing.

### File path handling
Always call `normalizePath()` before storing paths. Always check `fileExists()` before reading.

### Finding IDs
Always use `generateId('prefix')` from `@ai-audit/utils`.

### Security
Never auto-remove detected secrets. Never execute code from scanned files. Never make network requests during scan.

## CLI Commands
- `ai-audit [audit] [dir]` — Full audit
- `ai-audit scan <eco>` — Single ecosystem scan
- `ai-audit list [type]` — List artifacts
- `ai-audit fix [dir]` — Auto-fix issues
- `ai-audit init [dir]` — Scaffold AI configs

## Adding a New Scanner
1. `mkdir packages/scanners/{name}/src`
2. Copy `package.json` + `tsconfig.json` from `packages/scanners/cursor/`
3. Implement `src/index.ts` following the `CursorScanner` pattern
4. Add to `packages/core/package.json` dependencies
5. Register in `packages/core/src/index.ts` → `createDefaultEngine()`
6. Register in `apps/cli/src/commands/audit.ts` → `buildEngine()`
7. Add to `SCANNERS` map in `apps/cli/src/commands/scan.ts`

## Output Formats
tree (terminal) | json | markdown | html (self-contained) | graphviz (.dot)
All renderers in `packages/renderers/*/src/index.ts`

## Off-Limits
- Never modify files during scan (only `fix` command can modify)
- Never add secrets or API keys to any file
- Never `git push --force`
- Never remove the `@ai-audit/types` zero-runtime rule
