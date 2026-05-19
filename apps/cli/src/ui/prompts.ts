import * as readline from 'node:readline';
import { cyan, dim, bold, green, printLine } from './output.js';

// ---- Single input prompt -----------------------------------

export async function prompt(question: string, defaultVal?: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const q = defaultVal
    ? `  ${cyan('?')} ${question} ${dim(`(${defaultVal})`)} › `
    : `  ${cyan('?')} ${question} › `;

  return new Promise((resolve) => {
    rl.question(q, (answer) => {
      rl.close();
      resolve(answer.trim() || defaultVal || '');
    });
  });
}

// ---- Confirm y/n -------------------------------------------

export async function confirm(question: string, defaultVal = false): Promise<boolean> {
  const hint = defaultVal ? 'Y/n' : 'y/N';
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(`  ${cyan('?')} ${question} ${dim(`(${hint})`)} › `, (answer) => {
      rl.close();
      const a = answer.trim().toLowerCase();
      resolve(a === '' ? defaultVal : a === 'y' || a === 'yes');
    });
  });
}

// ---- Select from list (keyboard-driven) --------------------

export async function select<T extends string>(
  question: string,
  choices: Array<{ value: T; label: string; hint?: string }>
): Promise<T> {
  if (!process.stdin.isTTY) {
    // Fallback: list and prompt for number
    printLine(`\n  ${cyan('?')} ${question}`);
    choices.forEach((c, i) => {
      printLine(`    ${dim(String(i + 1) + '.')} ${c.label}${c.hint ? dim(' — ' + c.hint) : ''}`);
    });
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    return new Promise((resolve) => {
      rl.question(`  › `, (answer) => {
        rl.close();
        const idx = parseInt(answer.trim(), 10) - 1;
        resolve(choices[Math.max(0, Math.min(idx, choices.length - 1))]?.value ?? choices[0]!.value);
      });
    });
  }

  return new Promise((resolve) => {
    let selected = 0;

    const render = () => {
      // Move up to redraw
      process.stdout.write(`\x1b[${choices.length + 1}A`);
      printLine(`  ${cyan('?')} ${bold(question)}`);
      choices.forEach((c, i) => {
        const isSelected = i === selected;
        const pointer = isSelected ? green('❯') : ' ';
        const label = isSelected ? bold(c.label) : c.label;
        const hint = c.hint ? dim(` — ${c.hint}`) : '';
        printLine(`    ${pointer} ${label}${hint}`);
      });
    };

    // Initial render
    printLine(`  ${cyan('?')} ${bold(question)}`);
    choices.forEach((c, i) => {
      const isSelected = i === selected;
      const pointer = isSelected ? green('❯') : ' ';
      const label = isSelected ? bold(c.label) : c.label;
      const hint = c.hint ? dim(` — ${c.hint}`) : '';
      printLine(`    ${pointer} ${label}${hint}`);
    });

    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding('utf8');

    const onData = (key: string) => {
      const UP = '\x1b[A';
      const DOWN = '\x1b[B';
      const ENTER = '\r';
      const CTRL_C = '\x03';

      if (key === CTRL_C) {
        process.stdin.setRawMode(false);
        process.stdin.pause();
        process.exit(0);
      } else if (key === UP) {
        selected = (selected - 1 + choices.length) % choices.length;
        render();
      } else if (key === DOWN) {
        selected = (selected + 1) % choices.length;
        render();
      } else if (key === ENTER) {
        process.stdin.setRawMode(false);
        process.stdin.pause();
        process.stdin.removeListener('data', onData);
        // Clear selection UI, print chosen
        process.stdout.write(`\x1b[${choices.length + 1}A`);
        for (let i = 0; i <= choices.length; i++) {
          process.stdout.write('\x1b[2K\x1b[1B');
        }
        process.stdout.write(`\x1b[${choices.length + 1}A`);
        printLine(`  ${green('✔')} ${bold(question)} ${dim('›')} ${bold(choices[selected]!.label)}`);
        for (let i = 0; i < choices.length; i++) process.stdout.write('\x1b[2K\x1b[1B');
        resolve(choices[selected]!.value);
      }
    };

    process.stdin.on('data', onData);
  });
}

// ---- Multi-select with spacebar ----------------------------

export async function multiSelect<T extends string>(
  question: string,
  choices: Array<{ value: T; label: string; checked?: boolean }>
): Promise<T[]> {
  const checked = new Set<number>(
    choices.flatMap((c, i) => (c.checked ? [i] : []))
  );

  if (!process.stdin.isTTY) {
    printLine(`\n  ${cyan('?')} ${question} ${dim('(comma-separated numbers)')}`);
    choices.forEach((c, i) => printLine(`    ${dim(String(i + 1) + '.')} ${c.label}`));
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    return new Promise((resolve) => {
      rl.question('  › ', (answer) => {
        rl.close();
        const indices = answer.split(',').map((s) => parseInt(s.trim(), 10) - 1);
        resolve(choices.filter((_, i) => indices.includes(i)).map((c) => c.value));
      });
    });
  }

  return new Promise((resolve) => {
    let cursor = 0;

    const render = (firstRender = false) => {
      if (!firstRender) {
        process.stdout.write(`\x1b[${choices.length + 1}A`);
      }
      printLine(`  ${cyan('?')} ${bold(question)} ${dim('(space to toggle, enter to confirm)')}`);
      choices.forEach((c, i) => {
        const isCursor = i === cursor;
        const isChecked = checked.has(i);
        const pointer = isCursor ? cyan('❯') : ' ';
        const box = isChecked ? green('◉') : dim('◯');
        const label = isCursor ? bold(c.label) : c.label;
        printLine(`    ${pointer} ${box} ${label}`);
      });
    };

    render(true);

    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding('utf8');

    const onData = (key: string) => {
      const UP = '\x1b[A', DOWN = '\x1b[B', SPACE = ' ', ENTER = '\r', CTRL_C = '\x03';

      if (key === CTRL_C) { process.stdin.setRawMode(false); process.exit(0); }
      else if (key === UP) { cursor = (cursor - 1 + choices.length) % choices.length; render(); }
      else if (key === DOWN) { cursor = (cursor + 1) % choices.length; render(); }
      else if (key === SPACE) {
        if (checked.has(cursor)) checked.delete(cursor); else checked.add(cursor);
        render();
      } else if (key === ENTER) {
        process.stdin.setRawMode(false);
        process.stdin.pause();
        process.stdin.removeListener('data', onData);
        resolve(choices.filter((_, i) => checked.has(i)).map((c) => c.value));
      }
    };

    process.stdin.on('data', onData);
  });
}
