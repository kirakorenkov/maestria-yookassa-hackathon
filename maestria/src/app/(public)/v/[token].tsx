import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Scissors } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { InitialsAvatar } from '@/components/initials-avatar';
import { EmptyState } from '@/components/empty-state';
import { FormSkeleton } from '@/components/skeletons';
import { PageMeta } from '@/components/page-meta';
import { PhotoViewer } from '@/components/photo-viewer';
import { ContentWidth, Radius, Space } from '@/constants/design';
import { getPassportByToken, type PublicPassport } from '@/features/orders/passport';
import { makeStyles, useTheme } from '@/features/theme/theme';

/**
 * Предел стороны фотографии.
 *
 * Одна фотография помещается целиком на экран телефона и не занимает весь
 * монитор; две встают в ряд. Число подобрано под колонку страницы (720):
 * 340 × 2 плюс отступ — ровно ряд из двух.
 */
const PHOTO_MAX = 340;

/**
 * Бирка вещи по ссылке — короткий адрес /v/<токен>.
 *
 * Единственная наша страница, которую человек отправляет сам: «смотри, что
 * мне сшили». Поэтому она открывается без входа и намеренно короткая — фото,
 * из чего сшито, как ухаживать и кто мастер. Больше здесь ничего нет, и это
 * не экономия: в заказе лежат имя клиента, его мерки и цена, и ни одному из
 * них на публичной странице не место.
 */
export default function PassportScreen() {
  const styles = useStyles();
  const { P } = useTheme();
  const router = useRouter();
  const { token } = useLocalSearchParams<{ token: string }>();

  const [passport, setPassport] = useState<PublicPassport | null>(null);
  const [loading, setLoading] = useState(true);
  const [openPhoto, setOpenPhoto] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    getPassportByToken(token).then((p) => {
      setPassport(p);
      setLoading(false);
    });
  }, [token]);

  if (loading) {
    return <FormSkeleton rows={4} />;
  }

  // Ссылку могли отозвать — это нормальное действие владельца, а не ошибка,
  // и говорить о нём надо спокойно
  if (!passport) {
    return (
      <View style={styles.center}>
        <EmptyState
          icon={Scissors}
          title="Страница недоступна"
          hint="Ссылку могли отозвать. Спросите у того, кто её прислал."
        />
      </View>
    );
  }

  const masterName = passport.master?.full_name ?? 'мастер';

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <PageMeta
        title={`${passport.title} — сшито в Maestria`}
        description={
          passport.fabric
            ? `${passport.title}. ${passport.fabric}. Сшил ${masterName}.`
            : `${passport.title}. Сшил ${masterName}.`
        }
      />

      {/* Фото открывается на весь экран: вещь показывают, чтобы её
          разглядели, а в плитке 340 точек шва не видно */}
      {passport.photos.length > 0 ? (
        <View style={styles.photos}>
          {passport.photos.map((url) => (
            <Pressable
              key={url}
              style={({ pressed }) => [styles.photoWrap, pressed && styles.photoPressed]}
              onPress={() => setOpenPhoto(url)}
              accessibilityRole="button"
              accessibilityLabel="Открыть фото"
            >
              <Image source={{ uri: url }} style={styles.photo} contentFit="cover" />
            </Pressable>
          ))}
        </View>
      ) : null}

      <Text style={styles.title}>{passport.title}</Text>

      {passport.note ? <Text style={styles.note}>{passport.note}</Text> : null}

      {passport.fabric ? <Row label="Состав" value={passport.fabric} /> : null}
      {passport.care ? <Row label="Уход" value={passport.care} /> : null}

      {/* Ради этой строки всё и затевалось: вещь понравилась — вот кто её
          сшил, и вот куда нажать */}
      {passport.master_id ? (
        <Pressable
          style={({ pressed }) => [styles.master, pressed && styles.masterPressed]}
          onPress={() => router.push(`/m/${passport.master_id}`)}
        >
          {passport.master?.avatar_url ? (
            <Image source={{ uri: passport.master.avatar_url }} style={styles.avatar} contentFit="cover" />
          ) : (
            <InitialsAvatar name={passport.master?.full_name} size={44} />
          )}
          <View style={styles.masterText}>
            <Text style={styles.masterLabel}>Сшил</Text>
            <Text style={styles.masterName}>{masterName}</Text>
          </View>
          <Text style={styles.masterLink}>Посмотреть работы</Text>
        </Pressable>
      ) : null}

      <Pressable style={styles.cta} onPress={() => router.push('/(public)/catalog')}>
        <Text style={styles.ctaText}>Найти мастера для себя</Text>
      </Pressable>

      <PhotoViewer url={openPhoto} onClose={() => setOpenPhoto(null)} />
    </ScrollView>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  const styles = useStyles();

  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: P.bg },
  container: {
    width: '100%',
    maxWidth: ContentWidth,
    alignSelf: 'center',
    padding: Space.xl,
    paddingBottom: 48,
    backgroundColor: P.bg,
    minHeight: '100%',
  },

  // Ряд с переносом, а не столбец: две-три фотографии подряд во всю ширину
  // превращали страницу в бесконечную ленту, и до состава ткани никто бы
  // не долистал
  photos: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: Space.sm,
    marginBottom: Space.xl,
  },
  /**
   * 3:4 — вертикальный кадр: одежду снимают в рост.
   *
   * Ширина ограничена. Без ограничения фотография занимала всю колонку —
   * 720 точек, то есть 960 в высоту, — и заголовок с составом уезжали за
   * нижний край экрана. Ровно та же ошибка была в ленте работ у мастера.
   */
  photoWrap: { width: '100%', maxWidth: PHOTO_MAX },
  photoPressed: { opacity: 0.85 },
  photo: {
    width: '100%',
    maxWidth: PHOTO_MAX,
    aspectRatio: 3 / 4,
    borderRadius: Radius.lg,
    backgroundColor: P.lineSoft,
  },

  title: { ...T.h1, marginBottom: Space.sm },
  note: { ...T.body, marginBottom: Space.lg },

  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Space.lg,
    paddingVertical: Space.md,
    borderBottomWidth: 1,
    borderBottomColor: P.lineSoft,
  },
  rowLabel: { ...T.meta, fontSize: 13.5 },
  rowValue: { ...T.meta, fontSize: 14, color: P.ink, flexShrink: 1, textAlign: 'right' },

  master: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    marginTop: Space.xl,
    padding: Space.md,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
  },
  masterPressed: { backgroundColor: P.bgSoft },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: P.lineSoft },
  avatarEmpty: { borderWidth: 1, borderColor: P.line },
  masterText: { flex: 1, gap: 2 },
  masterLabel: T.label,
  masterName: T.title,
  masterLink: { ...T.meta, fontSize: 13, color: P.ink, textDecorationLine: 'underline' },

  cta: {
    marginTop: Space.xl,
    paddingVertical: Space.md,
    alignItems: 'center',
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
  },
  ctaText: { ...T.button, color: P.ink },
}));
