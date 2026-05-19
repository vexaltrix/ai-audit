import type { AuditReport, RenderOptions, OutputFormat, Severity, ScanFinding } from '@ai-audit/types';
import { writeFile, severityColor, RESET, BOLD, DIM } from '@ai-audit/utils';

export class TreeRenderer {
  readonly format: OutputFormat = 'tree';

  async render(report: AuditReport, options: RenderOptions): Promise<string> {
    const color = options.color !== false;
    const lines: string[] = [];

    const c = (str: string, code: string) => (color ? `${code}${str}${RESET}` : str);
    const bold = (str: string) => c(str, BOLD);
    const dim = (str: string) => c(str, DIM);

    // ---- Header ---------------------------------------------
    lines.push('');
    lines.push(bold('🔍 AI Audit Report'));
    lines.push(dim(`   ${report.rootDir}`));
    lines.push('');

    // ---- Health Score ---------------------------------------
    const score = report.summary.healthScore;
    const scoreEmoji = score >= 80 ? '🟢' : score >= 60 ? '🟡' : score >= 40 ? '🟠' : '🔴';
    lines.push(`${scoreEmoji} Health Score: ${bold(String(score))}/100`);
    lines.push('');

    // ---- Summary Tree ---------------------------------------
    lines.push(bold('📊 Summary'));
    lines.push(`├── Files scanned:     ${report.summary.totalFiles}`);
    lines.push(`├── Artifacts found:   ${report.summary.totalArtifacts}`);
    lines.push(`├── Total findings:    ${report.summary.totalFindings}`);
    lines.push(`└── Ecosystems:        ${report.summary.ecosystemsFound.join(', ')}`);
    lines.push('');

    // ---- Findings by Severity -------------------------------
    lines.push(bold('🚨 Findings'));
    const severities: Severity[] = ['critical', 'high', 'medium', 'low', 'info'];
    const sevEmojis: Record<Severity, string> = {
      critical: '🔴',
      high: '🟠',
      medium: '🟡',
      low: '🔵',
      info: '⚪',
    };

    const allFindings: ScanFinding[] = [
      ...report.scanResults.flatMap((r) => r.findings),
      ...report.analyzerResults.flatMap((r) => r.findings),
    ];

    for (let i = 0; i < severities.length; i++) {
      const sev = severities[i]!;
      const count = report.summary.findingsBySeverity[sev];
      if (count === 0) continue;

      const isLast = i === severities.length - 1 || severities.slice(i + 1).every((s) => report.summary.findingsBySeverity[s] === 0);
      const connector = isLast ? '└──' : '├──';
      const childConnector = isLast ? '    ' : '│   ';

      const colorCode = color ? severityColor(sev) : '';
      lines.push(`${connector} ${sevEmojis[sev]} ${c(sev.toUpperCase(), colorCode)} (${count})`);

      if (options.verbose) {
        const sevFindings = allFindings.filter((f) => f.severity === sev);
        for (let j = 0; j < sevFindings.length; j++) {
          const finding = sevFindings[j]!;
          const isLastFinding = j === sevFindings.length - 1;
          const fc = isLastFinding ? '└──' : '├──';
          lines.push(`${childConnector}${fc} ${finding.title}`);
          lines.push(`${childConnector}${isLastFinding ? '    ' : '│   '}    ${dim(finding.location.file)}`);
          if (finding.suggestion) {
            lines.push(`${childConnector}${isLastFinding ? '    ' : '│   '}    💡 ${finding.suggestion}`);
          }
        }
      }
    }
    lines.push('');

    // ---- Ecosystem Trees ------------------------------------
    lines.push(bold('🌐 Ecosystems'));
    for (let i = 0; i < report.scanResults.length; i++) {
      const result = report.scanResults[i]!;
      const isLast = i === report.scanResults.length - 1;
      const connector = isLast ? '└──' : '├──';
      const childConn = isLast ? '    ' : '│   ';

      lines.push(`${connector} ${result.ecosystem}`);
      lines.push(`${childConn}├── rules:    ${result.artifacts.rules.length}`);
      lines.push(`${childConn}├── skills:   ${result.artifacts.skills.length}`);
      lines.push(`${childConn}├── prompts:  ${result.artifacts.prompts.length}`);
      lines.push(`${childConn}├── agents:   ${result.artifacts.agents.length}`);
      lines.push(`${childConn}├── mcp:      ${result.artifacts.mcpConfigs.length}`);
      lines.push(`${childConn}├── hooks:    ${result.artifacts.hooks.length}`);
      lines.push(`${childConn}├── settings: ${result.artifacts.settings.length}`);
      lines.push(`${childConn}└── findings: ${Object.values(result.stats.findingsCount).reduce((a, b) => a + b, 0)}`);
    }
    lines.push('');

    const content = lines.join('\n');

    if (options.outputPath) {
      // Strip ANSI for file output
      writeFile(options.outputPath, content.replace(/\x1b\[[0-9;]*m/g, ''));
    }

    return content;
  }
}
