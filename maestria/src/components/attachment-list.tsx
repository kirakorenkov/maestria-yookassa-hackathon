import {
  Download,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileType,
  type LucideIcon,
} from 'lucide-react-native';
import { Pressable, Text, View } from 'react-native';

import { FontFamily, Radius, Space } from '@/constants/design';
import { type OrderAttachment } from '@/features/orders/types';
import { openAttachment } from '@/lib/download';
import { resolveOrderPhotoUrl } from '@/lib/storage';
import { makeStyles, useTheme } from '@/features/theme/theme';

/**
 * Значок по типу файла, а не одна скрепка на всё.
 *
 * Скрепка ничего не сообщает: человек и так видит, что это вложение.
 * Тип файла — сообщает, и его видно раньше, чем прочитано имя.
 */
function iconFor(name: string): LucideIcon {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (['pdf'].includes(ext)) return FileType;
  if (['doc', 'docx', 'rtf', 'txt'].includes(ext)) return FileText;
  if (['xls', 'xlsx', 'csv'].includes(ext)) return FileSpreadsheet;
  if (['jpg', 'jpeg', 'png', 'webp', 'heic', 'gif'].includes(ext)) return FileImage;
  return FileText;
}

/**
 * Длинное имя рвём посередине, а не с конца.
 *
 * Хвост важнее середины: в нём расширение и то, чем файлы отличаются друг
 * от друга. «1782969870709-ТЗ_дашборд…(1).docx» читается, а обрезанное
 * с конца «1782969870709-ТЗ_дашбо…» не говорит вообще ничего.
 */
function middleTrim(name: string, max = 34): string {
  if (name.length <= max) return name;
  const tail = Math.min(14, Math.floor(max / 2));
  return `${name.slice(0, max - tail - 1)}…${name.slice(-tail)}`;
}

// Список приложенных файлов; нажатие открывает файл по свежей подписанной ссылке.
//
// onDark — для своих сообщений в чате: там фон пузыря чёрный, и обычный
// вариант (тёмный текст в светлой рамке) полностью сливался с ним.
export function AttachmentList({
  attachments,
  onDark,
  resolveUrl = resolveOrderPhotoUrl,
}: {
  attachments: OrderAttachment[];
  onDark?: boolean;
  /** Как получить рабочую ссылку. По умолчанию — файлы заказа; у переписки
   *  с поддержкой своё закрытое хранилище, и подписывать надо в нём. */
  resolveUrl?: (stored: string, downloadName?: string) => Promise<string>;
}) {
  const styles = useStyles();
  const { P } = useTheme();
  if (!attachments || attachments.length === 0) return null;

  return (
    <View style={styles.list}>
      {attachments.map((file) => {
        const Icon = iconFor(file.name);
        return (
          <Pressable
            key={file.url}
            style={({ pressed }) => [
              styles.row,
              onDark && styles.rowOnDark,
              pressed && (onDark ? styles.rowOnDarkPressed : styles.rowPressed),
            ]}
            onPress={async () => {
              // Передаём исходное имя: иначе файл скачается под техническим
              // именем из хранилища, где русские буквы стали подчёркиваниями
              const url = await resolveUrl(file.url, file.name);
              openAttachment(url, file.name);
            }}
          >
            <View style={[styles.iconBox, onDark && styles.iconBoxOnDark]}>
              <Icon
                size={16}
                color={onDark ? P.bg : P.ink}
                strokeWidth={1.7}
              />
            </View>
            <Text style={[styles.name, onDark && styles.nameOnDark]} numberOfLines={1}>
              {middleTrim(file.name)}
            </Text>
            {/* Стрелка говорит, что по строке можно нажать: без неё вложение
                выглядит подписью, и его не пробуют открыть */}
            <Download
              size={14}
              color={onDark ? P.onBubbleSoft : P.faint}
              strokeWidth={1.9}
            />
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  list: { gap: Space.sm - 2 },
  // Файл — строка в тонкой рамке, а не голубая плашка: вложение это факт,
  // а не действие. Иконка вместо эмодзи 📄 — эмодзи тянет чужой шрифт.
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm + 2,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    paddingLeft: Space.sm,
    paddingRight: Space.md,
    paddingVertical: Space.sm,
  },
  rowPressed: { backgroundColor: P.bgSoft },
  rowOnDark: { borderColor: P.onBubbleLine },
  rowOnDarkPressed: { backgroundColor: P.bgSoft },
  // Значок в своей плитке: файл получает вес предмета, а не значка у строки
  iconBox: {
    width: 30,
    height: 30,
    borderRadius: Radius.sm,
    backgroundColor: P.bgSoft,
    borderWidth: 1,
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Значок файла внутри своего пузыря: подложка от него же, чтобы квадрат
  // не выглядел заплаткой другого цвета
  iconBoxOnDark: {
    backgroundColor: 'transparent',
    borderColor: P.onBubbleLine,
  },
  name: { ...T.meta, fontSize: 13.5, color: P.ink, fontFamily: FontFamily.medium, flex: 1 },
  nameOnDark: { color: P.onBubble },
}));
