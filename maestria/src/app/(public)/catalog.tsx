import { useRouter } from 'expo-router';
import { Text, useWindowDimensions, View } from 'react-native';

import { PageMeta } from '@/components/page-meta';
import { usePageScroll } from '@/hooks/use-page-scroll';
import { ContentWidth, GridWidth, Radius, Space, WideScreen } from '@/constants/design';
import { CatalogView } from '@/features/masters/CatalogView';
import { makeStyles } from '@/features/theme/theme';

/**
 * Публичный каталог: тот же список, что во вкладке у клиента, но открывается
 * без входа и ведёт на публичную карточку мастера.
 *
 * Над списком — одна строка о том, чем это отличается от доски объявлений.
 * Гость приходит из поиска сразу сюда, минуя главную: каталог стоит в
 * sitemap отдельным адресом.
 *
 * Именно строка, а не блок с заголовком и пунктами: подробный рассказ уже
 * есть на публичной главной, и повторять его здесь значит заставлять
 * читать одно и то же дважды. Каталог — инструмент, к нему приходят
 * выбирать, а не читать.
 */
export default function PublicCatalogScreen() {
  const { width } = useWindowDimensions();
  usePageScroll(width < WideScreen);
  const router = useRouter();
  const styles = useStyles();

  return (
    <>
      <PageMeta
        title="Швейные мастера и ателье"
        description="Портные и ателье с портфолио, ценами и отзывами. Индивидуальный пошив, ремонт и переделка одежды — выберите мастера и отправьте заявку."
      />
      <CatalogView
        onOpenMaster={(id) => router.push({ pathname: '/m/[id]', params: { id } })}
        intro={
          <View style={styles.intro}>
            <Text style={styles.lead}>
              Портные и ателье, которые шьют по вашим меркам. Смета до начала работы, сроки и
              примерки — в заказе, а не в переписке.
            </Text>
          </View>
        }
      />
    </>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  // Песочная подложка отделяет «про площадку» от списка мастеров: линией
  // не обойтись — под ней сразу заголовок раздела, и две горизонтали подряд
  // читаются как сбой вёрстки
  intro: {
    backgroundColor: P.atelierPaper,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.lg,
    paddingVertical: Space.lg,
    paddingHorizontal: Space.lg + 2,
    marginBottom: Space.lg,
    maxWidth: GridWidth,
  },
  lead: { ...T.body, maxWidth: ContentWidth, lineHeight: 22 },
}));
