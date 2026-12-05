import { Check, ChevronDown, ChevronUp } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { Modal, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useReducedMotion } from '@/components/motion';
import { FontFamily, Radius, Space, WideScreen } from '@/constants/design';
import { makeStyles, useTheme } from '@/features/theme/theme';

import { ESTIMATE_KINDS, type EstimateKind } from './estimate';

/** Ширина выпадающего списка на мониторе — по макету design/EstimateEditor.dc.html */
const MENU_WIDTH = 300;

/**
 * Список видов строки сметы: шторкой снизу на телефоне, выпадашкой под
 * кнопкой на мониторе.
 *
 * Раньше над каждой строкой стояли все семь видов пилюлями, и строка сметы
 * занимала три этажа — на экран телефона не помещалось и двух строк. Теперь
 * вид — одна кнопка, а весь список с пояснениями открывается по нажатию.
 * Пояснения здесь и нужны: «Расходники» и «Логистика» без них путали.
 *
 * Выпадашка — внутри окна (Modal), а не просто под кнопкой: смета лежит в
 * прокрутке и в рамке, и всё, что вылезает за её границы, обрезалось бы.
 * Место под кнопкой берём замером в момент нажатия.
 */
export function useKindPicker() {
  const [state, setState] = useState<{
    selected: EstimateKind | null;
    anchor: { x: number; y: number; h: number } | null;
    pick: (kind: EstimateKind) => void;
  } | null>(null);

  return {
    visible: state != null,
    open(
      selected: EstimateKind | null,
      anchor: View | null,
      pick: (kind: EstimateKind) => void,
    ) {
      if (anchor) {
        anchor.measureInWindow((x, y, _w, h) => setState({ selected, anchor: { x, y, h }, pick }));
      } else {
        setState({ selected, anchor: null, pick });
      }
    },
    element: (
      <EstimateKindPicker
        visible={state != null}
        selected={state?.selected ?? null}
        anchor={state?.anchor ?? null}
        onPick={(kind) => {
          state?.pick(kind);
          setState(null);
        }}
        onClose={() => setState(null)}
      />
    ),
  };
}

function EstimateKindPicker({
  visible,
  selected,
  anchor,
  onPick,
  onClose,
}: {
  visible: boolean;
  selected: EstimateKind | null;
  anchor: { x: number; y: number; h: number } | null;
  onPick: (kind: EstimateKind) => void;
  onClose: () => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const { width, height } = useWindowDimensions();
  const wide = width >= WideScreen && anchor != null;

  /**
   * Выпадашка открывается вниз, а если снизу не хватает места — вверх:
   * у последней строки сметы список иначе ушёл бы за край окна.
   */
  const menuHeight = ESTIMATE_KINDS.length * 50 + Space.sm;
  const below = anchor ? anchor.y + anchor.h + 6 : 0;
  const top = anchor && below + menuHeight > height - 12 ? Math.max(12, anchor.y - 6 - menuHeight) : below;
  const left = anchor ? Math.min(anchor.x, width - MENU_WIDTH - 12) : 0;

  const options = ESTIMATE_KINDS.map((k, i) => {
    const on = k.key === selected;
    return (
      <Pressable
        key={k.key}
        style={({ pressed }) => [
          wide ? styles.menuOpt : styles.opt,
          i > 0 && styles.optDivided,
          pressed && styles.optPressed,
        ]}
        onPress={() => onPick(k.key)}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
      >
        <View style={styles.optText}>
          <Text style={[wide ? styles.menuLabel : styles.optLabel, on && styles.optLabelOn]}>
            {k.label}
          </Text>
          <Text style={wide ? styles.menuHint : styles.optHint} numberOfLines={1}>
            {k.hint}
          </Text>
        </View>
        {on ? <Check size={wide ? 16 : 18} color={P.ink} strokeWidth={2.2} /> : null}
      </Pressable>
    );
  });

  return (
    <Modal
      visible={visible}
      transparent
      animationType={reduced ? 'none' : wide ? 'fade' : 'slide'}
      onRequestClose={onClose}
    >
      <Pressable style={[styles.backdrop, wide && styles.backdropClear]} onPress={onClose}>
        {wide ? (
          <Pressable style={[styles.menu, { top, left }]} onPress={() => {}}>
            {options}
          </Pressable>
        ) : (
          <Pressable
            style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, Space.lg) }]}
            onPress={() => {}}
          >
            <View style={styles.grab} />
            <Text style={styles.title}>Что это за строка?</Text>
            <Text style={styles.subtitle}>Клиент увидит название — и поймёт, за что платит</Text>
            {options}
          </Pressable>
        )}
      </Pressable>
    </Modal>
  );
}

