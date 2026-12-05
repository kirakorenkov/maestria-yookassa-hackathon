import { Platform, Pressable, Switch, View } from 'react-native';

import { ControlHeight, Radius } from '@/constants/design';
import { makeStyles, useTheme } from '@/features/theme/theme';

export function Toggle({
  value,
  onValueChange,
  disabled,
  label,
}: {
  value: boolean;
  onValueChange: (next: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  const { P } = useTheme();
  const styles = useStyles();

  if (Platform.OS === 'web') {
    // Собственная дорожка позволяет обвести оба состояния системными
    // цветами, даже если браузер убрал заливку.
    return (
      <Pressable
        accessibilityRole="switch"
        accessibilityLabel={label}
        aria-checked={value}
        disabled={disabled}
        onPress={() => onValueChange(!value)}
        style={styles.control}
        {...{
          dataSet: { maestriaSwitch: 'true' },
          // RN Web обрабатывает пробел только для role=button.
          onKeyDown: (event: KeyboardEvent) => {
            if (event.key !== ' ' || disabled) return;
            event.preventDefault();
            if (!event.repeat) onValueChange(!value);
          },
        }}
      >
        <View style={[styles.track, value && styles.trackOn]} {...{ dataSet: { switchTrack: 'true' } }}>
          <View style={[styles.thumb, value && styles.thumbOn]} {...{ dataSet: { switchThumb: 'true' } }} />
        </View>
      </Pressable>
    );
  }

  return (
    <Switch
      value={value}
      onValueChange={onValueChange}
      disabled={disabled}
      trackColor={{ false: P.muted, true: P.ink }}
      thumbColor={value ? P.bg : P.surface}
      ios_backgroundColor={P.muted}
      accessibilityLabel={label}
    />
  );
}

const useStyles = makeStyles(({ P }) => ({
  control: { width: ControlHeight, height: ControlHeight, marginVertical: -8, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.md },
  track: { width: 40, height: 24, borderRadius: Radius.pill, borderWidth: 1, borderColor: P.muted, backgroundColor: P.bgSoft, justifyContent: 'center', paddingHorizontal: 2 },
  trackOn: { backgroundColor: P.ink, borderColor: P.ink },
  thumb: { width: 16, height: 16, borderRadius: Radius.pill, backgroundColor: P.muted },
  thumbOn: { backgroundColor: P.bg, transform: [{ translateX: 16 }] },
}));
