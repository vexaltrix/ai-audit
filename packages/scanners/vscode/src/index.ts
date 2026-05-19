import * as path from 'node:path';
import type {
  AIEcosystem,
  ScannerOptions,
  ScannerResult,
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
  normalizePath,
} from '@ai-audit/utils';

export class VSCodeScanner {
  readonly ecosystem: AIEcosystem = 'vscode';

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
    let filesScanned = 0;

    const vscodeDir = path.join(options.rootDir, '.vscode');

    // ---- .vscode/settings.json ------------------------------
    const settingsPath = path.join(vscodeDir, 'settings.json');
    if (fileExists(vscodeDir) && fileExists(settingsPath)) {
      filesScanned++;
      const content = readFileSafe(settingsPath);
      if (content) {
        const parsed = parseJSON<Record<string, unknown>>(content);
        if (parsed) {
          artifacts.settings.push({
            id: generateId('vscode-settings'),
            name: 'VSCode Settings',
            path: normalizePath(settingsPath),
            ecosystem: 'vscode',
            type: 'settings',
            format: 'json',
            size: getFileSize(settingsPath),
            hash: hashFile(settingsPath),
            lastModified: getLastModified(settingsPath),
            parsed,
          });

          // Detect Cline configuration
          const clineConfig = extractNamespacedConfig(parsed, 'cline');
          if (clineConfig) {
            findings.push({
              id: generateId('vscode'),
              severity: 'info',
              category: 'best-practice',
              title: 'Cline configuration detected in VSCode settings',
              description: 'Cline AI extension settings found in .vscode/settings.json.',
              location: { file: normalizePath(settingsPath) },
            });
          }

          // Detect Continue config
          const continueConfig = extractNamespacedConfig(parsed, 'continue');
          if (continueConfig) {
            findings.push({
              id: generateId('vscode'),
              severity: 'info',
              category: 'best-practice',
              title: 'Continue extension configuration detected',
              description: 'Continue AI extension settings found.',
              location: { file: normalizePath(settingsPath) },
            });
          }

          // Check for API keys in settings
          for (const [key, value] of Object.entries(parsed)) {
            if (
              typeof value === 'string' &&
              value.length > 20 &&
              (key.toLowerCase().includes('apikey') ||
                key.toLowerCase().includes('api_key') ||
                key.toLowerCase().includes('token') ||
                key.toLowerCase().includes('secret'))
            ) {
              findings.push({
                id: generateId('vscode'),
                severity: 'critical',
                category: 'security',
                title: 'Potential API key in VSCode settings',
                description: `Key "${key}" may contain a hardcoded API key or token.`,
                location: { file: normalizePath(settingsPath) },
                suggestion: 'Store API keys in environment variables or a secrets manager, not in settings.json.',
              });
            }
          }
        }
      }
    }

    // ---- .vscode/extensions.json ----------------------------
    const extensionsPath = path.join(vscodeDir, 'extensions.json');
    if (fileExists(vscodeDir) && fileExists(extensionsPath)) {
      filesScanned++;
      const content = readFileSafe(extensionsPath);
      if (content) {
        const parsed = parseJSON<{ recommendations?: string[] }>(content);
        if (parsed?.recommendations) {
          const aiExtensions = parsed.recommendations.filter(isAIExtension);
          if (aiExtensions.length > 5) {
            findings.push({
              id: generateId('vscode'),
              severity: 'low',
              category: 'performance',
              title: 'Many AI extensions recommended',
              description: `${aiExtensions.length} AI-related extensions are recommended: ${aiExtensions.join(', ')}`,
              location: { file: normalizePath(extensionsPath) },
              suggestion: 'Having many AI extensions can cause conflicts and slow down VSCode.',
            });
          }
        }
      }
    }

    // ---- Cline rules (.clinerules) --------------------------
    const clineRulesPath = path.join(options.rootDir, '.clinerules');
    if (fileExists(clineRulesPath)) {
      filesScanned++;
      const content = readFileSafe(clineRulesPath);
      if (content) {
        artifacts.rules.push({
          id: generateId('cline-rule'),
          name: '.clinerules',
          path: normalizePath(clineRulesPath),
          ecosystem: 'cline',
          type: 'rule',
          content,
          format: 'markdown',
          size: Buffer.byteLength(content, 'utf-8'),
          hash: '',
          lastModified: getLastModified(clineRulesPath),
        });
      }
    }

    // ---- Windsurf rules (.windsurfrules) --------------------
    const windsurfRulesPath = path.join(options.rootDir, '.windsurfrules');
    if (fileExists(windsurfRulesPath)) {
      filesScanned++;
      const content = readFileSafe(windsurfRulesPath);
      if (content) {
        artifacts.rules.push({
          id: generateId('windsurf-rule'),
          name: '.windsurfrules',
          path: normalizePath(windsurfRulesPath),
          ecosystem: 'windsurf',
          type: 'rule',
          content,
          format: 'markdown',
          size: Buffer.byteLength(content, 'utf-8'),
          hash: '',
          lastModified: getLastModified(windsurfRulesPath),
        });
      }
    }

    // ---- Continue config (.continue/) -----------------------
    const continueDir = path.join(options.rootDir, '.continue');
    if (fileExists(continueDir)) {
      const configPath = path.join(continueDir, 'config.json');
      if (fileExists(configPath)) {
        filesScanned++;
        const content = readFileSafe(configPath);
        if (content) {
          const parsed = parseJSON<Record<string, unknown>>(content);
          if (parsed) {
            artifacts.settings.push({
              id: generateId('continue-config'),
              name: 'Continue Config',
              path: normalizePath(configPath),
              ecosystem: 'continue',
              type: 'settings',
              format: 'json',
              size: getFileSize(configPath),
              hash: hashFile(configPath),
              lastModified: getLastModified(configPath),
              parsed,
            });
          }
        }
      }
    }

    let result: ScannerResult = {
      ecosystem: 'vscode',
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

function extractNamespacedConfig(
  settings: Record<string, unknown>,
  namespace: string
): Record<string, unknown> | null {
  const keys = Object.keys(settings).filter((k) => k.startsWith(`${namespace}.`));
  if (keys.length === 0) return null;
  return Object.fromEntries(keys.map((k) => [k, settings[k]]));
}

function isAIExtension(ext: string): boolean {
  const aiKeywords = ['copilot', 'cline', 'claude', 'gemini', 'continue', 'windsurf', 'aider', 'ai', 'gpt'];
  return aiKeywords.some((kw) => ext.toLowerCase().includes(kw));
}

function countBySeverity(findings: ScanFinding[]) {
  return findings.reduce(
    (acc, f) => ({ ...acc, [f.severity]: (acc[f.severity] ?? 0) + 1 }),
    { critical: 0, high: 0, medium: 0, low: 0, info: 0 }
  );
}
