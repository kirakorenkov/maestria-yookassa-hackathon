import { Image } from 'expo-image';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Check, ChevronRight, Copy, Lock, X } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';

import { ActionButton } from '@/components/action-button';
import { useScreenFrame } from '@/components/screen-width';
import { ControlHeight, FontFamily, FormWidth, Radius, Space } from '@/constants/design';
import { useAuth } from '@/features/auth/auth-context';
import { getOrderById } from '@/features/orders/orders';
import {
  getPassportByOrder,
  passportUrl,
  savePassport,
  setPassportPublic,
  type ItemPassport,
} from '@/features/orders/passport';
import {
  allowShowcase,
  getShowcaseForOrder,
  revokeShowcase,
  type ShowcaseItem,
} from '@/features/orders/showcase';
import { PassportQr } from '@/features/orders/PassportQr';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { FormSkeleton } from '@/components/skeletons';
import { pickImageBase64 } from '@/lib/image-picker';
import { webHit } from '@/lib/press';
import { uploadImage } from '@/lib/storage';

const MAX_PHOTOS = 5;

/**
 * Бирка вещи глазами клиента.
 *
 * Состав и уход пишет мастер: он покупал ткань и знает, что с ней можно
 * делать, а клиент чаще всего не знает. Клиенту остаётся своё — фотографии,
 * пара слов — и решение, открывать ли ссылку. Публиковать вещь за человека
 * нельзя, поэтому это отдельное действие и отдельная кнопка.
 *
 * Заказ сюда не переносится: в нём имя, мерки, цена и переписка.
 */
