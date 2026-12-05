// Вебхук передаёт id уведомления. Получателя и текст берём из базы.
import { createClient } from 'npm:@supabase/supabase-js@2.108.1';

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const encoder = new TextEncoder();

async function sameSecret(expected: string, provided: string): Promise<boolean> {
  const [a, b] = await Promise.all(
    [expected, provided].map(async (value) => new Uint8Array(
      await crypto.subtle.digest('SHA-256', encoder.encode(value)),
    )),
  );
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return Response.json({ error: 'method_not_allowed' }, { status: 405 });

  const secret = Deno.env.get('MAESTRIA_PUSH_WEBHOOK_SECRET');
  const provided = req.headers.get('x-maestria-webhook-secret');
  if (!secret) return Response.json({ error: 'webhook_not_configured' }, { status: 503 });
  if (!provided || !await sameSecret(secret, provided)) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }

  const payload = await req.json().catch(() => null);
  const notificationId = payload?.record?.id;
  if (payload?.type !== 'INSERT' || payload?.schema !== 'public' || payload?.table !== 'notifications'
      || typeof notificationId !== 'string' || !uuid.test(notificationId)) {
    return Response.json({ error: 'invalid_webhook' }, { status: 400 });
  }

  const url = Deno.env.get('SUPABASE_URL');
  const serviceRole = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceRole) return Response.json({ error: 'supabase_not_configured' }, { status: 503 });

  try {
    const supabase = createClient(url, serviceRole, { auth: { persistSession: false } });
    const { data: notification, error: notificationError } = await supabase
      .from('notifications')
      .select('user_id, order_id, title, body')
      .eq('id', notificationId)
      .maybeSingle();
    if (notificationError) return Response.json({ error: 'notification_lookup_failed' }, { status: 502 });
    if (!notification) return Response.json({ skipped: 'notification_missing' });

    const { data: tokens, error: tokenError } = await supabase
      .from('push_tokens')
      .select('token')
      .eq('user_id', notification.user_id);
    if (tokenError) return Response.json({ error: 'token_lookup_failed' }, { status: 502 });
    if (!tokens?.length) return Response.json({ skipped: 'no_tokens' });

    const messages = tokens.map(({ token }) => ({
      to: token,
      sound: 'default',
      title: notification.title,
      body: notification.body,
      data: { order_id: notification.order_id },
    }));
    const delivery = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(messages),
      signal: AbortSignal.timeout(10_000),
    });
    if (!delivery.ok) return Response.json({ error: 'push_acceptance_failed' }, { status: 502 });

    const tickets = await delivery.json();
    const accepted = Array.isArray(tickets?.data)
      ? tickets.data.filter((ticket: { status?: string }) => ticket?.status === 'ok').length
      : 0;
    return Response.json({ accepted, failed: messages.length - accepted });
  } catch {
    return Response.json({ error: 'push_delivery_failed' }, { status: 502 });
  }
});
