import type {
  ScannerResult,
  AnalyzerResult,
  ScanFinding,
} from '@ai-audit/types';
import { generateId } from '@ai-audit/utils';

export class UnusedAnalyzer {
  readonly name = 'unused';

  async analyze(scanResults: ScannerResult[]): Promise<AnalyzerResult> {
    const findings: ScanFinding[] = [];

    // Collect all artifact names/IDs for cross-reference
    const allRuleNames = new Set<string>();
    const allSkillNames = new Set<string>();
    const allPromptNames = new Set<string>();
    const allContent: string[] = [];

    for (const result of scanResults) {
      for (const rule of result.artifacts.rules) {
        allRuleNames.add(rule.name.toLowerCase());
        allContent.push(rule.content ?? '');
      }
      for (const skill of result.artifacts.skills) {
        allSkillNames.add(skill.name.toLowerCase());
        allContent.push(skill.content ?? '');
      }
      for (const prompt of result.artifacts.prompts) {
        allPromptNames.add(prompt.name.toLowerCase());
        allContent.push(prompt.content ?? '');
      }
    }

    const combinedContent = allContent.join('\n').toLowerCase();

    // ---- Check for skills not referenced anywhere -----------
    for (const result of scanResults) {
      for (const skill of result.artifacts.skills) {
        const name = skill.name.toLowerCase();
        const referenced = isReferenced(name, combinedContent);

        if (!referenced) {
          findings.push({
            id: generateId('unused'),
            severity: 'low',
            category: 'unused',
            title: `Potentially unused skill: "${skill.name}"`,
            description: `Skill "${skill.name}" is not referenced in any rule, prompt, or other artifact.`,
            location: { file: skill.path },
            suggestion: 'Remove unused skills to keep your AI workspace clean, or add references from CLAUDE.md.',
          });
        }
      }
    }

    // ---- Check for hooks with no matching trigger -----------
    for (const result of scanResults) {
      for (const hook of result.artifacts.hooks) {
        if (!hook.trigger || hook.trigger.trim() === '') {
          findings.push({
            id: generateId('unused'),
            severity: 'medium',
            category: 'unused',
            title: `Hook "${hook.name}" has no trigger pattern`,
            description: `Hook "${hook.name}" is defined but has no trigger, so it may never fire.`,
            location: { file: hook.path },
            suggestion: 'Add a matcher/trigger pattern to the hook, or remove it if unused.',
          });
        }
      }
    }

    // ---- Check for MCP servers that appear unused -----------
    for (const result of scanResults) {
      for (const mcpConfig of result.artifacts.mcpConfigs) {
        for (const server of mcpConfig.servers) {
          if (!isServerUsed(server.name, combinedContent)) {
            findings.push({
              id: generateId('unused'),
              severity: 'info',
              category: 'unused',
              title: `MCP server "${server.name}" may be unused`,
              description: `MCP server "${server.name}" is configured but not referenced in any rule or prompt.`,
              location: { file: mcpConfig.path },
              suggestion: 'Disable MCP servers you are not actively using to reduce attack surface.',
            });
          }
        }
      }
    }

    // ---- Check for empty or near-empty rules ----------------
    for (const result of scanResults) {
      for (const rule of result.artifacts.rules) {
        const stripped = (rule.content ?? '').replace(/^#+\s*.+$/gm, '').replace(/\s+/g, ' ').trim();
        if (stripped.length < 50) {
          findings.push({
            id: generateId('unused'),
            severity: 'low',
            category: 'unused',
            title: `Empty or stub rule: "${rule.name}"`,
            description: `Rule "${rule.name}" contains little to no actionable content (${stripped.length} chars).`,
            location: { file: rule.path },
            suggestion: 'Add meaningful content to the rule or remove it.',
          });
        }
      }
    }

    return {
      analyzer: this.name,
      findings,
      metadata: {
        skillsChecked: [...new Set(scanResults.flatMap((r) => r.artifacts.skills.map((s) => s.id)))].length,
        hooksChecked: [...new Set(scanResults.flatMap((r) => r.artifacts.hooks.map((h) => h.id)))].length,
      },
    };
  }
}

// ---- Helpers ------------------------------------------------

function isReferenced(name: string, combinedContent: string): boolean {
  // Simple heuristic: is the skill name mentioned in other content?
  const occurrences = (combinedContent.match(new RegExp(escapeRegex(name), 'g')) ?? []).length;
  // It will appear at least once in its own content; >1 means referenced elsewhere
  return occurrences > 1;
}

function isServerUsed(serverName: string, combinedContent: string): boolean {
  return combinedContent.includes(serverName.toLowerCase());
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