/** Кнопка вида строки: «Ткань ⌄». Отдаёт себя наверх — от неё меряем выпадашку. */
export function KindButton({
  label,
  open,
  wide,
  onPress,
}: {
  label: string;
  open: boolean;
  wide: boolean;
  onPress: (self: View | null) => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();
  const ref = useRef<View>(null);
  const Icon = open ? ChevronUp : ChevronDown;

  return (
    <Pressable
      ref={ref}
      onPress={() => onPress(ref.current)}
      style={({ pressed }) => [
        styles.kind,
        wide && styles.kindWide,
        open && styles.kindOpen,
        pressed && styles.optPressed,
      ]}
      accessibilityRole="button"
      accessibilityLabel={`Вид строки: ${label}. Изменить`}
    >
      <Text style={styles.kindText} numberOfLines={1}>
        {label}
      </Text>
      <Icon size={14} color={open ? P.ink : P.muted} strokeWidth={2} />
    </Pressable>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  // ——— кнопка ———
  kind: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingLeft: Space.md,
    paddingRight: 10,
    borderRadius: Radius.pill,
    backgroundColor: P.bgSoft,
    borderWidth: 1,
    borderColor: P.bgSoft,
    alignSelf: 'flex-start',
  },
  // На мониторе кнопки одной ширины: описания в соседних строках начинаются
  // с одной вертикали, как колонки в настоящей смете
  kindWide: { width: 132, justifyContent: 'space-between' },
  kindOpen: { backgroundColor: P.surface, borderColor: P.ink },
  kindText: { ...T.meta, fontSize: 13, color: P.ink, fontFamily: FontFamily.medium, flexShrink: 1 },

  // ——— окно ———
  backdrop: { flex: 1, backgroundColor: 'rgba(20,18,16,0.35)', justifyContent: 'flex-end' },
  backdropClear: { backgroundColor: 'transparent', justifyContent: 'flex-start' },

  sheet: {
    backgroundColor: P.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingTop: Space.sm + 2,
  },
  grab: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: P.line,
    alignSelf: 'center',
    marginBottom: Space.md,
  },
  title: { ...T.title, fontSize: 18, paddingHorizontal: Space.xl - 4 },
  subtitle: { ...T.meta, fontSize: 12.5, paddingHorizontal: Space.xl - 4, marginTop: 2, marginBottom: Space.sm },

  opt: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    minHeight: 56,
    paddingVertical: Space.sm + 2,
    paddingHorizontal: Space.xl - 4,
  },
  optDivided: { borderTopWidth: 1, borderTopColor: P.lineSoft },
  optPressed: { backgroundColor: P.bgSoft },
  optText: { flex: 1, minWidth: 0, gap: 1 },
  optLabel: { ...T.body, fontSize: 15, color: P.ink, fontFamily: FontFamily.medium },
  optLabelOn: { fontFamily: FontFamily.semibold },
  optHint: { ...T.meta, fontSize: 12.5, color: P.faint },

  // Выпадашке нужна тень: она лежит поверх сметы, и без тени её край
  // сливается с рамкой карточки под ней
  menu: {
    position: 'absolute',
    width: MENU_WIDTH,
    backgroundColor: P.surface,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.lg,
    paddingVertical: Space.xs + 2,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 8 },
  },
  menuOpt: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    minHeight: 50,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.md + 2,
  },
  menuLabel: { ...T.body, fontSize: 14, color: P.ink, fontFamily: FontFamily.medium },
  menuHint: { ...T.meta, fontSize: 12, color: P.faint },
}));
