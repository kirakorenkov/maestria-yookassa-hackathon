import { Image } from 'expo-image';
import { Minus, Plus } from 'lucide-react-native';
import { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { ControlHeight, Radius, Space } from '@/constants/design';
import { makeStyles, useTheme } from '@/features/theme/theme';

/** Рамка обрезки в пикселях исходного файла — то, что понимает ImageManipulator. */
export interface CropRect {
  originX: number;
  originY: number;
  width: number;
  height: number;
}

interface Props {
  uri: string;
  /** Настоящий размер файла: рамка считается в его пикселях, а не в экранных. */
  width: number;
  height: number;
  /** Пропорции кадра, ширина/высота. 1 — квадрат, 0.75 — портрет 3:4. */
  aspect?: number;
  /** Круглое окно — для аватара. У прямоугольного кадра маска не нужна вовсе. */
  round?: boolean;
  title?: string;
  hint?: string;
  confirmLabel?: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: (crop: CropRect) => void;
}

/** Насколько можно приблизить. Больше четырёх — это уже пиксели, а не портрет. */
const MAX_ZOOM = 4;
const STEP = 1.3;

// курсор и запрет выделения на вебе (в RN-стилях этих полей нет)
const grab = (dragging: boolean) =>
  Platform.OS === 'web'
    ? ({ cursor: dragging ? 'grabbing' : 'grab', userSelect: 'none' } as object)
    : null;

function setPageSelect(enabled: boolean) {
  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    document.body.style.userSelect = enabled ? '' : 'none';
  }
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/**
 * Выбор кадра: окно нужных пропорций, фото двигается и масштабируется.
 *
 * Зачем вообще. Раньше фото уходило на сервер целиком, а нужную форму ему
 * придавал уже показ — обрезая по центру. Для портрета в полный рост это
 * означало круг с животом в аватаре и срезанную голову в портфолио. Системная
 * обрезка помогла бы, но её нет на вебе, а именно там сидят мастера.
 *
 * Что видно человеку: фото в рамке кадра, его можно таскать и приближать. У
 * круглого кадра углы показываем приглушёнными, а не прячем: иначе непонятно,
 * что именно ты двигаешь и много ли осталось за кадром. У прямоугольного
 * маска не нужна — границы окна и есть границы кадра.
 *
 * Наружу отдаём не картинку, а рамку в пикселях исходника. Резать — забота
 * вызывающего: так этот компонент остаётся про «выбрать кадр» и ничего не
 * знает ни про хранилище, ни про формат файла.
 */
export function ImageCropper({
  uri,
  width,
  height,
  aspect = 1,
  round = false,
  title = 'Как будет выглядеть фото',
  hint = 'Потяните фото, чтобы выбрать кадр.',
  confirmLabel = 'Готово',
  busy,
  onCancel,
  onConfirm,
}: Props) {
  const styles = useStyles();
  const { P } = useTheme();
  const { width: screenW } = useWindowDimensions();

  // Окно кадрирования: на узком экране по ширине, дальше не растёт. Высоту
  // задают пропорции кадра — рамка на экране показывает ровно то, что уедет
  // на сервер, без домысливания.
  const viewW = Math.min(300, screenW - Space.xl * 4);
  const viewH = viewW / aspect;

  /**
   * Масштаб «фото закрывает окно целиком».
   *
   * Берём максимум из отношений, а не минимум: при минимуме узкая сторона
   * упёрлась бы в границу и в углу окна появилась бы пустота.
   */
  const cover = useMemo(
    () => Math.max(viewW / width, viewH / height),
    [viewW, viewH, width, height],
  );

  const [zoom, setZoom] = useState(1);
  // Сдвиг левого верхнего угла фото относительно угла окна — всегда ≤ 0
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);

  // PanResponder создаётся один раз, поэтому свежие значения читает из ref
  const stateRef = useRef({ zoom, offset, cover, viewW, viewH });
  stateRef.current = { zoom, offset, cover, viewW, viewH };
  const startRef = useRef({ x: 0, y: 0, zoom: 1, dist: 0 });

  /** Не даём утащить фото так, чтобы в окне оказался край и пустота за ним. */
  function clampOffset(x: number, y: number, z: number) {
    const dispW = width * cover * z;
    const dispH = height * cover * z;
    return {
      x: clamp(x, viewW - dispW, 0),
      y: clamp(y, viewH - dispH, 0),
    };
  }

  /**
   * Меняет масштаб, удерживая на месте то, что сейчас в центре круга.
   *
   * Без этого приближение уводит кадр: фото растёт от левого верхнего угла, и
   * лицо, поставленное в центр, уползает вниз-вправо.
   */
  function applyZoom(next: number) {
    const { zoom: z0, offset: o0 } = stateRef.current;
    const z = clamp(next, 1, MAX_ZOOM);
    // точка в пикселях исходника, стоящая сейчас по центру окна
    const cx = (-o0.x + viewW / 2) / (cover * z0);
    const cy = (-o0.y + viewH / 2) / (cover * z0);
    const x = viewW / 2 - cx * cover * z;
    const y = viewH / 2 - cy * cover * z;
    setZoom(z);
    setOffset(clampOffset(x, y, z));
  }

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      // не отдаём жест прокрутке страницы — иначе на телефоне вместо
      // перетаскивания фото уезжает вся модалка
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const { offset: o, zoom: z } = stateRef.current;
        const touches = e.nativeEvent.touches;
        startRef.current = {
          x: o.x,
          y: o.y,
          zoom: z,
          dist: touches.length === 2 ? touchDistance(touches) : 0,
        };
        setDragging(true);
        setPageSelect(false);
      },
      onPanResponderMove: (e, g) => {
        const s = startRef.current;
        const touches = e.nativeEvent.touches;

        // Два пальца — щипок. Считаем от расстояния в момент захвата, поэтому
        // масштаб не «прыгает», когда второй палец опускается позже первого.
        if (touches.length === 2) {
          const dist = touchDistance(touches);
          if (s.dist > 0 && dist > 0) applyZoom(s.zoom * (dist / s.dist));
          return;
        }

        const { zoom: z } = stateRef.current;
        setOffset(clampOffset(s.x + g.dx, s.y + g.dy, z));
      },
      onPanResponderRelease: () => {
        setDragging(false);
        setPageSelect(true);
      },
      onPanResponderTerminate: () => {
        setDragging(false);
        setPageSelect(true);
      },
    }),
  ).current;

  /** Переводит показанное на экране в рамку в пикселях исходного файла. */
  function currentCrop(): CropRect {
    const k = cover * zoom; // во столько раз фото показано крупнее оригинала
    // округляем и подрезаем по краю: от дробных значений и накопленной
    // погрешности рамка может на пиксель вылезти за файл, и обрезка упадёт
    const w = Math.min(Math.round(viewW / k), width);
    const h = Math.min(Math.round(viewH / k), height);
    return {
      originX: clamp(Math.round(-offset.x / k), 0, width - w),
      originY: clamp(Math.round(-offset.y / k), 0, height - h),
      width: w,
      height: h,
    };
  }

  const dispW = width * cover * zoom;
  const dispH = height * cover * zoom;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.hint}>{hint}</Text>

          <View style={styles.stage}>
            <View
              style={[styles.window, { width: viewW, height: viewH }, grab(dragging)]}
              {...pan.panHandlers}
            >
              <Image
                source={{ uri }}
                style={{ width: dispW, height: dispH, marginLeft: offset.x, marginTop: offset.y }}
                contentFit="fill"
                pointerEvents="none"
              />
              {/* Круг поверх фото: затемняем углы, но не прячем их совсем —
                  человеку нужно видеть, что он двигает и что осталось вне кадра.
                  Настоящих масок в RN нет, поэтому «дырку» делаем рамкой.
                  Тонкость: рамка рисуется ВНУТРЬ, поэтому квадрат должен быть
                  вдвое больше окна и торчать за него — тогда внутренний край
                  рамки как раз обводит круг нужного размера, а сама заливка
                  уходит за края и обрезается по окну.

                  Прямоугольному кадру маска не нужна: границы окна и есть
                  границы кадра, затемнять снаружи нечего. */}
              {round ? (
                <View
                  pointerEvents="none"
                  style={[
                    styles.mask,
                    {
                      left: -viewW / 2,
                      top: -viewH / 2,
                      width: viewW * 2,
                      height: viewH * 2,
                      borderRadius: viewW,
                      borderWidth: viewW / 2,
                      borderColor: 'rgba(20,18,16,0.55)',
                    },
                  ]}
                />
              ) : null}
            </View>
          </View>

          <View style={styles.zoomRow}>
            <Pressable
              style={({ pressed }) => [styles.zoomBtn, pressed && styles.pressed]}
              onPress={() => applyZoom(zoom / STEP)}
              disabled={zoom <= 1}
              accessibilityLabel="Отдалить"
            >
              <Minus size={18} color={zoom <= 1 ? P.muted : P.ink} />
            </Pressable>
            <View style={styles.track}>
              <View style={[styles.trackFill, { width: `${((zoom - 1) / (MAX_ZOOM - 1)) * 100}%` }]} />
            </View>
            <Pressable
              style={({ pressed }) => [styles.zoomBtn, pressed && styles.pressed]}
              onPress={() => applyZoom(zoom * STEP)}
              disabled={zoom >= MAX_ZOOM}
              accessibilityLabel="Приблизить"
            >
              <Plus size={18} color={zoom >= MAX_ZOOM ? P.muted : P.ink} />
            </Pressable>
          </View>

          <View style={styles.actions}>
            <Pressable
              style={({ pressed }) => [styles.btn, styles.confirmBtn, pressed && styles.pressed]}
              onPress={() => onConfirm(currentCrop())}
              disabled={busy}
            >
              {busy ? (
                <ActivityIndicator color={P.onFill} />
              ) : (
                <Text style={styles.confirmText} numberOfLines={1}>
                  {confirmLabel}
                </Text>
              )}
            </Pressable>
            <Pressable
              style={({ pressed }) => [styles.btn, styles.cancelBtn, pressed && styles.cancelPressed]}
              onPress={onCancel}
              disabled={busy}
            >
              <Text style={styles.cancelText} numberOfLines={1}>
                Отмена
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** Расстояние между двумя пальцами — основа щипка. */
function touchDistance(touches: { pageX: number; pageY: number }[]): number {
  const [a, b] = touches;
  return Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY);
}

