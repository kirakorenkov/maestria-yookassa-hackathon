import { BrandLoader } from '@/components/brand-loader';

// Корневой маршрут «/». Сам ничего не показывает, кроме экрана загрузки:
// навигацию по сессии/роли делает RootNavigation в _layout (редиректит на
// /(auth)/login или в раздел своей роли). Нужен, чтобы «/» матчился и не показывал
// «Unmatched Route» на вебе — после того как разделы ролей стали реальными
// сегментами URL (/client, /master), голый «/» перестал указывать на индекс роли.
export default function Index() {
  return <BrandLoader />;
}
