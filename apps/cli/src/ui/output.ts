import * as readline from 'node:readline';
import type { Severity } from '@ai-audit/types';

// ---- Colors ------------------------------------------------

const COLORS = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
  white: '\x1b[37m',
  gray: '\x1b[90m',
  brightRed: '\x1b[91m',
  brightGreen: '\x1b[92m',
  brightYellow: '\x1b[93m',
  brightBlue: '\x1b[94m',
  brightMagenta: '\x1b[95m',
  brightCyan: '\x1b[96m',
};

let colorEnabled = process.stdout.isTTY && process.env['NO_COLOR'] === undefined;

export function setColor(enabled: boolean): void {
  colorEnabled = enabled;
}

export function c(text: string, ...codes: string[]): string {
  if (!colorEnabled) return text;
  return codes.join('') + text + COLORS.reset;
}

export const bold = (t: string) => c(t, COLORS.bold);
export const dim = (t: string) => c(t, COLORS.dim);
export const red = (t: string) => c(t, COLORS.red);
export const green = (t: string) => c(t, COLORS.green);
export const yellow = (t: string) => c(t, COLORS.yellow);
export const blue = (t: string) => c(t, COLORS.blue);
export const cyan = (t: string) => c(t, COLORS.cyan);
export const gray = (t: string) => c(t, COLORS.gray);
export const magenta = (t: string) => c(t, COLORS.magenta);

export function severityColor(sev: Severity): (t: string) => string {
  switch (sev) {
    case 'critical': return (t) => c(t, COLORS.bold, COLORS.red);
    case 'high':     return (t) => c(t, COLORS.brightRed);
    case 'medium':   return (t) => c(t, COLORS.yellow);
    case 'low':      return (t) => c(t, COLORS.blue);
    case 'info':     return (t) => c(t, COLORS.gray);
  }
}

export const SEV_ICON: Record<Severity, string> = {
  critical: '🔴',
  high:     '🟠',
  medium:   '🟡',
  low:      '🔵',
  info:     '⚪',
};

// ---- Spinner ------------------------------------------------

const SPINNER_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];

export class Spinner {
  private frame = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private current = '';

  start(msg: string): void {
    if (!process.stderr.isTTY) {
      process.stderr.write(`  ${msg}...\n`);
      return;
    }
    this.current = msg;
    this.timer = setInterval(() => {
      const icon = SPINNER_FRAMES[this.frame % SPINNER_FRAMES.length]!;
      readline.clearLine(process.stderr, 0);
      readline.cursorTo(process.stderr, 0);
      process.stderr.write(cyan(`  ${icon} ${this.current}`));
      this.frame++;
    }, 80);
  }

  update(msg: string): void {
    this.current = msg;
  }

  succeed(msg?: string): void {
    this.stop();
    process.stderr.write(`  ${green('✔')} ${msg ?? this.current}\n`);
  }

  fail(msg?: string): void {
    this.stop();
    process.stderr.write(`  ${red('✖')} ${msg ?? this.current}\n`);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (process.stderr.isTTY) {
      readline.clearLine(process.stderr, 0);
      readline.cursorTo(process.stderr, 0);
    }
  }
}

// ---- Print utilities ----------------------------------------

export function printLine(msg = ''): void {
  process.stdout.write(msg + '\n');
}

export function printErr(msg: string): void {
  process.stderr.write(msg + '\n');
}

export function printHeader(title: string): void {
  const line = '─'.repeat(Math.min(process.stdout.columns ?? 80, 72));
  printLine('');
  printLine(bold(cyan(`  ${title}`)));
  printLine(dim(`  ${line}`));
}

export function printSection(title: string): void {
  printLine('');
  printLine(bold(`  ${title}`));
}

export function printTable(
  headers: string[],
  rows: string[][],
  opts: { indent?: number; colWidths?: number[] } = {}
): void {
  const indent = ' '.repeat(opts.indent ?? 2);
  const colWidths = opts.colWidths ?? headers.map((h, i) => {
    const maxData = rows.reduce((m, r) => Math.max(m, (r[i] ?? '').length), 0);
    return Math.max(h.length, maxData) + 2;
  });

  const headerRow = headers.map((h, i) => bold(h.padEnd(colWidths[i] ?? 10))).join('  ');
  const divider = colWidths.map((w) => '─'.repeat(w)).join('  ');

  printLine(indent + headerRow);
  printLine(indent + dim(divider));
  for (const row of rows) {
    printLine(indent + row.map((cell, i) => cell.padEnd(colWidths[i] ?? 10)).join('  '));
  }
}

export function printProgressBar(
  label: string,
  value: number,
  max: number,
  width = 24
): void {
  const pct = max === 0 ? 0 : value / max;
  const filled = Math.round(pct * width);
  const bar = '█'.repeat(filled) + dim('░'.repeat(width - filled));
  printLine(`  ${label.padEnd(20)} ${bar} ${String(value).padStart(4)}/${max}`);
}

// ---- Box drawing -------------------------------------------

export function printBox(lines: string[], opts: { title?: string; width?: number } = {}): void {
  const w = opts.width ?? Math.min(process.stdout.columns ?? 80, 80) - 4;
  const top = `╭${'─'.repeat(w - 2)}╮`;
  const bottom = `╰${'─'.repeat(w - 2)}╯`;

  printLine(dim(`  ${top}`));
  if (opts.title) {
    const titlePad = Math.max(0, w - 4 - opts.title.length);
    printLine(dim('  │ ') + bold(opts.title) + ' '.repeat(titlePad) + dim(' │'));
    printLine(dim(`  ├${'─'.repeat(w - 2)}┤`));
  }
  for (const line of lines) {
    const stripped = line.replace(/\x1b\[[0-9;]*m/g, '');
    const pad = Math.max(0, w - 4 - stripped.length);
    printLine(dim('  │ ') + line + ' '.repeat(pad) + dim(' │'));
  }
  printLine(dim(`  ${bottom}`));
}

// ---- Health score display ----------------------------------

export function printHealthScore(score: number): void {
  const bar = buildHealthBar(score);
  const label = score >= 80 ? green('Excellent') : score >= 60 ? yellow('Good') : score >= 40 ? yellow('Needs Attention') : red('Critical');
  printLine(`  ${bold('Health')}  ${bar}  ${bold(String(score))}/100  ${label}`);
}

function buildHealthBar(score: number, width = 20): string {
  const filled = Math.round((score / 100) * width);
  const color = score >= 80 ? green : score >= 60 ? yellow : red;
  return color('█'.repeat(filled)) + dim('░'.repeat(width - filled));
}
