import { Stack, useRouter } from 'expo-router';
import { SearchX, Sparkles } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native';

import { InitialsAvatar } from '@/components/initials-avatar';
import { ChipGroup } from '@/components/chip-group';
import { CityPicker } from '@/components/city-picker';
import { DeadlinePicker } from '@/components/deadline-picker';
import { EmptyState } from '@/components/empty-state';
import { Rating } from '@/components/rating';
import { useScreenFrame } from '@/components/screen-width';
import { ThumbImage } from '@/components/thumb-image';
import { ControlHeight, FontFamily, FormWidth, Radius, Space } from '@/constants/design';
import { useAuth } from '@/features/auth/auth-context';
import { SERVICES } from '@/features/masters/constants';
import { findMasters, type Match, type MatchResult } from '@/features/masters/matching';
import { getMasters } from '@/features/masters/masters';
import { servicesLabel } from '@/features/masters/services';
import { makeStyles, useTheme } from '@/features/theme/theme';

/**
 * Подбор мастера по трём ответам.
 *
 * Каталог отвечает на вопрос «покажи всех», а у человека вопрос другой:
 * «кто сошьёт мне платье к 20-му и уложится в 15 тысяч». Срок в каталоге не
 * спросишь вовсе — мастер, который возьмётся только через месяц, выглядит в
 * списке так же, как свободный, и это выясняется в переписке, после того как
 * человек выбрал, написал и подождал ответа.
 *
 * Поэтому здесь сначала условия, потом короткий список. Пять мастеров, а не
 * сорок: выбор из сорока — это не выбор.
 */
export default function FindMasterScreen() {
  const styles = useStyles();
  const { P } = useTheme();
  useScreenFrame(styles.container);
  const router = useRouter();
  const { profile } = useAuth();

  const [service, setService] = useState<string[]>([]);
  // Город берём из профиля, но не перезаписываем его: человек может искать
  // в другом городе, не переезжая
  const [city, setCity] = useState(profile?.city ?? '');
  const [needBy, setNeedBy] = useState<Date | null>(null);
  const [budget, setBudget] = useState('');

  const [result, setResult] = useState<MatchResult | null>(null);
  const [searching, setSearching] = useState(false);

  const canSearch = service.length > 0;

  async function handleSearch() {
    if (!canSearch) return;
    setSearching(true);
    const all = await getMasters({ city: city.trim() || undefined });
    setResult(
      findMasters(all, {
        service: service[0],
        needBy: needBy ? isoOf(needBy) : null,
        budget: parseBudget(budget),
      }),
    );
    setSearching(false);
  }

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: 'Подобрать мастера' }} />

      <Text style={styles.lead}>
        Три ответа — и мы покажем тех, кто действительно свободен к вашему сроку.
      </Text>

      <Text style={styles.label}>Что нужно сшить</Text>
      <ChipGroup options={SERVICES} selected={service} onChange={setService} single limit={12} />

      <Text style={styles.label}>Город</Text>
      <CityPicker value={city} onChange={setCity} />

      <Text style={styles.label}>К какому числу</Text>
      <DeadlinePicker value={needBy} onChange={setNeedBy} />
      <Text style={styles.hint}>Можно не указывать — тогда покажем всех, кто берёт заказы.</Text>

      <Text style={styles.label}>Бюджет, ₽</Text>
      <TextInput
        style={styles.input}
        value={budget}
        onChangeText={setBudget}
        placeholder="Например, 15 000"
        placeholderTextColor={P.faint}
        keyboardType="numeric"
        returnKeyType="search"
        onSubmitEditing={handleSearch}
      />

      <Pressable
        style={({ pressed }) => [
          styles.searchBtn,
          pressed && styles.searchPressed,
          !canSearch && styles.disabled,
        ]}
        onPress={handleSearch}
        disabled={!canSearch || searching}
      >
        {searching ? (
          <ActivityIndicator color={P.onBrand} />
        ) : (
          <Text style={[styles.searchText, !canSearch && styles.disabledText]}>Подобрать</Text>
        )}
      </Pressable>
      {!canSearch ? <Text style={styles.hint}>Выберите, что нужно сшить.</Text> : null}

      {result ? (
        <Results result={result} onOpen={(id) => router.push({ pathname: '/(app)/client/master/[id]', params: { id } })} />
      ) : null}
    </ScrollView>
  );
}

function Results({ result, onOpen }: { result: MatchResult; onOpen: (id: string) => void }) {
  const styles = useStyles();

  if (result.matches.length === 0) {
    return (
      <View style={styles.results}>
        <EmptyState
          icon={SearchX}
          title="Никто не подошёл"
          hint={explainEmpty(result)}
        />
      </View>
    );
  }

  return (
    <View style={styles.results}>
      {/* Говорим, если условия пришлось подвинуть. Молча показать не тех,
          кого просили, — значит обмануть: человек решит, что все они
          укладываются в бюджет и срок */}
      {result.relaxed.length > 0 ? (
        <View style={styles.notice}>
          <Sparkles size={15} color={styles.noticeText.color as string} strokeWidth={1.8} />
          <Text style={styles.noticeText}>{explainRelaxed(result.relaxed)}</Text>
        </View>
      ) : null}

      <Text style={styles.resultsCount}>
        {result.matches.length === 1 ? 'Один мастер' : `${result.matches.length} мастера`} — по вашим
        условиям
      </Text>

      {result.matches.map((m) => (
        <MatchCard key={m.master.id} match={m} onPress={() => onOpen(m.master.id)} />
      ))}
    </View>
  );
}

