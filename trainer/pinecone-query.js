// BABOK RAG Query Script
// Searches a Pinecone document index and generates an answer
//
// Setup:
//   1. Add PINECONE_API_KEY and OPENAI_API_KEY to .env file
//   2. Ensure documents are uploaded (node trainer/pinecone-upload.js)
//
// Usage:
//   node trainer/pinecone-query.js "What is stakeholder engagement?"
//   node trainer/pinecone-query.js "What techniques help with elicitation?" --chunks-only
//   node trainer/pinecone-query.js "Explain the BACCM model" --top 10
//   node trainer/pinecone-query.js "What is stakeholder engagement?" --chunks-only --threshold 0.5

require('dotenv').config();
const OpenAI = require('openai');
const { createPineconeDocuments } = require('./lib/pineconeDocuments');
const { CONFIG: serverConfig } = require('./config');

// ============================================================================
// CONFIGURATION
// ============================================================================

const CONFIG = {
  indexName: serverConfig.indexName,
  chatModel: 'gpt-4o-mini',
  topK: 10,               // number of chunks to retrieve
  scoreThreshold: serverConfig.scoreThreshold,
};

// ============================================================================
// PARSE CLI ARGUMENTS
// ============================================================================

function parseArgs(args = process.argv.slice(2)) {
  const options = {
    question: '', chunksOnly: false, topK: CONFIG.topK, scoreThreshold: CONFIG.scoreThreshold,
  };

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--chunks-only') {
      options.chunksOnly = true;
    } else if (args[i] === '--top' || args[i] === '--threshold') {
      const option = args[i];
      if (args[i + 1] === undefined || !args[i + 1].trim()) {
        throw new Error(`${option} requires a numeric value`);
      }
      const value = Number(args[i + 1]);
      if (option === '--top') options.topK = value;
      else options.scoreThreshold = value;
      i++;
    } else if (!args[i].startsWith('--')) {
      options.question = args[i];
    }
  }

  if (!options.question) {
    console.error('Usage: node trainer/pinecone-query.js "Your question here" [--chunks-only] [--top N] [--threshold N]');
    console.error('\nExamples:');
    console.error('  node trainer/pinecone-query.js "What is stakeholder engagement?"');
    console.error('  node trainer/pinecone-query.js "List elicitation techniques" --chunks-only');
    console.error('  node trainer/pinecone-query.js "Explain BACCM" --top 10');
    throw new Error('A question is required');
  }
  if (!Number.isSafeInteger(options.topK) || options.topK < 1 || options.topK > 10000) {
    throw new Error('--top must be an integer between 1 and 10000');
  }
  if (!Number.isFinite(options.scoreThreshold) || options.scoreThreshold < -1 || options.scoreThreshold > 1) {
    throw new Error('--threshold must be a number between -1 and 1');
  }

  return options;
}

// ============================================================================
// QUERY PIPELINE
// ============================================================================

