/**
 * Уборка файлов в Supabase Storage после очистки базы.
 *
 * Зачем отдельный скрипт. `delete from auth.users` стирает строки, но не
 * файлы: фотографии живут вне Postgres, и каскад до них не достаёт. После
 * очистки базы в бакетах остаются аватары, портфолио и снимки к заявкам
 * людей, которых больше нет, — ссылок на них никто не даст, а место они
 * занимают и в счёт за хранилище попадают.
 *
 * Почему не `delete from storage.objects` в SQL. Таблица `storage.objects` —
 * это опись, а не сами файлы. Удалив строку, вы получите файл-сироту: он
 * останется в хранилище, но пропадёт из описи, и добраться до него будет
 * нельзя уже никак. Правильный путь один — Storage API, им и идём.
 *
 * Как запустить (ключ читается из окружения, в коде его нет и быть не может):
 *
 *   PowerShell:
 *     $env:SUPABASE_URL="https://<проект>.supabase.co"
 *     $env:SUPABASE_SERVICE_KEY="<secret key из Supabase>"
 *     node scripts/clear-storage.mjs            # только показать, что удалит
 *     node scripts/clear-storage.mjs --delete   # удалить
 *
 * Без `--delete` скрипт ничего не трогает: печатает список и объём. Сначала
 * посмотрите, потом удаляйте.
 *
 * ⚠️ Ключ здесь нужен именно Secret (прежнее имя — service_role): обычный
 * publishable не имеет права стирать чужие файлы. Этот ключ обходит ВСЕ
 * правила доступа — не кладите его в .env приложения, не коммитьте и не
 * вставляйте в сборку. Задали в терминале, отработали, закрыли терминал.
 */

import { createClient } from '@supabase/supabase-js';

const URL = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_KEY;
const DO_DELETE = process.argv.includes('--delete');

/**
 * Список бакетов спрашиваем у самой Supabase, а не держим здесь.
 *
 * Захардкоженный список устаревает молча: бакеты добавляются вместе с
 * фичами (этапы работы, бирки, вложения к жалобам и в поддержку), про
 * скрипт при этом никто не вспоминает — и он «успешно» чистит половину,
 * оставляя мегабайты в тех, о которых не знает.
 */
async function allBuckets() {
  const { data, error } = await db.storage.listBuckets();
  if (error) throw new Error(`не удалось получить список бакетов: ${error.message}`);
  return data.map((b) => b.name).sort();
}

if (!URL || !KEY) {
  console.error('Нужны переменные SUPABASE_URL и SUPABASE_SERVICE_KEY. См. комментарий в начале файла.');
  process.exit(1);
}

const db = createClient(URL, KEY, { auth: { persistSession: false } });

const BUCKETS = await allBuckets();
if (BUCKETS.length === 0) {
  console.log('Бакетов нет — чистить нечего.');
  process.exit(0);
}
console.log(`Бакетов: ${BUCKETS.length} — ${BUCKETS.join(', ')}
`);

/**
 * Все файлы бакета, включая вложенные папки.
 *
 * `list` отдаёт один уровень за раз и максимум сотню записей — обходим
 * вглубь сами и просим страницами по 1000, иначе на бакете с полутысячей
 * фотографий скрипт молча удалил бы только первую сотню.
 */
async function listAll(bucket, prefix = '') {
  const found = [];
  let offset = 0;

  for (;;) {
    const { data, error } = await db.storage.from(bucket).list(prefix, { limit: 1000, offset });
    if (error) throw new Error(`${bucket}/${prefix}: ${error.message}`);
    if (!data || data.length === 0) break;

    for (const entry of data) {
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      // У папки нет id — по этому признаку их и различают в Storage
      if (entry.id === null) found.push(...(await listAll(bucket, path)));
      else found.push({ path, size: entry.metadata?.size ?? 0 });
    }

    if (data.length < 1000) break;
    offset += data.length;
  }

  return found;
}

const human = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} МБ`;

let total = 0;
let totalSize = 0;

for (const bucket of BUCKETS) {
  let files;
  try {
    files = await listAll(bucket);
  } catch (e) {
    console.log(`— ${bucket}: пропущен (${e.message})`);
    continue;
  }

  const size = files.reduce((sum, f) => sum + f.size, 0);
  total += files.length;
  totalSize += size;
  console.log(`— ${bucket}: ${files.length} файлов, ${human(size)}`);

  if (!DO_DELETE || files.length === 0) continue;

  // Удаляем пачками: один запрос на тысячу путей вместо тысячи запросов
  for (let i = 0; i < files.length; i += 100) {
    const chunk = files.slice(i, i + 100).map((f) => f.path);
    const { error } = await db.storage.from(bucket).remove(chunk);
    if (error) {
      console.error(`  ошибка при удалении: ${error.message}`);
      process.exit(1);
    }
  }
  console.log(`  удалено`);
}

console.log(
  DO_DELETE
    ? `\nГотово. Стёрто ${total} файлов, освобождено ${human(totalSize)}.`
    : `\nВсего ${total} файлов на ${human(totalSize)}. Ничего не удалено — запустите с --delete.`,
);
