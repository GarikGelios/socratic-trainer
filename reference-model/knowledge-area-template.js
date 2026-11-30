'use strict';

// Template for knowledge-area chapters (03-08). Every HTML pattern is matched by an
// explicit rule; anything unrecognised throws instead of being dropped or guessed.
// The rules are documented in CONVERSION_RULES.md.

const path = require('node:path');
const { parse } = require('node-html-parser');
const { COMMENT, ELEMENT, ConversionError, Reader, fail, tagOf, classesOf } = require('./html-reader');

const SCHEMA_VERSION = '2.0.0';

const TASK_SECTIONS = [
  ['Purpose', 'purpose'],
  ['Description', 'description'],
  ['Inputs', 'inputs'],
  ['Elements', 'elements'],
  ['Guidelines and Tools', 'guidelinesAndTools'],
  ['Techniques', 'techniques'],
  ['Stakeholders', 'stakeholders'],
  ['Outputs', 'outputs'],
];
const SECTION_KEYS = new Map(TASK_SECTIONS);
const DIAGRAM_PARTS = new Map([
  ['Input', 'inputs'],
  ['Guidelines and Tools', 'guidelinesAndTools'],
  ['Tasks', 'tasks'],
  ['Output', 'outputs'],
  ['Tasks Using This Output', 'tasksUsingThisOutput'],
]);

const isList = (element) => ['ul', 'ol'].includes(tagOf(element));
const isArrow = (element) => classesOf(element).includes('arrow');

function taskRef(number, at) {
  const match = /^(\d+\.\d+)\.$/.exec(number || '');
  if (!match) fail(`Expected a task number such as "3.1." but found "${number}"`, at);
  return `task:${match[1]}`;
}

function parseCaption(ctx, element, expectedLabel) {
  const text = ctx.reader.plain(element);
  const match = /^(Table|Figure)\s+(\d+(?:\.\d+)+):\s*(.+)$/.exec(text);
  if (!match) fail(`Unrecognised caption "${text}"`, element);
  if (expectedLabel && match[1] !== expectedLabel) fail(`Expected a ${expectedLabel} caption but found "${text}"`, element);
  return { id: `${match[1].toLowerCase()}:${match[2]}`, title: match[3] };
}

// ---------------------------------------------------------------------------
// Content blocks: paragraph, list, quote, seeAlso, table
// ---------------------------------------------------------------------------

function parseBlocks(ctx, elements) {
  const pieces = elements.map((element) => {
    if (tagOf(element) !== 'p') return { kind: 'element', element };
    const { text, abbreviations } = ctx.reader.inline(element.childNodes);
    if (!text) fail('Empty paragraph', element);
    return { kind: 'text', text, abbreviations, at: element };
  });
  return toBlocks(ctx, pieces);
}

// A text piece ending in ":" directly followed by a list becomes that list's intro.
function toBlocks(ctx, pieces) {
  const blocks = [];
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i];
    const next = pieces[i + 1];
    if (piece.kind === 'text') {
      if (piece.text.endsWith(':') && next && next.kind === 'element' && isList(next.element)) {
        blocks.push(parseList(ctx, next.element, piece));
        i++;
      } else {
        blocks.push({ type: 'paragraph', text: piece.text, ...(piece.abbreviations.length ? { abbreviations: piece.abbreviations } : {}) });
      }
      continue;
    }
    const { element } = piece;
    const tag = tagOf(element);
    if (isList(element)) blocks.push(parseList(ctx, element, null));
    else if (tag === 'q') blocks.push(parseQuote(ctx, element));
    else if (tag === 'table') blocks.push(parseMatrixTable(ctx, element));
    else fail(`Unsupported element <${tag}> in content`, element);
  }
  return blocks;
}

function parseQuote(ctx, element) {
  const text = ctx.reader.plain(element);
  const see = /^For more information, see (.+) \(p\. (\d+)\)\.$/.exec(text);
  if (see) return { type: 'seeAlso', text, target: see[1], page: Number(see[2]) };
  return { type: 'quote', text };
}

