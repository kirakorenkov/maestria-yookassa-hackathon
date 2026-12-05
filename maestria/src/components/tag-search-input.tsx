import { X } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { FontFamily, Radius, Space } from '@/constants/design';
import { searchWithLayoutFallback } from '@/lib/keyboard-layout';
import { makeStyles, useTheme } from '@/features/theme/theme';

interface TagSearchInputProps {
  /** Справочник подсказок */
  options: readonly string[];
  /** Выбранные теги */
  selected: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
}

// Поиск с автодополнением → теги. Мастер печатает, под полем — подсказки из
// справочника; клик превращает подсказку в тег-пилюлю. Если совпадений нет —
// пункт «Добавить «…» как свой вариант». Нормализация (trim + без регистра)
// не даёт плодить дубли «Джинсы»/«джинсы». Один компонент на «что шью» и «кроме».
export function TagSearchInput({ options, selected, onChange, placeholder }: TagSearchInputProps) {
  const styles = useStyles();
  const { P } = useTheme();
  const [query, setQuery] = useState('');
  const q = query.trim();
  const qLower = q.toLowerCase();

  const isSelected = (value: string) => selected.some((s) => s.toLowerCase() === value.toLowerCase());

  // Подсказки: из справочника, ещё не выбранные, подходящие под ввод.
  // Справочник — закрытый список, поэтому при промахе пробуем прочитать ввод в
  // другой раскладке («ldbtn» → «Джинсы»). Сам текст в поле не меняем.
  const { results: suggestions, corrected } = searchWithLayoutFallback(q, (text) => {
    const needle = text.trim().toLowerCase();
    if (!needle) return [];
    return options.filter((o) => o.toLowerCase().includes(needle) && !isSelected(o)).slice(0, 8);
  });

  // Точное совпадение ввода с подсказкой из справочника (без регистра)
  const exactExists = options.some((o) => o.toLowerCase() === qLower);
  // Показать «Добавить свой вариант», когда ввод не совпал со справочником и ещё не выбран
  const showCustom = q.length > 0 && !exactExists && !isSelected(q);

  function addTag(value: string) {
    const v = value.trim();
    if (!v || isSelected(v)) {
      setQuery('');
      return;
    }
    onChange([...selected, v]);
    setQuery('');
  }

  function removeTag(value: string) {
    onChange(selected.filter((s) => s !== value));
  }

  // Enter: если ввод точно совпал с подсказкой — добавляем её, иначе как свой вариант
  function commit() {
    if (!q) return;
    const match = options.find((o) => o.toLowerCase() === qLower);
    addTag(match ?? q);
  }

  return (
    <View style={styles.wrap}>
      {selected.length > 0 && (
        <View style={styles.tags}>
          {selected.map((tag) => (
            // Убирает нажатие по всей плашке, а не только по крестику: крестик
            // был 13 точек, hitSlop в браузере не работает, и попасть в него
            // пальцем получалось через раз. Крестик остаётся знаком того, что
            // нажатие убирает
            <Pressable
              key={tag}
              style={({ pressed }) => [styles.tag, pressed && styles.tagPressed]}
              onPress={() => removeTag(tag)}
              accessibilityRole="button"
              accessibilityLabel={`Убрать «${tag}»`}
            >
              <Text style={styles.tagText}>{tag}</Text>
              <X size={13} color={P.onFill} strokeWidth={2.5} />
            </Pressable>
          ))}
        </View>
      )}

      <TextInput
        style={styles.input}
        value={query}
        onChangeText={setQuery}
        placeholder={placeholder ?? 'Начните вводить…'}
        placeholderTextColor={P.faint}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="done"
        onSubmitEditing={commit}
      />

      {(suggestions.length > 0 || showCustom) && (
        <View style={styles.dropdown}>
          {corrected ? (
            <Text style={styles.correctedNote}>Показаны результаты для «{corrected}»</Text>
          ) : null}
          {suggestions.map((s) => (
            <Pressable
              key={s}
              style={({ pressed }) => [styles.option, pressed && styles.optionPressed]}
              onPress={() => addTag(s)}
            >
              <Text style={styles.optionText}>{s}</Text>
            </Pressable>
          ))}
          {showCustom && (
            <Pressable
              style={({ pressed }) => [styles.option, pressed && styles.optionPressed]}
              onPress={() => addTag(q)}
            >
              <Text style={styles.optionCustom}>Добавить «{q}» как свой вариант</Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  wrap: { gap: Space.sm },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm },
  // Выбранный тег — чёрная пилюля с крестиком (как активный чип в системе)
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm - 2,
    backgroundColor: P.fill,
    borderRadius: Radius.pill,
    paddingLeft: Space.lg - 2,
    paddingRight: Space.md,
    paddingVertical: Space.sm - 1,
  },
  tagPressed: { opacity: 0.75 },
  tagText: { ...T.meta, fontSize: 13.5, color: P.onFill, fontFamily: FontFamily.medium },
  input: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    fontFamily: FontFamily.regular,
    color: P.ink,
  },
  dropdown: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    overflow: 'hidden',
  },
  option: {
    paddingHorizontal: 14,
    paddingVertical: Space.md,
    borderBottomWidth: 1,
    borderBottomColor: P.lineSoft,
  },
  optionPressed: { backgroundColor: P.bgSoft },
  optionText: { ...T.meta, fontSize: 15, color: P.ink },
  optionCustom: { ...T.meta, fontSize: 15, color: P.brandOnTint, fontFamily: FontFamily.medium },
  correctedNote: {
    ...T.meta,
    fontSize: 12,
    color: P.muted,
    paddingHorizontal: 14,
    paddingVertical: Space.sm,
    backgroundColor: P.bgSoft,
  },
}));
