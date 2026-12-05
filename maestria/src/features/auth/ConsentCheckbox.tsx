import { useRouter } from 'expo-router';
import { Check } from 'lucide-react-native';
import { Pressable, Text, View } from 'react-native';

import { FontFamily, Radius, Space } from '@/constants/design';
import { makeStyles, useTheme } from '@/features/theme/theme';

/**
 * Согласие на обработку персональных данных.
 *
 * Галочка НЕ отмечена по умолчанию и это не оплошность: по 152-ФЗ согласие
 * должно быть действием человека. Заранее проставленная галочка согласием
 * не считается.
 */
export function ConsentCheckbox({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();
  const router = useRouter();

  return (
    <View style={styles.row}>
      <Pressable
        onPress={() => onChange(!checked)}
        style={[styles.box, checked && styles.boxChecked]}
        hitSlop={8}
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
      >
        {checked ? <Check size={13} color={P.onBrand} strokeWidth={3} /> : null}
      </Pressable>

      <Text style={styles.text}>
        <Text onPress={() => onChange(!checked)}>Я согласен с обработкой персональных данных и принимаю </Text>
        <Text style={styles.link} onPress={() => router.push('/(public)/privacy')}>
          политику конфиденциальности
        </Text>
      </Text>
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: Space.sm + 2, marginBottom: Space.lg },
  box: {
    width: 20,
    height: 20,
    borderRadius: Radius.sm - 2,
    borderWidth: 1,
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  boxChecked: { backgroundColor: P.brand, borderColor: P.brand },
  text: { ...T.meta, flex: 1, fontSize: 13, lineHeight: 19 },
  link: {
    color: P.ink,
    fontFamily: FontFamily.semibold,
    textDecorationLine: 'underline',
  },
}));
