import type {
  AuditReport,
  AuditSummary,
  AIEcosystem,
  ScannerResult,
  AnalyzerResult,
  ScannerOptions,
  OutputFormat,
  RenderOptions,
  DependencyGraph,
  Severity,
  FindingCategory,
} from '@ai-audit/types';
import { createTimer, generateId } from '@ai-audit/utils';

// ---- Scanner interface (implemented by each scanner pkg) ----

export interface IScanner {
  readonly ecosystem: AIEcosystem;
  scan(options: ScannerOptions): Promise<ScannerResult>;
}

// ---- Analyzer interface -------------------------------------

export interface IAnalyzer {
  readonly name: string;
  analyze(results: ScannerResult[]): Promise<AnalyzerResult>;
}

// ---- Renderer interface -------------------------------------

export interface IRenderer {
  readonly format: OutputFormat;
  render(report: AuditReport, options: RenderOptions): Promise<string>;
}

// ---- Registry -----------------------------------------------

class Registry<T extends { readonly ecosystem?: AIEcosystem; readonly name?: string; readonly format?: OutputFormat }> {
  private items: T[] = [];
  register(item: T): void {
    this.items.push(item);
  }
  getAll(): T[] {
    return [...this.items];
  }
}

// ---- Audit Engine -------------------------------------------

export interface AuditOptions {
  rootDir: string;
  ecosystems?: AIEcosystem[];
  formats?: OutputFormat[];
  outputDir?: string;
  exclude?: string[];
  verbose?: boolean;
  includeGlobal?: boolean;
}

export class AuditEngine {
  private scanners = new Registry<IScanner>();
  private analyzers = new Registry<IAnalyzer>();
  private renderers = new Registry<IRenderer>();

  registerScanner(scanner: IScanner): this {
    this.scanners.register(scanner);
    return this;
  }

  registerAnalyzer(analyzer: IAnalyzer): this {
    this.analyzers.register(analyzer);
    return this;
  }

  registerRenderer(renderer: IRenderer): this {
    this.renderers.register(renderer);
    return this;
  }

  async run(options: AuditOptions): Promise<AuditReport> {
    const timer = createTimer();

    if (options.verbose) {
      console.log(`[ai-audit] Starting audit of ${options.rootDir}`);
    }

    const scanOptions: ScannerOptions = {
      rootDir: options.rootDir,
    };
    if (options.ecosystems) {
      scanOptions.ecosystem = options.ecosystems;
    }
    if (options.exclude) {
      scanOptions.exclude = options.exclude;
    }
    if (options.includeGlobal) {
      scanOptions.includeGlobal = true;
    }

    // ---- Run scanners in parallel ---------------------------
    const scannerList = this.scanners.getAll();
    const filteredScanners = options.ecosystems
      ? scannerList.filter((s) => options.ecosystems!.includes(s.ecosystem))
      : scannerList;

    if (options.verbose) {
      console.log(`[ai-audit] Running ${filteredScanners.length} scanners...`);
    }

    const scanResults = await Promise.all(
      filteredScanners.map((s) => s.scan(scanOptions).catch((err) => {
        console.error(`[ai-audit] Scanner ${s.ecosystem} failed:`, err);
        return null;
      }))
    );
    const validScanResults = scanResults.filter((r): r is ScannerResult => r !== null);

    // ---- Run analyzers in sequence --------------------------
    const analyzerResults: AnalyzerResult[] = [];
    for (const analyzer of this.analyzers.getAll()) {
      if (options.verbose) {
        console.log(`[ai-audit] Running analyzer: ${analyzer.name}...`);
      }
      try {
        const result = await analyzer.analyze(validScanResults);
        analyzerResults.push(result);
      } catch (err) {
        console.error(`[ai-audit] Analyzer ${analyzer.name} failed:`, err);
      }
    }

    // ---- Build dependency graph -----------------------------
    const dependencyGraph = buildDependencyGraph(validScanResults);

    // ---- Compute summary ------------------------------------
    const summary = computeSummary(validScanResults, analyzerResults);

    const report: AuditReport = {
      id: generateId('audit'),
      version: '0.1.0',
      generatedAt: new Date(),
      rootDir: options.rootDir,
      duration: timer(),
      ecosystems: [...new Set(validScanResults.map((r) => r.ecosystem))],
      scanResults: validScanResults,
      analyzerResults,
      dependencyGraph,
      summary,
    };

    return report;
  }
}

// ---- Default engine factory ---------------------------------

