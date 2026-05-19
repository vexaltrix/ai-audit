import type { AuditReport, RenderOptions, OutputFormat } from '@ai-audit/types';
import { writeFile } from '@ai-audit/utils';

const ECO_COLORS: Record<string, string> = {
  cursor: '#00a9ff',
  claude: '#d97706',
  gemini: '#4285f4',
  vscode: '#007acc',
  cline: '#9333ea',
  roocode: '#e11d48',
  windsurf: '#0ea5e9',
  mcp: '#10b981',
  unknown: '#6b7280',
};

const NODE_SHAPES: Record<string, string> = {
  rule: 'note',
  prompt: 'oval',
  skill: 'component',
  agent: 'doubleoctagon',
  mcp: 'cylinder',
  package: 'box3d',
};

export class GraphvizRenderer {
  readonly format: OutputFormat = 'graphviz';

  async render(report: AuditReport, options: RenderOptions): Promise<string> {
    const { nodes, edges, cycles } = report.dependencyGraph;
    const cycleIds = new Set(cycles.flat());

    const lines: string[] = [];

    lines.push('digraph ai_audit {');
    lines.push('  // Graph attributes');
    lines.push('  graph [');
    lines.push('    rankdir=LR');
    lines.push('    bgcolor="#0f1117"');
    lines.push('    fontname="Helvetica"');
    lines.push('    fontcolor="#e2e8f0"');
    lines.push(`    label="AI Audit — ${report.rootDir}\\nHealth: ${report.summary.healthScore}/100  |  Findings: ${report.summary.totalFindings}"`);
    lines.push('    fontsize=14');
    lines.push('    pad=0.5');
    lines.push('    splines=curved');
    lines.push('    overlap=false');
    lines.push('  ]');
    lines.push('  node [');
    lines.push('    fontname="Helvetica"');
    lines.push('    fontsize=11');
    lines.push('    fontcolor="#e2e8f0"');
    lines.push('    style="filled,rounded"');
    lines.push('    penwidth=1.5');
    lines.push('  ]');
    lines.push('  edge [');
    lines.push('    fontname="Helvetica"');
    lines.push('    fontsize=9');
    lines.push('    fontcolor="#8892a4"');
    lines.push('    color="#2d3144"');
    lines.push('    arrowsize=0.7');
    lines.push('  ]');
    lines.push('');

    // ---- Subgraphs per ecosystem ---------------------------
    const byEco = new Map<string, typeof nodes>();
    for (const node of nodes) {
      const eco = node.ecosystem ?? 'unknown';
      if (!byEco.has(eco)) byEco.set(eco, []);
      byEco.get(eco)!.push(node);
    }

    for (const [eco, ecoNodes] of byEco) {
      const color = ECO_COLORS[eco] ?? ECO_COLORS['unknown']!;
      lines.push(`  subgraph cluster_${eco} {`);
      lines.push(`    label="${eco}"`);
      lines.push(`    fontcolor="${color}"`);
      lines.push(`    color="${color}"`);
      lines.push(`    bgcolor="#1a1d2799"`);
      lines.push(`    style="filled,rounded"`);
      lines.push('    penwidth=2');
      lines.push('');

      for (const node of ecoNodes) {
        const safeId = sanitizeId(node.id);
        const shape = NODE_SHAPES[node.type] ?? 'box';
        const fillColor = cycleIds.has(node.id) ? '#ef4444' : adjustColor(color, 0.15);
        const borderColor = cycleIds.has(node.id) ? '#ef4444' : color;
        const label = truncateLabel(node.label);
        const tooltip = node.path ?? node.label;

        lines.push(`    ${safeId} [`);
        lines.push(`      label="${escDot(label)}"`);
        lines.push(`      shape=${shape}`);
        lines.push(`      fillcolor="${fillColor}"`);
        lines.push(`      color="${borderColor}"`);
        lines.push(`      tooltip="${escDot(tooltip)}"`);
        if (cycleIds.has(node.id)) {
          lines.push(`      penwidth=3`);
        }
        lines.push('    ]');
      }
      lines.push('  }');
      lines.push('');
    }

    // Nodes without ecosystem
    const noEcoNodes = nodes.filter((n) => !n.ecosystem);
    if (noEcoNodes.length > 0) {
      for (const node of noEcoNodes) {
        const safeId = sanitizeId(node.id);
        const shape = NODE_SHAPES[node.type] ?? 'box';
        lines.push(`  ${safeId} [`);
        lines.push(`    label="${escDot(truncateLabel(node.label))}"`);
        lines.push(`    shape=${shape}`);
        lines.push(`    fillcolor="#2d3144"`);
        lines.push(`    color="#6b7280"`);
        lines.push('  ]');
      }
      lines.push('');
    }

    // ---- Edges ---------------------------------------------
    const edgeStyles: Record<string, string> = {
      imports: 'color="#6366f1" style=solid',
      extends: 'color="#10b981" style=solid',
      references: 'color="#8892a4" style=dashed',
      uses: 'color="#f59e0b" style=dotted arrowhead=open',
    };

    for (const edge of edges) {
      const from = sanitizeId(edge.from);
      const to = sanitizeId(edge.to);
      const style = edgeStyles[edge.type] ?? '';
      const isCycleEdge = cycleIds.has(edge.from) && cycleIds.has(edge.to);
      const cycleStyle = isCycleEdge ? ' color="#ef4444" penwidth=2' : '';
      lines.push(`  ${from} -> ${to} [label="${edge.type}" ${style}${cycleStyle}]`);
    }

    // ---- Legend --------------------------------------------
    lines.push('');
    lines.push('  subgraph cluster_legend {');
    lines.push('    label="Legend"');
    lines.push('    fontcolor="#8892a4"');
    lines.push('    color="#2d3144"');
    lines.push('    bgcolor="#1a1d27"');
    lines.push('    style="filled,rounded"');
    lines.push('    fontsize=10');
    lines.push('    node [shape=plain fontsize=9]');
    lines.push('    legend_rule [label="📄 rule" shape=note fillcolor="#1e293b" color="#6b7280"]');
    lines.push('    legend_skill [label="🛠️ skill" shape=component fillcolor="#1e293b" color="#6b7280"]');
    lines.push('    legend_mcp [label="🔌 mcp" shape=cylinder fillcolor="#1e293b" color="#6b7280"]');
    lines.push('    legend_agent [label="🤖 agent" shape=doubleoctagon fillcolor="#1e293b" color="#6b7280"]');
    lines.push('    legend_rule -> legend_skill [style=invis]');
    lines.push('    legend_skill -> legend_mcp [style=invis]');
    lines.push('    legend_mcp -> legend_agent [style=invis]');
    lines.push('  }');

    lines.push('}');

    const content = lines.join('\n');

    if (options.outputPath) {
      writeFile(options.outputPath, content);
    }

    return content;
  }
}

// ---- Helpers -----------------------------------------------

function sanitizeId(id: string): string {
  return `n_${id.replace(/[^a-zA-Z0-9]/g, '_')}`;
}

function escDot(str: string): string {
  return str.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

function truncateLabel(label: string, max = 28): string {
  return label.length > max ? label.slice(0, max - 1) + '…' : label;
}

function adjustColor(hex: string, alpha: number): string {
  // Returns a darkened version suitable for node fill
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const blend = (c: number) => Math.round(c * alpha + 26 * (1 - alpha));
  return `#${blend(r).toString(16).padStart(2, '0')}${blend(g).toString(16).padStart(2, '0')}${blend(b).toString(16).padStart(2, '0')}`;
}
