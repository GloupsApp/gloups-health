import { Tap } from '@/components/Tap';
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Image, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { useShallow } from 'zustand/react/shallow';
import { useTheme } from '@/theme/useTheme';
import { useMealSearchStore, groupByDay, type DayGroup } from '@/store/history';
import { MealCard, ROW_INSET } from '@/components/MealCard';
import { Icon } from '@/components/Icon';
import { Button } from '@/components/Button';
import { Eyebrow } from '@/components/Eyebrow';
import { Glass } from '@/components/Glass';
import { DayTotal } from '@/components/DayTotal';
import { SearchField } from '@/components/SearchField';
import { useProductSearchStore } from '@/store/productSearch';
import { bandColor, productImage } from '@/lib/product';
import { formatKcal } from '@/lib/format';
import { todayKey } from '@/store/day';

const openMeal = (id: string) => router.push({ pathname: '/meal/[id]', params: { id } });

export default function HistoryScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { status, meals, objectives, nextBefore, loadingMore } = useMealSearchStore(
    useShallow((state) => ({
      status: state.status,
      meals: state.meals,
      objectives: state.objectives,
      nextBefore: state.nextBefore,
      loadingMore: state.loadingMore,
    })),
  );
  const products = useProductSearchStore((state) => state.products);
  const [query, setQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await useMealSearchStore.getState().load(query);
    setRefreshing(false);
  }, [query]);

  // Two characters is where a search starts meaning something; below that the
  // whole journal comes back, which is the right answer to an empty box.
  useEffect(() => {
    void useMealSearchStore.getState().load(query);
    if (query.length >= 2) void useProductSearchStore.getState().search(query);
    else useProductSearchStore.getState().reset();
  }, [query]);

  const groups = useMemo(() => groupByDay(meals), [meals]);

  // One grouped section per day, its total on the right of the header.
  const renderGroup = useCallback(
    ({ item }: { item: DayGroup }) => {
      const line = { marginLeft: ROW_INSET, height: StyleSheet.hairlineWidth, backgroundColor: theme.color.line };
      const heading = (
        <>
          <View style={{ flex: 1 }}>
            <Eyebrow>{item.label}</Eyebrow>
          </View>
          <DayTotal total={item.totalKcal} objective={objectives[item.date]} />
        </>
      );

      return (
        <View style={{ marginBottom: theme.space.xl }}>
          {item.date === todayKey() ? (
            <View style={{ minHeight: 44, paddingHorizontal: theme.space.lg, flexDirection: 'row', alignItems: 'center', gap: theme.space.sm }}>
              {heading}
            </View>
          ) : (
            <Tap
              onPress={() => router.push({ pathname: '/day/[date]', params: { date: item.date } })}
              accessibilityLabel={`${item.label}, ${formatKcal(item.totalKcal)} calories${objectives[item.date] === undefined ? '' : ` sur ${formatKcal(objectives[item.date])}`}`}
              accessibilityHint="Ouvre cette journée"
              style={{ minHeight: 44, paddingLeft: theme.space.lg, paddingRight: theme.space.sm, flexDirection: 'row', alignItems: 'center', gap: theme.space.sm }}
            >
              {heading}
              <Icon name="chevron" size={13} weight="bold" color={theme.color.inkTertiary} />
            </Tap>
          )}
          <View style={{ borderRadius: theme.radius.card, overflow: 'hidden', backgroundColor: theme.color.card }}>
            {item.meals.map((meal, index) => (
              <Fragment key={meal.id}>
                {index > 0 && <View style={line} />}
                <MealCard meal={meal} onOpen={openMeal} />
              </Fragment>
            ))}
          </View>
        </View>
      );
    },
    [theme, objectives],
  );

  const productHeader = useMemo(() => {
    if (products.length === 0) return null;

    return (
      <View style={{ marginBottom: theme.space.xl }}>
        <View style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: theme.space.lg }}>
          <Eyebrow>Produits</Eyebrow>
        </View>
        <View style={{ borderRadius: theme.radius.card, overflow: 'hidden', backgroundColor: theme.color.card }}>
          {products.slice(0, 4).map((product, index) => (
            <Fragment key={product.barcode}>
              {index > 0 && <View style={{ marginLeft: ROW_INSET, height: StyleSheet.hairlineWidth, backgroundColor: theme.color.line }} />}
              <Tap
                onPress={() => router.push({ pathname: '/product', params: { barcode: product.barcode } })}
                accessibilityLabel={`Voir ${product.name}`}
                style={{ minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingLeft: theme.space.lg, paddingRight: theme.space.md }}
              >
                {productImage(product) === null ? (
                  <View style={{ width: 44, height: 44, borderRadius: 10, backgroundColor: theme.color.surface }} />
                ) : (
                  <Image
                    source={{ uri: productImage(product) as string }}
                    resizeMode="contain"
                    style={{ width: 44, height: 44, borderRadius: 10, backgroundColor: '#FFFFFF' }}
                  />
                )}
                <View style={{ flex: 1, gap: 1 }}>
                  <Text numberOfLines={2} style={[theme.text.bodyStrong, { color: theme.color.ink }]}>
                    {product.name}
                  </Text>
                  <Text numberOfLines={1} style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
                    {`${product.brand === null ? '' : `${product.brand} · `}${formatKcal(product.kcalPer100)}\u00a0cal pour 100\u00a0g`}
                  </Text>
                </View>
                {product.score !== null && (
                  <View style={{ minWidth: 32, height: 32, paddingHorizontal: 6, borderRadius: 16, backgroundColor: bandColor(product.score.band, theme), alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={[theme.text.meta, { color: '#FFFFFF' }]}>{product.score.value}</Text>
                  </View>
                )}
                <Icon name="chevron" size={13} weight="bold" color={theme.color.inkTertiary} />
              </Tap>
            </Fragment>
          ))}
        </View>
      </View>
    );
  }, [products, theme]);

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.background }}>
      <View style={{ paddingTop: insets.top + theme.space.xs, paddingHorizontal: theme.space.screen }}>
        <Tap onPress={() => router.back()} accessibilityLabel="Retour" style={{ alignSelf: 'flex-start' }}>
          <Glass
            interactive
            fallback={theme.color.card}
            style={{ height: 44, borderRadius: 22, flexDirection: 'row', alignItems: 'center', gap: 2, paddingLeft: 10, paddingRight: 16 }}
          >
            <Icon name="back" size={17} weight="bold" color={theme.color.ink} />
            <Text style={[theme.text.body, { color: theme.color.ink }]}>Retour</Text>
          </Glass>
        </Tap>
      </View>
      <View style={{ paddingHorizontal: theme.space.screen, paddingTop: theme.space.sm, paddingBottom: theme.space.sm, gap: theme.space.sm }}>
        <Text accessibilityRole="header" style={[theme.text.title, { color: theme.color.ink }]}>
          Journal
        </Text>
        <SearchField placeholder="Chercher dans ton journal" onSearch={setQuery} autoFocus />
      </View>

      {status === 'loading' || status === 'idle' ? (
        <View style={{ paddingTop: 40, alignItems: 'center' }}>
          <ActivityIndicator color={theme.color.accent} />
        </View>
      ) : groups.length === 0 && products.length === 0 ? (
        <View style={{ paddingHorizontal: theme.space.xxl, paddingTop: 40, gap: theme.space.xs, alignItems: 'center' }}>
          <Icon name="search" size={34} color={theme.color.inkSecondary} />
          <Text style={{ marginTop: theme.space.sm, ...theme.font.displayHeavy, fontSize: 20, lineHeight: 25, textAlign: 'center', color: theme.color.ink }}>
            {query === '' ? 'Rien encore' : 'Rien de trouvé'}
          </Text>
          <Text style={[theme.text.body, { fontSize: 15, lineHeight: 20, textAlign: 'center', color: theme.color.inkSecondary }]}>
            {query === ''
              ? "Tape le nom d'un repas, d'un aliment ou d'un produit."
              : `Ni repas ni produit ne parle de «\u00a0${query}\u00a0».`}
          </Text>
        </View>
      ) : (
        <FlatList
          data={groups}
          keyExtractor={(group) => group.date}
          renderItem={renderGroup}
          ListHeaderComponent={productHeader ?? undefined}
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingHorizontal: theme.space.screen, paddingTop: theme.space.xs, paddingBottom: insets.bottom + theme.space.xl }}
          onEndReached={() => void useMealSearchStore.getState().loadMore()}
          onEndReachedThreshold={0.4}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={theme.color.accent} />
          }
          ListFooterComponent={
            loadingMore ? (
              <ActivityIndicator color={theme.color.accent} style={{ marginBottom: 20 }} />
            ) : nextBefore === null && groups.length > 2 ? (
              <Text style={[theme.text.caption, { textAlign: 'center', color: theme.color.inkSecondary, marginBottom: 20 }]}>
                C&apos;est tout ton journal.
              </Text>
            ) : undefined
          }
        />
      )}

      {status === 'offline' && (
        <View style={{ marginHorizontal: theme.space.screen, marginBottom: insets.bottom + theme.space.md, flexDirection: 'row', alignItems: 'center', gap: theme.space.md, backgroundColor: theme.color.card, borderRadius: theme.radius.card, padding: theme.space.lg }}>
          <Icon name="offline" size={20} color={theme.color.inkSecondary} />
          <Text style={[theme.text.caption, { flex: 1, color: theme.color.inkSecondary }]}>
            Pas de réseau. Ton journal est sur le serveur, il revient avec la connexion.
          </Text>
        </View>
      )}

      {status === 'error' && (
        <View style={{ paddingHorizontal: theme.space.screen, paddingBottom: insets.bottom + theme.space.md }}>
          <Button label="Réessayer" variant="secondary" onPress={() => void useMealSearchStore.getState().load(query)} />
        </View>
      )}
    </View>
  );
}
