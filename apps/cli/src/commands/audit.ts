import * as path from 'node:path';
import * as fs from 'node:fs';
import type { AIEcosystem, OutputFormat, AuditReport } from '@ai-audit/types';
import { AuditEngine } from '@ai-audit/core';
import { CursorScanner } from '@ai-audit/scanner-cursor';
import { ClaudeScanner } from '@ai-audit/scanner-claude';
import { CodexScanner } from '@ai-audit/scanner-codex';
import { GeminiScanner } from '@ai-audit/scanner-gemini';
import { VSCodeScanner } from '@ai-audit/scanner-vscode';
import { NpmScanner } from '@ai-audit/scanner-npm';
import { McpScanner } from '@ai-audit/scanner-mcp';
import { DependencyAnalyzer } from '@ai-audit/analyzer-dependency';
import { UnusedAnalyzer } from '@ai-audit/analyzer-unused';
import { DuplicationAnalyzer } from '@ai-audit/analyzer-duplication';
import { SecurityAnalyzer } from '@ai-audit/analyzer-security';
import { JsonRenderer } from '@ai-audit/renderer-json';
import { MarkdownRenderer } from '@ai-audit/renderer-markdown';
import { TreeRenderer } from '@ai-audit/renderer-tree';
import { HtmlRenderer } from '@ai-audit/renderer-html';
import { GraphvizRenderer } from '@ai-audit/renderer-graphviz';
import type { ParsedArgs } from '../utils/args.js';
import {
  Spinner,
  printLine,
  printSection,
  printTable,
  printHealthScore,
  printBox,
  bold,
  dim,
  green,
  red,
  yellow,
  cyan,
  gray,
  severityColor,
  SEV_ICON,
} from '../ui/output.js';

const ALL_ECOSYSTEMS: AIEcosystem[] = ['cursor', 'claude', 'codex', 'gemini', 'vscode', 'mcp', 'npm'];

export async function runAudit(args: ParsedArgs): Promise<void> {
  const cwd = args.options.get('dir') ?? args.positionals[0] ?? process.cwd();
  const rootDir = path.resolve(cwd);

  // ---- Validate target directory ---------------------------
  if (!fs.existsSync(rootDir)) {
    process.stderr.write(red(`  ✖ Directory not found: ${rootDir}\n`));
    process.exit(1);
  }

  const verbose = args.flags.has('verbose') || args.flags.has('v');
  const quiet = args.flags.has('quiet') || args.flags.has('q');
  const includeGlobal = args.flags.has('global');
  const noColor = args.flags.has('no-color');
  const formatArg = args.options.get('format') ?? 'tree';
  const outputArg = args.options.get('output');
  const ecoArg = args.options.get('ecosystem');
  const failOn = args.options.get('fail-on') as import('@ai-audit/types').Severity | undefined;

  const formats = formatArg.split(',').map((f) => f.trim()) as OutputFormat[];
  const ecosystems = ecoArg
    ? (ecoArg.split(',').map((e) => e.trim()) as AIEcosystem[])
    : ALL_ECOSYSTEMS;

  // ---- Header ---------------------------------------------
  if (!quiet) {
    printLine('');
    printBox(
      [
        bold('ai-audit') + dim(' v0.1.0'),
        '',
        `  Target  ${cyan(rootDir)}`,
        `  Scans   ${cyan(ecosystems.join(', '))}`,
        `  Format  ${cyan(formats.join(', '))}`,
      ],
      { title: '🔍 AI Workspace Audit' }
    );
    printLine('');
  }

  // ---- Build engine ----------------------------------------
  const engine = buildEngine(ecosystems);

  // ---- Run audit -------------------------------------------
  const spinner = new Spinner();

  if (!quiet) spinner.start('Scanning workspace...');

  let report: AuditReport;
  try {
    report = await engine.run({
      rootDir,
      ecosystems,
      verbose,
      includeGlobal,
    });
    if (!quiet) spinner.succeed(`Scanned ${report.summary.totalFiles} files in ${report.duration}ms`);
  } catch (err) {
    spinner.fail('Audit failed');
    process.stderr.write(red(`  ${err instanceof Error ? err.message : String(err)}\n`));
    process.exit(1);
  }

  // ---- Render output ---------------------------------------
  const renderers = buildRenderers();

  for (const format of formats) {
    const renderer = renderers.get(format);
    if (!renderer) {
      process.stderr.write(yellow(`  ⚠ Unknown format: ${format}\n`));
      continue;
    }

    const outPath = resolveOutputPath(outputArg, format, rootDir);
    const renderOptions = {
      format,
      color: !noColor,
      verbose,
    };
    if (outPath) {
      Object.assign(renderOptions, { outputPath: outPath });
    }
    const result = await renderer.render(report, renderOptions);

    if (format === 'tree' || format === 'markdown') {
      // Print inline for terminal formats
      if (!outputArg || format === 'tree') {
        printLine(result);
      }
    }

    if (outPath) {
      if (!quiet) {
        printLine(`  ${green('✔')} Saved ${bold(format)} report → ${cyan(outPath)}`);
      }
    }
  }

  // ---- Summary panel (always shown unless quiet+non-tree) --
  if (!quiet) {
    printSummary(report, verbose);
  }

  // ---- Exit code based on --fail-on -----------------------
  if (failOn) {
    const sevOrder: Record<string, number> = { info: 0, low: 1, medium: 2, high: 3, critical: 4 };
    const threshold = sevOrder[failOn] ?? 0;
    const hasIssue = (
      ['critical', 'high', 'medium', 'low', 'info'] as const
    ).some((sev) => {
      return (sevOrder[sev] ?? 0) >= threshold && report.summary.findingsBySeverity[sev] > 0;
    });

    if (hasIssue) {
      if (!quiet) {
        printLine('');
        printLine(red(`  ✖ Exiting with code 1: findings at or above "${failOn}" severity found.`));
      }
      process.exit(1);
    }
  }
}

