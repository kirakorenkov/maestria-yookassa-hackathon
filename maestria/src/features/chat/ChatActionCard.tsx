import { ChevronRight } from 'lucide-react-native';
import { Pressable, Text, View } from 'react-native';

import { Appear } from '@/components/motion';
import { FontFamily, Radius, Space } from '@/constants/design';
import { type NextStep } from '@/features/orders/next-step';
import { makeStyles, useTheme } from '@/features/theme/theme';

/**
 * Действие по заказу — карточкой в переписке.
 *
 * Раньше о примерке, смете и смене статуса человек узнавал из уведомления
 * или, чаще, из обычного сообщения: «выставил вам окна, посмотрите». Само
 * действие при этом жило на другом экране, и из чата до него надо было
 * дойти самому — через заказы, найти нужный, открыть. Половина не доходила
 * и отвечала словами: «а куда смотреть?».
 *
 * Карточка ведёт туда одним нажатием. И исчезает, когда дело сделано:
 * это не сообщение, а состояние заказа — записался на примерку, и звать
 * стало некуда.
 *
 * Почему не системным сообщением в переписке, как я собирался сначала.
 * Сообщение остаётся навсегда: через месяц в истории висело бы «мастер
 * предложил примерку», хотя примерка давно прошла, а под ним — ещё три
 * таких же. Пришлось бы их гасить, отслеживать, чистить. Состояние
 * заказа мы и так знаем — из него карточка и считается, всегда одна и
 * всегда про то, что нужно прямо сейчас.
 */
export function ChatActionCard({ step, onPress }: { step: NextStep; onPress: () => void }) {
  const styles = useStyles();
  const { P } = useTheme();
  const Icon = step.icon;

  return (
    /* Обёртка нужна ровно ради центровки: сама карточка уже, чем экран, и
       без неё вставала бы у левого края, тогда как переписка и строка
       ответа идут колонкой по центру */
    <Appear style={styles.row}>
      <Pressable
        style={({ pressed }) => [styles.card, pressed && styles.pressed]}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={step.text}
      >
        {/* Сплошная бордовая рамка читалась как ошибка. */}
        <View style={styles.accent} />

        <View style={styles.body}>
          <View style={styles.headRow}>
            <View style={styles.icon}>
              <Icon size={16} color={P.brandOnTint} strokeWidth={2} />
            </View>
            <Text style={styles.text}>{step.text}</Text>
          </View>

          {step.action ? (
            <View style={styles.button}>
              <Text style={styles.buttonText}>{step.action}</Text>
              <ChevronRight size={14} color={P.brandOnTint} strokeWidth={2.4} />
            </View>
          ) : null}
        </View>
      </Pressable>
    </Appear>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  /**
   * Ряд, который держит карточку по центру.
   *
   * Поля переехали сюда из самой карточки: ширину внутри задаёт «сто
   * процентов», и будь поля на карточке, они прибавились бы к этим ста
   * процентам — на узком экране бордовая полоска снова упёрлась бы в край.
   */
  row: {
    alignItems: 'center',
    paddingHorizontal: Space.lg,
    marginBottom: Space.sm,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    /**
     * Ширина по содержимому, а не во весь чат.
     *
     * Растянутая на всю ширину карточка читается полосой поперёк
     * переписки — как системная плашка «внимание», которую хочется
     * закрыть. Сообщения в чате тоже не занимают всю ширину, и карточка
     * не должна выбиваться: она часть разговора, а не баннер над ним.
     *
     * На мониторе карточка стояла у левого края окна, пока переписка
     * и строка ответа шли колонкой по центру: карточка выглядела
     * забытой сбоку. Центрует её ряд выше.
     */
    width: '100%',
    maxWidth: 480,
    paddingVertical: Space.sm + 2,
    paddingRight: Space.sm + 2,
    paddingLeft: Space.md + 2,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: P.line,
    backgroundColor: P.surface,
    overflow: 'hidden',
  },
  pressed: { backgroundColor: P.bgSoft },

  accent: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 4, backgroundColor: P.brand },

  icon: {
    width: 30,
    height: 30,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: P.brandTint,
  },

  // Панель чата может быть узкой даже на мониторе; подпись и действие
  // переносятся по ширине самой карточки.
  body: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Space.sm },
  headRow: { flexGrow: 1, flexBasis: 240, flexShrink: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: Space.sm },
  text: { ...T.body, flex: 1, minWidth: 0, fontSize: 14, lineHeight: 19 },

  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingLeft: Space.md - 1,
    paddingRight: Space.sm + 1,
    paddingVertical: Space.sm - 1,
    borderRadius: Radius.pill,
    maxWidth: '100%',
    backgroundColor: P.brandTint,
  },
  buttonText: { ...T.body, flexShrink: 1, fontSize: 13, color: P.brandOnTint, fontFamily: FontFamily.semibold },
}));
