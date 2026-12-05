import { type ReactNode } from 'react';
import { Text, View } from 'react-native';

import { FontFamily } from '@/constants/design';
import { makeStyles } from '@/features/theme/theme';

// Пилюля для отображения (не интерактивная). Используется в профиле, карточке мастера.
export function Tag({ label, icon }: { label: string; icon?: ReactNode }) {
  const styles = useStyles();

  return (
    <View style={styles.tag}>
      {icon}
      <Text style={styles.text}>{label}</Text>
    </View>
  );
}

// Контейнер с переносом пилюль на новую строку
export function TagRow({ children }: { children: ReactNode }) {
  const styles = useStyles();

  return <View style={styles.row}>{children}</View>;
}

const useStyles = makeStyles(({ P, T }) => ({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: P.lineSoft,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  text: { fontSize: 13, color: P.ink, fontFamily: FontFamily.medium },
}));
