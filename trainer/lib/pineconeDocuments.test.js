const test = require('node:test');
const assert = require('node:assert/strict');
const { createPineconeDocuments } = require('./pineconeDocuments');
const { createRagPipeline } = require('./rag');
const { uploadChunks } = require('../pinecone-upload');
const { parseArgs } = require('../pinecone-query');

function response(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
    text: async () => JSON.stringify(data),
  };
}

test('upsert uses the document API and checks the acknowledged count', async () => {
  const calls = [];
  const client = createPineconeDocuments({
    apiKey: 'test-key',
    indexName: 'test-index',
    fetchFn: async (url, options) => {
      calls.push({ url, options });
      if (calls.length === 1) return response({ status: { ready: true }, host: 'index.example' });
      return response({ upserted_count: 1 });
    },
  });
  const document = { _id: 'one', chunk_text: 'text', title: 'Title', doc_type: 'task' };
  await client.upsert([document]);
  assert.equal(calls[1].url, 'https://index.example/namespaces/__default__/documents/upsert');
  assert.equal(calls[1].options.headers['X-Pinecone-Api-Version'], '2026-07');
  assert.deepEqual(JSON.parse(calls[1].options.body), { documents: [document] });
  await assert.rejects(client.upsert([document, document]), /unexpected upsert count/);
  assert.equal(calls.length, 3);
});

test('uploader sends validated text and metadata in resumable batches', async () => {
  const chunks = Array.from({ length: 12 }, (_, i) => ({
    id: `id-${i}`, text: `text ${i}`, task_name: `Task ${i}`, doc_type: 'task',
  }));
  const batches = [];
  await uploadChunks(chunks, { upsert: async (batch) => batches.push(batch) }, 1, 11);
  assert.deepEqual(batches.map((batch) => batch.length), [10, 1]);
  assert.deepEqual(batches[0][0], { _id: 'id-1', chunk_text: 'text 1', title: 'Task 1', doc_type: 'task' });
  assert.equal(batches[1][0]._id, 'id-11');
  await assert.rejects(uploadChunks([...chunks, chunks[0]], { upsert: async () => assert.fail() }), /duplicate/);
  await assert.rejects(uploadChunks(chunks, { upsert: async () => { throw new Error('rate limit'); } }), /offset 0: rate limit/);
  await assert.rejects(uploadChunks(chunks, { upsert: async () => assert.fail() }, 12), /outside/);
});

test('integrated search maps response matches and propagates errors', async () => {
  const calls = [];
  const client = createPineconeDocuments({
    apiKey: 'test-key',
    indexName: 'test-index',
    fetchFn: async (url, options) => {
      calls.push({ url, options });
      if (calls.length === 1) return response({ status: { ready: true }, host: 'index.example' });
      if (calls.length === 2) return response({ matches: [{ _id: 'one', _score: 0.8, title: 'Title', doc_type: 'task' }] });
      return response({ error: 'rate limited' }, 429);
    },
  });
  assert.deepEqual(await client.search('question', 5), [
    { id: 'one', score: 0.8, metadata: { title: 'Title', doc_type: 'task' } },
  ]);
  assert.equal(calls[1].url, 'https://index.example/namespaces/__default__/documents/search');
  assert.deepEqual(JSON.parse(calls[1].options.body), {
    top_k: 5,
    score_by: [{ type: 'embed', fields: ['chunk_text'], query: 'question' }],
    include_fields: ['title', 'doc_type'],
  });
  await assert.rejects(client.search('question', 5), /429.*rate limited/);
});

test('RAG filters scores and requires matching local chunks', async () => {
  const chunk = { id: 'one', text: 'Local text' };
  const matches = [
    { id: 'one', score: 0.8, metadata: { title: 'Title', doc_type: 'task' } },
    { id: 'low', score: 0.4, metadata: {} },
  ];
  const rag = createRagPipeline({
    index: { search: async (question, topK) => {
      assert.equal(question, 'question');
      assert.equal(topK, 5);
      return matches;
    } },
    config: { topK: 5, scoreThreshold: 0.6 },
    chunkMap: new Map([['one', chunk]]),
    extractReferenceText: () => assert.fail(),
    getMetaType: (meta) => meta.doc_type,
    getMetaLabel: (meta) => meta.title,
  });
  assert.deepEqual(await rag.retrieveContext('question'), [
    { id: 'one', score: 0.8, type: 'task', label: 'Title', text: 'Local text' },
  ]);
  matches.push({ id: 'missing', score: 0.9, metadata: {} });
  await assert.rejects(rag.retrieveContext('question'), /Local chunk data not found for missing/);
});

test('query threshold can be overridden without changing the configured default', () => {
  const defaultThreshold = parseArgs(['question']).scoreThreshold;
  assert.equal(parseArgs(['question', '--chunks-only', '--threshold', '0.5']).scoreThreshold, 0.5);
  assert.equal(parseArgs(['question']).scoreThreshold, defaultThreshold);
  for (const value of ['NaN', '1.1', '-1.1', '']) {
    assert.throws(() => parseArgs(['question', '--threshold', value]), /threshold/);
  }
  assert.throws(() => parseArgs(['question', '--threshold']), /requires a numeric value/);
});
