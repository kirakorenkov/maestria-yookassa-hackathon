import { useNavigation } from 'expo-router';
import { MapPin, Phone, User } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';

import { CityPicker } from '@/components/city-picker';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { FormInput, FormSection } from '@/components/form';
import { useScreenFrame } from '@/components/screen-width';
import { ControlHeight, FontFamily, FormWidth, Radius, Space, WideScreen } from '@/constants/design';
import { useAuth } from '@/features/auth/auth-context';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { SectionTitle } from '@/components/section-title';
import { ActionButton } from '@/components/action-button';

import { Avatar } from './ProfileShell';
import { updateProfileInfo } from './profile';
import { useAvatarUpload } from './use-avatar-upload';
import { humanError } from '@/lib/errors';
import { webHit } from '@/lib/press';

/**
 * Личные данные — общий экран для обеих ролей.
 *
 * Главное, чего здесь не хватало: человек правил поля, не понимая, кто их
 * увидит. Имя и город показываются второй стороне сразу, телефон — только
 * когда заказ уже в работе, и об этом надо говорить прямо на экране, а не
 * подписью в шесть слов под полем.
 *
 * Отсюда панель «Так вас видит мастер»: та же карточка, какой вас видят с
 * другой стороны, рядом с полями. Меняешь имя — видно, что изменится.
 */
