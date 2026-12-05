import { useRouter } from 'expo-router';
import { Scissors } from 'lucide-react-native';
import { ScrollView, Text, useWindowDimensions, View } from 'react-native';

import { PageMeta } from '@/components/page-meta';
import { usePageScroll } from '@/hooks/use-page-scroll';
import { ContentWidth, Radius, Space, WideScreen } from '@/constants/design';
import { RepairPicker } from '@/features/masters/RepairPicker';
import { makeStyles, useTheme } from '@/features/theme/theme';

/**
 * Ремонт и переделка — отдельный вход с ценой до заявки.
 *
 * Пошив с нуля покупают раз в сезон, ремонт — постоянно: подшить брюки,
 * заменить молнию, ушить пиджак. Это же и самый частый первый заказ: отдать
 * незнакомому мастеру сорок тысяч за пальто страшно, восемьсот рублей за
 * подшив — нет. Кто принёс брюки и остался доволен, вернётся с пальто.
 *
 * Ремонт в приложении был и раньше — прайс у мастера, метка в каталоге,
 * заказ строкой из прайса. Не было главного: человеку снаружи это негде было
 * увидеть. Он приходит с одним вопросом — «сколько это стоит» — и до сих пор
 * ответ на него лежал за регистрацией.
 */
export default function PublicRepairScreen() {
  const { width } = useWindowDimensions();
  usePageScroll(width < WideScreen);
  const styles = useStyles();
  const { P } = useTheme();
  const router = useRouter();

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <PageMeta
        title="Ремонт и переделка одежды"
        description="Подшить брюки, заменить молнию, ушить по фигуре. Цены мастеров, сроки и запись без звонков — Maestria."
      />

      <View style={styles.card}>
        <View style={styles.head}>
          <Scissors size={18} color={P.brand} strokeWidth={2} />
          <Text style={styles.label}>Ремонт и переделка</Text>
        </View>

        <Text style={styles.h1}>Подшить, ушить, заменить молнию</Text>
        <Text style={styles.lead}>
          Мерки и смета для этого не нужны — нужна цена и мастер поблизости. Выберите работу:
          покажем, сколько за неё обычно берут.
        </Text>

        <RepairPicker
          onFind={(title) =>
            router.push({
              pathname: '/(public)/catalog',
              // Каталог умеет принимать запрос строкой — отдаём ему название
              // работы, чтобы человеку не пришлось набирать его второй раз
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
    paddingBottom: 64,
    backgroundColor: P.bg,
  },

  // Карточка, а не голая колонка: экран короткий, и без рамки он выглядит
  // обрывком страницы, с которой что-то не догрузилось
  card: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
    padding: Space.xl,
    gap: Space.md,
    marginTop: Space.xl,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: Space.sm },
  label: { ...T.label, color: P.brandOnTint },
  h1: { ...T.h1, fontSize: 28, lineHeight: 34, marginTop: Space.xs },
  lead: { ...T.body, maxWidth: 560 },
}));
