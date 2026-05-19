import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import * as crypto from 'node:crypto';
import type { AIEcosystem, ScannerOptions, ScannerResult, Severity } from '@ai-audit/types';

// ---- File utilities -----------------------------------------

export function readFile(filePath: string): string {
  return fs.readFileSync(filePath, 'utf-8');
}

export function readFileSafe(filePath: string): string | null {
  try {
    return fs.readFileSync(filePath, 'utf-8');
  } catch {
    return null;
  }
}

export function fileExists(filePath: string): boolean {
  return fs.existsSync(filePath);
}

export function getFileSize(filePath: string): number {
  try {
    return fs.statSync(filePath).size;
  } catch {
    return 0;
  }
}

export function getLastModified(filePath: string): Date {
  try {
    return fs.statSync(filePath).mtime;
  } catch {
    return new Date(0);
  }
}

export function ensureDir(dirPath: string): void {
  fs.mkdirSync(dirPath, { recursive: true });
}

export function writeFile(filePath: string, content: string): void {
  ensureDir(path.dirname(filePath));
  fs.writeFileSync(filePath, content, 'utf-8');
}

// ---- Scan result utilities ----------------------------------

export function mergeScannerResults(primary: ScannerResult, secondary: ScannerResult): ScannerResult {
  const findings = [...primary.findings, ...secondary.findings];

  return {
    ecosystem: primary.ecosystem,
    scannedAt: primary.scannedAt,
    duration: primary.duration + secondary.duration,
    artifacts: {
      rules: [...primary.artifacts.rules, ...secondary.artifacts.rules],
      prompts: [...primary.artifacts.prompts, ...secondary.artifacts.prompts],
      skills: [...primary.artifacts.skills, ...secondary.artifacts.skills],
      agents: [...primary.artifacts.agents, ...secondary.artifacts.agents],
      mcpConfigs: [...primary.artifacts.mcpConfigs, ...secondary.artifacts.mcpConfigs],
      hooks: [...primary.artifacts.hooks, ...secondary.artifacts.hooks],
      settings: [...primary.artifacts.settings, ...secondary.artifacts.settings],
    },
    findings,
    stats: {
      filesScanned: primary.stats.filesScanned + secondary.stats.filesScanned,
      artifactsFound: primary.stats.artifactsFound + secondary.stats.artifactsFound,
      findingsCount: countSeverity(findings),
    },
  };
}

export function globalScanRootsFor(ecosystem: AIEcosystem): string[] {
  const home = os.homedir();

  switch (ecosystem) {
    case 'cursor':
    case 'claude':
    case 'codex':
    case 'gemini':
    case 'vscode':
      return [home];
    default:
      return [];
  }
}

export async function mergeGlobalScannerResults(
  result: ScannerResult,
  options: ScannerOptions,
  scanRoot: (rootDir: string) => Promise<ScannerResult>
): Promise<ScannerResult> {
  if (!options.includeGlobal) return result;

  let merged = result;
  for (const rootDir of globalScanRootsFor(result.ecosystem)) {
    if (path.resolve(rootDir) === path.resolve(options.rootDir)) continue;
    merged = mergeScannerResults(merged, await scanRoot(rootDir));
  }
  return merged;
}

// ---- Hash utilities -----------------------------------------

export function hashContent(content: string): string {
  return crypto.createHash('sha256').update(content).digest('hex').slice(0, 16);
}

export function hashFile(filePath: string): string {
  const content = readFileSafe(filePath);
  return content ? hashContent(content) : '';
}

// ---- Path utilities -----------------------------------------

export function normalizePath(p: string): string {
  return p.replace(/\\/g, '/');
}

export function relativePath(from: string, to: string): string {
  return normalizePath(path.relative(from, to));
}

export function resolveGlob(pattern: string, cwd: string): string[] {
  // Simple synchronous glob without external dep for safety
  const results: string[] = [];
  const parts = pattern.split('/');
  const walkDir = (dir: string, remainingParts: string[]): void => {
    if (remainingParts.length === 0) return;
    const [head, ...rest] = remainingParts;
    if (!head) return;
    try {
      if (head === '**') {
        walkDir(dir, rest);
      }

      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (head === '**') {
          if (entry.isDirectory()) {
            walkDir(path.join(dir, entry.name), remainingParts);
          }
        } else if (matchGlobPart(entry.name, head)) {
          if (rest.length === 0 && entry.isFile()) {
            results.push(normalizePath(path.join(dir, entry.name)));
          } else if (entry.isDirectory()) {
            walkDir(path.join(dir, entry.name), rest);
          }
        }
      }
    } catch {
      // Skip unreadable dirs
    }
  };
  walkDir(cwd, parts);
  return [...new Set(results)];
}

