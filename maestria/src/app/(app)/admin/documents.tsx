import { Stack } from 'expo-router';
import { ShieldCheck } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { Image, ScrollView, Text, useWindowDimensions, View } from 'react-native';

import { ActionButton } from '@/components/action-button';
import { ChoiceDialog } from '@/components/choice-dialog';
import { EmptyState } from '@/components/empty-state';
import { useScreenFrame } from '@/components/screen-width';
import { CardsSkeleton } from '@/components/skeletons';
import { ContentWidth, FontFamily, Radius, Space, WideScreen } from '@/constants/design';
import { makeStyles } from '@/features/theme/theme';
import {
  decideVerification,
  getPendingVerifications,
  kindInfo,
  REJECT_REASONS,
  type PendingVerification,
} from '@/features/verification/verification';
import { formatPast, formatPastDay } from '@/lib/dates';
import { humanError } from '@/lib/errors';

/**
 * Модерация: документы мастеров на проверке (макет design/Verification.dc.html, экран 5).
 *
 * Модератор сверяет три вещи: жест на селфи тот, что был выдан; лицо на
 * селфи то же, что в паспорте; имя в паспорте то же, что в налоговом
 * реестре (у самозанятых реестр имени не отдаёт — только статус). Фото
 * удаляются сразу после решения, в обе стороны.
 */
export default function AdminDocumentsScreen() {
  const styles = useStyles();
  const { width } = useWindowDimensions();
  const wide = width >= WideScreen;
  useScreenFrame(styles.page);

  const [items, setItems] = useState<PendingVerification[]>([]);
  const [available, setAvailable] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<PendingVerification | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const load = useCallback(() => {
    getPendingVerifications().then((r) => {
      setAvailable(r.available);
      setItems(r.items);
      setLoading(false);
    });
  }, []);

  useEffect(() => load(), [load]);

  async function decide(item: PendingVerification, approve: boolean, reason: string | null) {
    setErrorMsg(null);
    setBusyId(item.id);
    const { error } = await decideVerification(item.id, approve, reason);
    setBusyId(null);
    if (error) {
      setErrorMsg(`Не удалось сохранить решение. ${humanError(error)}`);
      return;
    }
    setItems((prev) => prev.filter((i) => i.id !== item.id));
  }

  if (loading) {
    return (
      <>
        <Stack.Screen options={{ title: 'Документы на проверке' }} />
        <CardsSkeleton />
      </>
    );
  }

  return (
    <>
      <Stack.Screen options={{ title: 'Документы на проверке' }} />
      <ScrollView contentContainerStyle={styles.page}>
        <Text style={styles.meta}>
          {items.length > 0
            ? `${items.length} на проверке · фото удаляются сразу после решения`
            : 'Фото удаляются сразу после решения'}
        </Text>
        {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}

        {!available ? (
          <EmptyState
            icon={ShieldCheck}
            title="Проверка ещё не включена"
            hint="Примените supabase/MASTER_DOCUMENTS.sql в Supabase — после этого заявки мастеров появятся здесь."
          />
        ) : items.length === 0 ? (
          <EmptyState icon={ShieldCheck} title="Новых заявок нет" hint="Заявки приходят из раздела «Проверка документов» у мастеров." />
        ) : (
          items.map((item) => (
            <Case
              key={item.id}
              item={item}
              wide={wide}
              busy={busyId === item.id}
              onApprove={() => decide(item, true, null)}
              onReject={() => setRejecting(item)}
            />
          ))
        )}
      </ScrollView>

      <ChoiceDialog
        visible={rejecting != null}
        title="Почему отклоняем?"
        message="Мастер увидит причину и сможет переснять. Фото удалятся сразу."
        choices={REJECT_REASONS.map((reason) => ({
          label: reason,
          onPress: () => {
            const item = rejecting;
            setRejecting(null);
            if (item) void decide(item, false, reason);
          },
        }))}
        onCancel={() => setRejecting(null)}
      />
    </>
  );
}

