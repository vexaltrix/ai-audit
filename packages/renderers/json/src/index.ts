import type { AuditReport, RenderOptions, OutputFormat } from '@ai-audit/types';
import { writeFile } from '@ai-audit/utils';

export class JsonRenderer {
  readonly format: OutputFormat = 'json';

  async render(report: AuditReport, options: RenderOptions): Promise<string> {
    const content = JSON.stringify(report, jsonReplacer, 2);
    if (options.outputPath) {
      writeFile(options.outputPath, content);
    }
    return content;
  }
}

function jsonReplacer(_key: string, value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (value instanceof RegExp) return value.source;
  return value;
}
