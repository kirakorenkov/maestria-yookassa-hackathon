const MCP_URL = 'https://mcp.yookassa.ru/hackathon';
const toolAliases = {
  get_payments: ['get_payments', 'get_payments_list'],
  create_payment: ['create_payment'], get_payment: ['get_payment'],
  get_receipts: ['get_receipts', 'get_receipts_list'],
  get_refunds: ['get_refunds', 'get_refunds_list'],
  create_refund: ['create_refund'], get_refund: ['get_refund'],
};
const resolveTool = (tools, name) => toolAliases[name]?.find(alias => tools.has(alias));

async function readReply(response, id) {
  if (!response.headers.get('content-type')?.includes('text/event-stream')) {
    return response.json();
  }

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += value;
      let boundary = buffer.match(/\r?\n\r?\n/);
      while (boundary) {
        const event = buffer.slice(0, boundary.index);
        buffer = buffer.slice(boundary.index + boundary[0].length);
        const data = event.split(/\r?\n/)
          .filter(line => line.startsWith('data:'))
          .map(line => line.slice(5).trimStart()).join('\n');
        if (data) {
          const message = JSON.parse(data);
          if (message.id === id) return message;
        }
        boundary = buffer.match(/\r?\n\r?\n/);
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }

  throw new Error('ЮKassa завершила соединение без ответа.');
}

export function createMcpClient(token, fetchMcp = fetch) {
  let protocol;
  let session;
  let sequence = 0;
  let ready;
  let catalog;
  let discovering;

  function resetConnection() {
    ready = catalog = session = protocol = undefined;
  }

  async function send(method, params, notification = false) {
    const id = ++sequence;
    const headers = {
      Authorization: 'Bearer ' + token,
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json',
    };
    const requestSession = session;
    if (requestSession) headers['Mcp-Session-Id'] = requestSession;
    if (protocol) headers['MCP-Protocol-Version'] = protocol;

    const response = await fetchMcp(MCP_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        method,
        ...(params && { params }),
        ...(!notification && { id }),
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      if (response.status === 404 && requestSession && session === requestSession) resetConnection();
      throw new Error('ЮKassa вернула HTTP ' + response.status + '.');
    }
    session = response.headers.get('mcp-session-id') ?? session;
    if (notification) return;

    const reply = await readReply(response, id);
    if (reply.id !== id || reply.error || !reply.result) {
      throw new Error('ЮKassa не вернула результат операции.');
    }
    return reply.result;
  }

  async function listTools() {
    const tools = new Set();
    const cursors = new Set();
    let cursor;
    do {
      const page = await send('tools/list', cursor === undefined ? undefined : { cursor });
      if (!Array.isArray(page.tools)) throw new Error('ЮKassa вернула неожиданный каталог MCP.');
      for (const tool of page.tools) {
        if (typeof tool?.name === 'string') tools.add(tool.name);
      }
      cursor = page.nextCursor;
      if (cursor !== undefined && (typeof cursor !== 'string' || cursors.has(cursor))) {
        throw new Error('ЮKassa вернула некорректное продолжение каталога MCP.');
      }
      cursors.add(cursor);
    } while (cursor !== undefined);
    return tools;
  }

  async function initialize() {
    const result = await send('initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'Maestria Hackathon', version: '0.1.0' },
    });
    if (typeof result.protocolVersion !== 'string') throw new Error('Не получена версия MCP.');
    protocol = result.protocolVersion;
    await send('notifications/initialized', undefined, true);
  }

  function discoverTools(refresh = false) {
    if (discovering) return discovering;
    if (catalog && !refresh) return Promise.resolve(catalog);
    catalog = undefined;
    ready ??= initialize().catch(error => {
      resetConnection();
      throw error;
    });
    discovering = ready.then(listTools).then(tools => {
      catalog = tools;
      return tools;
    }).finally(() => { discovering = undefined; });
    return discovering;
  }

  async function invoke(name, args) {
    const result = await send('tools/call', { name, arguments: args });
    if (result.isError) throw new Error('ЮKassa не подтвердила выполнение операции.');
    const text = result.content?.find(block => block.type === 'text')?.text;
    return result.structuredContent ?? JSON.parse(text);
  }

  return {
    async capabilities({ refresh = false } = {}) {
      const tools = await discoverTools(refresh);
      const readPayment = tools.has('get_payment');
      const readRefund = tools.has('get_refund');
      return {
        createPayment: readPayment && tools.has('create_payment'),
        readPayment,
        receipts: Boolean(resolveTool(tools, 'get_receipts')),
        createRefund: readPayment && readRefund && Boolean(resolveTool(tools, 'get_refunds')) && tools.has('create_refund'),
        readRefund,
      };
    },
    async checkConnection() {
      const tools = await discoverTools(true);
      const listPayments = [...tools].find(name => ['get_payments', 'get_payments_list'].includes(name));
      if (!listPayments) {
        if (tools.has('create_payment') && tools.has('get_payment')) return { paymentListChecked: false };
        throw new Error('В каталоге MCP нет списка платежей или полного набора для базовой оплаты.');
      }
      const result = await invoke(listPayments, { limit: 1 });
      if (!Array.isArray(result?.items)) throw new Error('ЮKassa вернула неожиданный список платежей.');
      return { paymentListChecked: true };
    },
    async callTool(name, args) {
      if (!Object.hasOwn(toolAliases, name)) throw new Error('Инструмент недоступен в демо.');
      const tools = await discoverTools();
      const actual = resolveTool(tools, name);
      if (!actual) throw new Error(`В каталоге MCP ЮKassa нет инструмента ${name}.`);
      return invoke(actual, args);
    },
  };
}
