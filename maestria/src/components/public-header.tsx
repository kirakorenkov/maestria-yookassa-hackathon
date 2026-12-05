import { useRouter, useSegments } from 'expo-router';
import { Pressable, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ControlHeight, FontFamily, GridWidth, Radius, Space } from '@/constants/design';
import { useAuth } from '@/features/auth/auth-context';
import { makeStyles } from '@/features/theme/theme';
import { ThemeToggleButton } from '@/features/theme/theme-switch';

/**
 * Шапка публичной витрины: логотип, разделы, вход.
 *
 * Без неё гость, попавший в каталог, оказывался в тупике — посмотреть можно,
 * а войти нечем: нижних вкладок у него нет, кнопки тоже не было.
 *
 * Разделов два, потому что витрина показывает две разные вещи: главная — что
 * это за площадка и что здесь шьют, каталог — кто шьёт. Раньше гость попадал
 * сразу в каталог и о ленте работ не узнавал вовсе: её видели только вошедшие.
 */
export function PublicHeader() {
  const styles = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const segments = useSegments();
  const { width } = useWindowDimensions();
  const { session, profile } = useAuth();

  // На узком экране разделы уходят под шапку отдельной строкой: рядом с
  // логотипом и двумя кнопками они не помещаются и рвут строку пополам
  const narrow = width < 620;

  // Раздел подсвечиваем только на нём самом. Страница мастера и паспорт вещи
  // не принадлежат ни одному из двух разделов — там не горит ничего, иначе
  // подсветка врала бы, где человек находится
  const seg = segments as string[];
  const onHome = seg.includes('home');
  const onCatalog = seg.includes('catalog');
  const onRepair = seg.includes('repair');

  const nav = (
    <View style={[styles.nav, narrow && styles.navRow]}>
      <Pressable
        style={[styles.navItem, narrow && styles.navItemNarrow]}
        onPress={() => router.push('/(public)/home')}
      >
        <Text style={[styles.navText, onHome && styles.navOn]}>Главная</Text>
        <View style={[styles.navMark, onHome && styles.navMarkOn]} />
      </Pressable>
      <Pressable
        style={[styles.navItem, narrow && styles.navItemNarrow]}
        onPress={() => router.push('/(public)/catalog')}
      >
        <Text style={[styles.navText, onCatalog && styles.navOn]}>Мастера</Text>
        <View style={[styles.navMark, onCatalog && styles.navMarkOn]} />
      </Pressable>
      {/* Ремонт — отдельным разделом, а не пунктом внутри каталога: за
          подшивом приходят чаще, чем за пошивом, и человек ищет глазами
          именно это слово */}
      <Pressable
        style={[styles.navItem, narrow && styles.navItemNarrow]}
        onPress={() => router.push('/(public)/repair')}
      >
        <Text style={[styles.navText, onRepair && styles.navOn]}>Ремонт</Text>
        <View style={[styles.navMark, onRepair && styles.navMarkOn]} />
      </Pressable>
    </View>
  );

  return (
    // «Плоская», как и шапка приложения: ряд надписей не должен
    // приподниматься под курсором — вместе со словом дёргается вся строка
    <View
      style={[
        styles.wrap,
        narrow && styles.wrapNarrow,
        { paddingTop: insets.top + (narrow ? Space.sm : Space.md) },
      ]}

    >
      <View style={styles.inner}>
        <Pressable onPress={() => router.push('/(public)/home')}>
          <Text style={[styles.logo, narrow && styles.logoNarrow]}>maestria</Text>
        </Pressable>

        {narrow ? null : nav}

        <View style={styles.actions}>
          {/* Оформление первым: это настройка, а не действие. Стоя перед
              «Войти», она не спорит с ним за внимание — значок тише подписи */}
          <ThemeToggleButton />

          {session && profile ? (
            // Вошедший открыл публичную ссылку — даём вернуться к себе
            <Pressable
              style={styles.ghostBtn}
              onPress={() =>
                router.replace(
                  profile.role === 'client' ? '/(app)/client/(tabs)' : '/(app)/master/(tabs)',
                )
              }
            >
              <Text style={styles.ghostText}>В приложение</Text>
            </Pressable>
          ) : (
            <>
              <Pressable style={[styles.ghostBtn, narrow && styles.btnNarrow]} onPress={() => router.push('/(auth)/login')}>
                <Text style={styles.ghostText}>Войти</Text>
              </Pressable>
              <Pressable
                style={[styles.primaryBtn, narrow && styles.btnNarrow]}
                onPress={() => router.push('/(auth)/register')}
              >
                <Text style={styles.primaryText}>Регистрация</Text>
              </Pressable>
            </>
          )}
        </View>
      </View>
      {narrow ? nav : null}
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  /**
   * На телефоне шапка ужимается.
   *
   * Она занимала 81 точку из 844 — десятую часть экрана, ещё до того как
   * человек что-то увидел. Вместе с нижней полосой на странице мастера
   * рамка съедала четверть экрана. Ужимаем поля, логотип и кнопки, а
   * освободившееся отдаём разделам: у них цель нажатия была 18 точек при
   * норме 44, и мимо «Мастеров» промахивались.
   */
  wrapNarrow: { paddingBottom: 2 },
  // Кнопки на телефоне ниже: 38 точек рядом с логотипом в 21 давали строку
  // выше, чем нужно, — а высота строки и есть высота шапки
  btnNarrow: { height: 32 },
  wrap: {
    backgroundColor: P.surface,
    borderBottomWidth: 1,
    borderBottomColor: P.line,
    paddingBottom: Space.md,
    // Поля задаёт рама, а не внутренняя строка: так логотип встаёт ровно по
    // левому краю карточек каталога под ним. Раньше шапка держалась в колонке
    // 720 по центру, и на мониторе логотип висел посреди страницы, не совпадая
    // ни с чем.
    paddingHorizontal: Space.lg,
  },
  inner: {
    width: '100%',
    maxWidth: GridWidth,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.md,
  },
  logo: { fontFamily: FontFamily.logo, fontSize: 23, letterSpacing: -0.8, color: P.brand },
  logoNarrow: { fontSize: 21 },

  // Активный раздел подчёркнут бордо — тот же приём, что у активной вкладки
  // внутри приложения: это единственное место, где бордо значит «вы здесь»
  nav: { flexDirection: 'row', gap: Space.xl - 2, marginLeft: Space.sm },
  navRow: {
    width: '100%',
    maxWidth: GridWidth,
    alignSelf: 'center',
    marginLeft: 0,
    marginTop: 2,
    marginBottom: -2,
  },
  /**
   * Подчёркивание вынуто из потока.
   *
   * Пока оно было обычным блоком под текстом, высота ссылки складывалась из
   * текста, отступа и полоски — и «Главная» вставала на четыре точки выше
   * логотипа и кнопок, хотя все они центрируются по одной строке. Разница
   * маленькая, но глаз её ловит: шапка выглядит съехавшей.
   *
   * Абсолютная полоска ничего не занимает, и ссылка меряется ровно текстом,
   * как соседи по строке.
   */
  navItem: { position: 'relative' },
  // Поля вместо голого текста: сама надпись 18 точек высотой, пальцем в неё
  // не попасть. Высоту шапки это не увеличивает — её отдали поля рамы
  navItemNarrow: { paddingVertical: Space.sm - 2, paddingHorizontal: 2 },
  navText: { ...T.meta, fontSize: 14.5, color: P.muted, fontFamily: FontFamily.medium },
  navOn: { color: P.ink },
  navMark: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: -(Space.sm - 2),
    height: 2,
    borderRadius: 2,
    backgroundColor: 'transparent',
  },
  navMarkOn: { backgroundColor: P.brand },

  actions: { flexDirection: 'row', alignItems: 'center', gap: Space.sm, marginLeft: 'auto' },
  ghostBtn: {
    height: ControlHeight - 8,
    paddingHorizontal: Space.lg - 2,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ghostText: { ...T.meta, fontSize: 14, color: P.ink, fontFamily: FontFamily.semibold },
  primaryBtn: {
    height: ControlHeight - 8,
    paddingHorizontal: Space.lg - 2,
    borderRadius: Radius.md,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: { ...T.meta, fontSize: 14, color: P.onBrand, fontFamily: FontFamily.semibold },
}));
