import type { FavoriteLine, MealItem, MealType } from "@gloups/contracts";
import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActionSheetIOS,
  ActivityIndicator,
  Alert,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { useShallow } from "zustand/react/shallow";

import { AddFoodSheet } from "@/components/AddFoodSheet";
import { BottomBar } from "@/components/BottomBar";
import { Button } from "@/components/Button";
import { CorrectionSheet } from "@/components/CorrectionSheet";
import { DishArt } from "@/components/DishArt";
import { Glass } from "@/components/Glass";
import { Icon } from "@/components/Icon";
import { MealPhoto } from "@/components/MealPhoto";
import { MealResult } from "@/components/MealResult";
import { Tap } from "@/components/Tap";
import { showToast } from "@/components/Toast";
import { UndoRemove } from "@/components/UndoRemove";
import { formatCalories } from "@/lib/format";
import { announceLogged } from "@/lib/logged";
import { useSheetTop } from "@/lib/sheet";
import { sendOrQueue } from "@/store/analysis";
import { useDayStore, todayKey } from "@/store/day";
import { useFavoritesStore } from "@/store/favorites";
import { useHistoryStore } from "@/store/history";
import { useMealStore } from "@/store/meal";
import { useTheme } from "@/theme/useTheme";

type MenuAction = "pin" | "again" | "correct" | "coach" | "delete" | "cancel";

const isToday = (date: Date) =>
  date.toDateString() === new Date().toDateString();

const HERO = 250;

