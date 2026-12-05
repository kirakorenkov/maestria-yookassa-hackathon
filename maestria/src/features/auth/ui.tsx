import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { ChevronRight, Eye, EyeOff, type LucideIcon } from 'lucide-react-native';
import { forwardRef, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type TextInputProps,
} from 'react-native';

import { BackButton } from '@/components/back-button';
import { ControlHeight, FontFamily, Radius, Space, WideScreen } from '@/constants/design';
import { getShuffledPortfolio, type RecentWork } from '@/features/masters/masters';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { webHit } from '@/lib/press';

// На вебе TextInput получает браузерную чёрную обводку при фокусе — убираем её
// (рамку активного поля рисуем сами). На нативе значение игнорируется.
const webNoOutline = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null;

/**
 * Обёртка экрана входа.
 *
 * На телефоне — узкая колонка по центру: форма во весь экран выглядит дёшево.
 * На широком окне рядом с ней встаёт витрина работ. Причина не в красоте:
 * вход на вебе — первый экран для человека, пришедшего по ссылке, и пустое
 * поле «почта / пароль» посреди белого листа ничего не говорит о том, куда
 * он попал. Четыре фотографии отвечают на это быстрее любого текста.
 */
export function AuthLayout({ children }: { children: React.ReactNode }) {
  const styles = useStyles();
  const { P } = useTheme();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const wide = width >= WideScreen;

  const [works, setWorks] = useState<RecentWork[]>([]);
  useEffect(() => {
    // Только для широкого окна: на телефоне панели нет, и запрос был бы
    // потрачен впустую на самом чувствительном к скорости экране
    if (!wide) return;
    let alive = true;
    // Тоже вперемешку: четыре свежие работы — это почти наверняка четыре
    // работы одного мастера, залитые за один присест
    getShuffledPortfolio(4).then((items) => {
      if (alive) setWorks(items);
    });
    return () => {
      alive = false;
    };
  }, [wide]);

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={[styles.flex, wide && styles.split]}>
        <ScrollView
          contentContainerStyle={[styles.scroll, wide && styles.scrollWide]}
          style={wide ? styles.formPane : undefined}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={[styles.form, wide && styles.formWide]}>
            <View style={styles.brandRow}>
              <Text style={styles.wordmark}>maestria</Text>
              <BackButton size="sm" />
            </View>
            {children}

            {/* Витрина открыта без входа, но узнать об этом было неоткуда:
                человек упирался в форму и уходил. Кнопка вторичная —
                регистрация всё-таки главный путь */}
            <Pressable
              style={({ pressed }) => [styles.guestBtn, pressed && styles.guestPressed]}
              onPress={() => router.push('/(public)/catalog')}
            >
              <Text style={styles.guestText}>Посмотреть каталог без входа</Text>
              <ChevronRight size={16} color={P.faint} strokeWidth={2} />
            </Pressable>
          </View>
        </ScrollView>

        {wide ? (
          <View style={styles.showcase}>
            <View style={styles.showcaseGrid}>
              {works.map((w) => (
                <Image key={w.id} source={{ uri: w.photo_url }} style={styles.showcaseTile} contentFit="cover" />
              ))}
            </View>
            <Text style={styles.showcaseTitle}>Мастера, которые шьют по вашим меркам</Text>
            <Text style={styles.showcaseHint}>
              Заявка, смета и примерка — в одном месте. Переписка и сроки не теряются в мессенджере.
            </Text>
          </View>
        ) : null}
      </View>
    </KeyboardAvoidingView>
  );
}

// Заголовок экрана. По левому краю, не по центру: центр — это «приложение»,
// левый край — редакционная подача. Иконка только там, где сообщает состояние.
export function AuthHeader({
  title,
  subtitle,
  icon: Icon,
}: {
  title: string;
  subtitle?: string;
  icon?: LucideIcon;
}) {
  const styles = useStyles();
  const { P } = useTheme();
  const { width } = useWindowDimensions();

  return (
    <View style={styles.header}>
      {Icon ? <Icon color={P.brand} size={24} strokeWidth={1.8} style={styles.headerIcon} /> : null}
      <Text accessibilityRole="header" style={[styles.title, width < WideScreen && styles.titleNarrow]}>{title}</Text>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
    </View>
  );
}

