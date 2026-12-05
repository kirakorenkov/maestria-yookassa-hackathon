import { usePathname, useRouter } from 'expo-router';
import { LogOut } from 'lucide-react-native';
import { useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';

import { FontFamily, Radius, Space } from '@/constants/design';
import { useAuth } from '@/features/auth/auth-context';
import { makeStyles, useTheme } from '@/features/theme/theme';

import { Avatar } from './ProfileShell';
import { clientNav, isActiveRoute, masterNav } from './profile-nav';
import { useProfileCounts } from './use-profile-counts';

/**
 * Меню под аватаркой в верхней навигации.
 *
 * Раньше нажатие на аватарку открывало экран профиля целиком. Это дорого
 * для того, зачем туда обычно идут: посмотреть мерки, зайти в аккаунт,
 * выйти. Экран приходилось открывать, находить нужную строку, а потом
 * возвращаться назад — три шага там, где хватает одного.
 *
 * Список берём из того же описания разделов, что и боковая колонка: два
 * списка разошлись бы на первой же правке, и раздел, добавленный в колонку,
 * не появился бы здесь.
 *
 * Только на широком экране: на телефоне верхней навигации нет вовсе, там
 * профиль — обычная вкладка внизу.
 */
export function AvatarMenu({
  focused,
  onOpenProfile,
}: {
  /** Профиль — текущий раздел: аватарка обведена бордовым */
  focused: boolean;
  /** Переход в профиль, когда меню открывать не нужно */
  onOpenProfile: () => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();
  const router = useRouter();
  const pathname = usePathname();
  const { profile, session, isAdmin, signOut } = useAuth();
  const [open, setOpen] = useState(false);

  const isMaster = profile?.role === 'master';
  const counts = useProfileCounts(session?.user.id, isMaster);
  const groups = isMaster ? masterNav(isAdmin) : clientNav(isAdmin);
  const items = groups.flatMap((group) => group.items);

  const go = (route: string) => {
    setOpen(false);
    router.push(route as never);
  };

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        style={[styles.avatarWrap, (focused || open) && styles.avatarWrapActive]}
        accessibilityRole="button"
        accessibilityLabel="Меню профиля"
        accessibilityState={{ expanded: open }}
      >
        <Avatar url={profile?.avatar_url} name={profile?.full_name} size={32} />
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        {/* Прозрачная подложка на весь экран: нажатие мимо меню закрывает
            его. Само меню прижато к правому верхнему углу — туда, где
            стоит аватарка, а не по центру экрана, как обычное окно */}
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
          <Pressable style={styles.menu} onPress={() => {}}>
            <Pressable
              style={({ pressed }) => [styles.head, pressed && styles.itemPressed]}
              onPress={() => {
                setOpen(false);
                onOpenProfile();
              }}
            >
              <Avatar url={profile?.avatar_url} name={profile?.full_name} size={40} />
              <View style={styles.headText}>
                <Text style={styles.name} numberOfLines={1}>
                  {profile?.full_name?.trim() || 'Без имени'}
                </Text>
                <Text style={styles.email} numberOfLines={1} ellipsizeMode="tail">
                  {session?.user.email ?? ''}
                </Text>
              </View>
            </Pressable>

            <View style={styles.list}>
              {items.map((item) => {
                const Icon = item.icon;
                const active = isActiveRoute(pathname, item.route);
                const badge =
                  item.count === 'measurements' && counts.measurements
                    ? `${counts.measurements.filled} из ${counts.measurements.total}`
                    : item.count === 'things' && counts.things
                      ? String(counts.things)
                      : item.count === 'favorites' && counts.favorites
                        ? String(counts.favorites)
                        : item.count === 'slots' && counts.slots
                          ? String(counts.slots)
                          : null;

                return (
                  <Pressable
                    key={item.key}
                    style={({ pressed }) => [
                      styles.item,
                      active && styles.itemActive,
                      pressed && !active && styles.itemPressed,
                    ]}
                    onPress={() => go(item.route)}
                  >
                    <Icon
                      size={17}
                      color={active ? P.ink : P.faint}
                      strokeWidth={1.8}
                      fill={item.key === 'favorites' && active ? P.brand : 'transparent'}
                    />
                    <Text style={[styles.itemText, active && styles.itemTextActive]} numberOfLines={1}>
                      {item.label}
                    </Text>
                    {badge ? <Text style={styles.itemCount}>{badge}</Text> : null}
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.footer}>
              <Pressable
                style={({ pressed }) => [styles.item, pressed && styles.itemPressed]}
                onPress={() => {
                  setOpen(false);
                  signOut();
                }}
              >
                <LogOut size={17} color={P.faint} strokeWidth={1.8} />
                <Text style={styles.itemText}>Выйти</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  avatarWrap: { borderRadius: Radius.pill, borderWidth: 2, borderColor: 'transparent' },
  avatarWrapActive: { borderColor: P.brand },

  backdrop: {
    flex: 1,
    alignItems: 'flex-end',
    justifyContent: 'flex-start',
    paddingTop: 64,
    paddingRight: Space.xl,
  },
  menu: {
    width: 276,
    backgroundColor: P.surface,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
    // Единственная тень в приложении помимо карточки под курсором: меню
    // висит над содержимым, и без тени оно кажется вклеенным в страницу
    boxShadow: '0 18px 44px rgba(20, 18, 16, 0.14)',
    overflow: 'hidden',
  },

  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    padding: Space.lg,
    borderBottomWidth: 1,
    borderBottomColor: P.lineSoft,
  },
  headText: { flex: 1 },
  name: { ...T.body, fontSize: 15, fontFamily: FontFamily.semibold, color: P.ink },
  email: { ...T.meta, fontSize: 12.5 },

  list: { padding: Space.xs + 2, gap: 2 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    minHeight: 40,
    paddingVertical: Space.sm + 2,
    paddingHorizontal: Space.sm + 2,
    borderRadius: Radius.sm + 1,
  },
  itemActive: { backgroundColor: P.sand },
  itemPressed: { backgroundColor: P.bgSoft },
  itemText: { ...T.body, flex: 1, fontSize: 14, color: P.ink2 },
  itemTextActive: { fontFamily: FontFamily.semibold, color: P.ink },
  itemCount: { ...T.meta, fontSize: 12 },

  footer: {
    padding: Space.xs + 2,
    borderTopWidth: 1,
    borderTopColor: P.lineSoft,
  },
}));
