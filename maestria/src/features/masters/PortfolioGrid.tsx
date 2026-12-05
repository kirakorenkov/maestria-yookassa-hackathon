import { Heart } from 'lucide-react-native';
import { useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { FontFamily, Radius, Space } from '@/constants/design';
import { measureOrigin, type PhotoOrigin } from '@/components/photo-viewer';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { ThumbImage } from '@/components/thumb-image';
import { stopPress } from '@/lib/press';

import { type PortfolioItem } from './types';
import { useFavoriteWorks } from './use-favorite-works';

/**
 * Все работы мастера сеткой.
 *
 * Лента в карточке отвечает на вопрос «как он шьёт» — для этого хватает
 * десятка работ, показанных крупно. Сетка отвечает на другой: «а есть ли у
 * него то, что нужно мне». Тут важно не разглядеть шов, а быстро окинуть
 * взглядом всё и зацепиться, поэтому плитки мелкие и их много сразу.
 *
 * Фильтр по тегам — не украшение: у мастера с полусотней работ он
 * единственный способ найти «свадебные платья», не пролистывая всё.
 */
export function PortfolioGrid({
  items,
  onOpen,
}: {
  items: PortfolioItem[] | null;
  /**
   * Открыть работу. Вторым доводом — место плитки на экране: из него
   * фотография и вырастает, чтобы связь между плиткой и большим снимком
   * была видна, а не додумана.
   */
  onOpen: (work: PortfolioItem, from?: PhotoOrigin | null) => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();
  const { canMark, ids, toggle } = useFavoriteWorks();
  const [tag, setTag] = useState<string | null>(null);
  // Меряем по нажатию: сетка прокручивается, и координаты, снятые при
  // отрисовке, к моменту нажатия сдвинуты ровно на величину прокрутки
  const tiles = useRef<Record<string, View | null>>({});

  const open = (item: PortfolioItem) =>
    measureOrigin(tiles.current[item.id], (at) => onOpen(item, at));

  const tags = useMemo(() => {
    const all = new Set<string>();
    for (const item of items ?? []) for (const t of item.tags) all.add(t);
    return [...all].sort((a, b) => a.localeCompare(b, 'ru'));
  }, [items]);

  if (!items || items.length === 0) return null;

  const visible = tag ? items.filter((i) => i.tags.includes(tag)) : items;

  return (
    <View style={styles.wrap}>
      {tags.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tagRow}>
          <TagChip label="Все" active={tag === null} onPress={() => setTag(null)} />
          {tags.map((t) => (
            <TagChip key={t} label={t} active={tag === t} onPress={() => setTag(t)} />
          ))}
        </ScrollView>
      ) : null}

      {/* Обычный View с переносом, а не FlatList: список уже весь в памяти,
          а вложенные списки с прокруткой внутри страницы ведут себя плохо —
          перехватывают жест и ломают прокрутку самой страницы */}
      <View style={styles.grid}>
        {visible.map((item) => (
          <Pressable
            key={item.id}
            ref={(node) => {
              tiles.current[item.id] = node;
            }}
            style={({ pressed }) => [styles.tile, pressed && styles.tilePressed]}
            onPress={() => open(item)}
            accessibilityRole="button"
            accessibilityLabel={item.title || 'Работа мастера'}
          >
            <ThumbImage
              url={item.photo_url}
              style={styles.photo}
              alt={item.title || 'Работа мастера'}
            />

            {/* Сердечко поверх фотографии, а не под ней: подпись есть не у
                каждой работы, и кнопка прыгала бы по плиткам. `stopPress`
                обязателен — без него нажатие проваливается на саму плитку и
                вместе с отметкой открывается фото на весь экран. */}
            {canMark ? (
              <Pressable
                style={({ pressed }) => [styles.mark, pressed && styles.markPressed]}
                onPress={(e) => {
                  stopPress(e);
                  toggle(item.id);
                }}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={ids.has(item.id) ? 'Убрать из избранного' : 'Отложить вещь'}
              >
                <Heart
                  size={16}
                  color={ids.has(item.id) ? P.brand : P.ink}
                  fill={ids.has(item.id) ? P.brand : 'transparent'}
                  strokeWidth={1.9}
                />
              </Pressable>
            ) : null}

            {item.title ? (
              <Text style={styles.title} numberOfLines={1}>
                {item.title}
              </Text>
            ) : null}
          </Pressable>
        ))}
      </View>

      {visible.length === 0 ? <Text style={styles.empty}>Нет работ с этим тегом</Text> : null}
    </View>
  );
}

function TagChip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const styles = useStyles();

  return (
    <Pressable style={[styles.tagChip, active && styles.tagChipActive]} onPress={onPress}>
      <Text style={[styles.tagText, active && styles.tagTextActive]}>{label}</Text>
    </Pressable>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  wrap: { marginTop: Space.lg, gap: Space.md },

  tagRow: { flexDirection: 'row', gap: Space.sm, paddingVertical: Space.xs },
  tagChip: {
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm - 2,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: P.line,
  },
  tagChipActive: { backgroundColor: P.fill, borderColor: P.fill },
  tagText: { ...T.meta, fontSize: 13 },
  tagTextActive: { color: P.onFill, fontFamily: FontFamily.medium },

  // Ширина плитки в процентах, а отступ числом: проценты в gap React Native
  // не понимает. 31% × 3 + два отступа по 8 укладываются и в узкую колонку
  // телефона, и в широкую колонку карточки на мониторе
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm },
  tile: { width: '31%', gap: Space.xs },
  tilePressed: { opacity: 0.7 },
  /**
   * Кружок поверх угла фотографии.
   *
   * Подложка непрозрачная: на светлом кадре (белое платье, снег) сердечко
   * без неё пропадает совсем, а полупрозрачная даёт грязь на пёстром фоне.
   */
  mark: {
    position: 'absolute',
    top: Space.xs + 2,
    right: Space.xs + 2,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: P.bg,
    borderWidth: 1,
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  markPressed: { opacity: 0.6 },
  // 3:4 — вертикальный кадр: одежду снимают в рост, квадрат режет её сверху и снизу
  photo: { width: '100%', aspectRatio: 3 / 4, borderRadius: Radius.md, backgroundColor: P.lineSoft },
  title: { ...T.meta, fontSize: 12 },

  empty: { ...T.meta, textAlign: 'center', paddingVertical: Space.xl },
}));
