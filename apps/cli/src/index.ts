#!/usr/bin/env node
/**
 * ai-audit CLI
 * AI workspace & environment auditing tool
 *
 * Usage:
 *   ai-audit [audit] [dir] [options]
 *   ai-audit scan <ecosystem> [dir]
 *   ai-audit list [type] [dir]
 *   ai-audit fix [dir]
 *   ai-audit init [dir]
 *   ai-audit help [command]
 */

import { parseArgs } from './utils/args.js';
import { setColor, printLine, red, dim, cyan } from './ui/output.js';
import { runAudit } from './commands/audit.js';
import { runScan } from './commands/scan.js';
import { runList } from './commands/list.js';
import { runFix } from './commands/fix.js';
import { runInit } from './commands/init.js';
import { printHelp } from './commands/help.js';

// ---- Arg specs ---------------------------------------------

const GLOBAL_SPECS = [
  { name: 'help',      alias: 'h', type: 'flag'   as const, description: 'Show help' },
  { name: 'version',   alias: 'V', type: 'flag'   as const, description: 'Show version' },
  { name: 'verbose',   alias: 'v', type: 'flag'   as const, description: 'Verbose output' },
  { name: 'quiet',     alias: 'q', type: 'flag'   as const, description: 'Suppress output' },
  { name: 'no-color',             type: 'flag'   as const, description: 'Disable colors' },
  { name: 'global',               type: 'flag'   as const, description: 'Include global AI tool config directories' },
  { name: 'dir',                  type: 'option' as const, description: 'Target directory' },
  { name: 'format',               type: 'option' as const, description: 'Output format(s)', default: 'tree' },
  { name: 'output',    alias: 'o', type: 'option' as const, description: 'Output path' },
  { name: 'ecosystem', alias: 'e', type: 'option' as const, description: 'Ecosystem filter' },
  { name: 'fail-on',              type: 'option' as const, description: 'Fail on severity' },
  { name: 'dry-run',   alias: 'n', type: 'flag'   as const, description: 'Preview only' },
  { name: 'yes',       alias: 'y', type: 'flag'   as const, description: 'Accept all prompts' },
  { name: 'json',                 type: 'flag'   as const, description: 'JSON output' },
  { name: 'type',      alias: 't', type: 'option' as const, description: 'Artifact type filter' },
];

// ---- Main --------------------------------------------------

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const parsed = parseArgs(argv, GLOBAL_SPECS);

  // Apply color setting early
  if (parsed.flags.has('no-color')) {
    setColor(false);
  }

  // Version
  if (parsed.flags.has('version')) {
    printLine('ai-audit v0.1.0');
    return;
  }

  // Help (global)
  if (parsed.flags.has('help') && parsed.positionals.length === 0) {
    printHelp();
    return;
  }

  const command = parsed.positionals[0];

  // Route commands
  switch (command) {
    case undefined:
    case 'audit': {
      // Shift positional if it's the command name
      if (command === 'audit') {
        parsed.positionals.shift();
      }
      await runAudit(parsed);
      break;
    }

    case 'scan': {
      parsed.positionals.shift();
      await runScan(parsed);
      break;
    }

    case 'list':
    case 'ls': {
      parsed.positionals.shift();
      await runList(parsed);
      break;
    }

    case 'fix': {
      parsed.positionals.shift();
      await runFix(parsed);
      break;
    }

    case 'init': {
      parsed.positionals.shift();
      await runInit(parsed);
      break;
    }

    case 'help':
    case '--help':
    case '-h': {
      const subcommand = parsed.positionals[1];
      printHelp(subcommand);
      break;
    }

    default: {
      // If the "command" looks like a path, treat as audit target
      if (command.startsWith('.') || command.startsWith('/') || command.includes('/') || command.includes('\\')) {
        await runAudit(parsed);
      } else {
        printLine(red(`\n  ✖ Unknown command: "${command}"\n`));
        printLine(dim(`  Run ${cyan('ai-audit help')} to see available commands.\n`));
        process.exit(1);
      }
    }
  }
}

// ---- Run ---------------------------------------------------

main().catch((err) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(red(`\n  ✖ Fatal error: ${message}\n\n`));
  if (process.env['DEBUG']) {
    console.error(err);
  }
  process.exit(1);
});
