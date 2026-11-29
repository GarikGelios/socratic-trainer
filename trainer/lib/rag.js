// RAG retrieval pipeline: searches Pinecone and hydrates matches
// with full chunk content. Dependencies are injected so this module has no top-level
// side effects and can be unit tested with mocked clients.
function createRagPipeline({ index, config, chunkMap, extractReferenceText, getMetaType, getMetaLabel }) {
  async function retrieveContext(question) {
    const results = await index.search(question, config.topK);
    const matches = results.filter((m) => m.score >= config.scoreThreshold);

    return matches.map((match) => {
      const fullChunk = chunkMap.get(match.id);
      if (!fullChunk) throw new Error(`Local chunk data not found for ${match.id}; refresh the index and local chunks together`);

      const chunkText = fullChunk.text || extractReferenceText(fullChunk);
      const meta = match.metadata || {};
      return {
        id: match.id,
        score: match.score,
        type: getMetaType(meta, fullChunk),
        label: getMetaLabel(meta, fullChunk),
        text: chunkText,
      };
    });
  }

  function buildContextText(chunks) {
    return chunks.map((c, i) => `[${i + 1}] ${c.id} (score: ${c.score.toFixed(3)})\n${c.text}`).join('\n\n---\n\n');
  }

  return { retrieveContext, buildContextText };
}

module.exports = { createRagPipeline };
