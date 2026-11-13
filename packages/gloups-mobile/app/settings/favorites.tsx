import { formatQuantity } from "@gloups/contracts";
import type { Favorite } from "@gloups/contracts";
import { router } from "expo-router";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, ScrollView, StyleSheet, Text, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import ReanimatedSwipeable from "react-native-gesture-handler/ReanimatedSwipeable";

import { Button } from "@/components/button";
import { DishArt } from "@/components/dish-art";
import { Eyebrow } from "@/components/eyebrow";
import { FavoriteEditor } from "@/components/favorite-editor";
import { GloupMark } from "@/components/gloup-mark";
import { Icon } from "@/components/icon";
import { SheetHeader } from "@/components/sheet-header";
import { Tap } from "@/components/tap";
import { useLanguageStore } from "@/i18n";
import { formatKcal } from "@/lib/format";
import { announceLogged } from "@/lib/logged";
import { MACROS } from "@/lib/macros";
import { useFavoritesStore } from "@/store/favorites";
import { useHabitsStore } from "@/store/habits";
import { useTheme } from "@/theme/use-theme";

/**
 * A grouped row that opens in place, as a meal folds its figures away: four
 * figures on every row is four figures nobody reads. Swiping left offers
 * Retoucher and Retirer, as the open row does.
 */
