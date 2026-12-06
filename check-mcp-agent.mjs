import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createMcpClient } from './mcp.mjs';
import { newSession, runAgent, createModelClient } from './agent.mjs';
import { converse } from './conversation.mjs';
import { scenarios } from './scenarios.mjs';
import { calculateEstimate, createEstimateModelClient } from './estimate-calculation.mjs';
import { openOperationStore } from './operations.mjs';

if (!process.env.YOOKASSA_MCP_TOKEN) throw new Error('Задайте серверный YOOKASSA_MCP_TOKEN.');
const mcp = createMcpClient(process.env.YOOKASSA_MCP_TOKEN);
console.log(JSON.stringify({ connection: await mcp.checkConnection(), capabilities: await mcp.capabilities() }));

// Без флага скрипт только читает каталог и список платежей.
if (process.argv.includes('--create-test-payment')) {
  if (!/^\d+$/u.test(process.env.YOOKASSA_SHOP_ID ?? '')) throw new Error('Укажите YOOKASSA_SHOP_ID тестового магазина.');
  mkdirSync('.local', { recursive: true, mode: 0o700 });
  const store = openOperationStore('.local/mcp-agent-verification.sqlite');
  const modelUrl = process.env.MODEL_URL ?? 'http://127.0.0.1:8087';
  const modelName = process.env.MODEL_NAME ?? 'qwen3-8b';
  const decide = createModelClient(modelUrl, modelName);
  const extract = createEstimateModelClient(modelUrl, modelName);
  const base = structuredClone(scenarios.find(order => order.key === 'old-estimate'));
  base.id = 'MCP-CHECK-' + process.env.YOOKASSA_SHOP_ID;
  const calls = [];
  const call = async (name, args) => {
    if (name === 'create_payment') {
      assert.equal(args.amount.value, '12000.00');
      assert.equal(args.receipt.items[0].description, 'Пошив: джинсы');
      assert.equal(args.receipt.items[0].amount.value, '12000.00');
    }
    calls.push(name);
    return mcp.callTool(name, args);
  };
  try {
    let current = store.currentOrder(base);
    if (current.estimate.version === base.estimate.version) {
      const conversation = newSession(current);
      for (const [author, text] of [['Клиент', 'Уберите жакет'], ['Мастер', 'Джинсы будут стоить 44888'],
        ['Клиент', 'Меня цена не устраивает'], ['Мастер', 'Хорошо давайте за 12000'], ['Клиент', 'Давайте']]) {
        await converse(conversation, { author, text }, {});
      }
      const offer = await calculateEstimate(conversation, extract);
      assert.equal(offer.total, 12000);
      current = store.applyEstimate(conversation, offer.id);
    }
    assert.equal(current.estimate.total, 12000);
    const session = newSession(current);
    store.restore(session);
    if (session.uncertain && !session.paymentAttempt?.operationId) throw new Error('Результат прежней попытки неизвестен. Новое создание запрещено до сверки.');
    if (!session.payment && !session.uncertain) {
      await converse(session, { author: 'Клиент', text: 'Да, давайте' }, {});
      await runAgent(session, { action: 'analyze' }, decide, call, store);
      assert.equal(session.last.reason, 'agreed');
      await runAgent(session, { action: 'confirm', version: current.estimate.version }, decide, call, store);
    }
    await runAgent(session, { action: 'check' }, decide, call, store);
    assert.ok(session.payment?.id);
    const report = { checkedAt: new Date().toISOString(), shopId: process.env.YOOKASSA_SHOP_ID,
      orderId: current.id, version: current.estimate.version, amount: { value: '12000.00', currency: 'RUB' },
      items: current.estimate.items, payment: session.payment, toolCalls: calls,
      paid: session.payment.status === 'succeeded', realFunds: false };
    writeFileSync('.local/mcp-agent-verification.json', JSON.stringify(report, null, 2), { mode: 0o600 });
    console.log(JSON.stringify({ order: report.orderId, version: report.version, amount: report.amount,
      paymentId: report.payment.id, status: report.payment.status, calls }));
  } finally { store.close(); }
}
