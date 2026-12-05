import { type NativeStackHeaderProps } from 'expo-router/build/react-navigation/native-stack/types';
import { type ReactNode } from 'react';
import { Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BackButton, BackButtonSize, useCanGoBack } from '@/components/back-button';
import { useHeaderFrame } from '@/components/screen-width';
import { Space, WideScreen } from '@/constants/design';
import { makeStyles } from '@/features/theme/theme';

export function AppHeader({ options, route }: NativeStackHeaderProps) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const frame = useHeaderFrame(route.key);
  const canGoBack = useCanGoBack();
  const title = options.title?.trim();

  if (!title && !canGoBack) return null;

  return (
    <View style={[styles.wrap, { paddingTop: insets.top + Space.md }]}>
      <View style={[styles.frame, frame]}>
        <ScreenHeading title={title} />
      </View>
    </View>
  );
}

export function ScreenHeading({ title, subtitle, right }: {
  title?: string;
  subtitle?: string;
  right?: ReactNode;
}) {
  const styles = useStyles();
  const { width } = useWindowDimensions();

  return (
    <View style={styles.row}>
      <BackButton />
      {title ? (
        <View style={styles.copy}>
          <View style={styles.titleLine}>
            <Text accessibilityRole="header" style={[styles.title, width < WideScreen && styles.titleNarrow]} numberOfLines={2}>
              {title}
            </Text>
          </View>
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        </View>
      ) : null}
      {right}
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  wrap: { backgroundColor: P.bg, paddingBottom: Space.md },
  frame: { width: '100%' },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: Space.md },
  copy: { flex: 1, minWidth: 0 },
  // Дополнительная строка не меняет положение стрелки относительно названия.
  titleLine: { minHeight: BackButtonSize, justifyContent: 'center' },
  title: { ...T.h1 },
  titleNarrow: { fontSize: 24 },
  subtitle: { ...T.meta, marginTop: Space.xs },
}));
