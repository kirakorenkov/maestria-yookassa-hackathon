import { Image } from 'expo-image';
import { ChevronRight, Image as ImageIcon, Paperclip, RotateCcw, Scissors, Users, X } from 'lucide-react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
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

import { useScreenFrame } from '@/components/screen-width';
import { InitialsAvatar } from '@/components/initials-avatar';
import { ControlHeight, FontFamily, Radius, Space, WideScreen } from '@/constants/design';
import { ActionButton } from '@/components/action-button';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PhotoViewer, usePhotoOpener } from '@/components/photo-viewer';
import { useAuth } from '@/features/auth/auth-context';
import { getMastersByIds } from '@/features/masters/masters';
import { queueLabel } from '@/features/masters/services';
import { type MasterCard } from '@/features/masters/types';
import { formatResponseShort } from '@/features/orders/response-time';
import { getOpenDirectChat, mergeDirectChatIntoOrder } from '@/features/chat/direct';
import { getMeasurements } from '@/features/measurements/measurements';
import { MEASUREMENT_FIELDS, type Measurements } from '@/features/measurements/types';
import { formatDraftTime, loadDraft, removeDraft, saveDraft } from '@/features/orders/draft';
import { createOrder, getOrderById } from '@/features/orders/orders';
import { MasterPicker } from '@/features/orders/MasterPicker';
import { createRequest } from '@/features/orders/requests';
import { type OrderAttachment } from '@/features/orders/types';
import { useResolvedPhotos } from '@/hooks/use-resolved-photos';
import { pickDocument } from '@/lib/file-picker';
import { pickImageBase64 } from '@/lib/image-picker';
import { uploadFile, uploadImage, uploadThumb } from '@/lib/storage';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { humanError } from '@/lib/errors';
import { webHit } from '@/lib/press';

// Мерки, без которых мастеру тяжелее всего оценить пошив
const KEY_MEASURES = ['height', 'chest', 'waist', 'hips'] as const;

const MAX_PHOTOS = 3;
const MAX_FILES = 3;

// Имя файла в хранилище: оставляем только безопасные символы, оригинал храним отдельно
function safeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_');
}

