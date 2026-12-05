const MCP_URL = 'https://mcp.yookassa.ru/hackathon';
const allowedTools = ['create_payment', 'get_payment', 'get_receipts', 'get_refunds', 'create_refund', 'get_refund'];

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

export function createMcpClient(token) {
  let protocol;
  let session;
  let sequence = 0;
  let ready;

  async function send(method, params, notification = false) {
    const id = ++sequence;
    const headers = {
      Authorization: 'Bearer ' + token,
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json',
    };
    if (session) headers['Mcp-Session-Id'] = session;
    if (protocol) headers['MCP-Protocol-Version'] = protocol;

    const response = await fetch(MCP_URL, {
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
    if (!response.ok) throw new Error('ЮKassa вернула HTTP ' + response.status + '.');
    session = response.headers.get('mcp-session-id') ?? session;
    if (notification) return;

    const reply = await readReply(response, id);
    if (reply.id !== id || reply.error || !reply.result) {
      throw new Error('ЮKassa не вернула результат операции.');
    }
    return reply.result;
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
    const catalog = await send('tools/list');
    if (!allowedTools.every(name => catalog.tools?.some(tool => tool.name === name))) {
      throw new Error('В MCP недоступны нужные инструменты оплаты.');
    }
    return catalog.tools.map(tool => tool.name);
  }

  function connect() {
    ready ??= initialize().catch(error => {
      session = protocol = ready = undefined;
      throw error;
    });
    return ready;
  }

  async function invoke(name, args) {
    const result = await send('tools/call', { name, arguments: args });
    if (result.isError) throw new Error('ЮKassa не подтвердила выполнение операции.');
    const text = result.content?.find(block => block.type === 'text')?.text;
    return result.structuredContent ?? JSON.parse(text);
  }

  return {
    async checkConnection() {
      const tools = await connect();
      const listPayments = tools.find(name => ['get_payments', 'get_payments_list'].includes(name));
      if (!listPayments) throw new Error('В MCP недоступно чтение платежей.');
      const result = await invoke(listPayments, { limit: 1 });
      if (!Array.isArray(result?.items)) throw new Error('ЮKassa вернула неожиданный список платежей.');
    },
    async callTool(name, args) {
      if (!allowedTools.includes(name)) throw new Error('Инструмент недоступен в демо.');
      await connect();
      return invoke(name, args);
    },
  };
}