export async function createDefaultEngine(): Promise<AuditEngine> {
  const engine = new AuditEngine();

  // Dynamically import all scanners
  const [
    { CursorScanner },
    { ClaudeScanner },
    { CodexScanner },
    { GeminiScanner },
    { VSCodeScanner },
    { NpmScanner },
    { McpScanner },
    { DependencyAnalyzer },
    { UnusedAnalyzer },
    { DuplicationAnalyzer },
    { SecurityAnalyzer },
    { JsonRenderer },
    { MarkdownRenderer },
    { TreeRenderer },
    { HtmlRenderer },
    { GraphvizRenderer },
  ] = await Promise.all([
    import('@ai-audit/scanner-cursor'),
    import('@ai-audit/scanner-claude'),
    import('@ai-audit/scanner-codex'),
    import('@ai-audit/scanner-gemini'),
    import('@ai-audit/scanner-vscode'),
    import('@ai-audit/scanner-npm'),
    import('@ai-audit/scanner-mcp'),
    import('@ai-audit/analyzer-dependency'),
    import('@ai-audit/analyzer-unused'),
    import('@ai-audit/analyzer-duplication'),
    import('@ai-audit/analyzer-security'),
    import('@ai-audit/renderer-json'),
    import('@ai-audit/renderer-markdown'),
    import('@ai-audit/renderer-tree'),
    import('@ai-audit/renderer-html'),
    import('@ai-audit/renderer-graphviz'),
  ]);

  engine
    .registerScanner(new CursorScanner())
    .registerScanner(new ClaudeScanner())
    .registerScanner(new CodexScanner())
    .registerScanner(new GeminiScanner())
    .registerScanner(new VSCodeScanner())
    .registerScanner(new NpmScanner())
    .registerScanner(new McpScanner())
    .registerAnalyzer(new DependencyAnalyzer())
    .registerAnalyzer(new UnusedAnalyzer())
    .registerAnalyzer(new DuplicationAnalyzer())
    .registerAnalyzer(new SecurityAnalyzer())
    .registerRenderer(new JsonRenderer())
    .registerRenderer(new MarkdownRenderer())
    .registerRenderer(new TreeRenderer())
    .registerRenderer(new HtmlRenderer())
    .registerRenderer(new GraphvizRenderer());

  return engine;
}

// ---- Helpers ------------------------------------------------

function buildDependencyGraph(scanResults: ScannerResult[]): DependencyGraph {
  const nodes: DependencyGraph['nodes'] = [];
  const edges: DependencyGraph['edges'] = [];
  const seen = new Set<string>();

  for (const result of scanResults) {
    const artifacts = result.artifacts;
    const allArtifacts = [
      ...artifacts.rules,
      ...artifacts.prompts,
      ...artifacts.skills,
      ...artifacts.agents,
      ...artifacts.mcpConfigs,
      ...artifacts.hooks,
    ];

    for (const artifact of allArtifacts) {
      if (!seen.has(artifact.id)) {
        seen.add(artifact.id);
        nodes.push({
          id: artifact.id,
          label: artifact.name,
          type: artifact.type === 'mcp-config' ? 'mcp' : artifact.type as DependencyGraph['nodes'][0]['type'],
          path: artifact.path,
          ecosystem: artifact.ecosystem,
        });
      }
    }
  }

  return { nodes, edges, cycles: [] };
}

function computeSummary(
  scanResults: ScannerResult[],
  analyzerResults: AnalyzerResult[]
): AuditSummary {
  const allFindings = [
    ...scanResults.flatMap((r) => r.findings),
    ...analyzerResults.flatMap((r) => r.findings),
  ];

  const findingsBySeverity: Record<Severity, number> = {
    critical: 0, high: 0, medium: 0, low: 0, info: 0,
  };
  const findingsByCategory: Partial<Record<FindingCategory, number>> = {};

  for (const finding of allFindings) {
    findingsBySeverity[finding.severity]++;
    findingsByCategory[finding.category] = (findingsByCategory[finding.category] ?? 0) + 1;
  }

  const totalArtifacts = scanResults.reduce((sum, r) => {
    const a = r.artifacts;
    return sum + a.rules.length + a.prompts.length + a.skills.length +
      a.agents.length + a.mcpConfigs.length + a.hooks.length + a.settings.length;
  }, 0);

  const totalFiles = scanResults.reduce((sum, r) => sum + r.stats.filesScanned, 0);

  // Health score: start at 100, subtract weighted penalties
  let healthScore = 100;
  healthScore -= findingsBySeverity.critical * 15;
  healthScore -= findingsBySeverity.high * 8;
  healthScore -= findingsBySeverity.medium * 3;
  healthScore -= findingsBySeverity.low * 1;
  healthScore = Math.max(0, Math.min(100, healthScore));

  return {
    totalFiles,
    totalArtifacts,
    totalFindings: allFindings.length,
    findingsBySeverity,
    findingsByCategory,
    ecosystemsFound: [...new Set(scanResults.map((r) => r.ecosystem))],
    healthScore,
  };
}

// ---- Re-exports ---------------------------------------------
export type { AuditReport, AuditOptions as AuditEngineOptions };
