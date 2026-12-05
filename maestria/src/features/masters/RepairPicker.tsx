import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Skeleton } from '@/components/motion';
import { ControlHeight, FontFamily, Radius, Space } from '@/constants/design';
import { getRepairPricing, type RepairPrice } from '@/features/masters/repair';
import { makeStyles } from '@/features/theme/theme';

/**
 * Выбор работы по ремонту и цена на неё.
 *
 * Один и тот же блок нужен в двух местах, и это не совпадение: гостю он
 * отвечает на «сколько это стоит» до всякой регистрации, а вошедшему
 * клиенту — на тот же вопрос, только внутри приложения, где он уже сидит.
 * Отправлять вошедшего человека на витрину ради этого нельзя: он окажется
 * в другой половине сайта и будет искать дорогу назад.
 */
export function RepairPicker({ onFind }: { onFind: (title: string | null) => void }) {
  const styles = useStyles();
  const [prices, setPrices] = useState<RepairPrice[]>([]);
  const [loading, setLoading] = useState(true);
  const [picked, setPicked] = useState<string | null>(null);

  useEffect(() => {
    getRepairPricing().then((list) => {
      setPrices(list);
      // Первую работу выбираем сами: пустой блок цены под вопросом «что
      // нужно сделать» не показывает, ради чего вообще выбирать
      setPicked(list[0]?.title ?? null);
      setLoading(false);
    });
  }, []);

  const current = prices.find((p) => p.title === picked) ?? null;

  if (loading) {
    return (
      <View style={styles.chips}>
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} height={36} width={i % 2 ? 180 : 140} radius={Radius.pill} />
        ))}
      </View>
    );
  }

  /* Пусто — значит ни один мастер не завёл прайс. Врать «обычно 800 ₽» в
     этом случае нельзя: человек придёт с этой цифрой к мастеру, который её
     не называл */
  if (prices.length === 0) {
    return (
      <>
        <Text style={styles.empty}>
          Мастера пока не выставили цены на ремонт. Опишите работу в заявке — вам ответят с ценой.
        </Text>
        <Pressable
          style={({ pressed }) => [styles.primary, pressed && styles.primaryPressed]}
          onPress={() => onFind(null)}
        >
          <Text style={styles.primaryText}>Найти мастера</Text>
        </Pressable>
      </>
    );
  }

  return (
    <>
      <Text style={styles.question}>Что нужно сделать</Text>
      <View style={styles.chips}>
        {prices.map((p) => {
          const active = p.title === picked;
          return (
            <Pressable
              key={p.title}
              style={[styles.chip, active && styles.chipOn]}
              onPress={() => setPicked(p.title)}
            >
              <Text style={[styles.chipText, active && styles.chipTextOn]}>{p.title}</Text>
            </Pressable>
          );
        })}
      </View>

      {current ? (
        <View style={styles.priceBox}>
          <Text style={styles.priceLabel}>Обычно стоит</Text>
          <Text style={styles.price}>{priceRange(current)}</Text>
          <Text style={styles.priceNote}>{whoAndWhen(current)}</Text>
        </View>
      ) : null}

      <Pressable
        style={({ pressed }) => [styles.primary, pressed && styles.primaryPressed]}
        onPress={() => onFind(current?.title ?? null)}
      >
        <Text style={styles.primaryText}>Найти мастера</Text>
      </Pressable>

      <Text style={styles.foot}>
        Точную цену мастер назовёт, когда увидит вещь: «от» — это стартовая цена работы, а не
        окончательная. Оплата напрямую мастеру, площадка денег не берёт.
      </Text>
    </>
  );
}

/** «от 800 ₽» или «800 – 1 500 ₽»: вилка появляется, только когда цены разные. */
function priceRange(p: RepairPrice): string {
  const money = (n: number) => n.toLocaleString('ru-RU');
  return p.min === p.max ? `от ${money(p.min)} ₽` : `${money(p.min)} – ${money(p.max)} ₽`;
}

/** «3 мастера · обычно за 2 дня» — сколько людей делают и как быстро. */
function whoAndWhen(p: RepairPrice): string {
  const masters = `${p.masters} ${plural(p.masters, 'мастер', 'мастера', 'мастеров')}`;
  if (p.days == null) return masters;
  return `${masters} · обычно за ${p.days} ${plural(p.days, 'день', 'дня', 'дней')}`;
}

function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

const useStyles = makeStyles(({ P, T }) => ({
  question: { ...T.label, marginTop: Space.lg },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm },
  chip: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.pill,
    paddingHorizontal: 15,
    paddingVertical: 9,
  },
  // Выбранный — чёрный: это состояние, а бордовое пятно на экране одно и
  // принадлежит кнопке
  chipOn: { backgroundColor: P.fill, borderColor: P.fill },
  chipText: { ...T.meta, fontSize: 13.5, color: P.ink2 },
  chipTextOn: { color: P.onFill, fontFamily: FontFamily.medium },

  priceBox: {
    marginTop: Space.lg,
    paddingTop: Space.lg,
    borderTopWidth: 1,
    borderTopColor: P.lineSoft,
    gap: 4,
  },
  priceLabel: T.label,
  /** Цифры — шрифтом логотипа, как все крупные числа в проекте */
  price: {
    fontFamily: FontFamily.logo,
    fontSize: 30,
    letterSpacing: -0.9,
    color: P.ink,
    fontVariant: ['tabular-nums'],
  },
  priceNote: { ...T.meta, fontSize: 13.5, lineHeight: 20 },

  empty: { ...T.body, color: P.muted },

  primary: {
    marginTop: Space.lg,
    height: ControlHeight + 4,
    borderRadius: Radius.lg,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryPressed: { backgroundColor: P.brandPress },
  primaryText: { ...T.button, color: P.onBrand },

  foot: { ...T.meta, fontSize: 12.5, lineHeight: 18, color: P.faint, marginTop: Space.sm },
}));