function MatchCard({ match, onPress }: { match: Match; onPress: () => void }) {
  const styles = useStyles();
  const { master, reasons } = match;

  return (
    <Pressable
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
      onPress={onPress}
    >
      <View style={styles.cardTop}>
        {master.profiles?.avatar_url ? (
          <ThumbImage url={master.profiles.avatar_url} style={styles.avatar} />
        ) : (
          <InitialsAvatar name={master.profiles?.full_name} size={48} />
        )}
        <View style={styles.cardText}>
          <Text style={styles.name} numberOfLines={1}>
            {master.profiles?.full_name ?? 'Мастер'}
          </Text>
          <Text style={styles.spec} numberOfLines={1}>
            {servicesLabel(master)}
          </Text>
          <Rating value={master.rating} count={master.reviews_count} size={13} showCount={false} />
        </View>
        <Text style={styles.price}>
          {master.price_from !== null ? `от ${master.price_from.toLocaleString('ru-RU')} ₽` : 'Цена по запросу'}
        </Text>
      </View>

      {/* Доводы, а не характеристики: человек спрашивал «кто мне подойдёт»,
          и ответ должен быть в тех же словах, что вопрос */}
      {reasons.length > 0 ? (
        <View style={styles.reasons}>
          {reasons.map((r) => (
            <View key={r} style={styles.reason}>
              <Text style={styles.reasonText}>{r}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </Pressable>
  );
}

/** «Никого» без причины выглядит как поломка — объясняем, что помешало. */
function explainEmpty(result: MatchResult): string {
  const { missed } = result;
  if (missed.service > 0 && missed.deadline === 0 && missed.budget === 0) {
    return 'В этом городе никто не шьёт такие вещи. Попробуйте другой город или другой тип изделия.';
  }
  if (missed.deadline > 0) {
    return 'Все, кто шьёт такое, заняты на ближайшие недели. Попробуйте сдвинуть срок или выбрать другой город.';
  }
  if (missed.paused > 0) {
    return 'Подходящие мастера сейчас не принимают заявки. Загляните позже или посмотрите другой город.';
  }
  return 'Попробуйте изменить условия — другой город, срок или тип изделия.';
}

function explainRelaxed(relaxed: string[]): string {
  if (relaxed.includes('deadline')) {
    return 'К вашему сроку свободных не нашлось. Показываем тех, кто шьёт такое, — срок стоит обсудить в переписке.';
  }
  return 'В ваш бюджет никто не уложился. Показываем ближайших по цене — окончательную назовёт мастер.';
}

/** «15 000», «15000 руб» → 15000. Пусто и мусор — значит без ограничения. */
function parseBudget(raw: string): number | null {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return null;
  const n = Number(digits);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function isoOf(d: Date): string {
  const copy = new Date(d);
  copy.setHours(12, 0, 0, 0);
  return copy.toISOString().slice(0, 10);
}

const useStyles = makeStyles(({ P, T }) => ({
  container: {
    width: '100%',
    maxWidth: FormWidth + Space.xl * 2,
    alignSelf: 'center',
    padding: Space.xl,
    paddingBottom: 48,
    backgroundColor: P.bg,
    minHeight: '100%',
  },
  lead: { ...T.body, marginBottom: Space.sm },
  label: { ...T.label, marginTop: Space.xl, marginBottom: Space.sm },
  hint: { ...T.meta, fontSize: 12.5, marginTop: Space.sm },

  input: {
    height: ControlHeight,
    paddingHorizontal: Space.lg - 2,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    fontFamily: FontFamily.regular,
    // 16 — иначе Safari на iPhone увеличивает страницу при фокусе
    fontSize: 16,
    color: P.ink,
  },

  searchBtn: {
    marginTop: Space.xl,
    height: ControlHeight,
    borderRadius: Radius.md,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchPressed: { backgroundColor: P.brandPress },
  searchText: { ...T.button, color: P.onBrand },
  /**
   * Выключенное — заливкой линии и тихим текстом, а не прозрачностью.
   *
   * Полупрозрачная бордовая кнопка читается как «не дорисовалось», и по ней
   * жмут ещё раз. Серая заливка говорит «сюда пока нельзя» с одного взгляда.
   */
  disabled: { backgroundColor: P.line },
  disabledText: { color: P.faint },

  results: { marginTop: Space.xxl },
  resultsCount: { ...T.label, marginBottom: Space.md },
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.sm,
    padding: Space.md,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
    backgroundColor: P.bgSoft,
    marginBottom: Space.lg,
  },
  noticeText: { ...T.meta, flex: 1, lineHeight: 19, color: P.ink2 },

  card: {
    paddingVertical: Space.lg,
    borderTopWidth: 1,
    borderTopColor: P.line,
    gap: Space.md,
  },
  cardPressed: { backgroundColor: P.bgSoft },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: Space.md },
  avatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: P.lineSoft },
  avatarEmpty: { borderWidth: 1, borderColor: P.line },
  cardText: { flex: 1, gap: 3 },
  name: T.title,
  spec: { ...T.meta, fontSize: 12.5 },
  price: { ...T.price, fontSize: 14 },

  reasons: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.xs },
  // Довод — обводкой, а не заливкой: это факт, а не действие
  reason: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.pill,
    paddingHorizontal: Space.sm + 2,
    paddingVertical: 3,
  },
  reasonText: { ...T.meta, fontSize: 12, color: P.ink2 },
}));
