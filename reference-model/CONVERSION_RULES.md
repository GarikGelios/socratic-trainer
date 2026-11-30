# Conversion Rules (schema 2.0.0)

Rules for converting the BABOK HTML book into structured JSON. They are implemented in
[`knowledge-area-template.js`](knowledge-area-template.js) (templates) and
[`html-reader.js`](html-reader.js) (text handling), and covered by the tests next to them.
Examples below use invented names, not book text.

Schema 2.0.0 replaces the 1.0.0 DOM-tree dump. The earlier format was a literal copy of the
HTML (tags, attributes, whitespace nodes); this one describes what the content *is*.

## 1. Principles

1. **Verbatim text.** Words are copied exactly as written: no re-capitalising, singularising,
   summarising or merging. This is what makes a one-to-one comparison with the HTML possible.
2. **Structure mirrors the book.** The book's own hierarchy (chapter, task, section, element)
   is the JSON hierarchy. Fixed book sections become fixed, named keys.
3. **Fail loudly.** Each HTML pattern is matched by an explicit template. Anything not
   recognised (element, inline markup, attribute meaning, section order) stops the conversion
   with the element's location. Nothing is dropped or guessed.
4. **Proven completeness.** Every text node under `<main>` must be consumed by a template
   (`Reader.assertConsumed`); the only exemptions are the decorative arrows below.
5. **Derived data is labelled.** Ids and `ref` values are computed (section 3); relationships
   are only what the HTML states. Nothing is inferred from meaning.

## 2. Naming conventions

| Rule | Convention |
|---|---|
| Keys | `camelCase` (matches the existing `schemaVersion`, `sizeBytes`, and plain `object.key` access in code) |
| `type` values | `camelCase` strings naming the template: `paragraph`, `list`, `quote`, `seeAlso`, `table`, `coreConceptTable`, `inputOutputDiagram` |
| Collections | Plural nouns holding arrays (`items`, `tasks`, `rows`); singular nouns holding one object |
| Named book sections | Fixed keys: `purpose`, `description`, `inputs`, `elements`, `guidelinesAndTools`, `techniques`, `stakeholders`, `outputs` |
| Paths | Forward slashes, relative to the book root (`chapters/03-….html`) |
| Absent data | A key that applies to a template is always present (`null` or `[]` when empty). Only these keys are omitted when empty: `abbreviations`, `introAbbreviations`, `children` |

## 3. Identifiers and references

Every addressable node has one `id`: a type prefix plus the book's numbering. There is no
separate `number` field.

| Entity | `id` | Source of the number |
|---|---|---|
| Knowledge area | `ka:3` | File name prefix (`03-…`) |
| Task | `task:3.1` | Position of the `<h2>` in the chapter; **verified** against the task number in its diagram |
| Task section | `section:3.1.4` | Position of the `<h3>` in the task |
| Element | `element:3.1.4.2` | Position of the `<h4>` in the section |
| Sub-element | `element:3.2.4.1.1` | Position of the `<h5>` in the element |
| Table / figure | `table:3.0.1`, `figure:3.1.2` | The caption (`Table …`/`Figure …`). A `<table>` captioned "Figure" gets a `figure:` id. |

The book's CSS numbering cannot be used: each page restarts its counters. Section, element
and sub-element numbers are therefore derived from document order. Table and figure numbers
are printed in the HTML and copied.

References to other entities use `ref` (a task id) or `producedBy` (the task that produces an
input, guideline or output). A `ref` may point outside the file (`task:4.1`).

## 4. Text rules

- Entities are decoded; every run of whitespace (including line breaks and non-breaking
  spaces) becomes one space; ends are trimmed.
- The text after `Name:` excludes the colon and following space.
- `<abbr title="…">X</abbr>` contributes its text `X`; the expansion goes to an
  `abbreviations` array `[{ "text", "expansion" }]` on the text it belongs to.
- Dropped by rule: HTML comments, `style` attributes, elements with class `arrow` (decorative
  `↓`/`→`), and `class` attributes other than `task`, `guidelines-container` and `arrow`,
  which the diagram template uses to find its parts.
- The page `<h1>` (outside `<main>`) is the chapter title.

## 5. Templates

### 5.1 Knowledge-area chapter (`chapters/03…08-*.html`)

```text
<main>
  <p>…</p>                         → chapter.introduction[]            (paragraphs)
  <p>…tasks:</p><ul>Name: text     → chapter.taskSummaries             { intro, items[{ ref, name, description }] }
  <header>Model title</header>
  <p>…</p> <table>…</table>        → chapter.coreConceptModel          { title, description[], table }
  <figure>…</figure>               → chapter.inputOutputDiagram        (scope "knowledgeArea")
  <h2 id>… tasks …                 → chapter.tasks[]
```

