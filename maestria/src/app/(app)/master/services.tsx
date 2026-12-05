import { Stack, useFocusEffect } from 'expo-router';
import { Plus, Trash2 } from 'lucide-react-native';
import { useCallback, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useScreenFrame } from '@/components/screen-width';
import { FormSkeleton } from '@/components/skeletons';
import { ControlHeight, FontFamily, Radius, Space, WideScreen } from '@/constants/design';
import { useAuth } from '@/features/auth/auth-context';
import {
  addMasterService,
  daysLabel,
  getMasterServices,
  REPAIR_PRESETS,
  removeMasterService,
  type MasterService,
} from '@/features/masters/repair';
import { ProfileShell } from '@/features/profile/ProfileShell';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { SectionTitle } from '@/components/section-title';
import { webHit } from '@/lib/press';

const webNoOutline = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null;

/**
 * Прайс мастера: ремонт, подшив, подгонка.
 *
 * Пошив с нуля человек заказывает раз в сезон, а подшить брюки или заменить
 * молнию несёт куда чаще. Этих денег площадка не видела, хотя мастер как раз
 * ими и живёт между большими заказами.
 *
 * Цена только «от»: точную мастер назовёт, увидев вещь. Молния молнии рознь,
 * и в куртке она стоит не как в юбке — обещать заранее точную цифру значит
 * ссориться с клиентом на пороге.
 *
 * Экран был формой добавления со списком сверху: главным на нём выглядело
 * заведение новой строки, хотя открывают его, чтобы посмотреть и поправить
 * готовый прайс. Теперь прайс — сетка карточек, а добавление ушло вбок.
 */
export default function MasterServicesScreen() {
  return (
    <ProfileShell>
      <MasterServicesScreenBody />
    </ProfileShell>
  );
}

