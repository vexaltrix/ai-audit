import * as path from 'node:path';
import type {
  AIEcosystem,
  ScannerOptions,
  ScannerResult,
  RuleArtifact,
  SettingsArtifact,
  ScanFinding,
  ArtifactMap,
} from '@ai-audit/types';
import {
  fileExists,
  readFileSafe,
  getFileSize,
  getLastModified,
  hashFile,
  parseJSON,
  generateId,
  createTimer,
  mergeGlobalScannerResults,
  resolveGlob,
  normalizePath,
} from '@ai-audit/utils';

export class CursorScanner {
  readonly ecosystem: AIEcosystem = 'cursor';

  async scan(options: ScannerOptions): Promise<ScannerResult> {
    const timer = createTimer();
    const findings: ScanFinding[] = [];
    const artifacts: ArtifactMap = {
      rules: [],
      prompts: [],
      skills: [],
      agents: [],
      mcpConfigs: [],
      hooks: [],
      settings: [],
    };

    const cursorDir = path.join(options.rootDir, '.cursor');
    const rulesDir = path.join(cursorDir, 'rules');
    let filesScanned = 0;

    // ---- Scan .cursor/rules/ --------------------------------
    if (fileExists(rulesDir)) {
      const mdcFiles = resolveGlob('**/*.mdc', rulesDir);
      const mdFiles = resolveGlob('**/*.md', rulesDir);
      const allRuleFiles = [...mdcFiles, ...mdFiles];

      for (const filePath of allRuleFiles) {
        filesScanned++;
        const content = readFileSafe(filePath);
        if (!content) continue;

        const rule = parseCursorRule(filePath, content);
        artifacts.rules.push(rule);

        // Check for common issues
        if (content.length > 50_000) {
          findings.push({
            id: generateId('cursor'),
            severity: 'medium',
            category: 'performance',
            title: 'Oversized rule file',
            description: `Rule file exceeds 50KB which may degrade Cursor performance.`,
            location: { file: normalizePath(filePath) },
            suggestion: 'Split large rule files into smaller, focused rules.',
          });
        }

        if (!hasGlobPattern(content) && !isGlobalRule(filePath)) {
          findings.push({
            id: generateId('cursor'),
            severity: 'info',
            category: 'best-practice',
            title: 'Rule missing glob pattern',
            description: `Rule file has no glob pattern, so it applies globally.`,
            location: { file: normalizePath(filePath) },
            suggestion: 'Add a glob pattern to scope this rule to specific files.',
          });
        }
      }
    }

    // ---- Scan .cursor/settings.json ------------------------
    const settingsPath = path.join(cursorDir, 'settings.json');
    if (fileExists(settingsPath)) {
      filesScanned++;
      const content = readFileSafe(settingsPath);
      if (content) {
        const parsed = parseJSON<Record<string, unknown>>(content);
        if (parsed) {
          const settings: SettingsArtifact = {
            id: generateId('cursor-settings'),
            name: 'Cursor Settings',
            path: normalizePath(settingsPath),
            ecosystem: 'cursor',
            type: 'settings',
            format: 'json',
            size: getFileSize(settingsPath),
            hash: hashFile(settingsPath),
            lastModified: getLastModified(settingsPath),
            parsed,
          };
          artifacts.settings.push(settings);

          // Check for privacy-sensitive settings
          if (parsed['privacy'] === false || parsed['telemetry'] === true) {
            findings.push({
              id: generateId('cursor'),
              severity: 'info',
              category: 'security',
              title: 'Telemetry may be enabled',
              description: 'Cursor telemetry settings detected.',
              location: { file: normalizePath(settingsPath) },
              suggestion: 'Review telemetry settings for your organization.',
            });
          }
        } else {
          findings.push({
            id: generateId('cursor'),
            severity: 'high',
            category: 'misconfiguration',
            title: 'Invalid settings.json',
            description: 'The Cursor settings.json file is not valid JSON.',
            location: { file: normalizePath(settingsPath) },
            suggestion: 'Fix JSON syntax errors in settings.json.',
          });
        }
      }
    }

    // ---- Scan .cursor/mcp.json ------------------------------
    const mcpPath = path.join(cursorDir, 'mcp.json');
    if (fileExists(mcpPath)) {
      filesScanned++;
      const content = readFileSafe(mcpPath);
      if (content) {
        const parsed = parseJSON<{ mcpServers?: Record<string, unknown> }>(content);
        if (parsed?.mcpServers) {
          const serverCount = Object.keys(parsed.mcpServers).length;
          if (serverCount > 20) {
            findings.push({
              id: generateId('cursor'),
              severity: 'medium',
              category: 'performance',
              title: 'Too many MCP servers',
              description: `${serverCount} MCP servers configured. This may slow down Cursor startup.`,
              location: { file: normalizePath(mcpPath) },
              suggestion: 'Disable unused MCP servers.',
            });
          }
        }
      }
    }

    let result: ScannerResult = {
      ecosystem: 'cursor',
      scannedAt: new Date(),
      duration: timer(),
      artifacts,
      findings,
      stats: {
        filesScanned,
        artifactsFound: artifacts.rules.length + artifacts.settings.length,
        findingsCount: countBySeverity(findings),
      },
    };

    return mergeGlobalScannerResults(result, options, (rootDir) => this.scan({ rootDir }));
  }
}

// ---- Helpers ------------------------------------------------

function parseCursorRule(filePath: string, content: string): RuleArtifact {
  const globs = extractGlobs(content);
  const alwaysApply = content.includes('alwaysApply: true');

  return {
    id: generateId('cursor-rule'),
    name: path.basename(filePath, path.extname(filePath)),
    path: normalizePath(filePath),
    ecosystem: 'cursor',
    type: 'rule',
    content,
    format: filePath.endsWith('.mdc') ? 'markdown' : 'markdown',
    size: Buffer.byteLength(content, 'utf-8'),
    hash: '',
    lastModified: getLastModified(filePath),
    globs,
    alwaysApply,
  };
}

function extractGlobs(content: string): string[] {
  const globLine = content.match(/globs?:\s*(.+)/i);
  if (!globLine) return [];
  return globLine[1]
    .split(',')
    .map((g) => g.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean);
}

function hasGlobPattern(content: string): boolean {
  return /globs?\s*:/i.test(content);
}

function isGlobalRule(filePath: string): boolean {
  const name = path.basename(filePath).toLowerCase();
  return name.includes('global') || name.includes('always') || name.includes('base');
}

function countBySeverity(findings: ScanFinding[]) {
  return findings.reduce(
    (acc, f) => ({ ...acc, [f.severity]: (acc[f.severity] ?? 0) + 1 }),
    { critical: 0, high: 0, medium: 0, low: 0, info: 0 }
  );
}
