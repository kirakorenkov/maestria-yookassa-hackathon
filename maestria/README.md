# SewingMarketPlace

Мобильный маркетплейс для индивидуального пошива одежды — соединяет клиентов с портными, швеями и дизайнерами. Expo (React Native) + Supabase.

## Стек

- **Expo SDK 56** + React Native, Expo Router (file-based routing)
- **Supabase** — аутентификация и база данных (PostgreSQL + RLS)
- **TypeScript**

## Запуск проекта

1. Установить зависимости:

   ```bash
   npm install
   ```

2. Создать файл `.env.local` в корне проекта (его нет в репозитории — секреты):

   ```
   EXPO_PUBLIC_SUPABASE_URL=https://<project>.supabase.co
   EXPO_PUBLIC_SUPABASE_ANON_KEY=<publishable_key>
   ```

   Ключи — в Supabase Dashboard → Settings → API. Спроси у владельца проекта.

3. Собрать и запустить нативное приложение (нужен Xcode для iOS):

   ```bash
   npx expo run:ios
   ```

   После первой сборки для ежедневной разработки достаточно:

   ```bash
   npx expo start
   ```

   и нажать `i` (iOS-симулятор). Полная пересборка нужна только при добавлении нативных пакетов.

> ⚠️ Проект использует нативные модули — **Expo Go не подойдёт**, нужен dev build (`expo run:ios`).

## Структура

```
src/
  app/                 # маршруты (Expo Router)
    (auth)/            # login, register, complete-profile
    (app)/(client)/    # экраны клиента: главная, каталог, заказы, профиль
    (app)/(master)/    # экраны мастера: заказы, портфолио, профиль
  features/            # бизнес-логика
    auth/              # вход/регистрация, AuthProvider
    profile/           # профили пользователей
    masters/           # каталог мастеров
  lib/supabase.ts      # клиент Supabase
```

## База данных (Supabase)

- `profiles` — id, role (client/master), full_name, city, avatar_url
- `master_profiles` — id, specialization, bio, experience_years, price_from, price_to

RLS включён: пользователь видит свой профиль + профили мастеров (для каталога).
