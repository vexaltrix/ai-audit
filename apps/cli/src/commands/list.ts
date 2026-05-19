import * as path from 'node:path';
import type { AIEcosystem, ArtifactMap, BaseArtifact } from '@ai-audit/types';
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
  bold,
  dim,
  cyan,
  yellow,
} from '../ui/output.js';

type ArtifactType = 'rules' | 'skills' | 'prompts' | 'agents' | 'mcpConfigs' | 'hooks' | 'settings';
const ARTIFACT_TYPES: ArtifactType[] = ['rules', 'skills', 'prompts', 'agents', 'mcpConfigs', 'hooks', 'settings'];

export async function runList(args: ParsedArgs): Promise<void> {
  const cwd = args.options.get('dir') ?? args.positionals[1] ?? process.cwd();
  const rootDir = path.resolve(cwd);
  const typeArg = args.positionals[0] ?? args.options.get('type');
  const ecoArg = args.options.get('ecosystem');
  const jsonOutput = args.flags.has('json');

  const targetTypes: ArtifactType[] = typeArg && ARTIFACT_TYPES.includes(typeArg as ArtifactType)
    ? [typeArg as ArtifactType]
    : ARTIFACT_TYPES;

  const targetEcos: AIEcosystem[] = ecoArg
    ? [ecoArg as AIEcosystem]
    : ['cursor', 'claude', 'codex', 'gemini', 'vscode', 'mcp', 'npm'];

  // Run all scanners
  const spinner = new Spinner();
  spinner.start('Discovering artifacts...');

  const scanners = [
    new CursorScanner(),
    new ClaudeScanner(),
    new CodexScanner(),
    new GeminiScanner(),
    new VSCodeScanner(),
    new McpScanner(),
    new NpmScanner(),
  ].filter((s) => targetEcos.includes(s.ecosystem as AIEcosystem) || s.ecosystem === 'unknown');

  const results = await Promise.all(scanners.map((s) => s.scan({ rootDir })));
  spinner.stop();

  // Merge artifacts
  const merged: ArtifactMap = {
    rules: [], skills: [], prompts: [], agents: [],
    mcpConfigs: [], hooks: [], settings: [],
  };

  for (const result of results) {
    for (const key of ARTIFACT_TYPES) {
      (merged[key] as BaseArtifact[]).push(...(result.artifacts[key] as BaseArtifact[]));
    }
  }

  if (jsonOutput) {
    const output: Record<string, unknown[]> = {};
    for (const type of targetTypes) {
      output[type] = merged[type] as unknown[];
    }
    process.stdout.write(JSON.stringify(output, null, 2) + '\n');
    return;
  }

  // Print
  printLine('');

  let totalShown = 0;

  for (const type of targetTypes) {
    const items = merged[type] as BaseArtifact[];
    if (items.length === 0) continue;

    printLine(bold(cyan(`  ${type.toUpperCase()} (${items.length})`)));
    printLine(dim('  ' + '─'.repeat(60)));

    const rows = items.map((item) => [
      `  ${item.name}`,
      item.ecosystem ?? dim('–'),
      dim(truncatePath(item.path, 40)),
    ]);

    printTable(
      ['Name', 'Ecosystem', 'Path'],
      rows,
      { indent: 2, colWidths: [24, 12, 42] }
    );

    totalShown += items.length;
    printLine('');
  }

  if (totalShown === 0) {
    printLine(yellow('  No artifacts found. Run `ai-audit init` to scaffold your AI workspace.'));
  } else {
    printLine(dim(`  ${totalShown} artifact${totalShown !== 1 ? 's' : ''} found across ${targetTypes.join(', ')}.`));
  }
  printLine('');
}

function truncatePath(p: string, max: number): string {
  if (p.length <= max) return p;
  return '…' + p.slice(p.length - (max - 1));
}