Output: `{ schemaVersion, source: { path, sha256 }, chapter: { id, title, kind: "knowledgeArea", introduction, taskSummaries, coreConceptModel, inputOutputDiagram, tasks } }`.
`taskSummaries[].ref` is resolved by exact title match with a task; no match is an error.

### 5.2 Task (`<h2 id>` and its `<h3>` sections)

`{ id, title, anchor, purpose, description, inputs, elements, guidelinesAndTools, techniques, stakeholders, outputs }`

The eight `<h3>` sections must appear in exactly this order, each once; the heading text
selects the key (`Guidelines and Tools` → `guidelinesAndTools`).

| Section | Shape |
|---|---|
| `purpose`, `description` | `{ id, content: [blocks] }`, content not empty |
| `inputs` | `{ id, items: [named items], diagram }`: one list followed by one task diagram |
| `elements` | `{ id, items: [{ id, title, content: [blocks], subElements: [{ id, title, content }] }] }`: `<h4>` = element, `<h5>` = sub-element |
| `guidelinesAndTools`, `techniques`, `stakeholders`, `outputs` | `{ id, items: [named items] }`: exactly one list of `Name: description` items |

### 5.3 Blocks (used wherever `content` appears)

| HTML | JSON |
|---|---|
| `<p>` | `{ "type": "paragraph", "text" }` |
| `<p>…:</p>` directly followed by `<ul>`/`<ol>` | the paragraph becomes the list's `intro` |
| `<ul>`, `<ol>` | `{ "type": "list", "ordered", "intro", "itemKind": "text" \| "named", "items" }` |
| `<q>For more information, see X (p. N).</q>` | `{ "type": "seeAlso", "text", "target": "X", "page": N }` |
| any other `<q>` | `{ "type": "quote", "text" }` |
| `<table>` (matrix) | `{ "type": "table", "id", "title", "records": [{ "label", "columnGroup", "column", "description" }] }` |

**List items.** `text` items are `{ text }`. Named items are `{ name, description }`, where the
name is a `<strong>` or an `<a href="">` followed by `:`. A list may not mix both kinds. A
`<br>` or a nested list continues the item as `children` (blocks); the text before a nested
list ending in `:` becomes that nested list's `intro`.

**Matrix table.** Requires an empty top-left corner cell, one header row of column names,
optionally preceded by a row of `colspan` group headings, and a label cell at the start of
every body row. `rowspan` is not supported.

The table is flattened to one record per body cell, in row-major order, so each value carries
its own context:

| Key | Source |
|---|---|
| `label` | The row's label cell |
| `columnGroup` | The `colspan` group heading above the column (e.g. `Approach`); `null` if the table has no group row |
| `column` | The column heading (e.g. `Predictive`) |
| `description` | The cell text |

The keys are fixed for every table. The source's own name for the column dimension is
carried as the *value* of `columnGroup`, so records from different tables have the same
shape and no key has to be derived from, or collide with, heading text. The original grid is
fully recoverable (row and column order are preserved, and every row must have every column).

### 5.4 Core Concept Model table

`{ "type": "coreConceptTable", id, title, columns: [2 headings], rows: [{ concept, definition, description }] }`

Row cell 1 is `<strong>Concept</strong>: definition`; cell 2 is the description.

### 5.5 Input/Output diagram (`<figure>` with `<section>` parts)

`{ "type": "inputOutputDiagram", "scope", id, title, … }`, with `id` and `title` from the
`Figure N: title` caption. Section headers select the part:

| Header | Key | Node shape |
|---|---|---|
| Input | `inputs` | `{ name, producedBy }` |
| Guidelines and Tools | `guidelinesAndTools` | `{ name, producedBy }` |
| Tasks | `tasks` (knowledge-area scope) | `{ ref, name }` |
| Task article (class `task`) | `task` (task scope) | `{ ref, name }` |
| Output | `outputs` | `{ name, producedBy }` |
| Tasks Using This Output | `tasksUsingThisOutput` | `{ ref, name }` |

- `scope: "knowledgeArea"` has `inputs`, `tasks`, `outputs`. `scope: "task"` has `inputs`,
  `guidelinesAndTools`, `task`, `outputs`, `tasksUsingThisOutput`.
- A leading `<span>3.1.</span>` is a task number: it becomes `ref` / `producedBy` as `task:3.1`.
  It is required for `tasks`, `task` and `tasksUsingThisOutput`, optional for the rest.
- `(external)` is part of the name; the book gives no definition of what it refers to, so it
  is not interpreted as an attribute. It appears three times in chapter 3: trailing text in
  the Inputs list and the knowledge-area diagram, and a leading `<span>(external)</span>` in
  one task diagram. That span form renders the marker *before* the name; it is the only
  case where the converter reorders source words, and it is written as `Name (external)` so
  the same input has the same name in the list and in the diagram.

## 6. Validation (conversion fails when)

