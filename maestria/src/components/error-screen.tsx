import { type ErrorBoundaryProps } from 'expo-router';
import { RotateCcw, TriangleAlert } from 'lucide-react-native';
import { useState } from 'react';
import { Platform, Pressable, ScrollView, Text, View } from 'react-native';

import { ContentWidth, ControlHeight, FontFamily, Radius, Space } from '@/constants/design';
import { makeStyles, useTheme } from '@/features/theme/theme';

/**
 * Что человек видит вместо белого экрана.
 *
 * До этого в приложении не было ни одного перехвата ошибок: любая ошибка в
 * отрисовке гасила экран целиком и молча. Человек видел белизну, ничего не
 * мог сделать и не мог рассказать нам, что случилось, — а мы не могли
 * повторить у себя то, что видно только у него и только с его данными.
 *
 * Поэтому здесь три вещи, и все три обязательны:
 *  1. Сказать словами, что сломалось приложение, а не его интернет и не он
 *     сам что-то нажал не то.
 *  2. Дать выход: «Попробовать снова» перерисовывает сломавшийся кусок, не
 *     перезагружая страницу и не теряя вход.
 *  3. Показать саму ошибку — по кнопке, мелким шрифтом. Обычному человеку
 *     она не нужна, а нам без неё нечего чинить: строчка «не удалось
 *     прочитать x у undefined» указывает на место точнее любого рассказа.
 */
export function ErrorScreen({ error, retry }: ErrorBoundaryProps) {
  const styles = useStyles();
  const { P } = useTheme();
  const [showDetails, setShowDetails] = useState(false);

  const details = [error?.message, error?.stack].filter(Boolean).join('\n\n');

  return (
    <View style={styles.page}>
      <View style={styles.card}>
        <View style={styles.icon}>
          <TriangleAlert size={22} color={P.brand} strokeWidth={1.8} />
        </View>

        <Text style={styles.title}>Здесь что-то сломалось</Text>
        <Text style={styles.text}>
          Это наша ошибка, а не ваша: экран не смог показаться. Вход и заказы на месте — можно
          попробовать открыть его заново.
        </Text>

        <Pressable
          style={({ pressed }) => [styles.retry, pressed && styles.retryPressed]}
          onPress={retry}
        >
          <RotateCcw size={16} color={P.onBrand} strokeWidth={2} />
          <Text style={styles.retryText}>Попробовать снова</Text>
        </Pressable>

        {/* Перезагрузка страницы — второй заход, когда первый не помог.
            Только в браузере: на телефоне такой кнопки взяться неоткуда */}
        {Platform.OS === 'web' ? (
          <Pressable
            style={styles.secondary}
            onPress={() => {
              if (typeof window !== 'undefined') window.location.reload();
            }}
          >
            <Text style={styles.secondaryText}>Перезагрузить страницу</Text>
          </Pressable>
        ) : null}

        <Pressable style={styles.detailsToggle} onPress={() => setShowDetails((v) => !v)}>
          <Text style={styles.detailsToggleText}>
            {showDetails ? 'Скрыть подробности' : 'Показать подробности для разработчика'}
          </Text>
        </Pressable>

        {showDetails ? (
          <ScrollView style={styles.detailsBox} contentContainerStyle={styles.detailsInner}>
            {/* Выделять и копировать текст ошибки должно быть можно: её
                присылают нам как есть, пересказ здесь бесполезен */}
            <Text style={styles.details} selectable>
              {details || 'Подробностей нет'}
            </Text>
          </ScrollView>
        ) : null}
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  page: {
    flex: 1,
    backgroundColor: P.bg,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Space.xl,
  },
  card: {
    width: '100%',
    maxWidth: Math.min(ContentWidth, 520),
    gap: Space.sm,
  },
  icon: {
    width: 44,
    height: 44,
    borderRadius: Radius.pill,
    backgroundColor: P.brandTint,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Space.xs,
  },
  title: { ...T.h1, fontSize: 24 },
  text: { ...T.body, fontSize: 15, lineHeight: 22, color: P.muted },

  retry: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    height: ControlHeight,
    borderRadius: Radius.md,
    backgroundColor: P.brand,
    marginTop: Space.md,
  },
  retryPressed: { backgroundColor: P.brandPress },
  retryText: { ...T.button, color: P.onBrand },

  secondary: { height: ControlHeight, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { ...T.button, color: P.muted },

  detailsToggle: { paddingVertical: Space.sm, alignItems: 'center' },
  detailsToggleText: { ...T.meta, fontSize: 12.5, color: P.faint },

  detailsBox: {
    maxHeight: 220,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    backgroundColor: P.bgSoft,
  },
  detailsInner: { padding: Space.md },
  details: {
    ...T.meta,
    fontSize: 11.5,
    lineHeight: 17,
    color: P.muted,
    fontFamily: Platform.OS === 'web' ? 'ui-monospace, SFMono-Regular, Menlo, monospace' : FontFamily.regular,
  },
}));
