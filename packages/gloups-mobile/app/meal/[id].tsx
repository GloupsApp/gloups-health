import { Tap } from '@/components/Tap';
import Animated from 'react-native-reanimated';
import { Rise } from '@/components/Rise';
import { arrive, STAGGER_MS } from '@/theme/motion';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSheetTop } from '@/lib/sheet';
import { router, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useShallow } from 'zustand/react/shallow';
import { COUNTED_CONFIDENCE, type FavoriteLine, type MealItem } from '@gloups/contracts';
import { useTheme } from '@/theme/useTheme';
import { useMealStore } from '@/store/meal';
import { useDayStore, todayKey } from '@/store/day';
import { CorrectionSheet } from '@/components/CorrectionSheet';
import { MACROS } from '@/lib/macros';
import { MealItemRow } from '@/components/MealItemRow';
import { MealMoment } from '@/components/MealMoment';
import { MealChecks } from '@/components/MealChecks';
import { MealPhoto } from '@/components/MealPhoto';
import { DishArt } from '@/components/DishArt';
import { AddFoodSheet } from '@/components/AddFoodSheet';
import { useFavoritesStore } from '@/store/favorites';
import { Glass } from '@/components/Glass';
import { Icon } from '@/components/Icon';
import { Button } from '@/components/Button';
import { BottomBar } from '@/components/BottomBar';
import { UndoRemove } from '@/components/UndoRemove';
import { formatCalories, formatGrams, formatKcal } from '@/lib/format';
import { announceLogged } from '@/lib/logged';
import { sendOrQueue } from '@/store/analysis';
import { useHistoryStore } from '@/store/history';
import { showToast } from '@/components/Toast';

const HERO = 250;