- The chapter is not 3–8, lacks `<main>`/`<h1>`, or has unrecognised structure at any level.
- A task's sections are not exactly the eight standard ones, in order.
- A task diagram names another task, or a task title different from its `<h2>`.
- A task's Inputs, Guidelines and Tools, or Outputs list disagrees with its diagram (names, including any `(external)`).
- A knowledge-area diagram or task list names a task whose title does not match.
- Two nodes share an `id`.
- Any text under `<main>` was not converted.

## 7. Differences from `chapter-03-example.json`

Decisions for you to confirm; each is one place in the template if you prefer otherwise.

| Your example | This schema | Why |
|---|---|---|
| kebab-case keys (`task-id`) | camelCase | Matches existing JSON and code access; kebab keys need bracket access |
| Capitalised first letters (`"The act of…"`, `"Describes…"`), `Need` | Verbatim (`"the act of…"`, `Needs`) | One-to-one comparison with the HTML. If wanted, derive display text later in a separate step. |
| Task name used as a key (`"Plan Business Analysis Approach": […]`) | `tasks[]` with `title` | Stable keys; the same query works for every task |
| Heterogeneous arrays with `type` (`Purpose`, `Task Inputs`, …) | Fixed named sections | Each task has exactly these sections; access by name, order is checked |
| `purpose-id: "3.1.1"` and `table-id: "3.1.2"` | `section:3.1.1`, `figure:3.1.2` | The same number is used for a section and a figure; typed ids are unique |
| Several keys for one idea (`task-id`, `output-id`, `…-content-id`) | `ref` and `producedBy` | One meaning each |
| `Figure 3.1.2` table flattened to records (`approach`/`type`/`deliverables`) | Records `{ label, columnGroup, column, description }` | Your assumption holds (see section 5.3): one record per cell links the value to its row and column. Fixed keys keep every table the same shape; the column dimension's name (`Approach`) is the value of `columnGroup`. |
| `input-source: "external"` | `(external)` kept in `name` | The book does not define the marker, so it is not turned into an attribute |
| Source `path` with backslashes, `title`/`type` in `source` | Forward slashes; identity in `chapter` | Portable paths; one place for chapter identity |
| `schemaVersion` 1.0.1 | 2.0.0 | Breaking change from the DOM-tree format |

## 8. Content types that still need a template

Found by running this template on chapters 4–8 and surveying the other pages. Each needs a
decision before conversion; the converter stops at the first one it meets.

| Pattern | Where | Question to settle |
|---|---|---|
| Inline link `<a href="#anchor">` / `<a href="file.html#anchor">` in `<p>`, `<q>`, `<li>`, often followed by `(p. N)` | chapters 4, 5, 7, 8 (19 in paragraphs, 1 in a `<q>`) | Inline `references` with a resolved `ref` (e.g. `task:4.1`, `ka:3`) and page; how to resolve targets such as `02-…html#requirements-and-designs` |
| `<figure>` with `<img src>` and `alt` | Chapter 5 preamble | Image asset record: path, `alt`, hash from the manifest; caption id |
| Process diagram `<div class="flex-wrap">` with `block-container-orange` articles, arrows `⇅` | Chapter 5 Description | Diagram template (nodes, direction, grouping) |
| `<mark>TBD</mark>` inside a list item | Chapter 6 | Keep as text with a `placeholder` flag, or fail |
| Knowledge-area chapter variants | Chapters 4–8 | Re-run after the above; the Inputs/Guidelines/Outputs agreement check may expose genuine inconsistencies in the book |
| Technique pages | `chapters/techniques/*.html` (50) | Sections Purpose, Description, Elements (with `h4`), Usage Considerations (Strengths/Limitations); irregular files |
| Task relationship mapping | `task-relationship-mapping.html` | Matrix of Inputs / Guidelines / Outputs / Tasks Using This Output / Techniques per task. Should be cross-checked against the task chapters, not trusted blindly |
| Technique-to-task mapping | `techniques-to-task-mapping.html` | Heading + knowledge areas + task id lists; "not listed" is not "not applicable" |
| Glossary | `glossary.html` | `<li><strong>Term</strong>: definition`; entries with "See …" cross-references; one malformed entry |
| Underlying competencies | `09-underlying-competencies.html` | Category → competency → Purpose/Definition/Effectiveness Measures |
| Perspectives | `11-1…11-5-*.html` (no `<main>`) | Section-heading variants, tables, impact on knowledge areas |
| Introduction and key concepts | `01-…`, `02-…` | Free-form sections, the requirements classification schema, the BACCM definition |
| Index, techniques list, perspectives list | `index.html`, `10-techniques.html`, `11-perspectives.html` | Navigation pages: probably excluded from conversion |
| Cross-chapter relationships | All | Combine task diagrams, mapping pages and links into a relationship layer with source locations, kept separate from content |
