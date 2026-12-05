import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { PageMeta } from '@/components/page-meta';
import { ContentWidth, Radius, Space } from '@/constants/design';
import { CatalogView } from '@/features/masters/CatalogView';
import { getMasters, getPortfolioByServiceAndCity } from '@/features/masters/masters';
import { type RecentWork } from '@/features/masters/masters';
import {
  citySlug,
  landingDescription,
  landingSlug,
  landingTitle,
  LANDING_SERVICES,
  parseLanding,
  type Landing,
} from '@/features/seo/landings';
import { makeStyles } from '@/features/theme/theme';

/**
 * Страница вида «пошив платьев на заказ в Москве».
 *
 * Человек ищет не площадку, а вещь: «сшить платье на заказ москва». Общая
 * витрина отвечает на такой запрос тем же, чем на все остальные, и
 * проигрывает страницам, где в заголовке стоит ровно то, что спросили.
 *
 * Под заголовком — тот же каталог, что и везде, но с уже поставленными
 * фильтрами: человек сказал город и вещь в самом запросе, переспрашивать
 * его формой значит заставлять сделать работу дважды.
 *
 * Внизу — ссылки на соседние страницы: другие вещи в этом же городе и
 * этот же вид работы в других городах. Так робот обходит все страницы, а
 * человек находит соседнюю, не возвращаясь в поиск.
 */
