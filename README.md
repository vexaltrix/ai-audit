# Ai Audit

> **AI workspace & environment auditing tool** — inspect, analyze, visualize, and secure your AI coding ecosystem.

[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-blue?logo=typescript)](https://typescriptlang.org)
[![pnpm](https://img.shields.io/badge/pnpm-9-orange?logo=pnpm)](https://pnpm.io)
[![TurboRepo](https://img.shields.io/badge/Turbo-2.x-black?logo=turborepo)](https://turbo.build)
[![License](https://img.shields.io/badge/license-MIT-green)](LICENSE)

---

## What is ai-audit?

Modern AI-assisted development environments accumulate a lot of configuration:

- **Rules** (`.cursor/rules/*.mdc`, `CLAUDE.md`, `.clinerules`, `.windsurfrules`)
- **Skills** (`.claude/skills/*.md`)
- **Codex and agent configs** (`.codex/`, `.agents/`)
- **Prompts** and system instructions
- **MCP server configs** (`claude_desktop_config.json`, `.cursor/mcp.json`)
- **Hooks** (`.claude/hooks.json`)
- **Agent configs** and AI framework settings

`ai-audit` scans all of this, finds problems, and reports them — **like ESLint, but for your AI workspace.**

### What it detects

| Category | Examples |
|----------|---------|
| 🔴 **Security** | Hardcoded API keys, prompt injection in rules, insecure MCP servers |
| 🟡 **Duplication** | Identical or near-identical rules across ecosystems |
| 🔵 **Unused** | Orphaned skills, hooks with no trigger, unconfigured MCP servers |
| 🟠 **Broken References** | Rules referencing non-existent files |
| ⚙️ **Misconfiguration** | Invalid JSON, malformed configs, missing required fields |
| 📦 **Dependencies** | Deprecated AI packages, supply chain risks in MCP commands |

### Supported ecosystems

| Ecosystem | Config Files Scanned |
|-----------|---------------------|
| **Cursor** | `.cursor/rules/*.mdc`, `.cursor/mcp.json`, `.cursor/settings.json` |
| **Claude Code** | `CLAUDE.md`, `.claude/settings.json`, `.claude/hooks.json`, `.claude/skills/` |
| **Codex / Agents** | `.codex/**/*.md`, `.codex/**/*.json`, `.codex/skills/`, `.codex/agents/`, `.agents/` |
| **Gemini CLI** | `GEMINI.md`, `.gemini/settings.json`, `.gemini/skills/*/SKILL.md` |
| **VSCode** (Cline / Continue / Windsurf) | `.vscode/settings.json`, `.clinerules`, `.windsurfrules`, `.continue/config.json` |
| **MCP** | All `claude_desktop_config.json`, `.mcp.json`, `mcp.json` variants |
| **NPM** | `package.json` files (AI package analysis) |

---

## Quick Start

```bash
# Install globally
npm install -g ai-audit
# or
pnpm add -g ai-audit

# Audit your current project
ai-audit

# Generate HTML report
ai-audit --format=html

# Audit with all formats
ai-audit --format=tree,html,json,markdown,graphviz

# Scaffold AI configs interactively
ai-audit init

# Fail in CI if high+ severity issues found
ai-audit --fail-on=high --quiet
```

---

## Installation

### From npm (recommended)
```bash
npm install -g @ai-audit/cli
pnpm add -g @ai-audit/cli
```

The published package is `@ai-audit/cli`; it exposes both `ai-audit` and `aia`
binary names.

### From source
```bash
git clone https://github.com/your-org/ai-audit
cd ai-audit
pnpm install
pnpm build
pnpm --dir apps/cli link --global
ai-audit --version
```

If `pnpm --dir apps/cli link --global` says the global bin directory is not in
`PATH`, configure pnpm to use the standard macOS pnpm bin directory and add it
to your shell profile:

```bash
pnpm --dir apps/cli link --global
ai-audit --version
```

`pnpm install` links the CLI dependencies directly to the workspace source
packages, for example:

```bash
apps/cli/node_modules/@ai-audit/core -> ../../../../packages/core
```

If you recreate `node_modules` manually, make sure the `@ai-audit/*`
dependencies under `apps/cli/node_modules` are symlinks to the matching source
packages. The built CLI is CommonJS, so each workspace package also exposes
`require` in its `package.json` `exports` map.

The CLI package declares both executable names in `apps/cli/package.json`:

```json
"bin": {
  "ai-audit": "./dist/index.js",
  "aia": "./dist/index.js"
}
```

---

## Commands

### `audit` (default)

Run a full audit across all ecosystems.

```bash
ai-audit [audit] [dir] [options]

Options:
  --format      Output format(s): tree,json,markdown,html,graphviz  [default: tree]
  --output, -o  Output directory or file path  [default: .ai-audit/]
  --ecosystem   Comma-separated ecosystems to scan  [default: all]
  --fail-on     Exit code 1 if findings at/above this severity (critical|high|medium|low|info)
  --global      Include global AI tool config directories
  --verbose, -v Show all findings inline
  --quiet, -q   Suppress output (useful in CI)
  --no-color    Disable ANSI colors
```

**Examples:**

```bash
# Audit current directory
ai-audit

# Audit a specific path
ai-audit audit ./my-project

# HTML + JSON output to a reports folder
ai-audit --format=html,json --output=./reports

# Only scan Claude, Cursor, and package.json files
ai-audit --ecosystem=cursor,claude,npm

# Include both project and global AI configs
ai-audit --global

# CI mode: fail on any high/critical finding
ai-audit --fail-on=high --quiet
```

### `scan`

Scan a single ecosystem in detail.

```bash
ai-audit scan <ecosystem> [dir] [options]

Ecosystems: cursor | claude | codex | gemini | vscode | mcp | npm

Options:
  --verbose, -v  Show all findings and artifact details
  --global       Include global AI tool config directories
```

**Examples:**

```bash
ai-audit scan claude
ai-audit scan codex
ai-audit scan codex --global
ai-audit scan npm
ai-audit scan cursor ./my-project --verbose
ai-audit scan mcp --verbose
```

### `list`

List all discovered AI artifacts.

```bash
ai-audit list [type] [dir] [options]

Artifact types: rules | skills | prompts | agents | mcpConfigs | hooks | settings

Options:
  --ecosystem  Filter by ecosystem
  --json       Output as JSON
```

**Examples:**

```bash
ai-audit list
ai-audit list rules
ai-audit list mcpConfigs --ecosystem=claude
ai-audit list --json | jq '.rules[] | .path'
```

### `fix`

Auto-fix common issues.

```bash
ai-audit fix [dir] [options]

Options:
  --dry-run, -n  Preview fixes without applying them
  --yes, -y      Skip all confirmation prompts
```

### `init`

Scaffold AI configuration files interactively.

```bash
ai-audit init [dir] [options]

Options:
  --yes, -y    Accept all defaults
```

---

## Output Formats

| Format | Description | Default Output |
|--------|-------------|----------------|
| `tree` | ASCII tree, colorized terminal output | stdout |
| `json` | Full structured report | `.ai-audit/report.json` |
| `markdown` | Markdown report with tables | `.ai-audit/report.md` |
| `html` | Self-contained HTML dashboard | `.ai-audit/report.html` |
| `graphviz` | DOT file for Graphviz rendering | `.ai-audit/graph.dot` |

**Render a graph:**
```bash
ai-audit --format=graphviz
dot -Tsvg .ai-audit/graph.dot -o graph.svg
dot -Tpng .ai-audit/graph.dot -o graph.png
```

---

## CI Integration

### GitHub Actions

```yaml
- name: Audit AI workspace
  run: |
    npm install -g ai-audit
    ai-audit --fail-on=high --quiet --format=json,markdown
    
- name: Upload AI audit report
  uses: actions/upload-artifact@v4
  with:
    name: ai-audit-report
    path: .ai-audit/
```

### Pre-commit hook

```bash
# .husky/pre-commit
ai-audit --fail-on=critical --quiet
```

### Exit codes

| Code | Meaning |
|------|---------|
| `0` | Success (no issues, or issues below `--fail-on` threshold) |
| `1` | Issues found at or above `--fail-on` severity |
| `2` | Fatal error (invalid config, missing directory, etc.) |

---

## Architecture

```
ai-audit/
├── apps/
│   ├── cli/          # @ai-audit/cli — Command-line interface
│   └── tui/          # @ai-audit/tui — Terminal UI (planned)
│
├── packages/
│   ├── core/         # @ai-audit/core — Orchestration engine
│   ├── types/        # @ai-audit/types — Shared TypeScript types
│   ├── utils/        # @ai-audit/utils — File, hash, path utilities
│   │
│   ├── scanners/
│   │   ├── cursor/   # @ai-audit/scanner-cursor
│   │   ├── claude/   # @ai-audit/scanner-claude
│   │   ├── codex/    # @ai-audit/scanner-codex
│   │   ├── gemini/   # @ai-audit/scanner-gemini
│   │   ├── vscode/   # @ai-audit/scanner-vscode
│   │   ├── npm/      # @ai-audit/scanner-npm
│   │   └── mcp/      # @ai-audit/scanner-mcp
│   │
│   ├── analyzers/
│   │   ├── dependency/   # @ai-audit/analyzer-dependency — Graph + cycle detection
│   │   ├── unused/       # @ai-audit/analyzer-unused — Orphaned artifacts
│   │   ├── duplication/  # @ai-audit/analyzer-duplication — Jaccard similarity
│   │   └── security/     # @ai-audit/analyzer-security — Secrets + injection
│   │
│   └── renderers/
│       ├── json/       # @ai-audit/renderer-json
│       ├── markdown/   # @ai-audit/renderer-markdown
│       ├── tree/       # @ai-audit/renderer-tree
│       ├── html/       # @ai-audit/renderer-html
│       └── graphviz/   # @ai-audit/renderer-graphviz
│
└── tooling/
    ├── eslint/         # @ai-audit/eslint-config
    └── tsconfig/       # @ai-audit/tsconfig
```

### Core concepts

**Scanners** (`IScanner`) discover artifacts in a given directory for one ecosystem. Each scanner returns a `ScannerResult` containing discovered `ArtifactMap` and `ScanFinding[]`.

**Analyzers** (`IAnalyzer`) receive all scan results and perform cross-ecosystem analysis (duplication, dependency graphs, security patterns).

**Renderers** (`IRenderer`) convert an `AuditReport` into a specific output format.

**AuditEngine** orchestrates everything: runs scanners in parallel, analyzers in sequence, computes the health score and dependency graph, and returns the final `AuditReport`.

---

## Extending ai-audit

### Writing a custom scanner

```typescript
import type { IScanner, ScannerOptions, ScannerResult } from '@ai-audit/core';

export class MyToolScanner implements IScanner {
  readonly ecosystem = 'mytool' as const;

  async scan(options: ScannerOptions): Promise<ScannerResult> {
    // Read files, parse configs, collect artifacts, generate findings
    return {
      ecosystem: 'mytool',
      scannedAt: new Date(),
      duration: 0,
      artifacts: { rules: [], prompts: [], skills: [], agents: [], mcpConfigs: [], hooks: [], settings: [] },
      findings: [],
      stats: { filesScanned: 0, artifactsFound: 0, findingsCount: { critical: 0, high: 0, medium: 0, low: 0, info: 0 } },
    };
  }
}
```

### Writing a custom analyzer

```typescript
import type { IAnalyzer, ScannerResult, AnalyzerResult } from '@ai-audit/core';

export class MyAnalyzer implements IAnalyzer {
  readonly name = 'my-analyzer';

  async analyze(results: ScannerResult[]): Promise<AnalyzerResult> {
    return { analyzer: this.name, findings: [] };
  }
}
```

### Registering custom plugins

```typescript
import { AuditEngine } from '@ai-audit/core';
import { MyToolScanner } from './my-scanner.js';
import { MyAnalyzer } from './my-analyzer.js';

const engine = new AuditEngine();
engine
  .registerScanner(new MyToolScanner())
  .registerAnalyzer(new MyAnalyzer());

const report = await engine.run({ rootDir: './my-project' });
```

---

## Development

### Prerequisites
- Node.js ≥ 18
- pnpm ≥ 9

### Setup

```bash
git clone https://github.com/your-org/ai-audit
cd ai-audit
pnpm install
pnpm build
pnpm --dir apps/cli link --global
```

### Publish

Use these commands for a full release:

```bash
pnpm version:patch
pnpm release:build
pnpm release:publish
```

Use `pnpm version:minor` or `pnpm version:major` for larger bumps. The version
script updates every `package.json` in the workspace that has a `version`
field, so the repo stays on a single shared release number.

The publish step pushes every public workspace package in dependency order, so
the CLI and its shared packages stay in sync on npm.

For a quick package-level sanity check, you can also run:

```bash
npm_config_cache=/tmp/npm-cache npm pack --dry-run
```

If pnpm reports that its global bin directory is missing from `PATH`, use:

```bash
pnpm config set global-bin-dir ~/Library/pnpm
mkdir -p ~/Library/pnpm
echo 'export PATH="$HOME/Library/pnpm:$PATH"' >> ~/.zshrc
source ~/.zshrc
pnpm --dir apps/cli link --global
```

### Commands

```bash
pnpm build          # Build all packages
pnpm dev            # Watch mode
pnpm test           # Run all tests
pnpm lint           # Lint all packages
pnpm typecheck      # Type-check all packages
pnpm clean          # Clean all build artifacts
```

### Running locally

```bash
# After build:
node apps/cli/dist/index.js

# Or link globally:
pnpm --dir apps/cli link --global
ai-audit --version
```

For local development, the CLI resolves workspace packages through source
symlinks created by pnpm. A quick sanity check:

```bash
ls -l apps/cli/node_modules/@ai-audit
readlink apps/cli/node_modules/@ai-audit/core
```

Expected output for `core` is a symlink to `../../../../packages/core`.

---

## Security

- **Never** add secrets to AI rule files. `ai-audit` scans for 10+ secret patterns.
- **Review** MCP server commands before enabling — they run with your user permissions.
- **Pin** MCP server package versions to prevent supply chain attacks.
- **Restrict** Claude Code bash permissions in `.claude/settings.json`.

Found a security issue? Please email security@your-org.com rather than opening a public issue.

---

## Contributing

1. Fork the repo
2. Create a feature branch: `git checkout -b feat/my-feature`
3. Commit with conventional commits: `git commit -m "feat: add XYZ scanner"`
4. Push and open a PR

---

## License

MIT — see [LICENSE](LICENSE)
