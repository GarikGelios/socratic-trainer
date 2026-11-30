const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('node-html-parser');
const { convertKnowledgeArea } = require('./knowledge-area-template');
const { Reader } = require('./html-reader');
const { knowledgeAreaHtml } = require('./synthetic-chapter');

const source = { path: 'chapters/03-example.html', sha256: 'fixture-hash' };
const convert = (html = knowledgeAreaHtml()) => convertKnowledgeArea(html, source);

function mutate(search, replacement) {
  const html = knowledgeAreaHtml();
  assert.ok(html.includes(search), `fixture does not contain: ${search}`);
  return html.replace(search, replacement);
}

test('converts chapter-level content with ids, references and verbatim text', () => {
  const { schemaVersion, source: out, chapter } = convert();
  assert.equal(schemaVersion, '2.0.0');
  assert.deepEqual(out, { path: 'chapters/03-example.html', sha256: 'fixture-hash' });
  assert.deepEqual([chapter.id, chapter.title, chapter.kind], ['ka:3', 'Example Area', 'knowledgeArea']);
  assert.deepEqual(chapter.introduction, [{ type: 'paragraph', text: 'Introduction paragraph.' }]);
  assert.deepEqual(chapter.taskSummaries, {
    intro: 'The Example Area includes the following tasks:',
    items: [
      { ref: 'task:3.1', name: 'Alpha Task', description: 'alpha summary.' },
      { ref: 'task:3.2', name: 'Beta Task', description: 'beta summary.' },
    ],
  });
  assert.deepEqual(chapter.coreConceptModel.table, {
    type: 'coreConceptTable',
    id: 'table:3.0.1',
    title: 'Example Model',
    columns: ['Concept', 'Usage'],
    rows: [{ concept: 'Change', definition: 'a change.', description: 'do things.' }],
  });
  assert.deepEqual(chapter.inputOutputDiagram, {
    type: 'inputOutputDiagram',
    scope: 'knowledgeArea',
    id: 'figure:3.0.1',
    title: 'Example Area Input/Output Diagram',
    inputs: [
      { name: 'Raw Input', producedBy: null },
      { name: 'Outside Input (external)', producedBy: null },
    ],
    tasks: [{ ref: 'task:3.1', name: 'Alpha Task' }, { ref: 'task:3.2', name: 'Beta Task' }],
    outputs: [
      { name: 'Alpha Task Output', producedBy: 'task:3.1' },
      { name: 'Beta Task Output', producedBy: 'task:3.2' },
    ],
  });
});

test('converts task sections, lists, quotes, tables and diagrams', () => {
  const [alpha, beta] = convert().chapter.tasks;
  assert.deepEqual([alpha.id, alpha.anchor, beta.id], ['task:3.1', 'alpha-task', 'task:3.2']);
  assert.deepEqual(['purpose', 'description', 'inputs', 'elements', 'guidelinesAndTools', 'techniques', 'stakeholders', 'outputs'].map((key) => alpha[key].id),
    ['section:3.1.1', 'section:3.1.2', 'section:3.1.3', 'section:3.1.4', 'section:3.1.5', 'section:3.1.6', 'section:3.1.7', 'section:3.1.8']);

  assert.deepEqual(alpha.description.content[0].abbreviations, [{ text: 'EM', expansion: 'Example Model' }]);
  assert.equal(alpha.description.content[0].text, 'Alpha Task uses EM terms.');
  assert.deepEqual(alpha.description.content[1], {
    type: 'list', ordered: false, intro: 'Alpha Task should:', itemKind: 'text', items: [{ text: 'do one,' }, { text: 'do two.' }],
  });

  assert.deepEqual(alpha.inputs.items, [
    { name: 'Raw Input', description: 'input description.' },
    { name: 'Outside Input (external)', description: 'from outside.' },
  ]);
  assert.deepEqual(alpha.inputs.diagram.inputs, [
    { name: 'Raw Input', producedBy: null },
    { name: 'Outside Input (external)', producedBy: null },
  ]);
  assert.deepEqual(alpha.inputs.diagram.task, { ref: 'task:3.1', name: 'Alpha Task' });
  assert.deepEqual(alpha.inputs.diagram.outputs, [{ name: 'Alpha Task Output', producedBy: 'task:3.1' }]);
  assert.deepEqual(alpha.inputs.diagram.tasksUsingThisOutput.map((entry) => entry.ref), ['task:3.2', 'task:4.1']);
  assert.deepEqual(beta.inputs.diagram.inputs, [{ name: 'Alpha Task Output', producedBy: 'task:3.1' }]);

  const [first, second] = alpha.elements.items;
  assert.deepEqual([first.id, second.id], ['element:3.1.4.1', 'element:3.1.4.2']);
  assert.deepEqual(first.content[1], { type: 'seeAlso', text: 'For more information, see Somewhere Else (p. 12).', target: 'Somewhere Else', page: 12 });
  assert.deepEqual(first.content[2].items[0], {
    text: 'lead text',
    children: [{ type: 'list', ordered: false, intro: 'More detail:', itemKind: 'named', items: [{ name: 'Part', description: 'nested part.' }] }],
  });
  assert.deepEqual(second.subElements.map((sub) => sub.id), ['element:3.1.4.2.1', 'element:3.1.4.2.2']);
  assert.deepEqual(second.subElements[0].content[1], { type: 'quote', text: 'An interesting remark.' });
  assert.deepEqual(second.subElements[0].content[2], {
    type: 'table',
    id: 'figure:3.1.2',
    title: 'Grid',
    records: [
      { label: 'Row A', columnGroup: 'Group', column: 'Left', description: 'a-left' },
      { label: 'Row A', columnGroup: 'Group', column: 'Right', description: 'a-right' },
    ],
  });
  assert.deepEqual(alpha.techniques.items, [{ name: 'Brainstorming', description: 'technique text.' }]);
});

