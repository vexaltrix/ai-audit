import * as path from 'node:path';
import * as os from 'node:os';
import type {
  AIEcosystem,
  ScannerOptions,
  ScannerResult,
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
  normalizePath,
} from '@ai-audit/utils';

const MCP_CONFIG_LOCATIONS = [
  // Global configs per OS
  ...(os.platform() === 'darwin'
    ? [
        path.join(os.homedir(), 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json'),
        path.join(os.homedir(), 'Library', 'Application Support', 'Cursor', 'User', 'globalStorage', 'saoudrizwan.claude-dev', 'settings', 'cline_mcp_settings.json'),
      ]
    : os.platform() === 'win32'
    ? [
        path.join(os.homedir(), 'AppData', 'Roaming', 'Claude', 'claude_desktop_config.json'),
      ]
    : [
        path.join(os.homedir(), '.config', 'claude', 'claude_desktop_config.json'),
      ]),
];

const PROJECT_MCP_FILES = [
  'claude_desktop_config.json',
  '.claude/mcp.json',
  '.cursor/mcp.json',
  'mcp.json',
  '.mcp.json',
  'mcp-config.json',
];

const KNOWN_DANGEROUS_MCP_COMMANDS = [
  'rm', 'del', 'format', 'dd', 'mkfs', 'fdisk',
  'chmod 777', 'chown root', 'sudo',
  'nc -l', 'netcat',
  'curl | sh', 'wget | sh',
  'python -c', 'node -e',
];

export class McpScanner {
  readonly ecosystem: AIEcosystem = 'mcp';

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

    const configsToScan = [
      ...(options.includeGlobal ? MCP_CONFIG_LOCATIONS : []),
      ...PROJECT_MCP_FILES.map((f) => path.join(options.rootDir, f)),
    ];

    const seen = new Set<string>();

    for (const configPath of configsToScan) {
      if (seen.has(configPath) || !fileExists(configPath)) continue;
      seen.add(configPath);
      filesScanned++;

      const content = readFileSafe(configPath);
      if (!content) continue;

      const parsed = parseJSON<{ mcpServers?: Record<string, unknown> }>(content);
      if (!parsed) {
        findings.push({
          id: generateId('mcp'),
          severity: 'high',
          category: 'misconfiguration',
          title: 'Invalid MCP config file',
          description: `${configPath} is not valid JSON.`,
          location: { file: normalizePath(configPath) },
          suggestion: 'Fix JSON syntax errors.',
        });
        continue;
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

        // Security checks
        analyzeServerSecurity(serverConfig, configPath, findings);
      }

      // Check for duplicate server names across configs
      const serverNames = servers.map((s) => s.name);
      const duplicates = serverNames.filter((n, i) => serverNames.indexOf(n) !== i);
      for (const dup of duplicates) {
        findings.push({
          id: generateId('mcp'),
          severity: 'medium',
          category: 'misconfiguration',
          title: `Duplicate MCP server name: ${dup}`,
          description: `MCP server "${dup}" is defined multiple times.`,
          location: { file: normalizePath(configPath) },
          suggestion: 'Remove or rename duplicate MCP server entries.',
        });
      }

      artifacts.mcpConfigs.push({
        id: generateId('mcp-config'),
        name: path.basename(configPath),
        path: normalizePath(configPath),
        ecosystem: 'mcp',
        type: 'mcp-config',
        servers,
        size: getFileSize(configPath),
        hash: hashFile(configPath),
        lastModified: getLastModified(configPath),
      });
    }

    // Cross-config analysis: detect duplicate servers across multiple config files
    if (artifacts.mcpConfigs.length > 1) {
      detectCrossConfigDuplicates(artifacts.mcpConfigs, findings);
    }

    return {
      ecosystem: 'mcp',
      scannedAt: new Date(),
      duration: timer(),
      artifacts,
      findings,
      stats: {
        filesScanned,
        artifactsFound: artifacts.mcpConfigs.length,
        findingsCount: countBySeverity(findings),
      },
    };
  }
}

