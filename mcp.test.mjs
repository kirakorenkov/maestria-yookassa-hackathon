import assert from 'node:assert/strict';
import test from 'node:test';
import { createMcpClient } from './mcp.mjs';

function catalogClient(pages) {
  const toolCalls = [];
  const catalogQueries = [];
  const client = createMcpClient('fixture-token', async (_url, request) => {
    const { id, method, params } = JSON.parse(request.body);
    let result;
    if (method === 'initialize') result = { protocolVersion: '2025-03-26' };
    else if (method === 'notifications/initialized') return new Response(null, { status: 202 });
    else if (method === 'tools/list') {
      catalogQueries.push(params?.cursor);
      const page = pages[params?.cursor ?? 'first'];
      result = { tools: page.tools.map(name => ({ name })), nextCursor: page.nextCursor };
    } else {
      assert.equal(method, 'tools/call');
      toolCalls.push(params.name);
      const data = params.name === 'get_payments_list' ? { items: [] } : { id: 'm076-test', status: 'pending' };
      result = { structuredContent: data };
    }
    return Response.json({ jsonrpc: '2.0', id, result });
  });
  return { client, toolCalls, catalogQueries };
}

test('оплата и чтение работают при отсутствии чеков и возвратов в каталоге', async () => {
  const { client, toolCalls, catalogQueries } = catalogClient({
    first: { tools: ['create_payment'], nextCursor: '' },
    '': { tools: ['get_payment', 'get_payments_list'] },
  });
  assert.deepEqual(await client.capabilities(), {
    createPayment: true, readPayment: true, receipts: false, createRefund: false, readRefund: false,
  });
  assert.equal((await client.callTool('create_payment', { amount: { value: '9500.00', currency: 'RUB' } })).id, 'm076-test');
  assert.equal((await client.callTool('get_payment', { id: 'm076-test' })).status, 'pending');
  assert.deepEqual(await client.checkConnection(), { paymentListChecked: true });
  await assert.rejects(client.callTool('create_refund', { payment_id: 'm076-test' }), /create_refund/);
  await assert.rejects(client.callTool('get_receipts', { payment_id: 'm076-test' }), /get_receipts/);
  assert.deepEqual(toolCalls, ['create_payment', 'get_payment', 'get_payments_list']);
  assert.deepEqual(catalogQueries, [undefined, '', undefined, '']);
});

test('обновление каталога отзывает инструмент, а базовый набор проходит диагностику', async () => {
  const pages = { first: { tools: ['create_payment', 'get_payment', 'get_receipts'] } };
  const { client, toolCalls } = catalogClient(pages);
  assert.equal((await client.capabilities()).receipts, true);
  pages.first.tools = ['create_payment', 'get_payment'];
  assert.equal((await client.capabilities({ refresh: true })).receipts, false);
  await assert.rejects(client.callTool('get_receipts', { payment_id: 'm076-test' }), /get_receipts/);
  assert.deepEqual(await client.checkConnection(), { paymentListChecked: false });
  assert.deepEqual(toolCalls, []);
});

test('названия списков из документации сопоставляются с реальным каталогом', async () => {
  const { client, toolCalls } = catalogClient({ first: { tools: ['create_payment', 'get_payment', 'get_receipts_list', 'get_refunds_list', 'create_refund', 'get_refund'] } });
  const capabilities = await client.capabilities();
  assert.equal(capabilities.receipts, true);
  assert.equal(capabilities.createRefund, true);
  await client.callTool('get_receipts', { payment_id: 'fixture' });
  await client.callTool('get_refunds', { payment_id: 'fixture' });
  assert.deepEqual(toolCalls, ['get_receipts_list', 'get_refunds_list']);
});

test('чтение доступно отдельно, а неполный набор для возврата не разрешает его создание', async () => {
  const { client } = catalogClient({ first: { tools: ['get_payment', 'get_receipts', 'get_refund', 'create_refund'] } });
  assert.deepEqual(await client.capabilities(), {
    createPayment: false, readPayment: true, receipts: true, createRefund: false, readRefund: true,
  });
  assert.equal((await client.callTool('get_payment', { id: 'm076-test' })).id, 'm076-test');
});

test('после HTTP 404 клиент открывает новую сессию при следующем чтении каталога', async () => {
  let sessions = 0;
  let paymentCalls = 0;
  const client = createMcpClient('fixture-token', async (_url, request) => {
    const { id, method } = JSON.parse(request.body);
    if (method === 'initialize') {
      assert.equal(request.headers['Mcp-Session-Id'], undefined);
      const result = { protocolVersion: '2025-03-26' };
      return Response.json({ jsonrpc: '2.0', id, result }, { headers: { 'Mcp-Session-Id': `session-${++sessions}` } });
    }
    assert.equal(request.headers['Mcp-Session-Id'], `session-${sessions}`);
    if (method === 'notifications/initialized') return new Response(null, { status: 202 });
    if (method === 'tools/list') {
      const result = { tools: [{ name: 'create_payment' }, { name: 'get_payment' }] };
      return Response.json({ jsonrpc: '2.0', id, result });
    }
    assert.equal(method, 'tools/call');
    paymentCalls++;
    return new Response(null, { status: 404 });
  });
  assert.equal((await client.capabilities()).createPayment, true);
  await assert.rejects(client.callTool('create_payment', {}), /HTTP 404/);
  assert.equal((await client.capabilities({ refresh: true })).createPayment, true);
  assert.equal(sessions, 2);
  assert.equal(paymentCalls, 1);
});
