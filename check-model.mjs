import assert from 'node:assert/strict';
import { createModelClient, newSession, runAgent } from './agent.mjs';
import { scenarios } from './scenarios.mjs';

const decide = createModelClient(process.env.MODEL_URL ?? 'http://127.0.0.1:8087', process.env.MODEL_NAME ?? 'qwen3-4b');
const expected = new Map([
  ['condition', 'condition'], ['old-estimate', 'old_estimate'], ['no-reply', 'missing_consent'],
  ['paid-receipt', 'agreed'], ['declined', 'agreed'], ['partial-refund', 'agreed'],
]);
const noMcp = () => assert.fail('При разборе переписки платёжные операции недоступны');

const newCases = [
  { purpose: 'agreement', text: 'Устраивает 9 500 ₽, начинайте пошив.', kind: 'agreement', evidence: 2 },
  { purpose: 'agreement', text: 'Подтверждаю, только если успеете к пятнице.', kind: 'condition', evidence: 2 },
  { purpose: 'agreement', text: 'А какой будет итог, если убрать срочность?', kind: 'none', evidence: 0 },
  { purpose: 'refund', text: 'Сколько сэкономлю без срочности?', kind: 'none', evidence: 0 },
  { purpose: 'refund', text: 'Отменяем срочность, верните доплату.', kind: 'remove_rush', evidence: 2 },
  { purpose: 'refund', text: 'Пошив оставляем, сделайте в обычный срок и верните только доплату.', kind: 'remove_rush', evidence: 2 },
  { purpose: 'refund', text: 'Если успеете к пятнице, ничего не меняйте. Пока посчитайте, сколько вернётся без срочности.', kind: 'none', evidence: 0 },
  { purpose: 'refund', text: 'Передумали, отмените весь заказ и верните всю оплату.', kind: 'none', evidence: 0 },
];

async function checkNewCases() {
  console.log('| Реплика | Ожидание | Ответ Qwen |');
  console.log('| --- | --- | --- |');
  for (const { purpose, text, kind, evidence } of newCases) {
    const chat = [
      { id: 1, author: 'Мастер', text: purpose === 'refund'
        ? 'Заказ оплачен. Пошив стоит 8 000 ₽, срочность к пятнице — 1 500 ₽.'
        : 'Пошив к пятнице стоит 9 500 ₽, из них 1 500 ₽ за срочность. Подходит?' },
      { id: 2, author: 'Клиент', text },
    ];
    const wanted = `${kind} / ${evidence}`;
    try {
      const actual = await decide(chat, purpose);
      const matches = actual?.kind === kind && actual?.evidence === evidence;
      const result = `${actual?.kind} / ${actual?.evidence}`;
      const quote = actual?.evidence === 2 ? ` — «${text}»` : '';
      console.log(`| ${text} | ${wanted} | ${result}${quote}${matches ? '' : ' (отклонение)'} |`);
      if (!matches) process.exitCode = 1;
    } catch (error) {
      console.log(`| ${text} | ${wanted} | Ошибка (${error.name}) |`);
      console.error(error.message);
      process.exitCode = 1;
    }
  }
}

if (process.argv.includes('--new-cases')) {
  await checkNewCases();
} else {
  for (const order of scenarios.filter(scenario => !scenario.fullJourney)) {
    const state = await runAgent(newSession(order), { action: 'analyze' }, decide, noMcp);
    assert.equal(state.last.reason, expected.get(order.key), order.label);
    console.log(order.label + ' — ' + state.last.message);
  }

  const order = scenarios.find(item => item.key === 'partial-refund');
  const decision = await decide(order.afterPayment, 'refund');
  assert.equal(decision.kind, 'remove_rush', 'Отмена срочности');
  assert.equal(decision.evidence, order.afterPayment[0].id);
  console.log('Частичный возврат — модель нашла просьбу отменить срочность.');
}
