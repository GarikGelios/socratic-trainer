# Trainer Module

The trainer module uploads generated chunks to Pinecone and runs the local chat and training API. Start it from the repository root with `npm start` or run `node trainer/server.js` directly.

For first-time installation and API keys, see the [root README](../README.md). For the HTML-to-chunk rules and embedding text, see the [chunker guide](../chunker/README.md) and its [parser specification](../chunker/PARSER_SPEC.md).

## How The App Runs

```text
trainer/server.js
  -> loads settings and prompts from JSON
  -> creates OpenAI and Pinecone clients
  -> loads chunker/embeddings-chunks.jsonl
  -> wires logic modules into Express routers
   -> serves train.html at / and chat.html at /chat
```

The chat and training pages call the API endpoints. Route handlers validate requests, call application logic, and return JSON responses. Business rules and chunk operations are separated into `lib/` modules so they can be inspected and tested independently of Express.

## Where Things Live

| Path | Responsibility |
|------|----------------|
| `server.js` | Application entry point: loads environment variables, initializes API clients, connects modules, and starts Express. |
| `config/index.js` | Reads the two JSON settings files and exposes shared in-memory settings; persists updates from the Settings API. |
| `trainer-config.json` | Server settings, training thresholds, level names/token limits, aspect rotation entries, and chunk display labels. |
| `trainer-prompts.json` | Chat and feedback templates plus level question/evaluation instructions. |
| `routes/chat.js` | Chat page at `/chat` and chat/reset API routes. |
| `routes/train.js` | Trainer page at `/` and question/evaluation/reset API routes. `/train` redirects to `/`. |
| `routes/configRoutes.js` | Settings API used by the training page's Settings panel. |
| `lib/chunkStore.js` | Loads JSONL chunks and filters out chunks unsuitable for training. |
| `lib/chunkAccessors.js` | Reads common identity and classification fields from chunk objects. |
| `lib/chunkFormatting.js` | Formats chunk references and labels; builds complete task context and canonical-value guardrails. |
| `lib/topicPools.js` | Selects chunks for chapter, task, concept, competency, and perspective topics aligned with the BABOK table of contents. |
| `lib/drills.js` | Weaves CBAP specialist drill framings (BACCM mapping, input/output lineage, guidelines matching, stakeholder matrix, multi-task technique mapping, financial analysis) into a question automatically when the chunk already selected for a BABOK topic fits that drill's shape. Not a selectable topic. |
| `lib/aspectRotation.js` | Chooses varied question angles by chunk type. |
| `lib/rag.js` | Searches Pinecone for chat questions and formats retrieved local chunk context. |
| `lib/pineconeDocuments.js` | Uploads and searches documents with Pinecone's integrated embeddings. |
| `lib/sessionStore.js` | Holds temporary in-memory chat and training sessions. Sessions are lost when the server stops. |
| `lib/templates.js` | Replaces placeholders such as `{topic}` in prompt templates. |
| `pinecone-upload.js` | Upserts chunk text and identifying metadata to the document index. |
| `pinecone-query.js`, `pinecone-test.js` | Developer tools for querying and checking the Pinecone index. |
| `chat.html`, `train.html` | Browser interfaces for chat and training. |
| `embeddings-cache.json` | Legacy local embedding cache; not used or deleted by the document uploader. |

## Settings And Prompts

The checked-in JSON files are the application source of truth; the server code does not provide a second set of defaults. Keep both files present and valid JSON. The loader currently produces empty/missing values when a file or field is absent, so do not remove required entries.

- Edit training thresholds, level labels and token limits, question aspects, and display labels in [`trainer-config.json`](trainer-config.json).
- Edit chat instructions, feedback templates, level question instructions, and evaluation instructions in [`trainer-prompts.json`](trainer-prompts.json).
- Level settings are intentionally split between the files: `trainer-config.json` has the level name/description/token limits; `trainer-prompts.json` has the level prompt/evaluation text. The loader combines these into the level objects used at runtime.
- The training page's Settings panel uses `GET/POST /api/config` and `GET/POST /api/prompts` to read and save its supported settings. Edits through these endpoints are persisted to the same JSON files and take effect in memory immediately.
- Model, index, and port values are not editable in the Settings panel. Edit `trainer-config.json`; restart the server for changes to the Pinecone index, since the client is created during startup. Restart after other direct file edits for predictable behavior. The `embeddingModel` field is retained for compatibility but is not used by the document uploader or search.
- API keys belong in the project-root `.env` file, not in either JSON file.

