import { Image } from 'expo-image';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronRight, Plus, X } from 'lucide-react-native';
import { useCallback, useState } from 'react';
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
import { PhotoViewer } from '@/components/photo-viewer';
import { useScreenFrame } from '@/components/screen-width';
import { ControlHeight, FontFamily, Radius, Space, WideScreen } from '@/constants/design';
import { useAuth } from '@/features/auth/auth-context';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { pickImageBase64 } from '@/lib/image-picker';
import { uploadPrivateImage } from '@/lib/storage';

import { createReport } from './reports';
import { MAX_REPORT_PHOTOS, REPORT_BUCKET, REPORT_REASONS, type ReportReason } from './types';
import { webHit } from '@/lib/press';

/**
 * Жалоба на заказ — экраном, а не окном поверх экрана.
 *
 * Окно было ошибкой с самого начала, и по нескольким причинам сразу.
 * Карточка окна белая на белом фоне, а тени в системе запрещены — границу
 * показывала только полоса прокрутки: «на белом экране её не видно вообще».
 * Форма в окно не помещалась, поэтому внутри была своя прокрутка, а на
 * телефоне она ещё и боролась с клавиатурой.
 *
 * Но главное не в этом. Жалоба — не мелкое подтверждение вроде «точно
 * удалить?», ради которого окно и существует. Это заявление, которое человек
 * пишет в неприятную минуту, подбирая слова и прикладывая доказательства.
 * Такому нужен экран: с заголовком, воздухом и объяснением, что будет
 * дальше.
 *
 * Один экран на обе роли и на оба размера. На мониторе — форма и колонка
 * «что будет дальше» рядом. На телефоне — два шага: сначала причина, потом
 * подробности; каждый умещается целиком, и прокрутки внутри карточек нет.
 */

/** Единственная причина, которой нужно пояснение. */
const FRAUD_NOTE =
  'Самое частое мошенничество на площадке. Разбираем в первую очередь и просим приложить снимок переписки.';

const MAX_DETAILS = 1000;

