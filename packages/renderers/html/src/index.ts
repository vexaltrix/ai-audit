import type {
  AuditReport,
  RenderOptions,
  OutputFormat,
  ScanFinding,
  Severity,
} from '@ai-audit/types';
import { writeFile } from '@ai-audit/utils';

export class HtmlRenderer {
  readonly format: OutputFormat = 'html';

  async render(report: AuditReport, options: RenderOptions): Promise<string> {
    const allFindings: ScanFinding[] = [
      ...report.scanResults.flatMap((r) => r.findings),
      ...report.analyzerResults.flatMap((r) => r.findings),
    ].sort((a, b) => sevOrder(a.severity) - sevOrder(b.severity));

    const score = report.summary.healthScore;
    const scoreColor = score >= 80 ? '#10b981' : score >= 60 ? '#f59e0b' : score >= 40 ? '#f97316' : '#ef4444';

    const content = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>AI Audit Report — ${escHtml(report.rootDir)}</title>
<style>
  :root {
    --bg: #0f1117; --surface: #1a1d27; --border: #2d3144;
    --text: #e2e8f0; --text-dim: #8892a4; --accent: #6366f1;
    --critical: #ef4444; --high: #f97316; --medium: #f59e0b;
    --low: #3b82f6; --info: #6b7280;
    --success: #10b981;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: var(--bg); color: var(--text); font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; line-height: 1.6; }
  .container { max-width: 1100px; margin: 0 auto; padding: 2rem 1.5rem; }
  header { border-bottom: 1px solid var(--border); padding-bottom: 2rem; margin-bottom: 2rem; }
  h1 { font-size: 1.8rem; font-weight: 700; }
  h2 { font-size: 1.25rem; font-weight: 600; margin-bottom: 1rem; color: var(--text); }
  .meta { color: var(--text-dim); font-size: 0.875rem; margin-top: 0.5rem; }
  .meta code { background: var(--surface); border: 1px solid var(--border); border-radius: 4px; padding: 0.1rem 0.4rem; font-size: 0.8rem; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 1rem; margin-bottom: 2rem; }
  .card { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 1.25rem; }
  .card-title { font-size: 0.75rem; color: var(--text-dim); text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 0.5rem; }
  .card-value { font-size: 2rem; font-weight: 700; }
  .score-ring { display: flex; align-items: center; gap: 1rem; }
  .score-num { font-size: 3.5rem; font-weight: 800; color: ${scoreColor}; }
  .score-bar-wrap { flex: 1; background: var(--border); border-radius: 99px; height: 10px; overflow: hidden; }
  .score-bar { height: 100%; border-radius: 99px; background: ${scoreColor}; width: ${score}%; transition: width 1s ease; }
  .section { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 1.5rem; margin-bottom: 1.5rem; }
  .badge { display: inline-block; padding: 0.15rem 0.6rem; border-radius: 99px; font-size: 0.75rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; }
  .badge-critical { background: rgba(239,68,68,0.15); color: var(--critical); }
  .badge-high { background: rgba(249,115,22,0.15); color: var(--high); }
  .badge-medium { background: rgba(245,158,11,0.15); color: var(--medium); }
  .badge-low { background: rgba(59,130,246,0.15); color: var(--low); }
  .badge-info { background: rgba(107,114,128,0.15); color: var(--info); }
  .finding { border-left: 3px solid var(--border); padding: 0.75rem 1rem; margin-bottom: 0.75rem; border-radius: 0 8px 8px 0; }
  .finding-critical { border-color: var(--critical); background: rgba(239,68,68,0.05); }
  .finding-high { border-color: var(--high); background: rgba(249,115,22,0.05); }
  .finding-medium { border-color: var(--medium); background: rgba(245,158,11,0.05); }
  .finding-low { border-color: var(--low); background: rgba(59,130,246,0.05); }
  .finding-info { border-color: var(--info); background: rgba(107,114,128,0.05); }
  .finding-title { font-weight: 600; margin-bottom: 0.25rem; }
  .finding-location { font-size: 0.75rem; color: var(--text-dim); font-family: monospace; margin-bottom: 0.25rem; }
  .finding-desc { font-size: 0.875rem; color: var(--text-dim); }
  .finding-suggestion { font-size: 0.8rem; color: #818cf8; margin-top: 0.4rem; }
  .ecosystem-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 1rem; }
  .eco-card { border: 1px solid var(--border); border-radius: 8px; padding: 1rem; }
  .eco-name { font-weight: 700; text-transform: capitalize; margin-bottom: 0.5rem; }
  .eco-stat { font-size: 0.8rem; color: var(--text-dim); display: flex; justify-content: space-between; }
  table { width: 100%; border-collapse: collapse; font-size: 0.875rem; }
  th { text-align: left; padding: 0.5rem 0.75rem; color: var(--text-dim); border-bottom: 1px solid var(--border); font-weight: 500; }
  td { padding: 0.5rem 0.75rem; border-bottom: 1px solid rgba(45,49,68,0.5); }
  footer { text-align: center; color: var(--text-dim); font-size: 0.8rem; padding-top: 2rem; border-top: 1px solid var(--border); }
  .no-findings { text-align: center; padding: 3rem; color: var(--success); font-size: 1.1rem; }
  @media (max-width: 600px) { .grid { grid-template-columns: 1fr 1fr; } }
</style>
</head>
<body>
<div class="container">
  <header>
    <h1>🔍 AI Audit Report</h1>
    <div class="meta">
      Generated <strong>${report.generatedAt.toISOString()}</strong> in ${report.duration}ms
      &nbsp;·&nbsp; Root: <code>${escHtml(report.rootDir)}</code>
      &nbsp;·&nbsp; v${report.version}
    </div>
  </header>

  <div class="section">
    <h2>Health Score</h2>
    <div class="score-ring">
      <div class="score-num">${score}</div>
      <div>
        <div class="score-bar-wrap"><div class="score-bar"></div></div>
        <div style="font-size:0.8rem;color:var(--text-dim);margin-top:0.4rem">
          ${score >= 80 ? '✅ Excellent' : score >= 60 ? '⚠️ Good' : score >= 40 ? '🚧 Needs Attention' : '🚨 Critical Issues Found'}
        </div>
      </div>
    </div>
  </div>

  <div class="grid">
    <div class="card"><div class="card-title">Files Scanned</div><div class="card-value">${report.summary.totalFiles}</div></div>
    <div class="card"><div class="card-title">Artifacts Found</div><div class="card-value">${report.summary.totalArtifacts}</div></div>
    <div class="card"><div class="card-title">Total Findings</div><div class="card-value">${report.summary.totalFindings}</div></div>
    <div class="card"><div class="card-title">Ecosystems</div><div class="card-value" style="font-size:1.2rem">${report.summary.ecosystemsFound.join(', ')}</div></div>
  </div>

  <div class="grid">
    ${(['critical','high','medium','low','info'] as Severity[]).map((sev) => `
    <div class="card">
      <div class="card-title"><span class="badge badge-${sev}">${sev}</span></div>
      <div class="card-value" style="color:var(--${sev})">${report.summary.findingsBySeverity[sev]}</div>
    </div>`).join('')}
  </div>

  <div class="section">
    <h2>🚨 Findings</h2>
    ${allFindings.length === 0
      ? '<div class="no-findings">✅ No findings — your AI workspace looks clean!</div>'
      : allFindings.map((f) => `
    <div class="finding finding-${f.severity}">
      <div class="finding-title">
        <span class="badge badge-${f.severity}">${f.severity}</span>&nbsp;
        ${escHtml(f.title)}
      </div>
      <div class="finding-location">📁 ${escHtml(f.location.file)}${f.location.line ? `:${f.location.line}` : ''}</div>
      <div class="finding-desc">${escHtml(f.description)}</div>
      ${f.suggestion ? `<div class="finding-suggestion">💡 ${escHtml(f.suggestion)}</div>` : ''}
    </div>`).join('')}
  </div>

  <div class="section">
    <h2>🌐 Ecosystems</h2>
    <div class="ecosystem-grid">
      ${report.scanResults.map((r) => `
      <div class="eco-card">
        <div class="eco-name">${r.ecosystem}</div>
        <div class="eco-stat"><span>Rules</span><strong>${r.artifacts.rules.length}</strong></div>
        <div class="eco-stat"><span>Skills</span><strong>${r.artifacts.skills.length}</strong></div>
        <div class="eco-stat"><span>Prompts</span><strong>${r.artifacts.prompts.length}</strong></div>
        <div class="eco-stat"><span>MCP Configs</span><strong>${r.artifacts.mcpConfigs.length}</strong></div>
        <div class="eco-stat"><span>Hooks</span><strong>${r.artifacts.hooks.length}</strong></div>
        <div class="eco-stat"><span>Findings</span><strong>${Object.values(r.stats.findingsCount).reduce((a, b) => a + b, 0)}</strong></div>
      </div>`).join('')}
    </div>
  </div>

  <footer>Generated by <strong>ai-audit</strong> · <a href="https://github.com/your-org/ai-audit" style="color:var(--accent)">github.com/your-org/ai-audit</a></footer>
</div>
</body>
</html>`;

    if (options.outputPath) {
      writeFile(options.outputPath, content);
    }

    return content;
  }
}

function escHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sevOrder(sev: Severity): number {
  return { critical: 0, high: 1, medium: 2, low: 3, info: 4 }[sev];
}