// ---- Security analysis --------------------------------------

function analyzeServerSecurity(
  server: MCPServerConfig,
  configPath: string,
  findings: ScanFinding[]
): void {
  const location = { file: normalizePath(configPath) };

  // Check for hardcoded secrets
  if (server.env) {
    for (const [key, value] of Object.entries(server.env)) {
      if (
        typeof value === 'string' &&
        value.length > 8 &&
        !value.startsWith('${') &&
        !value.startsWith('$(') &&
        isLikelySecret(key)
      ) {
        findings.push({
          id: generateId('mcp'),
          severity: 'critical',
          category: 'security',
          title: `Hardcoded secret in MCP server "${server.name}"`,
          description: `Environment variable "${key}" appears to contain a hardcoded credential.`,
          location,
          suggestion: `Replace with an environment variable reference: "\${${key}}"`,
        });
      }
    }
  }

  // Check for dangerous commands
  const fullCommand = [server.command, ...(server.args ?? [])].join(' ');
  for (const dangerousCmd of KNOWN_DANGEROUS_MCP_COMMANDS) {
    if (fullCommand.includes(dangerousCmd)) {
      findings.push({
        id: generateId('mcp'),
        severity: 'high',
        category: 'security',
        title: `Potentially dangerous MCP command in "${server.name}"`,
        description: `Server command contains potentially dangerous pattern: "${dangerousCmd}"`,
        location,
        suggestion: 'Review this MCP server command carefully before enabling it.',
        references: ['https://modelcontextprotocol.io/docs/concepts/security'],
      });
    }
  }

  // Check for remote URLs without https
  if (server.url && server.url.startsWith('http://')) {
    findings.push({
      id: generateId('mcp'),
      severity: 'high',
      category: 'security',
      title: `Insecure HTTP URL for MCP server "${server.name}"`,
      description: `MCP server "${server.name}" uses unencrypted HTTP: ${server.url}`,
      location,
      suggestion: 'Use HTTPS for all remote MCP server connections.',
    });
  }

  // Check for npx without version pinning (supply chain risk)
  if (server.command === 'npx' && server.args) {
    const hasVersion = server.args.some(
      (a) => a.includes('@') && !a.startsWith('@') && a.split('@').length > 1
    );
    const packageArg = server.args.find((a) => !a.startsWith('-'));
    if (packageArg && !hasVersion) {
      findings.push({
        id: generateId('mcp'),
        severity: 'medium',
        category: 'security',
        title: `Unpinned npx package for MCP server "${server.name}"`,
        description: `MCP server uses npx without a pinned version: "${packageArg}"`,
        location,
        suggestion: `Pin to a specific version: "${packageArg}@x.y.z" to prevent supply chain attacks.`,
      });
    }
  }
}

function detectCrossConfigDuplicates(
  configs: MCPConfigArtifact[],
  findings: ScanFinding[]
): void {
  const allServers = new Map<string, string[]>();
  for (const config of configs) {
    for (const server of config.servers) {
      const existing = allServers.get(server.name) ?? [];
      existing.push(config.path);
      allServers.set(server.name, existing);
    }
  }
  for (const [name, paths] of allServers) {
    if (paths.length > 1) {
      findings.push({
        id: generateId('mcp'),
        severity: 'low',
        category: 'duplication',
        title: `MCP server "${name}" defined in multiple config files`,
        description: `Server "${name}" appears in: ${paths.join(', ')}`,
        location: { file: paths[0] ?? '' },
        suggestion: 'Consolidate MCP server definitions to a single config file.',
      });
    }
  }
}

function isLikelySecret(key: string): boolean {
  const lower = key.toLowerCase();
  return (
    lower.includes('key') ||
    lower.includes('token') ||
    lower.includes('secret') ||
    lower.includes('password') ||
    lower.includes('passwd') ||
    lower.includes('credential') ||
    lower.includes('auth')
  );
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
