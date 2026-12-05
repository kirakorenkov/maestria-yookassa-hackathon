import { Image } from 'expo-image';
import { Shirt, Star, X } from 'lucide-react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/action-button';
import { StarPicker } from '@/components/rating';
import { useScreenFrame } from '@/components/screen-width';
import { InitialsAvatar } from '@/components/initials-avatar';
import { ControlHeight, FontFamily, FormWidth, Radius, Space, WideScreen } from '@/constants/design';

import { PhotoViewer, usePhotoOpener } from '@/components/photo-viewer';
import { useAuth } from '@/features/auth/auth-context';
import { getMyOrderById } from '@/features/orders/orders';
import { getStages } from '@/features/orders/stages';
import { thingTitle } from '@/features/orders/things';
import { formatPastDay } from '@/lib/dates';
import { createReview } from '@/features/reviews/reviews';
import { useResolvedPhotos } from '@/hooks/use-resolved-photos';
import { pickImageBase64 } from '@/lib/image-picker';
import { uploadImage } from '@/lib/storage';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { humanError } from '@/lib/errors';

const MAX_PHOTOS = 3;

/** Слово под звёздами: число без слова читается как оценка экзамена */
const RATING_WORD = ['', 'Плохо', 'Так себе', 'Нормально', 'Хорошо', 'Отлично'];

/**
 * Готовые слова для отзыва.
 *
 * Пустое поле «расскажите подробнее» заполняли единицы: писать о швах и
 * сроках своими словами трудно, а отзыв без слов мало говорит следующему
 * клиенту. Готовые слова ставят в одно нажатие — и в отзыве появляется
 * то, по чему мастера на самом деле выбирают.
 *
 * Для высокой и низкой оценки наборы разные: «сидит по фигуре» под двумя
 * звёздами звучало бы издёвкой. Выбранные слова идут в начало текста
 * отзыва — отдельного места в базе им не нужно.
 */
const GOOD_TAGS = ['Точно в срок', 'Сидит по фигуре', 'Аккуратные швы', 'Приятно общаться', 'Цена по делу'];
const BAD_TAGS = ['Сорван срок', 'Не по размеру', 'Небрежные швы', 'Трудно связаться', 'Дороже, чем договаривались'];

