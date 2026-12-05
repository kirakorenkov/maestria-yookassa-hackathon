import { Image } from 'expo-image';
import { Stack, useRouter } from 'expo-router';
import { Eye, Pencil } from 'lucide-react-native';
import { useEffect, useState } from 'react';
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
import { useKeyboardInset } from '@/hooks/use-keyboard-inset';
import { ControlHeight, FontFamily, FormWidth, Radius, Space, WideScreen } from '@/constants/design';

import { ChipGroup } from '@/components/chip-group';
import { CityPicker } from '@/components/city-picker';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { TagSearchInput } from '@/components/tag-search-input';
import { useAuth } from '@/features/auth/auth-context';
import { suggestDistricts } from '@/features/masters/district-suggest';
import {
  hasMetro,
  METRO,
  PICKUP_OPTIONS,
  SERVICES,
  SPECIALIZATIONS,
  WORK_STYLES,
} from '@/features/masters/constants';
import { profileSteps } from '@/features/masters/completeness';
import { getMyMasterProfile, getPortfolio, upsertMasterProfile } from '@/features/masters/masters';
import { countPendingOrders } from '@/features/orders/orders';
import { pluralOrders } from '@/features/legal/delete-account';
import { updateProfileInfo } from '@/features/profile/profile';
import { useAvatarUpload } from '@/features/profile/use-avatar-upload';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { FormSkeleton } from '@/components/skeletons';
import { Toggle } from '@/components/toggle';
import { ProfileShell } from '@/features/profile/ProfileShell';
import { humanError } from '@/lib/errors';

/**
 * Экран личного кабинета: на широком окне рядом стоит колонка
 * разделов, на телефоне — только сам экран (см. ProfileShell).
 */
export default function EditMasterProfileScreen() {
  return (
    <ProfileShell>
      <EditMasterProfileScreenBody />
    </ProfileShell>
  );
}

