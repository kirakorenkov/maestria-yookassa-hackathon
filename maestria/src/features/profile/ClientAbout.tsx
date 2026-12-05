import { BadgeCheck, ShieldQuestion } from 'lucide-react-native';
import { Text, View } from 'react-native';

import { InitialsAvatar } from '@/components/initials-avatar';
import { FontFamily, Radius, Space } from '@/constants/design';
import { makeStyles, useTheme } from '@/features/theme/theme';

import { formatMemberSince, trustNote, type ClientCard } from './client-card';
import { OnlineDot, PresenceText } from './ClientFacts';
import { type Presence } from './presence';

/**
 * «О клиенте» — то, что мастер о нём знает, одним телом на два места.
 *
 * Показывается и панелью справа от переписки (на мониторе), и окном (на
 * телефоне). Тело одно: расходятся эти два случая только рамой — где панель,
 * там граница и заголовок сбоку, где окно — затемнение и крестик.
 *
 * Что изменилось против первой версии:
 *
 * 1. Факты набраны «подпись слева, значение справа» — как везде в приложении,
 *    где перечисляются факты. Было «значок + фраза», и это выбивалось: значок
 *    у каждой строки тянет взгляд, хотя строки здесь равнозначные.
 * 2. Песочного блока внутри белой карточки больше нет. Песочная подложка у
 *    нас означает «другая зона, сводка», и в маленькой карточке она читалась
 *    как «важная плашка», хотя внутри был самый тихий текст экрана.
 * 3. В рамке — только подтверждение, и только когда его нет: рамка тут
 *    означает «единственное место, где что-то не в порядке». Когда профиль
 *    подтверждён, строка уходит в общую таблицу, и рамка не рисуется.
 */
export function ClientAbout({
  name,
  avatarUrl,
  city,
  card,
  presence,
  /** Цвет подложки, на которой лежит тело: им обводится точка присутствия */
  surface,
  closing = true,
}: {
  name: string;
  avatarUrl?: string | null;
  city?: string | null;
  card: ClientCard | null;
  presence: Presence | null;
  surface?: string;
  /**
   * Показывать ли оговорку «у кого он шился — его дело».
   *
   * В окне и панели она к месту: там одни голые числа, и без неё
   * непонятно, почему их так мало. На странице карточки сразу под ней идут
   * общие заказы мастера с этим клиентом, и рядом оговорка читается прямой
   * неправдой — будто заказы ниже как раз и есть то, чего мы не показываем.
   */
  closing?: boolean;
}) {
  const styles = useStyles();
  const { P } = useTheme();

  const trust = card ? trustNote(card) : null;

  return (
    <View style={styles.body}>
      {/* ——— кто это ——— */}
      <View style={styles.head}>
        <View style={styles.face}>
          {/* Портрет общим кирпичом, а не своей копией: без фотографии он
              красит кружок по имени, и человек узнаётся раньше, чем
              прочитан. Здесь стояла своя буква на сером — единственное
              место в приложении, где портреты у всех одинаковые */}
          <InitialsAvatar url={avatarUrl} name={name} size={44} />
          <OnlineDot presence={presence} size={44} surface={surface} />
        </View>

        <View style={styles.headText}>
          <Text style={styles.name} numberOfLines={1}>
            {name}
          </Text>
          <View style={styles.metaRow}>
            {city ? (
              <Text style={styles.meta} numberOfLines={1}>
                {city}
              </Text>
            ) : null}
            {city && presence ? <Text style={styles.metaDot}>·</Text> : null}
            <PresenceText presence={presence} />
          </View>
        </View>
      </View>

      {/* ——— факты ——— */}
      {card ? (
        <View>
          <Fact label="На площадке" value={formatMemberSince(card.memberSince)} />
          <Fact
            label="Довёл до конца"
            value={card.completedOrders > 0 ? `${card.completedOrders}` : 'ни одного'}
            quiet={card.completedOrders === 0}
            numeric={card.completedOrders > 0}
          />
          <Fact
            label="Всего заказов"
            value={card.totalOrders > 0 ? `${card.totalOrders}` : 'этот первый'}
            quiet={card.totalOrders === 0}
            numeric={card.totalOrders > 0}
          />

          {/* Подтверждённый профиль — строкой в общей таблице: это такой же
              факт, как остальные, и выделять его нечем */}
          {trust?.verified ? (
            <Fact
              label="Профиль"
              value="подтверждён"
              icon={<BadgeCheck size={14} color={P.success} strokeWidth={2.2} />}
              good
            />
          ) : null}
        </View>
      ) : (
        <Text style={styles.empty}>Пока нечего показать: карточка не заполнена.</Text>
      )}

      {/* Неподтверждённый профиль — единственное, что в рамке: рамка здесь
          означает «вот тут чего-то не хватает», и других таких мест нет */}
      {trust && !trust.verified ? (
        <View style={styles.trustBox}>
          <ShieldQuestion size={16} color={P.faint} strokeWidth={1.8} />
          <View style={styles.trustText}>
            <Text style={styles.trustTitle}>{trust.title}</Text>
            <Text style={styles.trustNote}>{trust.note}</Text>
          </View>
        </View>
      ) : null}

      {closing ? (
        <Text style={styles.closing}>
          У кого он шился и что заказывал — его дело, мы этого не показываем.
        </Text>
      ) : null}
    </View>
  );
}

