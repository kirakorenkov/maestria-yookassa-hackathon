import { ImagePlus, SearchX, Star, X } from 'lucide-react-native';
import { Image } from 'expo-image';
import { useFocusEffect } from 'expo-router';
import {
  getShowcaseForMaster,
  markShowcaseTaken,
  type ShowcaseItem,
} from '@/features/orders/showcase';
import { useCallback, useState } from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ChipGroup } from '@/components/chip-group';
import { EmptyState } from '@/components/empty-state';
import { NoticeDialog, useNotice } from '@/components/notice-dialog';
import { ThumbImage } from '@/components/thumb-image';
import { ImageCropper, type CropRect } from '@/components/image-cropper';
import { TagSearchInput } from '@/components/tag-search-input';
import { ControlHeight, FontFamily, GridWidth, Radius, Space } from '@/constants/design';
import { useAuth } from '@/features/auth/auth-context';
import { GARMENT_TYPES, SERVICES } from '@/features/masters/constants';
import {
  addPortfolioItem,
  deletePortfolioItem,
  getPortfolio,
  getUsedPortfolioTags,
  updatePortfolioItem,
} from '@/features/masters/masters';
import { type PortfolioItem } from '@/features/masters/types';
import { useFeatured } from '@/features/masters/use-featured';
import { cropToJpegBase64 } from '@/lib/crop-image';
import { thumbPath, THUMB_WIDTH } from '@/lib/thumbs';
import { TilesSkeleton } from '@/components/skeletons';
import { formatPastDay } from '@/lib/dates';
import { isGridGap, padToGrid } from '@/lib/grid';
import { pickImageForCrop, type PickedForCrop, type PickedImage } from '@/lib/image-picker';
import { uploadImage } from '@/lib/storage';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { humanError } from '@/lib/errors';
import { webHit } from '@/lib/press';

const TAGS = [...GARMENT_TYPES];

/**
 * Пропорции работы — 3:4, как в плитках портфолио и в сетке на странице
 * мастера. Кадр выбирает мастер, а не показ: раньше форму фотографии решала
 * каждая витрина по-своему, и одна и та же работа выглядела всюду иначе.
 */
const WORK_ASPECT = 3 / 4;

/** Предел ширины сохраняемой работы: витрины показывают максимум 560 точек. */
const WORK_MAX_WIDTH = 1200;

/**
 * Минимальная ширина кадра, который можно вырезать из выбранного файла.
 *
 * Меньше — и работа поедет в сетку растянутой и мыльной, а исправить это
 * потом нельзя: оригинала у нас не остаётся. Отказать сразу честнее, чем
 * принять и показать плохо.
 */
const MIN_CROP_WIDTH = 600;

/**
 * Влезает ли в файл кадр 3:4 нужного размера.
 *
 * Ограничивает всегда одна сторона: у широкого снимка — высота, у узкого —
 * ширина. Возвращаем текст объяснения, а не просто «нельзя»: человек должен
 * понять, что не так с ЕГО фотографией.
 */
function tooSmall(width: number, height: number): string | null {
  const cropWidth = Math.min(width, height * WORK_ASPECT);
  if (cropWidth >= MIN_CROP_WIDTH) return null;
  return (
    `Из этого файла (${width}×${height}) получится кадр шириной ${Math.round(cropWidth)} точек, ` +
    `а нужно от ${MIN_CROP_WIDTH}. В ленте такая работа будет размытой. Выберите снимок покрупнее.`
  );
}

// «1 работа / 2 работы / 5 работ»
function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

/**
 * Вещи, которые клиенты разрешили показать.
 *
 * Портфолио мастера пустует не от лени: сфотографировать готовую вещь до
 * того, как её унесли, успевает не каждый — а у клиента снимок есть, он
 * делал бирку. Разрешение он даёт сам; здесь мастер решает, брать ли.
 */
