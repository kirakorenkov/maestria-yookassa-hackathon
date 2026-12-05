import { useRouter } from 'expo-router';
import { KeyRound, LogOut, ShieldCheck, SunMoon } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';

import { useScreenFrame } from '@/components/screen-width';
import { ControlHeight, FontFamily, FormWidth, Radius, Space, WideScreen } from '@/constants/design';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { SectionTitle } from '@/components/section-title';
import { ThemeSwitch } from '@/features/theme/theme-switch';

import { ChoiceDialog } from '@/components/choice-dialog';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { useAuth } from '@/features/auth/auth-context';
import { setAcceptsOrders } from '@/features/masters/masters';
import { deleteMyAccount, pluralOrders, signOutAfterDelete } from '@/features/legal/delete-account';
import { friendlyAuthError } from '@/features/auth/errors';
import { AuthField } from '@/features/auth/ui';
import { countActiveOrders } from '@/features/orders/orders';
import { updateRole } from '@/features/profile/profile';
import { type UserRole } from '@/features/profile/types';
import { supabase } from '@/lib/supabase';
import { humanError } from '@/lib/errors';

// Экран «Аккаунт» — одинаков для клиента и мастера: email, дата регистрации,
// смена пароля, выход.
export function AccountView() {

  const { width } = useWindowDimensions();
  const wide = width >= WideScreen;
  const styles = useStyles();
  useScreenFrame([styles.container, wide && styles.containerWide]);
  const { P } = useTheme();
  const router = useRouter();
  const { session, profile, signOut, refreshProfile } = useAuth();

  const [showPassword, setShowPassword] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Смена роли
  const [confirmRole, setConfirmRole] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [roleError, setRoleError] = useState<string | null>(null);
  const [roleDone, setRoleDone] = useState<string | null>(null);

  const isMaster = profile?.role === 'master';
  const nextRole: UserRole = isMaster ? 'client' : 'master';

  const joined = profile?.created_at
    ? new Date(profile.created_at).toLocaleDateString('ru-RU', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : '—';

  async function handleChangePassword() {
    setErrorMsg(null);
    setDone(false);
    if (newPassword.length < 6) return setErrorMsg('Пароль должен быть не короче 6 символов');

    setSaving(true);
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    setSaving(false);

    if (error) return setErrorMsg(friendlyAuthError(error));
    setNewPassword('');
    setShowPassword(false);
    setDone(true);
  }

  // Удаление аккаунта — право отозвать согласие. Отказать может только база:
  // она одна знает, есть ли незакрытые заказы у второй стороны.
  async function handleDelete() {
    setConfirmDelete(false);
    setDeleteError(null);
    setDeleting(true);
    const res = await deleteMyAccount();
    setDeleting(false);

    if (res.ok) {
      await signOutAfterDelete(); // сессии на сервере уже нет — чистим локально
      return;
    }
    if (res.reason === 'active_orders') {
      setDeleteError(
        `Сейчас у вас ${res.count} незакрытый ${pluralOrders(res.count)}. ` +
          'Завершите или отмените, чтобы вторая сторона не осталась ни с чем — потом аккаунт можно будет удалить.',
      );
      return;
    }
    setDeleteError(`Не удалось удалить аккаунт: ${res.message}`);
  }

  /**
   * Проверяем незакрытые заказы до вопроса, а не после.
   *
   * Мастер с заказом «в работе», ушедший в клиенты, пропал бы для своего
   * заказчика: заявки мастера видны только в разделе мастера. То же и наоборот.
   * Поэтому сначала считаем, и если дела есть — объясняем, а окно с
   * подтверждением даже не показываем.
   */
  async function handleRolePress() {
    if (!session || !profile) return;
    setRoleError(null);
    setSwitching(true);
    const active = await countActiveOrders(session.user.id, profile.role);
    setSwitching(false);

    if (active > 0) {
      setRoleError(
        `Сейчас у вас ${active} незакрытый ${pluralOrders(active)}. ` +
          'Завершите или отмените — иначе вторая сторона останется без ответа. Потом роль можно будет сменить.',
      );
      return;
    }
    setConfirmRole(true);
  }

  async function handleSwitchRole(then?: 'fill-card') {
    setConfirmRole(false);
    if (!session) return;

    setSwitching(true);
    const { error } = await updateRole(session.user.id, nextRole);
    setSwitching(false);

    if (error) {
      setRoleError(`Не удалось сменить роль. ${humanError(error)}`);
      return;
    }
    // Профиль перечитан — дальше корневая навигация сама уведёт в нужный раздел
    await refreshProfile();
    // Пришёл работать — сразу к карточке: без неё он в каталоге не появится,
    // а узнать об этом, потыкавшись в пустой раздел, — плохой первый день
    if (then === 'fill-card') router.push('/(app)/master/edit-profile');
  }

  /**
   * «Не хочу пока получать заявки» — это пауза, а не смена роли.
   *
   * Мастер, который просто устал или уехал, уходит в клиенты, потому что не
   * знает про паузу: она лежит в карточке, а он ищет выход там, где «сменить
   * роль». Смена роли решает его задачу худшим способом — раздел мастера
   * пропадает целиком вместе с заказами и статистикой. Пауза убирает из
   * каталога и останавливает заявки, оставляя всё остальное на месте.
   */
  async function handlePauseOrders() {
    setConfirmRole(false);
    if (!session) return;

    setSwitching(true);
    const { error } = await setAcceptsOrders(session.user.id, false);
    setSwitching(false);

    if (error) {
      setRoleError(`Не удалось поставить приём на паузу. ${humanError(error)}`);
      return;
    }
    setRoleDone('Приём заявок остановлен. Снять паузу можно в своей карточке.');
  }

  return (
    <ScrollView contentContainerStyle={[styles.container, wide && styles.containerWide]}>
      <View style={styles.formColumn}>
        <SectionTitle
          title="Аккаунт"
          subtitle="Вход, роль на площадке и оформление. Профиль и мерки — в «Личных данных»."
        />

        {/* ——— четыре карточки ———
            Раньше это были четыре группы строк, разделённых волосяными
            линиями: экран читался одним длинным списком настроек, и «Выйти»
            стояло в нём наравне со сменой темы. Карточки разводят их по
            смыслу, а на широком окне встают по две в ряд и перестают
            тянуться полосой через весь монитор. */}
        <View style={[styles.grid, !wide && styles.gridNarrow]}>
          {/* ——— вход ——— */}
          <View style={[styles.card, !wide && styles.cardNarrow]}>
            <View style={styles.cardHead}>
              <KeyRound size={16} color={P.faint} strokeWidth={1.8} />
              <Text style={styles.cardLabel}>Вход</Text>
            </View>

            {showPassword ? (
              <>
                <AuthField
                  label="Новый пароль"
                  secure
                  placeholder="Минимум 6 символов"
                  autoCapitalize="none"
                  autoCorrect={false}
                  textContentType="newPassword"
                  value={newPassword}
                  onChangeText={setNewPassword}
                  returnKeyType="go"
                  onSubmitEditing={handleChangePassword}
                />
                {errorMsg ? <Text style={styles.errorMsg}>{errorMsg}</Text> : null}
                <View style={styles.pwButtons}>
                  <Pressable
                    style={({ pressed }) => [styles.ghostBtn, pressed && styles.ghostPressed]}
                    onPress={() => {
                      setShowPassword(false);
                      setNewPassword('');
                      setErrorMsg(null);
                    }}
                    disabled={saving}
                  >
                    <Text style={styles.ghostText}>Отмена</Text>
                  </Pressable>
                  <Pressable
                    style={({ pressed }) => [
                      styles.brandBtn,
                      saving && styles.disabled,
                      pressed && styles.brandPressed,
                    ]}
                    onPress={handleChangePassword}
                    disabled={saving}
                  >
                    <Text style={styles.brandText}>{saving ? 'Сохранение…' : 'Сохранить'}</Text>
                  </Pressable>
                </View>
              </>
            ) : (
              <>
                <View style={styles.pairs}>
                  <Pair label="Email" value={session?.user.email ?? '—'} />
                  <Pair label="Дата регистрации" value={joined} />
                </View>
                {done ? <Text style={styles.doneMsg}>Пароль обновлён</Text> : null}
                <Pressable
                  style={({ pressed }) => [styles.ghostBtn, styles.selfStart, pressed && styles.ghostPressed]}
                  onPress={() => setShowPassword(true)}
                >
                  <Text style={styles.ghostText}>Сменить пароль</Text>
                </Pressable>
              </>
            )}
          </View>

          {/* ——— роль ———
              Роль выбиралась один раз при регистрации, и ошибиться было
              необратимо. Стоит рядом со входом — это настройка аккаунта,
              а не опасное действие: ничего не удаляется */}
          <View style={[styles.card, !wide && styles.cardNarrow]}>
            <View style={styles.cardHead}>
              <ShieldCheck size={16} color={P.faint} strokeWidth={1.8} />
              <Text style={styles.cardLabel}>Роль на площадке</Text>
            </View>

            <Text style={styles.cardValue}>
              {isMaster ? 'Мастер — принимаю заказы' : 'Клиент — заказываю пошив'}
            </Text>
            <Text style={styles.cardText}>
              {isMaster
                ? 'Можно переключиться в клиента: карточка и портфолио сохранятся.'
                : 'Прошлые заказы никуда не денутся: вернётесь клиентом, и они снова будут видны.'}
            </Text>

            {roleError ? <Text style={styles.errorMsg}>{roleError}</Text> : null}
            {roleDone ? <Text style={styles.doneMsg}>{roleDone}</Text> : null}

            <Pressable
              style={({ pressed }) => [
                styles.ghostBtn,
                styles.selfStart,
                switching && styles.disabled,
                pressed && styles.ghostPressed,
              ]}
              onPress={handleRolePress}
              disabled={switching}
            >
              <Text style={styles.ghostText}>
                {switching ? 'Меняем…' : isMaster ? 'Стать клиентом' : 'Стать мастером'}
              </Text>
            </Pressable>
          </View>

          {/* ——— оформление ———
              Без подписи-объяснения: кнопки показывают результат сразу */}
          <View style={[styles.card, !wide && styles.cardNarrow]}>
            <View style={styles.cardHead}>
              <SunMoon size={16} color={P.faint} strokeWidth={1.8} />
              <Text style={styles.cardLabel}>Оформление</Text>
            </View>
            <ThemeSwitch />
            <Text style={styles.cardFoot}>Выбор запомнится на этом устройстве.</Text>
          </View>

          {/* ——— выход ——— */}
          <View style={[styles.card, !wide && styles.cardNarrow]}>
            <View style={styles.cardHead}>
              <LogOut size={16} color={P.faint} strokeWidth={1.8} />
              <Text style={styles.cardLabel}>Выход</Text>
            </View>
            <Text style={styles.cardText}>
              Заказы и переписка останутся на месте — войдёте снова, и всё будет как было.
            </Text>
            <Pressable
              style={({ pressed }) => [styles.ghostBtn, styles.fullBtn, pressed && styles.ghostPressed]}
              onPress={signOut}
            >
              <Text style={styles.ghostText}>Выйти</Text>
            </Pressable>
          </View>
        </View>

        {/* ——— удаление ———
            Отдельной карточкой во всю ширину под сеткой: это не рядовой
            пункт настроек, но и не «опасная зона» с красной линией —
            пугать человека там, где он просто уходит, незачем */}
        <View style={styles.deleteCard}>
          <View style={styles.deleteText}>
            <Text style={styles.deleteTitle}>Удалить аккаунт</Text>
            <Text style={styles.deleteHint}>
              Профиль, мерки и уведомления будут удалены без возможности восстановить. Отзывы,
              которые вы оставили, останутся у мастеров без вашего имени.
            </Text>
            {deleteError ? <Text style={styles.errorMsg}>{deleteError}</Text> : null}
          </View>
          <Pressable
            style={({ pressed }) => [
              styles.dangerBtn,
              deleting && styles.disabled,
              pressed && styles.dangerPressed,
            ]}
            onPress={() => setConfirmDelete(true)}
            disabled={deleting}
          >
            <Text style={styles.dangerText}>{deleting ? 'Удаляем…' : 'Удалить аккаунт'}</Text>
          </Pressable>
        </View>

        <ChoiceDialog
          visible={confirmRole}
          title={isMaster ? 'Перейти в клиенты?' : 'Стать мастером?'}
          message={
            isMaster
              ? 'Карточка, работы и отзывы сохранятся — вернётесь мастером, всё будет на месте. Что вам нужно?'
              : 'Прошлые заказы никуда не денутся: вернётесь клиентом, и они снова будут видны. Что вам нужно?'
          }
          choices={
            isMaster
              ? [
                  {
                    label: 'Не хочу пока получать заявки',
                    hint: 'Поставим приём на паузу. Роль останется мастером — заказы, статистика и карточка на месте.',
                    onPress: handlePauseOrders,
                  },
                  {
                    label: 'Я больше не шью на заказ',
                    hint: 'Перейдёте в раздел клиента и сможете сами заказывать пошив. Из каталога вас уберём.',
                    onPress: () => handleSwitchRole(),
                  },
                ]
              : [
                  {
                    label: 'Хочу шить на заказ',
                    hint: 'Перейдёте в раздел мастера и сразу к карточке — без неё клиенты вас не найдут.',
                    onPress: () => handleSwitchRole('fill-card'),
                  },
                  {
                    label: 'Я случайно выбрал не ту роль',
                    hint: 'Просто исправим тип профиля.',
                    onPress: () => handleSwitchRole(),
                  },
                ]
          }
          onCancel={() => setConfirmRole(false)}
        />

        <ConfirmDialog
          visible={confirmDelete}
          title="Удалить аккаунт?"
          message="Это нельзя отменить. Профиль, мерки и история уведомлений будут удалены."
          confirmLabel="Удалить"
          cancelLabel="Отмена"
          destructive
          onConfirm={handleDelete}
          onCancel={() => setConfirmDelete(false)}
        />
    </View>
    </ScrollView>
  );
}

/**
 * Пара «подпись — значение» внутри карточки.
 *
 * Без разделителя снизу: границу держит сама карточка, и линия под каждой
 * парой рисовала бы внутри неё вторую сетку.
 */
function Pair({ label, value }: { label: string; value: string }) {
  const styles = useStyles();

  return (
    <View style={styles.pair}>
      <Text style={styles.pairLabel}>{label}</Text>
      <Text style={styles.pairValue} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  formColumn: { width: '100%' },
  container: {
    width: '100%',
    maxWidth: FormWidth + Space.xl * 2,
    alignSelf: 'center',
    padding: Space.xl,
    paddingBottom: 48,
    backgroundColor: P.bg,
    // Без этого на вебе короткий экран не закрашивает окно до низа:
    // под содержимым остаётся белая полоса от страницы
    minHeight: '100%',
  },
  /**
   * В кабинете колонка прижата влево.
   *
   * Центрированные 688 точек посреди монитора и были той «полоской в пустом
   * поле», из-за которой экран выглядел недоделанным. 900 — ширина, на
   * которой две карточки в ряд остаются читаемыми и не растягиваются.
   */
  containerWide: { maxWidth: 900, alignSelf: 'flex-start', paddingTop: 36, paddingHorizontal: 40 },

  head: { gap: Space.sm, marginBottom: Space.xl },
  pageTitle: { ...T.h1, fontSize: 28 },
  pageSubtitle: { ...T.body, fontSize: 14, lineHeight: 21, color: P.muted, maxWidth: 620 },

  // ——— сетка карточек ———
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.lg },
  gridNarrow: { flexDirection: 'column' },
  cardNarrow: { flexBasis: 'auto', flexGrow: 0, minWidth: 0 },
  /**
   * Две в ряд — половина ширины минус половина промежутка.
   *
   * Важно: `flexBasis` меряет ГЛАВНУЮ ось, а на телефоне сетка становится
   * колонкой — и та же «47%» превращалась в 47% ВЫСОТЫ. Карточки вырастали
   * в пол-экрана каждая, с подписью наверху и пустотой под ней. Поэтому в
   * колонке основа сбрасывается (см. cardNarrow), а не наследуется.
   */
  card: {
    flexBasis: '47%',
    flexGrow: 1,
    minWidth: 260,
    gap: Space.md + 2,
    padding: 22,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
    backgroundColor: P.surface,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: Space.sm + 2 },
  cardLabel: { ...T.label, color: P.faint },
  cardValue: T.title,
  cardText: { ...T.meta, fontSize: 13, lineHeight: 19.5, color: P.muted },
  cardFoot: { ...T.meta, fontSize: 12.5 },

  pairs: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.lg },
  /**
   * Не уже 220 точек: иначе на телефоне почта и дата вставали в два столбца
   * по 160, и адрес обрезался многоточием на середине — «claude-client@tes…».
   * Почту переспрашивать глазами бессмысленно, если её не видно целиком.
   * На широком окне оба по-прежнему стоят рядом.
   */
  pair: { flexBasis: '45%', flexGrow: 1, minWidth: 220, gap: 2 },
  pairLabel: { ...T.meta, fontSize: 12.5 },
  pairValue: { ...T.body, fontSize: 15, fontFamily: FontFamily.medium, color: P.ink },

  // ——— кнопки ———
  selfStart: { alignSelf: 'flex-start' },
  fullBtn: { alignSelf: 'stretch', marginTop: 'auto' },
  ghostBtn: {
    minHeight: 38,
    paddingHorizontal: 18,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ghostPressed: { backgroundColor: P.sand },
  ghostText: { ...T.button, fontSize: 14, color: P.ink },
  brandBtn: {
    minHeight: 38,
    paddingHorizontal: 18,
    borderRadius: Radius.md,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandPressed: { backgroundColor: P.brandPress },
  brandText: { ...T.button, fontSize: 14, color: P.onBrand },
  pwButtons: { flexDirection: 'row', gap: Space.sm + 2 },
  disabled: { opacity: 0.5 },

  errorMsg: { ...T.meta, fontSize: 13, color: P.danger },
  doneMsg: { ...T.meta, fontSize: 13, color: P.success, fontFamily: FontFamily.medium },

  // ——— удаление ———
  deleteCard: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Space.lg,
    marginTop: Space.lg,
    padding: 22,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
    backgroundColor: P.bgSoft,
  },
  deleteText: { flex: 1, minWidth: 240, gap: Space.sm },
  deleteTitle: { ...T.body, fontSize: 15, fontFamily: FontFamily.semibold, color: P.ink },
  deleteHint: { ...T.meta, fontSize: 12.5, lineHeight: 20, color: P.muted, maxWidth: 600 },
  dangerBtn: {
    height: ControlHeight,
    paddingHorizontal: 22,
    borderWidth: 1,
    borderColor: P.danger,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerPressed: { backgroundColor: P.brandTint },
  dangerText: { ...T.button, fontSize: 14, color: P.danger },
}));