// Поле ввода. Без иконки слева: она ничего не добавляет, кроме шума —
// подпись над полем и так говорит, что вводить. Глаз у пароля остаётся.
export const AuthField = forwardRef<
  TextInput,
  { label: string; secure?: boolean } & TextInputProps
>(function AuthField({ label, secure, ...inputProps }, ref) {
  const styles = useStyles();
  const { P } = useTheme();
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(true);
  const isSecure = secure ? hidden : false;

  return (
    <View style={styles.fieldWrap}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={[styles.field, focused ? styles.fieldFocused : null]}>
        <TextInput
          ref={ref}
          {...inputProps}
          secureTextEntry={isSecure}
          placeholderTextColor={P.faint}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={[styles.input, webNoOutline]}
        />
        {secure ? (
          /* Кнопка «глаз» — квадрат 40 точек, а не сам значок 18. `hitSlop`
             расширяет зону нажатия только в приложении, в браузере его нет:
             там попасть приходилось ровно в значок, и промах по нему
             ставил курсор в поле вместо того, чтобы показать пароль. */
          <Pressable
            onPress={() => setHidden((v) => !v)}
            hitSlop={10}
            style={styles.eye}
            accessibilityRole="button"
            accessibilityLabel={hidden ? 'Показать пароль' : 'Скрыть пароль'}
          >
            {hidden ? (
              <Eye color={P.faint} size={18} strokeWidth={1.8} />
            ) : (
              <EyeOff color={P.faint} size={18} strokeWidth={1.8} />
            )}
          </Pressable>
        ) : null}
      </View>
    </View>
  );
});

// Главная кнопка — единственное бордовое пятно на экране.
// Плоская: свечение под кнопкой читается как «приложение из 2020-го».
export function PrimaryButton({
  label,
  onPress,
  loading,
  disabled,
}: {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
}) {
  const styles = useStyles();
  const { P } = useTheme();

  return (
    <Pressable
      style={({ pressed }) => [
        styles.primaryBtn,
        pressed && styles.primaryPressed,
        // «Нельзя» и «идёт» — разные состояния: первое гасит кнопку
        // насовсем, второе просто занимает её на пару секунд
        disabled && styles.primaryDisabled,
        loading && styles.primaryBusy,
      ]}
      onPress={onPress}
      disabled={disabled || loading}
    >
      {loading ? (
        <ActivityIndicator color={P.onBrand} />
      ) : (
        <Text style={[styles.primaryText, disabled && styles.primaryTextDisabled]}>{label}</Text>
      )}
    </Pressable>
  );
}

// Вторичная кнопка: та же величина, что главная, но обводкой — равнозначное
// действие рядом с бордовым, без второго бордового пятна на экране.
export function SecondaryButton({ label, onPress }: { label: string; onPress: () => void }) {
  const styles = useStyles();

  return (
    <Pressable
      style={({ pressed }) => [styles.secondaryBtn, pressed && styles.secondaryPressed]}
      onPress={onPress}
    >
      <Text style={styles.secondaryText}>{label}</Text>
    </Pressable>
  );
}

// Текстовая ссылка. Чёрная с подчёркиванием, а не бордовая:
// бордо на экране уже занято кнопкой, второе пятно только рассеет внимание.
export function LinkButton({ label, onPress }: { label: string; onPress: () => void }) {
  const styles = useStyles();

  return (
    <Pressable onPress={onPress} hitSlop={8} style={webHit(8)}>
      <Text style={styles.link}>{label}</Text>
    </Pressable>
  );
}

export function ErrorText({ children }: { children: React.ReactNode }) {
  const styles = useStyles();

  return <Text style={styles.error}>{children}</Text>;
}

// Строка под кнопкой: «Нет аккаунта? Создать»
export function AuthFooter({ children }: { children: React.ReactNode }) {
  const styles = useStyles();

  return <View style={styles.footer}>{children}</View>;
}

export function FooterText({ children }: { children: React.ReactNode }) {
  const styles = useStyles();

  return <Text style={styles.footerText}>{children}</Text>;
}

