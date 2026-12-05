import { useState } from 'react';

import { ImageCropper, type CropRect } from '@/components/image-cropper';
import { useAuth } from '@/features/auth/auth-context';
import { cropToJpegBase64 } from '@/lib/crop-image';
import { pickImageForCrop, type PickedForCrop } from '@/lib/image-picker';
import { uploadImage, uploadThumb } from '@/lib/storage';
import { AVATAR_THUMB_WIDTH } from '@/lib/thumbs';

import { updateAvatar } from './profile';

/**
 * Сторона сохраняемого аватара.
 *
 * Показываем его максимум в 96 точек, то есть 288 пикселей даже на самом
 * плотном экране. 512 даёт запас на вырост, а фото с телефона по 4000 пикселей
 * в аватаре — это несколько мегабайт трафика ради круга размером с ноготь.
 */
const SIDE = 512;

/**
 * Смена аватара целиком: выбрать фото → выбрать кадр → загрузить → сохранить.
 *
 * Один хук на четыре экрана (профили клиента и мастера, «Личные данные»,
 * редактирование карточки мастера). До этого в каждом лежала своя копия одной
 * и той же процедуры — четыре места, которые нужно было не забыть поправить
 * вместе; кадрирование в такой расстановке пришлось бы дописывать четырежды.
 *
 * Экран получает `pick` для кнопки и `cropper` — его нужно отрисовать; сам
 * модальный диалог появляется и исчезает по внутреннему состоянию.
 */
export function useAvatarUpload() {
  const { session, refreshProfile } = useAuth();

  const [picked, setPicked] = useState<PickedForCrop | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Снять фото профиля. Файл в хранилище остаётся — его перезапишет
   *  следующая загрузка по тому же пути */
  async function remove() {
    if (!session || busy) return;
    setBusy(true);
    setError(null);
    const { error: saveError } = await updateAvatar(session.user.id, null);
    if (saveError) setError('Не удалось убрать фото');
    else await refreshProfile();
    setBusy(false);
  }

  async function pick() {
    if (busy) return;
    setError(null);
    const chosen = await pickImageForCrop();
    if (chosen) setPicked(chosen);
  }

  async function confirm(crop: CropRect) {
    if (!session || !picked) return;
    setBusy(true);
    setError(null);
    try {
      const base64 = await cropToJpegBase64(picked.uri, crop, SIDE);
      if (!base64) throw new Error('Не удалось обработать фото');

      // Путь всегда один и тот же, расширение тоже: обрезанное сохраняем JPEG,
      // поэтому прежний avatar.png не остаётся висеть рядом мёртвым файлом.
      const path = `${session.user.id}/avatar.jpg`;
      const { url, error: uploadError } = await uploadImage('avatars', path, base64, 'jpg');
      if (uploadError || !url) throw uploadError ?? new Error('Не удалось загрузить фото');

      /**
       * Рядом кладём копию поменьше — её показывают списки.
       *
       * Режем из исходника ещё раз, а не из уже готового квадрата: второе
       * пережатие JPEG добавляет к портрету заметную грязь, а исходник под
       * рукой всё равно есть.
       */
      const small = await cropToJpegBase64(picked.uri, crop, AVATAR_THUMB_WIDTH, 0.7);
      await uploadThumb('avatars', path, small);

      const { error: saveError } = await updateAvatar(session.user.id, url);
      if (saveError) throw saveError;

      await refreshProfile();
      setPicked(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось загрузить фото');
    } finally {
      setBusy(false);
    }
  }

  const cropper = picked ? (
    <ImageCropper
      uri={picked.uri}
      width={picked.width}
      height={picked.height}
      round
      hint="Потяните фото, чтобы выбрать кадр. В круг попадёт то, что видно чётко."
      confirmLabel="Поставить фото"
      busy={busy}
      onCancel={() => {
        if (!busy) setPicked(null);
      }}
      onConfirm={confirm}
    />
  ) : null;

  return { pick, remove, cropper, busy, error };
}
