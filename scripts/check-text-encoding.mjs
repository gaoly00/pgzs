import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const scannedDirectories = ['src', 'scripts', 'docs', 'tasks'];
const scannedRootFiles = [
  'AGENTS.md',
  'CLAUDE.md',
  'README.md',
  'eslint.config.mjs',
  'next.config.ts',
  'package.json',
  'tsconfig.json',
  'vitest.config.ts',
  'vitest.setup.ts',
];
const textExtensions = new Set([
  '.cjs', '.css', '.js', '.json', '.jsx', '.md', '.mjs', '.scss',
  '.ts', '.tsx', '.txt', '.yaml', '.yml',
]);
const ignoredDirectories = new Set(['.git', '.next', 'coverage', 'node_modules']);
const utf8Decoder = new TextDecoder('utf-8', { fatal: true });
const gb18030Decoder = new TextDecoder('gb18030', { fatal: true });

function buildGbkReverseMap() {
  const result = new Map();
  for (let first = 0x81; first <= 0xfe; first += 1) {
    for (let second = 0x40; second <= 0xfe; second += 1) {
      if (second === 0x7f) continue;
      try {
        const character = gb18030Decoder.decode(Uint8Array.of(first, second));
        if ([...character].length === 1 && character !== '\uFFFD') {
          result.set(character, [first, second]);
        }
      } catch {
        // Not every two-byte sequence is assigned in GB18030.
      }
    }
  }
  return result;
}

const gbkReverseMap = buildGbkReverseMap();

async function collectFiles(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.isDirectory() && ignoredDirectories.has(entry.name)) continue;
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await collectFiles(entryPath));
    else if (textExtensions.has(path.extname(entry.name).toLowerCase())) files.push(entryPath);
  }
  return files;
}

function recoverUtf8FromGbkMojibake(value) {
  const bytes = [];
  for (const character of value) {
    const encoded = gbkReverseMap.get(character);
    if (!encoded) return null;
    bytes.push(...encoded);
  }

  try {
    const recovered = utf8Decoder.decode(Uint8Array.from(bytes));
    return [...recovered].length < [...value].length ? recovered : null;
  } catch {
    return null;
  }
}

function findMojibake(text) {
  const issues = [];
  const lines = text.split(/\r?\n/u);
  for (const [index, line] of lines.entries()) {
    if (line.includes('\uFFFD') || /[\uE000-\uF8FF]/u.test(line)) {
      issues.push({ line: index + 1, sample: line.trim() });
      continue;
    }

    for (const match of line.matchAll(/[^\x00-\x7F\s]{2,}/gu)) {
      if (recoverUtf8FromGbkMojibake(match[0])) {
        issues.push({ line: index + 1, sample: line.trim() });
        break;
      }
    }
  }
  return issues;
}

const files = [];
for (const directory of scannedDirectories) {
  files.push(...await collectFiles(path.join(root, directory)));
}
files.push(...scannedRootFiles.map((file) => path.join(root, file)));

const failures = [];
for (const file of files) {
  const bytes = await readFile(file);
  let text;
  try {
    text = utf8Decoder.decode(bytes);
  } catch {
    failures.push(`${path.relative(root, file)}: invalid UTF-8`);
    continue;
  }

  for (const issue of findMojibake(text)) {
    failures.push(`${path.relative(root, file)}:${issue.line}: possible mojibake: ${issue.sample}`);
  }
}

if (failures.length > 0) {
  console.error('Text encoding check failed:');
  for (const failure of failures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log(`Text encoding check passed (${files.length} files).`);
}
