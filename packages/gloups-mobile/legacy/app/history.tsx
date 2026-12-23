import { router } from "expo-router";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  FlatList,
  Image,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useShallow } from "zustand/react/shallow";

import { Button } from "@/components/button";
import { DayTotal } from "@/components/day-total";
import { Eyebrow } from "@/components/eyebrow";
import { Glass } from "@/components/glass";
import { GloupMark } from "@/components/gloup-mark";
import { Icon } from "@/components/icon";
import { MealCard, ROW_INSET } from "@/components/meal-card";
import { SearchField } from "@/components/search-field";
import { Tap } from "@/components/tap";
import { formatKcal } from "@/lib/format";
import { useNow } from "@/lib/now";
import { bandColor, productImage } from "@/lib/product";
import { todayKey } from "@/store/day";
import { groupByDay, useMealSearchStore } from "@/store/history";
import type { DayGroup } from "@/store/history";
import { useProductSearchStore } from "@/store/product-search";
import { useTheme } from "@/theme/use-theme";

const openMeal = (id: string) =>
  router.push({ params: { id }, pathname: "/meal/[id]" });

/** The packaging shot, or an empty tile when the product has none. */
const ProductThumb = ({ uri }: { uri: string | null }) => {
  const theme = useTheme();

  if (uri === null) {
    return (
      <View
        style={{
          backgroundColor: theme.color.surface,
          borderRadius: 10,
          height: 44,
          width: 44,
        }}
      />
    );
  }

  return (
    <Image
      source={{ uri }}
      resizeMode="contain"
      style={{
        backgroundColor: "#FFFFFF",
        borderRadius: 10,
        height: 44,
        width: 44,
      }}
    />
  );
};

/** Nothing logged yet, or nothing matching the search. */
const EmptyHistory = ({ query }: { query: string }) => {
  const theme = useTheme();
  const { t } = useTranslation();

  return (
    <View
      style={{
        alignItems: "center",
        gap: theme.space.xs,
        paddingHorizontal: theme.space.xxl,
        paddingTop: 40,
      }}
    >
      <GloupMark size={56} />
      <Text
        style={[
          theme.text.heading,
          {
            color: theme.color.ink,
            marginTop: theme.space.sm,
            textAlign: "center",
          },
        ]}
      >
        {query === ""
          ? t("logging.history.emptyTitle")
          : t("logging.history.notFoundTitle")}
      </Text>
      <Text
        style={[
          theme.text.body,
          {
            color: theme.color.inkSecondary,
            fontSize: 15,
            lineHeight: 20,
            textAlign: "center",
          },
        ]}
      >
        {query === ""
          ? t("logging.history.emptyBody")
          : t("logging.history.notFoundBody", { query })}
      </Text>
    </View>
  );
};

