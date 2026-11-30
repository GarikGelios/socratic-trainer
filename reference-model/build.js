'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { SCHEMA_VERSION, convertKnowledgeArea } = require('./knowledge-area-template');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const CHAPTER = 'chapters/03-business-analysis-planning-and-monitoring.html';
const toPosix = (relativePath) => relativePath.split(path.sep).join('/');

function sha256(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

async function collectFiles(root, relativeDir) {
  const entries = await fs.readdir(path.join(root, relativeDir), { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const relative = path.join(relativeDir, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`Symbolic links are not supported in the source inventory: ${relative}`);
    if (entry.isDirectory()) files.push(...await collectFiles(root, relative));
    else if (entry.isFile()) files.push(relative);
    else throw new Error(`Unsupported source entry: ${relative}`);
  }
  return files;
}

async function inventory(bookRoot) {
  for (const relativePath of ['index.html', 'styles.css', 'chapters', 'assets']) {
    const stat = await fs.lstat(path.join(bookRoot, relativePath));
    if (stat.isSymbolicLink()) throw new Error(`Symbolic links are not supported in the source inventory: ${relativePath}`);
  }
  const paths = [
    'index.html',
    'styles.css',
    ...await collectFiles(bookRoot, 'chapters'),
    ...await collectFiles(bookRoot, 'assets'),
  ].map(toPosix).sort();
  const files = [];
  for (const relativePath of paths) {
    const bytes = await fs.readFile(path.join(bookRoot, relativePath));
    files.push({ path: relativePath, sizeBytes: bytes.length, sha256: sha256(bytes) });
  }
  return files;
}

function isWithin(parent, candidate) {
  const relative = path.relative(parent, candidate);
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
}

async function resolveWithExistingAncestor(target) {
  let existing = path.resolve(target);
  const suffix = [];
  while (true) {
    try {
      const real = await fs.realpath(existing);
      return path.join(real, ...suffix.reverse());
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
      const parent = path.dirname(existing);
      if (parent === existing) throw err;
      suffix.push(path.basename(existing));
      existing = parent;
    }
  }
}

async function build({ bookPath, outputDir }) {
  if (!bookPath || !outputDir) throw new Error('Book path and output directory are required');
  const bookRoot = await fs.realpath(bookPath);
  const resolvedOutput = await resolveWithExistingAncestor(outputDir);
  if (isWithin(bookRoot, resolvedOutput)) throw new Error('Output directory must be outside the book repository');

  const files = await inventory(bookRoot);
  const chapterSource = files.find((file) => file.path === CHAPTER);
  if (!chapterSource) throw new Error(`Representative chapter is missing: ${CHAPTER}`);
  const chapterBytes = await fs.readFile(path.join(bookRoot, CHAPTER));
  if (sha256(chapterBytes) !== chapterSource.sha256) throw new Error('Representative chapter changed during inventory; retry');
  const chapter = convertKnowledgeArea(chapterBytes.toString('utf8'), chapterSource);
  const manifest = {
    schemaVersion: SCHEMA_VERSION,
    sourceSnapshotSha256: sha256(JSON.stringify(files.map((file) => [file.path, file.sha256]))),
    files,
  };

  await fs.mkdir(resolvedOutput, { recursive: true });
  const chapterOutput = path.join(resolvedOutput, 'chapter-03.json');
  const manifestOutput = path.join(resolvedOutput, 'manifest.json');
  for (const output of [chapterOutput, manifestOutput]) {
    try {
      if ((await fs.lstat(output)).isSymbolicLink()) throw new Error(`Output must not be a symbolic link: ${output}`);
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
  }
  await fs.writeFile(chapterOutput, `${JSON.stringify(chapter, null, 2)}\n`, 'utf8');
  await fs.writeFile(manifestOutput, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return { fileCount: files.length, snapshot: manifest.sourceSnapshotSha256 };
}

async function main() {
  require('dotenv').config({ path: path.join(PROJECT_ROOT, '.env') });
  const bookPath = path.resolve(PROJECT_ROOT, process.env.BOOK_PATH || '../html-book');
  const outputDir = path.join(__dirname, 'data');
  const result = await build({ bookPath, outputDir });
  console.log(`Inventoried ${result.fileCount} source files.`);
  console.log(`Source snapshot SHA-256: ${result.snapshot}`);
  console.log(`Wrote manifest and chapter JSON to ${outputDir}`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Reference model build failed:', err.message);
    process.exitCode = 1;
  });
}

module.exports = { build, inventory };