export function PersonalScreen() {
  const styles = useStyles();
  const { P } = useTheme();
  const { width } = useWindowDimensions();
  const navigation = useNavigation();
  const wide = width >= WideScreen;

  useScreenFrame([styles.page, wide && styles.pageWide]);
  const { session, profile, refreshProfile } = useAuth();
  const {
    pick: handlePickAvatar,
    remove: handleRemoveAvatar,
    cropper,
    busy: uploadingAvatar,
    error: avatarError,
  } = useAvatarUpload();

  // Экран общий для обеих ролей, а подсказки объясняют, кто увидит поле, —
  // и написаны они были только под клиента. Мастер читал в своём же профиле
  // «виден мастеру» и «мастера ищут заказы», то есть про кого-то другого.
  const isMaster = profile?.role === 'master';

  const [fullName, setFullName] = useState('');
  const [city, setCity] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState<(() => void) | null>(null);

  useEffect(() => {
    setFullName(profile?.full_name ?? '');
    setCity(profile?.city ?? '');
    setPhone(profile?.phone ?? '');
  }, [profile]);

  /**
   * Есть ли несохранённые правки.
   *
   * Сравниваем с тем, что лежит в профиле, а не держим отдельный снимок:
   * профиль и есть источник правды, и после сохранения «грязность» пропадает
   * сама, без второго состояния, которое надо не забыть обнулить.
   */
  const dirty =
    fullName !== (profile?.full_name ?? '') ||
    city !== (profile?.city ?? '') ||
    phone !== (profile?.phone ?? '');

  const reset = useCallback(() => {
    setFullName(profile?.full_name ?? '');
    setCity(profile?.city ?? '');
    setPhone(profile?.phone ?? '');
    setErrorMsg(null);
  }, [profile]);

  /**
   * Уход с экрана с несохранёнными правками.
   *
   * Экран легко закрыть стрелкой «назад» или пунктом колонки — и потерять
   * набранное молча. Перехватываем уход, спрашиваем и продолжаем только по
   * ответу человека.
   */
  useEffect(() => {
    const stop = navigation.addListener('beforeRemove', (e: { preventDefault: () => void; data: { action: unknown } }) => {
      if (!dirty || saving) return;
      e.preventDefault();
      setConfirmLeave(() => () => navigation.dispatch(e.data.action as never));
    });
    return stop;
  }, [navigation, dirty, saving]);

  async function handleSave() {
    if (!session) return;
    setErrorMsg(null);
    setSaved(false);

    const name = fullName.trim();
    if (name.length < 2) return setErrorMsg('Имя не короче двух букв');
    if (name.length > 60) return setErrorMsg('Имя длиннее 60 символов не поместится в карточку');
    if (!city.trim()) return setErrorMsg('Укажите город — по нему вас находят');

    setSaving(true);
    const { error } = await updateProfileInfo(session.user.id, {
      full_name: name,
      city: city.trim(),
      phone: phone.trim() || null,
    });
    setSaving(false);

    if (error) return setErrorMsg(humanError(error));
    await refreshProfile();
    setSaved(true);
  }

  const preview = (
    <View style={[styles.preview, !wide && styles.previewNarrow]}>
      <Text style={styles.previewLabel}>
        {isMaster ? 'Так вас видят в каталоге' : 'Так вас видит мастер'}
      </Text>
      <View style={styles.previewCard}>
        <Avatar url={profile?.avatar_url} name={fullName} size={44} />
        <View style={styles.previewText}>
          <Text style={styles.previewName} numberOfLines={1}>
            {fullName.trim() || 'Без имени'}
          </Text>
          <Text style={styles.previewMeta} numberOfLines={1}>
            {city.trim() || 'город не указан'}
          </Text>
        </View>
      </View>
      <Text style={styles.previewHint}>
        {isMaster
          ? 'Клиент видит телефон только после того, как вы приняли заказ.'
          : 'Телефон в карточке заявки скрыт до момента, когда мастер примет заказ.'}
      </Text>
    </View>
  );

  return (
    <>
      <ScrollView contentContainerStyle={[styles.page, wide && styles.pageWide]}>
        <SectionTitle
          title="Личные данные"
          subtitle={
            isMaster
              ? 'Имя и город показываются в каталоге. Телефон открывается клиенту, когда заказ принят.'
              : 'Имя и город видит мастер, когда вы оставляете заявку. Телефон — только когда заказ уже в работе.'
          }
        />

        <View style={[styles.columns, !wide && styles.columnsNarrow]}>
          <View style={styles.form}>
            {/* ——— фото ——— */}
            <View style={styles.photoBlock}>
              <Pressable onPress={handlePickAvatar} disabled={uploadingAvatar}>
                <Avatar url={profile?.avatar_url} name={fullName} size={72} />
                {uploadingAvatar ? (
                  <View style={styles.photoLoading}>
                    <ActivityIndicator color={P.onBrand} />
                  </View>
                ) : null}
              </Pressable>

              <View style={styles.photoText}>
                <Text style={styles.photoHint}>
                  {isMaster
                    ? 'Это фото стоит на карточке в каталоге'
                    : 'Фото видят мастера в переписке и в заявке'}
                </Text>
                <View style={styles.photoActions}>
                  <Pressable
                    style={({ pressed }) => [styles.smallBtn, pressed && styles.smallBtnPressed]}
                    onPress={handlePickAvatar}
                    disabled={uploadingAvatar}
                  >
                    <Text style={styles.smallBtnText}>
                      {profile?.avatar_url ? 'Изменить фото' : 'Добавить фото'}
                    </Text>
                  </Pressable>
                  {profile?.avatar_url ? (
                    <Pressable onPress={handleRemoveAvatar} disabled={uploadingAvatar} hitSlop={6} style={webHit(6)}>
                      <Text style={styles.removeText}>Удалить</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Кто вы</Text>

              <FormSection icon={User} label="Имя">
                <FormInput
                  placeholder="Ваше имя"
                  value={fullName}
                  onChangeText={(t) => {
                    setFullName(t);
                    setSaved(false);
                  }}
                />
              </FormSection>

              <FormSection
                icon={MapPin}
                label="Город"
                hint={
                  isMaster ? 'Клиенты ищут мастеров по городу' : 'Мастера ищут заказы по своему городу'
                }
              >
                <CityPicker
                  value={city}
                  onChange={(c) => {
                    setCity(c);
                    setSaved(false);
                  }}
                />
              </FormSection>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Связь</Text>

              <FormSection
                icon={Phone}
                label="Телефон"
                hint={
                  isMaster
                    ? 'Виден клиенту, когда заказ уже в работе'
                    : 'Виден мастеру, когда заказ уже в работе'
                }
              >
                <FormInput
                  placeholder="+7 900 000-00-00"
                  keyboardType="phone-pad"
                  value={phone}
                  onChangeText={(t) => {
                    setPhone(t);
                    setSaved(false);
                  }}
                  returnKeyType="done"
                  onSubmitEditing={handleSave}
                />
              </FormSection>
            </View>
          </View>

          {preview}
        </View>

        {errorMsg || avatarError ? (
          <Text style={styles.errorMsg}>{errorMsg ?? avatarError}</Text>
        ) : null}

        {/* ——— действия ———
            Прижаты к низу области: пока правок нет, «Сохранить» приглушена и
            не нажимается — кнопка, которая ничего не делает, но выглядит
            рабочей, заставляет гадать, сохранилось ли */}
        <View style={styles.footer}>
          <ActionButton
            label="Сохранить"
            busyLabel="Сохранение…"
            onPress={handleSave}
            busy={saving}
            disabled={!dirty}
            disabledNote="Пока нечего сохранять — ничего не изменилось"
            style={styles.saveWrap}
          />

          {dirty ? (
            <Pressable
              style={({ pressed }) => [styles.cancelBtn, pressed && styles.smallBtnPressed]}
              onPress={reset}
            >
              <Text style={styles.cancelText}>Отмена</Text>
            </Pressable>
          ) : null}

          <Text style={styles.footerNote}>
            {dirty ? 'Изменения не сохранены' : saved ? 'Сохранено' : ''}
          </Text>
        </View>

        {cropper}
      </ScrollView>

      <ConfirmDialog
        visible={confirmLeave !== null}
        title="Уйти без сохранения?"
        message="Имя, город и телефон останутся прежними."
        confirmLabel="Уйти"
        cancelLabel="Остаться"
        destructive
        onConfirm={() => {
          const leave = confirmLeave;
          setConfirmLeave(null);
          leave?.();
        }}
        onCancel={() => setConfirmLeave(null)}
      />
    </>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  page: {
    width: '100%',
    maxWidth: FormWidth + Space.xl * 2,
    alignSelf: 'center',
    padding: Space.xl,
    paddingTop: Space.lg,
    paddingBottom: 48,
    backgroundColor: P.bg,
    // Растягиваем на высоту экрана, чтобы полоса действий держалась низа,
    // а не висела сразу под последним полем на пустой странице
    flexGrow: 1,
  },
  // В кабинете колонка прижата влево и шире: рядом помещается панель
  // «так вас видят», ради которой всё и затевалось
  pageWide: { maxWidth: 960, alignSelf: 'flex-start', paddingTop: 36, paddingHorizontal: 40 },

  head: { gap: Space.sm, marginBottom: Space.xl },
  title: { ...T.h1, fontSize: 28 },
  subtitle: { ...T.body, fontSize: 14, lineHeight: 21, color: P.muted, maxWidth: 640 },

  columns: { flexDirection: 'row', alignItems: 'flex-start', gap: 32 },
  columnsNarrow: { flexDirection: 'column', gap: Space.xl, alignItems: 'stretch' },
  form: { flex: 1, maxWidth: 560, gap: Space.md },

  // ——— карточки ———
  card: {
    gap: Space.sm,
    padding: 20,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
    backgroundColor: P.surface,
  },
  cardTitle: T.title,

  photoBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
    padding: 18,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
    backgroundColor: P.bg,
    marginBottom: Space.sm,
  },
  photoLoading: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.pill,
    backgroundColor: 'rgba(20, 18, 16, 0.35)',
  },
  photoText: { flex: 1, gap: Space.md },
  photoHint: { ...T.meta, fontSize: 13, lineHeight: 19.5, color: P.muted },
  photoActions: { flexDirection: 'row', alignItems: 'center', gap: Space.md },
  smallBtn: {
    height: 34,
    paddingHorizontal: Space.md + 2,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.sm + 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: P.surface,
  },
  smallBtnPressed: { backgroundColor: P.sand },
  smallBtnText: { ...T.meta, fontSize: 13, color: P.ink, fontFamily: FontFamily.semibold },
  removeText: { ...T.meta, fontSize: 13, color: P.muted },

  // ——— панель «так вас видят» ———
  preview: {
    width: 320,
    gap: Space.md + 2,
    padding: Space.lg + 4,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
    backgroundColor: P.sand,
  },
  // На телефоне панель идёт под формой и тянется по ширине: жёсткие 320
  // оставляли справа полосу пустоты шириной с палец
  previewNarrow: { width: '100%' },
  previewLabel: { ...T.label, color: P.faint },
  previewCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    padding: Space.lg,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.lg,
    backgroundColor: P.surface,
  },
  previewText: { flex: 1 },
  previewName: { ...T.body, fontSize: 15, fontFamily: FontFamily.semibold, color: P.ink },
  previewMeta: { ...T.meta, fontSize: 13 },
  previewHint: { ...T.meta, fontSize: 12.5, lineHeight: 20, color: P.muted },

  errorMsg: { ...T.meta, color: P.danger, marginTop: Space.lg },

  // ——— действия ———
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md + 2,
    marginTop: 'auto',
    paddingTop: Space.lg,
    borderTopWidth: 1,
    borderTopColor: P.line,
  },
  saveWrap: { flex: 1 },
  saveBtn: {
    height: ControlHeight,
    paddingHorizontal: 26,
    borderRadius: Radius.md,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: { opacity: 0.45 },
  saveText: { ...T.button, fontSize: 15, color: P.onBrand },
  cancelBtn: {
    height: ControlHeight,
    paddingHorizontal: Space.xl - 4,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: { ...T.button, fontSize: 15, color: P.ink },
  footerNote: { ...T.meta, flex: 1, fontSize: 13, textAlign: 'right' },
}));
