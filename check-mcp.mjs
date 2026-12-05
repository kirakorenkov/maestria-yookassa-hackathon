import { createMcpClient } from './mcp.mjs';

const token = process.env.YOOKASSA_MCP_TOKEN;
if (!token) {
  console.error('Задайте YOOKASSA_MCP_TOKEN для конкурсного магазина.');
  process.exitCode = 1;
} else {
  try {
    const result = await createMcpClient(token).checkConnection();
    console.log(result.paymentListChecked ? 'MCP ЮKassa подключён. Чтение списка платежей прошло успешно.' :
      'Каталог MCP прочитан. Создание и проверка отдельного платежа доступны. Инструмента чтения списка нет.');
  } catch (error) {
    const reason = error instanceof TypeError ?
      'Проверьте доступ к конкурсному серверу.' : error.message;
    console.error('Проверка MCP не прошла. ' + reason);
    process.exitCode = 1;
  }
}
