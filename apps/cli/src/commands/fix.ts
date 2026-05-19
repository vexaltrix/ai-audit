import * as path from 'node:path';
import * as fs from 'node:fs';
import type { ScanFinding } from '@ai-audit/types';
import { AuditEngine } from '@ai-audit/core';
import { CursorScanner } from '@ai-audit/scanner-cursor';
import { ClaudeScanner } from '@ai-audit/scanner-claude';
import { GeminiScanner } from '@ai-audit/scanner-gemini';
import { VSCodeScanner } from '@ai-audit/scanner-vscode';
import { McpScanner } from '@ai-audit/scanner-mcp';
import { NpmScanner } from '@ai-audit/scanner-npm';
import { SecurityAnalyzer } from '@ai-audit/analyzer-security';
import { UnusedAnalyzer } from '@ai-audit/analyzer-unused';
import type { ParsedArgs } from '../utils/args.js';
import { confirm } from '../ui/prompts.js';
import {
  Spinner,
  printLine,
  bold,
  dim,
  cyan,
  green,
  red,
  yellow,
  SEV_ICON,
} from '../ui/output.js';

// Auto-fixable categories
const AUTO_FIXABLE = new Set(['misconfiguration', 'best-practice', 'unused']);

export async function runFix(args: ParsedArgs): Promise<void> {
  const cwd = args.options.get('dir') ?? args.positionals[0] ?? process.cwd();
  const rootDir = path.resolve(cwd);
  const dryRun = args.flags.has('dry-run') || args.flags.has('n');
  const yes = args.flags.has('yes') || args.flags.has('y');

  printLine('');
  printLine(bold(cyan('  🔧 ai-audit fix')));
  if (dryRun) printLine(dim('  (dry-run mode — no files will be changed)'));
  printLine('');

  const spinner = new Spinner();
  spinner.start('Scanning for fixable issues...');

  const engine = new AuditEngine();
  engine
    .registerScanner(new CursorScanner())
    .registerScanner(new ClaudeScanner())
    .registerScanner(new GeminiScanner())
    .registerScanner(new VSCodeScanner())
    .registerScanner(new McpScanner())
    .registerScanner(new NpmScanner())
    .registerAnalyzer(new SecurityAnalyzer())
    .registerAnalyzer(new UnusedAnalyzer());

  const report = await engine.run({ rootDir });
  spinner.stop();

  const allFindings: ScanFinding[] = [
    ...report.scanResults.flatMap((r) => r.findings),
    ...report.analyzerResults.flatMap((r) => r.findings),
  ];

  const fixable = allFindings.filter((f) => AUTO_FIXABLE.has(f.category));
  const notFixable = allFindings.filter((f) => !AUTO_FIXABLE.has(f.category));

  if (allFindings.length === 0) {
    printLine(green('  ✅ Nothing to fix — workspace is clean!'));
    printLine('');
    return;
  }

  printLine(`  Found ${bold(String(allFindings.length))} issue${allFindings.length !== 1 ? 's' : ''}: ` +
    `${green(String(fixable.length))} auto-fixable, ${dim(String(notFixable.length))} manual.`);
  printLine('');

  // ---- Show manual-only issues ----------------------------
  if (notFixable.length > 0) {
    printLine(bold(yellow('  ⚠ Requires manual fix:')));
    for (const f of notFixable) {
      printLine(`    ${SEV_ICON[f.severity]} ${f.title}`);
      printLine(`       ${dim(f.location.file)}`);
      if (f.suggestion) printLine(`       ${dim('→ ')}${f.suggestion}`);
    }
    printLine('');
  }

  // ---- Apply auto-fixes -----------------------------------
  if (fixable.length === 0) {
    printLine(dim('  No auto-fixable issues.'));
    printLine('');
    return;
  }

  printLine(bold('  🔧 Auto-fixable issues:'));
  for (const f of fixable) {
    printLine(`    ${SEV_ICON[f.severity]} ${f.title}  ${dim(f.location.file)}`);
    if (f.suggestion) printLine(`       ${cyan('→')} ${f.suggestion}`);
  }
  printLine('');

  if (!dryRun) {
    const proceed = yes || await confirm(`Apply ${fixable.length} auto-fix${fixable.length !== 1 ? 'es' : ''}?`, true);
    if (!proceed) {
      printLine(dim('  Aborted.'));
      return;
    }

    let fixed = 0;
    let failed = 0;

    for (const finding of fixable) {
      const result = await applyFix(finding, rootDir);
      if (result.success) {
        printLine(`  ${green('✔')} Fixed: ${finding.title}`);
        fixed++;
      } else {
        printLine(`  ${red('✖')} Could not auto-fix: ${finding.title} — ${result.reason}`);
        failed++;
      }
    }

    printLine('');
    printLine(`  ${bold('Done!')} Fixed ${green(String(fixed))}, skipped ${failed}.`);
  } else {
    printLine(dim(`  (dry-run) Would apply ${fixable.length} fix${fixable.length !== 1 ? 'es' : ''}.`));
  }

  printLine('');
}

// ---- Fix applicators ----------------------------------------

interface FixResult {
  success: boolean;
  reason?: string;
}

async function applyFix(finding: ScanFinding, rootDir: string): Promise<FixResult> {
  const { category, location } = finding;
  const filePath = path.isAbsolute(location.file)
    ? location.file
    : path.join(rootDir, location.file);

  if (!fs.existsSync(filePath)) {
    return { success: false, reason: 'File not found' };
  }

  try {
    switch (category) {
      case 'misconfiguration':
        return await fixMisconfiguration(finding, filePath);
      case 'best-practice':
        return await fixBestPractice(finding, filePath);
      case 'unused':
        return { success: false, reason: 'Unused artifact removal requires manual review' };
      default:
        return { success: false, reason: 'No auto-fix available' };
    }
  } catch (err) {
    return { success: false, reason: err instanceof Error ? err.message : String(err) };
  }
}

async function fixMisconfiguration(finding: ScanFinding, filePath: string): Promise<FixResult> {
  // Fix invalid JSON by attempting pretty-print
  if (finding.title.includes('Invalid') && filePath.endsWith('.json')) {
    const content = fs.readFileSync(filePath, 'utf-8');
    try {
      const parsed = JSON.parse(content);
      fs.writeFileSync(filePath, JSON.stringify(parsed, null, 2) + '\n', 'utf-8');
      return { success: true };
    } catch {
      return { success: false, reason: 'JSON is malformed and cannot be auto-fixed' };
    }
  }

  return { success: false, reason: 'No auto-fix available for this misconfiguration' };
}

async function fixBestPractice(_finding: ScanFinding, _filePath: string): Promise<FixResult> {
  // Best practice fixes are generally suggestion-only
  return { success: false, reason: 'Best-practice issues require manual review' };
}
