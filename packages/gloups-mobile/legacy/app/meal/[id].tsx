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
  useWindowDimensions,
  View,
} from "react-native";
import { useShallow } from "zustand/react/shallow";

import { AddFoodSheet } from "@/components/add-food-sheet";
import { BottomBar } from "@/components/bottom-bar";
import { Button } from "@/components/button";
import { CorrectionSheet } from "@/components/correction-sheet";
import { DishArt } from "@/components/dish-art";
import { Glass } from "@/components/glass";
import { Icon } from "@/components/icon";
import { MealPhoto } from "@/components/meal-photo";
import { MealResult } from "@/components/meal-result";
import { Tap } from "@/components/tap";
import { showToast } from "@/components/toast";
import { UndoRemove } from "@/components/undo-remove";
import { formatCalories } from "@/lib/format";
import { announceLogged } from "@/lib/logged";
import { useSheetTop } from "@/lib/sheet";
import { sendOrQueue } from "@/store/analysis";
import { todayKey, useDayStore } from "@/store/day";
import { useFavoritesStore } from "@/store/favorites";
import { useHistoryStore } from "@/store/history";
import { useMealStore } from "@/store/meal";
import { useTheme } from "@/theme/use-theme";

type MenuAction = "pin" | "again" | "correct" | "coach" | "delete" | "cancel";

const isToday = (date: Date) =>
  date.toDateString() === new Date().toDateString();

const HERO = 250;

