import type {
  ScannerResult,
  AnalyzerResult,
  ScanFinding,
  DependencyGraph,
  DependencyNode,
  DependencyEdge,
} from '@ai-audit/types';
import { generateId } from '@ai-audit/utils';

export class DependencyAnalyzer {
  readonly name = 'dependency';

  async analyze(scanResults: ScannerResult[]): Promise<AnalyzerResult> {
    const findings: ScanFinding[] = [];
    const nodes: DependencyNode[] = [];
    const edges: DependencyEdge[] = [];
    const nodeMap = new Map<string, DependencyNode>();

    // ---- Build graph ----------------------------------------
    for (const result of scanResults) {
      const { rules, skills, prompts, agents, mcpConfigs } = result.artifacts;

      for (const rule of rules) {
        const node: DependencyNode = {
          id: rule.id,
          label: rule.name,
          type: 'rule',
          path: rule.path,
          ecosystem: rule.ecosystem,
        };
        nodes.push(node);
        nodeMap.set(rule.path, node);

        // Extract @import or references from rule content
        const refs = extractReferences(rule.content ?? '');
        for (const ref of refs) {
          edges.push({
            from: rule.id,
            to: ref,
            type: 'references',
          });
        }
      }

      for (const skill of skills) {
        const node: DependencyNode = {
          id: skill.id,
          label: skill.name,
          type: 'skill',
          path: skill.path,
          ecosystem: skill.ecosystem,
        };
        nodes.push(node);
        nodeMap.set(skill.path, node);
      }

      for (const prompt of prompts) {
        const node: DependencyNode = {
          id: prompt.id,
          label: prompt.name,
          type: 'prompt',
          path: prompt.path,
          ecosystem: prompt.ecosystem,
        };
        nodes.push(node);
        nodeMap.set(prompt.path, node);
      }

      for (const agent of agents) {
        const node: DependencyNode = {
          id: agent.id,
          label: agent.name,
          type: 'agent',
          path: agent.path,
          ecosystem: agent.ecosystem,
        };
        nodes.push(node);
        nodeMap.set(agent.path, node);

        if (agent.tools) {
          for (const tool of agent.tools) {
            edges.push({ from: agent.id, to: tool, type: 'uses' });
          }
        }
      }

      for (const mcpConfig of mcpConfigs) {
        const configNode: DependencyNode = {
          id: mcpConfig.id,
          label: mcpConfig.name,
          type: 'mcp',
          path: mcpConfig.path,
          ecosystem: mcpConfig.ecosystem,
        };
        nodes.push(configNode);

        for (const server of mcpConfig.servers) {
          const serverId = `mcp-server:${server.name}`;
          if (!nodeMap.has(serverId)) {
            const serverNode: DependencyNode = {
              id: serverId,
              label: server.name,
              type: 'mcp',
            };
            nodes.push(serverNode);
            nodeMap.set(serverId, serverNode);
          }
          edges.push({ from: mcpConfig.id, to: serverId, type: 'uses' });
        }
      }
    }

    // ---- Detect cycles (DFS) --------------------------------
    const cycles = detectCycles(nodes, edges);
    for (const cycle of cycles) {
      findings.push({
        id: generateId('dependency'),
        severity: 'medium',
        category: 'dependency',
        title: 'Circular dependency detected',
        description: `Circular reference chain: ${cycle.join(' → ')}`,
        location: { file: cycle[0] ?? '' },
        suggestion: 'Break the circular dependency by extracting shared content into a base file.',
      });
    }

    // ---- Detect broken references ---------------------------
    for (const edge of edges) {
      if (edge.type === 'references' && !nodeMap.has(edge.to)) {
        const fromNode = nodes.find((n) => n.id === edge.from);
        findings.push({
          id: generateId('dependency'),
          severity: 'high',
          category: 'broken-reference',
          title: 'Broken reference detected',
          description: `"${fromNode?.label ?? edge.from}" references "${edge.to}" which does not exist.`,
          location: { file: fromNode?.path ?? '' },
          suggestion: 'Fix or remove the broken reference.',
        });
      }
    }

    // ---- Detect isolated nodes (no connections) -------------
    const connectedIds = new Set([...edges.map((e) => e.from), ...edges.map((e) => e.to)]);
    for (const node of nodes) {
      if (!connectedIds.has(node.id) && node.type !== 'mcp') {
        findings.push({
          id: generateId('dependency'),
          severity: 'info',
          category: 'unused',
          title: `Isolated artifact: "${node.label}"`,
          description: `"${node.label}" has no dependencies and is not referenced by anything.`,
          location: { file: node.path ?? '' },
          suggestion: 'Consider whether this artifact is still needed.',
        });
      }
    }

    const graph: DependencyGraph = { nodes, edges, cycles };

    return {
      analyzer: this.name,
      findings,
      metadata: { graph },
    };
  }
}

// ---- Helpers ------------------------------------------------

function extractReferences(content: string): string[] {
  const refs: string[] = [];
  // Match @import "path", @see "path", [name](path), etc.
  const importMatches = content.matchAll(/@(?:import|include|see)\s+["']([^"']+)["']/g);
  for (const match of importMatches) {
    if (match[1]) refs.push(match[1]);
  }
  // Match markdown links to local files
  const linkMatches = content.matchAll(/\[.*?\]\(([^)]+)\)/g);
  for (const match of linkMatches) {
    const href = match[1];
    if (href && !href.startsWith('http') && !href.startsWith('#')) {
      refs.push(href);
    }
  }
  return refs;
}

function detectCycles(nodes: DependencyNode[], edges: DependencyEdge[]): string[][] {
  const adjacency = new Map<string, string[]>();
  for (const node of nodes) {
    adjacency.set(node.id, []);
  }
  for (const edge of edges) {
    adjacency.get(edge.from)?.push(edge.to);
  }

  const cycles: string[][] = [];
  const visited = new Set<string>();
  const stack = new Set<string>();
  const path: string[] = [];

  function dfs(nodeId: string): void {
    if (stack.has(nodeId)) {
      const cycleStart = path.indexOf(nodeId);
      if (cycleStart !== -1) {
        cycles.push([...path.slice(cycleStart), nodeId]);
      }
      return;
    }
    if (visited.has(nodeId)) return;

    visited.add(nodeId);
    stack.add(nodeId);
    path.push(nodeId);

    for (const neighbor of adjacency.get(nodeId) ?? []) {
      dfs(neighbor);
    }

    stack.delete(nodeId);
    path.pop();
  }

  for (const node of nodes) {
    if (!visited.has(node.id)) {
      dfs(node.id);
    }
  }

  return cycles;
}