export default function ReviewScreen() {
  const styles = useStyles();
  const { P } = useTheme();

  const {
    orderId,
    masterId: masterIdParam,
    masterName: masterNameParam,
    rating: preset,
  } = useLocalSearchParams<{
    orderId: string;
    masterId?: string;
    masterName?: string;
    /** Оценка, уже поставленная в уведомлении: экран открывается с ней */
    rating?: string;
  }>();
  const { session } = useAuth();
  const router = useRouter();

  /**
   * Заказ целиком — кому и за что отзыв.
   *
   * Раньше экран знал только то, что пришло в адресе. Открытый по ссылке без
   * мастера (из уведомления, из закладки), он молча не отправлял отзыв:
   * кнопка нажималась, и ничего не происходило. А даже с мастером в адресе
   * человек не видел, за какую вещь ставит оценку, — особенно странно, когда
   * у одного мастера было два заказа.
   */
  const [order, setOrder] = useState<{
    masterId: string;
    masterName?: string;
    item?: string;
    number?: number;
    finishedAt?: string;
    /** Снимок вещи: сначала «готово» из этапов, потом любой этап, потом референс */
    cover?: string;
  } | null>(null);
  useEffect(() => {
    if (!orderId) return;
    let alive = true;
    Promise.all([getMyOrderById(orderId), getStages(orderId)]).then(([o, stages]) => {
      if (!alive || !o) return;
      // Тот же порядок, что в «Моих вещах»: сначала кадр готовой вещи, потом
      // любой этап работы, и только потом референс из заявки — он показывает
      // не вещь, а то, чего человек хотел
      const ready = stages.find((st) => st.stage === 'ready')?.photo_urls ?? [];
      const any = stages.flatMap((st) => st.photo_urls);
      setOrder({
        masterId: o.master_id,
        masterName: o.master?.full_name ?? undefined,
        item: thingTitle(o.description ?? '') || undefined,
        number: o.number,
        finishedAt: o.completed_at ?? o.updated_at ?? undefined,
        cover: ready[0] ?? any[0] ?? o.photo_urls?.[0] ?? undefined,
      });
    });
    return () => {
      alive = false;
    };
  }, [orderId]);
  const masterId = masterIdParam ?? order?.masterId;
  const masterName = masterNameParam ?? order?.masterName;

  /**
   * 0 — оценка ещё не выбрана.
   *
   * Кроме случая, когда человек уже нажал звезду в уведомлении: тогда экран
   * открывается с ней, и остаётся одно нажатие — «Отправить». Ради этого
   * пути звёзды в уведомлении и появились: до него до пяти звёзд было три
   * экрана, и отзывов почти не оставляли.
   */
  const [rating, setRating] = useState(() => {
    const n = Number(preset);
    return Number.isInteger(n) && n >= 1 && n <= 5 ? n : 0;
  });
  // Фото на весь экран — с полётом из плитки (см. components/photo-viewer)
  const photo = usePhotoOpener();

  const [text, setText] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const { width } = useWindowDimensions();
  const wide = width >= WideScreen;
  const insets = useSafeAreaInsets();
  const tagSet = rating >= 4 ? GOOD_TAGS : BAD_TAGS;

  /** Оценку поменяли через границу «хорошо/плохо» — слова другого набора снимаем */
  function pickRating(v: number) {
    if (v >= 4 !== rating >= 4) setTags([]);
    setRating(v);
  }
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  useScreenFrame(submitted ? styles.successContainer : [styles.page, wide && styles.pageWide]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Фото отзыва лежат в закрытом бакете — ссылки надо подписать.
  // Хук стоит до раннего return с экраном «спасибо»: иначе на нём число
  // хуков изменится, и React упадёт.
  const shownPhotos = useResolvedPhotos(photos);
  const [coverUrl] = useResolvedPhotos(order?.cover ? [order.cover] : []);

  async function handleAddPhoto() {
    if (photos.length >= MAX_PHOTOS || !session) return;
    setErrorMsg(null);

    const image = await pickImageBase64();
    if (!image) return;

    setUploading(true);
    // Открытая корзина, а не order-photos: отзыв показывают гостям в каталоге
    // и на странице мастера, и подписанная ссылка у них не работает — фото
    // просто не появлялось. Путь начинается с id автора: так правило доступа
    // разрешает писать только в свою папку
    const path = `${session.user.id}/${Date.now()}.${image.ext}`;
    const { url, error } = await uploadImage('review-photos', path, image.base64, image.ext, false);
    setUploading(false);

    if (error || !url) {
      setErrorMsg(`Не удалось загрузить фото: ${error?.message ?? 'неизвестная ошибка'}`);
      return;
    }
    setPhotos((prev) => [...prev, url]);
  }

  async function handleSubmit() {
    if (!session || !orderId || !masterId) return;
    setErrorMsg(null);

    if (rating === 0) {
      setErrorMsg('Поставьте оценку — от 1 до 5 звёзд.');
      return;
    }

    setSubmitting(true);
    const { error } = await createReview({
      orderId,
      clientId: session.user.id,
      masterId,
      rating,
      text: [tags.length > 0 ? `${tags.join(', ')}.` : '', text.trim()].filter(Boolean).join('\n'),
      photoUrls: photos,
    });
    setSubmitting(false);

    if (error) {
      setErrorMsg(`Не удалось отправить отзыв. ${humanError(error)}`);
      return;
    }
    setSubmitted(true);
  }

  if (submitted) {
    return (
      <>
        <Stack.Screen options={{ title: 'Спасибо!' }} />
        <View style={styles.successContainer}>
          <View style={styles.successStars}>
            {Array.from({ length: rating }).map((_, i) => (
              <Star key={i} size={22} strokeWidth={1.5} color={P.brand} fill={P.brand} />
            ))}
          </View>
          <Text style={styles.successTitle}>Отзыв отправлен!</Text>
          <Text style={styles.successText}>
            Спасибо! Ваша оценка уже учтена в рейтинге мастера.
          </Text>
          <Pressable style={styles.submitBtn} onPress={() => router.back()}>
            <Text style={styles.submitText}>Готово</Text>
          </Pressable>
        </View>
      </>
    );
  }

  /* Вещь, за которую ставят оценку. На телефоне — строкой сверху, на
     мониторе — крупно слева: смотришь на вещь и оцениваешь её, а не
     абстрактную «работу» */
  const item = (
    <View style={[styles.item, wide && styles.itemWide]}>
      <View style={[styles.cover, wide && styles.coverWide]}>
        {coverUrl ? (
          <Image source={{ uri: coverUrl }} style={StyleSheetFill} contentFit="cover" />
        ) : (
          <Shirt size={wide ? 40 : 24} color={P.faint} strokeWidth={1.5} />
        )}
      </View>
      <View style={[styles.itemText, wide && styles.itemTextWide]}>
        <Text style={[styles.itemName, wide && styles.itemNameWide]} numberOfLines={3}>
          {order?.item ?? 'Ваш заказ'}
        </Text>
        {order?.number ? (
          <Text style={styles.itemMeta}>
            Заказ №{order.number}
            {order.finishedAt ? ` · сдан ${formatPastDay(order.finishedAt)}` : ''}
          </Text>
        ) : null}
        {masterName ? (
          <View style={styles.master}>
            <InitialsAvatar name={masterName} size={24} />
            <Text style={styles.masterName} numberOfLines={1}>
              {masterName}
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );

  const submit = (
    <View style={[styles.submitRow, wide && styles.submitRowWide]}>
      <ActionButton
        label="Отправить отзыв"
        busyLabel="Отправляем…"
        onPress={handleSubmit}
        busy={submitting}
        disabled={uploading}
        disabledNote="Дождитесь, пока загрузятся фотографии"
        style={wide ? styles.submitBtnWide : undefined}
      />
      <Text style={[styles.submitNote, wide && styles.submitNoteWide]}>
        Отзыв увидят все, кто смотрит карточку мастера
      </Text>
    </View>
  );

  const form = (
    <View style={[styles.form, wide && styles.formWide]}>
      <Text style={[styles.question, wide && styles.questionWide]}>Как вам вещь?</Text>

      <View style={[styles.stars, wide && styles.starsWide]}>
        <StarPicker value={rating} onPick={pickRating} size={wide ? 44 : 40} />
        {rating > 0 ? <Text style={styles.word}>{RATING_WORD[rating]}</Text> : null}
      </View>

      {/* Слова появляются после оценки: до неё непонятно, какой набор
          показывать, а десять кнопок сразу отвлекают от звёзд */}
      {rating > 0 ? (
        <View style={[styles.tags, wide && styles.tagsWide]}>
          {tagSet.map((t) => {
            const on = tags.includes(t);
            return (
              <Pressable
                key={t}
                style={({ pressed }) => [styles.tag, on && styles.tagOn, pressed && styles.pressed]}
                onPress={() => setTags((prev) => (on ? prev.filter((x) => x !== t) : [...prev, t]))}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
              >
                <Text style={[styles.tagText, on && styles.tagTextOn]}>{t}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      <Text style={styles.label}>Пара слов от себя · необязательно</Text>
      <TextInput
        style={styles.textArea}
        placeholder="Что понравилось, что можно было сделать иначе"
        placeholderTextColor={P.faint}
        value={text}
        onChangeText={setText}
        multiline
      />

      <Text style={styles.label}>Фото в вещи</Text>
      <View style={styles.photoRow}>
        {photos.map((uri, index) => (
          <View key={uri} style={styles.thumbWrap}>
            {/* Подписанная ссылка, а не та, что вернула загрузка */}
            {shownPhotos[index] ? (
              // Нажатие открывает фото: на плитке не проверить, то ли приложено
              <Pressable
                ref={photo.bind(shownPhotos[index]!)}
                onPress={() => photo.open(shownPhotos[index]!, shownPhotos[index]!)}
              >
                <Image source={{ uri: shownPhotos[index]! }} style={styles.thumb} contentFit="cover" />
              </Pressable>
            ) : (
              <View style={styles.thumb} />
            )}
            <Pressable
              style={styles.removeBtn}
              onPress={() => setPhotos((prev) => prev.filter((_, i) => i !== index))}
              accessibilityRole="button"
              accessibilityLabel="Убрать фото"
            >
              <X size={14} color={P.onFill} strokeWidth={2} />
            </Pressable>
          </View>
        ))}
        {photos.length < MAX_PHOTOS && (
          <Pressable
            style={({ pressed }) => [styles.addPhoto, pressed && styles.pressed]}
            onPress={handleAddPhoto}
            disabled={uploading}
            accessibilityRole="button"
          >
            {uploading ? (
              <ActivityIndicator />
            ) : (
              <>
                <Text style={styles.addPhotoPlus}>+</Text>
                <Text style={styles.addPhotoText}>Фото</Text>
              </>
            )}
          </Pressable>
        )}
      </View>
      <Text style={styles.photoHint}>Снимок в вещи — самое убедительное для тех, кто выбирает мастера</Text>

      {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}

      {wide ? submit : null}
    </View>
  );

  return (
    <>
      <Stack.Screen options={{ title: 'Отзыв' }} />
      <View style={styles.root}>
        <ScrollView contentContainerStyle={[styles.page, wide && styles.pageWide]}>
          {wide ? (
            <View style={styles.columns}>
              {item}
              {form}
            </View>
          ) : (
            <>
              {item}
              {form}
            </>
          )}
        </ScrollView>

        {/* На телефоне кнопка внизу экрана: форма длиннее экрана, и
            прокручивать до кнопки после звёзд — лишний шаг */}
        {!wide ? (
          <View style={[styles.dock, { paddingBottom: Math.max(insets.bottom, Space.lg) }]}>
            {submit}
          </View>
        ) : null}
      </View>

      <PhotoViewer url={photo.url} from={photo.from} onClose={photo.close} />
    </>
  );
}

/** Картинка во весь родитель — как StyleSheet.absoluteFill, но без импорта */
const StyleSheetFill = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 } as const;

const useStyles = makeStyles(({ P, T }) => ({
  root: { flex: 1, backgroundColor: P.bg },
  page: {
    width: '100%',
    maxWidth: FormWidth + Space.xl * 2,
    alignSelf: 'center',
    paddingHorizontal: Space.lg,
    paddingTop: Space.md,
    paddingBottom: Space.xl,
  },
  pageWide: { maxWidth: 1040 + 80, paddingHorizontal: 40, paddingTop: 36, alignSelf: 'flex-start' },
  columns: { flexDirection: 'row', alignItems: 'flex-start', gap: 48 },

  // ——— вещь ———
  item: {
    flexDirection: 'row',
    gap: Space.md + 2,
    padding: Space.md,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
  },
  itemWide: { flexDirection: 'column', width: 360, padding: 0, borderWidth: 0, gap: Space.lg },
  cover: {
    width: 84,
    height: 104,
    borderRadius: Radius.md,
    backgroundColor: P.shareSupplies,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  coverWide: { width: 360, height: 450, borderRadius: Radius.xl },
  itemText: { flex: 1, minWidth: 0, gap: Space.xs },
  itemTextWide: { flex: 0 },
  itemName: { ...T.title, fontSize: 16, lineHeight: 21 },
  itemNameWide: { fontSize: 19, lineHeight: 25 },
  itemMeta: { ...T.meta, fontSize: 13 },
  master: { flexDirection: 'row', alignItems: 'center', gap: Space.sm, marginTop: Space.xs },
  masterName: { ...T.meta, fontSize: 13.5, color: P.muted, flexShrink: 1 },

  // ——— оценка ———
  form: { gap: Space.sm },
  formWide: { flex: 1, minWidth: 0 },
  question: { ...T.h1, fontSize: 22, textAlign: 'center', marginTop: Space.xl, marginBottom: Space.xs },
  questionWide: { fontSize: 30, textAlign: 'left', marginTop: 0 },
  stars: { alignItems: 'center', gap: Space.sm },
  starsWide: { flexDirection: 'row', alignItems: 'center', gap: Space.md },
  word: { ...T.body, fontFamily: FontFamily.medium, color: P.ink },
  tags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: Space.sm - 1,
    marginTop: Space.sm,
    marginBottom: Space.sm,
  },
  tagsWide: { justifyContent: 'flex-start', marginTop: Space.md, marginBottom: Space.md },
  tag: {
    paddingVertical: Space.sm,
    paddingHorizontal: Space.md,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: P.line,
  },
  // Выбранное — чёрным, как все выборы в приложении: бордо — это действие
  tagOn: { backgroundColor: P.fill, borderColor: P.fill },
  tagText: { ...T.meta, fontSize: 13.5, color: P.muted },
  tagTextOn: { color: P.onFill, fontFamily: FontFamily.medium },
  pressed: { opacity: 0.75 },

  label: { ...T.label, marginTop: Space.lg },
  textArea: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.lg,
    padding: Space.lg - 2,
    fontFamily: FontFamily.regular,
    // 16 — иначе Safari на iPhone увеличивает страницу при фокусе
    fontSize: 16,
    lineHeight: 23,
    color: P.ink,
    backgroundColor: P.surface,
    minHeight: 96,
    textAlignVertical: 'top',
  },
  photoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm + 2 },
  photoHint: { ...T.meta, fontSize: 12.5, color: P.faint },
  thumbWrap: { position: 'relative' },
  thumb: { width: 88, height: 88, borderRadius: Radius.lg, backgroundColor: P.lineSoft },
  removeBtn: {
    /**
     * 28, а не 22: крестик снятия фото — самая мелкая цель в форме, и стоит
     * он в углу плитки, где палец и так задевает соседнюю.
     */
    position: 'absolute',
    top: -8,
    right: -8,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: P.fill,
    borderWidth: 2,
    borderColor: P.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addPhoto: {
    width: 88,
    height: 88,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: P.line,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  addPhotoPlus: { fontSize: 22, lineHeight: 24, color: P.muted },
  addPhotoText: { ...T.meta, fontSize: 12.5, color: P.ink, fontFamily: FontFamily.medium },
  error: { ...T.meta, color: P.danger, marginTop: Space.sm },

  // ——— отправка ———
  dock: {
    paddingHorizontal: Space.lg,
    paddingTop: Space.md,
    borderTopWidth: 1,
    borderTopColor: P.lineSoft,
    backgroundColor: P.bg,
  },
  submitRow: { width: '100%', maxWidth: FormWidth, alignSelf: 'center', gap: Space.sm },
  submitRowWide: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.lg,
    marginTop: Space.xl,
    alignSelf: 'flex-start',
    maxWidth: undefined,
  },
  submitBtnWide: { width: 260 },
  submitNote: { ...T.meta, fontSize: 12.5, color: P.faint, textAlign: 'center' },
  submitNoteWide: { textAlign: 'left', flexShrink: 1 },
  submitBtn: {
    marginTop: Space.xl,
    backgroundColor: P.brand,
    borderRadius: Radius.md,
    height: ControlHeight + 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitText: { ...T.button, color: P.onBrand },
  disabled: { opacity: 0.5 },
  successContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: Space.md,
    padding: Space.xl,
    backgroundColor: P.bg,
  },
  successStars: { flexDirection: 'row', gap: Space.xs },
  successTitle: { ...T.h1, fontSize: 24 },
  successText: { ...T.body, textAlign: 'center', marginBottom: Space.md },
}));