export default function PassportEditScreen() {
  const styles = useStyles();
  const { P } = useTheme();
  useScreenFrame(styles.container);
  const router = useRouter();
  const { session } = useAuth();
  const { orderId } = useLocalSearchParams<{ orderId: string }>();

  const [passport, setPassport] = useState<ItemPassport | null>(null);
  const [masterId, setMasterId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  /** Разрешение показать вещь мастеру и на витрине */
  const [showcase, setShowcase] = useState<ShowcaseItem | null>(null);
  const [showcaseBusy, setShowcaseBusy] = useState(false);

  const [title, setTitle] = useState('');
  const [fabric, setFabric] = useState('');
  const [care, setCare] = useState('');
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);

  useFocusEffect(
    useCallback(() => {
      if (!orderId) return;
      getShowcaseForOrder(orderId).then(setShowcase);
      Promise.all([getPassportByOrder(orderId), getOrderById(orderId)]).then(([p, order]) => {
        setMasterId(order?.master_id ?? null);
        if (p) {
          setPassport(p);
          setTitle(p.title);
          setFabric(p.fabric ?? '');
          setCare(p.care ?? '');
          setNote(p.note ?? '');
          setPhotos(p.photos);
        } else if (order) {
          // Название подставляем из описания заявки: человек уже писал, что
          // он хочет, и заново формулировать это скучно
          setTitle(order.description.split('\n')[0].slice(0, 60));
        }
        setLoading(false);
      });
    }, [orderId]),
  );

  async function handleAddPhoto() {
    if (photos.length >= MAX_PHOTOS || !session) return;
    setError(null);

    const image = await pickImageBase64();
    if (!image) return;

    setUploading(true);
    const path = `${session.user.id}/${Date.now()}.${image.ext}`;
    const { url, error: upErr } = await uploadImage(
      'passport-photos',
      path,
      image.base64,
      image.ext,
      false,
    );
    setUploading(false);

    if (upErr || !url) {
      setError(`Не удалось загрузить фото: ${upErr?.message ?? 'неизвестная ошибка'}`);
      return;
    }
    setPhotos((prev) => [...prev, url]);
  }

  async function handleSave() {
    if (!orderId || !masterId || !title.trim()) return;
    setSaving(true);
    setError(null);

    const { data, error: dbErr } = await savePassport({
      orderId,
      masterId,
      title: title.trim(),
      // Пишем как есть: это поля мастера, клиент их не редактирует —
      // отправляем обратно то, что пришло, чтобы не затереть чужую работу
      fabric: fabric.trim() || null,
      care: care.trim() || null,
      note: note.trim() || null,
      photos,
    });
    setSaving(false);

    if (dbErr || !data) {
      setError('Не удалось сохранить. Попробуйте ещё раз.');
      return;
    }
    setPassport(data as ItemPassport);
  }

  async function handleTogglePublic() {
    if (!passport) return;
    setSaving(true);
    const { data, error: dbErr } = await setPassportPublic(passport.id, !passport.public_token);
    setSaving(false);

    if (dbErr || !data) {
      setError('Не удалось изменить доступ. Попробуйте ещё раз.');
      return;
    }
    setPassport(data as ItemPassport);
    setCopied(false);
  }

  function handleCopy() {
    if (!passport?.public_token) return;
    const url = passportUrl(passport.public_token);
    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(url).then(() => setCopied(true));
    }
  }

  /**
   * Разрешить или отозвать показ вещи.
   *
   * Фотографии копируются снимком: клиент может позже переснять бирку или
   * удалить кадр, и портфолио мастера от этого меняться не должно.
   */
  async function handleShowcase() {
    if (!orderId || !session || !masterId) return;
    setShowcaseBusy(true);
    setError(null);

    if (showcase) {
      const { error: e } = await revokeShowcase(orderId);
      setShowcaseBusy(false);
      if (e) return setError('Не удалось убрать разрешение. Попробуйте ещё раз.');
      setShowcase(null);
      return;
    }

    const { error: e } = await allowShowcase({
      orderId,
      clientId: session.user.id,
      masterId,
      photos,
      title: title.trim(),
    });
    setShowcaseBusy(false);
    if (e) return setError('Не удалось сохранить разрешение. Попробуйте ещё раз.');
    setShowcase(await getShowcaseForOrder(orderId));
  }

  if (loading) {
    return (
      <>
        <Stack.Screen options={{ title: 'Бирка вещи' }} />
        <FormSkeleton rows={4} />
      </>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: 'Бирка вещи' }} />

      {/**
       * Состав и уход у клиента — ТОЛЬКО ЧТЕНИЕ.
       *
       * Здесь были такие же поля ввода, как у остальных, и это была главная
       * ошибка экрана: клиент видел пустую строку «Состав ткани» и понимал
       * её как «заполни». А состава он не знает — ткань покупал мастер.
       * Незаполненное мастером и незаполненное клиентом выглядели
       * одинаково, потому что и то и другое было серым плейсхолдером.
       *
       * Теперь это два разных состояния и оба сказаны словами: либо бирка
       * от мастера, подписанная его именем, либо ожидание с объяснением,
       * почему пишет он, а не вы.
       */}
      {fabric || care ? (
        <View style={styles.fromMaster}>
          <View style={styles.fromMasterHead}>
            <Lock size={13} color={P.faint} strokeWidth={2} />
            <Text style={styles.fromMasterTitle}>Заполнил мастер</Text>
          </View>

          {fabric ? (
            <View style={styles.fromMasterRow}>
              <Text style={styles.fromMasterKey}>Состав</Text>
              <Text style={styles.fromMasterValue}>{fabric}</Text>
            </View>
          ) : null}

          {/* Уход — подписью сверху и текстом под ней: он длинный и в строку
              «ключ — значение» не встаёт */}
          {care ? (
            <View style={styles.fromMasterBlock}>
              <Text style={styles.fromMasterKey}>Уход</Text>
              <Text style={styles.fromMasterCare}>{care}</Text>
            </View>
          ) : null}
        </View>
      ) : (
        <View style={styles.waitingMaster}>
          <Text style={styles.waitingTitle}>Состав и уход напишет мастер</Text>
          <Text style={styles.waitingText}>
            Он покупал ткань — только он знает, что с этой вещью можно делать. Фотографии и своё
            описание можно добавить не дожидаясь его.
          </Text>
          <Pressable
            style={[styles.waitingLink, webHit(6)]}
            onPress={() =>
              router.push({
                pathname: '/(app)/client/chat/[orderId]',
                params: { orderId: String(orderId) },
              })
            }
            hitSlop={6}
          >
            <Text style={styles.waitingLinkText}>Напомнить в переписке</Text>
            <ChevronRight size={14} color={P.muted} strokeWidth={2} />
          </Pressable>
        </View>
      )}

      {/* ——— фотографии ——— */}
      <View style={styles.sectionHead}>
        <Text style={styles.label}>Фотографии</Text>
        <Text style={styles.counter}>
          {photos.length} из {MAX_PHOTOS}
        </Text>
      </View>
      <Text style={styles.hint}>
        Фото из заказа сюда не попадают — выберите те, что готовы показать.
      </Text>
      <View style={styles.photos}>
        {photos.map((url) => (
          <View key={url} style={styles.photoWrap}>
            <Image source={{ uri: url }} style={styles.photo} contentFit="cover" />
            <Pressable
              style={styles.remove}
              onPress={() => setPhotos((prev) => prev.filter((u) => u !== url))}
              hitSlop={6}
              accessibilityLabel="Убрать фото"
            >
              <X size={12} color={P.onFill} strokeWidth={2.5} />
            </Pressable>
          </View>
        ))}
        {photos.length < MAX_PHOTOS ? (
          <Pressable style={styles.addPhoto} onPress={handleAddPhoto} disabled={uploading}>
            {uploading ? <ActivityIndicator /> : <Text style={styles.addPhotoText}>+ Фото</Text>}
          </Pressable>
        ) : null}
      </View>

      {/* ——— своё ——— */}
      <Text style={styles.label}>От себя · необязательно</Text>
      <TextInput
        style={[styles.input, styles.multiline]}
        value={note}
        onChangeText={setNote}
        placeholder="Носила всю зиму, ни разу не пожалела"
        placeholderTextColor={P.faint}
        multiline
      />

      {/**
       * ——— кому видно ———
       *
       * Один блок вместо двух разрозненных кусков в конце страницы. Раньше
       * тут вываливалось подряд: «Бирка открыта по ссылке», сама ссылка,
       * «Скопировать», карточка с кодом, «Закрыть доступ», а следом ещё один
       * такой же блок про портфолио. Шесть элементов без общей мысли, хотя
       * мысль у них одна — чужие глаза: кто, кроме вас с мастером, увидит
       * эту вещь.
       *
       * Поэтому два переключателя рядом, и подробности каждого раскрываются
       * под ним, а не живут отдельной секцией.
       *
       * Пока бирку не создали, показывать нечего: блок появляется вместе с
       * ней. И пока мастер не написал состав — тоже: делиться пустой биркой
       * незачем, а выключенные переключатели читались бы как «сломано».
       */}
      {passport && (fabric || care) ? (
        <View style={styles.visibility}>
          <Text style={styles.sectionLabel}>Кому видно</Text>

          <View style={styles.toggleRow}>
            <View style={styles.toggleText}>
              <Text style={styles.toggleTitle}>Ссылка на бирку</Text>
              <Text style={styles.toggleHint}>
                {passport.public_token
                  ? 'Открыта — покажете кому захотите'
                  : 'Закрыта — видите только вы и мастер'}
              </Text>
            </View>
            <Toggle on={!!passport.public_token} onPress={handleTogglePublic} disabled={saving} />
          </View>

          {passport.public_token ? (
            <View style={styles.linkBox}>
              <Text style={styles.link} selectable>
                {passportUrl(passport.public_token)}
              </Text>
              {Platform.OS === 'web' ? (
                <Pressable style={styles.copyBtn} onPress={handleCopy}>
                  {copied ? (
                    <Check size={15} color={P.success} strokeWidth={2.4} />
                  ) : (
                    <Copy size={15} color={P.ink} strokeWidth={1.8} />
                  )}
                  <Text style={styles.copyText}>{copied ? 'Скопировано' : 'Скопировать ссылку'}</Text>
                </Pressable>
              ) : null}

              {/* Код на саму вещь: ссылка живёт в телефоне, а вещь — в
                  шкафу, и через год про бирку никто не вспомнит */}
              <PassportQr url={passportUrl(passport.public_token)} title={title.trim()} />
            </View>
          ) : null}

          {/* Портфолио — только когда есть фотографии: без них разрешение
              бессмысленно (правило было в прежнем коде, сохраняем) */}
          {photos.length > 0 ? (
            <View style={[styles.toggleRow, styles.toggleDivided]}>
              <View style={styles.toggleText}>
                <Text style={styles.toggleTitle}>Мастер покажет вещь в портфолио</Text>
                <Text style={styles.toggleHint}>
                  Только фото и название. Мерки, переписка и цена — никогда
                </Text>
              </View>
              <Toggle on={!!showcase} onPress={handleShowcase} disabled={showcaseBusy} />
            </View>
          ) : null}
        </View>
      ) : null}

      {error ? <Text style={styles.error}>{error}</Text> : null}

      {/* Кнопка в самом конце — после всего, что человек мог здесь изменить.
          Раньше она стояла посередине экрана, а под ней продолжались ссылка
          и код: было непонятно, сохраняет ли она то, что ниже */}
      <ActionButton
        label={fabric || care ? 'Сохранить' : 'Сохранить своё'}
        busyLabel="Сохраняем…"
        onPress={handleSave}
        busy={saving}
        disabled={!title.trim()}
        disabledNote="У вещи нет названия — его обычно даёт мастер вместе с составом"
        // Пока бирка не дописана мастером, это не главное действие экрана:
        // человек сохраняет свои фотографии, а не выпускает бирку
        variant={fabric || care ? 'primary' : 'secondary'}
        style={styles.saveWrap}
      />

      {!fabric && !care && title.trim() ? (
        <Text style={styles.saveNote}>
          Ссылкой можно будет поделиться, когда мастер допишет бирку
        </Text>
      ) : null}

    </ScrollView>
  );
}