export function ReportScreen({ role }: { role: 'client' | 'master' }) {
  const styles = useStyles();
  const { P } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const { width } = useWindowDimensions();

  const params = useLocalSearchParams<{
    orderId?: string;
    orderNumber?: string;
    peerId?: string;
    peerName?: string;
  }>();

  const wide = width >= WideScreen;
  useScreenFrame(wide ? styles.wideBody : styles.stepBody);

  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [photos, setPhotos] = useState<{ path: string; preview: string }[]>([]);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openPhoto, setOpenPhoto] = useState<string | null>(null);
  /** Шаг — только на телефоне; на мониторе всё на одном экране */
  const [step, setStep] = useState<1 | 2>(1);

  const peerName = params.peerName || (role === 'client' ? 'мастера' : 'клиента');
  /**
   * Строка над шагами: о каком заказе и о ком речь.
   *
   * Запасное «мастера» — родительный падеж для фраз «на мастера». В строку
   * под заголовком оно попадало голым словом, когда экран открывали без
   * номера и имени (по ссылке, после перезагрузки): человек видел одинокое
   * «мастера» над полосой шагов. Нет ни номера, ни имени — пишем фразу целиком.
   */
  const headLine =
    [params.orderNumber ? `Заказ №${params.orderNumber}` : null, params.peerName || null]
      .filter(Boolean)
      .join(' · ') || `Жалоба на ${peerName}`;

  const addPhoto = useCallback(async () => {
    if (photos.length >= MAX_REPORT_PHOTOS || !session || uploading) return;
    setError(null);

    const image = await pickImageBase64();
    if (!image) return;

    setUploading(true);
    // Папка с id автора — правила доступа к хранилищу пускают его только в неё
    const path = `${session.user.id}/${Date.now()}.${image.ext}`;
    const { path: saved, error: upErr } = await uploadPrivateImage(
      REPORT_BUCKET,
      path,
      image.base64,
      image.ext,
    );
    setUploading(false);

    if (upErr || !saved) {
      setError(`Не удалось загрузить снимок: ${upErr?.message ?? 'неизвестная ошибка'}`);
      return;
    }

    const mime = image.ext === 'jpg' ? 'jpeg' : image.ext;
    // Показываем из того же base64, что загрузили: бакет закрытый, по ссылке
    // оттуда картинку не показать
    setPhotos((prev) => [
      ...prev,
      { path: saved, preview: `data:image/${mime};base64,${image.base64}` },
    ]);
  }, [photos.length, session, uploading]);

  async function submit() {
    if (!reason || !session || !params.orderId || !params.peerId || sending) return;
    setError(null);
    setSending(true);

    const result = await createReport({
      orderId: params.orderId,
      reporterId: session.user.id,
      reportedId: params.peerId,
      reason,
      description: details.trim(),
      photoPaths: photos.map((p) => p.path),
    });

    setSending(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setSent(true);
  }

  // ——— отправлено ———
  if (sent) {
    return (
      <View style={styles.page}>
        {/* Пустое название: крупное «Жалоба отправлена» стоит ниже, и
            повторять его в шапке значит сказать одно и то же дважды.
            Стрелка «назад» при этом остаётся на месте */}
        <Stack.Screen options={{ title: '' }} />
        <View style={styles.doneBox}>
          <Text style={styles.h1}>Жалоба отправлена</Text>
          <Text style={styles.lead}>
            Обычно в течение суток мы напишем вам в чат «Поддержка» — оттуда и ведём разбор. Заказ
            идёт как шёл.
          </Text>
          <ActionButton label="Вернуться к заказу" onPress={() => router.back()} style={styles.doneBtn} />
        </View>
      </View>
    );
  }

  const reasonLabel = REPORT_REASONS.find((r) => r.value === reason)?.label;

  // ——— общее: список причин ———
  const reasons = (
    <View style={styles.reasonCard}>
      {REPORT_REASONS.map((item, i) => {
        const active = reason === item.value;
        return (
          <Pressable
            key={item.value}
            style={({ pressed }) => [
              styles.reasonRow,
              i > 0 && styles.reasonDivided,
              active && styles.reasonActive,
              pressed && styles.reasonPressed,
            ]}
            onPress={() => {
              setReason(item.value);
              // На телефоне выбор причины — это и есть переход дальше:
              // отдельная кнопка «Далее» здесь была бы лишним нажатием
              if (!wide) setStep(2);
            }}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}
          >
            {wide ? (
              <View style={[styles.radio, active && styles.radioOn]}>
                {active ? <View style={styles.radioDot} /> : null}
              </View>
            ) : null}

            <View style={styles.reasonText}>
              <Text style={[styles.reasonLabel, active && styles.reasonLabelOn]}>{item.label}</Text>
              {/* Пояснение есть ровно у одной причины. Появись оно у всех —
                  приём перестанет работать: подсказку читают, пока она
                  редкость */}
              {active && item.value === 'payment_fraud' ? (
                <Text style={styles.reasonNote}>{FRAUD_NOTE}</Text>
              ) : null}
            </View>

            {!wide ? <ChevronRight size={17} color={P.faint} strokeWidth={2} /> : null}
          </Pressable>
        );
      })}
    </View>
  );

  // ——— общее: подробности и снимки ———
  const detailsBlock = (
    <>
      <Text style={styles.label}>Что произошло, своими словами</Text>
      <TextInput
        style={styles.textArea}
        value={details}
        onChangeText={(t) => setDetails(t.slice(0, MAX_DETAILS))}
        placeholder="Опишите, что случилось"
        placeholderTextColor={P.faint}
        multiline
      />
      <View style={styles.underField}>
        <Text style={styles.hint}>Даты, суммы и имена помогают разобраться быстрее</Text>
        <Text style={styles.counter}>
          {details.length} / {MAX_DETAILS}
        </Text>
      </View>

      <Text style={styles.label}>Снимки переписки · до {MAX_REPORT_PHOTOS}</Text>
      <Text style={styles.hint}>Видим только мы. Второй стороне снимки не показываются</Text>
      <View style={styles.photos}>
        {photos.map((photo) => (
          <View key={photo.path} style={styles.thumbWrap}>
            <Pressable onPress={() => setOpenPhoto(photo.preview)}>
              <Image source={{ uri: photo.preview }} style={styles.thumb} contentFit="cover" />
            </Pressable>
            <Pressable
              style={styles.remove}
              onPress={() => setPhotos((prev) => prev.filter((p) => p.path !== photo.path))}
              hitSlop={6}
              accessibilityLabel="Убрать снимок"
            >
              <X size={13} color={P.onFill} strokeWidth={2.5} />
            </Pressable>
          </View>
        ))}
        {photos.length < MAX_REPORT_PHOTOS ? (
          <Pressable style={styles.addPhoto} onPress={addPhoto} disabled={uploading}>
            {uploading ? (
              <ActivityIndicator color={P.muted} />
            ) : (
              <>
                <Plus size={18} color={P.muted} strokeWidth={2} />
                <Text style={styles.addPhotoText}>Снимок</Text>
              </>
            )}
          </Pressable>
        ) : null}
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}
    </>
  );

  // ——————————————————————————————————————————————
  // Монитор: форма и объяснение рядом, действия полосой внизу
  // ——————————————————————————————————————————————
  if (wide) {
    return (
      <View style={styles.page}>
        <Stack.Screen options={{ title: 'Пожаловаться' }} />

        <ScrollView contentContainerStyle={styles.wideBody}>
          <View style={styles.formColumn}>
            {/* Ни стрелки, ни заголовка: и то и другое уже стоит в шапке
                экрана, и крупное «Пожаловаться» там же. Остаётся подпись,
                которой шапка не знает, — о каком заказе речь */}
            <Text style={styles.backText}>
              {headLine}
            </Text>

            <Text style={styles.lead}>
              Жалобу читают люди из Maestria. Второй стороне она не видна, и в переписке о ней
              ничего не появится.
            </Text>

            <Text style={styles.label}>Что случилось</Text>
            {reasons}

            {detailsBlock}
          </View>

          <View style={styles.sideColumn}>
            <WhatNext onOpenChat={() => router.back()} />
          </View>
        </ScrollView>

        {/* Полоса действий прижата к низу: жалобу отправляют один раз, и
            кнопка не должна теряться в конце длинной прокрутки */}
        <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 14) }]}>
          <Text style={styles.barText} numberOfLines={1}>
            {reasonLabel ? `Причина выбрана · «${reasonLabel}»` : 'Сначала выберите причину'}
          </Text>
          <Pressable style={styles.cancel} onPress={() => router.back()}>
            <Text style={styles.cancelText}>Отмена</Text>
          </Pressable>
          <ActionButton
            label="Отправить жалобу"
            busyLabel="Отправляем…"
            onPress={submit}
            busy={sending}
            disabled={!reason || uploading}
          />
        </View>

        <PhotoViewer url={openPhoto} onClose={() => setOpenPhoto(null)} />
      </View>
    );
  }

  // ——————————————————————————————————————————————
  // Телефон: два шага
  // ——————————————————————————————————————————————
  return (
    <View style={styles.page}>
      <Stack.Screen options={{ title: 'Пожаловаться' }} />

      {/* Ни стрелки, ни второго заголовка: и то и другое уже есть в шапке
          экрана. Здесь остаётся только то, чего шапка не знает, — о каком
          заказе речь и на каком мы шаге */}
      <View style={styles.stepHead}>
        <Text style={styles.stepSub} numberOfLines={1}>
          {headLine}
        </Text>
        <Text style={styles.stepCount}>Шаг {step} из 2</Text>
      </View>

      {/* Полоса прогресса: две равные доли, пройденное залито */}
      <View style={styles.progress}>
        <View style={styles.progressOn} />
        <View style={step === 2 ? styles.progressOn : styles.progressOff} />
      </View>

      {step === 1 ? (
        <View style={styles.stepBody}>
          <Text style={styles.h2}>Что случилось?</Text>
          <Text style={styles.stepLead}>
            Выберите одно. Дальше можно будет описать словами и приложить снимки.
          </Text>
          {reasons}

          <View style={styles.spacer} />
          <View style={styles.calm}>
            <Text style={styles.calmText}>
              Жалобу видим только мы. Заказ идёт как шёл, вторая сторона о ней не узнает.
            </Text>
          </View>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.stepBody} keyboardShouldPersistTaps="handled">
          {/* Выбранная причина сводкой: на втором шаге её не видно, а
              менять решение человек передумывает чаще всего именно здесь */}
          <View style={styles.chosen}>
            <View style={styles.chosenText}>
              <Text style={styles.chosenLabel}>Причина</Text>
              <Text style={styles.chosenValue} numberOfLines={2}>
                {reasonLabel}
              </Text>
            </View>
            <Pressable onPress={() => setStep(1)} hitSlop={8} style={webHit(8)}>
              <Text style={styles.change}>Изменить</Text>
            </Pressable>
          </View>

          {detailsBlock}

          <ActionButton
            label="Отправить жалобу"
            busyLabel="Отправляем…"
            onPress={submit}
            busy={sending}
            disabled={uploading}
            disabledNote="Дождитесь, пока загрузятся снимки"
            style={styles.stepSend}
          />
          <Text style={styles.stepNote}>Ответим в чате «Поддержка», обычно за сутки</Text>
        </ScrollView>
      )}

      <PhotoViewer url={openPhoto} onClose={() => setOpenPhoto(null)} />
    </View>
  );
}

