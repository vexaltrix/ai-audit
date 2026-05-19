// ============================================================
// @ai-audit/types — Core type definitions
// ============================================================

// ---- Supported AI ecosystems --------------------------------

export type AIEcosystem =
  | 'cursor'
  | 'claude'
  | 'gemini'
  | 'codex'
  | 'vscode'
  | 'npm'
  | 'cline'
  | 'roocode'
  | 'windsurf'
  | 'aider'
  | 'continue'
  | 'mcp'
  | 'unknown';

// ---- Severity -----------------------------------------------

export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info';

// ---- Scan result core types ---------------------------------

export interface ScanLocation {
  file: string;
  line?: number;
  column?: number;
}

export interface ScanFinding {
  id: string;
  severity: Severity;
  category: FindingCategory;
  title: string;
  description: string;
  location: ScanLocation;
  suggestion?: string;
  references?: string[];
  metadata?: Record<string, unknown>;
}

export type FindingCategory =
  | 'security'
  | 'duplication'
  | 'unused'
  | 'broken-reference'
  | 'dependency'
  | 'misconfiguration'
  | 'performance'
  | 'best-practice';

// ---- Scanner types ------------------------------------------

export interface ScannerOptions {
  rootDir: string;
  ecosystem?: AIEcosystem[];
  include?: string[];
  exclude?: string[];
  depth?: number;
  followSymlinks?: boolean;
  includeGlobal?: boolean;
}

export interface ScannerResult {
  ecosystem: AIEcosystem;
  scannedAt: Date;
  duration: number;
  artifacts: ArtifactMap;
  findings: ScanFinding[];
  stats: ScanStats;
}

export interface ScanStats {
  filesScanned: number;
  artifactsFound: number;
  findingsCount: Record<Severity, number>;
}

// ---- Artifact map -------------------------------------------

export interface ArtifactMap {
  rules: RuleArtifact[];
  prompts: PromptArtifact[];
  skills: SkillArtifact[];
  agents: AgentArtifact[];
  mcpConfigs: MCPConfigArtifact[];
  hooks: HookArtifact[];
  settings: SettingsArtifact[];
}

// ---- Individual artifact types ------------------------------

export interface BaseArtifact {
  id: string;
  name: string;
  path: string;
  ecosystem: AIEcosystem;
  size: number;
  hash: string;
  lastModified: Date;
  metadata?: Record<string, unknown>;
}

export interface RuleArtifact extends BaseArtifact {
  type: 'rule';
  content: string;
  format: 'markdown' | 'yaml' | 'json' | 'text';
  globs?: string[];
  alwaysApply?: boolean;
}

export interface PromptArtifact extends BaseArtifact {
  type: 'prompt';
  content: string;
  variables?: string[];
  tokens?: number;
}

export interface SkillArtifact extends BaseArtifact {
  type: 'skill';
  description?: string;
  triggers?: string[];
  content: string;
}

export interface AgentArtifact extends BaseArtifact {
  type: 'agent';
  model?: string;
  tools?: string[];
  systemPrompt?: string;
  config: Record<string, unknown>;
}

export interface MCPConfigArtifact extends BaseArtifact {
  type: 'mcp-config';
  servers: MCPServerConfig[];
}

export interface MCPServerConfig {
  name: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  type: 'stdio' | 'sse' | 'websocket';
}

export interface HookArtifact extends BaseArtifact {
  type: 'hook';
  hookType: 'pre-tool' | 'post-tool' | 'pre-edit' | 'post-edit' | 'custom';
  trigger?: string;
  action: string;
}

export interface SettingsArtifact extends BaseArtifact {
  type: 'settings';
  format: 'json' | 'yaml' | 'toml' | 'ini';
  parsed: Record<string, unknown>;
}

// ---- Analyzer types -----------------------------------------

export interface AnalyzerOptions {
  threshold?: number;
  ignorePatterns?: string[];
}

export interface AnalyzerResult {
  analyzer: string;
  findings: ScanFinding[];
  metadata?: Record<string, unknown>;
}

// ---- Dependency graph types ---------------------------------

export interface DependencyNode {
  id: string;
  label: string;
  type: 'package' | 'rule' | 'prompt' | 'skill' | 'agent' | 'mcp';
  path?: string;
  ecosystem?: AIEcosystem;
}

export interface DependencyEdge {
  from: string;
  to: string;
  type: 'imports' | 'extends' | 'references' | 'uses';
}

export interface DependencyGraph {
  nodes: DependencyNode[];
  edges: DependencyEdge[];
  cycles: string[][];
}

// ---- Duplication types --------------------------------------

export interface DuplicateGroup {
  id: string;
  similarity: number;
  artifacts: BaseArtifact[];
  sharedContent?: string;
}

// ---- Security types -----------------------------------------

export interface SecurityPattern {
  id: string;
  name: string;
  description: string;
  pattern: RegExp;
  severity: Severity;
  category: 'secret' | 'injection' | 'exposure' | 'privilege';
}

// ---- Renderer types -----------------------------------------

export type OutputFormat = 'json' | 'markdown' | 'tree' | 'html' | 'graphviz';

export interface RenderOptions {
  format: OutputFormat;
  outputPath?: string;
  color?: boolean;
  verbose?: boolean;
}

export interface RenderResult {
  format: OutputFormat;
  content: string;
  outputPath?: string;
}

// ---- Audit report -------------------------------------------

export interface AuditReport {
  id: string;
  version: string;
  generatedAt: Date;
  rootDir: string;
  duration: number;
  ecosystems: AIEcosystem[];
  scanResults: ScannerResult[];
  analyzerResults: AnalyzerResult[];
  dependencyGraph: DependencyGraph;
  summary: AuditSummary;
}

export interface AuditSummary {
  totalFiles: number;
  totalArtifacts: number;
  totalFindings: number;
  findingsBySeverity: Record<Severity, number>;
  findingsByCategory: Partial<Record<FindingCategory, number>>;
  ecosystemsFound: AIEcosystem[];
  healthScore: number; // 0-100
}