export default function OrderRequestScreen() {
  const styles = useStyles();
  const { P } = useTheme();

  // masterId — кому адресована заявка; masterName — только для показа
  // workId/workTitle/workPhoto приходят по «Хочу похожее» с карточки мастера:
  // клиент увидит эту работу в заявке как образец, а мастер поймёт, от чего плясать
  const {
    masterId,
    masterName: masterNameParam,
    workId,
    workTitle,
    workPhoto,
    repeat,
    service,
  } = useLocalSearchParams<{
      masterId: string;
      masterName?: string;
      workId?: string;
      workTitle?: string;
      workPhoto?: string;
      /** id прошлого заказа — «сшить ещё раз»: поля заполняются из него */
      repeat?: string;
      /**
       * Работа из прайса мастера («Подшив брюк»). Человек уже ткнул в неё —
       * заставлять его печатать то же самое было бы издевательством.
       */
      service?: string;
    }>();
  const { session, profile } = useAuth();
  const router = useRouter();

  /**
   * Мастер, которому уходит заявка, — целиком.
   *
   * Раньше экран знал о мастере только имя из адреса, а открытый по ссылке
   * без имени не говорил, кому адресована заявка. Теперь карточка мастера
   * стоит сверху, с тем, что важно прямо перед отправкой: свободен ли и как
   * быстро отвечает. Один запрос — тот же, что у каталога.
   */
  const [master, setMaster] = useState<MasterCard | null>(null);
  useEffect(() => {
    if (!masterId) return;
    let alive = true;
    getMastersByIds([masterId]).then(([m]) => {
      if (alive && m) setMaster(m);
    });
    return () => {
      alive = false;
    };
  }, [masterId]);
  const masterName = masterNameParam ?? master?.profiles?.full_name ?? undefined;
  const { width } = useWindowDimensions();
  const wide = width >= WideScreen;
  const insets = useSafeAreaInsets();

  const [description, setDescription] = useState('');
  const [photos, setPhotos] = useState<string[]>([]); // ссылки на уже загруженные фото
  const [files, setFiles] = useState<OrderAttachment[]>([]); // приложенные документы
  const [uploading, setUploading] = useState(false);
  // Фото на весь экран — с полётом из плитки (см. components/photo-viewer)
  const photo = usePhotoOpener();
  /**
   * Кому уходит заявка. По умолчанию — только выбранный мастер: рассылка не
   * должна включаться сама, иначе человек разошлёт заявку пятерым, думая, что
   * пишет одному.
   */
  const [alsoMasters, setAlsoMasters] = useState<string[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [fileUploading, setFileUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  useScreenFrame(submitted ? styles.successContainer : [styles.page, wide && styles.pageWide]);
  const [sentToMany, setSentToMany] = useState(0); // скольким мастерам ушла заявка
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [measurements, setMeasurements] = useState<Measurements | null>(null);
  const [measuresPrompt, setMeasuresPrompt] = useState(false); // открыто ли окно про мерки
  const measuresAsked = useRef(false); // предлагали заполнить — второй раз не пристаём
  const [basis, setBasis] = useState<{ id: string; title: string; photo: string } | null>(
    workId && workPhoto ? { id: workId, title: workTitle || 'Работа мастера', photo: workPhoto } : null,
  );

  // Приложенные фото лежат в закрытом бакете — ссылки надо подписать.
  // Хук стоит здесь, до всех ранних return: иначе на экране «заявка
  // отправлена» их станет меньше, и React упадёт на разном числе хуков.
  const shownPhotos = useResolvedPhotos(photos);

  // Черновик: когда его восстановили и что показать в полоске сверху
  const [restoredAt, setRestoredAt] = useState<string | null>(null);
  // Заказ, который повторяем: показываем это в форме, чтобы человек понимал,
  // откуда взялись заполненные поля
  const [repeatedNumber, setRepeatedNumber] = useState<number | null>(null);
  // Пока черновик не прочитан, сохранять нельзя — пустая форма затрёт его
  const [draftChecked, setDraftChecked] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!session) return;
    getMeasurements(session.user.id).then(setMeasurements);
  }, [session]);

  // Название работы из прайса — в описание. Дописывать к нему подробности
  // человек будет сам: «подшить на 3 см», «молния сломалась у основания»
  useEffect(() => {
    if (service) setDescription((current) => current || service);
  }, [service]);

  /**
   * «Сшить ещё раз»: поля берём из прошлого заказа.
   *
   * Фото и файлы переносим ссылками — они уже лежат в хранилище того же
   * клиента, загружать заново незачем. Мерки не переносим и вообще нигде не
   * копируем: мастер читает их живыми, а снимок годовой давности вместо
   * сегодняшних мерок опаснее, чем ничего — человек мог измениться, а вещь
   * шьётся по нему нынешнему.
   */
  useEffect(() => {
    if (!repeat) return;
    let alive = true;
    getOrderById(repeat).then((order) => {
      if (!alive || !order) return;
      setDescription((current) => current || order.description);
      setPhotos((current) => (current.length ? current : order.photo_urls ?? []));
      setFiles((current) => (current.length ? current : order.attachments ?? []));
      setRepeatedNumber(order.number);
    });
    return () => {
      alive = false;
    };
  }, [repeat]);

  /**
   * Восстановление молча, без вопроса «продолжить черновик?».
   *
   * Вопрос при каждом открытии формы надоедает, а ответ на него очевиден:
   * человек и так вернулся именно к этому мастеру. Поэтому поля заполняются
   * сразу, а сверху появляется полоска — что это черновик и как начать заново.
   */
  useEffect(() => {
    if (!session || !masterId) return;
    let alive = true;

    loadDraft(session.user.id, masterId).then((draft) => {
      if (!alive) return;
      if (draft) {
        setDescription(draft.description);
        setPhotos(draft.photos);
        setFiles(draft.files);
        // Работа из «Хочу похожее» важнее сохранённой: человек только что
        // ткнул именно в неё, а черновик — это про прошлый заход
        setBasis((current) => current ?? draft.basis);
        setRestoredAt(draft.updatedAt);
      }
      setDraftChecked(true);
    });

    return () => {
      alive = false;
    };
  }, [session, masterId]);

  /**
   * Автосохранение с задержкой: писать на каждую букву незачем, а терять
   * последнее предложение из-за того, что человек закрыл приложение сразу
   * после точки, — нельзя. Секунда покоя — компромисс.
   */
  useEffect(() => {
    if (!session || !masterId || !draftChecked || submitted) return;

    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      saveDraft(session.user.id, {
        masterId,
        masterName: masterName ?? '',
        description,
        photos,
        files,
        basis,
        updatedAt: new Date().toISOString(),
      });
    }, 1000);

    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, [
    session,
    masterId,
    masterName,
    draftChecked,
    submitted,
    description,
    photos,
    files,
    basis,
  ]);

  // Вернулись с экрана «Мои мерки» — перечитываем: могли заполнить
  useFocusEffect(
    useCallback(() => {
      if (session) getMeasurements(session.user.id).then(setMeasurements);
    }, [session]),
  );

  // «Начать заново»: чистим и форму, и запись на устройстве
  function handleClearDraft() {
    if (session && masterId) removeDraft(session.user.id, masterId);
    setDescription('');
    setPhotos([]);
    setFiles([]);
    setBasis(null);
    setRestoredAt(null);
  }

  // Выбрать фото из галереи и сразу загрузить его в бакет order-photos
  async function handleAddPhoto() {
    if (photos.length >= MAX_PHOTOS || !session) return;
    setErrorMsg(null);

    const image = await pickImageBase64();
    if (!image) return; // пользователь отменил выбор

    setUploading(true);
    // Уникальное имя по времени → перезаписывать нечего, поэтому upsert = false
    const path = `${session.user.id}/${Date.now()}.${image.ext}`;
    const { url, error } = await uploadImage('order-photos', path, image.base64, image.ext, false);
    // Копия рядом — её показывают списки заказов и переписок
    if (!error) await uploadThumb('order-photos', path, image.thumb);
    setUploading(false);

    if (error || !url) {
      setErrorMsg(`Не удалось загрузить фото: ${error?.message ?? 'неизвестная ошибка'}`);
      return;
    }
    setPhotos((prev) => [...prev, url]);
  }

  function handleRemovePhoto(index: number) {
    setPhotos((prev) => prev.filter((_, i) => i !== index));
  }

  // Выбрать документ (PDF/DOC) и загрузить его в бакет order-photos
  async function handleAddFile() {
    if (files.length >= MAX_FILES || !session) return;
    setErrorMsg(null);

    const picked = await pickDocument();
    if (!picked) return; // пользователь отменил выбор
    if (picked === 'too-big') {
      setErrorMsg('Файл слишком большой — до 10 МБ.');
      return;
    }

    setFileUploading(true);
    const path = `${session.user.id}/${Date.now()}-${safeFileName(picked.name)}`;
    const { url, error } = await uploadFile('order-photos', path, picked.data, picked.mime);
    setFileUploading(false);

    if (error || !url) {
      setErrorMsg(`Не удалось загрузить файл: ${error?.message ?? 'неизвестная ошибка'}`);
      return;
    }
    setFiles((prev) => [...prev, { name: picked.name, url }]);
  }

  function handleRemoveFile(index: number) {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  }

  // Ключевые мерки не заполнены → мягко предлагаем, но не блокируем
  const measuresMissing =
    measurements == null || KEY_MEASURES.some((k) => measurements[k] == null);

  function handleSubmit() {
    if (!session) return;
    setErrorMsg(null);
    if (!description.trim()) {
      setErrorMsg('Добавьте текстовое описание того, что нужно сшить.');
      return;
    }
    if (measuresMissing && !measuresAsked.current) {
      setMeasuresPrompt(true);
      return;
    }
    void doSubmit();
  }

  async function doSubmit() {
    if (!session) return;
    setErrorMsg(null);

    setSubmitting(true);

    // Несколько мастеров — это запрос: одно описание превращается в обычные
    // заказы, по одному каждому. Дальше работает всё, что уже написано.
    if (alsoMasters.length > 0) {
      const { error: requestError } = await createRequest({
        clientId: session.user.id,
        masterIds: [masterId, ...alsoMasters],
        description: description.trim(),
        photoUrls: photos,
        attachments: files,
      });
      setSubmitting(false);

      if (requestError) {
        setErrorMsg(`Не удалось отправить заявку: ${requestError.message}`);
        return;
      }
      await removeDraft(session.user.id, masterId);
      setSentToMany(alsoMasters.length + 1);
      setSubmitted(true);
      return;
    }

    // Мерки в заявку не копируем: мастер читает их живыми (см.
    // supabase/MEASUREMENTS_FOR_MASTER.sql). Колонка orders.measurements
    // остаётся ради старых заявок, но новые её не заполняют.
    const { orderId, error } = await createOrder({
      clientId: session.user.id,
      masterId,
      description: description.trim(),
      photoUrls: photos,
      attachments: files,
      referenceWorkId: basis?.id ?? null,
    });
    setSubmitting(false);

    if (error) {
      setErrorMsg(`Не удалось отправить заявку. ${humanError(error)}`);
      return;
    }

    // Если до заявки уже была переписка с этим мастером — переносим её в заказ,
    // чтобы вся история шла одной лентой. Заявка уже создана, поэтому неудача
    // переноса её не отменяет: просто останется отдельный чат.
    if (orderId) {
      const chat = await getOpenDirectChat(session.user.id, masterId);
      if (chat) await mergeDirectChatIntoOrder(chat.id, orderId);
    }

    // Заявка ушла — черновику больше незачем жить
    await removeDraft(session.user.id, masterId);
    setSubmitted(true);
  }

  if (submitted) {
    return (
      <>
        <Stack.Screen options={{ title: 'Заявка отправлена' }} />
        <View style={styles.successContainer}>
          <Text style={styles.successTitle}>
            {sentToMany > 1 ? `Заявка ушла ${sentToMany} мастерам` : 'Заявка отправлена!'}
          </Text>
          {/* Здесь человек впервые ждёт ответа — самое время сказать,
              чего именно ждать, а не просто «мастер ответит» */}
          <Text style={styles.successText}>
            {sentToMany > 1
              ? 'Каждый посмотрит её и назовёт свою цену. Сравните ответы во вкладке «Заказы» и выберите одного — остальным заявка отменится сама.'
              : 'Мастер посмотрит её и назовёт цену. Вы сможете принять её или отказаться — заказ начнётся только после вашего согласия. Следить за заявкой можно во вкладке «Заказы».'}
          </Text>
          <Pressable style={styles.submitBtn} onPress={() => router.replace('/(app)/client/(tabs)/orders')}>
            <Text style={styles.submitText}>К моим заказам</Text>
          </Pressable>
        </View>
      </>
    );
  }

  const hasMeasurements =
    measurements != null && MEASUREMENT_FIELDS.some((f) => measurements[f.key] != null);
  const measuresFilled = measurements
    ? MEASUREMENT_FIELDS.filter((f) => measurements[f.key] != null).length
    : 0;

  /**
   * Подсказки «что написать» — кнопками под полем.
   *
   * Раньше подсказка стояла в самом поле длинной строкой «изделие, ткань,
   * размеры, сроки…» и исчезала с первой буквы. Кнопка дописывает начало
   * строки, и человек продолжает её сам: так в заявке оказывается то, без
   * чего мастер не назовёт цену, а не одно «хочу платье».
   */
  const HINTS: { label: string; line: string }[] = [
    { label: 'изделие', line: 'Изделие: ' },
    { label: 'ткань', line: 'Ткань: ' },
    { label: 'к какому числу', line: 'Нужно к: ' },
    { label: 'бюджет', line: 'Бюджет: ' },
  ];
  const addHint = (line: string) =>
    setDescription((cur) => (cur.trim() ? `${cur.replace(/\s+$/, '')}\n${line}` : line));

  /** Уйти заполнять мерки, не потеряв заявку: черновик — синхронно */
  const goMeasurements = () => {
    if (session && masterId) {
      saveDraft(session.user.id, {
        masterId,
        masterName: masterName ?? '',
        description,
        photos,
        files,
        basis,
        updatedAt: new Date().toISOString(),
      });
    }
    router.push('/(app)/client/measurements');
  };

  const queue = master ? queueLabel(master) : null;
  const response = master
    ? formatResponseShort(master.response_minutes, master.answered_orders)
    : null;
  // Свободу берём из той же строки, что и подпись: «Свободен сейчас · 1 заказ
  // в работе» — это свободен. По числу заказов точка горела «занят» рядом со
  // словом «свободен», и одна строка спорила сама с собой
  const free = queue ? queue.startsWith('Свободен') : true;

  /* Кому пишете — с тем, что важно прямо перед отправкой */
  const whoCard = (
    <View style={[styles.who, wide && styles.whoInSide]}>
      <InitialsAvatar url={master?.profiles?.avatar_url} name={masterName} size={wide ? 52 : 46} />
      <View style={styles.whoText}>
        <Text style={styles.whoName} numberOfLines={1}>
          {masterName ?? 'Мастер'}
        </Text>
        {master ? (
          <Text style={styles.whoMeta} numberOfLines={1}>
            {[
              master.profiles?.city,
              master.rating ? `★ ${master.rating.toFixed(1).replace('.', ',')}` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        ) : null}
        {queue || response ? (
          <View style={styles.whoStatus}>
            <View style={[styles.dot, free ? styles.dotFree : styles.dotBusy]} />
            <Text style={[styles.whoStatusText, free ? styles.statusFree : styles.statusBusy]} numberOfLines={2}>
              {[queue, response].filter(Boolean).join(' · ')}
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );

  const submitLabel =
    alsoMasters.length > 0 ? `Отправить ${alsoMasters.length + 1} мастерам` : 'Отправить заявку';

  const submitButton = (
    <ActionButton
      label={submitLabel}
      busyLabel="Отправляем…"
      onPress={handleSubmit}
      busy={submitting}
      disabled={uploading || fileUploading}
      disabledNote="Дождитесь, пока загрузятся вложения"
    />
  );

  const form = (
    <View style={[styles.form, wide && styles.formWide]}>
      {/* Полоска вместо вопроса «продолжить?»: поля уже заполнены,
          человеку остаётся понять, откуда они взялись */}
      {restoredAt ? (
        <View style={styles.draftBar}>
          <View style={styles.draftBarText}>
            <Text style={styles.draftBarTitle}>Продолжаем черновик</Text>
            <Text style={styles.draftBarTime}>Сохранён {formatDraftTime(restoredAt)}</Text>
          </View>
          <Pressable onPress={handleClearDraft} hitSlop={6} style={webHit(6)}>
            <Text style={styles.draftBarClear}>Начать заново</Text>
          </Pressable>
        </View>
      ) : null}

      {/* Откуда взялись заполненные поля — иначе человек решит, что форма
          сломалась и подставила чужую заявку */}
      {repeatedNumber ? (
        <View style={styles.repeatBar}>
          <RotateCcw size={15} color={P.brand} strokeWidth={1.8} />
          <Text style={styles.repeatBarText}>
            Повторяем заказ №{repeatedNumber}. Проверьте описание — что-то могло измениться.
          </Text>
        </View>
      ) : null}

      {basis ? (
        <View style={styles.basis}>
          {/* Образец открывается на весь экран: на плитке не разглядеть */}
          <Pressable ref={photo.bind(basis.photo)} onPress={() => photo.open(basis.photo, basis.photo)}>
            <Image source={{ uri: basis.photo }} style={styles.basisPhoto} contentFit="cover" />
          </Pressable>
          <View style={styles.basisText}>
            <Text style={styles.basisLabel}>За основу взята работа</Text>
            <Text style={styles.basisTitle} numberOfLines={2}>{basis.title}</Text>
            <Pressable onPress={() => setBasis(null)} hitSlop={6} style={webHit(6)}>
              <Text style={styles.basisRemove}>Убрать пример</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      <View style={styles.labelRow}>
        <Scissors size={14} color={P.faint} strokeWidth={2} />
        <Text style={styles.label}>{basis ? 'Что нужно изменить' : 'Что нужно сшить'}</Text>
      </View>
      <TextInput
        style={[styles.textArea, styles.textAreaNew, wide && styles.textAreaWide]}
        placeholder={
          basis
            ? 'Например: такое же по крою, но в другом цвете и с закрытой спиной…'
            : 'Например: платье в пол из плотного шёлка, открытая спина. Нужно к свадьбе сестры…'
        }
        placeholderTextColor={P.faint}
        value={description}
        onChangeText={setDescription}
        multiline
      />
      <View style={styles.hints}>
        {HINTS.map((h) => (
          <Pressable
            key={h.label}
            style={({ pressed }) => [styles.hint, pressed && styles.hintPressed]}
            onPress={() => addHint(h.line)}
            accessibilityRole="button"
            accessibilityLabel={`Добавить в описание: ${h.label}`}
          >
            <Text style={styles.hintText}>
              <Text style={styles.hintPlus}>+ </Text>
              {h.label}
            </Text>
          </Pressable>
        ))}
      </View>

      {/* Фото и файлы — плитками, а все ограничения одной строкой под
          ними. Раньше здесь стояли два абзаца пояснений до самих кнопок */}
      <View style={[styles.labelRow, styles.labelRowSpaced]}>
        <Paperclip size={14} color={P.faint} strokeWidth={2} />
        <Text style={styles.label}>Фото и файлы</Text>
      </View>
      <View style={styles.tiles}>
        {photos.map((uri, index) => (
          <View key={uri} style={styles.thumbWrap}>
            {/* Бакет закрытый: показываем подписанную ссылку */}
            {shownPhotos[index] ? (
              <Pressable
                ref={photo.bind(shownPhotos[index]!)}
                onPress={() => photo.open(shownPhotos[index]!, shownPhotos[index]!)}
              >
                <Image source={{ uri: shownPhotos[index]! }} style={styles.tile} contentFit="cover" />
              </Pressable>
            ) : (
              <View style={styles.tile} />
            )}
            <Pressable
              style={styles.tileRemove}
              onPress={() => handleRemovePhoto(index)}
              accessibilityRole="button"
              accessibilityLabel="Убрать фото"
            >
              <X size={12} color={P.onFill} strokeWidth={2.5} />
            </Pressable>
          </View>
        ))}
        {files.map((file, index) => (
          <View key={file.url} style={styles.thumbWrap}>
            <View style={[styles.tile, styles.fileTileNew]}>
              <Paperclip size={16} color={P.muted} strokeWidth={1.8} />
              <Text style={styles.fileTileName} numberOfLines={2}>
                {file.name}
              </Text>
            </View>
            <Pressable
              style={styles.tileRemove}
              onPress={() => handleRemoveFile(index)}
              accessibilityRole="button"
              accessibilityLabel="Убрать файл"
            >
              <X size={12} color={P.onFill} strokeWidth={2.5} />
            </Pressable>
          </View>
        ))}
        {photos.length < MAX_PHOTOS ? (
          <Pressable
            style={({ pressed }) => [styles.tile, styles.addTile, pressed && styles.hintPressed]}
            onPress={handleAddPhoto}
            disabled={uploading}
            accessibilityRole="button"
          >
            {uploading ? (
              <ActivityIndicator color={P.muted} />
            ) : (
              <>
                <ImageIcon size={18} color={P.muted} strokeWidth={1.8} />
                <Text style={styles.addTileText}>Фото</Text>
              </>
            )}
          </Pressable>
        ) : null}
        {files.length < MAX_FILES ? (
          <Pressable
            style={({ pressed }) => [styles.tile, styles.addTile, pressed && styles.hintPressed]}
            onPress={handleAddFile}
            disabled={fileUploading}
            accessibilityRole="button"
          >
            {fileUploading ? (
              <ActivityIndicator color={P.muted} />
            ) : (
              <>
                <Paperclip size={18} color={P.muted} strokeWidth={1.8} />
                <Text style={styles.addTileText}>Файл</Text>
              </>
            )}
          </Pressable>
        ) : null}
      </View>
      {/* Про необратимость — заранее, а не после отправки: вложения уходят в
          заказ как есть, заменить размытый кадр потом нельзя */}
      <Text style={styles.tilesNote}>
        До {MAX_PHOTOS} фото и {MAX_FILES} файлов · после отправки не меняются
      </Text>

      {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}

      {/* ——— настройки строками ——— */}
      <View style={styles.lines}>
        {/* Мерки — строкой с заполненностью, а не абзацем. Мастер с живым
            заказом читает их напрямую, поэтому «приложить» не нужно —
            нужно, чтобы они были */}
        <Pressable
          style={({ pressed }) => [styles.lineRow, pressed && styles.hintPressed]}
          onPress={goMeasurements}
          accessibilityRole="link"
        >
          <View style={styles.lineText}>
            <Text style={styles.lineTitle}>
              Мерки · {measuresFilled} из {MEASUREMENT_FIELDS.length}
            </Text>
            <View style={styles.measureBar}>
              <View
                style={[
                  styles.measureFill,
                  { width: `${(measuresFilled / MEASUREMENT_FIELDS.length) * 100}%` },
                ]}
              />
            </View>
            {hasMeasurements ? (
              <Text style={styles.lineHint}>Мастер увидит их, когда примет заявку</Text>
            ) : null}
          </View>
          <Text style={styles.lineLink}>{hasMeasurements ? 'Дополнить' : 'Заполнить'}</Text>
        </Pressable>

        {/* Отправить нескольким. Не включено по умолчанию: иначе человек
            разошлёт заявку пятерым, думая, что пишет одному */}
        <Pressable
          style={({ pressed }) => [styles.lineRow, styles.lineRowLast, pressed && styles.hintPressed]}
          onPress={() => {
            setPickerOpen((v) => !v);
            if (pickerOpen) setAlsoMasters([]);
          }}
          accessibilityRole="button"
          accessibilityState={{ expanded: pickerOpen }}
        >
          <Users size={17} color={pickerOpen ? P.brand : P.ink} strokeWidth={1.8} />
          <View style={styles.lineText}>
            <Text style={styles.lineTitle}>
              {alsoMasters.length > 0
                ? `Ещё ${alsoMasters.length} ${alsoMasters.length === 1 ? 'мастер' : 'мастера'}`
                : 'Отправить нескольким мастерам'}
            </Text>
            <Text style={styles.lineHint}>
              Сравните цены и сроки, выберете одного — остальным заявка отменится
            </Text>
          </View>
          <ChevronRight
            size={17}
            color={P.faint}
            strokeWidth={2}
            style={pickerOpen ? styles.chevronOpen : undefined}
          />
        </Pressable>
      </View>

      {pickerOpen ? (
        <MasterPicker
          city={profile?.city}
          primaryMasterId={masterId}
          selected={[masterId, ...alsoMasters]}
          onToggle={(id) => {
            // Первого мастера снять нельзя: с него началась заявка
            if (id === masterId) return;
            setAlsoMasters((prev) =>
              prev.includes(id) ? prev.filter((m) => m !== id) : [...prev, id],
            );
          }}
        />
      ) : null}
    </View>
  );

  return (
    <>
      <Stack.Screen options={{ title: 'Заявка' }} />
      <View style={styles.root}>
        <ScrollView
          contentContainerStyle={[styles.page, wide && styles.pageWide]}
          keyboardShouldPersistTaps="handled"
        >
          {wide ? (
            <View style={styles.columns}>
              {form}
              {/* Справа всё про отправку: кому, что будет дальше, кнопка.
                  Она стоит на месте, пока слева пишешь и прикладываешь */}
              <View style={styles.side}>
                {whoCard}
                <Text style={[styles.label, styles.sideLabel]}>Что будет дальше</Text>
                {[
                  'Мастер посмотрит заявку и назовёт цену строками',
                  'Вы примете её или откажетесь',
                  'Работа начнётся только после вашего согласия',
                ].map((t, i) => (
                  <View key={t} style={styles.step}>
                    <View style={styles.stepNum}>
                      <Text style={styles.stepNumText}>{i + 1}</Text>
                    </View>
                    <Text style={styles.stepText}>{t}</Text>
                  </View>
                ))}
                <View style={styles.sideSubmit}>{submitButton}</View>
                <Text style={styles.submitNote}>Ни к чему не обязывает</Text>
              </View>
            </View>
          ) : (
            <>
              {whoCard}
              {form}
            </>
          )}
        </ScrollView>

        {/* На телефоне кнопка — внизу экрана, а «ни к чему не обязывает»
            прямо под ней: там, где человек колеблется, а не в начале формы */}
        {!wide ? (
          <View style={[styles.dock, { paddingBottom: Math.max(insets.bottom, Space.md) }]}>
            {submitButton}
            <Text style={styles.submitNote}>Ни к чему не обязывает — цену мастер назовёт сам</Text>
          </View>
        ) : null}
      </View>

      <ConfirmDialog
        visible={measuresPrompt}
        title="Заполните мерки"
        message="Заполните мерки, чтобы мастер мог точнее оценить заказ. Можно и без них."
        confirmLabel="Заполнить мерки"
        cancelLabel="Отправить без мерок"
        onConfirm={() => {
          setMeasuresPrompt(false);
          // сохраняем черновик синхронно — уходим со страницы раньше автосейва
          if (session && masterId) {
            saveDraft(session.user.id, {
              masterId,
              masterName: masterName ?? '',
              description,
              photos,
              files,
              basis,
              updatedAt: new Date().toISOString(),
            });
          }
          router.push('/(app)/client/measurements');
        }}
        onCancel={() => {
          setMeasuresPrompt(false);
          measuresAsked.current = true; // больше не спрашиваем в этой заявке
          void doSubmit();
        }}
      />

      <PhotoViewer url={photo.url} from={photo.from} onClose={photo.close} />
    </>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  // ——— работа мастера, взятая за основу ———
  // Плашка повтора: бордовая, потому что это не предупреждение, а объяснение
  repeatBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    backgroundColor: P.brandTint,
    borderRadius: Radius.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    marginBottom: Space.md,
  },
  repeatBarText: { ...T.meta, color: P.brandOnTint, flex: 1, lineHeight: 18 },
  basis: {
    flexDirection: 'row',
    gap: Space.md,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.lg,
    padding: Space.md,
    backgroundColor: P.bgSoft,
    marginBottom: Space.lg,
  },
  basisPhoto: { width: 88, height: 88, borderRadius: Radius.sm, backgroundColor: P.lineSoft },
  basisText: { flex: 1, minWidth: 0, gap: 3 },
  basisLabel: T.label,
  basisTitle: { ...T.title, fontSize: 15.5 },
  basisNote: { ...T.meta, fontSize: 12.5, lineHeight: 18 },
  basisRemove: {
    ...T.meta,
    fontSize: 12.5,
    color: P.brandOnTint,
    fontFamily: FontFamily.semibold,
    textDecorationLine: 'underline',
    marginTop: 2,
  },
  container: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    padding: Space.xl,
    gap: Space.md,
    backgroundColor: P.bg,
    flexGrow: 1,
  },
  master: { ...T.meta, marginBottom: Space.sm },

  // ——— полоска черновика ———
  // Тихая: восстановление — не событие, о котором надо кричать. Бордовая
  // здесь только ссылка «начать заново», и то потому, что это действие.
  draftBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    backgroundColor: P.bgSoft,
    paddingHorizontal: Space.lg - 2,
    paddingVertical: Space.md - 1,
  },
  draftBarText: { flex: 1, gap: 1 },
  draftBarTitle: { ...T.meta, fontSize: 13.5, color: P.ink, fontFamily: FontFamily.medium },
  draftBarTime: { ...T.meta, fontSize: 12, color: P.faint },
  draftBarClear: {
    ...T.meta,
    fontSize: 13,
    color: P.brandOnTint,
    fontFamily: FontFamily.semibold,
    textDecorationLine: 'underline',
    paddingVertical: Space.sm,
  },
  label: T.label,
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: Space.sm - 2, marginTop: Space.lg },
  // Описание — главное поле заявки, и рамка ему идёт: это не графа
  // анкеты, а место, где пишут абзац, и его границы должны быть видны
  textArea: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    paddingHorizontal: Space.md + 2,
    paddingVertical: Space.md,
    fontFamily: FontFamily.regular,
    fontSize: 16,
    lineHeight: 23,
    color: P.ink,
    backgroundColor: 'transparent',
    minHeight: 110,
    textAlignVertical: 'top',
  },
  labelHint: { ...T.meta, fontSize: 12.5, marginTop: -Space.sm + 2 },
  photoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm + 2, marginTop: Space.xs },
  thumbWrap: { position: 'relative' },
  thumb: { width: 88, height: 88, borderRadius: Radius.md, backgroundColor: P.lineSoft },
  // Файл показываем такой же плиткой, что и фото — они в одном ряду
  fileTile: {
    width: 88,
    height: 88,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.sm - 2,
  },
  fileTileName: { ...T.meta, fontSize: 10.5, textAlign: 'center', lineHeight: 13 },
  attachRow: { flexDirection: 'row', gap: Space.sm, marginTop: Space.sm },
  attachBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm - 2,
    height: 42,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
    borderStyle: 'dashed',
  },
  attachText: { ...T.meta, fontSize: 14, color: P.muted, fontFamily: FontFamily.medium },
  removeBtn: {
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
  removeText: { fontFamily: FontFamily.semibold, color: P.onFill, fontSize: 11, lineHeight: 14 },
  measuresNote: { ...T.meta, fontSize: 12.5, lineHeight: 18, marginTop: Space.sm },
  // Пояснение про цену: тихая рамка, а не цветная плашка. Это не
  // предупреждение об опасности, а снятие тревоги
  priceNote: {
    marginTop: Space.lg,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    backgroundColor: P.bgSoft,
    paddingHorizontal: Space.lg - 2,
    paddingVertical: Space.md,
    gap: 3,
  },
  priceNoteTitle: { ...T.meta, fontSize: 13.5, color: P.ink, fontFamily: FontFamily.semibold },
  priceNoteText: { ...T.meta, fontSize: 12.5, lineHeight: 18 },

  photoHint: { ...T.meta, color: P.muted, marginTop: Space.sm },
  submitWrap: { marginTop: Space.md },
  submitBtn: {
    marginTop: Space.md,
    backgroundColor: P.brand,
    borderRadius: Radius.md,
    height: ControlHeight + 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitText: { ...T.button, color: P.onBrand },
  disabled: { opacity: 0.5 },
  error: { ...T.meta, color: P.danger },
  successContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: Space.md,
    padding: Space.xl,
    backgroundColor: P.bg,
  },
  manyBlock: {
    gap: Space.md,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    padding: Space.md,
    marginBottom: Space.md,
  },
  manyToggle: { flexDirection: 'row', alignItems: 'flex-start', gap: Space.sm },
  manyText: { flex: 1, gap: 2 },
  manyTitle: { ...T.meta, fontSize: 14, color: P.ink, fontFamily: FontFamily.semibold },
  manyHint: { ...T.meta, fontSize: 12, lineHeight: 17 },
  successTitle: { ...T.h1, fontSize: 26 },
  successText: { ...T.body, textAlign: 'center', marginBottom: Space.md },

  /* ——— новая раскладка (макет design/OrderAndReview.dc.html) ——— */
  root: { flex: 1, backgroundColor: P.bg },
  page: {
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    paddingHorizontal: Space.lg,
    paddingTop: Space.md,
    paddingBottom: Space.xl,
    gap: Space.md,
  },
  pageWide: { maxWidth: 1200, paddingHorizontal: 40, paddingTop: 32, alignSelf: 'flex-start' },
  columns: { flexDirection: 'row', alignItems: 'flex-start', gap: 40 },
  form: { gap: Space.sm + 2 },
  formWide: { flex: 1, minWidth: 0 },

  who: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    padding: Space.md + 2,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
  },
  whoInSide: { padding: 0, borderWidth: 0, paddingBottom: Space.lg, borderBottomWidth: 1, borderBottomColor: P.lineSoft, borderRadius: 0 },
  whoText: { flex: 1, minWidth: 0, gap: 2 },
  whoName: { ...T.title, fontSize: 16 },
  whoMeta: { ...T.meta, fontSize: 13 },
  // Точка — напротив первой строки: статус бывает в две строки
  whoStatus: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 2 },
  dot: { width: 6, height: 6, borderRadius: 3, marginTop: 6 },
  dotFree: { backgroundColor: P.success },
  dotBusy: { backgroundColor: P.warning },
  whoStatusText: { ...T.meta, fontSize: 12.5, flexShrink: 1 },
  statusFree: { color: P.success },
  statusBusy: { color: P.warning },

  labelRowSpaced: { marginTop: Space.md },
  textAreaNew: { borderColor: P.line, borderRadius: Radius.lg, minHeight: 120, lineHeight: 23 },
  textAreaWide: { minHeight: 150 },
  hints: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm - 2 },
  hint: {
    paddingVertical: Space.sm - 1,
    paddingHorizontal: Space.md - 1,
    borderRadius: Radius.pill,
    backgroundColor: P.bgSoft,
  },
  hintPressed: { opacity: 0.7 },
  hintText: { ...T.meta, fontSize: 13, color: P.muted },
  hintPlus: { color: P.ink, fontFamily: FontFamily.medium },

  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm + 2 },
  tile: {
    width: 84,
    height: 84,
    borderRadius: Radius.lg,
    backgroundColor: P.lineSoft,
  },
  fileTileNew: { alignItems: 'center', justifyContent: 'center', gap: 4, padding: Space.sm },
  addTile: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  addTileText: { ...T.meta, fontSize: 12.5, color: P.ink, fontFamily: FontFamily.medium },
  tileRemove: {
    position: 'absolute',
    top: -8,
    right: -8,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: P.fill,
    borderWidth: 2,
    borderColor: P.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tilesNote: { ...T.meta, fontSize: 12.5, color: P.faint },

  lines: { marginTop: Space.md },
  lineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingVertical: Space.md + 2,
    borderTopWidth: 1,
    borderTopColor: P.lineSoft,
  },
  lineRowLast: { borderBottomWidth: 1, borderBottomColor: P.lineSoft },
  lineText: { flex: 1, minWidth: 0, gap: 3 },
  lineTitle: { ...T.body, fontSize: 15, fontFamily: FontFamily.medium, color: P.ink },
  lineHint: { ...T.meta, fontSize: 12.5, color: P.faint },
  lineLink: { ...T.meta, fontSize: 14, color: P.brandOnTint, fontFamily: FontFamily.medium },
  measureBar: {
    width: 140,
    height: 5,
    borderRadius: 3,
    backgroundColor: P.lineSoft,
    overflow: 'hidden',
    marginTop: 3,
  },
  measureFill: { height: '100%', backgroundColor: P.ink },
  chevronOpen: { transform: [{ rotate: '90deg' }] },

  side: {
    width: 380,
    padding: Space.xl - 4,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl + 2,
    gap: Space.sm + 2,
  },
  sideLabel: { marginTop: Space.sm },
  step: { flexDirection: 'row', gap: Space.sm + 3, alignItems: 'flex-start' },
  stepNum: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: P.bgSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNumText: { ...T.meta, fontSize: 12, fontFamily: FontFamily.semibold, color: P.muted },
  stepText: { ...T.meta, fontSize: 13.5, lineHeight: 20, flex: 1, color: P.muted },
  sideSubmit: { marginTop: Space.sm },

  dock: {
    paddingHorizontal: Space.lg,
    paddingTop: Space.md,
    borderTopWidth: 1,
    borderTopColor: P.lineSoft,
    backgroundColor: P.bg,
    gap: Space.sm,
  },
  submitNote: { ...T.meta, fontSize: 12.5, color: P.faint, textAlign: 'center' },
}));
