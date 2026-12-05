import { useRouter } from 'expo-router';

import { CatalogView } from '@/features/masters/CatalogView';

// Каталог во вкладке — для вошедшего клиента: карточка мастера открывается
// внутренняя, с работающими кнопками «Оставить заявку» и «Написать».
// Тот же список для гостей живёт в (public)/catalog.
export default function CatalogTabScreen() {
  const router = useRouter();

  return (
    <CatalogView
      onOpenMaster={(id) =>
        router.push({ pathname: '/(app)/client/master/[id]', params: { id } })
      }
    />
  );
}
