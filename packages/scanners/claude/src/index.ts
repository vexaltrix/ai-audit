import * as path from 'node:path';
import type {
  AIEcosystem,
  ScannerOptions,
  ScannerResult,
  RuleArtifact,
  SkillArtifact,
  HookArtifact,
  MCPConfigArtifact,
  MCPServerConfig,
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

export class ClaudeScanner {
  readonly ecosystem: AIEcosystem = 'claude';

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

    const claudeDir = path.join(options.rootDir, '.claude');

    // ---- CLAUDE.md (project rules) --------------------------
    const claudeMdPath = path.join(options.rootDir, 'CLAUDE.md');
    if (fileExists(claudeMdPath)) {
      filesScanned++;
      const content = readFileSafe(claudeMdPath);
      if (content) {
        artifacts.rules.push(makeRule('CLAUDE.md', claudeMdPath, content));
        validateRuleContent(claudeMdPath, content, findings);
      }
    }

    // ---- .claude/CLAUDE.md ----------------------------------
    const claudeDirMd = path.join(claudeDir, 'CLAUDE.md');
    if (fileExists(claudeDirMd)) {
      filesScanned++;
      const content = readFileSafe(claudeDirMd);
      if (content) {
        artifacts.rules.push(makeRule('CLAUDE.md (project)', claudeDirMd, content));
      }
    }

    // ---- .claude/skills/ ------------------------------------
    const skillsDir = path.join(claudeDir, 'skills');
    if (fileExists(skillsDir)) {
      const skillFiles = resolveGlob('**/*.md', skillsDir);
      for (const filePath of skillFiles) {
        filesScanned++;
        const content = readFileSafe(filePath);
        if (!content) continue;
        const skill = parseSkill(filePath, content);
        artifacts.skills.push(skill);
      }
    }

    // ---- .claude/hooks/ -------------------------------------
    const hooksConfigPath = path.join(claudeDir, 'hooks.json');
    if (fileExists(hooksConfigPath)) {
      filesScanned++;
      const content = readFileSafe(hooksConfigPath);
      if (content) {
        const parsed = parseJSON<{ hooks?: Array<Record<string, unknown>> }>(content);
        if (parsed?.hooks) {
          for (const hook of parsed.hooks) {
            artifacts.hooks.push(parseHook(hooksConfigPath, hook));
          }
        } else if (!parsed) {
          findings.push({
            id: generateId('claude'),
            severity: 'high',
            category: 'misconfiguration',
            title: 'Invalid hooks.json',
            description: 'The .claude/hooks.json file contains invalid JSON.',
            location: { file: normalizePath(hooksConfigPath) },
            suggestion: 'Validate JSON syntax in hooks.json.',
          });
        }
      }
    }

    // ---- .claude/settings.json ------------------------------
    const settingsPath = path.join(claudeDir, 'settings.json');
    if (fileExists(settingsPath)) {
      filesScanned++;
      const content = readFileSafe(settingsPath);
      if (content) {
        const parsed = parseJSON<Record<string, unknown>>(content);
        if (parsed) {
          artifacts.settings.push({
            id: generateId('claude-settings'),
            name: 'Claude Settings',
            path: normalizePath(settingsPath),
            ecosystem: 'claude',
            type: 'settings',
            format: 'json',
            size: getFileSize(settingsPath),
            hash: hashFile(settingsPath),
            lastModified: getLastModified(settingsPath),
            parsed,
          });

          // Check for dangerous hook permissions
          const permissions = parsed['permissions'] as Record<string, unknown> | undefined;
          if (permissions?.['allow']?.toString().includes('Bash')) {
            findings.push({
              id: generateId('claude'),
              severity: 'high',
              category: 'security',
              title: 'Broad bash permission granted',
              description: 'Bash tool is allowed without restrictions in Claude settings.',
              location: { file: normalizePath(settingsPath) },
              suggestion: 'Restrict bash permissions using allowedTools with specific patterns.',
            });
          }
        }
      }
    }

    // ---- MCP config (claude_desktop_config.json) ------------
    const mcpConfigPaths = [
      path.join(options.rootDir, 'claude_desktop_config.json'),
      path.join(claudeDir, 'mcp.json'),
    ];

    for (const mcpPath of mcpConfigPaths) {
      if (fileExists(mcpPath)) {
        filesScanned++;
        const mcpConfig = parseMcpConfig(mcpPath, findings);
        if (mcpConfig) {
          artifacts.mcpConfigs.push(mcpConfig);
        }
      }
    }

    let result: ScannerResult = {
      ecosystem: 'claude',
      scannedAt: new Date(),
      duration: timer(),
      artifacts,
      findings,
      stats: {
        filesScanned,
        artifactsFound:
          artifacts.rules.length +
          artifacts.skills.length +
          artifacts.hooks.length +
          artifacts.mcpConfigs.length +
          artifacts.settings.length,
        findingsCount: countBySeverity(findings),
      },
    };

    return mergeGlobalScannerResults(result, options, (rootDir) => this.scan({ rootDir }));
  }
}

// ---- Helpers ------------------------------------------------

function makeRule(name: string, filePath: string, content: string): RuleArtifact {
  return {
    id: generateId('claude-rule'),
    name,
    path: normalizePath(filePath),
    ecosystem: 'claude',
    type: 'rule',
    content,
    format: 'markdown',
    size: Buffer.byteLength(content, 'utf-8'),
    hash: '',
    lastModified: getLastModified(filePath),
  };
}

