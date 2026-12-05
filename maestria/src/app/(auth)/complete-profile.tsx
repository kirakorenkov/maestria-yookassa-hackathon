import { Image } from 'expo-image';
import { Check, ChevronRight, Scissors, Shirt } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';

import { ActionButton } from '@/components/action-button';
import { BackButton } from '@/components/back-button';
import { CityPicker } from '@/components/city-picker';
import { NoticeDialog, useNotice } from '@/components/notice-dialog';
import {
  ControlHeight,
  FontFamily,
  Radius,
  Space,
  WideScreen,
} from '@/constants/design';
import { useAuth } from '@/features/auth/auth-context';
import { getShuffledPortfolio, type RecentWork } from '@/features/masters/masters';
import { createProfile } from '@/features/profile/profile';
import { type UserRole } from '@/features/profile/types';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { humanError } from '@/lib/errors';

// На вебе TextInput получает браузерную обводку при фокусе — рамку рисуем сами
const webNoOutline = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null;

/** Два города запуска — ими закрывается больше половины вводов. */
const QUICK_CITIES = ['Москва', 'Санкт-Петербург'];

/**
 * Знакомство после регистрации.
 *
 * Первый экран продукта, и до сих пор он был служебной формой: колонка в
 * верхней трети пустого листа, четыре одинаковые подписи и чёрная кнопка.
 * Человек только что отдал нам почту и пароль и не увидел взамен ничего,
 * что говорило бы, куда он попал.
 *
 * Теперь экран отвечает на это раскладкой, а не текстом. На мониторе — две
 * половины: слева кто мы (название, работа мастера с площадки, одна фраза),
 * справа три вопроса. Пустая половина страницы стала работать на первое
 * впечатление вместо того, чтобы выглядеть недогруженной.
 *
 * На телефоне двух половин нет и быть не может, поэтому роль вынесена
 * отдельным шагом: это не поле анкеты, а развилка, после которой приложение
 * становится другим. Тап по строке роли сразу ведёт дальше — кнопки на первом
 * шаге нет вовсе.
 */
export default function CompleteProfileScreen() {
  const { session, refreshProfile } = useAuth();
  const { width } = useWindowDimensions();
  const wide = width >= WideScreen;

  const [role, setRole] = useState<UserRole | null>(null);
  const [fullName, setFullName] = useState('');
  const [city, setCity] = useState('');
  const [loading, setLoading] = useState(false);
  const { notice, show, hide } = useNotice();

  /**
   * Шаг телефонной раскладки. Живёт здесь, а не внутри неё, чтобы поворот
   * экрана или смена ширины окна не сбрасывали выбор на первый шаг.
   */
  const [step, setStep] = useState<1 | 2>(1);

  // Чего не хватает, чтобы нажать. Порядок — как на экране сверху вниз:
  // человеку показываем ближайшую незаполненную вещь, а не все сразу
  const missing = !role
    ? 'Выберите, зачем вы здесь'
    : !fullName.trim()
      ? 'Введите имя'
      : !city.trim()
        ? 'Выберите город из списка'
        : null;

  async function handleSubmit() {
    // Enter в поле доводит сюда даже с незаполненной формой: кнопка в этот
    // момент выключена, и молчать в ответ на Enter — значит выглядеть сломанным
    if (missing) return show(missing);
    if (!session) return show('Сессия истекла', 'Войдите заново');

    setLoading(true);
    const { error } = await createProfile(session.user.id, role!, fullName.trim(), city.trim());

    if (error) {
      setLoading(false);
      show('Не получилось', humanError(error));
      return;
    }

    // профиль создан → перечитываем его, корневой layout сам перенаправит в приложение
    await refreshProfile();
    setLoading(false);
  }

  const form = {
    role,
    setRole,
    fullName,
    setFullName,
    city,
    setCity,
    loading,
    missing,
    onSubmit: handleSubmit,
  };

  return (
    <>
      {wide ? (
        <WideOnboarding {...form} />
      ) : (
        <PhoneOnboarding
          {...form}
          step={step}
          toStep={setStep}
          pickRole={(r) => {
            setRole(r);
            setStep(2);
          }}
        />
      )}
      <NoticeDialog notice={notice} onClose={hide} />
    </>
  );
}

interface FormProps {
  role: UserRole | null;
  setRole: (r: UserRole) => void;
  fullName: string;
  setFullName: (v: string) => void;
  city: string;
  setCity: (v: string) => void;
  loading: boolean;
  missing: string | null;
  onSubmit: () => void;
}