/**
 * Переключатель «показывать / не показывать».
 *
 * Свой, а не системный: системный на вебе выглядит как элемент операционной
 * системы и в нашем интерфейсе смотрится вставкой из другой программы.
 * Включённый — чёрной заливкой: это состояние, а бордо у нас принадлежит
 * действию.
 */
function Toggle({
  on,
  onPress,
  disabled,
}: {
  on: boolean;
  onPress: () => void;
  disabled?: boolean;
}) {
  const styles = useStyles();

  return (
    <Pressable
      style={[styles.toggle, on && styles.toggleOn, disabled && styles.toggleBusy]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityState={{ checked: on, disabled: !!disabled }}
    >
      <View style={[styles.knob, on && styles.knobOn]} />
    </Pressable>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: P.bg },

  // ——— секции ———
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: Space.md,
  },
  counter: { ...T.number, fontSize: 11.5, color: P.faint, marginBottom: Space.sm },

  // ——— кому видно ———
  visibility: {
    marginTop: Space.xxl,
    paddingTop: Space.lg,
    borderTopWidth: 1,
    borderTopColor: P.lineSoft,
    gap: Space.md,
  },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: Space.lg },
  toggleDivided: { borderTopWidth: 1, borderTopColor: P.lineSoft, paddingTop: Space.md },
  toggleText: { flex: 1, flexShrink: 1, gap: 2 },
  toggleTitle: { ...T.body, fontSize: 14.5, lineHeight: 20, color: P.ink },
  toggleHint: { ...T.meta, fontSize: 12, lineHeight: 17 },

  toggle: {
    width: 46,
    height: 28,
    borderRadius: 14,
    backgroundColor: P.lineSoft,
    borderWidth: 1,
    borderColor: P.line,
    padding: 2,
    justifyContent: 'center',
  },
  toggleOn: { backgroundColor: P.fill, borderColor: P.fill },
  toggleBusy: { opacity: 0.6 },
  knob: { width: 22, height: 22, borderRadius: 11, backgroundColor: P.surface },
  knobOn: { alignSelf: 'flex-end' },

  // Ссылка и код — под своим переключателем, а не отдельной секцией
  linkBox: {
    gap: Space.sm,
    paddingLeft: Space.sm,
    borderLeftWidth: 2,
    borderLeftColor: P.lineSoft,
  },
  saveNote: { ...T.meta, fontSize: 11.5, color: P.faint, textAlign: 'center', marginTop: Space.sm },
  container: {
    width: '100%',
    maxWidth: FormWidth + Space.xl * 2,
    alignSelf: 'center',
    padding: Space.xl,
    paddingBottom: 48,
    backgroundColor: P.bg,
    minHeight: '100%',
  },

  /**
   * ——— бирка от мастера (только чтение) ———
   *
   * Карточкой, а не строками на голом фоне: это чужая работа, законченная и
   * неизменяемая, и форма должна говорить об этом раньше замочка.
   */
  fromMaster: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.lg,
    overflow: 'hidden',
    marginBottom: Space.sm,
  },
  fromMasterHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.sm + 2,
    paddingHorizontal: Space.md + 2,
    backgroundColor: P.bgSoft,
    borderBottomWidth: 1,
    borderBottomColor: P.lineSoft,
  },
  fromMasterTitle: { ...T.meta, fontSize: 12.5, color: P.ink2, fontFamily: FontFamily.medium },
  fromMasterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Space.md,
    paddingVertical: Space.md,
    paddingHorizontal: Space.md + 2,
    borderBottomWidth: 1,
    borderBottomColor: P.lineSoft,
  },
  fromMasterBlock: { paddingVertical: Space.md, paddingHorizontal: Space.md + 2, gap: 3 },
  fromMasterKey: { ...T.meta, fontSize: 12.5 },
  fromMasterValue: { ...T.body, fontSize: 14, color: P.ink, flexShrink: 1, textAlign: 'right' },
  fromMasterCare: { ...T.body, fontSize: 14, lineHeight: 20, color: P.ink },

  /**
   * ——— бирки ещё нет ———
   *
   * Пунктиром: рамка сплошной линией читалась бы как заполненный блок, а
   * здесь именно пустое место, которое заполнит другой человек.
   */
  waitingMaster: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: P.figureLine,
    borderRadius: Radius.lg,
    backgroundColor: P.bgSoft,
    padding: Space.lg,
    gap: Space.sm - 2,
    marginBottom: Space.sm,
  },
  waitingTitle: { ...T.body, fontSize: 14.5, lineHeight: 20, color: P.ink, fontFamily: FontFamily.medium },
  waitingText: { ...T.meta, fontSize: 12.5, lineHeight: 18 },
  waitingLink: { flexDirection: 'row', alignItems: 'center', gap: Space.xs + 1, marginTop: Space.xs },
  waitingLinkText: { ...T.meta, fontSize: 12.5, color: P.muted, fontFamily: FontFamily.medium },
  sectionLabel: { ...T.h2, fontSize: 17, marginTop: Space.xxl },
  label: { ...T.label, marginTop: Space.xl, marginBottom: Space.sm },
  hint: { ...T.meta, fontSize: 12.5, marginBottom: Space.sm },

  input: {
    minHeight: ControlHeight,
    paddingHorizontal: Space.lg - 2,
    paddingVertical: Space.sm,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    fontFamily: FontFamily.regular,
    // 16 — иначе Safari на iPhone увеличивает страницу при фокусе
    fontSize: 16,
    color: P.ink,
  },
  multiline: { minHeight: 72, textAlignVertical: 'top' },

  photos: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm },
  photoWrap: { width: 76, height: 76 },
  photo: { width: '100%', height: '100%', borderRadius: Radius.sm, backgroundColor: P.lineSoft },
  remove: {
    /**
     * 28, а не 22.
     *
     * Крестик снятия фотографии — самая мелкая цель в форме, и стоит она в
     * углу плитки, где палец и так задевает соседнюю. Двадцать две точки
     * это меньше половины подушечки пальца: снять не то фото проще, чем то.
     */
    position: 'absolute',
    top: -8,
    right: -8,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: P.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addPhoto: {
    width: 76,
    height: 76,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: P.line,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addPhotoText: { ...T.meta, fontSize: 13 },

  error: { ...T.meta, fontSize: 13, color: P.danger, marginTop: Space.md },

  saveWrap: { marginTop: Space.xl },
  saveBtn: {
    marginTop: Space.xl,
    height: ControlHeight,
    borderRadius: Radius.md,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  savePressed: { backgroundColor: P.brandPress },
  /**
   * Пока мастер не написал состав, кнопка — обводкой, а не заливкой.
   *
   * Бордовая заливка означает «главное действие экрана». Здесь главного
   * действия ещё нет: человек сохраняет свои фотографии и заметку, а сама
   * бирка не готова. Обводка говорит «сохранить можно, но это не финал» —
   * и не обманывает ожидание.
   */
  saveBtnQuiet: { backgroundColor: P.surface, borderWidth: 1, borderColor: P.line },
  saveTextQuiet: { color: P.ink },
  saveText: { ...T.button, color: P.onBrand },
  disabled: { opacity: 0.5 },

  link: { ...T.meta, fontSize: 13, color: P.ink2 },
  copyBtn: { flexDirection: 'row', alignItems: 'center', gap: Space.sm - 2, paddingVertical: Space.xs },
  copyText: { ...T.meta, fontSize: 13, color: P.ink },
}));
