import * as path from 'node:path';
import * as fs from 'node:fs';
import type {
  AgentArtifact,
  AIEcosystem,
  ArtifactMap,
  MCPConfigArtifact,
  MCPServerConfig,
  RuleArtifact,
  ScanFinding,
  ScannerOptions,
  ScannerResult,
  SettingsArtifact,
  SkillArtifact,
} from '@ai-audit/types';
import {
  createTimer,
  fileExists,
  generateId,
  getFileSize,
  getLastModified,
  hashFile,
  mergeGlobalScannerResults,
  normalizePath,
  parseJSON,
  readFileSafe,
} from '@ai-audit/utils';

const TEXT_EXTENSIONS = new Set(['.md', '.mdc', '.txt']);
const CONFIG_EXTENSIONS = new Set(['.json', '.jsonc']);
const IGNORED_DIRS = new Set([
  '.tmp',
  'ambient-suggestions',
  'cache',
  'computer-use',
  'dist',
  'log',
  'logs',
  'node_modules',
  'plugins',
  'sessions',
  'shell_snapshots',
  'sqlite',
  'tmp',
  'vendor_imports',
]);

export class CodexScanner {
  readonly ecosystem: AIEcosystem = 'codex';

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

    const codexDir = path.join(options.rootDir, '.codex');
    const agentsDir = path.join(options.rootDir, '.agents');
    const seen = new Set<string>();

    for (const scanDir of [codexDir, agentsDir]) {
      if (!fileExists(scanDir)) continue;
      for (const filePath of findSupportedFiles(scanDir)) {
        if (seen.has(filePath)) continue;
        seen.add(filePath);
        filesScanned++;
        scanWorkspaceFile(filePath, artifacts, findings);
      }
    }

    let result: ScannerResult = {
      ecosystem: 'codex',
      scannedAt: new Date(),
      duration: timer(),
      artifacts,
      findings,
      stats: {
        filesScanned,
        artifactsFound:
          artifacts.rules.length +
          artifacts.prompts.length +
          artifacts.skills.length +
          artifacts.agents.length +
          artifacts.mcpConfigs.length +
          artifacts.settings.length,
        findingsCount: countBySeverity(findings),
      },
    };

    return mergeGlobalScannerResults(result, options, (rootDir) => this.scan({ rootDir }));
  }
}

function scanWorkspaceFile(
  filePath: string,
  artifacts: ArtifactMap,
  findings: ScanFinding[]
): void {
  const content = readFileSafe(filePath);
  if (!content) return;

  const normalized = normalizePath(filePath).toLowerCase();
  const basename = path.basename(filePath).toLowerCase();

  if (basename === 'agents.md' || basename === 'agent.md' || normalized.includes('/agents/')) {
    artifacts.agents.push(makeAgent(filePath, content));
    return;
  }

  if (normalized.includes('/skills/') && TEXT_EXTENSIONS.has(path.extname(filePath).toLowerCase())) {
    artifacts.skills.push(makeSkill(filePath, content));
    return;
  }

  if (basename === 'mcp.json' || basename === 'mcp-config.json') {
    const mcpConfig = parseMcpConfig(filePath, content, findings);
    if (mcpConfig) artifacts.mcpConfigs.push(mcpConfig);
    return;
  }

  if (CONFIG_EXTENSIONS.has(path.extname(filePath).toLowerCase())) {
    const settings = parseSettings(filePath, content, findings);
    if (settings) artifacts.settings.push(settings);
    return;
  }

  if (TEXT_EXTENSIONS.has(path.extname(filePath).toLowerCase())) {
    artifacts.rules.push(makeRule(filePath, content));
  }
}

function findSupportedFiles(rootDir: string): string[] {
  const results: string[] = [];

  const walk = (dir: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const entryPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(entry.name)) {
          walk(entryPath);
        }
        continue;
      }

      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (TEXT_EXTENSIONS.has(ext) || CONFIG_EXTENSIONS.has(ext)) {
        results.push(normalizePath(entryPath));
      }
    }
  };

  walk(rootDir);
  return results;
}