const useStyles = makeStyles(({ P, T }) => ({
  flex: { flex: 1, backgroundColor: P.bg },
  scroll: { flexGrow: 1, justifyContent: 'center', padding: Space.xl },
  form: { width: '100%', maxWidth: 380, alignSelf: 'center' },

  // ——— две колонки на широком окне ———
  split: { flexDirection: 'row' },
  formPane: { flexGrow: 0, flexShrink: 0, width: 460 },
  scrollWide: { paddingHorizontal: 44, paddingVertical: 48 },
  formWide: { maxWidth: 372 },

  // Панель-витрина: песочная, потому что это не действие и не состояние,
  // а фон. Бордо на экране одно — у кнопки «Войти»
  showcase: {
    flex: 1,
    backgroundColor: P.sand,
    padding: Space.xxl + Space.sm,
    justifyContent: 'center',
    gap: Space.lg,
  },
  showcaseGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.md, maxWidth: 460 },
  // Плитки по две в ряд: доля ширины, а не фиксированный размер — панель
  // тянется от 900 до любой ширины монитора
  showcaseTile: {
    flexBasis: '47%',
    flexGrow: 1,
    aspectRatio: 1,
    borderRadius: Radius.xl,
    backgroundColor: P.lineSoft,
  },
  showcaseTitle: { ...T.h2, maxWidth: 460 },
  showcaseHint: { ...T.meta, fontSize: 13, lineHeight: 20, maxWidth: 460 },

  // Вторичная кнопка под формой
  guestBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    height: ControlHeight + 6,
    marginTop: Space.lg,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
  },
  guestPressed: { backgroundColor: P.bgSoft },
  guestText: { ...T.meta, fontSize: 15, color: P.ink, fontFamily: FontFamily.medium },

  brandRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: Space.xxl },
  wordmark: {
    fontFamily: FontFamily.logo,
    fontSize: 26,
    letterSpacing: -0.9,
    color: P.brandOnTint,
  },

  header: { marginBottom: Space.xl },
  title: { ...T.h1 },
  titleNarrow: { fontSize: 24 },
  subtitle: { ...T.meta, marginTop: Space.xs },
  headerIcon: { marginBottom: Space.md },

  fieldWrap: { marginBottom: Space.lg },
  fieldLabel: { ...T.label, marginBottom: Space.sm },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    height: ControlHeight + 6,
    paddingHorizontal: Space.lg - 2,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
    backgroundColor: P.surface,
  },
  // Активное поле — чёрная рамка. Фокус это состояние, а не действие,
  // поэтому бордо здесь не место.
  fieldFocused: { borderColor: P.ink },
  eye: { width: 40, height: 40, marginRight: -Space.sm, alignItems: 'center', justifyContent: 'center' },
  input: {
    flex: 1,
    // Поле растягиваем на всю высоту рамки. Без этого сам ввод был высотой
    // в строку текста (21 точка), а рамка вокруг — 46–52: нажатие по рамке
    // выше или ниже строки в браузере не ставило курсор, и казалось, что
    // поле не реагирует
    alignSelf: 'stretch',
    fontFamily: FontFamily.regular,
    // 16, а не 15: Safari на iPhone насильно увеличивает страницу, когда
    // кегль поля меньше шестнадцати. Человек тапает в поиск — экран прыгает
    // и остаётся увеличенным, выходить обратно приходится пальцами
    fontSize: 16,
    color: P.ink,
    paddingVertical: 0,
  },

  primaryBtn: {
    backgroundColor: P.brand,
    borderRadius: Radius.md,
    height: ControlHeight + 6,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Space.xs,
  },
  primaryPressed: { backgroundColor: P.brandPress },
  /**
   * Выключенное — заливкой линии, а не прозрачностью: полупрозрачная
   * бордовая кнопка читается как «не дорисовалось», и по ней жмут снова.
   * Занятая работой кнопка — другое дело: она гаснет ненадолго, и там
   * прозрачность честна.
   */
  primaryDisabled: { backgroundColor: P.line },
  primaryTextDisabled: { color: P.faint },
  primaryBusy: { opacity: 0.6 },
  primaryText: { ...T.button, color: P.onBrand },
  secondaryBtn: {
    borderRadius: Radius.md,
    height: ControlHeight + 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: P.line,
    marginTop: Space.sm,
  },
  secondaryPressed: { backgroundColor: P.bgSoft },
  secondaryText: { ...T.button, color: P.ink },

  link: {
    fontFamily: FontFamily.semibold,
    fontSize: 14,
    color: P.ink,
    textDecorationLine: 'underline',
    paddingVertical: Space.sm,
  },
  error: { ...T.meta, color: P.danger, marginBottom: Space.sm },

  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: Space.xl,
  },
  footerText: T.meta,
}));
