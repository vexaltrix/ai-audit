import type {
  ScannerResult,
  AnalyzerResult,
  ScanFinding,
  BaseArtifact,
  DuplicateGroup,
} from '@ai-audit/types';
import { generateId, hashContent } from '@ai-audit/utils';

export class DuplicationAnalyzer {
  readonly name = 'duplication';
  private similarityThreshold = 0.80;

  async analyze(scanResults: ScannerResult[]): Promise<AnalyzerResult> {
    const findings: ScanFinding[] = [];

    // Collect all content-bearing artifacts
    const artifacts: Array<BaseArtifact & { content: string }> = [];

    for (const result of scanResults) {
      for (const rule of result.artifacts.rules) {
        artifacts.push(rule as BaseArtifact & { content: string });
      }
      for (const prompt of result.artifacts.prompts) {
        artifacts.push(prompt as BaseArtifact & { content: string });
      }
      for (const skill of result.artifacts.skills) {
        artifacts.push(skill as BaseArtifact & { content: string });
      }
    }

    if (artifacts.length < 2) {
      return { analyzer: this.name, findings };
    }

    // ---- Exact duplicate detection (hash-based) -------------
    const hashGroups = new Map<string, typeof artifacts>();
    for (const artifact of artifacts) {
      const normalized = normalizeContent(artifact.content);
      const hash = hashContent(normalized);
      const group = hashGroups.get(hash) ?? [];
      group.push(artifact);
      hashGroups.set(hash, group);
    }

    for (const group of hashGroups.values()) {
      if (group.length < 2) continue;
      findings.push({
        id: generateId('duplication'),
        severity: 'medium',
        category: 'duplication',
        title: 'Exact duplicate content detected',
        description: `${group.length} artifacts have identical content: ${group.map((a) => a.name).join(', ')}`,
        location: { file: group[0]?.path ?? '' },
        suggestion: 'Consolidate duplicate artifacts into a single shared file and reference it from multiple places.',
        metadata: {
          duplicates: group.map((a) => ({ id: a.id, name: a.name, path: a.path })),
        },
      });
    }

    // ---- Similarity detection (Jaccard on trigrams) ---------
    const maxSimilarityArtifacts = 400;
    const processed = artifacts
      .filter((a) => a.content.length > 100)
      .slice(0, maxSimilarityArtifacts)
      .map((artifact) => {
        const normalized = normalizeContent(artifact.content);
        return {
          artifact,
          trigrams: getTrigrams(normalized),
        };
      });
    const similarGroups: DuplicateGroup[] = [];
    const paired = new Set<string>();

    for (let i = 0; i < processed.length; i++) {
      for (let j = i + 1; j < processed.length; j++) {
        const a = processed[i]!;
        const b = processed[j]!;
        const artifactA = a.artifact;
        const artifactB = b.artifact;
        const pairKey = [artifactA.id, artifactB.id].sort().join(':');
        if (paired.has(pairKey)) continue;

        const similarity = jaccardSimilarity(a.trigrams, b.trigrams);

        if (similarity >= this.similarityThreshold && similarity < 1.0) {
          paired.add(pairKey);
          similarGroups.push({
            id: generateId('dup-group'),
            similarity,
            artifacts: [artifactA, artifactB],
          });

          findings.push({
            id: generateId('duplication'),
            severity: 'low',
            category: 'duplication',
            title: `Similar content detected (${Math.round(similarity * 100)}% similar)`,
            description: `"${artifactA.name}" and "${artifactB.name}" have ${Math.round(similarity * 100)}% similar content.`,
            location: { file: artifactA.path },
            suggestion: 'Consider extracting shared content into a common base file.',
            metadata: {
              similarity,
              files: [artifactA.path, artifactB.path],
            },
          });
        }
      }
    }

    // ---- Repeated sections within single files --------------
    for (const artifact of artifacts) {
      const repeatedSections = findRepeatedSections(artifact.content);
      if (repeatedSections.length > 0) {
        findings.push({
          id: generateId('duplication'),
          severity: 'info',
          category: 'duplication',
          title: `Repeated sections in "${artifact.name}"`,
          description: `Found ${repeatedSections.length} repeated section(s) within the same file.`,
          location: { file: artifact.path },
          suggestion: 'Extract repeated sections into variables or separate referenced files.',
        });
      }
    }

    return {
      analyzer: this.name,
      findings,
      metadata: {
        artifactsAnalyzed: artifacts.length,
        exactDuplicateGroups: [...hashGroups.values()].filter((g) => g.length > 1).length,
        similarGroups: similarGroups.length,
        similarityArtifactsAnalyzed: processed.length,
      },
    };
  }
}

// ---- Helpers ------------------------------------------------

function normalizeContent(content: string): string {
  return content
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[^\w\s]/g, '')
    .trim();
}

function getTrigrams(text: string): Set<string> {
  const trigrams = new Set<string>();
  for (let i = 0; i < text.length - 2; i++) {
    trigrams.add(text.slice(i, i + 3));
  }
  return trigrams;
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1;
  const intersection = new Set([...a].filter((x) => b.has(x)));
  const union = new Set([...a, ...b]);
  return intersection.size / union.size;
}

function findRepeatedSections(content: string): string[] {
  const lines = content.split('\n').filter((l) => l.trim().length > 20);
  const seen = new Map<string, number>();
  const repeated: string[] = [];

  for (const line of lines) {
    const normalized = line.trim().toLowerCase();
    const count = (seen.get(normalized) ?? 0) + 1;
    seen.set(normalized, count);
    if (count === 2) {
      repeated.push(line.trim());
    }
  }
  return repeated;
}
