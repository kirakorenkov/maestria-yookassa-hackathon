import { createMcpClient } from './mcp.mjs';

const token = process.env.YOOKASSA_MCP_TOKEN;
if (!token) {
  console.error('Задайте YOOKASSA_MCP_TOKEN для конкурсного магазина.');
  process.exitCode = 1;
} else {
  try {
    await createMcpClient(token).checkConnection();
    console.log('MCP ЮKassa подключён. Чтение платежей прошло успешно.');
  } catch (error) {
    const reason = error instanceof TypeError ?
      'Проверьте доступ к конкурсному серверу.' : error.message;
    console.error('Проверка MCP не прошла. ' + reason);
    process.exitCode = 1;
  }
}