export default function LandingScreen() {
  const styles = useStyles();
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug: string }>();

  /**
   * Города берём из базы, а не из справочника.
   *
   * Страница «пошив пальто в Норильске» без единого мастера — обещание,
   * которого никто не выполнит. Пока города не приехали, разбирать адрес
   * не по чему, поэтому страница ждёт список.
   */
  const [cities, setCities] = useState<string[] | null>(null);
  /**
   * Работы по этому запросу — лента под заголовком.
   *
   * Страница отвечала на «сшить платье в Москве» списком имён с рейтингами,
   * и ни одного платья на ней не было. Человек пришёл смотреть вещи.
   */
  const [works, setWorks] = useState<RecentWork[]>([]);

  useEffect(() => {
    getMasters().then((list) => {
      const found = list
        .map((m) => m.profiles?.city?.trim())
        .filter((c): c is string => !!c);
      setCities([...new Set(found)]);
    });
  }, []);

  const landing: Landing | null = cities ? parseLanding(String(slug ?? ''), cities) : null;

  useEffect(() => {
    if (!landing) return;
    getPortfolioByServiceAndCity(landing.service, landing.city).then(setWorks);
    // Ключом — сам адрес: он меняется, когда человек уходит на соседнюю
    // страницу («пальто в Москве»), а объект landing собирается заново на
    // каждую отрисовку и в зависимости не годится
  }, [landing?.service, landing?.city, landing]);

  if (!cities) return null;

  // Города нет среди наших или вид работы незнакомый — уводим в каталог,
  // а не показываем пустую страницу с бодрым заголовком
  if (!landing) {
    return (
      <View style={styles.empty}>
        <PageMeta title="Страница не найдена" description="" />
        <Text style={styles.emptyTitle}>Такой страницы нет</Text>
        <Text style={styles.emptyText}>
          Возможно, в этом городе у нас пока нет мастеров. Посмотрите всех — в каталоге есть
          фильтр по городу.
        </Text>
        <Pressable style={styles.emptyBtn} onPress={() => router.push('/(public)/catalog')}>
          <Text style={styles.emptyBtnText}>Все мастера</Text>
        </Pressable>
      </View>
    );
  }

  const others = LANDING_SERVICES.filter((s) => s.slug !== landing.serviceSlug).slice(0, 5);
  const otherCities = cities.filter((c) => c !== landing.city).slice(0, 5);

  return (
    <>
      <PageMeta title={landingTitle(landing)} description={landingDescription(landing)} />

      <CatalogView
        initialCity={landing.city}
        initialService={landing.service}
        onOpenMaster={(id) => router.push({ pathname: '/m/[id]', params: { id } })}
        intro={
          <View style={styles.intro}>
            <Text style={styles.h1}>{landingTitle(landing)}</Text>
            <Text style={styles.lead}>
              Портные и ателье, которые сошьют {landing.genitive} по вашим меркам. Цена приходит
              строками — ткань, фурнитура, работа, — а примерки назначаются по ходу, пока вещь
              ещё можно поправить.
            </Text>

            {/* ——— что уже сшили по этому запросу ———
                Настоящие работы настоящих мастеров, а не сток: на странице
                «сшить платье» человек должен увидеть платья. Лента листается
                вбок и не занимает высоту, которая нужна списку мастеров.
                Работ нет — блока нет: пустая полоса хуже её отсутствия. */}
            {works.length > 0 ? (
              <View style={styles.works}>
                <Text style={styles.worksLabel}>Уже сшито в городе {landing.city}</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.worksRow}
                >
                  {works.map((work) => (
                    <Pressable
                      key={work.id}
                      style={styles.work}
                      onPress={() =>
                        router.push({ pathname: '/m/[id]', params: { id: work.master_id } })
                      }
                      accessibilityRole="button"
                      accessibilityLabel={work.title ?? 'Работа мастера'}
                    >
                      <Image
                        source={{ uri: work.photo_url }}
                        style={styles.workPhoto}
                        contentFit="cover"
                      />
                      <Text style={styles.workMaster} numberOfLines={1}>
                        {work.profiles?.full_name ?? 'Мастер'}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
              </View>
            ) : null}

            <View style={styles.links}>
              {others.length > 0 ? (
                <View style={styles.linkGroup}>
                  <Text style={styles.linkLabel}>Что ещё шьют в городе {landing.city}</Text>
                  <View style={styles.linkRow}>
                    {others.map((s) => (
                      <Pressable
                        key={s.slug}
                        onPress={() =>
                          router.push(`/poshiv/${landingSlug(s.slug, landing.city)}` as never)
                        }
                      >
                        <Text style={styles.link}>{s.service}</Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              ) : null}

              {otherCities.length > 0 ? (
                <View style={styles.linkGroup}>
                  <Text style={styles.linkLabel}>Пошив {landing.what} в других городах</Text>
                  <View style={styles.linkRow}>
                    {otherCities.map((c) => (
                      <Pressable
                        key={c}
                        onPress={() =>
                          router.push(
                            `/poshiv/${landing.serviceSlug}-${citySlug(c)}` as never,
                          )
                        }
                      >
                        <Text style={styles.link}>{c}</Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              ) : null}
            </View>
          </View>
        }
      />
    </>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  intro: {
    width: '100%',
    maxWidth: ContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Space.lg,
    paddingTop: Space.xl,
    gap: Space.md,
  },
  h1: { ...T.h1, fontSize: 28, lineHeight: 34 },
  lead: { ...T.body, fontSize: 15.5, lineHeight: 24, color: P.muted },

  /* ——— лента работ ——— */
  works: { gap: Space.sm, marginTop: Space.xs },
  worksLabel: { ...T.meta, fontSize: 12.5, textTransform: 'uppercase', letterSpacing: 0.4 },
  worksRow: { gap: Space.md, paddingRight: Space.lg },
  // Квадрат в 132 точки: на телефоне в ряд помещается два с половиной —
  // третий выглядывает и говорит, что ленту можно листать
  work: { width: 132, gap: Space.xs + 2 },
  workPhoto: { width: 132, height: 132, borderRadius: Radius.lg, backgroundColor: P.lineSoft },
  workMaster: { ...T.meta, fontSize: 12 },

  links: { gap: Space.lg, marginTop: Space.md },
  linkGroup: { gap: Space.sm },
  linkLabel: { ...T.meta, fontSize: 12.5, textTransform: 'uppercase', letterSpacing: 0.4 },
  linkRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.md },
  link: { ...T.body, fontSize: 14, color: P.brandOnTint },

  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Space.xl, gap: Space.md },
  emptyTitle: { ...T.h2, fontSize: 20 },
  emptyText: { ...T.meta, fontSize: 14, textAlign: 'center', maxWidth: 420 },
  emptyBtn: {
    paddingHorizontal: Space.xl,
    paddingVertical: Space.md,
    borderRadius: 999,
    backgroundColor: P.brand,
  },
  emptyBtnText: { ...T.body, fontSize: 15, color: P.onBrand },
}));
