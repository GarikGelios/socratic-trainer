const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { build } = require('./build');
const { knowledgeAreaHtml } = require('./synthetic-chapter');

const chapterName = '03-business-analysis-planning-and-monitoring.html';
const chapterHtml = knowledgeAreaHtml();

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'reference-model-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const book = path.join(root, 'book');
  const output = path.join(root, 'output');
  await fs.mkdir(path.join(book, 'chapters', 'nested'), { recursive: true });
  await fs.mkdir(path.join(book, 'assets'), { recursive: true });
  await fs.writeFile(path.join(book, 'index.html'), '<html><body>Index</body></html>');
  await fs.writeFile(path.join(book, 'styles.css'), 'body { color: black; }');
  await fs.writeFile(path.join(book, 'chapters', chapterName), chapterHtml);
  await fs.writeFile(path.join(book, 'chapters', 'nested', 'example.html'), '<p>Extra</p>');
  await fs.writeFile(path.join(book, 'assets', 'example.svg'), '<svg></svg>');
  return { book, output };
}

test('inventories source files with portable paths and writes the structured chapter', async (t) => {
  const { book, output } = await fixture(t);
  const result = await build({ bookPath: book, outputDir: output });
  const manifest = JSON.parse(await fs.readFile(path.join(output, 'manifest.json'), 'utf8'));
  const chapter = JSON.parse(await fs.readFile(path.join(output, 'chapter-03.json'), 'utf8'));
  const chapterPath = `chapters/${chapterName}`;
  const entry = manifest.files.find((file) => file.path === chapterPath);
  assert.equal(result.fileCount, 5);
  assert.deepEqual(manifest.files.map((file) => file.path), [
    'assets/example.svg', 'chapters/03-business-analysis-planning-and-monitoring.html', 'chapters/nested/example.html', 'index.html', 'styles.css',
  ]);
  assert.equal(entry.sha256, crypto.createHash('sha256').update(chapterHtml).digest('hex'));
  assert.equal(entry.sizeBytes, Buffer.byteLength(chapterHtml));
  assert.equal(manifest.schemaVersion, chapter.schemaVersion);
  assert.deepEqual(chapter.source, { path: chapterPath, sha256: entry.sha256 });
  assert.equal(chapter.chapter.id, 'ka:3');
  assert.equal(await fs.readFile(path.join(book, 'chapters', chapterName), 'utf8'), chapterHtml);
});

test('manifest is deterministic and changes when source content changes', async (t) => {
  const { book, output } = await fixture(t);
  const first = await build({ bookPath: book, outputDir: output });
  const original = await fs.readFile(path.join(output, 'manifest.json'), 'utf8');
  const second = await build({ bookPath: book, outputDir: output });
  assert.equal(first.snapshot, second.snapshot);
  assert.equal(await fs.readFile(path.join(output, 'manifest.json'), 'utf8'), original);
  await fs.writeFile(path.join(book, 'assets', 'example.svg'), '<svg>changed</svg>');
  const changed = await build({ bookPath: book, outputDir: output });
  assert.notEqual(changed.snapshot, first.snapshot);
});

test('rejects output inside the book, unconvertible chapters and missing chapters', async (t) => {
  const { book, output } = await fixture(t);
  const forbidden = path.join(book, 'generated');
  await assert.rejects(build({ bookPath: book, outputDir: forbidden }), /outside the book/);
  await assert.rejects(fs.access(forbidden), { code: 'ENOENT' });

  await fs.writeFile(path.join(book, 'chapters', chapterName), chapterHtml.replace('<h3>Purpose</h3>', '<h3>Surprise</h3>'));
  await assert.rejects(build({ bookPath: book, outputDir: output }), /Unknown task section/);
  await assert.rejects(fs.access(output), { code: 'ENOENT' });

  await fs.unlink(path.join(book, 'chapters', chapterName));
  await assert.rejects(build({ bookPath: book, outputDir: output }), /chapter is missing/);
  await assert.rejects(fs.access(output), { code: 'ENOENT' });
});
