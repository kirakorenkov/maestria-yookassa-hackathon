import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { scenarios } from './scenarios.mjs';
import { newSession } from './agent.mjs';
import { calculateEstimate, createEstimateModelClient } from './estimate-calculation.mjs';
import { openOperationStore } from './operations.mjs';
import { dialogueScenarios } from './estimate-scenarios.mjs';

const extract = createEstimateModelClient(process.env.MODEL_URL ?? 'http://127.0.0.1:8087', process.env.MODEL_NAME ?? 'qwen3-8b');
const dir = mkdtempSync(join(tmpdir(), 'maestria-dialogue-live-'));
const store = openOperationStore(join(dir, 'state.sqlite'));
const report = [];
const screenshot = dialogueScenarios.find(example => example.name.startsWith('скриншот:'));
const cases = [...dialogueScenarios, ...[2, 3].map(run => ({ ...screenshot, name: `${screenshot.name} · повтор ${run}` }))]
  .filter(example => !process.env.ESTIMATE_CASE_FILTER || new RegExp(process.env.ESTIMATE_CASE_FILTER, 'u').test(example.name));
try {
  for (const [index, example] of cases.entries()) {
    const started = performance.now();
    try {
      const order = structuredClone(scenarios.find(order => order.key === (example.order ?? 'no-reply')));
      order.id += '-live-' + index;
      const session = newSession(order);
      session.chat = [...session.chat, ...example.lines.map(([author, text], i) => ({ author, text, id: order.chat.length + i + 1 }))];
      const draft = await calculateEstimate(session, extract);
      assert.equal(draft.total, example.total);
      assert.equal(session.order.estimate.total, order.estimate.total);
      if (example.labels) assert.deepEqual(draft.items.map(([label]) => label), example.labels);
      if (example.missing) assert.equal(draft.unpriced[0].name, example.missing);
      if (example.blocked) { assert.equal(draft.canApply, false); assert.ok(draft.issues.length); }
      else if (draft.canApply) {
        store.applyEstimate(session, draft.id);
        assert.equal(store.currentOrder(order).estimate.total, example.total);
      }
      report.push({ name: example.name, passed: true, total: draft.total, canApply: draft.canApply,
        issues: draft.issues, items: draft.items, milliseconds: Math.round(performance.now() - started) });
    } catch (error) { report.push({ name: example.name, passed: false, error: error.message, milliseconds: Math.round(performance.now() - started) }); }
    console.log(`${report.at(-1).passed ? 'PASS' : 'FAIL'} ${index + 1}/${cases.length}: ${example.name}`);
    writeFileSync(process.env.ESTIMATE_REPORT ?? '.local/estimate-scenarios-live.json', JSON.stringify({ model: 'qwen3-8b', financialTools: false, report }, null, 2));
  }
} finally { store.close(); rmSync(dir, { recursive: true }); }
console.log(`Live Qwen: ${report.filter(row => row.passed).length}/${report.length}; MCP calls: 0.`);
if (report.some(row => !row.passed)) process.exitCode = 1;