async function main() {
  const { question, chunksOnly, topK, scoreThreshold } = parseArgs();

  if (!process.env.PINECONE_API_KEY) {
    console.error('❌ PINECONE_API_KEY not set in .env');
    process.exit(1);
  }
  if (!chunksOnly && !process.env.OPENAI_API_KEY) {
    console.error('❌ OPENAI_API_KEY not set in .env');
    process.exit(1);
  }

  const index = createPineconeDocuments({ apiKey: process.env.PINECONE_API_KEY, indexName: CONFIG.indexName });

  console.log(`\n❓ Question: "${question}"\n`);
  console.log(`📎 Querying Pinecone (top ${topK})...\n`);

  const results = await index.search(question, topK);
  const matches = results.filter(m => m.score >= scoreThreshold);

  if (matches.length === 0) {
    if (results.length === 0) {
      console.log('⚠️  Pinecone returned no matches.');
    } else {
      const bestScore = Math.max(...results.map(m => m.score));
      console.log(`⚠️  All ${results.length} matches are below the ${scoreThreshold} score threshold (best: ${bestScore.toFixed(3)}).`);
      console.log('Use --threshold to inspect lower-scoring results; check their relevance before changing the chat setting.');
    }
    return;
  }

  const fs = require('fs');
  const chunksFile = require('path').join(__dirname, '../chunker/embeddings-chunks.jsonl');
  const chunkLines = fs.readFileSync(chunksFile, 'utf8').split('\n').filter(Boolean);
  const chunkMap = new Map();
  chunkLines.forEach(line => {
    const chunk = JSON.parse(line);
    const key = chunk.id || chunk.chunk_id;
    if (key) chunkMap.set(key, chunk);
  });
  for (const match of matches) {
    if (!chunkMap.has(match.id)) {
      throw new Error(`Local chunk data not found for ${match.id}; refresh the index and local chunks together`);
    }
  }

  // Step 3: Display retrieved chunks
  console.log(`📚 Retrieved ${matches.length} chunks:\n`);
  console.log('─'.repeat(70));

  matches.forEach((match, i) => {
    const meta = { ...match.metadata, ...chunkMap.get(match.id) };
    const label =
      meta.title ||
      meta.task_name ||
      meta.technique_name ||
      meta.task_title ||
      meta.technique_title ||
      meta.term ||
      meta.role_name ||
      meta.perspective_name ||
      meta.perspective ||
      meta.doc_type ||
      meta.chunk_type ||
      match.id;
    const type = meta.doc_type || meta.chunk_type || 'unknown';
    console.log(`  ${i + 1}. [${match.score.toFixed(3)}] ${label}`);
    console.log(`     ID: ${match.id}`);
    console.log(`     Type: ${type} | Source: ${meta.source_file || 'N/A'}`);

    // Show extra metadata based on chunk type
    if (meta.chapter_title || meta.chapter) console.log(`     Chapter: ${meta.chapter_title || meta.chapter}`);
    if (meta.perspective || meta.perspective_name) console.log(`     Perspective: ${meta.perspective || meta.perspective_name}`);
    console.log('');
  });
  console.log('─'.repeat(70));

  if (chunksOnly) {
    console.log('\n✅ Chunks-only mode - skipping LLM answer generation.');
    process.exit(0);
  }

  // Step 4: Build context from chunk JSONL data (richer than metadata alone)
  console.log('\nGenerating answer...\n');

  const contextParts = matches.map((match, i) => {
    const fullChunk = chunkMap.get(match.id);

    // Build readable context based on chunk type
    const chunkId = fullChunk.id || fullChunk.chunk_id || match.id;
    const parts = [`[${i + 1}] ${chunkId} (score: ${match.score.toFixed(3)})`];
    if (fullChunk.text) return `${parts[0]}\n${fullChunk.text}`;

    if (fullChunk.purpose) parts.push(`Purpose: ${fullChunk.purpose}`);
    if (fullChunk.description) parts.push(`Description: ${fullChunk.description}`);
    if (fullChunk.definition) parts.push(`${fullChunk.term}: ${fullChunk.definition}`);
    if (fullChunk.explanation) parts.push(`Explanation: ${fullChunk.explanation}`);
    if (fullChunk.content?.overview) parts.push(`Overview: ${fullChunk.content.overview}`);

    if (fullChunk.elements?.length) {
      parts.push('Elements:');
      fullChunk.elements.forEach(e => parts.push(`  - ${e.title}: ${e.description?.substring(0, 200) || ''}`));
    }

    if (fullChunk.techniques?.length) {
      parts.push('Techniques: ' + fullChunk.techniques.map(t => t.title || t.name).join(', '));
    }

    return parts.join('\n');
  });

  const context = contextParts.join('\n\n---\n\n');

  // Step 5: Generate answer with GPT
  const systemPrompt = `You are a Business Analysis expert trained on the BABOK® Guide (Business Analysis Body of Knowledge).
Answer questions using ONLY the provided context from the BABOK guide. Be specific and reference BABOK concepts, tasks, and techniques.
If the context doesn't contain enough information to fully answer, say so.
Format your answer with clear structure using headers, bullet points, and bold for key terms.`;

  const openai = new OpenAI();
  const completion = await openai.chat.completions.create({
    model: CONFIG.chatModel,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: `Context from BABOK Guide:\n\n${context}\n\n---\n\nQuestion: ${question}` },
    ],
    temperature: 0.3,
    max_tokens: 1500,
  });

  const answer = completion.choices[0].message.content;

  console.log('═'.repeat(70));
  console.log('ANSWER');
  console.log('═'.repeat(70));
  console.log(answer);
  console.log('═'.repeat(70));
  console.log(`\nTokens used: ${completion.usage.prompt_tokens} prompt + ${completion.usage.completion_tokens} completion = ${completion.usage.total_tokens} total`);
  console.log(`Model: ${CONFIG.chatModel}`);
  console.log(`Chunks used: ${matches.length}`);
}

if (require.main === module) {
  main().catch(err => {
    console.error('\n❌ Error:', err.message);
    process.exitCode = 1;
  });
}

module.exports = { parseArgs };