function parseList(ctx, element, intro) {
  const items = ctx.reader.children(element).map((li) => {
    if (tagOf(li) !== 'li') fail(`Unsupported element <${tagOf(li)}> inside a list`, li);
    return parseItem(ctx, li);
  });
  if (!items.length) fail('Empty list', element);
  const named = items.filter((item) => 'name' in item).length;
  if (named !== 0 && named !== items.length) fail('A list mixes named and plain items', element);
  return {
    type: 'list',
    ordered: tagOf(element) === 'ol',
    intro: intro ? intro.text : null,
    ...(intro && intro.abbreviations.length ? { introAbbreviations: intro.abbreviations } : {}),
    itemKind: named ? 'named' : 'text',
    items,
  };
}

// An item is "Name: description" (name in <strong> or an empty-href <a>) or plain text.
// A <br> or nested list after the lead text continues the item as `children` blocks.
function parseItem(ctx, li) {
  const { reader } = ctx;
  const nodes = li.childNodes.filter((node) => node.nodeType !== COMMENT);
  let index = nodes.findIndex((node) => node.nodeType === ELEMENT || node.text.trim());
  if (index < 0) fail('Empty list item', li);

  let name = null;
  const first = nodes[index];
  if (first.nodeType === ELEMENT && ['strong', 'a'].includes(tagOf(first))) {
    if (tagOf(first) === 'a' && first.getAttribute('href')) fail('Links with a target are not supported yet', first);
    name = reader.plain(first);
    if (!name) fail('List item name is empty', first);
    index++;
  }

  const pieces = [];
  let buffer = [];
  let leadingColon = name !== null;
  const flush = () => {
    if (buffer.some((node) => node.nodeType === ELEMENT || node.text.trim())) {
      pieces.push({ kind: 'text', ...reader.inline(buffer, { leadingColon, at: li }), at: li });
      leadingColon = false;
    } else if (leadingColon) {
      fail('Expected ":" and a description after the item name', li);
    }
    buffer = [];
  };
  for (const node of nodes.slice(index)) {
    if (node.nodeType === ELEMENT && tagOf(node) === 'br') flush();
    else if (node.nodeType === ELEMENT && isList(node)) {
      flush();
      pieces.push({ kind: 'element', element: node });
    } else buffer.push(node);
  }
  flush();

  const lead = pieces.shift();
  if (!lead || lead.kind !== 'text' || !lead.text) fail('A list item needs lead text', li);
  const item = name !== null ? { name, description: lead.text } : { text: lead.text };
  if (lead.abbreviations.length) item.abbreviations = lead.abbreviations;
  const children = toBlocks(ctx, pieces);
  if (children.length) item.children = children;
  return item;
}

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

function tableParts(ctx, table) {
  const kids = ctx.reader.children(table);
  if (kids.length !== 3 || tagOf(kids[0]) !== 'caption' || tagOf(kids[1]) !== 'thead' || tagOf(kids[2]) !== 'tbody') {
    fail('A table must contain exactly a caption, a thead and a tbody', table);
  }
  const rows = (section) => ctx.reader.children(section).map((tr) => {
    if (tagOf(tr) !== 'tr') fail(`Unsupported element <${tagOf(tr)}> in a table`, tr);
    return ctx.reader.children(tr);
  });
  return { caption: parseCaption(ctx, kids[0]), head: rows(kids[1]), body: rows(kids[2]) };
}

function cellText(ctx, cell) {
  if (cell.getAttribute('rowspan')) fail('rowspan is not supported yet', cell);
  const { text, abbreviations } = ctx.reader.inline(cell.childNodes);
  if (abbreviations.length) fail('Abbreviations in table cells are not supported yet', cell);
  return text;
}