function makeRule(filePath: string, content: string): RuleArtifact {
  return {
    id: generateId('codex-rule'),
    name: path.basename(filePath, path.extname(filePath)),
    path: normalizePath(filePath),
    ecosystem: 'codex',
    type: 'rule',
    content,
    format: 'markdown',
    size: Buffer.byteLength(content, 'utf-8'),
    hash: hashFile(filePath),
    lastModified: getLastModified(filePath),
  };
}

function makeSkill(filePath: string, content: string): SkillArtifact {
  const skill: SkillArtifact = {
    id: generateId('codex-skill'),
    name: path.basename(filePath, path.extname(filePath)),
    path: normalizePath(filePath),
    ecosystem: 'codex',
    type: 'skill',
    content,
    size: Buffer.byteLength(content, 'utf-8'),
    hash: hashFile(filePath),
    lastModified: getLastModified(filePath),
  };

  const description = content.match(/^description:\s*(.+)$/m)?.[1]?.trim();
  if (description) skill.description = description;

  return skill;
}

function makeAgent(filePath: string, content: string): AgentArtifact {
  const config = parseJSON<Record<string, unknown>>(content) ?? {};
  const agent: AgentArtifact = {
    id: generateId('codex-agent'),
    name: path.basename(filePath, path.extname(filePath)),
    path: normalizePath(filePath),
    ecosystem: 'codex',
    type: 'agent',
    config,
    size: Buffer.byteLength(content, 'utf-8'),
    hash: hashFile(filePath),
    lastModified: getLastModified(filePath),
  };

  const model = config['model'];
  if (typeof model === 'string') agent.model = model;

  const tools = config['tools'];
  if (Array.isArray(tools)) {
    agent.tools = tools.filter((tool): tool is string => typeof tool === 'string');
  }

  if (TEXT_EXTENSIONS.has(path.extname(filePath).toLowerCase())) {
    agent.systemPrompt = content;
  }

  return agent;
}

function parseSettings(
  filePath: string,
  content: string,
  findings: ScanFinding[]
): SettingsArtifact | null {
  const parsed = parseJSON<Record<string, unknown>>(content);
  if (!parsed) {
    findings.push({
      id: generateId('codex'),
      severity: 'high',
      category: 'misconfiguration',
      title: 'Invalid Codex JSON config',
      description: `${path.basename(filePath)} is not valid JSON.`,
      location: { file: normalizePath(filePath) },
      suggestion: 'Fix JSON syntax errors.',
    });
    return null;
  }

  return {
    id: generateId('codex-settings'),
    name: path.basename(filePath),
    path: normalizePath(filePath),
    ecosystem: 'codex',
    type: 'settings',
    format: 'json',
    parsed,
    size: getFileSize(filePath),
    hash: hashFile(filePath),
    lastModified: getLastModified(filePath),
  };
}

function parseMcpConfig(
  filePath: string,
  content: string,
  findings: ScanFinding[]
): MCPConfigArtifact | null {
  const parsed = parseJSON<{ mcpServers?: Record<string, unknown> }>(content);
  if (!parsed) {
    findings.push({
      id: generateId('codex'),
      severity: 'high',
      category: 'misconfiguration',
      title: 'Invalid Codex MCP config',
      description: `${path.basename(filePath)} is not valid JSON.`,
      location: { file: normalizePath(filePath) },
      suggestion: 'Fix JSON syntax errors.',
    });
    return null;
  }

  const servers: MCPServerConfig[] = [];
  for (const [name, rawConfig] of Object.entries(parsed.mcpServers ?? {})) {
    const cfg = rawConfig as Record<string, unknown>;
    const server: MCPServerConfig = {
      name,
      type: typeof cfg['url'] === 'string' ? 'sse' : 'stdio',
    };
    if (typeof cfg['command'] === 'string') server.command = cfg['command'];
    if (Array.isArray(cfg['args'])) {
      server.args = cfg['args'].filter((arg): arg is string => typeof arg === 'string');
    }
    if (isStringRecord(cfg['env'])) server.env = cfg['env'];
    if (typeof cfg['url'] === 'string') server.url = cfg['url'];
    servers.push(server);
  }

  return {
    id: generateId('codex-mcp'),
    name: path.basename(filePath),
    path: normalizePath(filePath),
    ecosystem: 'codex',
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
