// Lightweight CLI arg parser — no external deps
// Supports: flags (--flag), options (--key value / --key=value), positionals, aliases

export interface ParsedArgs {
  positionals: string[];
  flags: Set<string>;
  options: Map<string, string>;
  raw: string[];
}

export interface ArgSpec {
  name: string;
  alias?: string;
  type: 'flag' | 'option';
  description: string;
  default?: string;
}

export function parseArgs(argv: string[], specs: ArgSpec[]): ParsedArgs {
  const positionals: string[] = [];
  const flags = new Set<string>();
  const options = new Map<string, string>();

  // Build alias lookup
  const aliasMap = new Map<string, string>(); // alias → canonical name
  for (const spec of specs) {
    if (spec.alias) {
      aliasMap.set(spec.alias, spec.name);
    }
  }

  // Apply defaults
  for (const spec of specs) {
    if (spec.type === 'option' && spec.default !== undefined) {
      options.set(spec.name, spec.default);
    }
  }

  let i = 0;
  while (i < argv.length) {
    const arg = argv[i]!;

    if (arg === '--') {
      // Everything after -- is a positional
      positionals.push(...argv.slice(i + 1));
      break;
    }

    if (arg.startsWith('--')) {
      const eqIdx = arg.indexOf('=');
      if (eqIdx !== -1) {
        // --key=value
        const key = arg.slice(2, eqIdx);
        const val = arg.slice(eqIdx + 1);
        const canonical = aliasMap.get(key) ?? key;
        options.set(canonical, val);
      } else {
        const key = arg.slice(2);
        const canonical = aliasMap.get(key) ?? key;
        const spec = specs.find((s) => s.name === canonical || s.alias === key);
        if (spec?.type === 'option') {
          const nextArg = argv[i + 1];
          if (nextArg !== undefined && !nextArg.startsWith('-')) {
            options.set(canonical, nextArg);
            i++;
          }
        } else {
          flags.add(canonical);
        }
      }
    } else if (arg.startsWith('-') && arg.length === 2) {
      // Short flag: -v, -h etc.
      const key = arg.slice(1);
      const canonical = aliasMap.get(key) ?? key;
      const spec = specs.find((s) => s.alias === key);
      if (spec?.type === 'option') {
        const nextArg = argv[i + 1];
        if (nextArg !== undefined && !nextArg.startsWith('-')) {
          options.set(canonical, nextArg);
          i++;
        }
      } else {
        flags.add(canonical);
      }
    } else {
      positionals.push(arg);
    }

    i++;
  }

  return { positionals, flags, options, raw: argv };
}

export function hasFlag(parsed: ParsedArgs, ...names: string[]): boolean {
  return names.some((n) => parsed.flags.has(n));
}

export function getOption(parsed: ParsedArgs, name: string): string | undefined {
  return parsed.options.get(name);
}
