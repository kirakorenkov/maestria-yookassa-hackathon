# Настройка push-уведомлений

Архитектура: устройство сохраняет Expo push token в таблицу `push_tokens` →
на каждый INSERT в таблицу `notifications` срабатывает Database Webhook →
Edge Function `send-push` берёт токены получателя и шлёт push через Expo Push API.
Так push автоматически покрывает все события (заявка, сообщение, статус, срок, примерка).

## 1. Таблица токенов

В новом проекте таблица `push_tokens` создаётся пакетом с
`FRESH_PASSPORTS_ACCOUNTS.sql`. Пользователь видит только свои токены,
функция читает токены через сервисную роль Supabase.

## 2. EAS project ID (нужен для получения токена)

В терминале проекта:
```bash
npx eas init
```
Залогинься в Expo-аккаунт; команда создаст проект и пропишет `extra.eas.projectId` в `app.json`.
Без этого `getExpoPushTokenAsync` не сработает (в коде стоит предупреждение в консоли).

## 3. Развернуть Edge Function

```bash
# Скопировать ID нужного проекта из Project Settings.
npx supabase login
npx supabase functions deploy send-push check-inn --remote=<ID_ПРОЕКТА> --use-api --no-verify-jwt
```

`check-inn` сам проверяет сессию и роль мастера. Для `send-push` сгенерировать
отдельный случайный секрет и сохранить его в Edge Function Secrets под именем
`MAESTRIA_PUSH_WEBHOOK_SECRET`. Значение не хранится в Git.

## 4. Database Webhook (Supabase Dashboard)

Database → Webhooks → **Create a new hook**:
- **Table**: `notifications`, **Events**: `Insert`
- **Type**: HTTP Request, **Method**: POST.
- **URL**: `https://<ID_ПРОЕКТА>.supabase.co/functions/v1/send-push`.
- **Headers**: `Content-Type: application/json` и `x-maestria-webhook-secret`
  со значением `MAESTRIA_PUSH_WEBHOOK_SECRET`.

Проверить отправку на тестовом устройстве после создания нового уведомления.
Expo принимает запрос отдельно от фактической доставки на устройство.

## 5. iOS: доставка на реальном устройстве (важно)

- Push **не работают в симуляторе** — нужен реальный iPhone.
- Для реальной доставки на iOS нужен **Apple Developer аккаунт** и ключ **APNs**,
  загруженный в Expo: `npx eas credentials` (iOS → Push Notifications) либо через expo.dev.
- Android проще: доставка идёт через Expo/FCM без отдельного ключа для dev-сборки.

## 6. Пересборка приложения

`expo-notifications` — нативный модуль:
```bash
npx expo prebuild --clean -p ios
npx expo run:ios
```
(партнёру после `git pull` — то же самое.)
