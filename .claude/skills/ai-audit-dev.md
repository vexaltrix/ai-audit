---
name: ai-audit-dev
description: Expert knowledge for developing and extending the ai-audit monorepo. Use when adding scanners, analyzers, renderers, or CLI commands to ai-audit.
triggers:
  - "add scanner",
  - "add analyzer",
  - "add renderer",
  - "extend ai-audit",
  - "new ecosystem",
  - "new finding",
  - "ai-audit plugin"
---

# ai-audit Development Skill

## When to use this skill
Use when working on the ai-audit codebase itself: adding new scanners for AI ecosystems, implementing analyzers, writing renderers, or modifying the CLI.

## Package creation checklist

### New Scanner
```bash
mkdir -p packages/scanners/{name}/src
```
Required files:
- `package.json` — name: `@ai-audit/scanner-{name}`, deps: types + utils
- `tsconfig.json` — extends `@ai-audit/tsconfig/library.json`
- `src/index.ts` — exports class `{Name}Scanner` implementing `IScanner`

Minimal scanner template:
```typescript
import type { AIEcosystem, ScannerOptions, ScannerResult, ArtifactMap } from '@ai-audit/types';
import { fileExists, createTimer, generateId, normalizePath } from '@ai-audit/utils';
import * as path from 'node:path';

export class XyzScanner {
  readonly ecosystem: AIEcosystem = 'xyz';  // Add to AIEcosystem union in types!

  async scan(options: ScannerOptions): Promise<ScannerResult> {
    const timer = createTimer();
    const findings = [];
    const artifacts: ArtifactMap = {
      rules: [], prompts: [], skills: [], agents: [],
      mcpConfigs: [], hooks: [], settings: [],
    };
    let filesScanned = 0;

    const xyzDir = path.join(options.rootDir, '.xyz');
    if (!fileExists(xyzDir)) {
      return makeEmpty(timer());
    }

    // ... scan logic ...

    return {
      ecosystem: 'xyz',
      scannedAt: new Date(),
      duration: timer(),
      artifacts,
      findings,
      stats: {
        filesScanned,
        artifactsFound: artifacts.rules.length,
        findingsCount: countBySeverity(findings),
      },
    };
  }
}
```

Registration steps (in order):
1. `packages/types/src/index.ts` → Add to `AIEcosystem` union type
2. `packages/core/package.json` → Add `"@ai-audit/scanner-xyz": "workspace:*"`
3. `packages/core/src/index.ts` → Import + register in `createDefaultEngine()`
4. `apps/cli/package.json` → Add dependency
5. `apps/cli/src/commands/audit.ts` → Add to `buildEngine()` and `ALL_ECOSYSTEMS`
6. `apps/cli/src/commands/scan.ts` → Add to `SCANNERS` map
7. `README.md` → Add to supported ecosystems table

### New Analyzer
```typescript
export class XyzAnalyzer {
  readonly name = 'xyz';

  async analyze(scanResults: ScannerResult[]): Promise<AnalyzerResult> {
    const findings: ScanFinding[] = [];
    // cross-ecosystem analysis logic
    return { analyzer: this.name, findings };
  }
}
```

Registration: Add to `packages/core/src/index.ts` `createDefaultEngine()` and `apps/cli/src/commands/audit.ts`.

### New Renderer
```typescript
export class XyzRenderer {
  readonly format: OutputFormat = 'xyz';  // Add to OutputFormat union in types!

  async render(report: AuditReport, options: RenderOptions): Promise<string> {
    const content = '...';
    if (options.outputPath) writeFile(options.outputPath, content);
    return content;
  }
}
```

## Finding severity guide

| Severity | Use when |
|----------|---------|
| `critical` | Secrets, prompt injection, data exfiltration risk |
| `high` | Invalid configs that break functionality, broad security permissions |
| `medium` | Performance issues, deprecated packages, oversized files |
| `low` | Unused artifacts, missing best practices |
| `info` | Informational, ecosystem detected, non-actionable |

## Common patterns

### Read JSON safely
```typescript
const content = readFileSafe(filePath);
if (!content) return;
const parsed = parseJSON<MyType>(content);
if (!parsed) {
  findings.push({ id: generateId('eco'), severity: 'high', category: 'misconfiguration',
    title: 'Invalid JSON', description: '...', location: { file: normalizePath(filePath) } });
  return;
}
```

### Scan a directory recursively
```typescript
const files = resolveGlob('**/*.md', dir);
for (const filePath of files) {
  filesScanned++;
  const content = readFileSafe(filePath);
  if (!content) continue;
  // process...
}
```

### Count findings by severity
```typescript
function countBySeverity(findings: ScanFinding[]) {
  return findings.reduce(
    (acc, f) => ({ ...acc, [f.severity]: (acc[f.severity] ?? 0) + 1 }),
    { critical: 0, high: 0, medium: 0, low: 0, info: 0 }
  );
}
```

## Turbo pipeline
`pnpm build` runs all packages in dependency order. If you add a package:
- It must appear in `pnpm-workspace.yaml` (existing globs likely cover it)
- Its `tsconfig.json` must use `"composite": true` for project references
- It must have `"build": "tsc --project tsconfig.json"` in scripts

## Testing locations
- `packages/{pkg}/src/__tests__/` for unit tests
- `apps/cli/src/__tests__/` for CLI integration tests
- Fixture workspaces: `tooling/scripts/fixtures/`
