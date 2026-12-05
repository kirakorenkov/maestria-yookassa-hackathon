import { Camera, Check, X } from 'lucide-react-native';
import { useState } from 'react';
import { Image, Pressable, Text, TextInput, View } from 'react-native';

import { ControlHeight, FontFamily, Radius, Space } from '@/constants/design';
import { useResolvedPhotos } from '@/hooks/use-resolved-photos';
import { pickImageBase64 } from '@/lib/image-picker';
import { uploadPrivateImage } from '@/lib/storage';

import { markStage, ORDER_STAGES, type OrderStage, type OrderStageRow } from './stages';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { humanError } from '@/lib/errors';

const BUCKET = 'order-stages';
const MAX_PHOTOS = 3;

/**
 * Отметка этапа мастером.
 *
 * Главное требование — скорость: у мастера руки в работе, и если отметка
 * стоит больше одного нажатия, он не будет её ставить вовсе. Поэтому этап
 * отмечается сразу по нажатию, а подпись и фото — необязательное дополнение
 * сверху, а не условие.
 */
export function StageMarker({
  orderId,
  rows,
  onChanged,
}: {
  orderId: string;
  rows: OrderStageRow[];
  /**
   * Этап отмечен. Аргументом — какой именно: экрану заказа это нужно,
   * чтобы поймать «К примерке» и спросить, звать ли клиента выбирать время.
   */
  onChanged: (stage: OrderStage) => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();
  const marked = new Set(rows.map((r) => r.stage));
  const [open, setOpen] = useState<OrderStage | null>(null);
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const shownPhotos = useResolvedPhotos(photos);

  function startEditing(stage: OrderStage) {
    const existing = rows.find((r) => r.stage === stage);
    setOpen(stage);
    setNote(existing?.note ?? '');
    setPhotos(existing?.photo_urls ?? []);
    setErrorMsg(null);
  }

  async function handleAddPhoto() {
    const picked = await pickImageBase64();
    if (!picked) return;

    setBusy(true);
    const path = `${orderId}/${Date.now()}.${picked.ext}`;
    const { path: stored, error } = await uploadPrivateImage(BUCKET, path, picked.base64, picked.ext);
    setBusy(false);

    if (error || !stored) {
      setErrorMsg('Не удалось загрузить фото. Попробуйте ещё раз.');
      return;
    }
    setPhotos((prev) => [...prev, stored]);
  }

  async function handleSave(stage: OrderStage) {
    setBusy(true);
    setErrorMsg(null);
    const { error } = await markStage({ orderId, stage, note, photoUrls: photos });
    setBusy(false);

    if (error) {
      setErrorMsg(`Не удалось отметить этап. ${humanError(error)}`);
      return;
    }
    setOpen(null);
    setNote('');
    setPhotos([]);
    onChanged(stage);
  }

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>Отметить этап</Text>

      <View style={styles.chips}>
        {ORDER_STAGES.map(({ key, label }) => {
          const done = marked.has(key);
          return (
            <Pressable
              key={key}
              style={[styles.chip, done && styles.chipDone, open === key && styles.chipOpen]}
              onPress={() => startEditing(key)}
            >
              {done ? <Check size={12} color={P.success} strokeWidth={3} /> : null}
              <Text style={[styles.chipText, done && styles.chipTextDone]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>

      {open ? (
        <View style={styles.form}>
          <TextInput
            style={styles.noteInput}
            placeholder="Что сделано — необязательно"
            placeholderTextColor={P.faint}
            value={note}
            onChangeText={setNote}
            multiline
          />

          {/* Фото процесса: одна картинка снимает больше вопросов, чем абзац
              текста, — клиенту важно увидеть вещь, а не прочитать про неё */}
          <View style={styles.photoRow}>
            {shownPhotos.map((uri, index) =>
              uri ? (
                <View key={photos[index]} style={styles.thumbWrap}>
                  <Image source={{ uri }} style={styles.thumb} />
                  <Pressable
                    style={styles.removeBtn}
                    onPress={() => setPhotos((prev) => prev.filter((_, i) => i !== index))}
                    hitSlop={6}
                  >
                    <X size={11} color={P.onFill} strokeWidth={2.5} />
                  </Pressable>
                </View>
              ) : (
                <View key={index} style={styles.thumb} />
              ),
            )}
            {photos.length < MAX_PHOTOS ? (
              <Pressable style={styles.addPhoto} onPress={handleAddPhoto} disabled={busy}>
                <Camera size={16} color={P.muted} strokeWidth={1.8} />
                <Text style={styles.addPhotoText}>Фото</Text>
              </Pressable>
            ) : null}
          </View>

          {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}

          <View style={styles.actions}>
            <Pressable
              style={[styles.saveBtn, busy && styles.disabled]}
              onPress={() => handleSave(open)}
              disabled={busy}
            >
              <Text style={styles.saveText}>{busy ? 'Сохраняем…' : 'Отметить'}</Text>
            </Pressable>
            <Pressable style={styles.cancelBtn} onPress={() => setOpen(null)}>
              <Text style={styles.cancelText}>Отмена</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <Text style={styles.hint}>
          Клиент увидит отметку сразу — и перестанет спрашивать, как идут дела.
        </Text>
      )}
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  wrap: { gap: Space.sm, paddingVertical: Space.sm },
  label: T.label,

  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm },
  // Высота 34, а не 25: этапы отмечают пальцем на ходу, между шитьём, и по
  // тонким пилюлям промахивались — а рядом стоит «Заказ выполнен»
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    minHeight: 34,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.pill,
    paddingHorizontal: Space.md,
    paddingVertical: 6,
  },
  chipDone: { borderColor: P.success },
  chipOpen: { backgroundColor: P.bgSoft },
  chipText: { ...T.meta, fontSize: 12.5, color: P.ink },
  chipTextDone: { color: P.success, fontFamily: FontFamily.medium },

  form: { gap: Space.sm },
  noteInput: {
    minHeight: 54,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    paddingHorizontal: Space.md,
    fontFamily: FontFamily.regular,
    // 16 — иначе Safari на iPhone увеличивает страницу при фокусе
    fontSize: 16,
    color: P.ink,
    paddingVertical: Space.sm,
    textAlignVertical: 'top',
  },

  photoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm, alignItems: 'center' },
  thumbWrap: { position: 'relative' },
  thumb: { width: 56, height: 56, borderRadius: Radius.sm, backgroundColor: P.lineSoft },
  removeBtn: {
    position: 'absolute',
    top: -5,
    right: -5,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: P.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addPhoto: {
    width: 56,
    height: 56,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: P.line,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
  },
  addPhotoText: { ...T.meta, fontSize: 10.5 },

  hint: { ...T.meta, fontSize: 12, lineHeight: 17 },
  error: { ...T.meta, color: P.danger },

  actions: { flexDirection: 'row', gap: Space.sm },
  saveBtn: {
    flex: 1,
    height: ControlHeight - 10,
    borderRadius: Radius.md,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveText: { ...T.button, fontSize: 13.5, color: P.onBrand },
  cancelBtn: {
    height: ControlHeight - 10,
    paddingHorizontal: Space.lg,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: { ...T.button, fontSize: 13.5, color: P.ink },
  disabled: { opacity: 0.5 },
}));
