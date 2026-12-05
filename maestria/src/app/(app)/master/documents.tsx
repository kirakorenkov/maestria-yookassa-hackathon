import { useFocusEffect } from 'expo-router';
import { Camera, Check, Clock, Hand, Lock, ShieldCheck } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import {
  Image,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/action-button';
import { DocumentsBadge } from '@/components/documents-badge';
import { useScreenFrame } from '@/components/screen-width';
import { SectionTitle } from '@/components/section-title';
import { FormSkeleton } from '@/components/skeletons';
import { ControlHeight, FontFamily, Radius, Space, WideScreen } from '@/constants/design';
import { useAuth } from '@/features/auth/auth-context';
import { getMyMasterProfile } from '@/features/masters/masters';
import { type MasterProfile } from '@/features/masters/types';
import { ProfileShell } from '@/features/profile/ProfileShell';
import { makeStyles, useTheme } from '@/features/theme/theme';
import {
  checkInn,
  DOCUMENT_KINDS,
  innValid,
  kindInfo,
  randomGesture,
  submitVerification,
  getMyVerification,
  type DocumentsKind,
  type InnResult,
  type Verification,
} from '@/features/verification/verification';
import { formatPastDay } from '@/lib/dates';
import { humanError } from '@/lib/errors';
import { takePhotoBase64, type CameraShot } from '@/lib/image-picker';

const webNoOutline = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null;

/**
 * Проверка документов мастера (макет design/Verification.dc.html).
 *
 * Мастер выбирает, кто он; самозанятые, ИП и ателье вводят ИНН, и площадка
 * сверяет его с налоговой; все снимают разворот паспорта и селфи с
 * паспортом и жестом, который выдан прямо сейчас. Модератор сверяет имя в
 * реестре с паспортом и лицо с селфи. Новый мастер виден в каталоге только
 * после одобрения.
 *
 * Пока SQL не применён (supabase/MASTER_DOCUMENTS.sql), таблиц нет — экран
 * честно говорит, что проверка скоро откроется, и ничего не отправляет.
 */
export default function MasterDocumentsScreen() {
  return (
    <ProfileShell>
      <MasterDocumentsBody />
    </ProfileShell>
  );
}

type Step = 'kind' | 'inn' | 'photos';

function MasterDocumentsBody() {
  const styles = useStyles();
  const { P } = useTheme();
  const { session, profile: me } = useAuth();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const wide = width >= WideScreen;
  useScreenFrame([styles.page, wide && styles.pageWide]);

  const [loading, setLoading] = useState(true);
  const [available, setAvailable] = useState(true);
  const [verification, setVerification] = useState<Verification | null>(null);
  const [profile, setProfile] = useState<MasterProfile | null>(null);
  /** Мастер начал заново после отказа — показываем шаги, а не отказ */
  const [restart, setRestart] = useState(false);

  const [step, setStep] = useState<Step>('kind');
  const [kind, setKind] = useState<DocumentsKind>('self_employed');
  const [inn, setInn] = useState('');
  const [innResult, setInnResult] = useState<InnResult | null>(null);
  const [checking, setChecking] = useState(false);
  // Жест выдаётся один раз на заход: перевыбрать его, пока не понравится,
  // нельзя — иначе можно дождаться жеста, который есть на готовом фото
  const [gesture] = useState(randomGesture);
  const [passport, setPassport] = useState<CameraShot | null>(null);
  const [selfie, setSelfie] = useState<CameraShot | null>(null);
  const [consent, setConsent] = useState(false);
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!session) return;
    const uid = session.user.id;
    Promise.all([getMyVerification(uid), getMyMasterProfile(uid)]).then(([v, p]) => {
      setAvailable(v.available);
      setVerification(v.verification);
      setProfile(p);
      setLoading(false);
    });
  }, [session]);

  useFocusEffect(load);

  const info = kindInfo(kind);
  const verifiedAt = profile?.documents_verified_at ?? null;
  const hidden = profile?.needs_documents === true && !verifiedAt;

  async function runInnCheck(value: string) {
    setInnResult(null);
    if (!innValid(value, kind)) return;
    setChecking(true);
    const result = await checkInn(value, kind);
    setChecking(false);
    setInnResult(result);
  }

  async function shoot(which: 'passport' | 'selfie') {
    setErrorMsg(null);
    const shot = await takePhotoBase64(which === 'selfie');
    if (!shot) return;
    if (which === 'passport') setPassport(shot);
    else setSelfie(shot);
  }

  async function send() {
    if (!session || !passport || !selfie) return;
    setErrorMsg(null);
    setSending(true);
    const { error } = await submitVerification({
      masterId: session.user.id,
      kind,
      inn: info?.needsInn ? inn : null,
      gesture,
      passport,
      selfie,
    });
    setSending(false);
    if (error) {
      setErrorMsg(`Не удалось отправить. ${humanError(error)}`);
      return;
    }
    setRestart(false);
    load();
  }

  if (loading) {
    return (
      <View style={[styles.page, wide && styles.pageWide]}>
        <FormSkeleton />
      </View>
    );
  }

  const lead = hidden
    ? 'Пока проверка не пройдена, вас не видно в каталоге. Карточку и портфолио можно заполнять уже сейчас.'
    : 'Отметка «Документы проверены» у имени — клиенты чаще выбирают таких мастеров.';
  // На телефоне SectionTitle отдаёт название шапке, а подзаголовок не
  // показывает — здесь же он главное: «вас не видно в каталоге»
  const title = (
    <>
      <SectionTitle title="Проверка документов" subtitle={lead} />
      {!wide ? <Text style={styles.sub}>{lead}</Text> : null}
    </>
  );

  // ——— таблиц ещё нет ———
  if (!available) {
    return (
      <ScrollView contentContainerStyle={[styles.page, wide && styles.pageWide]}>
        {title}
        <View style={styles.note}>
          <Clock size={18} color={P.muted} />
          <Text style={styles.noteText}>
            Проверка документов откроется в ближайшие дни. Мы напишем, когда можно будет её пройти.
          </Text>
        </View>
      </ScrollView>
    );
  }

  // ——— уже проверен ———
  if (verifiedAt && !restart) {
    return (
      <ScrollView contentContainerStyle={[styles.page, wide && styles.pageWide]}>
        {title}
        <StatusCard
          tone="ok"
          title="Документы проверены"
          subtitle={`${formatPastDay(verifiedAt)} · ${kindInfo(profile?.documents_kind)?.short ?? ''}`}
        />
        <Text style={styles.label}>Так вас видят в каталоге</Text>
        <View style={styles.preview}>
          <Text style={styles.previewName}>{me?.full_name ?? 'Вы'}</Text>
          <DocumentsBadge kind={profile?.documents_kind} verifiedAt={verifiedAt} />
        </View>
      </ScrollView>
    );
  }

  // ——— на проверке ———
  if (verification?.status === 'pending' && !restart) {
    return (
      <ScrollView contentContainerStyle={[styles.page, wide && styles.pageWide]}>
        {title}
        <StatusCard
          tone="wait"
          title="На проверке"
          subtitle={`Отправлено ${formatPastDay(verification.created_at)} · обычно до 1 дня`}
        />
        <View style={styles.steps}>
          {kindInfo(verification.kind)?.needsInn ? <StepLine done text="ИНН отправлен на сверку с налоговой" /> : null}
          <StepLine done text="Фото и селфи получены" />
          <StepLine wait text="Модератор сверяет имя и лицо" />
          <StepLine text={hidden ? 'Карточка появится в каталоге' : 'У имени появится отметка'} last />
        </View>
      </ScrollView>
    );
  }

  const rejected = verification?.status === 'rejected' && !restart;

  // ——— шаги ———
  const canNext =
    step === 'kind' ||
    (step === 'inn' &&
      innValid(inn, kind) &&
      !checking &&
      innResult != null &&
      (innResult.status === 'active' || innResult.status === 'unavailable'));

  const primary =
    step === 'photos'
      ? !passport
        ? { label: 'Снять разворот паспорта', onPress: () => shoot('passport'), disabled: !consent }
        : !selfie
          ? { label: 'Снять селфи с паспортом', onPress: () => shoot('selfie'), disabled: !consent }
          : { label: 'Отправить на проверку', onPress: send, disabled: !consent }
      : {
          label: step === 'inn' ? (innResult?.name ? 'Да, это я — дальше' : 'Дальше') : 'Дальше',
          onPress: () => {
            if (step === 'kind') setStep(info?.needsInn ? 'inn' : 'photos');
            else setStep('photos');
          },
          disabled: !canNext,
        };

  const button = (
    <ActionButton
      label={primary.label}
      busyLabel="Отправляем…"
      busy={sending}
      onPress={primary.onPress}
      disabled={primary.disabled}
      disabledNote={
        step === 'photos' && !consent
          ? 'Отметьте согласие на обработку паспортных данных'
          : step === 'inn' && !canNext
            ? 'Введите ИНН — проверим его в налоговой'
            : undefined
      }
      icon={step === 'photos' && !(passport && selfie) ? <Camera size={17} color={P.onBrand} strokeWidth={2} /> : undefined}
    />
  );

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={[styles.page, wide && styles.pageWide]}>
        {title}

        {rejected ? (
          <View style={styles.rejected}>
            <Text style={styles.rejectedTitle}>Документы не прошли проверку</Text>
            <Text style={styles.rejectedText}>{verification?.reject_reason ?? 'Причина не указана'}</Text>
            <Pressable onPress={() => setRestart(true)} style={styles.rejectedLink} accessibilityRole="button">
              <Text style={styles.rejectedLinkText}>Пройти заново</Text>
            </Pressable>
          </View>
        ) : null}

        {!rejected && step !== 'kind' ? (
          <Pressable
            onPress={() => setStep(step === 'photos' && info?.needsInn ? 'inn' : 'kind')}
            style={styles.backLink}
            accessibilityRole="button"
          >
            <Text style={styles.backLinkText}>← {info?.label}</Text>
          </Pressable>
        ) : null}

        {!rejected && step === 'kind' ? (
          <View style={styles.kinds}>
            {DOCUMENT_KINDS.map((k) => {
              const on = k.key === kind;
              return (
                <Pressable
                  key={k.key}
                  onPress={() => {
                    setKind(k.key);
                    setInn('');
                    setInnResult(null);
                  }}
                  style={({ pressed }) => [styles.kind, on && styles.kindOn, pressed && styles.pressed]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  aria-checked={on}
                >
                  <View style={[styles.radio, on && styles.radioOn]} />
                  <View style={styles.kindText}>
                    <Text style={styles.kindLabel}>{k.label}</Text>
                    <Text style={styles.kindHint}>{k.hint}</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        {!rejected && step === 'inn' ? (
          <InnStep
            kind={kind}
            inn={inn}
            onChange={(v) => {
              setInn(v);
              void runInnCheck(v);
            }}
            checking={checking}
            result={innResult}
          />
        ) : null}

        {!rejected && step === 'photos' ? (
          <PhotosStep
            gesture={gesture}
            passport={passport}
            selfie={selfie}
            consent={consent}
            onConsent={() => setConsent((c) => !c)}
            onRetake={shoot}
          />
        ) : null}

        {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}
        {wide && !rejected ? <View style={styles.inlineAction}>{button}</View> : null}
      </ScrollView>

      {!wide && !rejected ? (
        <View style={[styles.dock, { paddingBottom: Math.max(insets.bottom, Space.lg) }]}>{button}</View>
      ) : null}
    </View>
  );
}

function InnStep({
  kind,
  inn,
  onChange,
  checking,
  result,
}: {
  kind: DocumentsKind;
  inn: string;
  onChange: (v: string) => void;
  checking: boolean;
  result: InnResult | null;
}) {
  const styles = useStyles();
  const { P } = useTheme();
  const need = kind === 'ooo' ? 10 : 12;
  const complete = inn.length === need;
  const broken = complete && !innValid(inn, kind);

  return (
    <View style={styles.block}>
      <Text style={styles.sub}>Сверим ИНН с открытым реестром налоговой. Номер клиентам не показываем.</Text>
      <Text style={styles.label}>ИНН</Text>
      <TextInput
        style={[styles.innInput, webNoOutline]}
        value={inn}
        onChangeText={(t) => onChange(t.replace(/\D/g, '').slice(0, need))}
        keyboardType="number-pad"
        placeholder={kind === 'ooo' ? '10 цифр' : '12 цифр'}
        placeholderTextColor={P.faint}
        maxLength={need}
        accessibilityLabel="ИНН"
      />
      {broken ? <Text style={styles.error}>В номере ошибка — проверьте цифры</Text> : null}
      {checking ? <Text style={styles.hint}>Проверяем в налоговой…</Text> : null}

      {result && !checking ? (
        result.status === 'active' ? (
          <View style={styles.found}>
            <View style={styles.foundHead}>
              <Check size={15} color={P.success} strokeWidth={2.4} />
              <Text style={styles.foundOk}>
                {kind === 'self_employed' ? 'Статус самозанятого подтверждён' : 'Найден в реестре'}
              </Text>
            </View>
            {result.name ? <Text style={styles.foundName}>{result.name}</Text> : null}
            {result.registered ? <KV k="Зарегистрирован" v={result.registered} /> : null}
            {result.ogrn ? <KV k={kind === 'ip' ? 'ОГРНИП' : 'ОГРН'} v={result.ogrn} /> : null}
            <Text style={styles.hint}>
              Дальше — фото паспорта и селфи. Модератор сверит имя в паспорте с именем в реестре.
            </Text>
          </View>
        ) : result.status === 'unavailable' ? (
          <Text style={styles.hint}>
            Налоговая сейчас не отвечает. Можно продолжать — модератор проверит ИНН сам.
          </Text>
        ) : (
          <Text style={styles.error}>
            {result.status === 'closed'
              ? 'По этому ИНН деятельность прекращена. Проверьте номер или выберите другой вариант.'
              : kind === 'self_employed'
                ? 'Этот ИНН не зарегистрирован как самозанятый. Проверьте номер или выберите «Частный мастер».'
                : 'Не нашли такой ИНН в реестре — проверьте цифры.'}
          </Text>
        )
      ) : null}
    </View>
  );
}

function PhotosStep({
  gesture,
  passport,
  selfie,
  consent,
  onConsent,
  onRetake,
}: {
  gesture: string;
  passport: CameraShot | null;
  selfie: CameraShot | null;
  consent: boolean;
  onConsent: () => void;
  onRetake: (which: 'passport' | 'selfie') => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();

  const shotRow = (which: 'passport' | 'selfie', n: number, title: string, hint: string, shot: CameraShot | null) => (
    <Pressable
      onPress={() => (shot ? onRetake(which) : undefined)}
      disabled={!shot}
      style={styles.shotRow}
      accessibilityRole={shot ? 'button' : undefined}
      accessibilityLabel={shot ? `${title}: переснять` : title}
    >
      {shot ? (
        <Image source={{ uri: `data:image/jpeg;base64,${shot.base64}` }} style={styles.shotThumb} />
      ) : (
        <View style={styles.num}>
          <Text style={styles.numText}>{n}</Text>
        </View>
      )}
      <View style={styles.kindText}>
        <Text style={styles.kindLabel}>{title}</Text>
        <Text style={styles.kindHint}>{shot ? 'снято · нажмите, чтобы переснять' : hint}</Text>
      </View>
      {shot ? <Check size={18} color={P.success} strokeWidth={2.4} /> : null}
    </Pressable>
  );

  return (
    <View style={styles.block}>
      <Text style={styles.sub}>Снимать только камерой. Модератор сверит лицо и имя — обычно в течение дня.</Text>
      {shotRow('passport', 1, 'Разворот с фото', 'разворот паспорта целиком, без бликов', passport)}
      {shotRow('selfie', 2, 'Селфи с паспортом', 'лицо и разворот в одном кадре', selfie)}

      <View style={styles.gesture}>
        <View style={styles.gestureIcon}>
          <Hand size={24} color={P.ink} strokeWidth={1.8} />
        </View>
        <View style={styles.kindText}>
          <Text style={styles.gestureTitle}>{gesture}</Text>
          <Text style={styles.kindHint}>на селфи, свободной рукой — так мы поймём, что снимок сделан сейчас</Text>
        </View>
      </View>

      <View style={styles.safe}>
        <Lock size={16} color={P.ink} strokeWidth={2} />
        <Text style={styles.safeText}>
          <Text style={styles.safeStrong}>Фото видит только модератор.</Text> Сразу после решения удаляем —
          остаётся только отметка «проверено».
        </Text>
      </View>

      <Pressable
        onPress={onConsent}
        style={styles.consent}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: consent }}
        // accessibilityState в браузере до разметки не доходит
        aria-checked={consent}
      >
        <View style={[styles.box, consent && styles.boxOn]}>
          {consent ? <Check size={13} color={P.onFill} strokeWidth={3} /> : null}
        </View>
        <Text style={styles.consentText}>
          Согласен на обработку паспортных данных для проверки: фото увидит только модератор и удалит после
          решения
        </Text>
      </Pressable>
    </View>
  );
}

function StatusCard({ tone, title, subtitle }: { tone: 'ok' | 'wait'; title: string; subtitle: string }) {
  const styles = useStyles();
  const { P } = useTheme();
  return (
    <View style={styles.status}>
      <View style={[styles.ring, tone === 'ok' ? styles.ringOk : styles.ringWait]}>
        {tone === 'ok' ? (
          <ShieldCheck size={28} color={P.success} strokeWidth={2} />
        ) : (
          <Clock size={28} color={P.warning} strokeWidth={2} />
        )}
      </View>
      <Text style={styles.statusTitle}>{title}</Text>
      <Text style={styles.statusSub}>{subtitle}</Text>
    </View>
  );
}

function StepLine({ text, done, wait, last }: { text: string; done?: boolean; wait?: boolean; last?: boolean }) {
  const styles = useStyles();
  return (
    <View style={[styles.stepLine, !last && styles.stepLineDivided]}>
      <View style={[styles.dot, done && styles.dotOk, wait && styles.dotWait]} />
      <Text style={styles.stepText}>{text}</Text>
    </View>
  );
}

function KV({ k, v }: { k: string; v: string }) {
  const styles = useStyles();
  return (
    <View style={styles.kv}>
      <Text style={styles.kvKey}>{k}</Text>
      <Text style={styles.kvVal}>{v}</Text>
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  root: { flex: 1 },
  page: { paddingHorizontal: Space.lg, paddingTop: Space.sm, paddingBottom: 48, gap: Space.md },
  pageWide: { paddingTop: 36, paddingHorizontal: 40, maxWidth: 640 + 80, width: '100%' },
  block: { gap: Space.sm },
  sub: { ...T.meta, fontSize: 13.5, lineHeight: 19, color: P.muted },
  label: { ...T.label, marginTop: Space.sm },
  hint: { ...T.meta, fontSize: 12.5, lineHeight: 18, color: P.faint },
  error: { ...T.meta, fontSize: 13, color: P.danger },
  pressed: { opacity: 0.7 },

  note: {
    flexDirection: 'row',
    gap: Space.md,
    padding: Space.lg,
    borderRadius: Radius.lg,
    backgroundColor: P.bgSoft,
  },
  noteText: { ...T.body, fontSize: 14, color: P.ink2, flex: 1 },

  kinds: { gap: Space.sm },
  kind: {
    flexDirection: 'row',
    gap: Space.md,
    alignItems: 'flex-start',
    padding: Space.md + 2,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.lg,
  },
  kindOn: { borderColor: P.ink, borderWidth: 1.5, padding: Space.md + 1.5 },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, borderColor: P.line, marginTop: 1 },
  radioOn: { borderWidth: 6, borderColor: P.ink },
  kindText: { flex: 1, minWidth: 0, gap: 2 },
  kindLabel: { ...T.body, fontSize: 15, color: P.ink, fontFamily: FontFamily.medium },
  kindHint: { ...T.meta, fontSize: 12.5, lineHeight: 17, color: P.muted },

  backLink: { alignSelf: 'flex-start', paddingVertical: Space.xs },
  backLinkText: { ...T.meta, fontSize: 13, color: P.muted },

  innInput: {
    height: ControlHeight + 4,
    borderWidth: 1,
    borderColor: P.ink,
    borderRadius: Radius.md,
    paddingHorizontal: Space.md + 2,
    fontFamily: FontFamily.medium,
    fontSize: 18,
    letterSpacing: 1.5,
    color: P.ink,
    fontVariant: ['tabular-nums'],
  },
  found: { borderWidth: 1, borderColor: P.line, borderRadius: Radius.lg, padding: Space.md + 2, gap: Space.xs },
  foundHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  foundOk: { ...T.meta, fontSize: 12.5, color: P.success, fontFamily: FontFamily.medium },
  foundName: { ...T.title, fontSize: 16, marginTop: 2 },
  kv: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Space.md,
    paddingVertical: Space.xs + 2,
    borderTopWidth: 1,
    borderTopColor: P.lineSoft,
  },
  kvKey: { ...T.meta, fontSize: 13, color: P.muted },
  kvVal: { ...T.meta, fontSize: 13, color: P.ink, textAlign: 'right', flexShrink: 1 },

  shotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    padding: Space.md,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.lg,
  },
  shotThumb: { width: 44, height: 44, borderRadius: Radius.sm, backgroundColor: P.bgSoft },
  num: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  numText: { ...T.meta, fontSize: 12.5, color: P.muted, fontFamily: FontFamily.semibold },
  gesture: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    padding: Space.lg,
    borderWidth: 1.5,
    borderColor: P.ink,
    borderRadius: Radius.lg,
  },
  gestureIcon: {
    width: 48,
    height: 48,
    borderRadius: Radius.md,
    backgroundColor: P.bgSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gestureTitle: { ...T.title, fontSize: 16 },
  safe: { flexDirection: 'row', gap: Space.sm + 2, padding: Space.md, borderRadius: Radius.md, backgroundColor: P.bgSoft },
  safeText: { ...T.meta, fontSize: 12.5, lineHeight: 18, color: P.muted, flex: 1 },
  safeStrong: { color: P.ink, fontFamily: FontFamily.medium },
  consent: { flexDirection: 'row', gap: Space.sm + 2, alignItems: 'flex-start', paddingVertical: Space.xs },
  box: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { backgroundColor: P.fill, borderColor: P.fill },
  consentText: { ...T.meta, fontSize: 12.5, lineHeight: 18, color: P.muted, flex: 1 },

  status: { alignItems: 'center', paddingVertical: Space.lg, gap: Space.xs },
  ring: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', marginBottom: Space.sm },
  ringOk: { backgroundColor: P.bgSoft },
  ringWait: { backgroundColor: P.sand },
  statusTitle: { ...T.title, fontSize: 19 },
  statusSub: { ...T.meta, fontSize: 13, color: P.muted },
  steps: { borderWidth: 1, borderColor: P.line, borderRadius: Radius.lg, paddingHorizontal: Space.md + 2 },
  stepLine: { flexDirection: 'row', alignItems: 'center', gap: Space.sm + 2, paddingVertical: Space.md - 1 },
  stepLineDivided: { borderBottomWidth: 1, borderBottomColor: P.lineSoft },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: P.line },
  dotOk: { backgroundColor: P.success },
  dotWait: { backgroundColor: P.warning },
  stepText: { ...T.body, fontSize: 14, color: P.ink },

  preview: { borderWidth: 1, borderColor: P.line, borderRadius: Radius.lg, padding: Space.md + 2, gap: 3 },
  previewName: { ...T.title, fontSize: 15.5 },

  rejected: { borderWidth: 1, borderColor: P.danger, borderRadius: Radius.lg, padding: Space.lg, gap: Space.xs },
  rejectedTitle: { ...T.title, fontSize: 16, color: P.danger },
  rejectedText: { ...T.body, fontSize: 14, color: P.ink },
  rejectedLink: { alignSelf: 'flex-start', marginTop: Space.xs, paddingVertical: Space.xs },
  rejectedLinkText: { ...T.body, fontSize: 14, color: P.ink, fontFamily: FontFamily.medium, textDecorationLine: 'underline' },

  inlineAction: { marginTop: Space.md, maxWidth: 360 },
  dock: {
    borderTopWidth: 1,
    borderTopColor: P.lineSoft,
    backgroundColor: P.surface,
    paddingHorizontal: Space.lg,
    paddingTop: Space.md,
  },
}));
