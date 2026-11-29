# BABOK Chunk Generator

Converts BABOK HTML files from the external book folder configured by `BOOK_PATH` into `embeddings-chunks.jsonl`, the structured input used by the trainer's embedding uploader.

## Generate Chunks

Install this module's dependencies once, then run the root project script:

```bash
npm install --prefix chunker
npm run chunk
```

The output is written to `chunker/embeddings-chunks.jsonl` regardless of the current working directory. The chunker needs Node.js but no API keys.

Before running it, set `BOOK_PATH` in the project-root `.env` file to the book folder containing `chapters/`:

```env
BOOK_PATH=../html-book
```

The example path is relative to the project root and should be replaced if your HTML book is elsewhere. See the [source-file inventory](PARSER_SPEC.md#1-source-file-inventory-and-schema-classification) for required chapter names and folders.

## How The Content Flows

1. The chunker reads chapter HTML and follows the documented DOM selectors and chunk boundaries.
2. It writes one JSON chunk per line. Each chunk has an `id`, `doc_type`, and a prebuilt `text` field, alongside structured metadata.
3. The uploader uses `chunk.text` as the text to embed, then uploads the vector and supported metadata to Pinecone.

For the full chunk-generation process and schema overview, see [PARSER_SPEC.md](PARSER_SPEC.md). It is the source of truth for how book text is selected, normalized, divided into chunks, and represented in `text`; update it before changing parser behavior. For upload and index operations, see the [trainer guide](../trainer/README.md).

## Inputs And Output

The expected source files are described in [PARSER_SPEC.md, section 1](PARSER_SPEC.md#1-source-file-inventory-and-schema-classification). Missing source files are skipped with a warning where the chunker supports that source family.

Generated output:

```text
chunker/embeddings-chunks.jsonl
```

Do not edit the generated JSONL by hand. Fix the source HTML or parser implementation, then regenerate it. BABOK® is copyrighted by IIBA®; this project is for personal, non-commercial study only.

Task relationship mappings keep output artifact names separate from downstream task
labels. Task-level `downstream_task_ids` contains deduplicated IDs, while the
`tasks_using_this_output` entity chunk retains the original labels. Missing or
empty output/downstream sections and downstream labels without IDs are reported
in `parse_warnings`; an explicitly unlisted relationship is not treated as a
parser failure. A downstream listing alone does not establish whether the
artifact is an input or a guideline.

Run the mapping regression test with `node --test chunker/chunker.test.js`.
After regenerating chunks, restart the trainer to reload them. If the Pinecone
index uses changed chunk text, refresh the corresponding embeddings and index
records; the uploader's positional embedding cache must not be reused for
changed chunks. See the [trainer guide](../trainer/README.md#refreshing-the-index).