// Core Concept Model table: two columns, "Concept: definition" | description.
function parseCoreConceptTable(ctx, table) {
  const { caption, head, body } = tableParts(ctx, table);
  if (head.length !== 1 || head[0].length !== 2) fail('The core concept table needs a single two-column header row', table);
  const rows = body.map((cells) => {
    if (cells.length !== 2) fail('A core concept row needs two cells', cells[0] || table);
    const concept = parseItem(ctx, cells[0]);
    if (!('name' in concept) || concept.children || concept.abbreviations) fail('The first cell must be "Concept: definition"', cells[0]);
    return { concept: concept.name, definition: concept.description, description: cellText(ctx, cells[1]) };
  });
  if (!rows.length) fail('The core concept table has no rows', table);
  return { type: 'coreConceptTable', ...caption, columns: head[0].map((cell) => cellText(ctx, cell)), rows };
}

// Matrix table, flattened into one record per cell so each value carries its own row
// label, column group and column heading. Requires an empty top-left corner cell, one
// header row of column names (optionally preceded by a row of `colspan` group headings)
// and a label cell at the start of every body row.
function parseMatrixTable(ctx, table) {
  const { caption, head, body } = tableParts(ctx, table);
  if (head.length < 1 || head.length > 2) fail('A matrix table supports one or two header rows', table);
  const headRows = head.map((cells) => {
    const parsed = cells.map((cell) => {
      if (cell.getAttribute('rowspan')) fail('rowspan is not supported yet', cell);
      return { text: cellText(ctx, cell), span: Number(cell.getAttribute('colspan') || 1) };
    });
    if (parsed[0].text || parsed[0].span !== 1) fail('A matrix table needs an empty corner cell', cells[0]);
    return parsed.slice(1);
  });
  const columnRow = headRows[headRows.length - 1];
  if (columnRow.some((cell) => !cell.text || cell.span !== 1)) fail('Column headings must be non-empty and span one column', table);
  const columns = columnRow.map((cell) => cell.text);

  let groupOfColumn = columns.map(() => null);
  if (headRows.length === 2) {
    const groups = headRows[0];
    if (groups.some((group) => !group.text) || groups.reduce((sum, group) => sum + group.span, 0) !== columns.length) {
      fail('Column groups must be non-empty and cover every column', table);
    }
    groupOfColumn = groups.flatMap((group) => Array(group.span).fill(group.text));
  }

  const records = [];
  for (const cells of body) {
    if (cells.length !== columns.length + 1) fail('A body row must have a label and one cell per column', cells[0] || table);
    const [label, ...rest] = cells.map((cell) => cellText(ctx, cell));
    if (!label) fail('A body row needs a label', cells[0]);
    rest.forEach((description, i) => records.push({ label, columnGroup: groupOfColumn[i], column: columns[i], description }));
  }
  if (!records.length) fail('The table has no rows', table);
  return { type: 'table', ...caption, records };
}

// ---------------------------------------------------------------------------
// Input/Output diagrams
// ---------------------------------------------------------------------------

function readArticle(ctx, article) {
  let number = null;
  let marker = false;
  const nodes = [];
  for (const node of article.childNodes) {
    if (node.nodeType === ELEMENT && tagOf(node) === 'span') {
      const text = ctx.reader.plain(node);
      if (text === '(external)') marker = true;
      else if (number !== null) fail('A diagram node has more than one number', node);
      else number = text;
    } else nodes.push(node);
  }
  const { text, abbreviations } = ctx.reader.inline(nodes);
  if (abbreviations.length) fail('Abbreviations in diagram nodes are not supported yet', article);
  if (!text) fail('Empty diagram node', article);
  // The marker is part of the name; the "<span>(external)</span> Name" variant is written as "Name (external)".
  return { name: marker ? `${text} (external)` : text, number, at: article };
}