export default function MealScreen() {
  const theme = useTheme();
  const { t } = useTranslation();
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
    }))
  );
  const loadDay = useDayStore((state) => state.load);
  const {
    favorites,
    load: loadFavorites,
    pin,
    unpin,
  } = useFavoritesStore(
    useShallow((state) => ({
      favorites: state.favorites,
      load: state.load,
      pin: state.pin,
      unpin: state.unpin,
    }))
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
    (favorite) => favorite.kind === "meal" && favorite.sourceMealId === id
  );
  const pinnedItems = useMemo(
    () =>
      new Set(
        favorites.flatMap((favorite) =>
          favorite.kind === "food" && favorite.sourceItemId !== null
            ? [favorite.sourceItemId]
            : []
        )
      ),
    [favorites]
  );

  const togglePin = useCallback(
    (itemId?: string) => {
      const already = favorites.find((favorite) =>
        itemId === undefined
          ? favorite.kind === "meal" && favorite.sourceMealId === id
          : favorite.kind === "food" && favorite.sourceItemId === itemId
      );
      if (already !== undefined) {
        void unpin(already.id);
        return;
      }
      if (id) void pin(id, itemId);
    },
    [favorites, id, pin, unpin]
  );

  // Stable, so a row that did not change is not redrawn when another one does.
  const onSwap = useCallback(
    (itemId: string, name: string) => void swapItem(itemId, name),
    [swapItem]
  );
  const onConfirm = useCallback(
    (itemId: string) => void confirmItem(itemId),
    [confirmItem]
  );
  const onResize = useCallback(
    (itemId: string, quantity: number, unit?: string) =>
      void resizeItem(itemId, quantity, unit),
    [resizeItem]
  );
  const onDetach = useCallback(
    (itemId: string) => void detachItem(itemId),
    [detachItem]
  );
  const onRemove = useCallback(
    (itemId: string) => {
      setRemoved(
        useMealStore
          .getState()
          .meal?.items.find((item) => item.id === itemId) ?? null
      );
      void removeItem(itemId);
    },
    [removeItem]
  );
  const onTime = useCallback(
    (eatenAt: Date) => void setTime(eatenAt),
    [setTime]
  );
  const onMealType = useCallback(
    (type: MealType) => void setMealType(type),
    [setMealType]
  );
  const onCooking = useCallback(
    (fat: boolean) => void answerCooking(fat),
    [answerCooking]
  );

  const close = () => {
    reset();
    router.back();
    void loadDay(todayKey());
  };

  const repeat = async () => {
    if (meal === null || repeating) return;
    setRepeating(true);
    const result = await sendOrQueue(`/meals/${meal.id}/repeat`, {
      mealType: meal.mealType,
    });
    setRepeating(false);
    if (result.status === "error") {
      Alert.alert(
        t("logging.meal.repeatFailedTitle"),
        t("logging.meal.repeatFailedBody")
      );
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

    Alert.alert(t("logging.meal.deleteTitle"), t("logging.meal.deleteBody"), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("common.delete"),
        style: "destructive",
        onPress: () => {
          void Haptics.notificationAsync(
            Haptics.NotificationFeedbackType.Warning
          );
          // Close first: an alert that lingers while a request runs reads as a
          // button that did nothing.
          close();
          void remove(gone.id).then((done) => {
            void loadDay(todayKey());
            if (!done) {
              Alert.alert(
                t("logging.meal.deleteFailedTitle"),
                t("logging.meal.deleteFailedBody")
              );
              return;
            }
            // No restore on the server: the undo logs the same foods at the same
            // moment again, without the photo.
            showToast(t("logging.meal.deleted"), {
              label: t("logging.logged.undo"),
              onPress: () =>
                void sendOrQueue("/meals", {
                  title: gone.title,
                  eatenAt: gone.eatenAt,
                  mealType: gone.mealType,
                  items: gone.items,
                }).then((result) => {
                  if (result.status === "error")
                    showToast(t("logging.meal.restoreFailed"));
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
    const actions: { id: MenuAction; label: string }[] = [
      {
        id: "pin",
        label:
          pinnedMeal === undefined
            ? t("logging.meal.menu.pin")
            : t("logging.meal.menu.unpin"),
      },
      ...(isToday(meal.eatenAt)
        ? [{ id: "again" as const, label: t("logging.meal.menu.again") }]
        : []),
      { id: "correct", label: t("logging.mealResult.correct") },
      { id: "coach", label: t("logging.meal.menu.coach") },
      { id: "delete", label: t("logging.meal.menu.delete") },
      { id: "cancel", label: t("common.cancel") },
    ];
    const options = actions.map((action) => action.label);
    ActionSheetIOS.showActionSheetWithOptions(
      {
        options,
        destructiveButtonIndex: options.length - 2,
        cancelButtonIndex: options.length - 1,
      },
      (index) => {
        const picked = actions[index]?.id;
        if (picked === "pin") togglePin();
        if (picked === "again") void repeat();
        if (picked === "correct") setCorrecting(true);
        // The question is written, not sent: a question is spent only on send.
        if (picked === "coach") {
          router.navigate({
            pathname: "/coach",
            params: {
              ask: t("logging.meal.coachQuestion", {
                title: meal.title,
                calories: formatCalories(meal.totalKcal),
              }),
            },
          });
        }
        if (picked === "delete") confirmDelete();
      }
    );
  };

  if (status === "loading" || status === "idle") {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: theme.color.background,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <ActivityIndicator color={theme.color.accent} />
      </View>
    );
  }

  if (meal === null) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: theme.color.background,
          padding: theme.space.screen,
          paddingTop: 40,
          gap: 14,
        }}
      >
        <Text style={[theme.text.heading, { color: theme.color.ink }]}>
          {status === "gone"
            ? t("logging.meal.gone")
            : t("logging.productScreen.errorTitle")}
        </Text>
        <Button
          label={t("logging.meal.backToJournal")}
          variant="secondary"
          onPress={close}
        />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.background }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: correcting ? 28 : 24 }}
      >
        <View
          style={{
            height: HERO,
            overflow: "hidden",
            justifyContent: "center",
            alignItems: "center",
            backgroundColor: theme.color.surface,
          }}
        >
          <Tap
            disabled={!meal.hasPhoto}
            dim={false}
            onPress={() =>
              router.push({
                pathname: "/photo/[id]",
                params: {
                  id: meal.id,
                  photos: meal.photos.map((photo) => photo.id).join(","),
                },
              })
            }
            accessibilityLabel={
              meal.photos.length > 1
                ? t("logging.meal.photosLabel", { count: meal.photos.length })
                : t("logging.productScreen.enlarge")
            }
          >
            {meal.hasPhoto ? (
              <MealPhoto
                mealId={meal.id}
                hasPhoto
                title={meal.title}
                mealType={meal.mealType}
                mealSource={meal.source}
                size={width}
                radius={0}
              />
            ) : (
              <DishArt
                title={meal.title}
                mealType={meal.mealType}
                size={HERO - 40}
                radius={0}
              />
            )}
          </Tap>
          {meal.photos.length > 1 && (
            <Glass
              style={{
                position: "absolute",
                left: theme.space.screen,
                bottom: 26 + theme.space.md,
                borderRadius: theme.radius.pill,
                paddingHorizontal: 11,
                paddingVertical: 7,
              }}
            >
              <Text style={[theme.text.meta, { color: theme.color.ink }]}>
                {t("logging.meal.photos", { count: meal.photos.length })}
              </Text>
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
          {status === "error" && (
            <View
              style={{
                marginHorizontal: theme.space.screen,
                marginBottom: theme.space.sm,
                backgroundColor: theme.color.card,
                borderRadius: theme.radius.tile,
                padding: 14,
              }}
            >
              <Text
                style={[
                  theme.text.caption,
                  { color: theme.color.inkOnSurface },
                ]}
              >
                {t("logging.meal.saveFailed")}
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

      <View
        pointerEvents="box-none"
        style={{
          position: "absolute",
          top: sheetTop,
          left: theme.space.screen,
          right: theme.space.screen,
          flexDirection: "row",
          justifyContent: "space-between",
        }}
      >
        <Tap onPress={close} accessibilityLabel={t("common.close")}>
          <Glass
            interactive
            style={{
              width: 44,
              height: 44,
              borderRadius: 22,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Icon
              name="close"
              size={17}
              weight="bold"
              color={theme.color.ink}
            />
          </Glass>
        </Tap>
        {/* The menu holds the sentence correction, so its wait shows on the button. */}
        <Tap
          onPress={openMenu}
          disabled={status === "saving"}
          dim={false}
          accessibilityLabel={t("logging.meal.more")}
          accessibilityState={{ busy: status === "saving" }}
        >
          <Glass
            interactive
            style={{
              width: 44,
              height: 44,
              borderRadius: 22,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {status === "saving" && !addingFood ? (
              <ActivityIndicator color={theme.color.inkSecondary} />
            ) : (
              <Icon
                name="more"
                size={18}
                weight="bold"
                color={theme.color.ink}
              />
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
                if (!meal.items.some((item) => item.id === removed.id))
                  void add({ items: [line] });
              }}
            />
          )}
          {!isToday(meal.eatenAt) && (
            <Button
              label={t(`logging.meal.repeat.${meal.mealType}`)}
              loading={repeating}
              onPress={() => void repeat()}
            />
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
