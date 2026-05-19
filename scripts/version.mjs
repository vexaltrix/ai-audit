#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const bumpType = process.argv[2];
const allowed = new Set(['patch', 'minor', 'major']);

if (!allowed.has(bumpType)) {
  console.error('Usage: node scripts/version.mjs <patch|minor|major>');
  process.exit(1);
}

const rootDir = process.cwd();
const packageFiles = findPackageJsonFiles(rootDir);
const rootPackagePath = path.join(rootDir, 'package.json');
const rootPackage = readJson(rootPackagePath);
const nextVersion = bumpVersion(rootPackage.version, bumpType);

for (const filePath of packageFiles) {
  const pkg = readJson(filePath);
  if (typeof pkg.version !== 'string') continue;
  pkg.version = nextVersion;
  fs.writeFileSync(filePath, JSON.stringify(pkg, null, 2) + '\n');
}

console.log(`Bumped workspace version to ${nextVersion}`);

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function bumpVersion(version, kind) {
  const parts = String(version).split('.').map((part) => Number.parseInt(part, 10));
  if (parts.length !== 3 || parts.some((part) => Number.isNaN(part))) {
    throw new Error(`Invalid version: ${version}`);
  }

  const [major, minor, patch] = parts;
  switch (kind) {
    case 'major':
      return `${major + 1}.0.0`;
    case 'minor':
      return `${major}.${minor + 1}.0`;
    case 'patch':
      return `${major}.${minor}.${patch + 1}`;
    default:
      throw new Error(`Unsupported bump type: ${kind}`);
  }
}

function findPackageJsonFiles(dir) {
  const results = [];
  walk(dir);
  return results;

  function walk(currentDir) {
    let entries;
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (shouldSkip(entry.name)) continue;
      const entryPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(entryPath);
      } else if (entry.isFile() && entry.name === 'package.json') {
        results.push(entryPath);
      }
    }
  }
}

function shouldSkip(name) {
  return name === 'node_modules' || name === 'dist' || name === '.turbo' || name === '.git';
}
