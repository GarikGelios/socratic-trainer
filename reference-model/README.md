# Local Reference Model

Inventories the HTML book and converts one knowledge-area chapter (chapter 3) into structured JSON. It never modifies the book, creates embeddings, or infers BABOK relationships that the HTML does not state.

The conversion rules, JSON shapes, naming and id conventions, and the list of content types that still need templates are in [CONVERSION_RULES.md](CONVERSION_RULES.md).

## Run

From the project root, install this module's dependencies and build:

```powershell
npm install --prefix reference-model
node reference-model\build.js
```

The builder loads the project-root `.env` and resolves `BOOK_PATH` from the project root, like the chunker. If unset, it uses `../html-book`. The source must contain `index.html`, `styles.css`, `chapters/`, `assets/`, and `chapters/03-business-analysis-planning-and-monitoring.html`.

The generated files are local and ignored by Git. Each build overwrites them; do not make manual corrections in them.

- `data/manifest.json`: schema version, snapshot SHA-256, and sorted relative paths (forward slashes), byte sizes and SHA-256 hashes for `index.html`, `styles.css`, and all files under `chapters/` and `assets/`. It excludes repository metadata and other project files.
- `data/chapter-03.json`: the chapter's source path and hash, and its content as typed, nested JSON (tasks, sections, elements, lists, tables, input/output diagrams) with derived ids and cross-references.

The conversion stops with the element's location instead of skipping anything it does not recognise, and it verifies that every piece of text in the chapter was converted. A failure therefore means a pattern needs a rule; see the last section of the rules document.

The manifest snapshot hash is calculated from the sorted source paths and file hashes. It identifies the files as read, not necessarily a Git commit or an atomic snapshot. Do not edit the book while building. Source files are read only; output inside the book and symbolic links in the inventory are rejected.

These files contain copyrighted book text. Keep generated data local and do not upload it without appropriate rights. A local `chapter-03-example.json`, if present, also contains book text and is **not** covered by the ignore rule; do not commit it.

## Tests

```powershell
npm test --prefix reference-model
```

Tests use synthetic HTML (see `synthetic-chapter.js`) in temporary directories; they do not read the book or call external services.
