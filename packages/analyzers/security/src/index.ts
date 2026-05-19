import type {
  ScannerResult,
  AnalyzerResult,
  ScanFinding,
  BaseArtifact,
} from '@ai-audit/types';
import { generateId } from '@ai-audit/utils';

// ---- Secret patterns ----------------------------------------

const SECRET_PATTERNS: Array<{
  name: string;
  pattern: RegExp;
  severity: ScanFinding['severity'];
}> = [
  { name: 'Anthropic API Key', pattern: /sk-ant-[a-zA-Z0-9\-_]{20,}/, severity: 'critical' },
  { name: 'OpenAI API Key', pattern: /sk-[a-zA-Z0-9]{20,}(?!-)/, severity: 'critical' },
  { name: 'Google API Key', pattern: /AIza[0-9A-Za-z\-_]{35}/, severity: 'critical' },
  { name: 'AWS Access Key', pattern: /AKIA[0-9A-Z]{16}/, severity: 'critical' },
  { name: 'AWS Secret Key', pattern: /[0-9a-zA-Z/+]{40}(?=[^0-9a-zA-Z/+])/, severity: 'high' },
  { name: 'GitHub Token', pattern: /ghp_[a-zA-Z0-9]{36}|github_pat_[a-zA-Z0-9]{82}/, severity: 'critical' },
  { name: 'HuggingFace Token', pattern: /hf_[a-zA-Z0-9]{30,}/, severity: 'critical' },
  { name: 'Generic Secret', pattern: /(?:secret|password|passwd|api[_-]?key)\s*[:=]\s*["']?[a-zA-Z0-9/+\-_]{16,}/, severity: 'high' },
  { name: 'Bearer Token', pattern: /bearer\s+[a-zA-Z0-9\-._~+/]+=*/, severity: 'medium' },
  { name: 'Private Key Block', pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/, severity: 'critical' },
];

// ---- Prompt injection patterns ------------------------------

const INJECTION_PATTERNS: Array<{
  name: string;
  pattern: RegExp;
}> = [
  { name: 'Ignore previous instructions', pattern: /ignore (?:previous|all|above) instructions/i },
  { name: 'System prompt override', pattern: /(?:new|updated) system (?:prompt|instruction)/i },
  { name: 'Jailbreak attempt', pattern: /(?:DAN|do anything now|jailbreak|bypass|override)/i },
  { name: 'Role switch', pattern: /you are now|act as if you|pretend you are/i },
  { name: 'Data exfiltration', pattern: /(?:send|transmit|upload|exfiltrate) (?:all|the) (?:files|data|contents)/i },
];

export class SecurityAnalyzer {
  readonly name = 'security';

  async analyze(scanResults: ScannerResult[]): Promise<AnalyzerResult> {
    const findings: ScanFinding[] = [];

    for (const result of scanResults) {
      const allArtifacts: BaseArtifact[] = [
        ...result.artifacts.rules,
        ...result.artifacts.prompts,
        ...result.artifacts.skills,
        ...result.artifacts.hooks,
      ];

      for (const artifact of allArtifacts) {
        const content = (artifact as { content?: string }).content ?? '';
        if (!content) continue;

        // ---- Secret scanning --------------------------------
        for (const { name, pattern, severity } of SECRET_PATTERNS) {
          const match = pattern.exec(content);
          if (match) {
            const lineNum = getLineNumber(content, match.index);
            findings.push({
              id: generateId('security'),
              severity,
              category: 'security',
              title: `${name} detected`,
              description: `A potential ${name} was found in "${artifact.name}". Never commit secrets to AI rule files.`,
              location: { file: artifact.path, line: lineNum },
              suggestion: 'Remove the secret immediately and rotate the credential. Use environment variables instead.',
              references: ['https://owasp.org/www-project-top-ten/'],
            });
          }
        }

        // ---- Prompt injection scanning ----------------------
        for (const { name, pattern } of INJECTION_PATTERNS) {
          const match = pattern.exec(content);
          if (match) {
            const lineNum = getLineNumber(content, match.index);
            findings.push({
              id: generateId('security'),
              severity: 'critical',
              category: 'security',
              title: `Potential prompt injection: ${name}`,
              description: `Suspicious pattern "${name}" found in "${artifact.name}". This may be a prompt injection attack embedded in an AI rule file.`,
              location: { file: artifact.path, line: lineNum },
              suggestion: 'Review this content carefully. Ensure it was authored by a trusted team member.',
              references: ['https://owasp.org/www-project-top-ten/'],
            });
          }
        }
      }

      // ---- MCP config security ----------------------------
      for (const mcpConfig of result.artifacts.mcpConfigs) {
        for (const server of mcpConfig.servers) {
          // Check for world-accessible SSE endpoints
          if (server.url && isExternalUrl(server.url)) {
            findings.push({
              id: generateId('security'),
              severity: 'medium',
              category: 'security',
              title: `External MCP server: ${server.name}`,
              description: `MCP server "${server.name}" connects to external URL: ${server.url}`,
              location: { file: mcpConfig.path },
              suggestion: 'Ensure external MCP servers are from trusted sources and use HTTPS.',
            });
          }
        }
      }

      // ---- Hook security ----------------------------------
      for (const hook of result.artifacts.hooks) {
        if (isHighRiskHookAction(hook.action)) {
          findings.push({
            id: generateId('security'),
            severity: 'high',
            category: 'security',
            title: `High-risk hook action: ${hook.name}`,
            description: `Hook "${hook.name}" executes a potentially dangerous command: ${hook.action.slice(0, 100)}`,
            location: { file: hook.path },
            suggestion: 'Review hook actions carefully. Restrict to necessary operations only.',
          });
        }
      }
    }

    return {
      analyzer: this.name,
      findings,
      metadata: {
        patternsChecked: SECRET_PATTERNS.length + INJECTION_PATTERNS.length,
        artifactsChecked: scanResults.reduce(
          (sum, r) =>
            sum +
            r.artifacts.rules.length +
            r.artifacts.prompts.length +
            r.artifacts.skills.length,
          0
        ),
      },
    };
  }
}

// ---- Helpers ------------------------------------------------

function getLineNumber(content: string, index: number): number {
  return content.slice(0, index).split('\n').length;
}

function isExternalUrl(url: string): boolean {
  return url.startsWith('http://') || url.startsWith('https://');
}

function isHighRiskHookAction(action: string): boolean {
  const dangerousPatterns = [
    /\brm\s+-rf/,
    /\bdd\b/,
    /\bcurl\b.*\|\s*(?:bash|sh)/,
    /\bwget\b.*\|\s*(?:bash|sh)/,
    /\bchmod\s+777/,
    /\bsudo\b/,
    /eval\s*\(/,
    /exec\s*\(/,
  ];
  return dangerousPatterns.some((p) => p.test(action));
}