function matchGlobPart(name: string, pattern: string): boolean {
  if (pattern === '*') return true;
  if (!pattern.includes('*')) return name === pattern;
  const escaped = pattern.replace(/\./g, '\\.').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`).test(name);
}

// ---- ID generation ------------------------------------------

let _idCounter = 0;
export function generateId(prefix: string = 'finding'): string {
  return `${prefix}-${Date.now()}-${++_idCounter}`;
}

// ---- Severity helpers ---------------------------------------

export function compareSeverity(a: Severity, b: Severity): number {
  const order: Record<Severity, number> = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };
  return order[b] - order[a];
}

export function countSeverity(findings: Array<{ severity: Severity }>): Record<Severity, number> {
  return findings.reduce(
    (acc, finding) => ({ ...acc, [finding.severity]: (acc[finding.severity] ?? 0) + 1 }),
    { critical: 0, high: 0, medium: 0, low: 0, info: 0 }
  );
}

export function severityColor(severity: Severity): string {
  const colors: Record<Severity, string> = {
    critical: '\x1b[31m', // red
    high: '\x1b[33m',     // yellow
    medium: '\x1b[34m',   // blue
    low: '\x1b[36m',      // cyan
    info: '\x1b[37m',     // white
  };
  return colors[severity];
}

export const RESET = '\x1b[0m';
export const BOLD = '\x1b[1m';
export const DIM = '\x1b[2m';

// ---- JSON utilities -----------------------------------------

export function parseJSON<T = unknown>(content: string): T | null {
  try {
    return JSON.parse(content) as T;
  } catch {
    return null;
  }
}

export function parseJSONFile<T = unknown>(filePath: string): T | null {
  const content = readFileSafe(filePath);
  return content ? parseJSON<T>(content) : null;
}

// ---- Token estimation ---------------------------------------

export function estimateTokens(text: string): number {
  // Rough approximation: ~4 chars per token
  return Math.ceil(text.length / 4);
}

// ---- String utilities ---------------------------------------

export function truncate(str: string, maxLen: number): string {
  if (str.length <= maxLen) return str;
  return str.slice(0, maxLen - 3) + '...';
}

export function extractVariables(template: string): string[] {
  const matches = template.matchAll(/\{\{?\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}?\}/g);
  return [...new Set([...matches].map((m) => m[1]).filter(Boolean))] as string[];
}

// ---- Ecosystem detection ------------------------------------

export function detectEcosystem(filePath: string): AIEcosystem {
  const normalized = normalizePath(filePath).toLowerCase();
  if (normalized.includes('.cursor/')) return 'cursor';
  if (normalized.includes('.claude/')) return 'claude';
  if (normalized.includes('.gemini/')) return 'gemini';
  if (normalized.includes('.codex/') || normalized.includes('.agents/')) return 'codex';
  if (normalized.includes('.vscode/')) return 'vscode';
  if (normalized.endsWith('/package.json')) return 'npm';
  if (normalized.includes('.cline/') || normalized.includes('cline')) return 'cline';
  if (normalized.includes('.roo/') || normalized.includes('roocode')) return 'roocode';
  if (normalized.includes('.windsurf/')) return 'windsurf';
  if (normalized.includes('.aider') || normalized.includes('aider')) return 'aider';
  if (normalized.includes('.continue/')) return 'continue';
  if (normalized.includes('mcp') || normalized.includes('.mcp')) return 'mcp';
  return 'unknown';
}

// ---- Timer --------------------------------------------------

export function createTimer(): () => number {
  const start = Date.now();
  return () => Date.now() - start;
}

// ---- Async batching -----------------------------------------

export async function batchAsync<T, R>(
  items: T[],
  fn: (item: T) => Promise<R>,
  batchSize: number = 10
): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize);
    const batchResults = await Promise.all(batch.map(fn));
    results.push(...batchResults);
  }
  return results;
}
