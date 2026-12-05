import { Check, Users } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { InitialsAvatar } from '@/components/initials-avatar';
import { Rating } from '@/components/rating';
import { ThumbImage } from '@/components/thumb-image';
import { FontFamily, Space } from '@/constants/design';
import { getMasters } from '@/features/masters/masters';
import { servicesLabel } from '@/features/masters/services';
import { type MasterCard } from '@/features/masters/types';

import { formatResponseShort } from './response-time';
import { MAX_MASTERS_IN_REQUEST } from './requests';
import { PeopleSkeleton } from '@/components/skeletons';
import { makeStyles, useTheme } from '@/features/theme/theme';

/**
 * Выбор мастеров для запроса.
 *
 * Показываем ровно то, по чему решение и принимается: оценка, цена «от» и
 * срок ответа. Портфолио здесь намеренно нет — иначе экран превращается во
 * второй каталог, а человек пришёл сюда уже с готовым описанием и хочет
 * закончить, а не начать заново.
 *
 * Мастер, который уже выбран в форме, идёт первым и отмечен: он и есть тот,
 * с кого всё началось.
 */
export function MasterPicker({
  city,
  primaryMasterId,
  selected,
  onToggle,
}: {
  city?: string | null;
  primaryMasterId: string;
  selected: string[];
  onToggle: (masterId: string) => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();
  const [masters, setMasters] = useState<MasterCard[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    /**
     * Берём ВСЕХ мастеров, а не только из своего города.
     *
     * Сначала список фильтровался по городу клиента — рассуждение было
     * «примерка это встреча». На деле это выкосило список до одного
     * человека: мастеров пока десятки, и в конкретном городе их один-два.
     * Выбирать не из чего — а значит, и вся затея с несколькими мастерами
     * не работает.
     *
     * Город никуда не делся: свои идут первыми и город виден в строке.
     * Решает человек — многие вещи шьются и без личной встречи.
     */
    getMasters().then((list) => {
      setMasters(list.filter((m) => m.accepts_orders !== false || m.id === primaryMasterId));
      setLoading(false);
    });
  }, [primaryMasterId]);

  // Заготовка карточек, а не колесо: список людей — это портреты и строки,
  // и заготовка держит их места, пока данные едут
  if (loading) {
    return <PeopleSkeleton count={3} />;
  }

  const myCity = city?.trim().toLowerCase();
  const sameCity = (m: MasterCard) => !!myCity && m.profiles?.city?.trim().toLowerCase() === myCity;

  const sorted = [...masters].sort((a, b) => {
    // Тот, с кого началась заявка, — всегда первый
    if (a.id === primaryMasterId) return -1;
    if (b.id === primaryMasterId) return 1;
    // Свой город выше: примерка — это встреча, и рядом её назначить проще
    if (sameCity(a) !== sameCity(b)) return sameCity(a) ? -1 : 1;
    return b.rating - a.rating || b.reviews_count - a.reviews_count;
  });

  const full = selected.length >= MAX_MASTERS_IN_REQUEST;

  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <Users size={15} color={P.faint} strokeWidth={1.8} />
        <Text style={styles.headText}>
          Выбрано {selected.length} из {MAX_MASTERS_IN_REQUEST}
        </Text>
      </View>

      <ScrollView style={styles.list} nestedScrollEnabled>
        {sorted.map((master) => {
          const on = selected.includes(master.id);
          const locked = !on && full;
          const response = formatResponseShort(master.response_minutes, master.answered_orders);

          return (
            <Pressable
              key={master.id}
              style={({ pressed }) => [styles.row, pressed && styles.rowPressed, locked && styles.rowLocked]}
              onPress={() => !locked && onToggle(master.id)}
              disabled={locked}
            >
              <View style={[styles.check, on && styles.checkOn]}>
                {on ? <Check size={12} color={P.onBrand} strokeWidth={3} /> : null}
              </View>

              {master.profiles?.avatar_url ? (
                <ThumbImage url={master.profiles.avatar_url} style={styles.avatar} />
              ) : (
                <InitialsAvatar name={master.profiles?.full_name} size={36} />
              )}

              <View style={styles.info}>
                <Text style={styles.name} numberOfLines={1}>
                  {master.profiles?.full_name ?? 'Мастер'}
                  {master.id === primaryMasterId ? <Text style={styles.primary}> · выбран</Text> : null}
                </Text>
                {servicesLabel(master) ? (
                  <Text style={styles.services} numberOfLines={1}>
                    {servicesLabel(master)}
                  </Text>
                ) : null}
                <View style={styles.metaRow}>
                  {/* Город виден всегда: без него непонятно, почему один
                      мастер выше другого, и можно ли к нему доехать */}
                  {master.profiles?.city ? (
                    <Text style={[styles.meta, sameCity(master) && styles.metaHere]}>
                      {master.profiles.city}
                    </Text>
                  ) : null}
                  <Rating value={master.rating} count={master.reviews_count} size={11} showCount={false} />
                  {response ? <Text style={styles.meta}>{response}</Text> : null}
                  {master.price_from != null ? (
                    <Text style={styles.meta}>от {master.price_from.toLocaleString('ru-RU')} ₽</Text>
                  ) : null}
                </View>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>

      <Text style={styles.note}>
        Сначала мастера из вашего города — к ним проще приехать на примерку. Каждый ответит своей
        ценой; вы выберете одного, остальным заявка отменится автоматически.
      </Text>
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  wrap: { gap: Space.sm },
  loader: { marginVertical: Space.lg },

  head: { flexDirection: 'row', alignItems: 'center', gap: Space.sm },
  headText: T.label,

  // Список с ограниченной высотой: он живёт внутри формы, и распирать её
  // на весь экран нельзя — кнопка отправки должна оставаться в поле зрения
  list: { maxHeight: 320 },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingVertical: Space.sm,
    borderBottomWidth: 1,
    borderBottomColor: P.lineSoft,
  },
  rowPressed: { backgroundColor: P.bgSoft },
  rowLocked: { opacity: 0.4 },

  check: {
    width: 18,
    height: 18,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkOn: { backgroundColor: P.brand, borderColor: P.brand },

  avatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: P.lineSoft },
  avatarEmpty: { borderWidth: 1, borderColor: P.line },

  info: { flex: 1, minWidth: 0, gap: 1 },
  name: { ...T.meta, fontSize: 14, color: P.ink, fontFamily: FontFamily.semibold },
  primary: { ...T.meta, fontSize: 12, color: P.brand, fontFamily: FontFamily.regular },
  services: { ...T.meta, fontSize: 12 },
  metaRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: Space.sm },
  meta: { ...T.meta, fontSize: 12 },
  // Свой город отмечен цветом, а не значком: значок в этой строке стал бы
  // четвёртым подряд и перестал что-либо значить
  metaHere: { color: P.ink },

  note: { ...T.meta, fontSize: 12, lineHeight: 17 },
}));
