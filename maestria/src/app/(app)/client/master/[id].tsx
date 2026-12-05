import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';

import { MasterCardView } from '@/features/masters/MasterCardView';
import { type MasterCard, type PortfolioItem } from '@/features/masters/types';
import { useAuth } from '@/features/auth/auth-context';
import { getOrCreateDirectChat } from '@/features/chat/direct';
import { getLatestActiveOrderWithMaster } from '@/features/orders/orders';

export default function MasterDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { session } = useAuth();
  const [existingOrderId, setExistingOrderId] = useState<string | null>(null);

  // Есть ли у клиента активная заявка с этим мастером — обновляем при каждом заходе
  useFocusEffect(
    useCallback(() => {
      if (session && id) {
        getLatestActiveOrderWithMaster(session.user.id, id).then(setExistingOrderId);
      }
    }, [session, id]),
  );

  return (
    <>
      <Stack.Screen options={{ title: 'Мастер' }} />
      <MasterCardView
        masterId={id}
        existingOrderId={existingOrderId}
        // «К заявке» ведёт прямо на заказ, а не в список с подсветкой:
        // заказ известен точно, и искать его глазами человеку незачем
        onOpenExisting={() =>
          router.push({
            pathname: '/(app)/client/order-details/[orderId]',
            params: { orderId: existingOrderId ?? '' },
          })
        }
        // Прежний заказ открывается прямо отсюда: строка «вы здесь уже
        // шили» без перехода была бы просто справкой, а человек, увидев её,
        // как раз и хочет посмотреть, что тогда вышло
        onOpenPastOrder={(orderId) =>
          router.push({
            pathname: '/(app)/client/order-details/[orderId]',
            params: { orderId },
          })
        }
        onWrite={async (master: MasterCard) => {
          if (!session) return;
          const { chat } = await getOrCreateDirectChat(session.user.id, master.id);
          if (!chat) return;
          router.push({
            pathname: '/(app)/client/chat/direct/[chatId]',
            params: { chatId: chat.id, peerName: master.profiles?.full_name ?? 'Мастер' },
          });
        }}
        // Работа из прайса: заявка открывается с уже написанным названием
        onOrderService={(master: MasterCard, srv) =>
          router.push({
            pathname: '/(app)/client/order/[masterId]',
            params: {
              masterId: master.id,
              masterName: master.profiles?.full_name ?? '',
              service: srv.title,
            },
          })
        }
        onSimilar={(master: MasterCard, work: PortfolioItem) =>
          router.push({
            pathname: '/(app)/client/order/[masterId]',
            params: {
              masterId: master.id,
              masterName: master.profiles?.full_name ?? '',
              workId: work.id,
              workTitle: work.title ?? '',
              workPhoto: work.photo_url,
            },
          })
        }
        onOrder={(master: MasterCard) =>
          router.push({
            pathname: '/(app)/client/order/[masterId]',
            params: { masterId: master.id, masterName: master.profiles?.full_name ?? '' },
          })
        }
      />
    </>
  );
}