/** Строка «подпись слева — значение справа»: так факты набраны во всём приложении. */
function Fact({
  label,
  value,
  quiet,
  numeric,
  good,
  icon,
}: {
  label: string;
  value: string;
  /** Нечего показать: значение тише, но строка на месте — молчание тоже ответ */
  quiet?: boolean;
  /** Число: цифры одной ширины, чтобы значения стояли столбиком */
  numeric?: boolean;
  good?: boolean;
  icon?: React.ReactNode;
}) {
  const styles = useStyles();

  return (
    <View style={styles.factRow}>
      <Text style={styles.factLabel}>{label}</Text>
      <View style={styles.factValueRow}>
        {icon}
        <Text
          style={[
            styles.factValue,
            numeric && styles.factNumeric,
            quiet && styles.factQuiet,
            good && styles.factGood,
          ]}
          numberOfLines={1}
        >
          {value}
        </Text>
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  body: { gap: Space.lg },

  head: { flexDirection: 'row', alignItems: 'center', gap: Space.md },
  face: { position: 'relative' },
  headText: { flex: 1, flexShrink: 1 },
  name: { ...T.title, fontSize: 16 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: Space.xs + 1, marginTop: 1 },
  meta: { ...T.meta, fontSize: 12.5, flexShrink: 1 },
  metaDot: { ...T.meta, fontSize: 12.5, color: P.faint },

  factRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.md,
    paddingVertical: 11,
    borderTopWidth: 1,
    borderTopColor: P.lineSoft,
  },
  factLabel: { ...T.meta, fontSize: 13 },
  factValueRow: { flexDirection: 'row', alignItems: 'center', gap: Space.xs + 1, flexShrink: 1 },
  factValue: { ...T.meta, fontSize: 13, color: P.ink, fontFamily: FontFamily.medium },
  factNumeric: { ...T.number, fontSize: 13, color: P.ink },
  factQuiet: { color: P.faint, fontFamily: FontFamily.regular },
  factGood: { color: P.success },

  trustBox: {
    flexDirection: 'row',
    gap: Space.sm + 2,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    paddingVertical: 12,
    paddingHorizontal: 13,
  },
  trustText: { flex: 1, gap: 2 },
  trustTitle: { ...T.meta, fontSize: 13, color: P.ink, fontFamily: FontFamily.medium },
  trustNote: { ...T.meta, fontSize: 12, lineHeight: 17, color: P.faint },

  empty: { ...T.meta, fontSize: 13 },
  closing: { ...T.meta, fontSize: 11.5, lineHeight: 16, color: P.faint },
}));