function parseDiagram(ctx, figure, scope) {
  const { reader } = ctx;
  const parts = {};
  let caption = null;
  const setPart = (key, value, at) => {
    if (key in parts) fail(`Duplicate diagram part "${key}"`, at);
    parts[key] = value;
  };
  const readSection = (section) => {
    const kids = reader.children(section);
    if (kids.length !== 2 || tagOf(kids[0]) !== 'header' || tagOf(kids[1]) !== 'div') {
      fail('A diagram section needs a header and a block container', section);
    }
    const heading = reader.plain(kids[0]);
    const key = DIAGRAM_PARTS.get(heading);
    if (!key) fail(`Unknown diagram section "${heading}"`, section);
    setPart(key, reader.children(kids[1]).map((article) => {
      if (tagOf(article) !== 'article') fail('A block container may only hold articles', article);
      return readArticle(ctx, article);
    }), section);
  };
  const readCore = (div) => {
    const kids = reader.children(div).filter((child) => !isArrow(child));
    if (kids.length !== 3 || tagOf(kids[0]) !== 'div' || tagOf(kids[1]) !== 'span' || tagOf(kids[2]) !== 'article') {
      fail('The task diagram core must hold the task, an "Output" label and the output', div);
    }
    if (reader.plain(kids[1]) !== 'Output') fail('Expected the label "Output"', kids[1]);
    const taskKids = reader.children(kids[0]).filter((child) => !isArrow(child));
    if (taskKids.length !== 1 || tagOf(taskKids[0]) !== 'article') fail('Expected a single task article', kids[0]);
    setPart('task', readArticle(ctx, taskKids[0]), div);
    setPart('outputs', [readArticle(ctx, kids[2])], div);
  };

  for (const child of reader.children(figure)) {
    const tag = tagOf(child);
    if (isArrow(child)) continue;
    if (tag === 'figcaption') caption = parseCaption(ctx, child, 'Figure');
    else if (tag === 'section') readSection(child);
    else if (tag === 'div' && classesOf(child).includes('guidelines-container')) {
      for (const inner of reader.children(child)) {
        if (tagOf(inner) === 'section') readSection(inner);
        else if (tagOf(inner) === 'div') readCore(inner);
        else fail(`Unsupported element <${tagOf(inner)}> in a diagram`, inner);
      }
    } else fail(`Unsupported element <${tag}> in a diagram`, child);
  }
  if (!caption) fail('The diagram has no caption', figure);

  const required = scope === 'task'
    ? ['inputs', 'guidelinesAndTools', 'task', 'outputs', 'tasksUsingThisOutput']
    : ['inputs', 'tasks', 'outputs'];
  const present = Object.keys(parts).sort().join(',');
  if (present !== [...required].sort().join(',')) fail(`A ${scope} diagram needs exactly: ${required.join(', ')} (found: ${Object.keys(parts).join(', ')})`, figure);

  const producedBy = (node) => (node.number === null ? null : taskRef(node.number, node.at));
  const reference = (node) => ({ ref: taskRef(node.number, node.at), name: node.name });
  const output = (node) => ({ name: node.name, producedBy: producedBy(node) });
  const inputs = parts.inputs.map(output);
  if (scope === 'task') {
    return {
      type: 'inputOutputDiagram',
      scope,
      ...caption,
      inputs,
      guidelinesAndTools: parts.guidelinesAndTools.map(output),
      task: reference(parts.task),
      outputs: parts.outputs.map(output),
      tasksUsingThisOutput: parts.tasksUsingThisOutput.map(reference),
    };
  }
  return {
    type: 'inputOutputDiagram',
    scope,
    ...caption,
    inputs,
    tasks: parts.tasks.map(reference),
    outputs: parts.outputs.map(output),
  };
}

// ---------------------------------------------------------------------------
// Task sections
// ---------------------------------------------------------------------------

function parseNamedItems(ctx, elements, label) {
  if (elements.length !== 1 || !isList(elements[0])) fail(`${label} must contain exactly one list`, elements[0]);
  const list = parseList(ctx, elements[0], null);
  if (list.itemKind !== 'named') fail(`${label} items must be "Name: description"`, elements[0]);
  return list.items;
}

