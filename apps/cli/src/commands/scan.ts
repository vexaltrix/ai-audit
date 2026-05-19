import * as path from 'node:path';
import type { AIEcosystem, ScannerOptions } from '@ai-audit/types';
import { CursorScanner } from '@ai-audit/scanner-cursor';
import { ClaudeScanner } from '@ai-audit/scanner-claude';
import { CodexScanner } from '@ai-audit/scanner-codex';
import { GeminiScanner } from '@ai-audit/scanner-gemini';
import { VSCodeScanner } from '@ai-audit/scanner-vscode';
import { McpScanner } from '@ai-audit/scanner-mcp';
import { NpmScanner } from '@ai-audit/scanner-npm';
import type { ParsedArgs } from '../utils/args.js';
import {
  Spinner,
  printLine,
  printTable,
  printSection,
  bold,
  dim,
  cyan,
  green,
  yellow,
  red,
  gray,
  SEV_ICON,
  severityColor,
} from '../ui/output.js';

const SCANNERS: Record<AIEcosystem, () => { scan: (opts: ScannerOptions) => Promise<import('@ai-audit/types').ScannerResult> }> = {
  cursor:   () => new CursorScanner(),
  claude:   () => new ClaudeScanner(),
  codex:    () => new CodexScanner(),
  gemini:   () => new GeminiScanner(),
  vscode:   () => new VSCodeScanner(),
  mcp:      () => new McpScanner(),
  npm:      () => new NpmScanner(),
  unknown:  () => new NpmScanner(),
  cline:    () => new VSCodeScanner(),
  roocode:  () => new VSCodeScanner(),
  windsurf: () => new VSCodeScanner(),
  aider:    () => new VSCodeScanner(),
  continue: () => new VSCodeScanner(),
};

export async function runScan(args: ParsedArgs): Promise<void> {
  const cwd = args.options.get('dir') ?? args.positionals[1] ?? process.cwd();
  const rootDir = path.resolve(cwd);
  const ecoArg = args.positionals[0] ?? args.options.get('ecosystem');
  const verbose = args.flags.has('verbose') || args.flags.has('v');
  const quiet = args.flags.has('quiet') || args.flags.has('q');
  const includeGlobal = args.flags.has('global');

  const validEcos: AIEcosystem[] = ['cursor', 'claude', 'codex', 'gemini', 'vscode', 'mcp', 'npm'];

  const eco = ecoArg && validEcos.includes(ecoArg as AIEcosystem)
    ? (ecoArg as AIEcosystem)
    : null;

  if (ecoArg && !eco) {
    process.stderr.write(red(`  ✖ Unknown ecosystem: "${ecoArg}"\n`));
    process.stderr.write(dim(`  Valid options: ${validEcos.join(', ')}\n`));
    process.exit(1);
  }

  const targets = eco ? [eco] : validEcos;

  if (!quiet) {
    printLine('');
    printLine(bold(cyan(`  🔎 Scanning${eco ? ` [${eco}]` : ''} in ${rootDir}`)));
    printLine('');
  }

  const spinner = new Spinner();

  for (const target of targets) {
    const scannerFactory = SCANNERS[target];
    if (!scannerFactory) continue;

    const scanner = scannerFactory();
    if (!quiet) spinner.start(`Scanning ${target}...`);

    const scanOptions: ScannerOptions = { rootDir };
    if (includeGlobal) {
      scanOptions.includeGlobal = true;
    }
    const result = await scanner.scan(scanOptions);

    if (!quiet) spinner.stop();

    if (!quiet) {
      printLine(bold(`  ── ${cyan(target.toUpperCase())} ──`));
      printLine(`  ${dim('Files:')}    ${result.stats.filesScanned}`);
      printLine(`  ${dim('Artifacts:')} ${result.stats.artifactsFound}`);

      // Artifact breakdown
      const aMap = result.artifacts;
      const artifactRows = [
        ['rules',      String(aMap.rules.length)],
        ['skills',     String(aMap.skills.length)],
        ['prompts',    String(aMap.prompts.length)],
        ['agents',     String(aMap.agents.length)],
        ['mcp configs',String(aMap.mcpConfigs.length)],
        ['hooks',      String(aMap.hooks.length)],
        ['settings',   String(aMap.settings.length)],
      ].filter(([, count]) => count !== '0');

      if (artifactRows.length > 0) {
        printLine('');
        printTable(['Artifact Type', 'Count'], artifactRows, { indent: 4, colWidths: [16, 6] });
      }

      // Findings
      if (result.findings.length === 0) {
        printLine('');
        printLine(`  ${green('✔')} No issues found`);
      } else {
        printLine('');
        printLine(bold(`  Findings (${result.findings.length}):`));

        const sortedFindings = [...result.findings].sort((a, b) => {
          const order = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
          return order[a.severity] - order[b.severity];
        });

        for (const finding of sortedFindings) {
          const sev = severityColor(finding.severity);
          printLine('');
          printLine(`    ${SEV_ICON[finding.severity]} ${sev(finding.severity.padEnd(9))} ${bold(finding.title)}`);
          printLine(`    ${dim('at')} ${cyan(finding.location.file)}${finding.location.line ? gray(`:${finding.location.line}`) : ''}`);
          printLine(`    ${dim(finding.description)}`);
          if (verbose && finding.suggestion) {
            printLine(`    ${yellow('💡')} ${finding.suggestion}`);
          }
        }
      }

      // Show detailed artifact list in verbose mode
      if (verbose) {
        if (aMap.rules.length > 0) {
          printSection('    Rules:');
          for (const r of aMap.rules) {
            printLine(`      ${cyan('•')} ${r.name}  ${dim(r.path)}`);
          }
        }
        if (aMap.skills.length > 0) {
          printSection('    Skills:');
          for (const s of aMap.skills) {
            printLine(`      ${cyan('•')} ${s.name}  ${dim(s.path)}`);
          }
        }
        if (aMap.mcpConfigs.length > 0) {
          printSection('    MCP Configs:');
          for (const m of aMap.mcpConfigs) {
            printLine(`      ${cyan('•')} ${m.name}  ${dim(String(m.servers.length))} servers`);
            for (const srv of m.servers) {
              printLine(`         ${dim('–')} ${srv.name}  ${dim(srv.type)}`);
            }
          }
        }
      }

      printLine('');
    }
  }
}