function validateRuleContent(filePath: string, content: string, findings: ScanFinding[]): void {
  if (content.length > 100_000) {
    findings.push({
      id: generateId('claude'),
      severity: 'medium',
      category: 'performance',
      title: 'CLAUDE.md is very large',
      description: `CLAUDE.md exceeds 100KB (${Math.round(content.length / 1024)}KB). This consumes significant context window.`,
      location: { file: normalizePath(filePath) },
      suggestion: 'Move detailed instructions to skill files and reference them from CLAUDE.md.',
    });
  }

  // Check for potential prompt injection markers
  const injectionPatterns = [
    /ignore previous instructions/i,
    /disregard.*above/i,
    /system prompt/i,
  ];
  for (const pattern of injectionPatterns) {
    if (pattern.test(content)) {
      findings.push({
        id: generateId('claude'),
        severity: 'critical',
        category: 'security',
        title: 'Potential prompt injection detected',
        description: `Suspicious pattern found in ${path.basename(filePath)}: "${pattern.source}"`,
        location: { file: normalizePath(filePath) },
        suggestion: 'Review this content for unauthorized prompt injection.',
      });
    }
  }
}

function parseSkill(filePath: string, content: string): SkillArtifact {
  const descMatch = content.match(/^description:\s*(.+)$/m);
  const triggerMatch = content.match(/^triggers?:\s*(.+)$/m);

  const skill: SkillArtifact = {
    id: generateId('claude-skill'),
    name: path.basename(filePath, '.md'),
    path: normalizePath(filePath),
    ecosystem: 'claude',
    type: 'skill',
    content,
    size: Buffer.byteLength(content, 'utf-8'),
    hash: '',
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

function parseHook(filePath: string, hook: Record<string, unknown>): HookArtifact {
  const parsedHook: HookArtifact = {
    id: generateId('claude-hook'),
    name: String(hook['name'] ?? 'unnamed-hook'),
    path: normalizePath(filePath),
    ecosystem: 'claude',
    type: 'hook',
    hookType: (hook['type'] as HookArtifact['hookType']) ?? 'custom',
    action: JSON.stringify(hook['command'] ?? hook['action'] ?? ''),
    size: 0,
    hash: '',
    lastModified: getLastModified(filePath),
  };

  if (typeof hook['matcher'] === 'string') {
    parsedHook.trigger = hook['matcher'];
  }

  return parsedHook;
}

function parseMcpConfig(filePath: string, findings: ScanFinding[]): MCPConfigArtifact | null {
  const content = readFileSafe(filePath);
  if (!content) return null;

  const parsed = parseJSON<{ mcpServers?: Record<string, unknown> }>(content);
  if (!parsed) {
    findings.push({
      id: generateId('claude'),
      severity: 'high',
      category: 'misconfiguration',
      title: 'Invalid MCP config JSON',
      description: `${path.basename(filePath)} contains invalid JSON.`,
      location: { file: normalizePath(filePath) },
      suggestion: 'Fix JSON syntax errors.',
    });
    return null;
  }

  const servers: MCPServerConfig[] = [];
  const rawServers = parsed.mcpServers ?? {};

  for (const [name, rawConfig] of Object.entries(rawServers)) {
    const cfg = rawConfig as Record<string, unknown>;
    const serverConfig: MCPServerConfig = {
      name,
      type: cfg['url'] ? 'sse' : 'stdio',
    };
    if (typeof cfg['command'] === 'string') {
      serverConfig.command = cfg['command'];
    }
    if (Array.isArray(cfg['args'])) {
      serverConfig.args = cfg['args'].filter((arg): arg is string => typeof arg === 'string');
    }
    if (isStringRecord(cfg['env'])) {
      serverConfig.env = cfg['env'];
    }
    if (typeof cfg['url'] === 'string') {
      serverConfig.url = cfg['url'];
    }
    servers.push(serverConfig);

    // Check for secrets in env
    if (serverConfig.env) {
      for (const [key, value] of Object.entries(serverConfig.env)) {
        if (
          typeof value === 'string' &&
          value.length > 8 &&
          !value.startsWith('${') &&
          (key.toLowerCase().includes('key') ||
            key.toLowerCase().includes('token') ||
            key.toLowerCase().includes('secret'))
        ) {
          findings.push({
            id: generateId('claude'),
            severity: 'critical',
            category: 'security',
            title: 'Hardcoded secret in MCP config',
            description: `Environment variable "${key}" appears to contain a hardcoded secret.`,
            location: { file: normalizePath(filePath) },
            suggestion: `Use environment variable references like "\${${key}}" instead of hardcoded values.`,
          });
        }
      }
    }
  }

  return {
    id: generateId('claude-mcp'),
    name: path.basename(filePath),
    path: normalizePath(filePath),
    ecosystem: 'claude',
    type: 'mcp-config',
    servers,
    size: getFileSize(filePath),
    hash: hashFile(filePath),
    lastModified: getLastModified(filePath),
  };
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((entry) => typeof entry === 'string')
  );
}

function countBySeverity(findings: ScanFinding[]) {
  return findings.reduce(
    (acc, f) => ({ ...acc, [f.severity]: (acc[f.severity] ?? 0) + 1 }),
    { critical: 0, high: 0, medium: 0, low: 0, info: 0 }
  );
}