function parseElements(ctx, elements, sectionNumber) {
  const groups = [];
  for (const element of elements) {
    const tag = tagOf(element);
    if (tag === 'h4') groups.push({ heading: element, body: [], subs: [] });
    else if (tag === 'h5') {
      if (!groups.length) fail('A sub-element heading appears before any element', element);
      groups[groups.length - 1].subs.push({ heading: element, body: [] });
    } else {
      const group = groups[groups.length - 1];
      if (!group) fail('Content appears before the first element heading', element);
      (group.subs.length ? group.subs[group.subs.length - 1] : group).body.push(element);
    }
  }
  if (!groups.length) fail('The Elements section has no elements', elements[0]);
  return groups.map((group, i) => {
    const number = `${sectionNumber}.${i + 1}`;
    return {
      id: `element:${number}`,
      title: ctx.reader.plain(group.heading),
      content: parseBlocks(ctx, group.body),
      subElements: group.subs.map((sub, j) => ({
        id: `element:${number}.${j + 1}`,
        title: ctx.reader.plain(sub.heading),
        content: parseBlocks(ctx, sub.body),
      })),
    };
  });
}

function parseTask(ctx, h2, body, ordinal) {
  const { reader } = ctx;
  const number = `${ctx.chapter}.${ordinal}`;
  const id = `task:${number}`;
  const title = reader.plain(h2);
  const anchor = h2.getAttribute('id');
  if (!title || !anchor) fail('A task heading needs text and an id', h2);

  const groups = [];
  for (const element of body) {
    if (tagOf(element) === 'h3') groups.push({ heading: element, body: [] });
    else if (!groups.length) fail('Content appears before the first task section', element);
    else groups[groups.length - 1].body.push(element);
  }
  const keys = groups.map((group) => {
    const heading = reader.plain(group.heading);
    const key = SECTION_KEYS.get(heading);
    if (!key) fail(`Unknown task section "${heading}"`, group.heading);
    return key;
  });
  const expected = TASK_SECTIONS.map(([, key]) => key);
  if (keys.join(',') !== expected.join(',')) fail(`Task ${number} sections must be, in order: ${expected.join(', ')} (found: ${keys.join(', ')})`, h2);

  const task = { id, title, anchor };
  let pendingDiagram = null;
  groups.forEach((group, i) => {
    const key = keys[i];
    const sectionNumber = `${number}.${i + 1}`;
    const section = { id: `section:${sectionNumber}` };
    const label = TASK_SECTIONS[i][0];
    if (key === 'purpose' || key === 'description') {
      section.content = parseBlocks(ctx, group.body);
      if (!section.content.length) fail(`${label} is empty`, group.heading);
    } else if (key === 'inputs') {
      if (group.body.length !== 2 || !isList(group.body[0]) || tagOf(group.body[1]) !== 'figure') {
        fail('Inputs must contain a list followed by an input/output diagram', group.heading);
      }
      section.items = parseNamedItems(ctx, [group.body[0]], label);
      section.diagram = parseDiagram(ctx, group.body[1], 'task');
      if (section.diagram.task.ref !== id || section.diagram.task.name !== title) {
        fail(`The diagram belongs to ${section.diagram.task.ref} "${section.diagram.task.name}", not to ${id} "${title}"`, group.body[1]);
      }
      pendingDiagram = section.diagram;
    } else if (key === 'elements') {
      section.items = parseElements(ctx, group.body, sectionNumber);
    } else {
      section.items = parseNamedItems(ctx, group.body, label);
    }
    task[key] = section;
  });
  assertListsMatchDiagram(task, pendingDiagram, h2);
  return task;
}

function assertListsMatchDiagram(task, diagram, at) {
  const names = (items) => items.map((item) => item.name).sort().join(' | ');
  const pairs = [
    ['Inputs', task.inputs.items, diagram.inputs],
    ['Guidelines and Tools', task.guidelinesAndTools.items, diagram.guidelinesAndTools],
    ['Outputs', task.outputs.items, diagram.outputs],
  ];
  for (const [label, items, diagramItems] of pairs) {
    if (names(items) !== names(diagramItems)) fail(`${task.id} ${label} list (${names(items)}) disagrees with its diagram (${names(diagramItems)})`, at);
  }
}

// ---------------------------------------------------------------------------
// Chapter
// ---------------------------------------------------------------------------

function chapterNumberFromPath(sourcePath) {
  const match = /^(\d{2})-/.exec(path.posix.basename(sourcePath));
  const number = match ? Number(match[1]) : NaN;
  if (!(number >= 3 && number <= 8)) throw new ConversionError(`No knowledge-area template for ${sourcePath}`);
  return number;
}

