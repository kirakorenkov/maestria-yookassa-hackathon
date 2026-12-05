import { Onest_400Regular } from '@expo-google-fonts/onest/400Regular';
import { Onest_500Medium } from '@expo-google-fonts/onest/500Medium';
import { Onest_600SemiBold } from '@expo-google-fonts/onest/600SemiBold';
import { Outfit_500Medium } from '@expo-google-fonts/outfit/500Medium';
import { useFonts } from 'expo-font';
import {
  DarkTheme,
  DefaultTheme,
  Slot,
  ThemeProvider,
  usePathname,
  useRootNavigationState,
  useRouter,
  useSegments,
} from 'expo-router';
import { useEffect, useMemo } from 'react';
import { View } from 'react-native';

import { usePageTransition } from '@/components/motion';
import { ErrorScreen } from '@/components/error-screen';
import { OfflineBanner } from '@/components/offline-banner';
import { AuthProvider, useAuth } from '@/features/auth/auth-context';
import { clearPendingRoute, decideRoute, peekPendingRoute } from '@/features/auth/route-guard';
import { usePushRegistration } from '@/features/notifications/use-push';
import { usePresenceHeartbeat } from '@/features/profile/use-presence-heartbeat';
import { AppThemeProvider, useTheme } from '@/features/theme/theme';

function RootNavigation() {
  const { session, profile, isAdmin, initializing, profileLoading } = useAuth();
  const router = useRouter();
  const segments = useSegments();
  const navState = useRootNavigationState();

  // регистрация push-токена после логина + навигация по тапу
  usePushRegistration();

  // отметка «человек у экрана» — из неё складывается «был в сети» у собеседника
  usePresenceHeartbeat(!!session);

  useEffect(() => {
    // Пока маршрутизатор не разобрал адрес, сегменты пусты — и охранник
    // принимал это за «человек не в своём разделе» и уводил на главную.
    // Из-за этого перезагрузка страницы и кнопка «назад» в браузере
    // выбрасывали с текущего экрана. Ждём готовности навигации.
    if (!navState?.key) return;

    const pending = peekPendingRoute();
    const target = decideRoute({
      initializing,
      profileLoading,
      hasSession: !!session,
      role: profile?.role ?? null,
      isAdmin,
      segments: segments as string[],
      pendingRoute: pending,
    });
    if (!target) return;
    // Вернули человека туда, куда он шёл до входа — адрес отработал, забываем
    if (target === pending) clearPendingRoute();
    router.replace(target as never);
  }, [session, profile, isAdmin, initializing, profileLoading, segments, router, navState?.key]);

  if (initializing) return null;

  return <PageFade />;
}

/**
 * Оболочка, в которой содержимое коротко проявляется при смене страницы.
 *
 * Без неё переход происходит подменой кадра: был один экран, стал другой,
 * и глазу не за что зацепиться — это читается как перезагрузка страницы,
 * а не как движение внутри приложения.
 *
 * Отдельным компонентом, а не строкой выше: хук слежения за адресом
 * перерисовывал бы весь охранник маршрутов на каждом переходе.
 */
function PageFade() {
  const pathname = usePathname();
  const transition = usePageTransition(pathname);

  return (
    <View style={{ flex: 1 }} {...transition}>
      <Slot />
    </View>
  );
}

/**
 * Подложка навигации — то, что видно под экраном и между экранами.
 *
 * Берёт цвета из нашей палитры, а не готовые DarkTheme/DefaultTheme.
 * Разница не косметическая: у DarkTheme фон — чистый #000000, а у нас
 * #131110, тёплый. Экраны, которые красят фон сами, этого не показывали,
 * а главные не красят — под ними виден фон навигации, и они одни во всём
 * приложении оставались угольно-чёрными.
 *
 * Чинить добавлением фона на каждый такой экран — значит чинить по одному
 * и ждать следующего. Здесь это одно место на всё приложение.
 */
function NavigationTheme({ children }: { children: React.ReactNode }) {
  const { scheme, P } = useTheme();

  const value = useMemo(() => {
    const base = scheme === 'dark' ? DarkTheme : DefaultTheme;

    return {
      ...base,
      colors: {
        ...base.colors,
        background: P.bg,
        // Подложка шапок и панелей навигации. Свои шапки мы рисуем сами,
        // но эта краска видна в те доли секунды, пока экран не отрисован
        card: P.bg,
        text: P.ink,
        border: P.line,
        primary: P.brand,
      },
    };
  }, [scheme, P]);

  return <ThemeProvider value={value}>{children}</ThemeProvider>;
}

// Последняя сеть: сюда попадает то, что упало вне групп — вход, витрина
export { ErrorScreen as ErrorBoundary };

export default function RootLayout() {
  // Шрифты фирменной темы: Onest — весь текст, Outfit — логотип.
  // Импорт по подпутям (а не из корня пакета) — иначе в сборку попадут все девять начертаний.
  const [fontsLoaded, fontError] = useFonts({
    Onest_400Regular,
    Onest_500Medium,
    Onest_600SemiBold,
      Outfit_500Medium,
  });

  // Ждём шрифты, но не залипаем навсегда: если загрузка сорвалась, показываем
  // приложение системным шрифтом — лучше некрасиво, чем пустой экран.
  if (!fontsLoaded && !fontError) return null;

  return (
    <AuthProvider>
      {/* AppThemeProvider — наши цвета, NavigationTheme — цвета навигации.
          Первый нужен экранам, второй красит подложку между экранами */}
      <AppThemeProvider>
        <NavigationTheme>
          <RootNavigation />
          {/* Поверх всех экранов: пропала связь — одна строка сверху вместо
              ошибки под каждой кнопкой */}
          <OfflineBanner />
        </NavigationTheme>
      </AppThemeProvider>
    </AuthProvider>
  );
}
