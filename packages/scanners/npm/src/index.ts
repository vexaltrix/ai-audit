import * as path from 'node:path';
import * as fs from 'node:fs';
import type {
  AIEcosystem,
  ScannerOptions,
  ScannerResult,
  ScanFinding,
  ArtifactMap,
} from '@ai-audit/types';
import {
  readFileSafe,
  getFileSize,
  getLastModified,
  hashFile,
  parseJSON,
  generateId,
  createTimer,
  normalizePath,
} from '@ai-audit/utils';

const AI_PACKAGES = new Set([
  '@anthropic-ai/sdk',
  '@anthropic-ai/bedrock-sdk',
  'openai',
  '@openai/agents',
  'google-generativeai',
  '@google/generative-ai',
  '@google-cloud/vertexai',
  'langchain',
  '@langchain/core',
  '@langchain/anthropic',
  '@langchain/openai',
  '@langchain/google-genai',
  'llamaindex',
  '@llamaindex/core',
  'ai',
  '@vercel/ai',
  '@modelcontextprotocol/sdk',
  'openai-edge',
  'groq-sdk',
  'cohere-ai',
  'mistralai',
  '@mistralai/mistralai',
  'replicate',
  'ollama',
  'transformers',
  '@xenova/transformers',
  'chromadb',
  'pinecone-client',
  '@pinecone-database/pinecone',
  'weaviate-ts-client',
  'qdrant-client',
]);

const DEPRECATED_PACKAGES: Record<string, string> = {
  'openai-edge': 'Use the official openai package with streaming support',
  'langchain': 'Migrate to @langchain/core and specific integration packages',
  'google-generativeai': 'Use @google/generative-ai instead',
};

interface PackageJson {
  name?: string;
  version?: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  scripts?: Record<string, string>;
  workspaces?: string[] | { packages?: string[] };
}

export class NpmScanner {
  readonly ecosystem: AIEcosystem = 'npm';

  async scan(options: ScannerOptions): Promise<ScannerResult> {
    const timer = createTimer();
    const findings: ScanFinding[] = [];
    const artifacts: ArtifactMap = {
      rules: [],
      prompts: [],
      skills: [],
      agents: [],
      mcpConfigs: [],
      hooks: [],
      settings: [],
    };
    let filesScanned = 0;

    // Find all package.json files (max depth 5)
    const packageJsonFiles = findPackageJsonFiles(options.rootDir, 0, 5);

    for (const pkgPath of packageJsonFiles) {
      filesScanned++;
      const content = readFileSafe(pkgPath);
      if (!content) continue;

      const pkg = parseJSON<PackageJson>(content);
      if (!pkg) {
        findings.push({
          id: generateId('npm'),
          severity: 'high',
          category: 'misconfiguration',
          title: 'Invalid package.json',
          description: `${pkgPath} contains invalid JSON.`,
          location: { file: normalizePath(pkgPath) },
          suggestion: 'Fix JSON syntax errors in package.json.',
        });
        continue;
      }

      const allDeps = {
        ...pkg.dependencies,
        ...pkg.devDependencies,
        ...pkg.peerDependencies,
      };

      artifacts.settings.push({
        id: generateId('npm-package'),
        name: pkg.name ?? path.basename(path.dirname(pkgPath)),
        path: normalizePath(pkgPath),
        ecosystem: 'npm',
        type: 'settings',
        format: 'json',
        size: getFileSize(pkgPath),
        hash: hashFile(pkgPath),
        lastModified: getLastModified(pkgPath),
        parsed: pkg as unknown as Record<string, unknown>,
      });

      // Detect deprecated AI packages
      for (const [pkgName, replacement] of Object.entries(DEPRECATED_PACKAGES)) {
        if (allDeps[pkgName]) {
          findings.push({
            id: generateId('npm'),
            severity: 'medium',
            category: 'best-practice',
            title: `Deprecated AI package: ${pkgName}`,
            description: `Package "${pkgName}" is deprecated or superseded.`,
            location: { file: normalizePath(pkgPath) },
            suggestion: replacement,
          });
        }
      }

      // Detect duplicate AI SDKs
      const aiDepsFound = Object.keys(allDeps).filter((d) => AI_PACKAGES.has(d));
      if (aiDepsFound.length > 5) {
        findings.push({
          id: generateId('npm'),
          severity: 'low',
          category: 'dependency',
          title: 'Many AI packages installed',
          description: `${aiDepsFound.length} AI-related packages found: ${aiDepsFound.join(', ')}`,
          location: { file: normalizePath(pkgPath) },
          suggestion: 'Consider consolidating AI SDKs to reduce bundle size and dependency conflicts.',
        });
      }

      // Detect conflicting LLM providers
      const llmProviders = aiDepsFound.filter((d) =>
        ['@anthropic-ai/sdk', 'openai', '@google/generative-ai', 'mistralai', 'cohere-ai'].includes(d)
      );
      if (llmProviders.length > 3) {
        findings.push({
          id: generateId('npm'),
          severity: 'medium',
          category: 'dependency',
          title: 'Multiple LLM provider SDKs',
          description: `${llmProviders.length} different LLM provider SDKs installed: ${llmProviders.join(', ')}`,
          location: { file: normalizePath(pkgPath) },
          suggestion: 'Use an abstraction layer like LangChain or Vercel AI SDK instead of multiple provider SDKs.',
        });
      }

      // Check for pinned vs floating versions
      for (const [dep, version] of Object.entries(allDeps)) {
        if (AI_PACKAGES.has(dep) && (version.startsWith('*') || version === 'latest')) {
          findings.push({
            id: generateId('npm'),
            severity: 'medium',
            category: 'security',
            title: `Unpinned AI package version: ${dep}`,
            description: `AI package "${dep}" uses version "${version}" which could introduce breaking changes.`,
            location: { file: normalizePath(pkgPath) },
            suggestion: `Pin to a specific version range like "^${dep}" for stability.`,
          });
        }
      }

      // Check for MCP SDK usage
      if (allDeps['@modelcontextprotocol/sdk']) {
        artifacts.settings.push({
          id: generateId('npm-mcp'),
          name: `${pkg.name ?? 'package'} (MCP SDK)`,
          path: normalizePath(pkgPath),
          ecosystem: 'mcp',
          type: 'settings',
          format: 'json',
          size: 0,
          hash: '',
          lastModified: new Date(),
          parsed: { version: allDeps['@modelcontextprotocol/sdk'] },
        });
      }
    }

    return {
      ecosystem: 'npm',
      scannedAt: new Date(),
      duration: timer(),
      artifacts,
      findings,
      stats: {
        filesScanned,
        artifactsFound: artifacts.settings.length,
        findingsCount: countBySeverity(findings),
      },
    };
  }
}

function findPackageJsonFiles(dir: string, depth: number, maxDepth: number): string[] {
  if (depth > maxDepth) return [];
  const results: string[] = [];
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      if (entry.isFile() && entry.name === 'package.json') {
        results.push(path.join(dir, entry.name));
      } else if (entry.isDirectory()) {
        results.push(...findPackageJsonFiles(path.join(dir, entry.name), depth + 1, maxDepth));
      }
    }
  } catch {
    // skip
  }
  return results;
}

function countBySeverity(findings: ScanFinding[]) {
  return findings.reduce(
    (acc, f) => ({ ...acc, [f.severity]: (acc[f.severity] ?? 0) + 1 }),
    { critical: 0, high: 0, medium: 0, low: 0, info: 0 }
  );
}