/**
 * «Что будет дальше» — то, чего человеку не хватает больше всего.
 *
 * Жалобу пишут в неприятную минуту, и главный страх при отправке: «а он
 * узнает?» и «а заказ теперь встанет?». Ответы на оба стоят рядом с формой,
 * а не приходят потом письмом.
 */
function WhatNext({ onOpenChat }: { onOpenChat: () => void }) {
  const styles = useStyles();
  const { P } = useTheme();

  const steps = [
    'Жалоба уходит в Maestria. Заказ продолжает идти как шёл.',
    'Обычно в течение суток мы пишем вам в чат «Поддержка» — оттуда и ведём разбор.',
    'Вторая сторона не узнает, что жалоба была, пока мы не спросим её сами.',
  ];

  return (
    <View style={styles.next}>
      <Text style={styles.nextLabel}>Что будет дальше</Text>

      {steps.map((text, i) => (
        <View key={text} style={styles.nextRow}>
          <View style={styles.nextNum}>
            <Text style={styles.nextNumText}>{i + 1}</Text>
          </View>
          <Text style={styles.nextText}>{text}</Text>
        </View>
      ))}

      <View style={styles.nextDivider} />
      <Text style={styles.nextHint}>
        Если дело не в нарушении, а в сроках или цене — быстрее решается в переписке с мастером.
      </Text>
      <Pressable style={[styles.nextLink, webHit(6)]} onPress={onOpenChat} hitSlop={6}>
        <Text style={styles.nextLinkText}>Открыть переписку</Text>
        <ChevronRight size={14} color={P.muted} strokeWidth={2} />
      </Pressable>
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  page: { flex: 1, backgroundColor: P.bg },

  // ——— монитор ———
  wideBody: { flexDirection: 'row', gap: 40, paddingHorizontal: 24, paddingTop: 22, paddingBottom: 120 },
  formColumn: { width: 600, flexGrow: 0, flexShrink: 1 },
  sideColumn: { flex: 1, paddingTop: 52 },

  backText: { ...T.meta, fontSize: 13 },
  h1: { ...T.h1, marginTop: Space.sm },
  h2: { ...T.h2, fontSize: 20 },
  lead: { ...T.body, fontSize: 15, lineHeight: 22, maxWidth: 480, marginTop: Space.xs },
  label: { ...T.label, marginTop: Space.xxl, marginBottom: Space.sm },

  // ——— причины ———
  reasonCard: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
    overflow: 'hidden',
    backgroundColor: P.surface,
  },
  reasonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingVertical: 15,
    paddingHorizontal: 18,
    // На телефоне строка — цель для пальца, а не для курсора
    minHeight: 56,
  },
  reasonDivided: { borderTopWidth: 1, borderTopColor: P.lineSoft },
  reasonActive: { backgroundColor: P.bgSoft },
  reasonPressed: { backgroundColor: P.bgSoft },
  radio: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOn: { borderColor: P.ink },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: P.ink },
  reasonText: { flex: 1, gap: 3 },
  reasonLabel: { ...T.body, fontSize: 15, color: P.ink },
  reasonLabelOn: { fontFamily: FontFamily.medium },
  reasonNote: { ...T.meta, fontSize: 12.5, lineHeight: 18 },

  // ——— поле и снимки ———
  textArea: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    paddingVertical: 14,
    paddingHorizontal: 16,
    minHeight: 96,
    fontFamily: FontFamily.regular,
    // 16 — иначе Safari на iPhone увеличивает страницу при фокусе
    fontSize: 16,
    color: P.ink,
    backgroundColor: P.surface,
    textAlignVertical: 'top',
  },
  underField: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Space.md,
    marginTop: Space.sm,
  },
  hint: { ...T.meta, fontSize: 12, lineHeight: 18, color: P.faint, flexShrink: 1 },
  counter: { ...T.number, fontSize: 12, color: P.faint },

  photos: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm + 2, marginTop: Space.sm },
  thumbWrap: { position: 'relative' },
  thumb: { width: 88, height: 88, borderRadius: Radius.md, backgroundColor: P.shareSupplies },
  remove: {
    // 28, а не 22: крестик в углу плитки — самая мелкая цель формы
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
    width: 88,
    height: 88,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: P.figureLine,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  addPhotoText: { ...T.meta, fontSize: 12, color: P.muted, fontFamily: FontFamily.medium },
  error: { ...T.meta, color: P.danger, marginTop: Space.md },

  // ——— полоса действий ———
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.lg,
    paddingTop: 14,
    paddingHorizontal: 24,
    borderTopWidth: 1,
    borderTopColor: P.line,
    backgroundColor: P.bgSoft,
  },
  barText: { ...T.meta, fontSize: 12.5, flex: 1 },
  cancel: { height: ControlHeight, justifyContent: 'center', paddingHorizontal: Space.sm },
  cancelText: { ...T.button, color: P.muted },

  // ——— что будет дальше ———
  next: { backgroundColor: P.sand, borderRadius: Radius.xl, padding: 20, gap: 14 },
  nextLabel: { ...T.label },
  nextRow: { flexDirection: 'row', gap: Space.md },
  nextNum: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: P.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nextNumText: { ...T.meta, fontSize: 11, color: P.onFill, fontFamily: FontFamily.semibold },
  nextText: { ...T.body, fontSize: 13.5, lineHeight: 19, color: P.ink2, flex: 1 },
  // На песочном обычная линия не видна — берём линию фигуры, она темнее
  nextDivider: { height: 1, backgroundColor: P.figureLine },
  nextHint: { ...T.meta, fontSize: 12.5, lineHeight: 18 },
  nextLink: { flexDirection: 'row', alignItems: 'center', gap: Space.xs },
  nextLinkText: { ...T.meta, fontSize: 12.5, color: P.muted, fontFamily: FontFamily.medium },

  // ——— телефон ———
  stepHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingHorizontal: Space.lg,
    paddingVertical: Space.md,
  },
  stepHeadText: { flex: 1, flexShrink: 1 },
  stepTitle: { ...T.body, fontSize: 16, color: P.ink, fontFamily: FontFamily.medium },
  stepSub: { ...T.meta, flex: 1, minWidth: 0, fontSize: 12, color: P.faint },
  stepCount: { ...T.number, fontSize: 12.5, color: P.faint },
  progress: { flexDirection: 'row', height: 3, backgroundColor: P.lineSoft },
  progressOn: { flex: 1, backgroundColor: P.fill },
  progressOff: { flex: 1, backgroundColor: P.lineSoft },

  stepBody: { padding: Space.lg, gap: Space.sm, flexGrow: 1 },
  stepLead: { ...T.meta, fontSize: 13.5, lineHeight: 19, marginBottom: Space.sm },
  spacer: { flex: 1, minHeight: Space.xl },
  calm: { backgroundColor: P.sand, borderRadius: Radius.lg, padding: 14 },
  calmText: { ...T.body, fontSize: 12.5, lineHeight: 18, color: P.ink2 },

  chosen: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    backgroundColor: P.bgSoft,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.lg,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  chosenText: { flex: 1, gap: 2 },
  chosenLabel: { ...T.label, fontSize: 10.5 },
  chosenValue: { ...T.body, fontSize: 14.5, color: P.ink, fontFamily: FontFamily.medium },
  change: { ...T.meta, fontSize: 13, color: P.brandOnTint, fontFamily: FontFamily.medium },

  stepSend: { marginTop: Space.xl },
  stepNote: { ...T.meta, fontSize: 11.5, color: P.faint, textAlign: 'center', marginTop: Space.sm },

  // ——— отправлено ———
  doneBox: { padding: Space.xl, gap: Space.md, maxWidth: 520 },
  doneBtn: { marginTop: Space.md, alignSelf: 'flex-start' },
}));
