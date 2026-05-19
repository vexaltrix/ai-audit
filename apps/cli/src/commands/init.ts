import * as path from 'node:path';
import * as fs from 'node:fs';
import type { AIEcosystem } from '@ai-audit/types';
import type { ParsedArgs } from '../utils/args.js';
import { confirm, multiSelect, prompt } from '../ui/prompts.js';
import { printLine, bold, green, cyan, dim, yellow, red } from '../ui/output.js';

interface ScaffoldFile {
  path: string;
  content: string;
  description: string;
}

export async function runInit(args: ParsedArgs): Promise<void> {
  const cwd = args.options.get('dir') ?? args.positionals[0] ?? process.cwd();
  const rootDir = path.resolve(cwd);
  const yes = args.flags.has('yes') || args.flags.has('y');

  printLine('');
  printLine(bold(cyan('  🏗  ai-audit init')));
  printLine(dim('  Scaffold AI configuration files for your workspace'));
  printLine('');

  // ---- Select ecosystems -----------------------------------
  let selectedEcos: AIEcosystem[];

  if (yes) {
    selectedEcos = ['cursor', 'claude'];
  } else {
    selectedEcos = await multiSelect<AIEcosystem>(
      'Which AI ecosystems do you use?',
      [
        { value: 'cursor',   label: 'Cursor',    checked: false },
        { value: 'claude',   label: 'Claude Code', checked: false },
        { value: 'gemini',   label: 'Gemini CLI', checked: false },
        { value: 'vscode',   label: 'VSCode (Cline / Continue / Windsurf)', checked: false },
        { value: 'mcp',      label: 'MCP Servers', checked: false },
      ]
    );
  }

  if (selectedEcos.length === 0) {
    printLine(yellow('  ⚠ No ecosystems selected. Exiting.'));
    return;
  }

  const projectName = yes
    ? path.basename(rootDir)
    : await prompt('Project name', path.basename(rootDir));

  // ---- Collect files to create ----------------------------
  const files: ScaffoldFile[] = [];

  if (selectedEcos.includes('cursor')) {
    files.push(
      {
        path: '.cursor/rules/project.mdc',
        description: 'Cursor project rules',
        content: cursorRuleTemplate(projectName),
      },
      {
        path: '.cursor/rules/code-style.mdc',
        description: 'Cursor code style rules',
        content: cursorCodeStyleTemplate(),
      }
    );
  }

  if (selectedEcos.includes('claude')) {
    files.push(
      {
        path: 'CLAUDE.md',
        description: 'Claude Code project instructions',
        content: claudeMdTemplate(projectName),
      },
      {
        path: '.claude/settings.json',
        description: 'Claude Code settings',
        content: claudeSettingsTemplate(),
      },
      {
        path: '.claude/hooks.json',
        description: 'Claude Code hooks',
        content: claudeHooksTemplate(),
      }
    );
  }

  if (selectedEcos.includes('gemini')) {
    files.push({
      path: 'GEMINI.md',
      description: 'Gemini CLI project instructions',
      content: geminiMdTemplate(projectName),
    });
  }

  if (selectedEcos.includes('vscode')) {
    files.push(
      {
        path: '.clinerules',
        description: 'Cline rules',
        content: clineRulesTemplate(projectName),
      },
      {
        path: '.windsurfrules',
        description: 'Windsurf rules',
        content: windsurfRulesTemplate(projectName),
      },
      {
        path: '.continue/config.json',
        description: 'Continue config',
        content: continueConfigTemplate(),
      }
    );
  }

  if (selectedEcos.includes('mcp')) {
    files.push({
      path: '.claude/mcp.json',
      description: 'MCP server config (Claude)',
      content: mcpConfigTemplate(),
    });
  }

  // Always add .ai-audit ignore file
  files.push({
    path: '.ai-audit-ignore',
    description: 'ai-audit ignore patterns',
    content: aiAuditIgnoreTemplate(),
  });

  // ---- Preview & confirm ----------------------------------
  printLine('');
  printLine(bold('  Files to create:'));
  for (const file of files) {
    const fullPath = path.join(rootDir, file.path);
    const exists = fs.existsSync(fullPath);
    const icon = exists ? yellow('~') : green('+');
    printLine(`    ${icon} ${file.path}  ${dim(exists ? '(will overwrite)' : '')}`);
  }
  printLine('');

  const proceed = yes || await confirm('Create these files?', true);
  if (!proceed) {
    printLine(dim('  Aborted.'));
    return;
  }

  // ---- Write files ----------------------------------------
  let created = 0;
  let skipped = 0;

  for (const file of files) {
    const fullPath = path.join(rootDir, file.path);
    const exists = fs.existsSync(fullPath);

    if (exists && !yes) {
      const overwrite = await confirm(`  Overwrite ${cyan(file.path)}?`, false);
      if (!overwrite) {
        printLine(`  ${dim('–')} Skipped ${file.path}`);
        skipped++;
        continue;
      }
    }

    try {
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, file.content, 'utf-8');
      printLine(`  ${green('✔')} Created ${cyan(file.path)}`);
      created++;
    } catch (err) {
      printLine(`  ${red('✖')} Failed ${file.path}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  printLine('');
  printLine(`  ${bold(green('Done!'))} Created ${bold(String(created))} file${created !== 1 ? 's' : ''}, skipped ${skipped}.`);
  printLine('');
  printLine(`  ${dim('Run')} ${cyan('ai-audit')} ${dim('to audit your workspace anytime.')}`);
  printLine('');
}

// ---- Templates -----------------------------------------------

function cursorRuleTemplate(projectName: string): string {
  return `---
description: ${projectName} project rules
globs: ["**/*.ts", "**/*.tsx", "**/*.js", "**/*.jsx"]
alwaysApply: false
---

# ${projectName} Project Rules

## Code Style
- Use TypeScript strict mode
- Prefer functional patterns over classes where practical
- Document all public APIs with JSDoc

## Architecture
- Keep modules small and focused (single responsibility)
- Prefer composition over inheritance

## Testing
- Write tests for all business logic
- Use descriptive test names
`;
}

function cursorCodeStyleTemplate(): string {
  return `---
description: Code style and formatting rules
globs: ["**/*.ts", "**/*.tsx"]
alwaysApply: false
---

# Code Style

## Naming
- \`camelCase\` for variables and functions
- \`PascalCase\` for types, interfaces, and classes
- \`SCREAMING_SNAKE_CASE\` for constants
- Prefix interfaces with \`I\` only when needed for disambiguation

## Imports
- Group: node built-ins → external packages → internal packages → local files
- Use named imports; avoid default imports for utilities

## Error Handling
- Never swallow errors silently
- Use typed error classes for domain errors
- Always log with context
`;
}

function claudeMdTemplate(projectName: string): string {
  return `# ${projectName}

## Project Overview
<!-- Describe what this project does in 2-3 sentences -->

## Architecture
<!-- Describe the high-level structure -->

## Key Conventions

### Code Style
- TypeScript strict mode always on
- Functional patterns preferred
- Small, focused modules

### Testing
- Tests live next to source files (\`*.test.ts\`)
- Run: \`pnpm test\`

### Git
- Conventional commits: \`feat:\`, \`fix:\`, \`chore:\`, \`docs:\`
- Never commit secrets or API keys

## Tools Available
<!-- List tools/MCP servers the agent can use -->

## Off-Limits
- Never modify \`.env\` or \`.env.local\` files
- Never run \`git push --force\`
- Never delete files without confirmation
`;
}

function claudeSettingsTemplate(): string {
  return JSON.stringify(
    {
      permissions: {
        allow: [],
        deny: ['Bash(rm -rf *)', 'Bash(git push --force)'],
      },
      hooks: {
        PreToolUse: [
          {
            matcher: 'Bash',
            hooks: [
              {
                type: 'command',
                command: 'echo "Running bash command: $CLAUDE_TOOL_INPUT"',
              },
            ],
          },
        ],
      },
    },
    null,
    2
  );
}

function claudeHooksTemplate(): string {
  return JSON.stringify(
    {
      hooks: [
        {
          name: 'log-bash',
          type: 'pre-tool',
          matcher: 'Bash',
          command: 'echo "[hook] Bash: $CLAUDE_TOOL_INPUT"',
        },
      ],
    },
    null,
    2
  );
}

function geminiMdTemplate(projectName: string): string {
  return `# ${projectName}

## Project Overview
<!-- Describe this project -->

## Development Commands
- Install: \`pnpm install\`
- Build: \`pnpm build\`
- Test: \`pnpm test\`
- Lint: \`pnpm lint\`

## Conventions
- TypeScript strict mode
- Conventional commits
- Tests next to source files

## Important Files
<!-- List key files/directories to understand first -->
`;
}

function clineRulesTemplate(projectName: string): string {
  return `# ${projectName} — Cline Rules

## Behavior
- Always ask before deleting files
- Prefer making small, focused changes
- Run tests after significant changes

## Stack
<!-- Describe your tech stack here -->

## Patterns
<!-- Describe coding patterns to follow -->
`;
}

function windsurfRulesTemplate(projectName: string): string {
  return `# ${projectName} — Windsurf Rules

## Code Style
- TypeScript strict mode
- Functional patterns preferred
- Comprehensive error handling

## Workflow
- Explain changes before making them
- Run linter after edits
- Keep changes minimal and focused
`;
}

function continueConfigTemplate(): string {
  return JSON.stringify(
    {
      models: [
        {
          title: 'Claude Sonnet',
          provider: 'anthropic',
          model: 'claude-sonnet-4-5',
          apiKey: '${ANTHROPIC_API_KEY}',
        },
      ],
      tabAutocompleteModel: {
        title: 'Codestral',
        provider: 'mistral',
        model: 'codestral-latest',
        apiKey: '${MISTRAL_API_KEY}',
      },
      customCommands: [],
      contextProviders: [
        { name: 'code', params: {} },
        { name: 'docs', params: {} },
        { name: 'diff', params: {} },
        { name: 'terminal', params: {} },
      ],
    },
    null,
    2
  );
}

function mcpConfigTemplate(): string {
  return JSON.stringify(
    {
      mcpServers: {
        filesystem: {
          command: 'npx',
          args: ['-y', '@modelcontextprotocol/server-filesystem@0.6.2', '.'],
          env: {},
        },
        memory: {
          command: 'npx',
          args: ['-y', '@modelcontextprotocol/server-memory@0.6.2'],
          env: {},
        },
      },
    },
    null,
    2
  );
}

function aiAuditIgnoreTemplate(): string {
  return `# ai-audit ignore patterns
# Add patterns for files/directories to exclude from audits

node_modules/
dist/
.git/
*.tsbuildinfo
coverage/
.cache/
tmp/
`;
}
