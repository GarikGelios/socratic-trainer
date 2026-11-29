const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { extractTaskTaskMappingChunks } = require('./chunker');
const { selectChunkPool } = require('../trainer/lib/topicPools');

test('extracts outputs and downstream task labels independently with normalized IDs', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'task-mapping-test-'));
  const file = path.join(dir, 'mapping.html');
  t.after(async () => {
    await fs.unlink(file);
    await fs.rmdir(dir);
  });
  await fs.writeFile(file, `<main>
    <h2>3. Example Area</h2>
    <h3><a href="example.html#first">3.1. First Task</a></h3>
    <ul>
      <li><strong>Inputs</strong><ul><li>Need</li></ul></li>
      <li><strong>Outputs</strong><ul><li>3.1. Sample Artifact</li></ul></li>
      <li><strong>Tasks Using This Output</strong><ul>
        <li>3.4. Fourth Task</li><li>4.2. Other Task</li><li>3.4. Fourth Task (alternate label)</li>
      </ul></li>
    </ul>
    <h3>3.2. Second Task</h3>
    <ul><li><strong>Outputs</strong><ul><li>Not explicitly listed.</li></ul></li></ul>
    <h3>3.3. Third Task</h3>
    <ul><li><strong>Tasks Using This Output</strong><ul><li>Not explicitly listed.</li></ul></li></ul>
    <h3>3.4. Fourth Task</h3>
    <ul>
      <li><strong>Outputs</strong><ul><li>Another Artifact</li></ul></li>
      <li><strong>Tasks Using This Output</strong><ul><li>Unnumbered task</li></ul></li>
    </ul>
  </main>`, 'utf8');

  const chunks = await extractTaskTaskMappingChunks(file);
  const find = (taskId, entity) => chunks.find((c) => c.task_id === taskId && c.mapping_entity === entity);
  const first = find('3.1', undefined);
  assert.deepEqual(first.outputs, ['3.1. Sample Artifact']);
  assert.deepEqual(first.downstream_task_ids, ['3.4', '4.2']);
  assert.match(first.text, /Outputs: 3\.1\. Sample Artifact/);
  assert.match(first.text, /Tasks Using This Output: 3\.4\. Fourth Task, 4\.2\. Other Task/);
  assert.deepEqual(find('3.1', 'outputs').mapping_values, ['3.1. Sample Artifact']);
  assert.deepEqual(find('3.1', 'tasks_using_this_output').mapping_values, ['3.4. Fourth Task', '4.2. Other Task', '3.4. Fourth Task (alternate label)']);
  assert.equal(first.parse_warnings, undefined);

  const missingDownstream = find('3.2', 'tasks_using_this_output');
  assert.deepEqual(missingDownstream.mapping_values, []);
  assert.match(missingDownstream.parse_warnings[0], /missing or empty/);
  assert.deepEqual(find('3.2', 'outputs').mapping_values, ['Not explicitly listed.']);
  assert.equal(find('3.2', 'outputs').parse_warnings, undefined);
  assert.deepEqual(find('3.3', 'outputs').mapping_values, []);
  assert.match(find('3.3', undefined).parse_warnings[0], /Outputs section/);
  assert.deepEqual(find('3.3', 'tasks_using_this_output').mapping_values, ['Not explicitly listed.']);
  assert.equal(find('3.3', 'tasks_using_this_output').parse_warnings, undefined);
  assert.deepEqual(find('3.4', undefined).downstream_task_ids, []);
  assert.match(find('3.4', 'tasks_using_this_output').parse_warnings[0], /Could not extract/);
  assert.deepEqual(find('3.4', 'tasks_using_this_output').mapping_values, ['Unnumbered task']);

  const relatedTask = { id: 'task-4.2-other-task-purpose', doc_type: 'task', section_id: '4.2', title: 'Other Task' };
  const { pool } = selectChunkPool('task:3.1', [first, relatedTask], (chunk) => chunk.title || chunk.task_name);
  assert.ok(pool.includes(relatedTask));
});
