import { createClient } from 'npm:@supabase/supabase-js@2.108.1';
import { corsHeaders } from 'npm:@supabase/supabase-js@2.108.1/cors';
import { createMcpClient } from './mcp.mjs';
import { runPayment } from './payment.mjs';

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

Deno.serve(async req => {
  const origin = req.headers.get('origin');
  const allowedOrigin = origin === 'https://maestriashop.ru' || origin === 'https://www.maestriashop.ru';
  const headers = {
    ...corsHeaders,
    'Access-Control-Allow-Origin': allowedOrigin ? origin : 'https://maestriashop.ru',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'Vary': 'Origin',
  };
  const json = (data: object, status = 200) => Response.json(data, { status, headers });
  if (origin && !allowedOrigin) return json({ error: 'Действие доступно на сайте Maestria.' }, 403);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST') return json({ error: 'Метод недоступен.' }, 405);

  const token = Deno.env.get('YOOKASSA_DEMO_MCP_TOKEN');
  const demoOrder = Deno.env.get('YOOKASSA_DEMO_ORDER_ID');
  const demoClient = Deno.env.get('YOOKASSA_DEMO_CLIENT_ID');
  if (!token || !demoOrder || !demoClient || !uuid.test(demoOrder) || !uuid.test(demoClient)) {
    return json({ error: 'Тестовый магазин пока не подключён.' }, 503);
  }
  const auth = req.headers.get('Authorization') ?? '';
  if (!auth.startsWith('Bearer ')) return json({ error: 'Войдите в Maestria.' }, 401);

  try {
    const body = await req.json();
    if (!body || !['view', 'create'].includes(body.action) ||
        typeof body.estimateId !== 'string' || !uuid.test(body.estimateId) || body.orderId !== demoOrder) {
      return json({ error: 'Тестовая оплата доступна только в выбранном заказе.' }, 404);
    }

    const url = Deno.env.get('SUPABASE_URL')!;
    const client = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: auth } },
      auth: { persistSession: false },
    });
    const { data: user, error: authError } = await client.auth.getUser(auth.slice(7));
    if (authError || user.user?.id !== demoClient) return json({ error: 'Нет доступа к тестовому заказу.' }, 403);
    async function currentEstimate() {
      const { data: order, error: orderError } = await client.from('orders')
        .select('price,price_accepted,number,status').eq('id', demoOrder).eq('client_id', demoClient).maybeSingle();
      if (orderError) throw orderError;
      // Завершённый синтетический заказ подходит для проверки тестового магазина.
      if (!order?.price_accepted || !['accepted', 'in_progress', 'completed'].includes(order.status) ||
          !Number.isSafeInteger(order.price) || order.price <= 0) return null;

      const { data: estimate, error } = await client.from('order_agreed_estimates').select('id,total')
        .eq('order_id', demoOrder).order('version', { ascending: false }).limit(1).maybeSingle();
      if (error) throw error;
      return estimate?.total === order.price ? { ...estimate, number: order.number } : null;
    }
    const estimate = await currentEstimate();
    if (!estimate || estimate.id !== body.estimateId) return json({ error: 'Смета обновилась. Проверьте согласованную сумму.' }, 409);

    // Сервисный ключ используется только для журнала. Заказ и смету выше
    // читаем с сессией клиента, сохраняя ограничения RLS.
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const journal = () => admin.from('demo_yookassa_attempts');
    const mcp = createMcpClient(token);
    return json(await runPayment(body.action, estimate, {
      currentEstimate,
      async find() {
        const { data, error } = await journal().select('agreed_estimate_id,payment_id').eq('order_id', demoOrder).maybeSingle();
        if (error) throw error;
        return data;
      },
      async reserve(estimateId: string) {
        const { error } = await journal().insert({ order_id: demoOrder, agreed_estimate_id: estimateId });
        if (error && error.code !== '23505') throw error;
        return !error;
      },
      async remember(paymentId: string) {
        const { error } = await journal().update({ payment_id: paymentId }).eq('order_id', demoOrder);
        if (error) throw error;
      },
      get: (id: string) => mcp.callTool('get_payment', { id }),
      create: (args: object) => mcp.callTool('create_payment', args),
    }));
  } catch {
    // После ошибки проверяем сохранённую попытку. Не повторяем создание.
    return json({ error: 'Не удалось проверить результат. Обновите статус тестового платежа.' }, 502);
  }
});
