import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';

import { PageMeta } from '@/components/page-meta';
import { useAuth } from '@/features/auth/auth-context';
import { setPendingRoute } from '@/features/auth/route-guard';
import { getOrCreateDirectChat } from '@/features/chat/direct';
import { MasterCardView } from '@/features/masters/MasterCardView';
import { servicesLabel } from '@/features/masters/services';
import { type MasterCard, type PortfolioItem } from '@/features/masters/types';

/**
 * Публичная карточка мастера — короткий адрес /m/<id>.
 *
 * Эту ссылку мастер может дать кому угодно: она открывается без входа.
 * Кнопка «Оставить заявку» есть у всех, но гостя она сначала отправит войти —
 * и вернёт сюда же, а не на главную (см. setPendingRoute).
 */
export default function PublicMasterScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { session, profile } = useAuth();
  const [master, setMaster] = useState<MasterCard | null>(null);

  const isMaster = profile?.role === 'master';

  // Мастеру заявку оставлять не на что — он просто смотрит чужую витрину
  const onOrder = isMaster
    ? undefined
    : (m: MasterCard) => {
        if (!session) {
          setPendingRoute(`/m/${id}`);
          router.push('/(auth)/continue?intent=order');
          return;
        }
        router.push({
          pathname: '/(app)/client/order/[masterId]',
          params: { masterId: m.id, masterName: m.profiles?.full_name ?? '' },
        });
      };

  // «Написать» — переписка с мастером до всякой заявки
  const onWrite = isMaster
    ? undefined
    : async (m: MasterCard) => {
        if (!session) {
          setPendingRoute(`/m/${id}`);
          router.push('/(auth)/continue?intent=write');
          return;
        }
        const { chat } = await getOrCreateDirectChat(session.user.id, m.id);
        if (!chat) return;
        router.push({
          pathname: '/(app)/client/chat/direct/[chatId]',
          params: { chatId: chat.id, peerName: m.profiles?.full_name ?? 'Мастер' },
        });
      };

  // «Хочу похожее» — та же заявка, но работа мастера идёт в неё как образец
  const onSimilar = isMaster
    ? undefined
    : (m: MasterCard, work: PortfolioItem) => {
        if (!session) {
          setPendingRoute(`/m/${id}`);
          router.push('/(auth)/continue?intent=order');
          return;
        }
        router.push({
          pathname: '/(app)/client/order/[masterId]',
          params: {
            masterId: m.id,
            masterName: m.profiles?.full_name ?? '',
            workId: work.id,
            workTitle: work.title ?? '',
            workPhoto: work.photo_url,
          },
        });
      };

  const name = master?.profiles?.full_name;
  const city = master?.profiles?.city;
  const what = master ? servicesLabel(master) : '';

  return (
    <>
      <PageMeta
        title={name ? `${name}${city ? ` — швейный мастер, ${city}` : ''}` : 'Мастер'}
        description={
          master
            ? [what, city ? `Город: ${city}` : '', master.bio?.trim()]
                .filter(Boolean)
                .join('. ')
                .slice(0, 300)
            : undefined
        }
        image={master?.profiles?.avatar_url}
      />
      {/* Про «у вас уже есть заявка с этим мастером» здесь намеренно молчим:
          публичная страница ничего не знает о человеке. Вошедший клиент увидит
          это во внутренней карточке. */}
      <MasterCardView masterId={id} onOrder={onOrder} onWrite={onWrite} onSimilar={onSimilar} onLoaded={setMaster} />
    </>
  );
}
