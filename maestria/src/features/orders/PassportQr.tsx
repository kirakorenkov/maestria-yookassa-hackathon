import { Download, QrCode } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import { Radius, Space } from '@/constants/design';
import { makeStyles, useTheme } from '@/features/theme/theme';

/**
 * Код на бирку вещи.
 *
 * У бирки уже есть ссылка, но ссылка живёт в телефоне — а вещь живёт в
 * шкафу. Через год человек достаёт пальто и не помнит ни мастера, ни
 * состава ткани, ни того, что бирка вообще была. Код, вшитый в шов,
 * держит эту связь без всякого приложения: навёл камеру — открылась
 * страница вещи.
 *
 * Так делают дорогие ателье, и это тот редкий случай, когда приём из
 * дорогого сегмента стоит нам одну библиотеку.
 *
 * Что важно: код ведёт на ту же публичную ссылку, которой человек и так
 * может поделиться. Ничего нового он не открывает — закрыл доступ к
 * бирке, и код перестал работать вместе с ней.
 */
export function PassportQr({
  url,
  title,
  compact,
}: {
  url: string;
  title?: string;
  /**
   * Узкий столбец рядом с содержимым — код и одна строка подписи.
   *
   * Обычный вид кладёт пояснение справа от кода и требует ширины в две
   * ладони. В гардеробе бирка стоит рядом с таблицей, столбец под код —
   * 176 точек, и пояснение в нём свернулось бы в столбик из одного слова.
   */
  compact?: boolean;
}) {
  const styles = useStyles();
  const { P } = useTheme();
  const [saved, setSaved] = useState(false);

  /**
   * Ширина самого блока, а не экрана.
   *
   * Код и пояснение рядом требуют места: 128 точек на код, поля, зазор и
   * хотя бы полторы сотни под текст. На телефоне блоку достаётся около
   * трёхсот — и пояснение вылезало за карточку наружу, потому что `body`
   * было запрещено сжиматься ниже 180. Меряем себя и, если тесно, кладём
   * пояснение под кодом.
   */
  const [width, setWidth] = useState(0);
  const code = useRef<{ toDataURL: (cb: (data: string) => void) => void } | null>(null);

  /**
   * Сохранение картинки — только в вебе.
   *
   * На телефоне вместо этого работает системное «поделиться», а качать
   * файл в память телефона ради печати незачем: печатают с компьютера.
   */
  function handleSave() {
    if (Platform.OS !== 'web' || !code.current) return;

    code.current.toDataURL((data) => {
      const link = document.createElement('a');
      link.href = `data:image/png;base64,${data}`;
      // Имя файла с названием вещи: в папке «Загрузки» десяток кодов с
      // именем qrcode.png неразличимы
      link.download = `${(title || 'бирка').replace(/[\\/:*?"<>|]/g, '')} — код.png`;
      link.click();
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    });
  }

  // 340 — код с полями (146), зазор (16) и минимум под текст (178)
  const stacked = compact || (width > 0 && width < 340);

  return (
    <View style={styles.wrap} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {/* Заголовок: без него блок читается как случайный квадрат под
          ссылкой, и непонятно, зачем он и что с ним делать */}
      <View style={styles.head}>
        <QrCode size={15} color={P.faint} strokeWidth={2} />
        <Text style={styles.headText}>Код на вещь</Text>
      </View>

      <View style={[styles.row, stacked && styles.rowCompact]}>
      <View style={styles.code}>
        <QRCode
          value={url}
          size={128}
          // Цвета из темы, но фон всегда белый: код на тёмном фоне камеры
          // читают хуже, а печатают его в любом случае на белом
          color="#141210"
          backgroundColor="#FFFFFF"
          getRef={(c) => {
            code.current = c as unknown as { toDataURL: (cb: (data: string) => void) => void };
          }}
        />
      </View>

      <View style={[styles.body, stacked && styles.bodyCompact]}>
        <Text style={[styles.hint, compact && styles.hintCompact]}>
          {compact
            ? 'Распечатать и вшить в шов'
            : 'Наведите камеру телефона — откроется эта бирка. Код можно распечатать и вшить в вещь: через год он напомнит и состав ткани, и мастера.'}
        </Text>

        {Platform.OS === 'web' ? (
          <Pressable style={[styles.save, stacked && styles.saveCompact]} onPress={handleSave}>
            <Download size={15} color={P.ink} strokeWidth={1.8} />
            <Text style={styles.saveText}>
              {compact
                ? saved
                  ? 'Сохранено'
                  : 'Сохранить'
                : saved
                  ? 'Картинка сохранена'
                  : 'Сохранить картинку'}
            </Text>
          </Pressable>
        ) : null}
      </View>
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  /**
   * Собственная карточка, а не «ещё один элемент» под ссылкой.
   *
   * Код — законченная вещь: его печатают, вшивают, дарят вместе с
   * изделием. Рамка и заголовок делают из него блок, у которого есть
   * начало и конец, вместо квадрата, повисшего в воздухе.
   */
  wrap: {
    marginTop: Space.md,
    padding: Space.md,
    gap: Space.md,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
    backgroundColor: P.bgSoft,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: Space.sm - 2 },
  headText: { ...T.label, fontSize: 10.5 },
  row: { flexDirection: 'row', gap: Space.lg, alignItems: 'flex-start' },
  rowCompact: { flexDirection: 'column', alignItems: 'center', gap: Space.md },
  // Белая подложка с полями: код без полей камеры распознают заметно хуже
  code: {
    padding: Space.sm,
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: P.line,
  },
  // minWidth: 0, а не 180: «не сжимайся ниже» на узком экране означает
  // «вылезай за карточку», и текст уезжал за её правый край
  body: { flex: 1, minWidth: 0, gap: Space.sm },
  bodyCompact: { flex: 0, minWidth: 0, alignItems: 'center', gap: Space.sm },
  hint: { ...T.meta, fontSize: 13, lineHeight: 19 },
  hintCompact: { fontSize: 11.5, lineHeight: 16, textAlign: 'center' },
  save: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    alignSelf: 'flex-start',
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: P.line,
  },
  saveCompact: { alignSelf: 'center', paddingHorizontal: Space.md - 2, paddingVertical: 6 },
  saveText: { ...T.body, fontSize: 13.5 },
}));