/* ─────────────────────────  веб: две половины  ───────────────────────── */

function WideOnboarding({
  role,
  setRole,
  fullName,
  setFullName,
  city,
  setCity,
  loading,
  missing,
  onSubmit,
}: FormProps) {
  const styles = useStyles();

  return (
    <View style={styles.split}>
      <ShowcasePane />

      {/* Форма прокручивается отдельно от левой половины: на невысоком окне
          прижатая к центру колонка иначе обрезалась бы сверху и снизу */}
      <ScrollView
        style={styles.formPane}
        contentContainerStyle={styles.formScroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.formCol}>
          <Text style={styles.title}>Давайте познакомимся</Text>
          <Text style={styles.subtitle}>
            Полминуты — и дальше вы увидите только то, что нужно вам.
          </Text>

          <Text style={[styles.label, styles.labelFirst]}>Зачем вы здесь</Text>
          <View style={styles.roleRow}>
            <RoleTile
              selected={role === 'client'}
              onPress={() => setRole('client')}
              icon={Shirt}
              title="Заказать пошив"
              description="Я клиент: ищу мастера под свою задачу"
            />
            <RoleTile
              selected={role === 'master'}
              onPress={() => setRole('master')}
              icon={Scissors}
              title="Принимать заказы"
              description="Я мастер: портная, швея, дизайнер"
            />
          </View>

          <Text style={styles.label}>Как вас зовут</Text>
          <NameField value={fullName} onChange={setFullName} onSubmit={onSubmit} />

          <Text style={styles.label}>Город</Text>
          <CityPicker
            value={city}
            onChange={setCity}
            placeholder="Начните вводить, например Москва"
            pin
          />

          <ActionButton
            label="Продолжить"
            onPress={onSubmit}
            busy={loading}
            busyLabel="Сохраняем…"
            disabled={!!missing}
            disabledNote={missing ?? undefined}
            style={styles.submit}
          />
          {/* Строка про смену роли снимает страх выбрать неправильно. Когда
              кнопка выключена, её место занимает объяснение — две подписи
              подряд под кнопкой слиплись бы в абзац */}
          {missing ? null : (
            <Text style={styles.hint}>Роль можно поменять позже — в настройках профиля</Text>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

/**
 * Левая половина: кто мы.
 *
 * Фотография — настоящая работа мастера с площадки, с подписью «кто сшил».
 * Тогда экран не украшен, а доказывает: у людей здесь получается вот так.
 *
 * Два условия, без которых приём вредит. Снимок выбирается один раз за
 * показ экрана, а не на каждый ввод буквы, — иначе фон мигает под руками.
 * И он должен быть уже загружен к моменту показа: картинка, проявляющаяся
 * через секунду, портит именно первое впечатление. Поэтому сначала
 * `Image.prefetch`, и только потом снимок попадает в состояние.
 */
function ShowcasePane() {
  const styles = useStyles();
  const [work, setWork] = useState<RecentWork | null>(null);

  // Спрашиваем ровно один раз за жизнь экрана: сузили окно, расширили
  // обратно — снимок тот же самый
  const asked = useRef(false);

  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    let alive = true;

    getShuffledPortfolio(1)
      .then(async (items) => {
        const item = items[0];
        if (!item?.photo_url) return;
        // Ждём загрузки — место под снимок уже занято, поэтому вёрстка
        // от появления картинки не дёргается
        await Image.prefetch(item.photo_url).catch(() => {});
        if (alive) setWork(item);
      })
      .catch(() => {
        // Работ нет или сеть молчит — половина остаётся текстовой
      });

    return () => {
      alive = false;
    };
  }, []);

  const author = work?.profiles;
  const caption = [work?.title?.trim(), [author?.full_name, author?.city].filter(Boolean).join(', ')]
    .filter(Boolean)
    .join(' · ');

  return (
    <View style={styles.pane}>
      <Text style={styles.wordmark}>maestria</Text>

      <View style={styles.paneSlot}>
        {work ? (
          <Image
            source={{ uri: work.photo_url }}
            style={styles.paneImage}
            contentFit="cover"
            priority="high"
            transition={200}
            cachePolicy="memory-disk"
          />
        ) : null}

        {work && caption ? (
          <View style={styles.caption}>
            <View style={styles.captionAvatar}>
              {author?.avatar_url ? (
                <Image
                  source={{ uri: author.avatar_url }}
                  style={styles.captionAvatarImage}
                  contentFit="cover"
                />
              ) : (
                <Text style={styles.captionInitial}>
                  {author?.full_name?.[0]?.toUpperCase() ?? '·'}
                </Text>
              )}
            </View>
            <Text style={styles.captionText} numberOfLines={1}>
              {caption}
            </Text>
          </View>
        ) : null}
      </View>

      <Text style={styles.paneTitle}>Одежда, сшитая{'\n'}на вас одного</Text>
      <Text style={styles.paneText}>
        Портные, швеи и дизайнеры — и люди, которые у них шьют. Мы просто знакомим.
      </Text>
    </View>
  );
}

/* ─────────────────────  телефон: роль отдельным шагом  ───────────────────── */

function PhoneOnboarding({
  role,
  fullName,
  setFullName,
  city,
  setCity,
  loading,
  missing,
  onSubmit,
  step,
  toStep,
  pickRole,
}: FormProps & {
  step: 1 | 2;
  toStep: (s: 1 | 2) => void;
  pickRole: (r: UserRole) => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();

  if (step === 1)
    return (
      <View style={styles.phone}>
        <View style={styles.hero}>
          <Text style={styles.heroWordmark}>maestria</Text>
          <View>
            <Text style={styles.heroTitle}>Одежда, сшитая{'\n'}на вас одного</Text>
            <Text style={styles.heroText}>Мастера и те, кто у них шьёт</Text>
          </View>
        </View>

        <View style={styles.phoneBody}>
          <Text style={styles.stepTitle}>Зачем вы здесь?</Text>
          <Text style={styles.stepText}>
            Дальше покажем только то, что нужно вам. Поменять можно в любой момент.
          </Text>

          <View style={styles.roleList}>
            <RoleLine
              icon={Shirt}
              title="Заказать пошив"
              description="Я клиент: ищу мастера под свою задачу"
              onPress={() => pickRole('client')}
            />
            <RoleLine
              icon={Scissors}
              title="Принимать заказы"
              description="Я мастер: портная, швея, дизайнер"
              onPress={() => pickRole('master')}
            />
          </View>

          <Text style={styles.stepCounter}>Шаг 1 из 2</Text>
        </View>
      </View>
    );

  const RoleIcon = role === 'master' ? Scissors : Shirt;

  return (
    <KeyboardAvoidingView
      style={styles.phone}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={styles.stepHead}>
        <BackButton onBack={() => toStep(1)} label="Назад к выбору роли" />
        <Text style={styles.stepNumber}>Шаг 2 из 2</Text>
      </View>
      {/* Полоса из двух долей: обе пройдены — второй шаг последний */}
      <View style={styles.progress}>
        <View style={styles.progressPart} />
        <View style={styles.progressPart} />
      </View>

      <ScrollView
        contentContainerStyle={styles.phoneScroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.stepTitle}>Как вас зовут?</Text>

        {/* Выбранная роль чипом: видно, что выбрал, и можно вернуться */}
        <Pressable style={styles.roleChip} onPress={() => toStep(1)}>
          <RoleIcon size={13} color={P.muted} strokeWidth={1.8} />
          <Text style={styles.roleChipText}>
            {role === 'master' ? 'Принимаю заказы' : 'Заказываю пошив'}
          </Text>
          <Text style={styles.roleChipAction}>Изменить</Text>
        </Pressable>

        <Text style={[styles.label, styles.labelFirst]}>Имя</Text>
        <NameField value={fullName} onChange={setFullName} onSubmit={onSubmit} />
        <Text style={styles.fieldHint}>Так вас увидят мастера. Фамилия не нужна</Text>

        <Text style={styles.label}>Город</Text>
        <CityPicker value={city} onChange={setCity} placeholder="Начните вводить" pin />
        <View style={styles.cityChips}>
          {QUICK_CITIES.map((c) => (
            <Pressable
              key={c}
              style={({ pressed }) => [
                styles.cityChip,
                city === c && styles.cityChipOn,
                pressed && styles.cityChipPressed,
              ]}
              onPress={() => setCity(c)}
            >
              <Text style={[styles.cityChipText, city === c && styles.cityChipTextOn]}>{c}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={styles.fieldHint}>
          Нужен, чтобы показывать мастеров, до которых можно доехать на примерку
        </Text>
      </ScrollView>

      {/* Кнопка полосой внизу, а не в потоке: на телефоне она должна быть
          под пальцем, а не уезжать за край вместе с подсказками */}
      <View style={styles.phoneFooter}>
        <ActionButton
          label="Готово"
          onPress={onSubmit}
          busy={loading}
          busyLabel="Сохраняем…"
          disabled={!!missing}
          disabledNote={missing ?? undefined}
        />
      </View>
    </KeyboardAvoidingView>
  );
}

/* ─────────────────────────────  части  ───────────────────────────── */

function NameField({
  value,
  onChange,
  onSubmit,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();
  const [focused, setFocused] = useState(false);

  return (
    <TextInput
      style={[styles.input, focused && styles.inputFocused, webNoOutline]}
      placeholder="Ваше имя"
      placeholderTextColor={P.faint}
      value={value}
      onChangeText={onChange}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      autoComplete="name"
      returnKeyType="done"
      onSubmitEditing={onSubmit}
    />
  );
}

/**
 * Карточка роли на мониторе.
 *
 * Выбранная — контур и галочка, без заливки. Залитая чёрным карточка весила
 * вдвое больше всего остального экрана, а невыбранная рядом с ней читалась
 * как выключенная: человек выбирал не из двух, а из одной.
 */
function RoleTile({
  selected,
  onPress,
  icon: Icon,
  title,
  description,
}: {
  selected: boolean;
  onPress: () => void;
  icon: typeof Shirt;
  title: string;
  description: string;
}) {
  const styles = useStyles();
  const { P } = useTheme();

  return (
    <Pressable
      style={({ pressed }) => [
        styles.roleTile,
        selected && styles.roleTileOn,
        pressed && !selected && styles.roleTilePressed,
      ]}
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
    >
      {/* Рамка выбранной — отдельным кольцом поверх, а не толщиной самой
          карточки. Коробка от выбора не меняется вовсе, поэтому соседняя
          карточка не может ни сдвинуться, ни изменить высоту: играть
          паддингами против толщины рамки бесполезно — на дробном масштабе
          экрана точка рамки перестаёт быть точкой, и компенсация не сходится */}
      {selected ? <View style={styles.roleRing} pointerEvents="none" /> : null}

      {selected ? (
        <View style={styles.roleCheck}>
          <Check size={11} color={P.bg} strokeWidth={3} />
        </View>
      ) : null}
      <Icon size={19} color={selected ? P.ink : P.muted} strokeWidth={1.8} />
      <Text style={styles.roleTitle}>{title}</Text>
      <Text style={styles.roleDesc}>{description}</Text>
    </Pressable>
  );
}

/** Строка роли на телефоне: тап по ней и есть выбор — кнопки на шаге нет. */
function RoleLine({
  icon: Icon,
  title,
  description,
  onPress,
}: {
  icon: typeof Shirt;
  title: string;
  description: string;
  onPress: () => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();

  return (
    <Pressable
      style={({ pressed }) => [styles.roleLine, pressed && styles.roleLinePressed]}
      onPress={onPress}
      accessibilityRole="button"
    >
      <View style={styles.roleBadge}>
        <Icon size={20} color={P.ink} strokeWidth={1.8} />
      </View>
      <View style={styles.roleLineText}>
        <Text style={styles.roleLineTitle}>{title}</Text>
        <Text style={styles.roleLineDesc}>{description}</Text>
      </View>
      <ChevronRight size={18} color={P.faint} strokeWidth={2} />
    </Pressable>
  );
}

/* ─────────────────────────────  стили  ───────────────────────────── */

const useStyles = makeStyles(({ P, T, scheme }) => {
  const dark = scheme === 'dark';

  /**
   * Тёмная половина в тёмной теме — `surface` с границей, а не `ink`.
   *
   * На фоне #161311 чёрная панель сливается со страницей, и раскладка из
   * двух половин пропадает вовсе: остаётся форма, съехавшая вправо.
   */
  const paneBg = dark ? P.surface : P.ink;
  const paneInk = dark ? P.ink : P.sand;
  const paneMuted = dark ? P.muted : 'rgba(246,242,234,0.62)';

  return {
    /* ——— веб ——— */
    split: { flex: 1, flexDirection: 'row', backgroundColor: P.bg },

    pane: {
      width: 440,
      flexGrow: 0,
      flexShrink: 0,
      backgroundColor: paneBg,
      borderRightWidth: dark ? 1 : 0,
      borderRightColor: P.line,
      paddingVertical: 36,
      paddingHorizontal: 40,
    },
    wordmark: { fontFamily: FontFamily.logo, fontSize: 26, letterSpacing: -0.9, color: paneInk },
    // Место под снимок занято сразу — картинка приезжает в готовую рамку,
    // и вёрстка не прыгает у человека на глазах
    paneSlot: {
      flex: 1,
      minHeight: 0,
      marginVertical: Space.xl,
      borderRadius: Radius.lg,
      overflow: 'hidden',
      backgroundColor: dark ? P.bgSoft : 'rgba(255,255,255,0.06)',
    },
    paneImage: { width: '100%', height: '100%' },
    caption: {
      position: 'absolute',
      left: Space.md,
      bottom: Space.md,
      maxWidth: '90%',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      borderRadius: Radius.pill,
      paddingVertical: 5,
      paddingLeft: 6,
      paddingRight: 11,
      backgroundColor: dark ? 'rgba(20,18,16,0.72)' : 'rgba(20,18,16,0.62)',
    },
    captionAvatar: {
      width: 18,
      height: 18,
      borderRadius: 9,
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: dark ? P.shareSupplies : '#EDE7E0',
    },
    captionAvatarImage: { width: 18, height: 18 },
    captionInitial: { fontFamily: FontFamily.semibold, fontSize: 9, color: dark ? P.ink2 : P.muted },
    captionText: { fontFamily: FontFamily.regular, fontSize: 11.5, color: paneInk, flexShrink: 1 },
    paneTitle: {
      fontFamily: FontFamily.semibold,
      fontSize: 26,
      lineHeight: 32,
      letterSpacing: -0.6,
      color: paneInk,
    },
    paneText: {
      fontFamily: FontFamily.regular,
      fontSize: 14,
      lineHeight: 21,
      color: paneMuted,
      marginTop: Space.sm + 2,
      maxWidth: 300,
    },

    formPane: { flex: 1, minWidth: 0 },
    formScroll: {
      flexGrow: 1,
      justifyContent: 'center',
      alignItems: 'center',
      paddingVertical: 36,
      paddingHorizontal: 56,
    },
    formCol: { width: '100%', maxWidth: 396 },

    title: { fontFamily: FontFamily.semibold, fontSize: 30, letterSpacing: -0.9, color: P.ink },
    subtitle: { ...T.body, marginTop: Space.sm, color: P.muted },

    /* ——— общее для обеих раскладок ——— */
    label: { ...T.label, marginTop: Space.lg, marginBottom: Space.sm },
    labelFirst: { marginTop: Space.xl + Space.xs },

    input: {
      height: ControlHeight,
      borderWidth: 1,
      borderColor: P.line,
      borderRadius: Radius.md,
      backgroundColor: P.surface,
      paddingHorizontal: Space.md + 2,
      paddingVertical: 0,
      fontFamily: FontFamily.regular,
      // 16, а не 15: Safari на iPhone увеличивает страницу, когда кегль
      // поля меньше шестнадцати, и обратно сам уже не возвращает
      fontSize: 16,
      color: P.ink,
    },
    inputFocused: { borderColor: P.ink },

    submit: { marginTop: Space.xxl },
    hint: {
      ...T.meta,
      fontSize: 12,
      color: P.faint,
      textAlign: 'center',
      marginTop: Space.sm + 2,
    },

    /* ——— карточки роли (веб) ——— */
    roleRow: { flexDirection: 'row', gap: Space.sm + 2 },
    roleTile: {
      flex: 1,
      minWidth: 0,
      borderRadius: Radius.xl,
      borderWidth: 1,
      borderColor: P.line,
      paddingVertical: Space.lg,
      paddingHorizontal: Space.lg - 1,
      backgroundColor: dark ? P.bgSoft : 'transparent',
    },
    roleTileOn: { borderColor: P.ink, backgroundColor: dark ? P.surface : P.bg },
    roleTilePressed: { backgroundColor: P.bgSoft },
    // Кольцо ложится ровно поверх собственной рамки карточки и на точку
    // наружу — получается обещанные макетом 2 точки, но вне потока
    roleRing: {
      position: 'absolute',
      top: -1,
      left: -1,
      right: -1,
      bottom: -1,
      borderRadius: Radius.xl + 1,
      borderWidth: 2,
      borderColor: P.ink,
    },
    // Кружок с галочкой — `ink`, а не `fill`: в тёмной теме `fill`
    // серо-коричневый и для отметки выбора слаб
    roleCheck: {
      position: 'absolute',
      top: 11,
      right: 11,
      width: 18,
      height: 18,
      borderRadius: 9,
      backgroundColor: P.ink,
      alignItems: 'center',
      justifyContent: 'center',
    },
    roleTitle: {
      fontFamily: FontFamily.semibold,
      fontSize: 15,
      color: P.ink,
      marginTop: 11,
    },
    roleDesc: { fontFamily: FontFamily.regular, fontSize: 12.5, lineHeight: 17, color: P.muted, marginTop: 3 },

    /* ——— телефон ——— */
    phone: { flex: 1, backgroundColor: P.bg },
    hero: {
      height: 186,
      backgroundColor: paneBg,
      borderBottomWidth: dark ? 1 : 0,
      borderBottomColor: P.line,
      paddingVertical: Space.xl - 4,
      paddingHorizontal: Space.xl - 2,
      justifyContent: 'space-between',
    },
    heroWordmark: { fontFamily: FontFamily.logo, fontSize: 22, letterSpacing: -0.8, color: paneInk },
    heroTitle: {
      fontFamily: FontFamily.semibold,
      fontSize: 22,
      lineHeight: 28,
      letterSpacing: -0.5,
      color: paneInk,
    },
    heroText: {
      fontFamily: FontFamily.regular,
      fontSize: 13,
      lineHeight: 18,
      color: dark ? P.muted : 'rgba(246,242,234,0.6)',
      marginTop: Space.sm,
    },

    phoneBody: { flex: 1, paddingTop: Space.xl - 2, paddingHorizontal: Space.lg },
    stepTitle: { ...T.h2, fontSize: 22, letterSpacing: -0.5 },
    stepText: {
      ...T.meta,
      fontSize: 13.5,
      lineHeight: 19,
      marginTop: Space.xs + 2,
    },
    stepCounter: {
      ...T.meta,
      fontSize: 12,
      color: P.faint,
      textAlign: 'center',
      marginTop: 'auto',
      paddingBottom: Space.xl - 2,
    },

    roleList: { gap: Space.sm + 2, marginTop: Space.xl - 4 },
    roleLine: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.md + 2,
      borderWidth: 1,
      borderColor: P.line,
      borderRadius: Radius.xl,
      padding: Space.lg,
      backgroundColor: P.surface,
    },
    roleLinePressed: { backgroundColor: P.bgSoft },
    roleBadge: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: P.sand,
      alignItems: 'center',
      justifyContent: 'center',
    },
    roleLineText: { flex: 1, minWidth: 0 },
    roleLineTitle: { fontFamily: FontFamily.semibold, fontSize: 16, color: P.ink },
    roleLineDesc: { ...T.meta, lineHeight: 18, marginTop: 2 },

    stepHead: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm + 2,
      paddingTop: Space.sm,
      paddingBottom: Space.md,
      paddingHorizontal: Space.lg,
    },
    stepNumber: { ...T.number, fontSize: 12.5, color: P.faint },
    progress: { flexDirection: 'row', height: 3 },
    progressPart: { flex: 1, backgroundColor: P.fill },

    phoneScroll: { paddingVertical: Space.xl - 2, paddingHorizontal: Space.lg },
    roleChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      alignSelf: 'flex-start',
      marginTop: Space.sm + 2,
      borderWidth: 1,
      borderColor: P.line,
      borderRadius: Radius.pill,
      paddingVertical: 5,
      paddingLeft: Space.sm,
      paddingRight: Space.md,
    },
    roleChipText: { fontFamily: FontFamily.regular, fontSize: 12.5, color: P.ink2 },
    // Единственное место, где бордо здесь уместно: это ссылка-действие
    roleChipAction: { fontFamily: FontFamily.medium, fontSize: 12.5, color: P.brand },

    fieldHint: { ...T.meta, fontSize: 12, lineHeight: 17, color: P.faint, marginTop: Space.xs + 2 },

    cityChips: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm, marginTop: Space.sm + 2 },
    cityChip: {
      borderWidth: 1,
      borderColor: P.line,
      borderRadius: Radius.pill,
      paddingVertical: 7,
      paddingHorizontal: 13,
    },
    // Выбранный чип — заливка `fill`, а не бордо: это состояние
    cityChipOn: { backgroundColor: P.fill, borderColor: P.fill },
    cityChipPressed: { backgroundColor: P.bgSoft },
    cityChipText: { fontFamily: FontFamily.regular, fontSize: 13, color: P.ink2 },
    cityChipTextOn: { color: P.onFill },

    phoneFooter: {
      paddingTop: Space.md,
      paddingBottom: Space.xl - 4,
      paddingHorizontal: Space.lg,
    },
  };
});