const useStyles = makeStyles(({ P, T }) => ({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(20,18,16,0.35)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Space.xl,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: P.surface,
    borderRadius: Radius.lg,
    padding: Space.xl,
    gap: Space.sm,
  },
  title: { ...T.title, fontSize: 18 },
  hint: { ...T.body, fontSize: 14, lineHeight: 21, color: P.muted },
  stage: { alignItems: 'center', marginTop: Space.md },
  window: {
    overflow: 'hidden',
    borderRadius: Radius.md,
    backgroundColor: P.bgSoft,
  },
  mask: { position: 'absolute' },
  zoomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    marginTop: Space.lg,
  },
  zoomBtn: {
    width: 36,
    height: 36,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Полоса показывает степень приближения. Не тянется — это индикатор, а не
  // регулятор: тянуть предлагается само фото, и два способа одного действия
  // рядом только путают.
  track: { flex: 1, height: 3, borderRadius: 2, backgroundColor: P.line, overflow: 'hidden' },
  trackFill: { height: 3, backgroundColor: P.fill },
  actions: { flexDirection: 'row-reverse', flexWrap: 'wrap', gap: Space.sm, marginTop: Space.lg },
  btn: {
    flexGrow: 1,
    flexBasis: 'auto',
    flexShrink: 0,
    minHeight: ControlHeight,
    paddingHorizontal: Space.lg,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.md,
  },
  confirmBtn: { backgroundColor: P.fill },
  confirmText: { ...T.button, color: P.onFill },
  cancelBtn: { borderWidth: 1, borderColor: P.line },
  cancelPressed: { backgroundColor: P.bgSoft },
  cancelText: { ...T.button, color: P.ink },
  pressed: { opacity: 0.85 },
}));
