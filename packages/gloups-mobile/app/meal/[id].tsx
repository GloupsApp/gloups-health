import { Tap } from '@/components/Tap';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActionSheetIOS, ActivityIndicator, Alert, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { useSheetTop } from '@/lib/sheet';
import { router, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useShallow } from 'zustand/react/shallow';
import type { FavoriteLine, MealItem, MealType } from '@gloups/contracts';
import { useTheme } from '@/theme/useTheme';
import { useMealStore } from '@/store/meal';
import { useDayStore, todayKey } from '@/store/day';
import { CorrectionSheet } from '@/components/CorrectionSheet';
import { MealResult } from '@/components/MealResult';
import { MealPhoto } from '@/components/MealPhoto';
import { DishArt } from '@/components/DishArt';
import { AddFoodSheet } from '@/components/AddFoodSheet';
import { useFavoritesStore } from '@/store/favorites';
import { Glass } from '@/components/Glass';
import { Icon } from '@/components/Icon';
import { Button } from '@/components/Button';
import { BottomBar } from '@/components/BottomBar';
import { UndoRemove } from '@/components/UndoRemove';
import { formatCalories } from '@/lib/format';
import { announceLogged } from '@/lib/logged';
import { sendOrQueue } from '@/store/analysis';
import { useHistoryStore } from '@/store/history';
import { showToast } from '@/components/Toast';

/** The repeat keeps the meal's moment, so the button says which one it lands in. */
const ADD_TO: Record<MealType, string> = {
  breakfast: 'au petit-déjeuner',
  lunch: 'au déjeuner',
  dinner: 'au dîner',
  snack: 'à la collation',
};