function collectIds(value, ids = []) {
  if (Array.isArray(value)) value.forEach((item) => collectIds(item, ids));
  else if (value && typeof value === 'object') {
    if (typeof value.id === 'string') ids.push(value.id);
    Object.values(value).forEach((item) => collectIds(item, ids));
  }
  return ids;
}

function convertKnowledgeArea(html, source) {
  const document = parse(html);
  const main = document.querySelector('main');
  const h1 = document.querySelector('h1');
  if (!main || !h1) throw new ConversionError(`Expected a <main> element and an <h1> in ${source.path}`);
  const reader = new Reader();
  const ctx = { reader, chapter: chapterNumberFromPath(source.path) };
  const elements = reader.children(main);

  const firstTask = elements.findIndex((element) => tagOf(element) === 'h2');
  const headerAt = elements.findIndex((element) => tagOf(element) === 'header');
  if (firstTask < 0) fail('The chapter has no tasks', main);
  if (headerAt < 0 || headerAt > firstTask) fail('The Core Concept Model header must come before the first task', main);

  const preamble = parseBlocks(ctx, elements.slice(0, headerAt));
  const summaries = preamble.pop();
  if (!summaries || summaries.type !== 'list' || summaries.itemKind !== 'named' || !summaries.intro) {
    fail('The introduction must end with a task list: an intro sentence ending in ":" and "Task: description" items', elements[0]);
  }
  if (preamble.some((block) => block.type !== 'paragraph')) fail('The introduction may only contain paragraphs', elements[0]);

  const model = elements.slice(headerAt, firstTask);
  const [header, ...modelBody] = model;
  const diagramElement = modelBody.pop();
  const tableElement = modelBody.pop();
  if (!diagramElement || tagOf(diagramElement) !== 'figure' || !tableElement || tagOf(tableElement) !== 'table') {
    fail('The Core Concept Model must end with a table followed by an input/output diagram', header);
  }
  const coreConceptModel = {
    title: reader.plain(header),
    description: parseBlocks(ctx, modelBody),
    table: parseCoreConceptTable(ctx, tableElement),
  };
  const inputOutputDiagram = parseDiagram(ctx, diagramElement, 'knowledgeArea');

  const tasks = [];
  const taskElements = elements.slice(firstTask);
  for (let start = 0; start < taskElements.length;) {
    let end = start + 1;
    while (end < taskElements.length && tagOf(taskElements[end]) !== 'h2') end++;
    tasks.push(parseTask(ctx, taskElements[start], taskElements.slice(start + 1, end), tasks.length + 1));
    start = end;
  }

  const titles = new Map(tasks.map((task) => [task.id, task.title]));
  const checkReference = (entry, where) => {
    if (titles.get(entry.ref) !== entry.name) fail(`${where} "${entry.name}" does not match any task titled so at ${entry.ref}`);
  };
  inputOutputDiagram.tasks.forEach((entry) => checkReference(entry, 'Diagram task'));
  const taskSummaries = {
    intro: summaries.intro,
    items: summaries.items.map((item) => {
      const task = tasks.find((candidate) => candidate.title === item.name);
      if (!task) fail(`The task list names "${item.name}", which is not a task of this chapter`, elements[0]);
      return { ref: task.id, name: item.name, description: item.description };
    }),
  };

  reader.assertConsumed(main);
  const chapter = {
    id: `ka:${ctx.chapter}`,
    title: reader.plain(h1),
    kind: 'knowledgeArea',
    introduction: preamble,
    taskSummaries,
    coreConceptModel,
    inputOutputDiagram,
    tasks,
  };
  const ids = collectIds(chapter);
  const duplicate = ids.find((value, index) => ids.indexOf(value) !== index);
  if (duplicate) throw new ConversionError(`Duplicate id ${duplicate}`);
  return { schemaVersion: SCHEMA_VERSION, source: { path: source.path, sha256: source.sha256 }, chapter };
}

module.exports = { SCHEMA_VERSION, convertKnowledgeArea };