// ---- Print summary -----------------------------------------

function printSummary(report: AuditReport, verbose: boolean): void {
  const { summary } = report;

  printLine('');
  printLine(dim('  ─────────────────────────────────────────────────────────────────────'));
  printLine('');

  // Health score
  printHealthScore(summary.healthScore);
  printLine('');

  // Severity breakdown
  const severities = ['critical', 'high', 'medium', 'low', 'info'] as const;
  const sevRows = severities
    .filter((s) => summary.findingsBySeverity[s] > 0)
    .map((s) => [
      `  ${SEV_ICON[s]} ${severityColor(s)(s.padEnd(9))}`,
      String(summary.findingsBySeverity[s]),
    ]);

  if (sevRows.length > 0) {
    printSection('  Findings by severity');
    printTable(['Severity', 'Count'], sevRows.map(([a, b]) => [a ?? '', b ?? '']), { indent: 4, colWidths: [18, 6] });
  }

  // Category breakdown
  if (Object.keys(summary.findingsByCategory).length > 0) {
    printSection('  Findings by category');
    const catRows = Object.entries(summary.findingsByCategory)
      .sort(([, a], [, b]) => (b ?? 0) - (a ?? 0))
      .map(([cat, count]) => [
        `  ${cat}`,
        String(count ?? 0),
      ]);
    printTable(['Category', 'Count'], catRows.map(([a, b]) => [a ?? '', b ?? '']), { indent: 4, colWidths: [22, 6] });
  }

  // Ecosystem scan stats
  printSection('  Ecosystems scanned');
  const ecoRows = report.scanResults.map((r) => [
    `  ${r.ecosystem}`,
    String(r.stats.filesScanned),
    String(r.stats.artifactsFound),
    String(Object.values(r.stats.findingsCount).reduce((a, b) => a + b, 0)),
  ]);
  printTable(
    ['Ecosystem', 'Files', 'Artifacts', 'Issues'],
    ecoRows,
    { indent: 4, colWidths: [16, 8, 12, 8] }
  );

  if (verbose) {
    // Print all findings inline
    const allFindings = [
      ...report.scanResults.flatMap((r) => r.findings),
      ...report.analyzerResults.flatMap((r) => r.findings),
    ].sort((a, b) => {
      const order = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
      return order[a.severity] - order[b.severity];
    });

    if (allFindings.length > 0) {
      printSection('  All Findings');
      for (const finding of allFindings) {
        printLine('');
        printLine(`    ${SEV_ICON[finding.severity]} ${severityColor(finding.severity)(finding.severity.toUpperCase().padEnd(9))} ${bold(finding.title)}`);
        printLine(`    ${dim('Location:')} ${cyan(finding.location.file)}${finding.location.line ? gray(`:${finding.location.line}`) : ''}`);
        printLine(`    ${dim(finding.description)}`);
        if (finding.suggestion) {
          printLine(`    ${yellow('💡')} ${finding.suggestion}`);
        }
      }
    }
  }

  printLine('');
  if (summary.totalFindings === 0) {
    printLine(`  ${green('✅ No issues found!')} Your AI workspace looks clean.`);
  } else {
    printLine(
      `  Found ${bold(String(summary.totalFindings))} issue${summary.totalFindings !== 1 ? 's' : ''} ` +
      `after scanning ${bold(String(summary.ecosystemsFound.length))} ecosystem${summary.ecosystemsFound.length !== 1 ? 's' : ''}.`
    );
    if (!verbose) {
      printLine(dim(`  Run with ${cyan('--verbose')} to see all findings inline.`));
    }
  }
  printLine('');
}