const HistoryScreen = () => {
  const theme = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();

  const { status, meals, objectives, nextBefore, loadingMore } =
    useMealSearchStore(
      useShallow((state) => ({
        loadingMore: state.loadingMore,
        meals: state.meals,
        nextBefore: state.nextBefore,
        objectives: state.objectives,
        status: state.status,
      }))
    );

  const products = useProductSearchStore((state) => state.products);
  const [query, setQuery] = useState("");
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

    if (query.length >= 2) {
      void useProductSearchStore.getState().search(query);
    } else {
      useProductSearchStore.getState().reset();
    }
  }, [query]);

  // The day labels are words: `t` changes with the language, so the groups follow it.
  const now = useNow();
  const groups = useMemo(() => groupByDay(meals, now, t), [meals, now, t]);

  // One grouped section per day, its total on the right of the header.
  const renderGroup = useCallback(
    ({ item }: { item: DayGroup }) => {
      const line = {
        backgroundColor: theme.color.line,
        height: StyleSheet.hairlineWidth,
        marginLeft: ROW_INSET,
      };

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
            <View
              style={{
                alignItems: "center",
                flexDirection: "row",
                gap: theme.space.sm,
                minHeight: 44,
                paddingHorizontal: theme.space.lg,
              }}
            >
              {heading}
            </View>
          ) : (
            <Tap
              onPress={() =>
                router.push({
                  params: { date: item.date },
                  pathname: "/day/[date]",
                })
              }
              accessibilityLabel={
                objectives[item.date] === undefined
                  ? t("logging.history.dayLabel", {
                      kcal: formatKcal(item.totalKcal),
                      label: item.label,
                    })
                  : t("logging.history.dayLabelGoal", {
                      goal: formatKcal(objectives[item.date]),
                      kcal: formatKcal(item.totalKcal),
                      label: item.label,
                    })
              }
              accessibilityHint={t("logging.history.openDay")}
              style={{
                alignItems: "center",
                flexDirection: "row",
                gap: theme.space.sm,
                minHeight: 44,
                paddingLeft: theme.space.lg,
                paddingRight: theme.space.sm,
              }}
            >
              {heading}
              <Icon
                name="chevron"
                size={13}
                weight="bold"
                color={theme.color.inkTertiary}
              />
            </Tap>
          )}
          <View
            style={{
              backgroundColor: theme.color.card,
              borderRadius: theme.radius.card,
              overflow: "hidden",
            }}
          >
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
    [theme, objectives, t]
  );

  const productHeader = useMemo(() => {
    if (products.length === 0) {
      return null;
    }

    return (
      <View style={{ marginBottom: theme.space.xl }}>
        <View
          style={{
            justifyContent: "center",
            minHeight: 44,
            paddingHorizontal: theme.space.lg,
          }}
        >
          <Eyebrow>{t("logging.products.title")}</Eyebrow>
        </View>
        <View
          style={{
            backgroundColor: theme.color.card,
            borderRadius: theme.radius.card,
            overflow: "hidden",
          }}
        >
          {products.slice(0, 4).map((product, index) => (
            <Fragment key={product.barcode}>
              {index > 0 && (
                <View
                  style={{
                    backgroundColor: theme.color.line,
                    height: StyleSheet.hairlineWidth,
                    marginLeft: ROW_INSET,
                  }}
                />
              )}
              <Tap
                onPress={() =>
                  router.push({
                    params: { barcode: product.barcode },
                    pathname: "/product",
                  })
                }
                accessibilityLabel={t("logging.productVerdict.view", {
                  name: product.name,
                })}
                style={{
                  alignItems: "center",
                  flexDirection: "row",
                  gap: 12,
                  minHeight: 64,
                  paddingLeft: theme.space.lg,
                  paddingRight: theme.space.md,
                  paddingVertical: 10,
                }}
              >
                <ProductThumb uri={productImage(product)} />
                <View style={{ flex: 1, gap: 1 }}>
                  <Text
                    numberOfLines={2}
                    style={[theme.text.bodyStrong, { color: theme.color.ink }]}
                  >
                    {product.name}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[
                      theme.text.caption,
                      { color: theme.color.inkSecondary },
                    ]}
                  >
                    {`${product.brand === null ? "" : `${product.brand} · `}${t("logging.products.per100", { kcal: formatKcal(product.kcalPer100) })}`}
                  </Text>
                </View>
                {product.score !== null && (
                  <View
                    style={{
                      alignItems: "center",
                      backgroundColor: bandColor(product.score.band, theme),
                      borderRadius: 16,
                      height: 32,
                      justifyContent: "center",
                      minWidth: 32,
                      paddingHorizontal: 6,
                    }}
                  >
                    <Text style={[theme.text.meta, { color: "#FFFFFF" }]}>
                      {product.score.value}
                    </Text>
                  </View>
                )}
                <Icon
                  name="chevron"
                  size={13}
                  weight="bold"
                  color={theme.color.inkTertiary}
                />
              </Tap>
            </Fragment>
          ))}
        </View>
      </View>
    );
  }, [products, theme, t]);

  const loading = status === "loading" || status === "idle";
  const empty = groups.length === 0 && products.length === 0;

  const endOfList =
    nextBefore === null && groups.length > 2 ? (
      <Text
        style={[
          theme.text.caption,
          {
            color: theme.color.inkSecondary,
            marginBottom: 20,
            textAlign: "center",
          },
        ]}
      >
        {t("logging.history.end")}
      </Text>
    ) : undefined;

  return (
    <View style={{ backgroundColor: theme.color.background, flex: 1 }}>
      <View
        style={{
          paddingHorizontal: theme.space.screen,
          paddingTop: insets.top + theme.space.xs,
        }}
      >
        <Tap
          onPress={() => router.back()}
          accessibilityLabel={t("common.back")}
          style={{ alignSelf: "flex-start" }}
        >
          <Glass
            interactive
            fallback={theme.color.card}
            style={{
              alignItems: "center",
              borderRadius: 22,
              flexDirection: "row",
              gap: 2,
              height: 44,
              paddingLeft: 10,
              paddingRight: 16,
            }}
          >
            <Icon name="back" size={17} weight="bold" color={theme.color.ink} />
            <Text style={[theme.text.body, { color: theme.color.ink }]}>
              {t("common.back")}
            </Text>
          </Glass>
        </Tap>
      </View>
      <View
        style={{
          gap: theme.space.sm,
          paddingBottom: theme.space.sm,
          paddingHorizontal: theme.space.screen,
          paddingTop: theme.space.sm,
        }}
      >
        <Text
          accessibilityRole="header"
          style={[theme.text.title, { color: theme.color.ink }]}
        >
          {t("logging.history.title")}
        </Text>
        <SearchField
          placeholder={t("logging.history.searchPlaceholder")}
          onSearch={setQuery}
          autoFocus
        />
      </View>

      {loading && (
        <View style={{ alignItems: "center", paddingTop: 40 }}>
          <ActivityIndicator color={theme.color.accent} />
        </View>
      )}
      {!loading && empty && <EmptyHistory query={query} />}
      {!loading && !empty && (
        <FlatList
          data={groups}
          keyExtractor={(group) => group.date}
          renderItem={renderGroup}
          ListHeaderComponent={productHeader ?? undefined}
          keyboardDismissMode="on-drag"
          contentContainerStyle={{
            paddingBottom: insets.bottom + theme.space.xl,
            paddingHorizontal: theme.space.screen,
            paddingTop: theme.space.xs,
          }}
          onEndReached={() => {
            void useMealSearchStore.getState().loadMore();
          }}
          onEndReachedThreshold={0.4}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                void refresh();
              }}
              tintColor={theme.color.accent}
            />
          }
          ListFooterComponent={
            loadingMore ? (
              <ActivityIndicator
                color={theme.color.accent}
                style={{ marginBottom: 20 }}
              />
            ) : (
              endOfList
            )
          }
        />
      )}

      {status === "offline" && (
        <View
          style={{
            alignItems: "center",
            backgroundColor: theme.color.card,
            borderRadius: theme.radius.card,
            flexDirection: "row",
            gap: theme.space.md,
            marginBottom: insets.bottom + theme.space.md,
            marginHorizontal: theme.space.screen,
            padding: theme.space.lg,
          }}
        >
          <Icon name="offline" size={20} color={theme.color.inkSecondary} />
          <Text
            style={[
              theme.text.caption,
              { color: theme.color.inkSecondary, flex: 1 },
            ]}
          >
            {t("logging.history.offline")}
          </Text>
        </View>
      )}

      {status === "error" && (
        <View
          style={{
            paddingBottom: insets.bottom + theme.space.md,
            paddingHorizontal: theme.space.screen,
          }}
        >
          <Button
            label={t("common.retry")}
            variant="secondary"
            onPress={() => {
              void useMealSearchStore.getState().load(query);
            }}
          />
        </View>
      )}
    </View>
  );
};

export default HistoryScreen;