function ShowcaseOffers({
  items,
  onTake,
}: {
  items: ShowcaseItem[];
  onTake: (item: ShowcaseItem) => void;
}) {
  const styles = useStyles();
  if (items.length === 0) return null;

  return (
    <View style={styles.offers}>
      <Text style={styles.offersLabel}>Клиенты разрешили показать</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.offersRow}>
        {items.map((item) => (
          <View key={item.id} style={styles.offer}>
            <ThumbImage url={item.photos[0]} style={styles.offerPhoto} />
            <Text style={styles.offerTitle} numberOfLines={1}>
              {item.title || 'Готовая вещь'}
            </Text>
            <Pressable style={styles.offerBtn} onPress={() => onTake(item)}>
              <Text style={styles.offerBtnText}>В портфолио</Text>
            </Pressable>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

export default function PortfolioScreen() {
  const styles = useStyles();
  const { P } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { session } = useAuth();

  // Плитка целится примерно в 220 пикселей — от этого и считаем колонки.
  // Считаем от широкой сетки, а не от текстовой колонки: портфолио — это
  // фотографии, их не читают строками, и на мониторе в 720 точек влезало три
  // плитки при свободном месте на пять.
  const columns = Math.max(2, Math.min(5, Math.floor(Math.min(width, GridWidth) / 220)));
  // С этой ширины форма показывается окном по центру, а не шторкой снизу
  const wideForm = width >= 720;
  /**
   * С этой ширины работа раскладывается в две колонки: фото слева, всё
   * остальное справа. Порог тот же, что у двух колонок в карточке мастера, —
   * ниже него правая колонка становится уже трёхсот точек, и описание в ней
   * рвётся по два слова в строку.
   */
  const wideWork = width >= 900;
  const [items, setItems] = useState<PortfolioItem[]>([]);
  const [loading, setLoading] = useState(true);
  /** Разрешения от клиентов, которые мастер ещё не забрал */
  const [offers, setOffers] = useState<ShowcaseItem[]>([]);

  const [filter, setFilter] = useState<string | null>(null); // выбранный тег фильтра
  const [viewing, setViewing] = useState<PortfolioItem | null>(null); // работа на весь экран
  const [deleteArmed, setDeleteArmed] = useState(false); // подтверждение удаления (двойной тап)

  // Состояние формы (add/edit в одном модальном окне)
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null); // null = добавление
  /** Выбранная работа: полный кадр и его уменьшенная копия для списков */
  const [picked, setPicked] = useState<(PickedImage & { thumb?: string | null }) | null>(null);
  const [existingPhoto, setExistingPhoto] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  /** Выбранный файл, пока мастер выбирает кадр */
  const [cropping, setCropping] = useState<PickedForCrop | null>(null);
  const [cropBusy, setCropBusy] = useState(false);

  const { notice, show, hide } = useNotice();

  /**
   * Свои варианты тегов — открываются кнопкой «Другое».
   *
   * Восьми типов из справочника мало: «пиджак», «жилет», «корсет» в них не
   * попадают, и мастер вынужден отмечать «Костюмы» или не отмечать ничего.
   * Подсказки собираем из трёх мест — типы изделий, справочник услуг и то,
   * что мастера уже написали руками: если кто-то завёл «Корсеты», второму
   * незачем изобретать «корсет» заново, иначе фильтр разъедется на синонимы.
   */
  const [customOpen, setCustomOpen] = useState(false);
  const [knownTags, setKnownTags] = useState<string[]>([]);

  const load = useCallback(() => {
    if (!session) return;
    getPortfolio(session.user.id).then((data) => {
      setItems(data);
      setLoading(false);
    });
    // Показываем только то, что мастер ещё не забрал: взятое уже стоит
    // в портфолио, и предлагать его второй раз незачем
    getShowcaseForMaster(session.user.id).then((list) =>
      setOffers(list.filter((i) => !i.taken_by_master && i.photos.length > 0)),
    );
    // Справочники статичные, а этот список живой — тянем вместе с портфолио
    getUsedPortfolioTags().then(setKnownTags);
  }, [session]);

  /**
   * Забрать разрешённую вещь в портфолио.
   *
   * Фотографию не перезаливаем: она уже лежит в Storage, и копия заняла бы
   * место второй раз. Берём первый кадр — остальные клиент снимал для бирки,
   * это изнанка и ярлыки, витрине они не нужны.
   */
  async function handleTakeOffer(item: ShowcaseItem) {
    if (!session) return;
    const { error } = await addPortfolioItem(
      session.user.id,
      item.photos[0],
      item.title || 'Готовая вещь',
      [],
      '',
    );
    if (error) return;
    await markShowcaseTaken(item.id);
    setOffers((prev) => prev.filter((o) => o.id !== item.id));
    load();
  }

  useFocusEffect(useCallback(() => load(), [load]));

  /**
   * Сначала кадрирование, потом форма.
   *
   * Раньше фото уходило как есть, а нужные пропорции ему придавал показ —
   * обрезая по центру. Платье в полный рост в плитке 3:4 теряло подол, а
   * в квадратной ленте у клиента — и подол, и голову: мастер выкладывал одно,
   * видел другое и не понимал, где это настраивается. Настраивать было негде.
   */
  async function handleAdd() {
    const chosen = await pickImageForCrop();
    if (!chosen) return;

    const problem = tooSmall(chosen.width, chosen.height);
    if (problem) return show('Фото слишком маленькое', problem);

    setCropping(chosen);
  }

  /** Кадр выбран — режем, показываем в форме, ждём название и теги. */
  async function handleCropped(crop: CropRect) {
    if (!cropping) return;
    setCropBusy(true);
    const base64 = await cropToJpegBase64(cropping.uri, crop, WORK_MAX_WIDTH);
    /**
     * Тем же кадром делаем уменьшенную копию.
     *
     * Именно здесь, а не при показе: в каталоге работа видна шириной в 105
     * точек, а приезжает файл на 1200 — по мобильному интернету это в семь
     * раз больше, чем человек увидит. Уменьшать на лету умеет Supabase, но
     * на нашем тарифе это закрыто (отвечает 403), поэтому копию кладём
     * рядом при загрузке.
     */
    const thumb = await cropToJpegBase64(cropping.uri, crop, THUMB_WIDTH, 0.7);
    setCropBusy(false);
    setCropping(null);
    if (!base64) return show('Ошибка', 'Не удалось обработать фото');

    setEditingId(null);
    setPicked({ base64, ext: 'jpg', thumb });
    setExistingPhoto(null);
    setTitle('');
    setDescription('');
    setTags([]);
    setFormOpen(true);
  }

  function handleEdit(item: PortfolioItem) {
    setEditingId(item.id);
    setPicked(null);
    setExistingPhoto(item.photo_url);
    setTitle(item.title ?? '');
    setDescription(item.description ?? '');
    setTags(item.tags);
    setFormOpen(true);
  }

  function closeForm() {
    setFormOpen(false);
    setPicked(null);
    setExistingPhoto(null);
    // Иначе поле своих вариантов останется раскрытым у следующей работы,
    // хотя человек его там не открывал
    setCustomOpen(false);
  }

  async function handleSave() {
    if (!session) return;
    setSaving(true);

    if (editingId) {
      const { error } = await updatePortfolioItem(editingId, {
        title: title.trim(),
        description: description.trim(),
        tags,
      });
      setSaving(false);
      if (error) return show('Не получилось', humanError(error));
    } else {
      if (!picked) return setSaving(false);
      const path = `${session.user.id}/${Date.now()}.${picked.ext}`;
      const { url, error: upErr } = await uploadImage(
        'portfolio',
        path,
        picked.base64,
        picked.ext,
        false,
      );

      /**
       * Копию грузим следом и молча.
       *
       * Если она не загрузится — работа всё равно должна появиться:
       * показ умеет откатываться на оригинал (см. hooks/use-thumb.ts), и
       * ронять из-за копии загрузку самой работы было бы неверно.
       */
      if (!upErr && picked.thumb) {
        await uploadImage('portfolio', thumbPath(path), picked.thumb, picked.ext, false);
      }

      if (upErr || !url) {
        setSaving(false);
        return show('Ошибка загрузки', upErr?.message ?? 'Не удалось загрузить');
      }
      const { error } = await addPortfolioItem(session.user.id, url, title.trim(), tags, description.trim());
      setSaving(false);
      if (error) return show('Не получилось', humanError(error));
    }

    closeForm();
    load();
  }

  // Удаление из окна просмотра (двойной тап — работает и в вебе, где Alert не виден)
  async function handleDeleteFromView() {
    if (!viewing) return;
    if (!deleteArmed) {
      setDeleteArmed(true);
      return;
    }
    await deletePortfolioItem(viewing.id);
    setViewing(null);
    setDeleteArmed(false);
    load();
  }

  /**
   * Отметка витрины меняет и список, и открытую работу: окно показывает ту же
   * запись, и без этого звезда в нём осталась бы прежней.
   */
  const { featuredCount, error: featuredError, toggle: toggleFeatured, limit } = useFeatured(
    items,
    (id, featured) => {
      setItems((prev) => prev.map((it) => (it.id === id ? { ...it, featured } : it)));
      setViewing((v) => (v && v.id === id ? { ...v, featured } : v));
    },
  );

  if (loading) {
    return (
      // Заголовок на месте с первого кадра: он не ждёт данных, и без него
      // экран при загрузке выглядит чужим — заготовки без единого слова
      <View style={[styles.container, { paddingTop: insets.top + Space.md }]}>
        <View style={styles.list}>
          <Text style={styles.heading}>Портфолио</Text>
          <View style={styles.skeletonGap}>
            <TilesSkeleton cols={columns} ratio={3 / 4} />
          </View>
        </View>
      </View>
    );
  }

  const previewUri = picked ? `data:image/${picked.ext};base64,${picked.base64}` : existingPhoto;

  // теги, реально встречающиеся в работах — из них строим фильтр
  /**
   * Подсказки для своего варианта: типы изделий, справочник услуг и то, что
   * мастера уже писали руками. Дубли схлопываем по нижнему регистру — иначе
   * в списке окажутся и «Платья» из справочника, и «платья» из чьей-то работы.
   */
  const tagSuggestions = (() => {
    const seen = new Map<string, string>();
    for (const t of [...TAGS, ...SERVICES, ...knownTags]) {
      const key = t.trim().toLowerCase();
      if (key && !seen.has(key)) seen.set(key, t.trim());
    }
    return [...seen.values()];
  })();

  /** Есть ли среди выбранного что-то за пределами восьми чипов */
  const hasCustomTags = tags.some((t) => !TAGS.some((s) => s.toLowerCase() === t.toLowerCase()));

  const availableTags = Array.from(new Set(items.flatMap((i) => i.tags)));

  const visibleItems = filter ? items.filter((i) => i.tags.includes(filter)) : items;

  /**
   * Добиваем последний ряд пустыми плитками.
   *
   * Плитка тянется во всю доступную ширину (flex: 1), и в неполном ряду ей
   * достаётся вся строка: одна работа разворачивалась во весь экран. Особенно
   * заметно на фильтре, под который подходит одна работа.
   *
   * Тем же padToGrid, что каталог и списки заказов: приём в проекте уже был,
   * до портфолио просто не дошёл.
   */
  const gridItems = padToGrid(visibleItems, columns);

  /**
   * Что ещё есть в портфолио — для перехода прямо из открытой работы.
   *
   * Порядок берём тот же, что в сетке, и с тем же фильтром по тегу: человек
   * пришёл из неё и ждёт увидеть то же самое. Саму открытую работу
   * исключаем — предлагать перейти туда, где уже находишься, незачем.
   */
  const otherWorks = viewing ? visibleItems.filter((i) => i.id !== viewing.id) : [];

  return (
    <View style={[styles.container, { paddingTop: insets.top + Space.md }]}>
      <FlatList
        data={gridItems}
        // Число колонок от ширины: на телефоне две, на мониторе четыре.
        // Раньше колонок всегда было две, и на вебе работа занимала пол-экрана —
        // портфолио выглядело как случайные скриншоты во весь монитор.
        key={columns}
        numColumns={columns}
        keyExtractor={(item) => item.id}
        columnWrapperStyle={styles.column}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View>
            <Text style={styles.heading}>Портфолио</Text>
            <ShowcaseOffers items={offers} onTake={handleTakeOffer} />
            <Text style={styles.count}>
              {items.length > 0
                ? `${items.length} ${plural(items.length, 'работа', 'работы', 'работ')}`
                : 'Пока пусто'}
            </Text>
            {availableTags.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.filterRow}
              >
                <FilterChip label="Все" active={filter === null} onPress={() => setFilter(null)} />
                {availableTags.map((t) => (
                  <FilterChip key={t} label={t} active={filter === t} onPress={() => setFilter(t)} />
                ))}
              </ScrollView>
            )}
          </View>
        }
        ListEmptyComponent={
          filter ? (
            <EmptyState icon={SearchX} title="Нет работ с этим тегом" hint="Выберите другой тег или сбросьте фильтр." />
          ) : (
            <EmptyState
              icon={ImagePlus}
              title="Портфолио пустое"
              hint="Нажмите «+», чтобы добавить первую работу — она украсит вашу карточку."
            />
          )
        }
        renderItem={({ item }) => {
          // Пустышка держит ширину колонки и больше ничего не делает
          if (isGridGap(item)) return <View style={styles.tile} />;

          return (
          <Pressable
            style={styles.tile}
            onPress={() => {
              setViewing(item);
              setDeleteArmed(false);
            }}
          >
            <View>
              <ThumbImage url={item.photo_url} style={styles.tileImage} />
              {/* Звёздочка на плитке — чтобы мастер видел состав витрины,
                  не открывая работы по одной */}
              {item.featured ? (
                <View style={styles.tileStar}>
                  <Star size={12} color={P.onBrand} fill={P.onBrand} strokeWidth={0} />
                </View>
              ) : null}
            </View>
            <Text style={styles.tileTitle} numberOfLines={1}>
              {item.title || item.description || 'Без названия'}
            </Text>
            {item.title && item.description ? (
              <Text style={styles.tileDesc} numberOfLines={2}>
                {item.description}
              </Text>
            ) : null}
            {item.tags.length > 0 && (
              <View style={styles.tileTagsRow}>
                {item.tags.slice(0, 2).map((t) => (
                  <View key={t} style={styles.tileTag}>
                    <Text style={styles.tileTagText}>{t}</Text>
                  </View>
                ))}
              </View>
            )}
          </Pressable>
          );
        }}
      />

      {/* Плавающая кнопка добавления */}
      <Pressable style={[styles.fab, { bottom: insets.bottom + 20 }]} onPress={handleAdd}>
        <Text style={styles.fabText}>+</Text>
      </Pressable>

      {/* Работа на весь экран.
          transparent обязателен, хотя окно и занимает весь экран: без него
          react-native-web подкладывает свой слой с жёстко зашитым белым
          цветом (ModalContent, styles.modalOpaque). Виден он только в
          движении — при закрытии экран на миг белел. Фон рисует viewContainer */}
      <Modal
        visible={viewing !== null}
        animationType="slide"
        transparent
        onRequestClose={() => setViewing(null)}
      >
        {viewing ? (
          <View style={styles.viewContainer}>
            <View style={styles.viewBar}>
              {/* Кружок и размер как у просмотра фото: крестик 14 пикселей
                  без плашки на большом экране приходилось искать */}
              <Pressable
                style={({ pressed }) => [styles.viewCloseBtn, pressed && styles.viewClosePressed]}
                onPress={() => setViewing(null)}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Закрыть работу"
              >
                <X size={20} color={P.ink} strokeWidth={2} />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={[styles.viewContent, wideWork && styles.viewContentWide]}>
              {/* На мониторе — две колонки: слева фотография, справа всё о
                  работе. Одной колонкой в 720 точек экран выглядел пустым:
                  фотография вытянута в рост, и под ней оставалось несколько
                  строк текста, а по бокам — половина окна ничем не занята. */}
              <View style={wideWork ? styles.workRow : undefined}>
                <View
                  style={[
                    styles.viewPhotoWrap,
                    wideWork
                      ? { height: Math.max(360, height - 200) }
                      : { height: Math.max(320, height * 0.62) },
                  ]}
                >
                  <Image source={{ uri: viewing.photo_url }} style={styles.viewPhoto} contentFit="contain" />
                </View>

                <View style={wideWork ? styles.workSide : styles.workSideNarrow}>
                  <Text style={styles.viewTitle}>{viewing.title || viewing.description || 'Без названия'}</Text>
                  {viewing.title && viewing.description ? (
                    <Text style={styles.viewDesc}>{viewing.description}</Text>
                  ) : null}
                  {viewing.tags.length > 0 && (
                    <View style={styles.viewTags}>
                      {viewing.tags.map((t) => (
                        <View key={t} style={styles.tileTag}>
                          <Text style={styles.tileTagText}>{t}</Text>
                        </View>
                      ))}
                    </View>
                  )}

                  {/* Когда работа появилась. Единственный факт о ней, который
                      знает база и не знает мастер, — по нему видно, давно ли
                      он пополнял портфолио */}
                  <Text style={styles.viewAdded}>Добавлена {formatPastDay(viewing.created_at)}</Text>

                  {/* Витрина — прямо здесь, а не в форме редактирования: мастер
                      решает «эту показывать первой», когда смотрит на работу,
                      а не когда правит её описание */}
                  <Pressable
                    style={({ pressed }) => [styles.featuredRow, pressed && styles.featuredPressed]}
                    onPress={() => toggleFeatured(viewing)}
                    accessibilityRole="switch"
                    accessibilityState={{ checked: viewing.featured }}
                  >
                    <Star
                      size={18}
                      color={viewing.featured ? P.brand : P.faint}
                      fill={viewing.featured ? P.brand : 'transparent'}
                      strokeWidth={1.8}
                    />
                    <View style={styles.featuredText}>
                      <Text style={styles.featuredTitle}>
                        {viewing.featured ? 'В витрине' : 'Показывать в витрине'}
                      </Text>
                      <Text style={styles.featuredHint}>
                        {viewing.featured
                          ? 'Клиенты видят эту работу первой'
                          : `Первыми в карточке. Занято ${featuredCount} из ${limit}`}
                      </Text>
                    </View>
                  </Pressable>
                  {featuredError ? <Text style={styles.featuredError}>{featuredError}</Text> : null}

                  <View style={styles.viewActions}>
                    <Pressable
                      style={styles.viewEditBtn}
                      onPress={() => {
                        const it = viewing;
                        setViewing(null);
                        if (it) handleEdit(it);
                      }}
                    >
                      <Text style={styles.viewEditText}>Редактировать</Text>
                    </Pressable>
                    <Pressable style={styles.viewDeleteBtn} onPress={handleDeleteFromView}>
                      <Text style={styles.viewDeleteText}>{deleteArmed ? 'Точно удалить?' : 'Удалить'}</Text>
                    </Pressable>
                  </View>

                  {/* Остальные работы — здесь же.
                      Мастер открывает портфолио, чтобы пересмотреть его целиком:
                      что показать первым, что описать по-человечески, что
                      удалить. Раньше на каждую следующую работу приходилось
                      закрывать окно и открывать её из сетки заново. */}
                  {otherWorks.length > 0 ? (
                    <View style={styles.moreWorks}>
                      <Text style={styles.moreWorksTitle}>Другие работы · {otherWorks.length}</Text>
                      <View style={styles.moreWorksRow}>
                        {otherWorks.map((it) => (
                          <Pressable
                            key={it.id}
                            style={({ pressed }) => [styles.moreWorkTile, pressed && styles.moreWorkPressed]}
                            onPress={() => {
                              // Подтверждение удаления снимаем: оно было про
                              // прошлую работу, а не про эту
                              setDeleteArmed(false);
                              setViewing(it);
                            }}
                            accessibilityRole="button"
                            accessibilityLabel={it.title || 'Работа без названия'}
                          >
                            <Image
                              source={{ uri: it.photo_url }}
                              style={styles.moreWorkImage}
                              contentFit="cover"
                            />
                            {it.featured ? (
                              <View style={styles.moreWorkStar}>
                                <Star size={11} color={P.onBrand} fill={P.onBrand} strokeWidth={2} />
                              </View>
                            ) : null}
                          </Pressable>
                        ))}
                      </View>
                    </View>
                  ) : null}
                </View>
              </View>
            </ScrollView>
          </View>
        ) : null}
      </Modal>

      {/* Форма добавления / редактирования.
          На вебе — окно по центру: шторка, приклеенная к низу монитора и
          растянутая на всю ширину, читается как мобильное приложение.
          На телефоне шторка снизу остаётся — там она уместна. */}
      <Modal
        visible={formOpen}
        animationType={wideForm ? 'fade' : 'slide'}
        transparent
        onRequestClose={closeForm}
      >
        <Pressable style={[styles.modalBackdrop, wideForm && styles.backdropCentered]} onPress={closeForm}>
          <Pressable style={[styles.modalSheet, wideForm && styles.sheetCentered]} onPress={() => {}}>
            <View style={styles.formHead}>
              <Text style={styles.formTitle}>{editingId ? 'Редактировать работу' : 'Новая работа'}</Text>
              <Pressable onPress={closeForm} hitSlop={8} style={webHit(8)} disabled={saving}>
                <X size={18} color={P.ink} strokeWidth={2} />
              </Pressable>
            </View>

            <ScrollView contentContainerStyle={styles.form}>
              {/* Фото — герой формы: соотношение 4:3 вместо растянутой полосы */}
              {previewUri ? (
                <View style={styles.formPhotoWrap}>
                  <Image source={{ uri: previewUri }} style={styles.formPhoto} contentFit="cover" />
                </View>
              ) : null}

              <Text style={styles.label}>Название</Text>
              <TextInput
                style={styles.input}
                placeholder="Например: Вечернее платье"
                placeholderTextColor={P.faint}
                value={title}
                onChangeText={setTitle}
              />

              <Text style={[styles.label, styles.labelSpaced]}>Описание</Text>
              <TextInput
                style={[styles.input, styles.inputArea]}
                placeholder="Ткань, крой, детали — что здесь стоит заметить"
                placeholderTextColor={P.faint}
                value={description}
                onChangeText={setDescription}
                multiline
              />

              <Text style={[styles.label, styles.labelSpaced]}>Тип изделия</Text>
              <Text style={styles.labelHint}>По ним клиенты фильтруют портфолио</Text>
              <ChipGroup options={TAGS} selected={tags} onChange={setTags} />

              {/* Восемь типов покрывают не всё: «пиджак», «корсет», «жилет»
                  в них не попадают, и мастер отмечал «Костюмы» или ничего.
                  Поле прячем за кнопкой: тем, кому хватило чипов, лишний ввод
                  не нужен, а список подсказок под ним сбивал бы с выбора. */}
              {customOpen || hasCustomTags ? (
                <View style={styles.customTags}>
                  <TagSearchInput
                    options={tagSuggestions}
                    selected={tags}
                    onChange={setTags}
                    placeholder="Пиджак, корсет, жилет…"
                  />
                </View>
              ) : (
                <Pressable
                  style={({ pressed }) => [styles.otherBtn, pressed && styles.otherBtnPressed]}
                  onPress={() => setCustomOpen(true)}
                >
                  <Text style={styles.otherBtnText}>Другое</Text>
                </Pressable>
              )}
            </ScrollView>

            <View style={styles.formButtons}>
              <Pressable style={styles.cancelBtn} onPress={closeForm} disabled={saving}>
                <Text style={styles.cancelText}>Отмена</Text>
              </Pressable>
              <Pressable style={[styles.saveBtn, saving && styles.disabled]} onPress={handleSave} disabled={saving}>
                <Text style={styles.saveText}>{saving ? 'Сохранение…' : 'Сохранить'}</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Кадрирование — до формы: сначала мастер решает, что попадёт в кадр,
          и только потом называет работу. Наоборот было бы обиднее: заполнил
          поля, а фото не влезло. */}
      {cropping ? (
        <ImageCropper
          uri={cropping.uri}
          width={cropping.width}
          height={cropping.height}
          aspect={WORK_ASPECT}
          title="Выберите кадр"
          hint="Так работа будет выглядеть в портфолио и в ленте у клиентов."
          confirmLabel="Дальше"
          busy={cropBusy}
          onCancel={() => {
            if (!cropBusy) setCropping(null);
          }}
          onConfirm={handleCropped}
        />
      ) : null}

      {/* Последним в разметке: сообщение должно лечь поверх кадрирования и формы */}
      <NoticeDialog notice={notice} onClose={hide} />
    </View>
  );
}