function EditMasterProfileScreenBody() {
  const styles = useStyles();
  const { P } = useTheme();

  const router = useRouter();
  const { session, profile, refreshProfile } = useAuth();
  const {
    pick: handlePickAvatar,
    cropper,
    busy: uploadingAvatar,
    error: avatarError,
  } = useAvatarUpload();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showOptional, setShowOptional] = useState(false);
  /**
   * Снимок карточки, какой она приехала из базы.
   *
   * Нужен ровно для одного: понять, есть ли несохранённые правки. Форма
   * длинная, человек уходит с неё на «Личные данные» и обратно, и без
   * отметки «изменения не сохранены» легко потерять двадцать минут работы.
   */
  const [initial, setInitial] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  // Сколько заявок ждёт ответа — показываем в момент постановки на паузу
  const [pendingCount, setPendingCount] = useState(0);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const wide = width >= WideScreen;
  useScreenFrame([styles.container, wide && styles.containerWide]);
  /**
   * Клавиатура на телефоне в браузере накрывает низ страницы, не уменьшая
   * его: без этой поправки «Сохранить» уезжало бы под клавиатуру ровно
   * тогда, когда мастер правит поле.
   */
  const keyboard = useKeyboardInset();
  const [warnPending, setWarnPending] = useState(false);

  // Профиль (таблица profiles)
  const [fullName, setFullName] = useState('');
  const [city, setCity] = useState('');

  // Карточка мастера (таблица master_profiles)
  const [services, setServices] = useState<string[]>([]);
  const [worksAnyType, setWorksAnyType] = useState(false);
  const [exclusions, setExclusions] = useState<string[]>([]);
  const [priceFrom, setPriceFrom] = useState('');
  const [priceTo, setPriceTo] = useState('');
  const [bio, setBio] = useState('');
  const [experience, setExperience] = useState('');
  const [workStyles, setWorkStyles] = useState<string[]>([]);
  const [turnaround, setTurnaround] = useState('');
  const [acceptsOrders, setAcceptsOrders] = useState(true);
  const [fabricByMaster, setFabricByMaster] = useState(false);
  // Для кого шьёт: колонка specializations. Раньше поле выпало из формы, и
  // фильтр каталога искал по данным, которые мастер не мог заполнить.
  const [specializations, setSpecializations] = useState<string[]>([]);
  /**
   * Где мастер и как отдать вещь.
   *
   * Для пошива хватало города: за платьем, которое шьют месяц, человек
   * съездит и через полгорода. Для ремонта нет — подшить брюки везут туда,
   * где ближе, и «Москва» на вопрос «далеко ли» не отвечает.
   */
  const [metro, setMetro] = useState('');
  const [district, setDistrict] = useState('');
  /** Подсказки районов — приходят от геокодера по мере ввода */
  const [districtHints, setDistrictHints] = useState<string[]>([]);
  const [pickup, setPickup] = useState<string[]>([]);
  /** Сколько работ в портфолио — нужно только шкале заполненности */
  const [worksCount, setWorksCount] = useState(0);

  useEffect(() => {
    setFullName(profile?.full_name ?? '');
    setCity(profile?.city ?? '');
  }, [profile]);

  /**
   * Подсказки районов по мере ввода.
   *
   * Ждём треть секунды после последней буквы: иначе на слово «Вахитовский»
   * улетело бы одиннадцать запросов вместо одного, а лимит геокодера общий
   * с картой. Точное попадание не переспрашиваем — когда мастер уже выбрал
   * подсказку, список закрывается сам.
   */
  useEffect(() => {
    const text = district.trim();
    if (!city || text.length < 2) {
      setDistrictHints([]);
      return;
    }

    let alive = true;
    const timer = setTimeout(() => {
      suggestDistricts(city, text).then((found) => {
        if (!alive) return;
        setDistrictHints(found.filter((f) => f.toLowerCase() !== text.toLowerCase()));
      });
    }, 350);

    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [city, district]);

  useEffect(() => {
    if (!session) return;
    getMyMasterProfile(session.user.id).then((mp) => {
      if (mp) {
        setServices(mp.services ?? []);
        setWorksAnyType(mp.works_any_type ?? false);
        setExclusions(mp.exclusions ?? []);
        setSpecializations(mp.specializations ?? []);
        setWorkStyles(mp.work_styles ?? []);
        setBio(mp.bio ?? '');
        setMetro(mp.metro ?? '');
        setDistrict(mp.district ?? '');
        setPickup(mp.pickup ?? []);
        setExperience(mp.experience_years ? String(mp.experience_years) : '');
        setPriceFrom(mp.price_from != null ? String(mp.price_from) : '');
        setPriceTo(mp.price_to != null ? String(mp.price_to) : '');
        setTurnaround(mp.turnaround_days != null ? String(mp.turnaround_days) : '');
        setAcceptsOrders(mp.accepts_orders ?? true);
        setFabricByMaster(mp.fabric_by_master ?? false);
      }
      setInitial(
        snapshot({
          services: mp?.services ?? [],
          worksAnyType: mp?.works_any_type ?? false,
          exclusions: mp?.exclusions ?? [],
          specializations: mp?.specializations ?? [],
          workStyles: mp?.work_styles ?? [],
          bio: mp?.bio ?? '',
          metro: mp?.metro ?? '',
          district: mp?.district ?? '',
          pickup: mp?.pickup ?? [],
          experience: mp?.experience_years ? String(mp.experience_years) : '',
          priceFrom: mp?.price_from != null ? String(mp.price_from) : '',
          priceTo: mp?.price_to != null ? String(mp.price_to) : '',
          turnaround: mp?.turnaround_days != null ? String(mp.turnaround_days) : '',
          acceptsOrders: mp?.accepts_orders ?? true,
          fabricByMaster: mp?.fabric_by_master ?? false,
        }),
      );
      setLoading(false);
    });
    countPendingOrders(session.user.id).then(setPendingCount);
    getPortfolio(session.user.id).then((works) => setWorksCount(works.length));
  }, [session]);

  /**
   * Пауза касается только новых заявок.
   *
   * Уже отправленные остаются висеть, и человек на том конце продолжает ждать
   * ответа. Сказать об этом надо в момент решения, а не когда клиент устанет
   * ждать — поэтому предупреждение показывается сразу, ещё до сохранения.
   */
  function handleToggleAccepts(next: boolean) {
    setAcceptsOrders(next);
    if (!next && pendingCount > 0) setWarnPending(true);
  }

  async function handleSave() {
    if (!session) return;
    setErrorMsg(null);
    if (!profile?.full_name?.trim() || !profile?.city?.trim())
      return setErrorMsg('Сначала заполните имя и город в «Личных данных»');
    if (!worksAnyType && services.length === 0)
      return setErrorMsg('Выберите хотя бы один пункт в «Что шью»');
    if (!priceFrom.trim()) return setErrorMsg('Укажите цену «от»');

    setSaving(true);
    // Имя и город здесь не трогаем — они живут в «Личных данных»
    const { error } = await upsertMasterProfile(session.user.id, {
      specializations,
      services,
      works_any_type: worksAnyType,
      exclusions,
      work_styles: workStyles,
      metro: metro.trim() || null,
      district: district.trim() || null,
      pickup,
      bio: bio.trim(),
      experience_years: parseInt(experience, 10) || 0,
      price_from: priceFrom ? parseInt(priceFrom, 10) : null,
      price_to: priceTo ? parseInt(priceTo, 10) : null,
      turnaround_days: turnaround ? parseInt(turnaround, 10) : null,
      accepts_orders: acceptsOrders,
      fabric_by_master: fabricByMaster,
    });
    setSaving(false);

    if (error) return setErrorMsg(humanError(error));
    // Слепок обновляем на месте: экран остаётся открытым, и отметка
    // «изменения не сохранены» должна погаснуть
    setInitial(current);
    await refreshProfile();
    router.back();
  }

  if (loading) {
    return (
      <>
        <Stack.Screen options={{ title: 'Моя карточка' }} />
        <FormSkeleton rows={5} />
      </>
    );
  }

  /**
   * Сколько карточки заполнено — по той же мерке, что и на главной.
   *
   * Считаем по тому, что сейчас в форме, а не по сохранённому: мастер
   * дописывает поле и тут же видит, как шкала подвинулась. Иначе она
   * оживала бы только после «Сохранить», то есть ровно тогда, когда экран
   * уже закрывается.
   *
   * Портфолио в счёт входит, хотя правится на другом экране: клиент
   * выбирает мастера по работам, и умолчать об этом в шкале — значит
   * пообещать «готово» карточке, которую никто не откроет.
   */
  const steps = profileSteps(
    profile,
    {
      works_any_type: worksAnyType,
      services,
      specializations,
      bio,
      price_from: priceFrom.trim() ? parseInt(priceFrom, 10) : null,
    },
    worksCount,
  );
  const current = snapshot({
    services,
    worksAnyType,
    exclusions,
    specializations,
    workStyles,
    bio,
    metro,
    district,
    pickup,
    experience,
    priceFrom,
    priceTo,
    turnaround,
    acceptsOrders,
    fabricByMaster,
  });
  const dirty = initial !== null && current !== initial;

  const doneSteps = steps.filter((step) => step.done).length;
  const leftSteps = steps.filter((step) => !step.done);

  return (
    // Рама на всю высоту: иначе полоса с «Сохранить» уезжает вместе с
    // прокруткой вместо того, чтобы стоять у нижнего края
    <View style={styles.root}>
    <ScrollView contentContainerStyle={[styles.container, wide && styles.containerWide]}>
      <View style={styles.formColumn}>
        {/* На широком окне положение видно по колонке разделов, и стрелка
            «назад» там лишняя: заголовок берёт на себя сама страница */}
        <Stack.Screen options={{ title: 'Моя карточка', headerShown: !wide }} />

        {wide ? (
          <View style={styles.head}>
            <View style={styles.headText}>
              <Text style={styles.pageTitle}>Моя карточка</Text>
              <Text style={styles.pageSubtitle}>
                По ней вас находят в каталоге. Имя, город и фото берутся из «Личных данных».
              </Text>
            </View>
            <Pressable
              style={({ pressed }) => [styles.ghostBtn, pressed && styles.ghostPressed]}
              onPress={() => router.push('/(app)/master/preview')}
            >
              <Eye size={15} color={P.ink} strokeWidth={1.8} />
              <Text style={styles.ghostText}>Как видят клиенты</Text>
            </Pressable>
          </View>
        ) : null}

        <View style={[styles.columns, !wide && styles.columnsNarrow]}>
        <View style={styles.mainColumn}>

        {/* ——— сколько заполнено ———
            Форма длинная, и до сих пор в ней не было видно, много ли
            осталось: человек листал поля, не понимая, обязательные они или
            нет и когда это кончится. Полоса отвечает на это до того, как он
            начнёт. Обещаний про «в три раза больше заявок» не даём — таких
            цифр у нас нет; правда и без них простая: карточку выбирают
            глазами, и пустая проигрывает заполненной. */}
        <View style={styles.progressBox}>
          <View style={styles.progressHead}>
            <Text style={styles.progressTitle}>
              Карточка заполнена на {Math.round((doneSteps / steps.length) * 100)}%
            </Text>
            <Text style={styles.progressCount}>
              {doneSteps} из {steps.length}
            </Text>
          </View>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${(doneSteps / steps.length) * 100}%` }]} />
          </View>
          <Text style={styles.progressHint}>
            {leftSteps.length === 0
              ? 'Всё заполнено. Клиент видит вас целиком.'
              : `Осталось: ${leftSteps.map((step) => step.title.toLowerCase()).join(', ')}.`}
          </Text>
        </View>

        {/* ——— кто вы ———
            Фото, имя и город стоят одной строкой, а не столбиком по центру:
            центрированный портрет посреди левой колонки читался обрывком
            чужого экрана. Имя и город правятся в «Личных данных» — это
            данные аккаунта, а карточка витрина; здесь только показываем, что
            увидит клиент, и даём дорогу туда. */}
        <View style={[styles.card, styles.whoCard]}>
          {/* Портрет и есть кнопка: нажатие меняет фото, а карандаш в углу
              говорит об этом, не занимая строки.

              Кнопок было три на два действия: нажатие по портрету и надпись
              «Изменить фото» делали одно и то же, а стоявшая рядом «Изменить»
              вела совсем в другое место — в личные данные. Две подписи рядом
              читались как выбор из двух, хотя выбора не было. */}
          <Pressable onPress={handlePickAvatar} style={styles.avatarWrap} disabled={uploadingAvatar}>
            {profile?.avatar_url ? (
              <Image source={{ uri: profile.avatar_url }} style={styles.avatar} contentFit="cover" />
            ) : (
              <View style={[styles.avatar, styles.avatarPlaceholder]}>
                <Text style={styles.avatarPlaceholderText}>Фото</Text>
              </View>
            )}
            <View style={styles.avatarBadge}>
              <Pencil size={13} color={P.onBrand} strokeWidth={2.4} />
            </View>
            {uploadingAvatar && (
              <View style={styles.avatarLoading}>
                <ActivityIndicator color={P.onFill} />
              </View>
            )}
          </Pressable>

          <View style={styles.whoText}>
            <Text style={styles.identityName}>{profile?.full_name || 'Имя не указано'}</Text>
            {/* Только город. Приписку «фото — по нажатию на портрет» убрали:
                на телефоне она разворачивалась в три строки и отжимала имя,
                а говорит о том же, о чём карандаш на самом портрете */}
            <Text style={styles.identityCity}>{profile?.city || 'Город не указан'}</Text>

            {/* Ссылка под городом, а не третьим столбцом справа. Справа она
                забирала у имени почти треть строки, и на телефоне даже
                короткое «Тест Мастер» ломалось на две строки по слову.
                Подписана тем, куда ведёт: «Изменить» рядом с портретом
                читалось как «изменить портрет» */}
            <Pressable
              onPress={() => router.push('/(app)/master/personal')}
              style={styles.identityLinkBtn}
              accessibilityRole="link"
            >
              <Text style={styles.identityLink}>Имя и город</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.card}>
        <GroupTitle
          title="Что и для кого шью"
          hint="По этим словам вас находят в поиске и каталоге"
        />

        <Section label="Для кого шью">
          <ChipGroup options={SPECIALIZATIONS} selected={specializations} onChange={setSpecializations} />
        </Section>

        {/* ——— где вы и как отдать вещь ———
            Спрашиваем после «для кого шью», а не в конце: для ремонта это
            решает выбор мастера, и прятать такое под «дополнительно» значит
            оставить поле пустым у всех.

            Станцию — только в городах, где есть метро: в остальных вопрос
            выглядит издевательством. Точный адрес не спрашиваем вовсе, его
            мастер скажет в переписке тому, кто уже оформил заявку. */}
        {/* ——— где вы ———
            В Москве и Петербурге ориентир — станция: «рядом с Динамо»
            понятнее любого района. В остальных городах метро либо нет, либо
            оно в одну ветку — там спрашиваем район.

            Район свободным текстом, а не списком: районов в стране тысячи,
            и справочник для них не составить. На фильтры это не влияет —
            район не фильтр, а ориентир, и работает через обычный поиск. */}
        </View>

        <View style={styles.card}>
        <GroupTitle
          title="Где встречаемся"
          hint="Для ремонта это решает выбор мастера: вещь везут туда, где ближе"
        />

        {hasMetro(city) ? (
          <Section label="Ближайшее метро">
            {/* Одна станция, а не список: «рядом с Динамо и Соколом» —
                это уже не ориентир. Поэтому берём последнюю выбранную */}
            <TagSearchInput
              options={METRO[city] ?? []}
              selected={metro ? [metro] : []}
              onChange={(next) => setMetro(next.length ? next[next.length - 1] : '')}
              placeholder="Начните вводить станцию"
            />
          </Section>
        ) : (
          <Section label="Район города">
            <TextInput
              style={styles.input}
              placeholder="Например, Вахитовский или Центральный"
              placeholderTextColor={P.faint}
              value={district}
              onChangeText={setDistrict}
            />
            {/* Подсказки от геокодера: он знает районы всех городов и
                отвечает их каноническими названиями. Без них один и тот же
                район пишут тремя способами, и на карте это три места */}
            {districtHints.length > 0 ? (
              <View style={styles.hints}>
                {districtHints.map((hint) => (
                  <Pressable
                    key={hint}
                    style={styles.hintChip}
                    onPress={() => {
                      setDistrict(hint);
                      setDistrictHints([]);
                    }}
                  >
                    <Text style={styles.hintChipText}>{hint}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </Section>
        )}

        <Section label="Где встречаетесь с клиентом">
          <ChipGroup options={PICKUP_OPTIONS} selected={pickup} onChange={setPickup} />
        </Section>

        {/* Тумблер переключает режим: либо перечисляем услуги, либо «любые, кроме».
            Показываем ровно одно поле — иначе прежние теги выглядят действующими. */}
        <View style={styles.toggleRow}>
          <Text style={[styles.toggleLabel, styles.toggleLabelFlex]}>
            Работаю с любыми типами одежды
          </Text>
          <Toggle
            value={worksAnyType}
            onValueChange={setWorksAnyType}
            label="Работаю с любыми типами одежды"
          />
        </View>

        {worksAnyType ? (
          <Section label="Кроме">
            <Text style={styles.hint}>
              Клиенты найдут вас по любому запросу, кроме перечисленного здесь.
            </Text>
            <TagSearchInput
              options={SERVICES}
              selected={exclusions}
              onChange={setExclusions}
              placeholder="Например: Джинсы"
            />
          </Section>
        ) : (
          <Section label="Что шью">
            <TagSearchInput
              options={SERVICES}
              selected={services}
              onChange={setServices}
              placeholder="Например: Платья, Джинсы…"
            />
          </Section>
        )}

        </View>

        <View style={styles.card}>
        <GroupTitle
          title="Цены и условия"
          hint="Цена «от» — ориентир. Точную назовёте после заявки, сметой"
        />

        <View style={styles.row}>
          <View style={styles.half}>
            <Section label="Цена от (₽)">
              <TextInput
                style={styles.input}
                placeholder="3000"
                value={priceFrom}
                onChangeText={setPriceFrom}
                keyboardType="number-pad"
              />
            </Section>
          </View>
          <View style={styles.half}>
            <Section label="Цена до (₽)">
              <TextInput
                style={styles.input}
                placeholder="25000"
                value={priceTo}
                onChangeText={setPriceTo}
                keyboardType="number-pad"
              />
            </Section>
          </View>
        </View>

        </View>

        {/* --- Необязательное (свёрнуто) --- */}
        <Pressable
          style={[styles.card, styles.optionalCard]}
          onPress={() => setShowOptional((v) => !v)}
        >
          <Text style={styles.optionalToggleText}>
            {showOptional ? '− Скрыть необязательное' : '+ Добавить детали (необязательно)'}
          </Text>
        </Pressable>

        {showOptional && (
          <View style={styles.card}>
            <Section label="О себе">
              <TextInput
                style={[styles.input, styles.textArea]}
                placeholder="Опыт, подход, чем гордитесь"
                value={bio}
                onChangeText={setBio}
                multiline
              />
            </Section>

            <Section label="Опыт (лет)">
              <TextInput
                style={styles.input}
                placeholder="5"
                value={experience}
                onChangeText={setExperience}
                keyboardType="number-pad"
              />
            </Section>

            <Section label="Стилистика">
              <ChipGroup options={WORK_STYLES} selected={workStyles} onChange={setWorkStyles} />
            </Section>

            <Section label="Типичный срок (дней)">
              <TextInput
                style={styles.input}
                placeholder="14"
                value={turnaround}
                onChangeText={setTurnaround}
                keyboardType="number-pad"
              />
            </Section>
          </View>
        )}

        <View style={styles.card}>
        <View style={styles.toggleRow}>
          <Text style={styles.toggleLabel}>Принимаю заказы</Text>
          <Toggle
            value={acceptsOrders}
            onValueChange={handleToggleAccepts}
            label="Принимаю заказы"
          />
        </View>
        <Text style={styles.toggleHint}>
          {acceptsOrders
            ? 'Клиенты могут оставлять заявки.'
            : 'Новых заявок не будет. Уже отправленные останутся — на них нужно ответить.'}
        </Text>

        {/* Клиенты специально ищут мастера «под ключ», и до сих пор узнать
            это можно было только в переписке. Ответ подставляется в новый
            заказ, чтобы вопрос не задавался там, где он уже известен */}
        <View style={styles.toggleRow}>
          <Text style={styles.toggleLabel}>Обычно ткань покупаю я</Text>
          <Toggle
            value={fabricByMaster}
            onValueChange={setFabricByMaster}
            label="Обычно ткань покупаю я"
          />
        </View>
        <Text style={styles.toggleHint}>
          {fabricByMaster
            ? 'В карточке будет видно, что ткань берёте на себя. По каждому заказу это можно поменять.'
            : 'Ткань покупает клиент. По каждому заказу это можно поменять.'}
        </Text>
        </View>
        </View>

        {/* ——— так вас видят в каталоге ———
            Панель обновляется от полей, а не от сохранённого профиля: мастер
            меняет строку слева и сразу видит, что из этого увидит клиент.
            Форма длинная, и без неё правки делаются вслепую. */}
        <View style={[styles.preview, !wide && styles.previewNarrow]}>
          <Text style={styles.previewLabel}>Так вас видят в каталоге</Text>

          <View style={styles.previewCard}>
            <View style={styles.previewTop}>
              {profile?.avatar_url ? (
                <Image source={{ uri: profile.avatar_url }} style={styles.previewAvatar} contentFit="cover" />
              ) : (
                <View style={[styles.previewAvatar, styles.previewAvatarEmpty]} />
              )}
              <View style={styles.previewText}>
                <Text style={styles.previewName} numberOfLines={1}>
                  {profile?.full_name?.trim() || 'Без имени'}
                </Text>
                <Text style={styles.previewMeta} numberOfLines={1}>
                  {[profile?.city, metro].filter(Boolean).join(' · ') || 'город не указан'}
                </Text>
              </View>
            </View>

            {/* Чипы — то же, что клиент видит первой строкой карточки */}
            <View style={styles.previewChips}>
              {worksAnyType ? (
                <View style={styles.previewChip}>
                  <Text style={styles.previewChipText}>Любые типы одежды</Text>
                </View>
              ) : (
                services.slice(0, 3).map((service) => (
                  <View key={service} style={styles.previewChip}>
                    <Text style={styles.previewChipText}>{service}</Text>
                  </View>
                ))
              )}
            </View>

            <Text style={styles.previewPrice}>
              {priceFrom.trim()
                ? `от ${parseInt(priceFrom, 10).toLocaleString('ru-RU')} ₽`
                : 'цена не указана'}
              {turnaround.trim() ? ` · ~${parseInt(turnaround, 10)} дней` : ''}
              {experience.trim() ? ` · ${parseInt(experience, 10)} лет опыта` : ''}
            </Text>
          </View>

          <Text style={styles.previewHint}>
            Меняете поля слева — здесь сразу видно, что увидит клиент. Пустая карточка в каталоге
            проигрывает заполненной.
          </Text>
        </View>
        </View>

        {/* Пауза не отменяет уже отправленные заявки — сказать об этом надо
            в момент решения, а не когда клиент устанет ждать */}
        <ConfirmDialog
          visible={warnPending}
          title={`${pendingCount} ${pluralOrders(pendingCount)} ждёт ответа`}
          message="Пауза их не отменит: клиенты продолжат ждать. Ответьте им — примите или отклоните."
          confirmLabel="К заявкам"
          cancelLabel="Позже"
          onConfirm={() => {
            setWarnPending(false);
            router.push('/(app)/master/(tabs)/orders');
          }}
          onCancel={() => setWarnPending(false)}
        />
    </View>
    {cropper}
    </ScrollView>

    {/* ——— «Сохранить» под пальцем ———
        Форма длиной в три экрана, и кнопка стояла в самом её конце: чтобы
        сохранить исправленную цену, приходилось листать мимо всего
        остального. Полоса тянется во всю ширину, содержимое держится в той
        же колонке, что и форма.

        Сообщение об ошибке переехало сюда же. Раньше оно печаталось над
        кнопкой в конце прокрутки — а отказы у этой формы про поля, которые
        остались далеко вверху («выберите хотя бы один пункт в „Что шью“»),
        и человек нажимал «Сохранить», не видя ответа. */}
    <View style={styles.saveBand}>
      <View
        style={[
          styles.saveBar,
          wide && styles.saveBarWide,
          { paddingBottom: Math.max(insets.bottom, Space.lg) + keyboard },
        ]}
      >
        {errorMsg || avatarError ? (
          <Text style={styles.errorMsg}>{errorMsg ?? avatarError}</Text>
        ) : null}
        <View style={styles.saveRow}>
          <Pressable
            style={[styles.button, !wide && styles.buttonNarrow, saving && styles.buttonDisabled]}
            onPress={handleSave}
            disabled={saving}
          >
            <Text style={styles.buttonText}>{saving ? 'Сохранение…' : 'Сохранить'}</Text>
          </Pressable>

          {/* «Отмена» появляется вместе с правками: пустая кнопка рядом с
              «Сохранить» на нетронутой форме только сбивает */}
          {dirty ? (
            <Pressable
              style={({ pressed }) => [styles.cancelBtn, pressed && styles.ghostPressed]}
              onPress={() => router.back()}
            >
              <Text style={styles.ghostText}>Отмена</Text>
            </Pressable>
          ) : null}

          {/* На телефоне кнопка во всю ширину, как главная кнопка на всех
              остальных экранах: узкая «Сохранить» у левого края выглядела
              чужой. Подпись там лишняя — о правках и так говорит «Отмена» */}
          {wide ? (
            <Text style={styles.saveNote}>{dirty ? 'Изменения не сохранены' : ''}</Text>
          ) : null}
        </View>
      </View>
    </View>
    </View>
  );
}

/**
 * Заголовок смысловой части формы.
 *
 * Крупнее подписи поля и с линией сверху — чтобы части читались как части,
 * а не как ещё одно поле с длинным названием.
 */
function GroupTitle({ title, hint }: { title: string; hint: string }) {
  const styles = useStyles();

  return (
    <View style={styles.group}>
      <Text style={styles.groupTitle}>{title}</Text>
      <Text style={styles.groupHint}>{hint}</Text>
    </View>
  );
}

/**
 * Слепок формы строкой — чтобы сравнивать одним «===».
 *
 * Полей пятнадцать, и половина из них массивы: сравнивать их по одному
 * значит писать пятнадцать условий, которые разъедутся при добавлении
 * шестнадцатого.
 */
function snapshot(values: Record<string, unknown>): string {
  // Ключи сортируем: иначе слепок зависел бы от порядка полей в двух
  // разных местах кода, и «грязность» ловилась бы на ровном месте
  return JSON.stringify(values, Object.keys(values).sort());
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  const styles = useStyles();

  return (
    <View style={styles.section}>
      <Text style={styles.label}>{label}</Text>
      {children}
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  formColumn: { width: '100%' },
  root: { flex: 1, backgroundColor: P.bg },
  saveBand: {
    borderTopWidth: 1,
    borderTopColor: P.line,
    backgroundColor: P.surface,
  },
  saveRow: { flexDirection: 'row', alignItems: 'center', gap: Space.md },
  cancelBtn: {
    height: ControlHeight,
    paddingHorizontal: 20,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveNote: { flex: 1, fontSize: 13, fontFamily: FontFamily.regular, color: P.muted, textAlign: 'right' },
  saveBar: {
    width: '100%',
    maxWidth: FormWidth + Space.xl * 2,
    alignSelf: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.xl,
    paddingTop: Space.md,
  },
  // Полоса встаёт по той же вертикали, что и форма: иначе кнопка «Сохранить»
  // висит посреди экрана отдельно от того, что сохраняет
  saveBarWide: { maxWidth: 1100, alignSelf: 'flex-start', paddingHorizontal: 40 },
  container: {
    width: '100%',
    // Колонка формы по центру страницы, а шапка встаёт над ней:
    // ширину экран сообщает через useScreenWidth
    maxWidth: FormWidth + Space.xl * 2,
    alignSelf: 'center',
    padding: Space.xl,
    paddingTop: Space.lg,
    paddingBottom: 48,
    backgroundColor: P.bg,
  },
  /**
   * В кабинете места нужно больше: рядом с формой стоит панель «так вас
   * видят» шириной 316, и в прежние 688 точек они вдвоём не помещались —
   * форма сжималась до полосы, а панель прижималась к её краю.
   *
   * 1100 — это 740 на форму и 316 на панель с промежутком между ними.
   */
  containerWide: {
    maxWidth: 1100,
    alignSelf: 'flex-start',
    paddingTop: 36,
    paddingHorizontal: 40,
  },
  // Цвет обязателен: без него текст берёт чёрный по умолчанию и
  // пропадает в тёмной теме
  title: { fontSize: 26, fontFamily: FontFamily.semibold, color: P.ink, marginBottom: 8 },
  whoCard: { flexDirection: 'row', alignItems: 'center', gap: Space.lg },
  whoText: { flex: 1, gap: 2 },
  avatarWrap: { width: 100, height: 100 },
  avatar: { width: 100, height: 100, borderRadius: 50, backgroundColor: P.lineSoft },
  avatarPlaceholder: { justifyContent: 'center', alignItems: 'center' },
  avatarPlaceholderText: { color: P.faint, fontSize: 14 },
  avatarLoading: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.4)',
    borderRadius: 50,
    justifyContent: 'center',
    alignItems: 'center',
  },
  // Карандаш на портрете — та же метка «это правится», что в профиле клиента
  avatarBadge: {
    position: 'absolute',
    right: 2,
    bottom: 2,
    width: 28,
    height: 28,
    borderRadius: Radius.pill,
    backgroundColor: P.brand,
    borderWidth: 2,
    borderColor: P.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  /* ——— сколько заполнено ——— */
  progressBox: {
    gap: Space.sm,
    padding: Space.lg,
    borderRadius: Radius.xl,
    backgroundColor: P.sand,
    marginBottom: Space.lg,
  },
  progressHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  progressTitle: { fontSize: 15, fontFamily: FontFamily.semibold, color: P.ink },
  progressCount: { fontSize: 12.5, fontFamily: FontFamily.regular, color: P.muted },
  // Полоса тонкая: это отметка о ходе дела, а не показатель, за которым
  // следят. Толстая читалась бы как загрузка файла
  progressTrack: { height: 4, borderRadius: Radius.pill, backgroundColor: P.line, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: Radius.pill, backgroundColor: P.brand },
  progressHint: { fontSize: 12.5, lineHeight: 18, fontFamily: FontFamily.regular, color: P.muted },

  /* ——— заголовок смысловой части ——— */
  /**
   * Заголовок раздела — шапка карточки, а не отбивка.
   *
   * Линия сверху и отступ остались от прежней вёрстки, где разделы шли
   * подряд одной простынёй. Внутри карточки они рисовали лишнюю черту у её
   * верхнего края и оставляли над заголовком пустую полосу.
   */
  group: { gap: 2, marginBottom: Space.sm },
  groupTitle: { fontSize: 17, fontFamily: FontFamily.semibold, color: P.ink, letterSpacing: -0.2 },
  groupHint: { fontSize: 12.5, lineHeight: 18, fontFamily: FontFamily.regular, color: P.muted },

  // ——— шапка страницы ———
  head: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Space.lg,
    marginBottom: Space.lg,
  },
  headText: { flexShrink: 1, gap: Space.sm },
  pageTitle: { fontSize: 28, fontFamily: FontFamily.semibold, letterSpacing: -0.8, color: P.ink },
  pageSubtitle: { fontSize: 14, lineHeight: 21, fontFamily: FontFamily.regular, color: P.muted, maxWidth: 620 },
  ghostBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    height: 38,
    paddingHorizontal: 18,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    justifyContent: 'center',
  },
  ghostPressed: { backgroundColor: P.sand },
  ghostText: { fontSize: 14, fontFamily: FontFamily.semibold, color: P.ink },

  // ——— колонки ———
  columns: { flexDirection: 'row', alignItems: 'flex-start', gap: Space.xl },
  /**
   * В колонке выравнивание обязательно вернуть в `stretch`.
   *
   * У ряда стоит `alignItems: 'flex-start'` — на мониторе это правильно:
   * колонки начинаются от верха. Но когда на телефоне ряд становится
   * колонкой, то же правило начинает означать «ширина по содержимому»: обе
   * половины формы брали ширину по самой длинной строке текста — 523 точки
   * при экране в 390 — и весь экран уезжал вправо за край. Именно это и
   * выглядело как «карточка не показывается целиком».
   */
  columnsNarrow: { flexDirection: 'column', alignItems: 'stretch', gap: Space.lg },
  mainColumn: { flex: 1, gap: Space.lg, minWidth: 0 },

  /**
   * Раздел формы — карточкой.
   *
   * Прежде разделы отбивались линией сверху, и длинная форма читалась одной
   * простынёй: где кончается «Где встречаемся» и начинаются «Цены», глаз
   * искал по подписям. Карточка отвечает на это формой.
   */
  card: {
    gap: Space.sm,
    padding: 20,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
    backgroundColor: P.surface,
  },
  // Необязательное — пунктиром: карточка, которой может и не быть
  optionalCard: {
    alignItems: 'center',
    borderStyle: 'dashed',
    paddingVertical: Space.lg,
  },

  // ——— так вас видят в каталоге ———
  preview: {
    width: 316,
    gap: Space.md + 2,
    padding: 20,
    borderRadius: Radius.xl,
    backgroundColor: P.sand,
  },
  previewNarrow: { width: '100%' },
  previewLabel: {
    fontSize: 11,
    letterSpacing: 1.3,
    textTransform: 'uppercase',
    fontFamily: FontFamily.semibold,
    color: P.faint,
  },
  previewCard: {
    gap: Space.md,
    padding: Space.lg,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.lg,
    backgroundColor: P.surface,
  },
  previewTop: { flexDirection: 'row', alignItems: 'center', gap: Space.md },
  previewAvatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: P.lineSoft },
  previewAvatarEmpty: { borderWidth: 1, borderColor: P.line },
  previewText: { flex: 1, gap: 2 },
  previewName: { fontSize: 15, fontFamily: FontFamily.semibold, color: P.ink },
  previewMeta: { fontSize: 12.5, fontFamily: FontFamily.regular, color: P.muted },
  previewChips: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm - 2 },
  previewChip: {
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.pill,
  },
  previewChipText: { fontSize: 12, fontFamily: FontFamily.regular, color: P.muted },
  previewPrice: { fontSize: 15, fontFamily: FontFamily.semibold, color: P.ink },
  previewHint: { fontSize: 12.5, lineHeight: 20, fontFamily: FontFamily.regular, color: P.muted },

  section: { marginTop: 16, gap: 8 },
  label: { fontSize: 14, fontFamily: FontFamily.semibold, color: P.ink2 },
  // Поле в рамке, как во всех формах приложения (см. components/form)
  input: {
    minHeight: ControlHeight,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    paddingHorizontal: Space.md + 2,
    paddingVertical: Space.sm + 2,
    fontFamily: FontFamily.regular,
    fontSize: 16,
    color: P.ink,
    backgroundColor: P.surface,
  },
  textArea: { minHeight: 90, fontSize: 15, textAlignVertical: 'top' },
  hint: { fontSize: 13, color: P.muted, marginBottom: 4 },
  // Подсказки районов: ряд пилюль под полем, как выбор в фильтрах
  hints: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm, marginTop: Space.sm },
  hintChip: {
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm - 2,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: P.line,
  },
  hintChipText: { fontSize: 13.5, color: P.ink },
  row: { flexDirection: 'row', gap: 12 },
  half: { flex: 1 },
  optionalToggle: { marginTop: 24, paddingVertical: 8 },
  optionalToggleText: { color: P.ink, fontFamily: FontFamily.semibold, fontSize: 14, textDecorationLine: 'underline' },
  toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 24,
  },
  // Кто вы — строкой сверху карточки, с переходом в «Личные данные»
  identityName: { fontSize: 16, fontFamily: FontFamily.semibold, color: P.ink },
  identityCity: { fontSize: 13, fontFamily: FontFamily.regular, color: P.muted, marginTop: 2 },
  identityLinkBtn: { alignSelf: 'flex-start', paddingVertical: Space.sm, marginTop: Space.xs - Space.sm },
  identityLink: {
    fontSize: 13,
    fontFamily: FontFamily.semibold,
    color: P.brand,
    textDecorationLine: 'underline',
  },

  toggleLabel: { fontSize: 15, fontFamily: FontFamily.medium, color: P.ink },
  // Что именно значит переключатель — иначе «пауза» читается как «меня нет»
  toggleHint: { fontSize: 12.5, fontFamily: FontFamily.regular, color: P.muted, marginTop: Space.xs },
  toggleLabelFlex: { flex: 1, paddingRight: Space.md },
  /**
   * Главная кнопка полосы сохранения.
   *
   * Боковые поля обязательны: раньше кнопка занимала всю ширину формы и
   * текст стоял по центру сам собой. В полосе она встала рядом с «Отменой»
   * и сжалась по содержимому — надпись упёрлась в края, как в наклейке.
   */
  button: {
    minHeight: ControlHeight,
    paddingHorizontal: 26,
    paddingVertical: Space.md,
    borderRadius: Radius.md,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonNarrow: { flex: 1 },
  buttonDisabled: { opacity: 0.5 },
  buttonText: { color: P.onBrand, fontSize: 15, fontFamily: FontFamily.semibold },
  errorMsg: { color: P.danger, fontSize: 14, textAlign: 'center', marginTop: 16 },
}));