test('flattens a matrix table into records, with or without a column group', () => {
  const grid = (chapter) => chapter.tasks[0].elements.items[1].subElements[0].content[2];
  const twoRows = '<thead><tr><th></th><th colspan="2">Group</th></tr><tr><th></th><th>Left</th><th>Right</th></tr></thead>';
  const body = '<tbody><tr><td>Row A</td><td>a-left</td><td>a-right</td></tr></tbody>';
  const html = mutate(`${twoRows}\n  ${body}`, `${twoRows}\n  <tbody><tr><td>Row A</td><td>a-left</td><td>a-right</td></tr><tr><td>Row B</td><td>b-left</td><td>b-right</td></tr></tbody>`);
  assert.deepEqual(grid(convert(html).chapter).records.map((r) => [r.label, r.column, r.description]), [
    ['Row A', 'Left', 'a-left'], ['Row A', 'Right', 'a-right'], ['Row B', 'Left', 'b-left'], ['Row B', 'Right', 'b-right'],
  ]);

  const single = mutate(twoRows, '<thead><tr><th></th><th>Left</th><th>Right</th></tr></thead>');
  assert.deepEqual(grid(convert(single).chapter).records.map((r) => r.columnGroup), [null, null]);

  assert.throws(() => convert(mutate('colspan="2"', 'colspan="3"')), /Column groups must be non-empty and cover every column/);
  assert.throws(() => convert(mutate('<tr><td>Row A</td><td>a-left</td><td>a-right</td></tr>', '<tr><td>Row A</td><td>a-left</td></tr>')), /one cell per column/);
});

test('fails loudly instead of dropping or guessing content', () => {
  const cases = [
    ['unsupported block element', mutate('<p>Purpose of Alpha Task.</p>', '<p>Purpose of Alpha Task.</p><div>extra</div>'), /Unsupported element <div> in content/],
    ['unsupported inline markup', mutate('<p>Element text.</p>', '<p>Element <em>text</em>.</p>'), /Unsupported inline element <em>/],
    ['missing task section', mutate('<h3>Stakeholders</h3><ul><li><strong>Sponsor</strong>: stakeholder text.</li></ul>', '', ), /sections must be/],
    ['unknown task section', mutate('<h3>Stakeholders</h3>', '<h3>Surprises</h3>'), /Unknown task section "Surprises"/],
    ['diagram of another task', mutate('<article class="task"><span>3.1.</span> Alpha Task</article>', '<article class="task"><span>3.2.</span> Beta Task</article>'), /belongs to task:3.2/],
    ['link with a target', mutate('<a href="">Brainstorming</a>', '<a href="x.html">Brainstorming</a>'), /Links with a target/],
    ['stray text in a container', mutate('<div class="block-container"><article>Rulebook</article>', '<div class="block-container">stray<article>Rulebook</article>'), /Unexpected text "stray"/],
    ['list and diagram disagree', mutate('<li><strong>Raw Input</strong>: input description.</li>', '<li><strong>Other Input</strong>: input description.</li>'), /disagrees with its diagram/],
    ['external marker is part of the name', mutate('<strong>Outside Input (external)</strong>', '<strong>Outside Input</strong>'), /disagrees with its diagram/],
    ['mixed list', mutate('<li>do two.</li>', '<li><strong>Named</strong>: item.</li>'), /mixes named and plain/],
    ['task list names an unknown task', mutate('<li><strong>Beta Task</strong>: beta summary.</li>', '<li><strong>Gamma Task</strong>: gamma summary.</li>'), /not a task of this chapter/],
    ['unrecognised caption', mutate('Table 3.0.1: Example Model', 'Chart: Example Model'), /Unrecognised caption/],
    ['rowspan', mutate('<td>Row A</td>', '<td rowspan="2">Row A</td>'), /rowspan is not supported/],
  ];
  for (const [name, html, pattern] of cases) {
    assert.throws(() => convert(html), pattern, name);
  }
  assert.throws(() => convertKnowledgeArea(knowledgeAreaHtml(), { path: 'chapters/09-example.html', sha256: 'x' }), /No knowledge-area template/);
});

test('the reader proves no source text was silently skipped', () => {
  const main = parse('<main><p>read</p><p>skipped</p><div class="arrow">↓</div></main>').querySelector('main');
  const reader = new Reader();
  reader.plain(main.querySelector('p'));
  assert.throws(() => reader.assertConsumed(main), /1 text node\(s\) were not converted: "skipped"/);
  reader.plain(main.querySelectorAll('p')[1]);
  assert.doesNotThrow(() => reader.assertConsumed(main));
});