const FavoriteRow = memo(
  ({
    favorite,
    detail,
    first,
    onEdit,
    onRemove,
    onLog,
  }: {
    favorite: Favorite;
    detail: string;
    first: boolean;
    onEdit: (favorite: Favorite) => void;
    onRemove: (favorite: Favorite) => void;
    onLog: (favorite: Favorite) => void;
  }) => {
    const theme = useTheme();
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const meal = favorite.kind === "meal";
    const rowActions = useMemo(
      () => [
        { name: "edit", label: t("account.favorites.edit") },
        { name: "remove", label: t("account.favorites.remove") },
      ],
      [t]
    );

    return (
      <ReanimatedSwipeable
        friction={2}
        rightThreshold={40}
        overshootRight={false}
        renderRightActions={(_progress, _translation, swipeable) => (
          <View style={{ flexDirection: "row" }}>
            <Tap
              onPress={() => {
                swipeable.close();
                onEdit(favorite);
              }}
              accessibilityLabel={t("account.favorites.editName", {
                title: favorite.title,
              })}
              style={{
                minWidth: 92,
                paddingHorizontal: theme.space.md,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: theme.color.surface,
              }}
            >
              <Text
                style={[theme.text.meta, { color: theme.color.inkOnSurface }]}
              >
                {t("account.favorites.edit")}
              </Text>
            </Tap>
            <Tap
              onPress={() => {
                swipeable.close();
                onRemove(favorite);
              }}
              accessibilityLabel={t("account.favorites.removeName", {
                title: favorite.title,
              })}
              style={{
                minWidth: 92,
                paddingHorizontal: theme.space.md,
                flexDirection: "row",
                gap: theme.space.xs,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: theme.color.danger,
              }}
            >
              <Icon name="trash" size={15} color={theme.color.onPrimary} />
              <Text style={[theme.text.meta, { color: theme.color.onPrimary }]}>
                {t("account.favorites.remove")}
              </Text>
            </Tap>
          </View>
        )}
      >
        <View
          style={{
            backgroundColor: theme.color.card,
            paddingLeft: theme.space.md,
          }}
        >
          <View
            style={{
              paddingRight: theme.space.md,
              paddingVertical: 10,
              borderTopWidth: first ? 0 : StyleSheet.hairlineWidth,
              borderTopColor: theme.color.line,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: theme.space.sm,
              }}
            >
              <Tap
                onPress={() => setOpen((shown) => !shown)}
                accessibilityLabel={t(
                  open
                    ? "account.favorites.rowHide"
                    : "account.favorites.rowShow",
                  {
                    title: favorite.title,
                    kcal: formatKcal(favorite.totalKcal),
                  }
                )}
                accessibilityState={{ expanded: open }}
                accessibilityActions={rowActions}
                onAccessibilityAction={(event) => {
                  if (event.nativeEvent.actionName === "edit") onEdit(favorite);
                  else if (event.nativeEvent.actionName === "remove")
                    onRemove(favorite);
                }}
                style={{
                  flex: 1,
                  minHeight: 44,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 10,
                }}
              >
                {meal && (
                  <DishArt
                    title={favorite.title}
                    size={44}
                    radius={theme.radius.tile}
                  />
                )}
                <View style={{ flex: 1 }}>
                  <Text
                    numberOfLines={2}
                    style={[theme.text.bodyStrong, { color: theme.color.ink }]}
                  >
                    {favorite.title}
                  </Text>
                  <Text
                    style={[
                      theme.text.caption,
                      { color: theme.color.inkSecondary },
                    ]}
                  >
                    {detail === ""
                      ? `${formatKcal(favorite.totalKcal)}\u00a0cal`
                      : `${formatKcal(favorite.totalKcal)}\u00a0cal · ${detail}`}
                  </Text>
                </View>
                <View
                  style={{ transform: [{ rotate: open ? "180deg" : "0deg" }] }}
                >
                  <Icon
                    name="chevronDown"
                    size={13}
                    weight="bold"
                    color={theme.color.inkSecondary}
                  />
                </View>
              </Tap>
              {!open && (
                <Tap
                  onPress={() => onLog(favorite)}
                  accessibilityLabel={t("account.favorites.logName", {
                    title: favorite.title,
                  })}
                  hitSlop={6}
                  style={{
                    minHeight: 44,
                    paddingHorizontal: theme.space.xs,
                    justifyContent: "center",
                  }}
                >
                  <Text
                    style={[
                      theme.text.label,
                      { color: theme.color.accentText },
                    ]}
                  >
                    {t("account.favorites.log")}
                  </Text>
                </Tap>
              )}
            </View>

            {open && (
              <View style={{ marginTop: theme.space.sm, gap: theme.space.sm }}>
                {meal && (
                  <View style={{ gap: 3 }}>
                    {favorite.items
                      .filter((line) => !line.hidden)
                      .map((line, index) => (
                        <View
                          key={`${line.name}-${index}`}
                          style={{ flexDirection: "row", gap: theme.space.sm }}
                        >
                          <Text
                            numberOfLines={1}
                            style={[
                              theme.text.caption,
                              { flex: 1, color: theme.color.inkSecondary },
                            ]}
                          >
                            {line.name}
                          </Text>
                          <Text
                            style={[
                              theme.text.caption,
                              { color: theme.color.inkSecondary },
                            ]}
                          >{`${formatKcal(line.kcal)}\u00a0cal`}</Text>
                        </View>
                      ))}
                  </View>
                )}
                <View
                  style={{
                    flexDirection: "row",
                    flexWrap: "wrap",
                    columnGap: theme.space.md,
                    rowGap: theme.space.xs,
                  }}
                >
                  {MACROS.map((macro) => (
                    <View
                      key={macro.key}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 5,
                      }}
                    >
                      <View
                        style={{
                          width: 6,
                          height: 12,
                          borderRadius: 3,
                          backgroundColor: theme.color[macro.key],
                        }}
                      />
                      <Text
                        style={[
                          theme.text.caption,
                          { color: theme.color.inkSecondary },
                        ]}
                      >
                        {`${macro.label} `}
                        <Text
                          style={{ color: theme.color.ink, fontWeight: "600" }}
                        >
                          {`${Math.round(favorite.items.reduce((total, line) => total + line[`${macro.key}G`], 0))}\u00a0g`}
                        </Text>
                      </Text>
                    </View>
                  ))}
                </View>
                <Button
                  label={t("account.favorites.logToday")}
                  size="compact"
                  onPress={() => onLog(favorite)}
                  accessibilityLabel={t("account.favorites.logName", {
                    title: favorite.title,
                  })}
                  style={{ marginTop: theme.space.xs }}
                />
                <View style={{ flexDirection: "row", gap: 6 }}>
                  <Button
                    label={t("account.favorites.edit")}
                    variant="secondary"
                    size="compact"
                    onPress={() => onEdit(favorite)}
                    accessibilityLabel={t("account.favorites.editName", {
                      title: favorite.title,
                    })}
                    style={{ flex: 1 }}
                  />
                  <Button
                    label={t("account.favorites.remove")}
                    variant="danger"
                    size="compact"
                    onPress={() => onRemove(favorite)}
                    accessibilityLabel={t("account.favorites.removeName", {
                      title: favorite.title,
                    })}
                    style={{ flex: 1 }}
                  />
                </View>
              </View>
            )}
          </View>
        </View>
      </ReanimatedSwipeable>
    );
  }
);

/**
 * Where a favourite can be found again. Pinning happens on a meal, but the
 * meal can be deleted afterwards, and the favourite would have nowhere left
 * to be reached from.
 */
