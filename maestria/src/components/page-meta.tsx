import { useEffect } from 'react';
import { Platform } from 'react-native';

const SITE = 'Maestria';

/**
 * Заголовок и описание страницы: вкладка браузера, поисковая выдача,
 * превью ссылки в мессенджере.
 *
 * Пишем в <head> напрямую, а не через `expo-router/head`: тот компонент
 * в этой сборке молчит — он рендерится, но ни title, ни meta до документа
 * не доходят (проверено и в dev, и в собранном dist). Здесь три строки
 * платформенного кода вместо неработающей обёртки.
 *
 * ВАЖНО, чего это НЕ делает: теги ставятся уже в браузере, после запуска JS.
 * Google так страницу увидит, а вот Telegram, WhatsApp и VK при развороте
 * ссылки JS не выполняют — им нужен серверный рендер (см. README).
 */
export function PageMeta({
  title,
  description,
  image,
}: {
  /** Без названия сайта — оно добавится само */
  title: string;
  description?: string;
  /** Картинка для превью ссылки (полный адрес) */
  image?: string | null;
}) {
  const full = title === SITE ? SITE : `${title} — ${SITE}`;

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;

    document.title = full;
    setMeta('name', 'description', description);
    setMeta('property', 'og:type', 'website');
    setMeta('property', 'og:site_name', SITE);
    setMeta('property', 'og:title', full);
    setMeta('property', 'og:description', description);
    setMeta('property', 'og:image', image ?? undefined);
    setMeta('property', 'og:url', window.location.href);
    setMeta('name', 'twitter:card', image ? 'summary_large_image' : 'summary');
  }, [full, description, image]);

  return null;
}

// Обновляем тег, если он уже есть, иначе создаём. Пустое значение — убираем:
// иначе с предыдущей страницы остался бы чужой текст.
function setMeta(attr: 'name' | 'property', key: string, value?: string): void {
  const selector = `meta[${attr}="${key}"]`;
  const existing = document.querySelector(selector);

  if (!value) {
    existing?.remove();
    return;
  }
  if (existing) {
    existing.setAttribute('content', value);
    return;
  }
  const tag = document.createElement('meta');
  tag.setAttribute(attr, key);
  tag.setAttribute('content', value);
  document.head.appendChild(tag);
}
