import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

import { useAuth } from '@/features/auth/auth-context';

import { savePushToken } from './push';

// Какой чат сейчас открыт (order_id). ChatScreen выставляет при фокусе/расфокусе —
// чтобы не показывать push о сообщении, которое пользователь и так видит.
let activeChatOrderId: string | null = null;
export function setActiveChat(orderId: string | null) {
  activeChatOrderId = orderId;
}

// Как показывать пришедший push, пока приложение на переднем плане:
// не дублируем баннер, если это тот же чат, что открыт сейчас.
Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const orderId = notification.request.content.data?.order_id as string | undefined;
    const suppress = !!orderId && orderId === activeChatOrderId;
    return {
      shouldShowBanner: !suppress,
      shouldShowList: true,
      shouldPlaySound: !suppress,
      shouldSetBadge: false,
    };
  },
});

function getProjectId(): string | undefined {
  return (
    Constants.expoConfig?.extra?.eas?.projectId ??
    (Constants as unknown as { easConfig?: { projectId?: string } }).easConfig?.projectId
  );
}

// Регистрирует устройство на push и вешает навигацию по тапу.
// Монтируется один раз в корневом layout.
export function usePushRegistration() {
  const { session, profile } = useAuth();
  const router = useRouter();
  const registeredFor = useRef<string | null>(null);

  // 1) Регистрация токена — после логина (когда есть сессия)
  useEffect(() => {
    const userId = session?.user.id;
    if (!userId || registeredFor.current === userId) return;

    (async () => {
      // На симуляторе/эмуляторе push-токен не выдаётся — тихо выходим
      if (!Device.isDevice) return;

      const projectId = getProjectId();
      if (!projectId) {
        console.warn('[push] нет EAS projectId — выполните `eas init` (см. app.json extra.eas.projectId)');
        return;
      }

      const existing = await Notifications.getPermissionsAsync();
      let status = existing.status;
      if (status !== 'granted') {
        status = (await Notifications.requestPermissionsAsync()).status;
      }
      if (status !== 'granted') return; // пользователь отказал

      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('default', {
          name: 'Уведомления',
          importance: Notifications.AndroidImportance.DEFAULT,
        });
      }

      try {
        const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
        await savePushToken(userId, token, Platform.OS);
        registeredFor.current = userId;
      } catch (e) {
        console.warn('[push] не удалось получить токен', e);
      }
    })();
  }, [session]);

  // 2) Тап по уведомлению → открыть чат заказа (по роли пользователя)
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const orderId = response.notification.request.content.data?.order_id as string | undefined;
      if (!orderId) return;
      const base = profile?.role === 'master' ? '/(app)/master/chat/[orderId]' : '/(app)/client/chat/[orderId]';
      router.push({ pathname: base, params: { orderId } });
    });
    return () => sub.remove();
  }, [profile, router]);
}