// ---- Builder helpers ----------------------------------------

function buildEngine(ecosystems: AIEcosystem[]): AuditEngine {
  const engine = new AuditEngine();

  // Register scanners
  if (ecosystems.includes('cursor'))  engine.registerScanner(new CursorScanner());
  if (ecosystems.includes('claude'))  engine.registerScanner(new ClaudeScanner());
  if (ecosystems.includes('codex'))   engine.registerScanner(new CodexScanner());
  if (ecosystems.includes('gemini'))  engine.registerScanner(new GeminiScanner());
  if (ecosystems.includes('vscode'))  engine.registerScanner(new VSCodeScanner());
  if (ecosystems.includes('mcp'))     engine.registerScanner(new McpScanner());
  if (ecosystems.includes('npm'))     engine.registerScanner(new NpmScanner());

  // Register analyzers
  engine
    .registerAnalyzer(new SecurityAnalyzer())
    .registerAnalyzer(new DuplicationAnalyzer())
    .registerAnalyzer(new UnusedAnalyzer())
    .registerAnalyzer(new DependencyAnalyzer());

  return engine;
}

function buildRenderers(): Map<OutputFormat, { render: (r: AuditReport, o: import('@ai-audit/types').RenderOptions) => Promise<string> }> {
  return new Map([
    ['json',     new JsonRenderer()],
    ['markdown', new MarkdownRenderer()],
    ['tree',     new TreeRenderer()],
    ['html',     new HtmlRenderer()],
    ['graphviz', new GraphvizRenderer()],
  ]);
}

function resolveOutputPath(
  outputArg: string | undefined,
  format: OutputFormat,
  rootDir: string
): string | undefined {
  if (!outputArg) {
    // Default output locations for non-terminal formats
    const defaults: Partial<Record<OutputFormat, string>> = {
      json:     '.ai-audit/report.json',
      markdown: '.ai-audit/report.md',
      html:     '.ai-audit/report.html',
      graphviz: '.ai-audit/graph.dot',
    };
    if (defaults[format]) {
      return path.join(rootDir, defaults[format]!);
    }
    return undefined;
  }

  // If --output is a directory, generate filename
  if (fs.existsSync(outputArg) && fs.statSync(outputArg).isDirectory()) {
    const extMap: Record<OutputFormat, string> = {
      json: 'json', markdown: 'md', tree: 'txt', html: 'html', graphviz: 'dot',
    };
    return path.join(outputArg, `ai-audit-report.${extMap[format] ?? 'txt'}`);
  }

  // Explicit file path
  return outputArg;
}