function Case({
  item,
  wide,
  busy,
  onApprove,
  onReject,
}: {
  item: PendingVerification;
  wide: boolean;
  busy: boolean;
  onApprove: () => void;
  onReject: () => void;
}) {
  const styles = useStyles();
  const info = kindInfo(item.kind);
  const check = item.innCheck;

  const registry = !item.inn
    ? null
    : !check || check.status === 'unavailable'
      ? `ИНН ${item.inn} · налоговая не ответила — проверьте на nalog.ru`
      : check.status === 'active'
        ? `${check.name ?? (item.kind === 'self_employed' ? 'Самозанятый — имя реестр не отдаёт' : '—')} · действует`
        : check.status === 'closed'
          ? `${check.name ?? '—'} · деятельность прекращена`
          : 'Не найден в реестре';

  const takenLine = item.from_camera
    ? `да${item.selfie_taken_at ? `, ${formatPast(item.selfie_taken_at)}` : ''}`
    : 'нет — выбран готовый файл, будьте внимательнее';

  return (
    <View style={[styles.card, wide && styles.cardWide]}>
      <View style={[styles.photos, !wide && styles.photosNarrow]}>
        <Photo url={item.passportUrl} label="Разворот паспорта" wide={wide} />
        <Photo url={item.selfieUrl} label="Селфи с паспортом" wide={wide} />
      </View>

      <View style={styles.info}>
        <Text style={styles.name}>{item.masterName ?? 'Мастер без имени'}</Text>
        <Text style={styles.metaLine}>
          {[info?.label, item.masterCity, `отправлено ${formatPast(item.created_at)}`].filter(Boolean).join(' · ')}
        </Text>

        <Row k="Жест на селфи" v={item.gesture} strong />
        {registry ? <Row k={item.kind === 'ooo' ? 'Реестр юрлиц' : 'Реестр'} v={registry} /> : null}
        <Row k="Имя в профиле" v={item.masterName ?? '—'} />
        <Row k="Снято камерой" v={takenLine} warn={!item.from_camera} />
        {item.registeredAt ? <Row k="На площадке" v={`с ${formatPastDay(item.registeredAt)}`} /> : null}

        <View style={styles.actions}>
          <ActionButton label="Одобрить" busyLabel="Сохраняем…" busy={busy} onPress={onApprove} style={styles.action} />
          <ActionButton label="Отклонить…" variant="secondary" onPress={onReject} disabled={busy} style={styles.action} />
        </View>
      </View>
      {/* Тихая подсказка, что проверять: три пункта из макета */}
      <Text style={styles.hint}>
        Сверьте: жест тот · лицо на селфи совпадает с паспортом · имя в паспорте совпадает с реестром
      </Text>
    </View>
  );
}

function Photo({ url, label, wide }: { url: string | null; label: string; wide: boolean }) {
  const styles = useStyles();
  return (
    <View style={[styles.photoWrap, wide && styles.photoWrapWide]}>
      {url ? (
        <Image source={{ uri: url }} style={styles.photo} resizeMode="contain" accessibilityLabel={label} />
      ) : (
        <View style={[styles.photo, styles.photoEmpty]}>
          <Text style={styles.hint}>Фото не открылось</Text>
        </View>
      )}
      <Text style={styles.hint}>{label}</Text>
    </View>
  );
}

function Row({ k, v, strong, warn }: { k: string; v: string; strong?: boolean; warn?: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <Text style={styles.rowKey}>{k}</Text>
      <Text style={[styles.rowVal, strong && styles.rowStrong, warn && styles.rowWarn]}>{v}</Text>
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  page: {
    width: '100%',
    maxWidth: ContentWidth + 200,
    alignSelf: 'center',
    padding: Space.lg,
    gap: Space.lg,
    paddingBottom: 48,
  },
  meta: T.meta,
  error: { ...T.meta, color: P.danger },
  hint: { ...T.meta, fontSize: 12, color: P.faint },

  card: { borderWidth: 1, borderColor: P.line, borderRadius: Radius.xl, padding: Space.lg, gap: Space.md },
  cardWide: { padding: Space.xl - 4 },
  photos: { flexDirection: 'row', gap: Space.md },
  photosNarrow: { flexDirection: 'column' },
  photoWrap: { gap: Space.xs },
  photoWrapWide: { flex: 1 },
  photo: { width: '100%', aspectRatio: 4 / 3, borderRadius: Radius.lg, backgroundColor: P.bgSoft },
  photoEmpty: { alignItems: 'center', justifyContent: 'center' },

  info: { gap: Space.xs },
  name: { ...T.title, fontSize: 17 },
  metaLine: { ...T.meta, fontSize: 13, marginBottom: Space.sm },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Space.lg,
    paddingVertical: Space.sm - 1,
    borderTopWidth: 1,
    borderTopColor: P.lineSoft,
  },
  rowKey: { ...T.meta, fontSize: 13, color: P.muted },
  rowVal: { ...T.meta, fontSize: 13, color: P.ink, textAlign: 'right', flexShrink: 1 },
  rowStrong: { fontFamily: FontFamily.semibold },
  rowWarn: { color: P.warning },

  actions: { flexDirection: 'row', gap: Space.sm, marginTop: Space.md },
  action: { flex: 1 },
}));