const isToday = (date: Date) => date.toDateString() === new Date().toDateString();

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

  /** What was pinned here, meal or single food. */
  const pinnedMeal = favorites.find(
    (favorite) => favorite.kind === 'meal' && favorite.sourceMealId === id,
  );
  const pinnedItems = useMemo(
    () => new Set(favorites.flatMap((favorite) => (favorite.kind === 'food' && favorite.sourceItemId !== null ? [favorite.sourceItemId] : []))),
    [favorites],
  );

  const togglePin = useCallback(
    (itemId?: string) => {
      const already = favorites.find((favorite) =>
        itemId === undefined
          ? favorite.kind === 'meal' && favorite.sourceMealId === id
          : favorite.kind === 'food' && favorite.sourceItemId === itemId,
      );
      if (already !== undefined) {
        void unpin(already.id);
        return;
      }
      if (id) void pin(id, itemId);
    },
    [favorites, id, pin, unpin],
  );

  // Stable, so a row that did not change is not redrawn when another one does.
  const onSwap = useCallback((itemId: string, name: string) => void swapItem(itemId, name), [swapItem]);
  const onConfirm = useCallback((itemId: string) => void confirmItem(itemId), [confirmItem]);
  const onResize = useCallback((itemId: string, quantity: number, unit?: string) => void resizeItem(itemId, quantity, unit), [resizeItem]);
  const onDetach = useCallback((itemId: string) => void detachItem(itemId), [detachItem]);
  const onRemove = useCallback(
    (itemId: string) => {
      setRemoved(useMealStore.getState().meal?.items.find((item) => item.id === itemId) ?? null);
      void removeItem(itemId);
    },
    [removeItem],
  );
  const onTime = useCallback((eatenAt: Date) => void setTime(eatenAt), [setTime]);
  const onMealType = useCallback((type: MealType) => void setMealType(type), [setMealType]);
  const onCooking = useCallback((fat: boolean) => void answerCooking(fat), [answerCooking]);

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

  /** The rare actions, behind "..."; deleting sits apart at the bottom. */
  const openMenu = () => {
    if (meal === null) return;
    const again = isToday(meal.eatenAt) ? ['Noter une deuxième fois'] : [];
    const options = [
      pinnedMeal === undefined ? 'Garder en favori' : 'Retirer des favoris',
      ...again,
      'Corriger en une phrase',
      'Demander au coach',
      'Supprimer le repas',
      'Annuler',
    ];
    ActionSheetIOS.showActionSheetWithOptions(
      { options, destructiveButtonIndex: options.length - 2, cancelButtonIndex: options.length - 1 },
      (index) => {
        const picked = options[index];
        if (picked === options[0]) togglePin();
        if (picked === 'Noter une deuxième fois') void repeat();
        if (picked === 'Corriger en une phrase') setCorrecting(true);
        // The question is written, not sent: a question is spent only on send.
        if (picked === 'Demander au coach') {
          router.navigate({
            pathname: '/coach',
            params: { ask: `Qu'est-ce que tu penses de mon repas «\u00a0${meal.title}\u00a0», ${formatCalories(meal.totalKcal)}, pour ma journée\u202f?` },
          });
        }
        if (picked === 'Supprimer le repas') confirmDelete();
      },
    );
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

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.background }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: correcting ? 28 : 24 }}>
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
          {meal.photos.length > 1 && (
            <Glass style={{ position: 'absolute', left: theme.space.screen, bottom: 26 + theme.space.md, borderRadius: theme.radius.pill, paddingHorizontal: 11, paddingVertical: 7 }}>
              <Text style={[theme.text.meta, { color: theme.color.ink }]}>{`${meal.photos.length} photos`}</Text>
            </Glass>
          )}
        </View>

        <View
          style={{
            marginTop: -26,
            backgroundColor: theme.color.background,
            borderTopLeftRadius: theme.radius.card,
            borderTopRightRadius: theme.radius.card,
            paddingTop: theme.space.md,
          }}
        >
          {status === 'error' && (
            <View style={{ marginHorizontal: theme.space.screen, marginBottom: theme.space.sm, backgroundColor: theme.color.card, borderRadius: theme.radius.tile, padding: 14 }}>
              <Text style={[theme.text.caption, { color: theme.color.inkOnSurface }]}>
                La dernière modification n&apos;a pas abouti, rien n&apos;a changé.
              </Text>
            </View>
          )}

          {correcting ? (
            <CorrectionSheet
              onSubmit={(text) => {
                setCorrecting(false);
                void correct(text);
              }}
              onCancel={() => setCorrecting(false)}
            />
          ) : (
            <MealResult
              meal={meal}
              thumbnail={false}
              onTime={onTime}
              onMealType={onMealType}
              onCooking={onCooking}
              onSwap={onSwap}
              onConfirm={onConfirm}
              onResize={onResize}
              onRemove={onRemove}
              onDetach={onDetach}
              onPin={togglePin}
              pinned={pinnedItems}
              onAdd={() => setAdding(true)}
              adding={addingFood}
            />
          )}
        </View>
      </ScrollView>

      <View pointerEvents="box-none" style={{ position: 'absolute', top: sheetTop, left: theme.space.screen, right: theme.space.screen, flexDirection: 'row', justifyContent: 'space-between' }}>
        <Tap onPress={close} accessibilityLabel="Fermer">
          <Glass interactive style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="close" size={17} weight="bold" color={theme.color.ink} />
          </Glass>
        </Tap>
        {/* The menu holds the sentence correction, so its wait shows on the button. */}
        <Tap
          onPress={openMenu}
          disabled={status === 'saving'}
          dim={false}
          accessibilityLabel="Plus d'actions"
          accessibilityState={{ busy: status === 'saving' }}
        >
          <Glass interactive style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' }}>
            {status === 'saving' && !addingFood ? (
              <ActivityIndicator color={theme.color.inkSecondary} />
            ) : (
              <Icon name="more" size={18} weight="bold" color={theme.color.ink} />
            )}
          </Glass>
        </Tap>
      </View>

      {/* Today's meal has no call to repeat it: a second helping is rare, and lives in the menu. */}
      {!correcting && (!isToday(meal.eatenAt) || removed !== null) && (
        <BottomBar>
          {removed !== null && (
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
          )}
          {!isToday(meal.eatenAt) && (
            <Button label={`Ajouter ${ADD_TO[meal.mealType]} d'aujourd'hui`} loading={repeating} onPress={() => void repeat()} />
          )}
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
