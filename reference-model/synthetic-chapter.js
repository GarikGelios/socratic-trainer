'use strict';

// Synthetic knowledge-area chapter (no book text) that exercises every template.

const arrow = '<div class="arrow">↓</div>';

function diagram({ figure, title, inputs, guidelines, task, output, using }) {
  return `<figure>
  <figcaption>Figure ${figure}: ${title}</figcaption>
  <section class="input"><header>Input</header><div class="block-container">${inputs}</div></section>
  <div class="guidelines-container">
    <section class="guidelines"><header>Guidelines and Tools</header><div class="block-container">${guidelines}</div></section>
    <div>${arrow}<div style="display: flex"><div class="arrow">→</div><article class="task"><span>${task.number}</span> ${task.name}</article></div>
      <span>Output</span>${arrow}<article><span>${output.number}</span> ${output.name}</article>${arrow}</div>
  </div>
  <section class="tasks"><header>Tasks Using This Output</header><div class="block-container">${using}</div></section>
</figure>`;
}

const alphaElements = `<h4>First Element</h4>
<p>Element text.</p>
<q>For more information, see Somewhere Else (p. 12).</q>
<p>Factors include:</p>
<ul><li>lead text<br>More detail:<ul><li><strong>Part</strong>: nested part.</li></ul></li><li>second factor</li></ul>
<h4>Second Element</h4>
<p>Intro text.</p>
<h5>Sub One</h5>
<p>Sub text.</p>
<q>An interesting remark.</q>
<table class="table-figure"><caption>Figure 3.1.2: Grid</caption>
  <thead><tr><th></th><th colspan="2">Group</th></tr><tr><th></th><th>Left</th><th>Right</th></tr></thead>
  <tbody><tr><td>Row A</td><td>a-left</td><td>a-right</td></tr></tbody></table>
<h5>Sub Two</h5>
<p>Another sub text.</p>`;

function task({ ordinal, title, anchor, inputList, diagramHtml, elements }) {
  return `<h2 id="${anchor}">${title}</h2>
<h3>Purpose</h3><p>Purpose of ${title}.</p>
<h3>Description</h3>
<p>${title} uses <abbr title="Example Model">EM</abbr> terms.</p>
<p>${title} should:</p>
<ul><li>do one,</li><li>do two.</li></ul>
<h3>Inputs</h3>
<ul>${inputList}</ul>
${diagramHtml}
<h3>Elements</h3>
${elements}
<h3>Guidelines and Tools</h3><ul><li><strong>Rulebook</strong>: guide text.</li></ul>
<h3>Techniques</h3><ul><li><a href="">Brainstorming</a>: technique text.</li></ul>
<h3>Stakeholders</h3><ul><li><strong>Sponsor</strong>: stakeholder text.</li></ul>
<h3>Outputs</h3><ul><li><strong>${title} Output</strong>: output text.</li></ul>`;
}

function knowledgeAreaHtml() {
  const alpha = task({
    ordinal: 1,
    title: 'Alpha Task',
    anchor: 'alpha-task',
    inputList: '<li><strong>Raw Input</strong>: input description.</li><li><strong>Outside Input (external)</strong>: from outside.</li>',
    diagramHtml: diagram({
      figure: '3.1.1',
      title: 'Alpha Task Input/Output Diagram',
      inputs: '<article>Raw Input</article><article><span>(external)</span> Outside Input</article>',
      guidelines: '<article>Rulebook</article>',
      task: { number: '3.1.', name: 'Alpha Task' },
      output: { number: '3.1.', name: 'Alpha Task Output' },
      using: '<article><span>3.2.</span> Beta Task</article><article><span>4.1.</span> Other Task</article>',
    }),
    elements: alphaElements,
  });
  const beta = task({
    ordinal: 2,
    title: 'Beta Task',
    anchor: 'beta-task',
    inputList: '<li><strong>Alpha Task Output</strong>: used here.</li>',
    diagramHtml: diagram({
      figure: '3.2.1',
      title: 'Beta Task Input/Output Diagram',
      inputs: '<article><span>3.1.</span> Alpha Task Output</article>',
      guidelines: '<article>Rulebook</article>',
      task: { number: '3.2.', name: 'Beta Task' },
      output: { number: '3.2.', name: 'Beta Task Output' },
      using: '<article><span>4.1.</span> Other Task</article>',
    }),
    elements: '<h4>Only Element</h4><p>Beta element text.</p>',
  });

  return `<!DOCTYPE html>
<html lang="en"><head><title>Title</title></head><body>
<header><nav><a href="../index.html">⇦</a></nav><h1>Example Area</h1></header>
<main>
<p>Introduction paragraph.</p>
<p>The Example Area includes the following tasks:</p>
<ul><li><strong>Alpha Task</strong>: alpha summary.</li><li><strong>Beta Task</strong>: beta summary.</li></ul>
<header>The Example Model</header>
<p>Model text.</p>
<table><caption>Table 3.0.1: Example Model</caption>
  <thead><tr><th>Concept</th><th>Usage</th></tr></thead>
  <tbody><tr><td><strong>Change</strong>: a change.</td><td>do things.</td></tr></tbody></table>
<figure>
  <figcaption>Figure 3.0.1: Example Area Input/Output Diagram</figcaption>
  <section class="input"><header>Input</header><div class="block-container"><article>Raw Input</article><article>Outside Input (external)</article></div></section>
  ${arrow}
  <section class="tasks"><header>Tasks</header><div class="block-container"><article><span>3.1.</span> Alpha Task</article><article><span>3.2.</span> Beta Task</article></div></section>
  ${arrow}
  <section class="outputs"><header>Output</header><div class="block-container"><article><span>3.1.</span> Alpha Task Output</article><article><span>3.2.</span> Beta Task Output</article></div></section>
</figure>
${alpha}
${beta}
</main></body></html>`;
}

module.exports = { knowledgeAreaHtml };
