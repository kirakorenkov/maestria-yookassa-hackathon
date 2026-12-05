import { Tabs } from 'expo-router';
import { Home, Inbox, LayoutGrid, MessageSquare, User } from 'lucide-react-native';
import { useWindowDimensions } from 'react-native';

import { AppNav, TOP_NAV_FROM } from '@/components/app-nav';
import { useTabScreenOptions } from '@/constants/navigation';
import { useUnreadMessages } from '@/features/chat/use-unread-messages';
import { useUnreadNotifications } from '@/features/notifications/use-unread';

export default function MasterTabsLayout() {
  const unread = useUnreadNotifications();
  const unreadChats = useUnreadMessages();
  const { width } = useWindowDimensions();

  return (
    <Tabs
      tabBar={(props) => <AppNav {...props} />}
      screenOptions={{
        ...useTabScreenOptions(),
        // На вебе навигация уезжает наверх, как в макете; на телефоне остаётся внизу
        tabBarPosition: width >= TOP_NAV_FROM ? 'top' : 'bottom',
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Главная',
          tabBarIcon: ({ color, size }) => <Home color={color} size={size} strokeWidth={1.8} />,
        }}
      />
      <Tabs.Screen
        name="orders"
        options={{
          title: 'Заказы',
          tabBarBadge: unread || undefined,
          tabBarIcon: ({ color, size }) => <Inbox color={color} size={size} strokeWidth={1.8} />,
        }}
      />
      <Tabs.Screen
        name="portfolio"
        options={{
          title: 'Портфолио',
          tabBarIcon: ({ color, size }) => <LayoutGrid color={color} size={size} strokeWidth={1.8} />,
        }}
      />
      {/* Чаты отдельной вкладкой: раньше переписка открывалась только из
          карточки заказа или через плавающее окно на экране заказов */}
      <Tabs.Screen
        name="chats"
        options={{
          title: 'Чаты',
          tabBarBadge: unreadChats || undefined,
          tabBarIcon: ({ color, size }) => <MessageSquare color={color} size={size} strokeWidth={1.8} />,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Профиль',
          tabBarIcon: ({ color, size }) => <User color={color} size={size} strokeWidth={1.8} />,
        }}
      />
    </Tabs>
  );
}