## API Routes

| Method | Path | Purpose |
|--------|------|---------|
| `GET` | `/` | Serve trainer UI. |
| `GET` | `/chat` | Serve chat UI. |
| `POST` | `/api/chat` | Retrieve BABOK context and generate a chat answer. |
| `POST` | `/api/reset` | Clear chat session history. |
| `GET` | `/train` | Redirect to the trainer UI at `/` (legacy route). |
| `POST` | `/api/train/question` | Choose a chunk and generate a question for the requested level/topic. |
| `POST` | `/api/train/evaluate` | Score the pending answer and update session statistics. |
| `POST` | `/api/train/reset` | Clear training session state. |
| `GET`, `POST` | `/api/config` | Read or update supported app/training settings. |
| `GET`, `POST` | `/api/prompts` | Read or update prompt templates and level instructions. |

The request fields and topic values are implemented in `routes/train.js` and selected by `lib/topicPools.js`; CBAP specialist drills are layered on top by `lib/drills.js` once a chunk is picked. Consult those files when changing the API behavior.

## Pinecone And Embeddings

The uploader, chat, query tool, and index test use `server.indexName` in `trainer-config.json`. Upload and search use the Pinecone **Documents API** and the `__default__` namespace, not the legacy vectors API. This requires a document index with an integrated-embedding string field named `chunk_text`. The current `ba-training-large-v3` index uses `text-embedding-3-large`, 3072 dimensions, cosine, and global processing; `title` is a full-text string field. A legacy vector index is not compatible with this code.

The uploader sends each chunk's full prebuilt `text` field (see [chunk text rules](../chunker/PARSER_SPEC.md#6-chunk-text-quality-rules-for-embeddings)), its ID, title, and document type. Pinecone embeds both documents and queries using the model configured in the index. The old OpenAI embedding cache is neither read nor changed, and `OPENAI_API_KEY` is not needed for uploading or `--chunks-only` searches. OpenAI is still needed for chat and training generation.

**Long inputs:** the uploader does not truncate text itself. Pinecone's `text-embedding-3-large` supports 8192 tokens per input and defaults to truncating at the end. Check the index's `chunk_text` write and read `truncate` parameters; configure `NONE` (return an error) when creating the index if complete text is required. Otherwise Pinecone can silently embed only part of a chunk or query, including during the previous upload. Changing or rebuilding an index can incur charges; check Pinecone's current capabilities and pricing before doing so.

Uploads and integrated searches consume Pinecone embedding and index resources and may incur charges. Re-uploading an unchanged ID still sends its text for embedding; the legacy cache cannot prevent this. Search results are hydrated from the local JSONL by ID, so keep that file in sync with the indexed content. Matching IDs alone cannot detect changed text.

## Refreshing The Index

After changing source HTML or chunk-generation behavior:

1. Follow the parser spec and regenerate the JSONL:

   ```bash
   npm run chunk
   ```
2. Run the mapping regression test with `node --test chunker/chunker.test.js`.

3. Check `server.indexName` and the index schema and truncation settings. Upload only when needed; the current populated v3 index does not need another upload just to update the script. Upload the updated chunks and verify:

   ```powershell
   npm run upload
   node trainer\pinecone-test.js
   node trainer\pinecone-query.js "What is stakeholder engagement?" --chunks-only
   ```

   The test script checks counts, not search functionality; the query checks retrieval separately. If all matches are below the configured `server.scoreThreshold`, inspect them without changing chat settings using `node trainer\pinecone-query.js "What is stakeholder engagement?" --chunks-only --threshold 0.5`. Similarity scores are not probabilities; compare relevance across representative questions before changing the threshold in `trainer-config.json`. Restart the server after changing it. Pinecone indexing can take time. To test or resume an upload subset, use `node trainer\pinecone-upload.js 0 1` (zero-based start offset and number of chunks). On failure, resume from the reported failed offset, after resolving the error. A repeated batch may be billed again.

4. Restart the server and try chat. The trainer's quiz generation uses local chunks, not Pinecone search.

Upserting replaces existing IDs and adds new IDs; it **does not remove IDs** that disappeared from the JSONL. Reconcile stale records separately or use a clean index before treating a refresh as complete. If a stale search hit has no local chunk, chat and answer generation report an error. For a full rebuild, review Pinecone index handling before making changes.
