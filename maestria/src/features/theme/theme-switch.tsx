import { Monitor, Moon, Sun } from 'lucide-react-native';
import { Pressable, Text, View } from 'react-native';

import { ControlHeight, FontFamily, Radius, Space } from '@/constants/design';

import { makeStyles, useTheme, useThemePreference, type ThemePreference } from './theme';

/**
 * Выбор оформления: как в системе, светлое, тёмное.
 *
 * Три кнопки в ряд, а не переключатель «вкл/выкл»: у выбора три значения,
 * и «как в системе» — не середина между светлым и тёмным, а отдельный ответ.
 * Свитчем его не выразить, а прятать в список из трёх пунктов — прятать
 * настройку, которую хотят потрогать и сразу увидеть результат.
 *
 * Выбранная кнопка бордовая — это единственное бордовое пятно на экране,
 * и оно же отвечает на вопрос «что сейчас включено».
 */
export function ThemeSwitch() {
  const styles = useStyles();
  const { P } = useTheme();
  const { preference, setPreference } = useThemePreference();

  const options: { value: ThemePreference; label: string; Icon: typeof Sun }[] = [
    { value: 'system', label: 'Как в системе', Icon: Monitor },
    { value: 'light', label: 'Светлая', Icon: Sun },
    { value: 'dark', label: 'Тёмная', Icon: Moon },
  ];

  return (
    <View style={styles.row}>
      {options.map(({ value, label, Icon }) => {
        const active = preference === value;

        return (
          <Pressable
            key={value}
            style={({ pressed }) => [
              styles.option,
              active && styles.optionActive,
              pressed && !active && styles.optionPressed,
            ]}
            onPress={() => setPreference(value)}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}
            accessibilityLabel={label}
          >
            <Icon size={18} color={active ? P.brand : P.muted} strokeWidth={active ? 2.2 : 1.8} />
            <Text style={[styles.label, active && styles.labelActive]} numberOfLines={2}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Порядок перебора по кругу. «Как в системе» первым — это состояние по умолчанию */
const CYCLE: ThemePreference[] = ['system', 'light', 'dark'];

/**
 * Два падежа, а не один список.
 *
 * Подпись читает вслух программа для незрячих, и «включить светлая» она
 * произнесёт ровно так, как написано.
 */
const NOW: Record<ThemePreference, string> = {
  system: 'как в системе',
  light: 'светлая тема',
  dark: 'тёмная тема',
};

const NEXT: Record<ThemePreference, string> = {
  system: 'как в системе',
  light: 'светлую тему',
  dark: 'тёмную тему',
};

/**
 * Тот же выбор, но одним значком — для шапки, где три кнопки не помещаются.
 *
 * Нажатие перебирает три состояния по кругу, а не переключает светлое на
 * тёмное: иначе «как в системе» становится дорогой в один конец — вышел из
 * него и обратно уже не вернёшься. Гостю на витрине возвращаться некуда,
 * своего раздела настроек у него нет.
 *
 * Значок показывает то, что включено сейчас, а не то, что будет дальше.
 * «Что будет дальше» приходится угадывать: солнце — это уже светло или
 * станет светло?
 */
export function ThemeToggleButton() {
  const styles = useStyles();
  const { P } = useTheme();
  const { preference, setPreference } = useThemePreference();

  const Icon = preference === 'system' ? Monitor : preference === 'light' ? Sun : Moon;
  const next = CYCLE[(CYCLE.indexOf(preference) + 1) % CYCLE.length];

  return (
    <Pressable
      style={({ pressed }) => [styles.iconButton, pressed && styles.optionPressed]}
      onPress={() => setPreference(next)}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={`Оформление: ${NOW[preference]}. Нажмите, чтобы включить ${NEXT[next]}`}
    >
      <Icon size={18} color={P.ink} strokeWidth={1.8} />
    </Pressable>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  row: { flexDirection: 'row', gap: Space.sm, paddingVertical: Space.md },
  option: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: Space.md,
    paddingHorizontal: Space.xs,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
  },
  optionActive: { borderColor: P.brand, backgroundColor: P.brandTint },
  optionPressed: { backgroundColor: P.bgSoft },
  label: { ...T.meta, fontSize: 12.5, textAlign: 'center' },
  labelActive: { color: P.brandOnTint, fontFamily: FontFamily.semibold },

  // Ростом с соседние кнопки шапки, но квадратный: значок без подписи
  // в широкой кнопке висел бы в пустоте
  iconButton: {
    width: ControlHeight - 8,
    height: ControlHeight - 8,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
