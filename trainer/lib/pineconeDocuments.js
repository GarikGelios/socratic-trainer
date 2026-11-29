// Pinecone Documents API client for a text field with integrated embeddings.
function createPineconeDocuments({ apiKey, indexName, fetchFn = fetch }) {
  if (!apiKey || !indexName) throw new Error('Pinecone API key and index name are required');
  const headers = {
    'Api-Key': apiKey,
    'X-Pinecone-Api-Version': '2026-07',
    'Content-Type': 'application/json',
  };
  let host;

  async function request(url, options) {
    const response = await fetchFn(url, options);
    if (!response.ok) throw new Error(`Pinecone request failed (${response.status}): ${await response.text()}`);
    return response.json();
  }

  async function getHost() {
    if (host) return host;
    const index = await request(`https://api.pinecone.io/indexes/${encodeURIComponent(indexName)}`, { headers });
    if (!index.status?.ready || !index.host) throw new Error(`Pinecone index ${indexName} is not ready or has no host`);
    host = index.host;
    return host;
  }

  async function post(action, body) {
    const indexHost = await getHost();
    return request(`https://${indexHost}/namespaces/__default__/documents/${action}`, {
      method: 'POST', headers, body: JSON.stringify(body),
    });
  }

  async function upsert(documents) {
    const result = await post('upsert', { documents });
    if (result.upserted_count !== documents.length) throw new Error('Pinecone returned an unexpected upsert count');
    return result;
  }

  async function search(question, topK) {
    const result = await post('search', {
      top_k: topK,
      score_by: [{ type: 'embed', fields: ['chunk_text'], query: question }],
      include_fields: ['title', 'doc_type'],
    });
    if (!Array.isArray(result.matches)) throw new Error('Pinecone returned an invalid search response');
    return result.matches.map((match) => {
      if (typeof match._id !== 'string' || typeof match._score !== 'number') {
        throw new Error('Pinecone returned an invalid search match');
      }
      return { id: match._id, score: match._score, metadata: { title: match.title, doc_type: match.doc_type } };
    });
  }

  return { upsert, search };
}

module.exports = { createPineconeDocuments };