const MealScreen = () => {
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
      addItems: state.addItems,
      answerCooking: state.answerCooking,
      confirmItem: state.confirmItem,
      correct: state.correct,
      detachItem: state.detachItem,
      load: state.load,
      meal: state.meal,
      remove: state.remove,
      removeItem: state.removeItem,
      reset: state.reset,
      resizeItem: state.resizeItem,
      setMealType: state.setMealType,
      setTime: state.setTime,
      status: state.status,
      swapItem: state.swapItem,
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
    if (id) {
      void load(id);
    }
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

      if (id) {
        void pin(id, itemId);
      }
    },
    [favorites, id, pin, unpin]
  );

  // Stable, so a row that did not change is not redrawn when another one does.
  const onSwap = useCallback(
    (itemId: string, name: string) => {
      void swapItem(itemId, name);
    },
    [swapItem]
  );

  const onConfirm = useCallback(
    (itemId: string) => {
      void confirmItem(itemId);
    },
    [confirmItem]
  );

  const onResize = useCallback(
    (itemId: string, quantity: number, unit?: string) => {
      void resizeItem(itemId, quantity, unit);
    },
    [resizeItem]
  );

  const onDetach = useCallback(
    (itemId: string) => {
      void detachItem(itemId);
    },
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
    (eatenAt: Date) => {
      void setTime(eatenAt);
    },
    [setTime]
  );

  const onMealType = useCallback(
    (type: MealType) => {
      void setMealType(type);
    },
    [setMealType]
  );

  const onCooking = useCallback(
    (fat: boolean) => {
      void answerCooking(fat);
    },
    [answerCooking]
  );

  const close = () => {
    reset();
    router.back();
    void loadDay(todayKey());
  };

  const repeat = async () => {
    if (meal === null || repeating) {
      return;
    }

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
    if (meal === null) {
      return;
    }

    // Kept whole: the screen closes first and clears the store, and the undo
    // rebuilds the meal from it.
    const gone = meal;

    // No restore on the server: the undo logs the same foods at the same
    // moment again, without the photo.
    const restore = async () => {
      const result = await sendOrQueue("/meals", {
        eatenAt: gone.eatenAt,
        items: gone.items,
        mealType: gone.mealType,
        title: gone.title,
      });

      if (result.status === "error") {
        showToast(t("logging.meal.restoreFailed"));
      }

      useDayStore.getState().invalidate();
      void loadDay(todayKey());
      void useHistoryStore.getState().load();
    };

    const removeThenOfferUndo = async () => {
      const done = await remove(gone.id);
      void loadDay(todayKey());

      if (!done) {
        Alert.alert(
          t("logging.meal.deleteFailedTitle"),
          t("logging.meal.deleteFailedBody")
        );

        return;
      }

      showToast(t("logging.meal.deleted"), {
        label: t("logging.logged.undo"),
        onPress: () => {
          void restore();
        },
      });
    };

    Alert.alert(t("logging.meal.deleteTitle"), t("logging.meal.deleteBody"), [
      { style: "cancel", text: t("common.cancel") },
      {
        onPress: () => {
          void Haptics.notificationAsync(
            Haptics.NotificationFeedbackType.Warning
          );
          // Close first: an alert that lingers while a request runs reads as a
          // button that did nothing.
          close();
          void removeThenOfferUndo();
        },
        style: "destructive",
        text: t("common.delete"),
      },
    ]);
  };

  /** The rare actions, behind "..."; deleting sits apart at the bottom. */
  const openMenu = () => {
    if (meal === null) {
      return;
    }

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
        cancelButtonIndex: options.length - 1,
        destructiveButtonIndex: options.length - 2,
        options,
      },
      (index) => {
        const picked = actions[index]?.id;

        if (picked === "pin") {
          togglePin();
        }

        if (picked === "again") {
          void repeat();
        }

        if (picked === "correct") {
          setCorrecting(true);
        }

        // The question is written, not sent: a question is spent only on send.
        if (picked === "coach") {
          router.navigate({
            params: {
              ask: t("logging.meal.coachQuestion", {
                calories: formatCalories(meal.totalKcal),
                title: meal.title,
              }),
            },
            pathname: "/coach",
          });
        }

        if (picked === "delete") {
          confirmDelete();
        }
      }
    );
  };

  if (status === "loading" || status === "idle") {
    return (
      <View
        style={{
          alignItems: "center",
          backgroundColor: theme.color.background,
          flex: 1,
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
          backgroundColor: theme.color.background,
          flex: 1,
          gap: 14,
          padding: theme.space.screen,
          paddingTop: 40,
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
    <View style={{ backgroundColor: theme.color.background, flex: 1 }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: correcting ? 28 : 24 }}
      >
        <View
          style={{
            alignItems: "center",
            backgroundColor: theme.color.surface,
            height: HERO,
            justifyContent: "center",
            overflow: "hidden",
          }}
        >
          <Tap
            disabled={!meal.hasPhoto}
            dim={false}
            onPress={() =>
              router.push({
                params: {
                  id: meal.id,
                  photos: meal.photos.map((photo) => photo.id).join(","),
                },
                pathname: "/photo/[id]",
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
                borderRadius: theme.radius.pill,
                bottom: 26 + theme.space.md,
                left: theme.space.screen,
                paddingHorizontal: 11,
                paddingVertical: 7,
                position: "absolute",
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
            backgroundColor: theme.color.background,
            borderTopLeftRadius: theme.radius.card,
            borderTopRightRadius: theme.radius.card,
            marginTop: -26,
            paddingTop: theme.space.md,
          }}
        >
          {status === "error" && (
            <View
              style={{
                backgroundColor: theme.color.card,
                borderRadius: theme.radius.tile,
                marginBottom: theme.space.sm,
                marginHorizontal: theme.space.screen,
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
          flexDirection: "row",
          justifyContent: "space-between",
          left: theme.space.screen,
          position: "absolute",
          right: theme.space.screen,
          top: sheetTop,
        }}
      >
        <Tap onPress={close} accessibilityLabel={t("common.close")}>
          <Glass
            interactive
            style={{
              alignItems: "center",
              borderRadius: 22,
              height: 44,
              justifyContent: "center",
              width: 44,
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
              alignItems: "center",
              borderRadius: 22,
              height: 44,
              justifyContent: "center",
              width: 44,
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
                if (!meal.items.some((item) => item.id === removed.id)) {
                  void add({ items: [line] });
                }
              }}
            />
          )}
          {!isToday(meal.eatenAt) && (
            <Button
              label={t(`logging.meal.repeat.${meal.mealType}`)}
              loading={repeating}
              onPress={() => {
                void repeat();
              }}
            />
          )}
        </BottomBar>
      )}

      <AddFoodSheet
        visible={adding}
        onClose={() => setAdding(false)}
        onPick={(line) => {
          void add({ items: [line] });
        }}
        onDescribe={(described) => {
          void add({ text: described });
        }}
      />
    </View>
  );
};

export default MealScreen;