function FilterChip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const styles = useStyles();

  return (
    <Pressable style={[styles.filterChip, active && styles.filterChipActive]} onPress={onPress}>
      <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>{label}</Text>
    </Pressable>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  // ——— разрешения от клиентов ———
  // Лентой, а не сеткой: это не портфолио, а очередь предложений, и она
  // должна кончиться, когда мастер всё разберёт
  offers: { marginTop: Space.md, gap: Space.sm },
  offersLabel: T.label,
  offersRow: { gap: Space.md, paddingVertical: Space.xs },
  offer: { width: 132, gap: Space.xs + 2 },
  offerPhoto: { width: 132, height: 132, borderRadius: Radius.lg, backgroundColor: P.lineSoft },
  offerTitle: { ...T.meta, fontSize: 12.5, color: P.ink },
  offerBtn: {
    paddingVertical: Space.sm - 1,
    alignItems: 'center',
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: P.brand,
  },
  offerBtnText: { ...T.meta, fontSize: 12.5, color: P.brandOnTint, fontFamily: FontFamily.semibold },

  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: P.bg },
  skeletonGap: { marginTop: Space.xl },
  container: { flex: 1, paddingHorizontal: Space.lg, backgroundColor: P.bg },
  heading: T.h1,
  count: { ...T.meta, marginTop: Space.xs },
  filterRow: { gap: Space.sm, paddingTop: Space.lg, paddingBottom: Space.md },
  filterChip: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.pill,
    paddingHorizontal: Space.lg - 2,
    paddingVertical: Space.sm - 2,
  },
  filterChipActive: { backgroundColor: P.fill, borderColor: P.fill },
  filterChipText: { ...T.meta, fontSize: 13, color: P.muted },
  filterChipTextActive: { color: P.onFill, fontFamily: FontFamily.medium },
  list: { width: '100%', maxWidth: GridWidth, alignSelf: 'center', paddingBottom: 100 },
  column: { gap: Space.md, marginBottom: Space.md },
  empty: { ...T.meta, textAlign: 'center', marginTop: Space.xxl },
  tile: { flex: 1, gap: 2 },
  // 3:4 — вертикальный кадр: одежду снимают в рост, и квадрат резал её сверху и снизу
  tileImage: { width: '100%', aspectRatio: 3 / 4, borderRadius: Radius.lg, backgroundColor: P.lineSoft },
  tileTitle: { ...T.meta, fontSize: 14.5, color: P.ink, fontFamily: FontFamily.semibold, marginTop: Space.xs + 2 },
  tileDesc: { ...T.meta, fontSize: 12.5, lineHeight: 18 },
  tileTagsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.xs, marginTop: Space.xs },
  // Тег типа изделия — тихая обводка вместо голубой заливки
  tileTag: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.pill,
    paddingHorizontal: Space.sm,
    paddingVertical: 2,
  },
  tileTagText: { fontFamily: FontFamily.regular, fontSize: 10.5, color: P.muted },
  fab: {
    position: 'absolute',
    right: 20,
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fabText: { fontFamily: FontFamily.regular, color: P.onBrand, fontSize: 30, lineHeight: 34 },
  viewContainer: { flex: 1, backgroundColor: P.bg },
  viewBar: { paddingTop: 48, paddingBottom: Space.md, paddingHorizontal: Space.xl, alignItems: 'flex-end' },
  // Витрина: строка со звездой, а не свитч. Свитч читается как настройка
  // экрана, а это про конкретную работу
  featuredRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    marginTop: Space.xl,
    paddingVertical: Space.md,
    paddingHorizontal: Space.md,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
  },
  featuredPressed: { backgroundColor: P.bgSoft },
  featuredText: { flex: 1, gap: 2 },
  featuredTitle: { ...T.meta, fontSize: 15, color: P.ink, fontFamily: FontFamily.semibold },
  featuredHint: { ...T.meta, fontSize: 12.5 },
  featuredError: { ...T.meta, fontSize: 13, color: P.danger, marginTop: Space.sm },
  // Звёздочка поверх плитки: кружок бордовый, чтобы её было видно на любом фото
  tileStar: {
    position: 'absolute',
    top: Space.sm,
    left: Space.sm,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },

  viewCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewClosePressed: { backgroundColor: P.bgSoft },
  viewContent: {
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    paddingHorizontal: Space.xl,
    paddingBottom: 40,
    gap: Space.md,
  },
  // На мониторе колонка шире: в неё встают фотография и столбец о работе
  viewContentWide: { maxWidth: 1240 },
  workRow: {
    flexDirection: 'row',
    gap: Space.xl,
    alignItems: 'flex-start',
    // По центру, потому что фотография не растягивается до края (см. ниже):
    // иначе пара «фото + столбец» прижималась бы к левому краю окна
    justifyContent: 'center',
  },
  /**
   * Столбец о работе. Ширина постоянная, а тянется фотография.
   *
   * Наоборот не годится: описание — текст, и на широком мониторе строка в
   * восемьсот точек не читается, а фотография от лишней ширины только
   * выигрывает.
   */
  workSide: { width: 360, gap: Space.md },
  workSideNarrow: { gap: Space.md, marginTop: Space.md },
  viewAdded: { ...T.meta, fontSize: 12.5, color: P.faint },
  moreWorks: { marginTop: Space.xl, gap: Space.sm },
  moreWorksTitle: {
    fontFamily: FontFamily.medium,
    fontSize: 11,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: P.muted,
  },
  moreWorksRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm },
  moreWorkTile: {
    width: 64,
    height: 84,
    borderRadius: Radius.sm,
    overflow: 'hidden',
    backgroundColor: P.bgSoft,
  },
  moreWorkPressed: { opacity: 0.7 },
  moreWorkImage: { width: '100%', height: '100%' },
  // Звёздочка на миниатюре — та же метка витрины, что и на плитке в сетке
  moreWorkStar: {
    position: 'absolute',
    top: 3,
    left: 3,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewPhotoWrap: {
    // flex, а не 100%: в две колонки фотография забирает остаток строки,
    // одной колонкой — всю ширину
    flexGrow: 1,
    flexShrink: 1,
    width: '100%',
    /**
     * Потолок ширины. Работы снимают в рост, и в колонке шире шестисот точек
     * подложка выходила широкими пустыми полями по бокам кадра — кадр от
     * этого не становился больше, а пустоты на экране прибавлялось.
     */
    maxWidth: 620,
    borderRadius: Radius.lg,
    overflow: 'hidden',
    backgroundColor: P.bgSoft,
  },
  viewPhoto: { width: '100%', height: '100%' },
  viewTitle: { ...T.h1, fontSize: 22 },
  viewDesc: T.body,
  viewTags: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm - 2 },
  viewActions: { flexDirection: 'row', gap: Space.md, marginTop: Space.lg },
  viewEditBtn: {
    flex: 1,
    height: ControlHeight,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.md,
    backgroundColor: P.brand,
  },
  viewEditText: { ...T.meta, fontSize: 14, fontFamily: FontFamily.semibold, color: P.onBrand },
  // Удаление — обводка с красным текстом, а не заливка
  viewDeleteBtn: {
    flex: 1,
    height: ControlHeight,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
  },
  viewDeleteText: { ...T.meta, fontSize: 14, fontFamily: FontFamily.semibold, color: P.danger },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  backdropCentered: { justifyContent: 'center', alignItems: 'center', padding: Space.xl },
  modalSheet: {
    backgroundColor: P.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '90%',
  },
  sheetCentered: {
    width: '100%',
    maxWidth: 520,
    borderRadius: Radius.lg + 4,
    borderWidth: 1,
    borderColor: P.line,
    maxHeight: '85%',
    overflow: 'hidden',
  },
  formHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.xl,
    paddingVertical: Space.lg,
    borderBottomWidth: 1,
    borderBottomColor: P.line,
  },
  form: { padding: Space.xl },
  formTitle: { ...T.h2, fontSize: 18 },
  // 3:4, как в плитках и в сетке на странице мастера. Здесь было 4:3, и
  // превью в форме показывало не то, что увидят клиенты: мастер настраивал
  // одно, а на витрине получалось другое
  formPhotoWrap: {
    width: '100%',
    maxWidth: 260,
    alignSelf: 'center',
    aspectRatio: WORK_ASPECT,
    borderRadius: Radius.lg,
    overflow: 'hidden',
    backgroundColor: P.lineSoft,
    marginBottom: Space.lg,
  },
  formPhoto: { width: '100%', height: '100%' },
  customTags: { marginTop: Space.md },
  otherBtn: {
    alignSelf: 'flex-start',
    marginTop: Space.md,
    minHeight: 36,
    paddingHorizontal: Space.lg,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  otherBtnPressed: { backgroundColor: P.bgSoft },
  otherBtnText: { ...T.meta, fontSize: 14, color: P.ink, fontFamily: FontFamily.medium },
  label: T.label,
  labelSpaced: { marginTop: Space.lg },
  labelHint: { ...T.meta, fontSize: 12, marginTop: 2, marginBottom: Space.sm },
  input: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    paddingHorizontal: Space.lg - 2,
    paddingVertical: Space.sm + 2,
    fontFamily: FontFamily.regular,
    // 16 — иначе Safari на iPhone увеличивает страницу при фокусе
    fontSize: 16,
    color: P.ink,
    backgroundColor: P.surface,
  },
  inputArea: { minHeight: 76, textAlignVertical: 'top', paddingVertical: Space.md, height: undefined },
  // Кнопки прибиты к низу окна, а не уезжают вниз вместе с полями
  formButtons: {
    flexDirection: 'row',
    gap: Space.sm,
    padding: Space.lg,
    borderTopWidth: 1,
    borderTopColor: P.line,
  },
  cancelBtn: {
    flex: 1,
    height: ControlHeight,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
  },
  cancelText: { ...T.meta, fontSize: 14, fontFamily: FontFamily.semibold, color: P.ink },
  saveBtn: {
    flex: 1,
    height: ControlHeight,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.md,
    backgroundColor: P.brand,
  },
  saveText: { ...T.meta, fontSize: 14, fontFamily: FontFamily.semibold, color: P.onBrand },
  disabled: { opacity: 0.5 },
}));
