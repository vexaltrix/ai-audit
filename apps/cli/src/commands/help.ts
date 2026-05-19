import { bold, cyan, dim, green, yellow } from '../ui/output.js';

export function printHelp(command?: string): void {
  if (command) {
    printCommandHelp(command);
    return;
  }

  printGlobalHelp();
}

function printGlobalHelp(): void {
  console.log(`
${bold(cyan('ai-audit'))} ${dim('v0.1.0')} — AI workspace auditing tool

${bold('USAGE')}
  ${cyan('ai-audit')} ${dim('<command>')} ${dim('[options]')}
  ${cyan('aia')} ${dim('<command>')} ${dim('[options]')}              ${dim('(short alias)')}

${bold('COMMANDS')}
  ${green('audit')}   ${dim('[dir]')}          Run full workspace audit ${dim('(default)')}
  ${green('scan')}    ${dim('<eco> [dir]')}     Scan a single ecosystem
  ${green('list')}    ${dim('[type] [dir]')}    List discovered artifacts
  ${green('fix')}     ${dim('[dir]')}           Auto-fix common issues
  ${green('init')}    ${dim('[dir]')}           Scaffold AI config files
  ${green('help')}    ${dim('[command]')}       Show help

${bold('EXAMPLES')}
  ${dim('#')} Audit current directory
  ${cyan('ai-audit')}

  ${dim('#')} Audit a specific path
  ${cyan('ai-audit audit')} ./my-project

  ${dim('#')} Audit with HTML + JSON output
  ${cyan('ai-audit audit')} --format=html,json

  ${dim('#')} Scan only Claude ecosystem
  ${cyan('ai-audit scan')} claude

  ${dim('#')} List all rules
  ${cyan('ai-audit list')} rules

  ${dim('#')} Scaffold AI configs interactively
  ${cyan('ai-audit init')}

  ${dim('#')} Fix issues in CI (exit 1 on high+ severity)
  ${cyan('ai-audit audit')} --fail-on=high --quiet

${bold('GLOBAL OPTIONS')}
  ${yellow('--dir')}         ${dim('<path>')}        Target directory ${dim('(default: cwd)')}
  ${yellow('--verbose')}, ${yellow('-v')}              Show all findings inline
  ${yellow('--quiet')},   ${yellow('-q')}              Suppress all output except errors
  ${yellow('--global')}                     Include global AI tool config directories
  ${yellow('--no-color')}                   Disable ANSI colors
  ${yellow('--help')},    ${yellow('-h')}              Show this help

Run ${cyan('ai-audit help <command>')} for command-specific help.
`);
}

