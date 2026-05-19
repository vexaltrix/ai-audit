import * as path from 'node:path';
import type {
  AIEcosystem,
  ScannerOptions,
  ScannerResult,
  RuleArtifact,
  SkillArtifact,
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

export class GeminiScanner {
  readonly ecosystem: AIEcosystem = 'gemini';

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

    // ---- GEMINI.md ------------------------------------------
    const geminiMd = path.join(options.rootDir, 'GEMINI.md');
    if (fileExists(geminiMd)) {
      filesScanned++;
      const content = readFileSafe(geminiMd);
      if (content) {
        artifacts.rules.push(makeRule('GEMINI.md', geminiMd, content));
        if (content.length > 100_000) {
          findings.push({
            id: generateId('gemini'),
            severity: 'medium',
            category: 'performance',
            title: 'GEMINI.md is very large',
            description: `File is ${Math.round(content.length / 1024)}KB which consumes context window.`,
            location: { file: normalizePath(geminiMd) },
            suggestion: 'Keep GEMINI.md concise, offload details to separate files.',
          });
        }
      }
    }

    // ---- .gemini/ directory ---------------------------------
    const geminiDir = path.join(options.rootDir, '.gemini');
    if (fileExists(geminiDir)) {
      const settingsPath = path.join(geminiDir, 'settings.json');
      if (fileExists(settingsPath)) {
        filesScanned++;
        const content = readFileSafe(settingsPath);
        if (content) {
          const parsed = parseJSON<Record<string, unknown>>(content);
          if (parsed) {
            artifacts.settings.push({
              id: generateId('gemini-settings'),
              name: 'Gemini Settings',
              path: normalizePath(settingsPath),
              ecosystem: 'gemini',
              type: 'settings',
              format: 'json',
              size: getFileSize(settingsPath),
              hash: hashFile(settingsPath),
              lastModified: getLastModified(settingsPath),
              parsed,
            });

            // Check model selection
            if (parsed['model'] && String(parsed['model']).includes('flash')) {
              findings.push({
                id: generateId('gemini'),
                severity: 'info',
                category: 'best-practice',
                title: 'Using Flash model',
                description: 'Gemini Flash is fast but may have lower quality for complex tasks.',
                location: { file: normalizePath(settingsPath) },
                suggestion: 'Consider using Gemini Pro for complex coding tasks.',
              });
            }
          } else {
            findings.push({
              id: generateId('gemini'),
              severity: 'high',
              category: 'misconfiguration',
              title: 'Invalid Gemini settings.json',
              description: 'settings.json contains invalid JSON.',
              location: { file: normalizePath(settingsPath) },
              suggestion: 'Fix JSON syntax.',
            });
          }
        }
      }

      // Scan memory files
      const memoryFiles = resolveGlob('**/*.md', path.join(geminiDir, 'memories'));
      for (const filePath of memoryFiles) {
        filesScanned++;
        const content = readFileSafe(filePath);
        if (content) {
          artifacts.prompts.push({
            id: generateId('gemini-memory'),
            name: path.basename(filePath, '.md'),
            path: normalizePath(filePath),
            ecosystem: 'gemini',
            type: 'prompt',
            content,
            size: Buffer.byteLength(content, 'utf-8'),
            hash: '',
            lastModified: getLastModified(filePath),
          });
        }
      }

      // Scan Gemini skills. Each skill directory is represented by its SKILL.md.
      const skillFiles = resolveGlob('**/SKILL.md', path.join(geminiDir, 'skills'));
      for (const filePath of skillFiles) {
        filesScanned++;
        const content = readFileSafe(filePath);
        if (content) {
          artifacts.skills.push(parseSkill(filePath, content));
        }
      }
    }

    let result: ScannerResult = {
      ecosystem: 'gemini',
      scannedAt: new Date(),
      duration: timer(),
      artifacts,
      findings,
      stats: {
        filesScanned,
        artifactsFound:
          artifacts.rules.length +
          artifacts.settings.length +
          artifacts.prompts.length +
          artifacts.skills.length,
        findingsCount: countBySeverity(findings),
      },
    };

    return mergeGlobalScannerResults(result, options, (rootDir) => this.scan({ rootDir }));
  }
}

function parseSkill(filePath: string, content: string): SkillArtifact {
  const skillDir = path.basename(path.dirname(filePath));
  const descMatch = content.match(/^description:\s*(.+)$/m);
  const triggerMatch = content.match(/^triggers?:\s*(.+)$/m);

  const skill: SkillArtifact = {
    id: generateId('gemini-skill'),
    name: skillDir,
    path: normalizePath(filePath),
    ecosystem: 'gemini',
    type: 'skill',
    content,
    size: Buffer.byteLength(content, 'utf-8'),
    hash: hashFile(filePath),
    lastModified: getLastModified(filePath),
  };

  const description = descMatch?.[1]?.trim();
  if (description) {
    skill.description = description;
  }

  const triggers = triggerMatch?.[1]?.split(',').map((t) => t.trim()).filter(Boolean);
  if (triggers?.length) {
    skill.triggers = triggers;
  }

  return skill;
}

function makeRule(name: string, filePath: string, content: string): RuleArtifact {
  return {
    id: generateId('gemini-rule'),
    name,
    path: normalizePath(filePath),
    ecosystem: 'gemini',
    type: 'rule',
    content,
    format: 'markdown',
    size: Buffer.byteLength(content, 'utf-8'),
    hash: '',
    lastModified: getLastModified(filePath),
  };
}

function countBySeverity(findings: ScanFinding[]) {
  return findings.reduce(
    (acc, f) => ({ ...acc, [f.severity]: (acc[f.severity] ?? 0) + 1 }),
    { critical: 0, high: 0, medium: 0, low: 0, info: 0 }
  );
}