export default function FavoritesScreen() {
  const theme = useTheme();
  const { t } = useTranslation();
  const language = useLanguageStore((state) => state.language);
  const favorites = useFavoritesStore((state) => state.favorites);
  const [editing, setEditing] = useState<Favorite | null>(null);

  useEffect(() => {
    void useFavoritesStore.getState().load();
  }, []);

  const meals = useMemo(
    () => favorites.filter((favorite) => favorite.kind === "meal"),
    [favorites]
  );

  const foods = useMemo(
    () => favorites.filter((favorite) => favorite.kind === "food"),
    [favorites]
  );

  const confirmRemove = useCallback(
    (favorite: Favorite) => {
      Alert.alert(
        t("account.favorites.removeTitle", { title: favorite.title }),
        t("account.favorites.removeBody"),
        [
          { style: "cancel", text: t("common.cancel") },
          {
            onPress: () => void useFavoritesStore.getState().unpin(favorite.id),
            style: "destructive",
            text: t("account.favorites.remove"),
          },
        ]
      );
    },
    [t]
  );

  // As from the camera: the toast shows once this modal is gone.
  const logToday = useCallback(
    async (favorite: Favorite) => {
      if (useHabitsStore.getState().logging !== null) {
        return;
      }
      if (
        !useHabitsStore
          .getState()
          .habits.some((habit) => habit.id === favorite.id)
      ) {
        await useHabitsStore.getState().load();
      }
      const result = await useHabitsStore.getState().log(favorite.id);

      if (result.status === "error") {
        Alert.alert(
          t("account.favorites.notLoggedTitle"),
          t("account.favorites.notLoggedBody", { title: favorite.title })
        );

        return;
      }

      router.back();
      announceLogged(result);
    },
    [t]
  );

  const group = {
    backgroundColor: theme.color.card,
    borderRadius: theme.radius.card,
    overflow: "hidden",
  } as const;

  return (
    <View style={{ backgroundColor: theme.color.background, flex: 1 }}>
      <SheetHeader done onClose={() => router.back()} />

      <GestureHandlerRootView style={{ flex: 1 }}>
        <ScrollView
          contentContainerStyle={{
            gap: theme.space.xl,
            paddingBottom: 24,
            paddingHorizontal: theme.space.screen,
            paddingTop: theme.space.xs,
          }}
        >
          <Text
            accessibilityRole="header"
            style={[
              theme.text.title,
              { color: theme.color.ink, paddingHorizontal: theme.space.xs },
            ]}
          >
            {t("account.favorites.title")}
          </Text>

          {favorites.length === 0 ? (
            <View
              style={{
                alignItems: "center",
                gap: theme.space.sm,
                paddingHorizontal: theme.space.xl,
                paddingTop: theme.space.xxl,
              }}
            >
              <GloupMark size={64} enter />
              <Text
                style={[
                  theme.text.heading,
                  { color: theme.color.ink, textAlign: "center" },
                ]}
              >
                {t("account.favorites.emptyTitle")}
              </Text>
              <Text
                style={[
                  theme.text.body,
                  { color: theme.color.inkSecondary, textAlign: "center" },
                ]}
              >
                {t("account.favorites.emptyBody")}
              </Text>
            </View>
          ) : (
            <>
              {meals.length > 0 && (
                <View style={{ gap: 6 }}>
                  <Eyebrow style={{ paddingHorizontal: theme.space.lg }}>
                    {t("account.favorites.meals")}
                  </Eyebrow>
                  <View style={group}>
                    {meals.map((favorite, index) => (
                      <FavoriteRow
                        key={favorite.id}
                        favorite={favorite}
                        first={index === 0}
                        detail={
                          favorite.items.length === 1
                            ? t("account.favorites.itemsOne", {
                                count: favorite.items.length,
                              })
                            : t("account.favorites.itemsOther", {
                                count: favorite.items.length,
                              })
                        }
                        onEdit={setEditing}
                        onRemove={confirmRemove}
                        onLog={logToday}
                      />
                    ))}
                  </View>
                </View>
              )}
              {foods.length > 0 && (
                <View style={{ gap: 6 }}>
                  <Eyebrow style={{ paddingHorizontal: theme.space.lg }}>
                    {t("account.favorites.foods")}
                  </Eyebrow>
                  <View style={group}>
                    {foods.map((favorite, index) => (
                      <FavoriteRow
                        key={favorite.id}
                        favorite={favorite}
                        first={index === 0}
                        detail={
                          favorite.items[0] === undefined
                            ? ""
                            : formatQuantity(
                                favorite.items[0].quantity,
                                favorite.items[0].unit,
                                language
                              )
                        }
                        onEdit={setEditing}
                        onRemove={confirmRemove}
                        onLog={logToday}
                      />
                    ))}
                  </View>
                </View>
              )}
              <Text
                style={[
                  theme.text.caption,
                  {
                    color: theme.color.inkSecondary,
                    paddingHorizontal: theme.space.lg,
                  },
                ]}
              >
                {t("account.favorites.swipeHint")}
              </Text>
            </>
          )}
        </ScrollView>
      </GestureHandlerRootView>

      {editing !== null && (
        <FavoriteEditor
          favorite={editing}
          onClose={() => setEditing(null)}
          onSave={(patch) => {
            setEditing(null);
            void useFavoritesStore.getState().retouch(editing.id, patch);
          }}
        />
      )}
    </View>
  );
}
