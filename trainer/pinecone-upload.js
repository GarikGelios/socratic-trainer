// Uploads chunk text to a Pinecone document index with integrated embeddings.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const fs = require('fs');
const path = require('path');
const { CONFIG } = require('./config');
const { getChunkId } = require('./lib/chunkAccessors');
const { createPineconeDocuments } = require('./lib/pineconeDocuments');

const chunksFile = path.join(__dirname, '..', 'chunker', 'embeddings-chunks.jsonl');
const batchSize = 10;

async function uploadChunks(chunks, index, start = 0, count = Infinity) {
  if (!Number.isSafeInteger(start) || start < 0 ||
      !(count === Infinity || (Number.isSafeInteger(count) && count > 0))) {
    throw new Error('Usage: node trainer\\pinecone-upload.js [start] [count]');
  }
  const ids = new Set();
  const documents = chunks.map((chunk) => {
    const id = getChunkId(chunk);
    if (typeof id !== 'string' || !id.trim() ||
        typeof chunk.text !== 'string' || !chunk.text.trim() || ids.has(id)) {
      throw new Error(`Missing or duplicate chunk ID or missing text: ${id}`);
    }
    ids.add(id);
    return {
      _id: id,
      chunk_text: chunk.text,
      title: chunk.title || chunk.task_name || chunk.technique_name || chunk.section_title || chunk.term || id,
      doc_type: chunk.doc_type || '',
    };
  });
  if (start >= documents.length) throw new Error(`Start offset ${start} is outside ${documents.length} chunks`);

  const end = Math.min(documents.length, start + count);
  for (let i = start; i < end; i += batchSize) {
    const batch = documents.slice(i, Math.min(i + batchSize, end));
    if (Buffer.byteLength(JSON.stringify({ documents: batch }), 'utf8') > 1700000) {
      throw new Error(`Batch at offset ${i} is too large; reduce batchSize`);
    }
    try {
      await index.upsert(batch);
    } catch (err) {
      throw new Error(`Upload failed at offset ${i}: ${err.message}`);
    }
    console.log(`Uploaded through offset ${i + batch.length - 1} of ${documents.length - 1}`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length > 2) throw new Error('Usage: node trainer\\pinecone-upload.js [start] [count]');
  const start = args[0] === undefined ? 0 : Number(args[0]);
  const count = args[1] === undefined ? Infinity : Number(args[1]);
  const chunks = fs.readFileSync(chunksFile, 'utf8').split('\n').filter(Boolean).map(JSON.parse);
  const index = createPineconeDocuments({ apiKey: process.env.PINECONE_API_KEY, indexName: CONFIG.indexName });
  await uploadChunks(chunks, index, start, count);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('❌ Error:', err.message);
    process.exitCode = 1;
  });
}

module.exports = { uploadChunks };