function printCommandHelp(command: string): void {
  const helps: Record<string, () => void> = {
    audit: () => console.log(`
${bold(cyan('ai-audit audit'))} — Run a full workspace audit

${bold('USAGE')}
  ${cyan('ai-audit audit')} ${dim('[dir] [options]')}

${bold('OPTIONS')}
  ${yellow('--format')}  ${dim('<formats>')}   Output formats, comma-separated
                     ${dim('Values: tree | json | markdown | html | graphviz')}
                     ${dim('Default: tree')}
  ${yellow('--output')}  ${dim('<path>')}      Output directory or file path
                     ${dim('Default: .ai-audit/')}
  ${yellow('--ecosystem')} ${dim('<ecos>')}    Ecosystems to scan, comma-separated
                     ${dim('Values: cursor,claude,codex,gemini,vscode,mcp,npm')}
                     ${dim('Default: all')}
  ${yellow('--fail-on')} ${dim('<severity>')} Exit code 1 if findings at/above this level
                     ${dim('Values: critical | high | medium | low | info')}
  ${yellow('--verbose')}, ${yellow('-v')}            Show all findings inline
  ${yellow('--quiet')},   ${yellow('-q')}            Suppress output
  ${yellow('--global')}                  Include global AI tool config directories

${bold('EXAMPLES')}
  ${cyan('ai-audit audit')}
  ${cyan('ai-audit audit')} ./workspace --format=html,json --output=./reports
  ${cyan('ai-audit audit')} --ecosystem=cursor,claude --fail-on=high
`),

    scan: () => console.log(`
${bold(cyan('ai-audit scan'))} — Scan a single ecosystem

${bold('USAGE')}
  ${cyan('ai-audit scan')} ${dim('<ecosystem> [dir] [options]')}

${bold('ECOSYSTEMS')}
  cursor | claude | codex | gemini | vscode | mcp | npm

${bold('OPTIONS')}
  ${yellow('--verbose')}, ${yellow('-v')}   Show all findings and artifact details
  ${yellow('--global')}          Include global AI tool config directories

${bold('EXAMPLES')}
  ${cyan('ai-audit scan')} claude
  ${cyan('ai-audit scan')} npm
  ${cyan('ai-audit scan')} codex --global
  ${cyan('ai-audit scan')} cursor ./my-project --verbose
  ${cyan('ai-audit scan')} mcp --verbose
`),

    list: () => console.log(`
${bold(cyan('ai-audit list'))} — List discovered AI artifacts

${bold('USAGE')}
  ${cyan('ai-audit list')} ${dim('[type] [dir] [options]')}

${bold('ARTIFACT TYPES')}
  rules | skills | prompts | agents | mcpConfigs | hooks | settings

${bold('OPTIONS')}
  ${yellow('--ecosystem')} ${dim('<eco>')}   Filter by ecosystem
  ${yellow('--json')}               Output as JSON
  ${yellow('--dir')} ${dim('<path>')}        Target directory

${bold('EXAMPLES')}
  ${cyan('ai-audit list')}
  ${cyan('ai-audit list')} rules
  ${cyan('ai-audit list')} mcpConfigs --ecosystem=claude
  ${cyan('ai-audit list')} --json | jq '.rules'
`),

    fix: () => console.log(`
${bold(cyan('ai-audit fix'))} — Auto-fix common issues

${bold('USAGE')}
  ${cyan('ai-audit fix')} ${dim('[dir] [options]')}

${bold('OPTIONS')}
  ${yellow('--dry-run')}, ${yellow('-n')}   Preview fixes without applying them
  ${yellow('--yes')},     ${yellow('-y')}   Skip all confirmation prompts

${bold('FIXABLE CATEGORIES')}
  misconfiguration   Invalid JSON syntax, malformed configs
  best-practice      Suboptimal but non-breaking patterns

${bold('MANUAL REVIEW REQUIRED')}
  security           Secrets, prompt injection — never auto-removed
  unused             Orphaned artifacts — require human judgment
  duplication        Merging duplicates requires human judgment

${bold('EXAMPLES')}
  ${cyan('ai-audit fix')} --dry-run
  ${cyan('ai-audit fix')} --yes
`),

    init: () => console.log(`
${bold(cyan('ai-audit init'))} — Scaffold AI configuration files

${bold('USAGE')}
  ${cyan('ai-audit init')} ${dim('[dir] [options]')}

${bold('OPTIONS')}
  ${yellow('--yes')}, ${yellow('-y')}   Accept all defaults, skip prompts
  ${yellow('--dir')} ${dim('<path>')}    Target directory ${dim('(default: cwd)')}

${bold('SCAFFOLDS')}
  cursor   .cursor/rules/project.mdc, .cursor/rules/code-style.mdc
  claude   CLAUDE.md, .claude/settings.json, .claude/hooks.json
  gemini   GEMINI.md
  vscode   .clinerules, .windsurfrules, .continue/config.json
  mcp      .claude/mcp.json

${bold('EXAMPLES')}
  ${cyan('ai-audit init')}
  ${cyan('ai-audit init')} ./new-project --yes
`),
  };

  const helpFn = helps[command];
  if (helpFn) {
    helpFn();
  } else {
    console.log(`\n  Unknown command: ${command}\n  Run ${cyan('ai-audit help')} to see all commands.\n`);
  }
}
