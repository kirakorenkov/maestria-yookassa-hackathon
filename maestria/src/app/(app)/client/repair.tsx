import { Stack, useRouter } from 'expo-router';
import { ScrollView, Text, View } from 'react-native';

import { useScreenFrame } from '@/components/screen-width';
import { ContentWidth, Space } from '@/constants/design';
import { RepairPicker } from '@/features/masters/RepairPicker';
import { makeStyles } from '@/features/theme/theme';

/**
 * Ремонт глазами вошедшего клиента.
 *
 * Тот же выбор работы и та же цена, что на витрине, но внутри приложения.
 * Отправлять сюда человека на публичную страницу было бы неверно: он
 * оказался бы в другой половине сайта — с шапкой витрины вместо вкладок — и
 * искал бы дорогу назад.
 *
 * И это не «ещё один каталог»: за подшивом приходят чаще, чем за пошивом, а
 * до сих пор внутри приложения слова «ремонт» не было вовсе — только метка
 * у мастеров в каталоге, которую надо было сначала заметить.
 */
export default function ClientRepairScreen() {
  const styles = useStyles();
  const router = useRouter();
  useScreenFrame(styles.page);

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Stack.Screen options={{ title: 'Ремонт и переделка' }} />

      <Text style={styles.lead}>
        Подшить, ушить, заменить молнию. Мерки и смета для этого не нужны — выберите работу, и мы
        покажем, сколько за неё обычно берут.
      </Text>

      <View style={styles.body}>
        <RepairPicker
          onFind={(title) =>
            router.push({
              pathname: '/(app)/client/(tabs)/catalog',
              params: title ? { q: title } : {},
            })
          }
        />
      </View>
    </ScrollView>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  page: {
    width: '100%',
    maxWidth: ContentWidth + Space.lg * 2,
    alignSelf: 'center',
    padding: Space.lg,
    paddingBottom: 48,
    backgroundColor: P.bg,
  },
  lead: { ...T.body, marginBottom: Space.sm },
  body: { gap: Space.md },
}));