export default function MealScreen() {
  const theme = useTheme();
  const sheetTop = useSheetTop();
  const { width } = useWindowDimensions();
  const { id } = useLocalSearchParams<{ id: string }>();
  const {
    status,
    meal,
    load,
    setMealType,
    correct,
    remove,
    swapItem,
    confirmItem,
    resizeItem,
    addItems,
    removeItem,
    detachItem,
    setTime,
    answerCooking,
    reset,
  } = useMealStore(
    useShallow((state) => ({
      status: state.status,
      meal: state.meal,
      load: state.load,
      setMealType: state.setMealType,
      correct: state.correct,
      remove: state.remove,
      swapItem: state.swapItem,
      confirmItem: state.confirmItem,
      resizeItem: state.resizeItem,
      addItems: state.addItems,
      removeItem: state.removeItem,
      detachItem: state.detachItem,
      setTime: state.setTime,
      answerCooking: state.answerCooking,
      reset: state.reset,
    })),
  );
  const loadDay = useDayStore((state) => state.load);
  const summary = useDayStore((state) => state.summary);
  const { favorites, load: loadFavorites, pin, unpin } = useFavoritesStore(
    useShallow((state) => ({ favorites: state.favorites, load: state.load, pin: state.pin, unpin: state.unpin })),
  );
  const [removed, setRemoved] = useState<MealItem | null>(null);
  const [correcting, setCorrecting] = useState(false);
  const [adding, setAdding] = useState(false);
  const [addingFood, setAddingFood] = useState(false);
  const [repeating, setRepeating] = useState(false);

  // The sheet closes on the tap, so the wait has to show on the plate itself.
  const add = async (input: { text: string } | { items: FavoriteLine[] }) => {
    setAddingFood(true);
    await addItems(input);
    setAddingFood(false);
  };

  useEffect(() => {
    if (id) void load(id);
  }, [id, load]);

  useEffect(() => {
    void loadFavorites();
  }, [loadFavorites]);

  /** The star is filled from what was pinned here, meal or single food. */
  const pinnedMeal = favorites.find(
    (favorite) => favorite.kind === 'meal' && favorite.sourceMealId === id,
  );
  const pinnedItem = (itemId: string) =>
    favorites.find((favorite) => favorite.kind === 'food' && favorite.sourceItemId === itemId);

  const togglePin = (itemId?: string) => {
    const already = itemId === undefined ? pinnedMeal : pinnedItem(itemId);
    if (already !== undefined) {
      void unpin(already.id);
      return;
    }
    if (id) void pin(id, itemId);
  };

  const close = () => {
    reset();
    router.back();
    void loadDay(todayKey());
  };

  const repeat = async () => {
    if (meal === null || repeating) return;
    setRepeating(true);
    const result = await sendOrQueue(`/meals/${meal.id}/repeat`, { mealType: meal.mealType });
    setRepeating(false);
    if (result.status === 'error') {
      Alert.alert("Ce repas n'est pas parti", 'Réessaie dans un instant.');
      return;
    }
    reset();
    router.back();
    announceLogged(result);
  };

  const confirmDelete = () => {
    if (meal === null) return;
    // Kept whole: the screen closes first and clears the store, and the undo
    // rebuilds the meal from it.
    const gone = meal;

    Alert.alert('Supprimer ce repas\u202f?', 'Il disparaîtra de ta journée.', [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Supprimer',
        style: 'destructive',
        onPress: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
          // Close first: an alert that lingers while a request runs reads as a
          // button that did nothing.
          close();
          void remove(gone.id).then((done) => {
            void loadDay(todayKey());
            if (!done) {
              Alert.alert('Le repas est toujours là', "La suppression n'a pas abouti.");
              return;
            }
            // No restore on the server: the undo logs the same foods at the same
            // moment again, without the photo.
            showToast('Repas supprimé', {
              label: 'Annuler',
              onPress: () =>
                void sendOrQueue('/meals', {
                  title: gone.title,
                  eatenAt: gone.eatenAt,
                  mealType: gone.mealType,
                  items: gone.items,
                }).then((result) => {
                  if (result.status === 'error') showToast("Le repas n'a pas pu revenir.");
                  useDayStore.getState().invalidate();
                  void loadDay(todayKey());
                  void useHistoryStore.getState().load();
                }),
            });
          });
        },
      },
    ]);
  };

  if (status === 'loading' || status === 'idle') {
    return (
      <View style={{ flex: 1, backgroundColor: theme.color.background, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={theme.color.accent} />
      </View>
    );
  }

  if (meal === null) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.color.background, padding: theme.space.screen, paddingTop: 40, gap: 14 }}>
        <Text style={[theme.text.heading, { color: theme.color.ink }]}>
          {status === 'gone' ? 'Ce repas a disparu' : "Ça n'a pas marché"}
        </Text>
        <Button label="Retour au journal" variant="secondary" onPress={close} />
      </View>
    );
  }

  const pending = meal.items.filter((item) => item.confidence < COUNTED_CONFIDENCE);
  const pendingKcal = pending.reduce((total, item) => total + item.kcal, 0);
  const grams = meal.items.reduce((total, item) => total + (item.grams ?? 0), 0);
  const allWeighed = meal.items.every((item) => item.grams !== null);
  const separator = { height: StyleSheet.hairlineWidth, marginLeft: theme.space.lg, backgroundColor: theme.color.line };
  const row = {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: theme.space.lg,
  } as const;

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.background }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: correcting ? 28 : 24 }}
      >
        <View style={{ height: HERO, overflow: 'hidden', justifyContent: 'center', alignItems: 'center', backgroundColor: theme.color.surface }}>
          <Tap
            disabled={!meal.hasPhoto}
            dim={false}
            onPress={() =>
              router.push({
                pathname: '/photo/[id]',
                params: { id: meal.id, photos: meal.photos.map((photo) => photo.id).join(',') },
              })
            }
            accessibilityLabel={meal.photos.length > 1 ? `Voir les ${meal.photos.length} photos` : 'Voir la photo en grand'}
          >
            {meal.hasPhoto ? (
              <MealPhoto mealId={meal.id} hasPhoto title={meal.title} mealType={meal.mealType} mealSource={meal.source} size={width} radius={0} />
            ) : (
              <DishArt title={meal.title} mealType={meal.mealType} size={HERO - 40} radius={0} />
            )}
          </Tap>
          <View style={{ position: 'absolute', left: theme.space.screen, right: theme.space.screen, bottom: 26 + theme.space.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <MealMoment
              meal={meal}
              floating
              onMealType={(type) => void setMealType(type)}
              onTime={(eatenAt) => void setTime(eatenAt)}
            />
            {meal.photos.length > 1 && (
              <Glass style={{ borderRadius: theme.radius.pill, paddingHorizontal: 11, paddingVertical: 7 }}>
                <Text style={[theme.text.meta, { color: theme.color.ink }]}>{`${meal.photos.length} photos`}</Text>
              </Glass>
            )}
          </View>
        </View>

        <View
          style={{
            marginTop: -26,
            backgroundColor: theme.color.background,
            borderTopLeftRadius: theme.radius.card,
            borderTopRightRadius: theme.radius.card,
            paddingHorizontal: theme.space.screen,
            paddingTop: theme.space.lg,
          }}
        >
          <Rise index={0}>
            <View style={{ paddingHorizontal: theme.space.xs, gap: 2 }}>
              <Text accessibilityRole="header" style={[theme.text.heading, { color: theme.color.ink }]}>
                {meal.title}
              </Text>
              {/* A barcode meal has declared values, so it says nothing; a range says "environ". */}
              <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>
                <Text style={[theme.text.figure, { fontSize: 24, color: theme.color.ink }]}>{formatKcal(meal.totalKcal)}</Text>
                {meal.kcalLow === meal.kcalHigh ? '\u00a0cal' : '\u00a0cal environ'}
                {/* A line counted in pieces weighs nothing anyone measured, so the plate is heavier than the total. */}
                {grams > 0 ? ` · ${allWeighed ? '' : 'environ '}${formatGrams(grams)}` : ''}
              </Text>
            </View>
          </Rise>

          {/* What is still unnamed is not in the total: the line saying so is the offer to settle it. */}
          {pending.length > 0 && (
            <View style={{ marginTop: theme.space.md, flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: theme.color.card, borderRadius: theme.radius.tile, paddingHorizontal: 13, paddingVertical: 10 }}>
              <View style={{ width: 8, height: 8, borderRadius: 999, backgroundColor: theme.color.accent }} />
              <Text style={[theme.text.caption, { flex: 1, color: theme.color.inkOnSurface }]}>
                {pending.length === 1
                  ? `Dont ${formatKcal(pendingKcal)}\u00a0cal à vérifier\u00a0: ${pending[0].name.toLowerCase()}`
                  : `Dont ${formatKcal(pendingKcal)}\u00a0cal à vérifier, sur ${pending.length} lignes`}
              </Text>
            </View>
          )}

          {status === 'error' && (
            <View style={{ marginTop: theme.space.md, backgroundColor: theme.color.card, borderRadius: theme.radius.tile, padding: 14 }}>
              <Text style={[theme.text.caption, { color: theme.color.inkOnSurface }]}>
                La dernière modification n&apos;a pas abouti, rien n&apos;a changé.
              </Text>
            </View>
          )}

          {correcting ? (
            <View style={{ marginHorizontal: -theme.space.screen }}>
              <CorrectionSheet
                onSubmit={(text) => {
                  setCorrecting(false);
                  void correct(text);
                }}
                onCancel={() => setCorrecting(false)}
              />
            </View>
          ) : (
            <>
              <MealChecks meal={meal} onCooking={(fat) => void answerCooking(fat)} />

              <Animated.View
                entering={arrive(STAGGER_MS)}
                style={{ marginTop: theme.space.md, flexDirection: 'row', gap: theme.space.md, backgroundColor: theme.color.card, borderRadius: theme.radius.card, paddingHorizontal: theme.space.lg, paddingVertical: 14 }}
              >
                {MACROS.map((macro) => {
                  const amount = meal[`${macro.key}G`];
                  const target = summary?.[macro.key].targetG ?? 0;
                  return (
                    <View key={macro.key} accessible accessibilityLabel={`${macro.label}, ${Math.round(amount)}\u00a0g`} style={{ flex: 1, gap: 2 }}>
                      <Text numberOfLines={1} style={[theme.text.caption, { fontSize: 12, color: theme.color.inkSecondary }]}>
                        {macro.label}
                      </Text>
                      <Text style={[theme.text.label, { ...theme.font.bodyHeavy, color: theme.color.ink }]}>{formatGrams(amount)}</Text>
                      {/* The meal's share of the day's target for this macro. */}
                      {target > 0 && (
                        <View style={{ height: 4, borderRadius: 2, marginTop: 4, backgroundColor: theme.color.track, overflow: 'hidden' }}>
                          <View style={{ width: `${Math.min(1, amount / target) * 100}%`, height: '100%', borderRadius: 2, backgroundColor: theme.color[macro.key] }} />
                        </View>
                      )}
                    </View>
                  );
                })}
              </Animated.View>

              <Animated.View entering={arrive(2 * STAGGER_MS)} style={{ marginTop: theme.space.md, paddingLeft: theme.space.lg, backgroundColor: theme.color.card, borderRadius: theme.radius.card, overflow: 'hidden' }}>
                {meal.items.map((item, index) => (
                    <MealItemRow
                      key={item.id}
                      item={item}
                      divider={index > 0}
                      onSwap={(itemId, name) => void swapItem(itemId, name)}
                      onConfirm={(itemId) => void confirmItem(itemId)}
                      onResize={(itemId, quantity, unit) => void resizeItem(itemId, quantity, unit)}
                      onRemove={
                        meal.items.length > 1
                          ? (itemId) => {
                              setRemoved(item);
                              void removeItem(itemId);
                            }
                          : undefined
                      }
                      onDetach={meal.items.length > 1 ? (itemId) => void detachItem(itemId) : undefined}
                      onPin={(itemId) => togglePin(itemId)}
                      pinned={pinnedItem(item.id) !== undefined}
                    />
                ))}
                <Tap
                  onPress={() => setAdding(true)}
                  disabled={addingFood}
                  dim={false}
                  accessibilityLabel="Ajouter un aliment"
                  accessibilityState={{ busy: addingFood }}
                  style={[row, { paddingLeft: 0, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.color.line }]}
                >
                  {addingFood ? (
                    <ActivityIndicator color={theme.color.accentText} />
                  ) : (
                    <Icon name="plus" size={15} weight="bold" color={theme.color.accentText} />
                  )}
                  <Text style={[theme.text.body, { color: theme.color.accentText }]}>Ajouter un aliment</Text>
                </Tap>
              </Animated.View>

              {removed !== null && (
                <View style={{ marginTop: theme.space.sm }}>
                  <UndoRemove
                    key={removed.id}
                    line={removed}
                    onExpire={() => setRemoved(null)}
                    onUndo={(line) => {
                      setRemoved(null);
                      // A removal that failed left the line where it was.
                      if (!meal.items.some((item) => item.id === removed.id)) void add({ items: [line] });
                    }}
                  />
                </View>
              )}

              {/*
                A sentence rewrites the whole meal, which is why it is a row and
                not the screen's button: a wrong portion is a stepper away, and
                only what no edit can express needs the model.
              */}
              <Animated.View entering={arrive(3 * STAGGER_MS)} style={{ marginTop: theme.space.md, backgroundColor: theme.color.card, borderRadius: theme.radius.card, overflow: 'hidden' }}>
                <Tap onPress={() => setCorrecting(true)} disabled={status === 'saving'} dim={false} accessibilityState={{ busy: status === 'saving' }} style={row}>
                  <Text style={[theme.text.body, { flex: 1, color: theme.color.accentText }]}>Corriger</Text>
                  {status === 'saving' && !addingFood ? (
                    <ActivityIndicator color={theme.color.inkSecondary} />
                  ) : (
                    <Icon name="chevron" size={14} weight="bold" color={theme.color.inkTertiary} />
                  )}
                </Tap>
                <View style={separator} />
                {/* Opens the coach with the question written, not sent: a question is spent only on send. */}
                <Tap
                  onPress={() =>
                    router.navigate({
                      pathname: '/coach',
                      params: { ask: `Qu'est-ce que tu penses de mon repas «\u00a0${meal.title}\u00a0», ${formatCalories(meal.totalKcal)}, pour ma journée\u202f?` },
                    })
                  }
                  dim={false}
                  accessibilityLabel="Demander au coach"
                  style={row}
                >
                  <Text style={[theme.text.body, { flex: 1, color: theme.color.accentText }]}>Demander au coach</Text>
                  <Icon name="chevron" size={14} weight="bold" color={theme.color.inkTertiary} />
                </Tap>
              </Animated.View>
            </>
          )}
        </View>
      </ScrollView>

      <View pointerEvents="box-none" style={{ position: 'absolute', top: sheetTop, left: theme.space.screen, right: theme.space.screen, flexDirection: 'row', justifyContent: 'space-between' }}>
        <Tap onPress={close} accessibilityLabel="Fermer">
          <Glass interactive style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="close" size={17} weight="bold" color={theme.color.ink} />
          </Glass>
        </Tap>
        <Glass interactive style={{ height: 44, borderRadius: 22, flexDirection: 'row', paddingHorizontal: 2 }}>
          <Tap
            onPress={() => togglePin()}
            accessibilityLabel={pinnedMeal === undefined ? 'Garder ce repas en favori' : 'Retirer ce repas des favoris'}
            accessibilityState={{ selected: pinnedMeal !== undefined }}
            style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
          >
            <Icon
              name="star"
              size={18}
              fill={pinnedMeal === undefined ? 'none' : theme.color.accent}
              color={pinnedMeal === undefined ? theme.color.ink : theme.color.accent}
            />
          </Tap>
          <Tap onPress={confirmDelete} accessibilityLabel="Supprimer" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="trash" size={18} color={theme.color.danger} />
          </Tap>
        </Glass>
      </View>

      {!correcting && (
        <BottomBar>
          <Button
            label={meal.eatenAt.toDateString() === new Date().toDateString() ? 'Refaire ce repas' : "Remettre aujourd'hui"}
            variant="secondary"
            loading={repeating}
            onPress={() => void repeat()}
          />
        </BottomBar>
      )}

      <AddFoodSheet
        visible={adding}
        onClose={() => setAdding(false)}
        onPick={(line) => void add({ items: [line] })}
        onDescribe={(described) => void add({ text: described })}
      />
    </View>
  );
}
