import { MapPin, X } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, Text, TextInput, View } from 'react-native';

import { ControlHeight, FontFamily, Radius, Space } from '@/constants/design';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { CITIES } from '@/features/masters/constants';
import { searchWithLayoutFallback } from '@/lib/keyboard-layout';

// На вебе TextInput получает браузерную обводку при фокусе — рамку рисуем сами
const webNoOutline = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null;

/**
 * Поле города: печатаешь буквы → подсказки → ВЫБИРАЕШЬ из списка.
 *
 * Свободный ввод не принимается специально: иначе в базе оказывались «Спб» и
 * «спб» рядом с «Санкт-Петербург», и фильтр по городу их не связывал. Поэтому
 * набранный текст — только запрос: он живёт в draft и уходит в onChange лишь
 * когда город выбран. Не выбрал и ушёл из поля — значение остаётся прежним.
 *
 * Ввод в чужой раскладке («vjcrdf») тоже находит город, с пометкой о поправке.
 */
export function CityPicker({
  value,
  onChange,
  placeholder = 'Начните вводить город',
  pin,
}: {
  value: string;
  onChange: (city: string) => void;
  placeholder?: string;
  /**
   * Значок «булавка» слева в поле.
   *
   * По умолчанию его нет и не должно быть: в формах поле города стоит в
   * столбце с именем и телефоном, и одна булавка среди пустых полей — шум.
   * Нужен он там, где поле стоит одно и объясняет само себя, — на знакомстве
   * при регистрации.
   */
  pin?: boolean;
}) {
  const styles = useStyles();
  const { P } = useTheme();
  // null — поле не редактируется, показываем выбранное значение
  const [draft, setDraft] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);

  /**
   * Список закрывается не сразу, а через мгновение после ухода из поля.
   *
   * Нажали мышью по подсказке → поле теряет фокус → и только потом до кнопки
   * доходит нажатие. React Native обрабатывает нажатие отложенно, поэтому
   * закрыть список прямо в onBlur — значит убрать кнопку из-под пальца:
   * нажатие попадает в пустоту, и город остаётся прежним.
   *
   * Ловить порядок событий бесполезно, он разный на вебе и на телефоне.
   * Поэтому просто даём нажатию долететь: две десятых секунды человек
   * не замечает, а выбор успевает случиться.
   */
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function cancelClose() {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }

  useEffect(() => cancelClose, []);

  const text = draft ?? value;
  const q = (draft ?? '').trim().toLowerCase();

  const { results: suggestions, corrected } = searchWithLayoutFallback(q, (s) => {
    const needle = s.trim().toLowerCase();
    if (!needle) return [];
    // точное совпадение (город уже выбран) не показываем как подсказку
    if (CITIES.some((c) => c.toLowerCase() === needle)) return [];
    return CITIES.filter((c) => c.toLowerCase().includes(needle)).slice(0, 6);
  });

  const exact = CITIES.some((c) => c.toLowerCase() === q);
  const showSuggestions = draft !== null && q.length > 0 && suggestions.length > 0;
  const nothingFound = draft !== null && q.length > 0 && !exact && suggestions.length === 0;

  function pick(city: string) {
    cancelClose();
    onChange(city);
    setDraft(null);
  }

  /**
   * Напечатал название целиком — засчитываем, не дожидаясь выбора из списка.
   *
   * Точное совпадение мы намеренно не показываем подсказкой (иначе список
   * висит поверх уже выбранного города). Но из-за этого набранная целиком
   * «Казань» оставалась ничем: нажимать было нечего, а уход из поля сбрасывал
   * черновик — и город молча оставался прежним.
   *
   * Заодно приводим регистр к справочнику: «казань» сохранится как «Казань».
   */
  function handleChange(next: string) {
    setDraft(next);
    const hit = CITIES.find((c) => c.toLowerCase() === next.trim().toLowerCase());
    if (hit && hit !== value) onChange(hit);
  }

  return (
    <View>
      <View style={[styles.field, focused && styles.fieldFocused]}>
        {pin ? <MapPin size={15} color={P.muted} strokeWidth={1.8} style={styles.pin} /> : null}
        <TextInput
          style={[styles.input, webNoOutline]}
          placeholder={placeholder}
          placeholderTextColor={P.faint}
          value={text}
          onChangeText={handleChange}
          onFocus={() => {
            cancelClose();
            setFocused(true);
            setDraft(value); // правим, начиная с текущего города
          }}
          onBlur={() => {
            setFocused(false);
            // Не закрываем список сразу: нажатие по подсказке ещё в пути
            cancelClose();
            closeTimer.current = setTimeout(() => setDraft(null), 200);
          }}
          returnKeyType="done"
          onSubmitEditing={() => {
            if (suggestions.length > 0) pick(suggestions[0]);
          }}
        />
        {value && draft === null ? (
          <Pressable onPress={() => onChange('')} hitSlop={8} style={styles.clear}>
            <X size={15} color={P.muted} strokeWidth={2.5} />
          </Pressable>
        ) : null}
      </View>

      {showSuggestions && (
        <View style={styles.dropdown}>
          {corrected ? (
            <Text style={styles.note}>Показаны результаты для «{corrected}»</Text>
          ) : null}
          {suggestions.map((c) => (
            <Pressable
              key={c}
              style={({ pressed }) => [styles.item, pressed && styles.itemPressed]}
              onPress={() => pick(c)}
            >
              <Text style={styles.itemText}>{c}</Text>
            </Pressable>
          ))}
        </View>
      )}

      {nothingFound && (
        <View style={styles.dropdown}>
          <Text style={styles.note}>Город не найден — выберите из списка</Text>
        </View>
      )}
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  // Поле в рамке, как остальные в формах (см. components/form): выбор
  // города стоит рядом с именем и телефоном, и подчёркнутым он был бы
  // единственным непохожим полем на экране
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: ControlHeight,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    paddingHorizontal: Space.md + 2,
    backgroundColor: P.surface,
  },
  /**
   * Активное поле — чёрная рамка, а не бордовая.
   *
   * Бордо в системе значит «сюда нажать», а фокус — состояние. Ровно так
   * набраны поля входа и регистрации (`features/auth/ui.tsx`), и поле города
   * было единственным, которое при наборе загоралось цветом действия.
   */
  fieldFocused: { borderColor: P.ink },
  pin: { marginRight: Space.sm },
  input: {
    flex: 1,
    // Поле растягиваем на всю высоту рамки. Без этого сам ввод был высотой
    // в строку текста (21 точка), а рамка вокруг — 46–52: нажатие по рамке
    // выше или ниже строки в браузере не ставило курсор, и казалось, что
    // поле не реагирует
    alignSelf: 'stretch',
    /**
     * Ноль, а не «сколько нужно тексту».
     *
     * Вот из-за чего крестик «очистить город» уезжал за край поля. Поле —
     * строка из двух частей: ввод и крестик. Ввод занимает всё свободное
     * место, но по умолчанию он ещё и отказывается становиться уже своего
     * содержимого: «Санкт-Петербург» требовал 205 точек при 192 доступных,
     * и лишнее выдавливало крестик наружу — прямо под полосу прокрутки
     * боковой колонки. Мерил: поле кончалось на 236, а крестик стоял на
     * 240–264, то есть целиком за его пределами.
     *
     * Нулевая наименьшая ширина разрешает вводу сжиматься. Текст при этом
     * не пропадает — он прокручивается внутри поля, как и положено.
     */
    minWidth: 0,
    fontFamily: FontFamily.regular,
    fontSize: 16,
    color: P.ink,
  },
  /**
   * Крестику — своя площадка, а не «сколько осталось».
   *
   * Был просто отступ слева: значок вставал впритык к рамке поля, и рядом с
   * полосой прокрутки боковой колонки читался как обрезанный. Теперь у него
   * фиксированная ширина и центр — он стоит на одном и том же месте
   * независимо от длины названия города, и до рамки остаётся воздух.
   */
  // 36 точек, а не 24: hitSlop в браузере не работает, и попасть в крестик
  // шириной со значок получалось не с первого раза. Отрицательный отступ
  // возвращает крестик к краю рамки, как раньше
  clear: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -Space.sm,
  },
  dropdown: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    marginTop: Space.xs,
    overflow: 'hidden',
    backgroundColor: P.surface,
  },
  note: {
    ...T.meta,
    fontSize: 12,
    color: P.muted,
    paddingHorizontal: Space.lg - 2,
    paddingVertical: Space.sm,
    backgroundColor: P.bgSoft,
  },
  item: {
    paddingHorizontal: Space.lg - 2,
    paddingVertical: Space.md,
    borderBottomWidth: 1,
    borderBottomColor: P.lineSoft,
  },
  itemPressed: { backgroundColor: P.bgSoft },
  itemText: { ...T.meta, color: P.ink, fontSize: 14 },
}));
