import { Image } from 'expo-image';
import { usePathname, useRouter } from 'expo-router';
import { LogOut } from 'lucide-react-native';
import { Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';

import { FontFamily, Radius, SidebarWidth, Space, WideScreen } from '@/constants/design';
import { useAuth } from '@/features/auth/auth-context';
import { makeStyles, useTheme } from '@/features/theme/theme';

import { clientNav, isActiveRoute, masterNav, type ProfileNavItem } from './profile-nav';
import { useProfileCounts, type ProfileCounts } from './use-profile-counts';

/**
 * Личный кабинет: постоянная колонка слева, содержимое справа.
 *
 * Что было не так. Профильные экраны — это шесть отдельных страниц, между
 * которыми ходят стрелкой «назад»: посмотрел мерки, вернулся, зашёл в вещи,
 * вернулся. На мониторе к этому добавлялось второе: содержимое держалось в
 * колонке шириной 520 посреди пустого экрана, а шапка была растянута во всю
 * ширину — страница выглядела недоделанной.
 *
 * Колонка решает оба: разделы видны сразу и переход между ними — одно
 * нажатие, а содержимое занимает всю ширину рядом с ней.
 *
 * На телефоне колонки нет: там она съела бы половину экрана. Экраны
 * открываются как прежде, стеком, со стрелкой «назад» — то есть на узком
 * компонент только пропускает содержимое через себя.
 */
export function ProfileShell({ children }: { children: React.ReactNode }) {
  const styles = useStyles();
  const { width } = useWindowDimensions();
  const { profile, session, isAdmin, signOut } = useAuth();

  const isMaster = profile?.role === 'master';
  const counts = useProfileCounts(session?.user.id, isMaster);

  // На телефоне ничего не добавляем — только пропускаем экран
  if (width < WideScreen) return <>{children}</>;

  const groups = isMaster ? masterNav(isAdmin) : clientNav(isAdmin);

  return (
    <View style={styles.row}>
      <ScrollView
        style={styles.sidebar}
        contentContainerStyle={styles.sidebarBody}
        showsVerticalScrollIndicator={false}
      >
        {/* Карточка человека — не кнопка: нажимать в ней не на что, «Обзор»
            стоит первым пунктом ниже и делает это яснее */}
        <View style={styles.me}>
          <Avatar url={profile?.avatar_url} name={profile?.full_name} size={44} />
          <View style={styles.meText}>
            <Text style={styles.meName} numberOfLines={1}>
              {profile?.full_name?.trim() || 'Без имени'}
            </Text>
            <Text style={styles.meMeta} numberOfLines={1}>
              {[isMaster ? 'Мастер' : 'Клиент', profile?.city].filter(Boolean).join(' · ')}
            </Text>
          </View>
        </View>

        {groups.map((group) => (
          <View key={group.title} style={styles.group}>
            <Text style={styles.groupTitle}>{group.title}</Text>
            {group.items.map((item) => (
              <NavRow key={item.key} item={item} counts={counts} />
            ))}
          </View>
        ))}

        {/* «Выйти» прижат к низу и отделён линией: это выход из кабинета, а
            не ещё один его раздел */}
        <View style={styles.exit}>
          <Pressable
            style={({ pressed }) => [styles.item, pressed && styles.itemPressed]}
            onPress={signOut}
            accessibilityRole="button"
          >
            <LogOut size={17} color={styles.exitIconColor.color} strokeWidth={1.8} />
            <Text style={styles.exitText}>Выйти</Text>
          </Pressable>
        </View>
      </ScrollView>

      {/* Своей прокрутки область содержимого не заводит: у каждого экрана
          она уже есть, и вторая поверх первой даёт две полосы и «залипание»
          при перетаскивании. Ширину и поля тоже задаёт сам экран — здесь
          мы только отводим ему место рядом с колонкой */}
      <View style={styles.content}>{children}</View>
    </View>
  );
}

function NavRow({ item, counts }: { item: ProfileNavItem; counts: ProfileCounts }) {
  const styles = useStyles();
  const { P } = useTheme();
  const router = useRouter();
  const pathname = usePathname();

  const active = isActiveRoute(pathname, item.route);
  const Icon = item.icon;
  const badge = countLabel(item, counts);

  return (
    <Pressable
      style={({ pressed }) => [
        styles.item,
        active && styles.itemActive,
        pressed && !active && styles.itemPressed,
      ]}
      onPress={() => router.push(item.route as never)}
      accessibilityRole="link"
      accessibilityState={{ selected: active }}
    >
      <Icon
        size={17}
        color={active ? P.ink : P.faint}
        strokeWidth={1.8}
        // Сердце у избранного заливается, когда раздел открыт: пустой
        // контур рядом с жирной подписью читается как «ничего нет»
        fill={item.key === 'favorites' && active ? P.brand : 'transparent'}
      />
      <Text style={[styles.itemText, active && styles.itemTextActive]} numberOfLines={1}>
        {item.label}
      </Text>
      {badge ? <Text style={styles.itemCount}>{badge}</Text> : null}
    </Pressable>
  );
}

/** Число справа в строке. Неизвестно — не пишем ничего, а не ноль. */
function countLabel(item: ProfileNavItem, counts: ProfileCounts): string | null {
  switch (item.count) {
    case 'things':
      return counts.things ? String(counts.things) : null;
    case 'favorites':
      return counts.favorites ? String(counts.favorites) : null;
    case 'slots':
      return counts.slots ? String(counts.slots) : null;
    case 'measurements':
      return counts.measurements ? `${counts.measurements.filled} из ${counts.measurements.total}` : null;
    default:
      return null;
  }
}

/** Портрет или кружок с первой буквой имени. */
export function Avatar({
  url,
  name,
  size,
}: {
  url?: string | null;
  name?: string | null;
  size: number;
}) {
  const styles = useStyles();
  const box = { width: size, height: size, borderRadius: size / 2 };

  if (url) return <Image source={{ uri: url }} style={[styles.avatar, box]} contentFit="cover" />;

  return (
    <View style={[styles.avatar, styles.avatarEmpty, box]}>
      <Text style={[styles.avatarInitial, { fontSize: size * 0.4 }]}>
        {name?.trim()?.[0]?.toUpperCase() ?? '?'}
      </Text>
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  row: { flex: 1, flexDirection: 'row', backgroundColor: P.bg },

  // ——— колонка ———
  sidebar: {
    width: SidebarWidth,
    flexGrow: 0,
    flexShrink: 0,
    borderRightWidth: 1,
    borderRightColor: P.line,
  },
  sidebarBody: {
    flexGrow: 1,
    paddingVertical: Space.xl,
    paddingHorizontal: Space.md + 2,
    gap: Space.xl - 2,
  },

  me: { flexDirection: 'row', alignItems: 'center', gap: Space.md, paddingHorizontal: Space.sm },
  meText: { flex: 1 },
  meName: { ...T.body, fontSize: 15, fontFamily: FontFamily.semibold, color: P.ink },
  meMeta: { ...T.meta, fontSize: 12.5 },

  group: { gap: Space.xs },
  groupTitle: { ...T.label, color: P.faint, paddingHorizontal: Space.md, marginBottom: 2 },

  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    minHeight: 40,
    paddingVertical: Space.sm + 2,
    paddingHorizontal: Space.md,
    borderRadius: Radius.md,
  },
  itemActive: { backgroundColor: P.sand },
  itemPressed: { backgroundColor: P.bgSoft },
  itemText: { ...T.body, flex: 1, fontSize: 14, color: P.ink2 },
  itemTextActive: { fontFamily: FontFamily.semibold, color: P.ink },
  itemCount: { ...T.meta, fontSize: 12 },

  exit: {
    marginTop: 'auto',
    paddingTop: Space.sm + 2,
    borderTopWidth: 1,
    borderTopColor: P.line,
  },
  exitText: { ...T.body, flex: 1, fontSize: 14, color: P.muted },
  // Цвет значка «Выйти» — через стиль, чтобы не тянуть тему в компонент
  exitIconColor: { color: P.muted },

  // ——— содержимое ———
  content: { flex: 1, minWidth: 0 },

  avatar: { backgroundColor: P.lineSoft },
  avatarEmpty: { alignItems: 'center', justifyContent: 'center' },
  avatarInitial: { fontFamily: FontFamily.semibold, color: P.faint },
}));
