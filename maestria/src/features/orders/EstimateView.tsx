import { Text, View } from 'react-native';

import { FontFamily, Radius, Space, type ThemePalette } from '@/constants/design';

import {
  ESTIMATE_KINDS,
  ESTIMATE_LABEL,
  estimateTotal,
  type EstimateItem,
  type EstimateKind,
} from './estimate';
import { makeStyles, useTheme } from '@/features/theme/theme';

/**
 * Смета глазами клиента: из чего сложилась цена.
 *
 * Раньше он видел только итог и мог либо согласиться, либо нет — обсуждать
 * было нечего. Со строками разговор становится предметным: «ткань подешевле»
 * или «без срочности» — это уже переговоры, а не отказ.
 *
 * Строки лежат в общей рамке и разделены волосяными линиями — это таблица,
 * а не перечень. До этого они висели в воздухе рядом с остальными строками
 * экрана, и глаз не отличал строку сметы от строки «Будет готово до»: те же
 * подпись слева и число справа. «Итого» на подложке закрывает таблицу снизу,
 * чтобы сумму было видно, не читая её.
 */
/**
 * Цвет вида расхода.
 *
 * Материалы — тёплая серая шкала: их много, и каждый по отдельности
 * человека не занимает. Работа — чёрным, потому что это главное. Бордовое
 * пятно ровно одно, и оно достаётся срочности: это единственная строка,
 * от которой можно отказаться, отодвинув срок.
 */
function KIND_COLOR(kind: EstimateKind, P: ThemePalette): string {
  if (kind === 'work') return P.ink;
  if (kind === 'rush') return P.brand;
  if (kind === 'fabric') return P.shareFabric;
  if (kind === 'notions') return P.shareNotions;
  return P.shareSupplies;
}

export function EstimateView({ items }: { items: EstimateItem[] }) {
  const styles = useStyles();
  const { P } = useTheme();
  if (items.length === 0) return null;

  const total = estimateTotal(items);

  /**
   * Доли считаем по видам расхода, а не по строкам.
   *
   * Строк в смете бывает десяток («ткань основная», «ткань подклада»), и
   * полоса из десяти сегментов перестаёт читаться. Виды же складываются в
   * понятную картину: сколько ушло на материалы и сколько на руки.
   */
  const shares = ESTIMATE_KINDS.map(({ key }) => ({
    kind: key,
    color: KIND_COLOR(key, P),
    amount: items.filter((i) => i.kind === key).reduce((sum, i) => sum + i.amount, 0),
  })).filter((s) => s.amount > 0);

  const sumOf = (kinds: EstimateKind[]) =>
    items.filter((i) => kinds.includes(i.kind)).reduce((sum, i) => sum + i.amount, 0);

  const groups = [
    { label: 'Материалы', color: P.shareFabric, amount: sumOf(['fabric', 'notions', 'supplies', 'delivery']) },
    { label: 'Работа мастера', color: P.ink, amount: sumOf(['work', 'other']) },
    { label: 'Срочность', color: P.brand, amount: sumOf(['rush']) },
  ].filter((g) => g.amount > 0);

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>Из чего сложилась цена</Text>

      {/* Сумма крупно — тем же шрифтом, что логотип и цифры площадки:
          человек ищет глазами именно её, а она пряталась в конце таблицы */}
      <Text style={styles.total}>{total.toLocaleString('ru-RU')} ₽</Text>

      {/* ——— полоса долей ———
          Половина суммы — то, что мастер покупает на свои. Полоса говорит
          это раньше, чем возникнет вопрос «почему так дорого»: материалы
          даны тёплой серой шкалой, работа — чёрным, и только надбавка за
          срочность бордовая, потому что это единственное, от чего человек
          может отказаться. */}
      <View style={styles.bar}>
        {shares.map((s) => (
          <View key={s.kind} style={[styles.segment, { flex: s.amount, backgroundColor: s.color }]} />
        ))}
      </View>

      {/* Легенда тремя пунктами, а не семью: в полосе важно разделение
          «материалы / работа / надбавка», остальное читается в таблице */}
      <View style={styles.legend}>
        {groups.map((g) => (
          <View key={g.label} style={styles.legendItem}>
            <View style={[styles.dot, { backgroundColor: g.color }]} />
            <Text style={styles.legendText}>
              {g.label} {g.amount.toLocaleString('ru-RU')} ₽
            </Text>
          </View>
        ))}
      </View>

      <View style={styles.table}>
        {items.map((item, i) => (
          <View key={item.id} style={[styles.row, i > 0 && styles.rowDivided]}>
            {/* Квадрат цвета сегмента: без него полоса и таблица —
                две отдельные картинки об одном и том же */}
            <View style={[styles.rowDot, { backgroundColor: KIND_COLOR(item.kind, P) }]} />
            <Text style={styles.name} numberOfLines={1}>
              {ESTIMATE_LABEL[item.kind]}
              {item.title ? <Text style={styles.title}> · {item.title}</Text> : null}
            </Text>
            <Text style={styles.amount}>{item.amount.toLocaleString('ru-RU')} ₽</Text>
          </View>
        ))}

        <View style={styles.totalRow}>
          <Text style={styles.totalLabel}>Итого</Text>
          <Text style={styles.totalValue}>{estimateTotal(items).toLocaleString('ru-RU')} ₽</Text>
        </View>
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  wrap: { gap: Space.sm },
  label: T.label,

  // Сумма крупно — тем же шрифтом, что цифры площадки на витрине
  total: {
    fontFamily: FontFamily.logo,
    fontSize: 34,
    lineHeight: 40,
    letterSpacing: -1.2,
    color: P.ink,
    marginTop: 2,
  },
  bar: {
    flexDirection: 'row',
    gap: 2,
    height: 14,
    borderRadius: Radius.pill,
    overflow: 'hidden',
    marginTop: Space.md,
  },
  segment: { height: '100%' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.lg, marginTop: Space.md },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: Space.sm - 2 },
  dot: { width: 9, height: 9, borderRadius: 2 },
  legendText: { ...T.meta, fontSize: 12.5 },
  rowDot: { width: 6, height: 6, borderRadius: 2, marginRight: Space.sm },
  table: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.lg,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: Space.md,
    paddingVertical: Space.md,
    paddingHorizontal: Space.lg - 2,
  },
  rowDivided: { borderTopWidth: 1, borderTopColor: P.lineSoft },
  // Растягиваем по строке и прижимаем влево: без flex название вставало
  // посередине между квадратом и суммой, и колонка теряла левый край
  name: { ...T.body, fontSize: 14, color: P.ink2, flex: 1, textAlign: 'left' },
  title: { color: P.muted },
  amount: { ...T.number, fontSize: 13, color: P.ink },
  // Итог на подложке: сумму видно, не читая таблицу
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    paddingVertical: Space.md,
    paddingHorizontal: Space.lg - 2,
    borderTopWidth: 1,
    borderTopColor: P.line,
    backgroundColor: P.bgSoft,
  },
  totalLabel: { ...T.meta, fontSize: 14, color: P.ink, fontFamily: FontFamily.semibold },
  totalValue: { ...T.price, fontSize: 15 },
}));