function MasterServicesScreenBody() {
  const styles = useStyles();
  const { P } = useTheme();
  const { session } = useAuth();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const wide = width >= WideScreen;
  useScreenFrame([styles.page, wide && styles.pageWide]);

  const [items, setItems] = useState<MasterService[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [price, setPrice] = useState('');
  const [days, setDays] = useState('');
  /** Форма на телефоне: раскрывается кнопкой из нижней полосы */
  const [addOpen, setAddOpen] = useState(false);

  const titleRef = useRef<TextInput>(null);
  /**
   * Подсветка формы после нажатия «Добавить работу».
   *
   * Плитка с плюсом ставила курсор в поле — и на этом всё: поле стоит в
   * колонке справа, курсор в пустом поле не виден, и нажатие выглядело
   * сломанным. Рамка формы на секунду становится бордовой — этого хватает,
   * чтобы глаз нашёл, куда его позвали.
   */
  const [flash, setFlash] = useState(false);

  function focusForm() {
    setAddOpen(true);
    setFlash(true);
    titleRef.current?.focus();
    setTimeout(() => setFlash(false), 1200);
  }

  const load = useCallback(() => {
    if (!session) return;
    getMasterServices(session.user.id).then((data) => {
      setItems(data);
      setLoading(false);
    });
  }, [session]);

  useFocusEffect(useCallback(() => load(), [load]));

  async function handleAdd() {
    if (!session) return;
    const priceNum = parseInt(price.replace(/[^0-9]/g, ''), 10);
    if (!title.trim()) return setError('Напишите, что делаете');
    if (!priceNum) return setError('Укажите цену');

    setError(null);
    setSaving(true);
    const { error: e } = await addMasterService({
      masterId: session.user.id,
      title: title.trim(),
      priceFrom: priceNum,
      days: days ? parseInt(days.replace(/[^0-9]/g, ''), 10) || null : null,
    });
    setSaving(false);
    if (e) return setError('Не удалось сохранить. Попробуйте ещё раз.');

    setTitle('');
    setPrice('');
    setDays('');
    setAddOpen(false);
    load();
  }

  /**
   * Подстановка типовой работы. Не добавляет строку сразу: цену мастер почти
   * всегда правит под себя, а строка, появившаяся с чужой ценой, потом висит
   * в прайсе незамеченной.
   */
  function fillFromPreset(preset: (typeof REPAIR_PRESETS)[number]) {
    setTitle(preset.title);
    setPrice(String(preset.price));
    setDays(String(preset.days));
    setError(null);
    focusForm();
  }

  async function handleRemove(id: string) {
    setItems((prev) => prev.filter((i) => i.id !== id));
    const { error: e } = await removeMasterService(id);
    if (e) load();
  }

  if (loading) {
    return (
      <>
        <Stack.Screen options={{ title: 'Ремонт и подгонка', headerShown: !wide }} />
        <FormSkeleton rows={4} />
      </>
    );
  }

  const addCard = (
    <View style={[styles.card, flash && styles.cardFlash]}>
      <Text style={styles.cardLabel}>Добавить работу</Text>

      <View style={styles.field}>
        <Text style={styles.fieldLabel}>Что делаете</Text>
        <TextInput
          ref={titleRef}
          style={[styles.input, webNoOutline]}
          placeholder="Например, замена молнии"
          placeholderTextColor={P.faint}
          value={title}
          onChangeText={setTitle}
        />
      </View>

      <View style={styles.numbers}>
        <View style={[styles.field, styles.fieldGrow]}>
          <Text style={styles.fieldLabel}>Цена от, ₽</Text>
          <TextInput
            style={[styles.input, webNoOutline]}
            placeholder="800"
            placeholderTextColor={P.faint}
            keyboardType="number-pad"
            value={price}
            onChangeText={setPrice}
          />
        </View>
        <View style={[styles.field, styles.fieldDays]}>
          <Text style={styles.fieldLabel}>Дней</Text>
          <TextInput
            style={[styles.input, webNoOutline]}
            placeholder="2"
            placeholderTextColor={P.faint}
            keyboardType="number-pad"
            value={days}
            onChangeText={setDays}
            returnKeyType="done"
            onSubmitEditing={handleAdd}
          />
        </View>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <Pressable
        style={({ pressed }) => [styles.brandBtn, saving && styles.disabled, pressed && styles.brandPressed]}
        onPress={handleAdd}
        disabled={saving}
      >
        <Plus size={16} color={P.onBrand} strokeWidth={2} />
        <Text style={styles.brandText}>{saving ? 'Добавляем…' : 'Добавить в прайс'}</Text>
      </Pressable>
    </View>
  );

  const presetsCard = (
    <View style={[styles.card, styles.cardSand]}>
      <Text style={styles.cardLabel}>Частые работы</Text>
      <Text style={styles.cardText}>Нажмите — поля заполнятся, цену и срок поправьте под себя.</Text>
      <View style={styles.presets}>
        {REPAIR_PRESETS.map((preset) => (
          <Pressable
            key={preset.title}
            style={({ pressed }) => [styles.preset, pressed && styles.pressedSoft]}
            onPress={() => fillFromPreset(preset)}
          >
            <Text style={styles.presetText}>{preset.title}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={[styles.page, wide && styles.pageWide]} keyboardShouldPersistTaps="handled">
        <SectionTitle
          title="Ремонт и подгонка"
          subtitle="Работы помимо пошива на заказ. Клиент видит их в вашей карточке и отправляет заявку прямо со строки."
        />

        <View style={[styles.columns, !wide && styles.columnsNarrow]}>
          <View style={styles.main}>
            <View style={styles.listHead}>
              <Text style={styles.cardLabel}>
                Ваш прайс{items.length > 0 ? ` · ${items.length} ${plural(items.length, 'работа', 'работы', 'работ')}` : ''}
              </Text>
              {items.length > 0 ? (
                <Text style={styles.listNote}>Цена «от» — точную назовёте, увидев вещь</Text>
              ) : null}
            </View>

            {items.length === 0 ? (
              <View style={[styles.card, styles.cardSand]}>
                <Text style={styles.cardTitle}>Пока пусто</Text>
                <Text style={styles.cardText}>
                  Добавьте первую работу — хотя бы подшив брюк. Клиенты ищут мелкий ремонт чаще,
                  чем пошив.
                </Text>
                {/* Своей кнопки у пустого прайса на телефоне нет: та же
                    «Добавить работу» всегда стоит внизу экрана. Две
                    одинаковые бордовые кнопки друг под другом читались как
                    два разных действия */}
              </View>
            ) : (
              <View style={styles.grid}>
                {items.map((item) => (
                  <View key={item.id} style={[styles.work, wide && styles.workTile]}>
                    <View style={styles.workTop}>
                      <Text style={styles.workTitle}>{item.title}</Text>
                      <Pressable onPress={() => handleRemove(item.id)} hitSlop={8} style={webHit(8)}>
                        <Trash2 size={16} color={P.danger} strokeWidth={1.8} />
                      </Pressable>
                    </View>
                    <View style={styles.workBottom}>
                      {/* Цена крупно: в прайсе её и ищут глазами, а название
                          человек и так помнит — он сам его писал */}
                      <Text style={[styles.workPrice, !wide && styles.workPriceNarrow]}>
                        от {item.price_from.toLocaleString('ru-RU')} ₽
                      </Text>
                      {daysLabel(item.days) ? (
                        <Text style={styles.workDays}>{daysLabel(item.days)}</Text>
                      ) : null}
                    </View>
                  </View>
                ))}

                {wide ? (
                  <Pressable
                    style={({ pressed }) => [styles.addTile, pressed && styles.pressedSoft]}
                    onPress={focusForm}
                  >
                    <Plus size={18} color={P.ink2} strokeWidth={1.8} />
                    <Text style={styles.addTileText}>Добавить работу</Text>
                  </Pressable>
                ) : null}
              </View>
            )}

            {!wide && addOpen ? (
              <>
                {addCard}
                {presetsCard}
              </>
            ) : null}
          </View>

          {wide ? (
            <View style={styles.side}>
              {addCard}
              {presetsCard}
            </View>
          ) : null}
        </View>
      </ScrollView>

      {!wide ? (
        <View style={styles.bottomBand}>
          <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, Space.lg) }]}>
            <Pressable
              style={({ pressed }) => [styles.brandBtn, pressed && styles.brandPressed]}
              onPress={() => setAddOpen((v) => !v)}
            >
              <Plus size={16} color={P.onBrand} strokeWidth={2} />
              <Text style={styles.brandText}>{addOpen ? 'Свернуть' : 'Добавить работу'}</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}

function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

const useStyles = makeStyles(({ P, T }) => ({
  root: { flex: 1, backgroundColor: P.bg },
  page: { paddingHorizontal: Space.lg, paddingBottom: Space.xl, gap: Space.md + 2 },
  pageWide: { paddingTop: 36, paddingHorizontal: 40, maxWidth: 1000, gap: Space.lg },

  head: { gap: Space.sm },
  title: { ...T.h1, fontSize: 28 },
  subtitle: { ...T.body, fontSize: 14, lineHeight: 21, color: P.muted, maxWidth: 620 },

  columns: { flexDirection: 'row', alignItems: 'flex-start', gap: Space.xl },
  columnsNarrow: { flexDirection: 'column', gap: Space.md + 2, alignItems: 'stretch' },
  main: { flex: 1, gap: Space.md + 2 },
  side: { width: 316, gap: Space.md + 2 },

  listHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: Space.md,
  },
  listNote: { ...T.meta, fontSize: 12.5, flexShrink: 1, textAlign: 'right' },

  // ——— прайс ———
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.md + 2 },
  work: {
    width: '100%',
    gap: Space.md,
    padding: 18,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
    backgroundColor: P.surface,
  },
  // Две в ряд на широком окне: половина ширины минус половина промежутка
  workTile: { width: undefined, flexBasis: '47%', flexGrow: 1, minWidth: 240 },
  workTop: { flexDirection: 'row', alignItems: 'flex-start', gap: Space.md },
  workTitle: { ...T.body, flex: 1, fontSize: 15, fontFamily: FontFamily.semibold, lineHeight: 20 },
  workBottom: { flexDirection: 'row', alignItems: 'baseline', gap: Space.md },
  workPrice: { ...T.h2, fontSize: 20, fontFamily: FontFamily.semibold, letterSpacing: -0.4 },
  workPriceNarrow: { fontSize: 19 },
  workDays: { ...T.meta, fontSize: 13 },

  addTile: {
    flexBasis: '47%',
    flexGrow: 1,
    minWidth: 240,
    minHeight: 104,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: P.line,
    borderRadius: Radius.xl,
  },
  addTileText: { ...T.body, fontSize: 14, color: P.ink2 },

  // ——— карточки справа ———
  card: {
    gap: Space.md + 2,
    padding: Space.lg + 4,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
    backgroundColor: P.surface,
  },
  cardSand: { backgroundColor: P.sand },
  cardFlash: { borderColor: P.brand },
  cardLabel: { ...T.label, color: P.faint },
  cardTitle: T.title,
  cardText: { ...T.meta, fontSize: 13, lineHeight: 19.5, color: P.muted },

  field: { gap: Space.sm - 2 },
  fieldGrow: { flex: 1 },
  fieldDays: { width: 92 },
  fieldLabel: { ...T.label, color: P.faint },
  input: {
    minHeight: ControlHeight,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    paddingHorizontal: Space.md + 2,
    paddingVertical: Space.sm + 2,
    fontFamily: FontFamily.regular,
    // 16 — иначе Safari на iPhone увеличивает страницу при фокусе
    fontSize: 16,
    color: P.ink,
    backgroundColor: P.surface,
  },
  numbers: { flexDirection: 'row', gap: Space.md },

  presets: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm },
  preset: {
    height: 32,
    paddingHorizontal: Space.md,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.pill,
    backgroundColor: P.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  presetText: { ...T.meta, fontSize: 12.5, color: P.ink2 },

  // ——— кнопки ———
  brandBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    height: ControlHeight,
    borderRadius: Radius.md,
    backgroundColor: P.brand,
  },
  brandPressed: { backgroundColor: P.brandPress },
  brandText: { ...T.button, fontSize: 15, color: P.onBrand },
  disabled: { opacity: 0.5 },
  pressedSoft: { backgroundColor: P.bgSoft },
  error: { ...T.meta, fontSize: 13, color: P.danger },

  bottomBand: { borderTopWidth: 1, borderTopColor: P.line, backgroundColor: P.surface },
  bottomBar: { paddingHorizontal: Space.lg, paddingTop: Space.md },
}));
