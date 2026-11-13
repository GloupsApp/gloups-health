import type { Meal, MealType } from "@gloups/contracts";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { Tap } from "@/components/Tap";
import { formatKcal } from "@/lib/format";
import { MACROS } from "@/lib/macros";
import { useTheme } from "@/theme/useTheme";

import { MealMoment } from "./MealMoment";
import { MealPhoto } from "./MealPhoto";

/** The macros on the headline line; fibre waits in the opened rows. */
const LINE = MACROS.filter((macro) => macro.key !== "fiber");

/**
 * The top of a meal: what it was, when, what it costs, and one line of macros.
 * The photo is a thumbnail that opens full screen, so the figure people came
 * for is on screen without scrolling.
 */
export function MealHeadline({
  meal,
  thumbnail = true,
  onMealType,
  onTime,
}: {
  meal: Meal;
  /** Off when the screen already shows the photo above. */
  thumbnail?: boolean;
  onMealType?: (type: MealType) => void;
  onTime?: (eatenAt: Date) => void;
}) {
  const theme = useTheme();
  const { t } = useTranslation();

  return (
    <View style={{ gap: theme.space.md }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: theme.space.md,
        }}
      >
        {thumbnail && (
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
                ? t("home.headline.photos", { n: meal.photos.length })
                : t("home.headline.photo")
            }
          >
            {/* Several photos keep the square: three of them and a count, rather than a strip pushing the title off the line. */}
            {meal.photos.length > 1 ? (
              <View
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: theme.radius.tile,
                  borderCurve: "continuous",
                  overflow: "hidden",
                  flexDirection: "row",
                  flexWrap: "wrap",
                }}
              >
                {meal.photos
                  .slice(0, meal.photos.length > 4 ? 3 : 4)
                  .map((photo) => (
                    <MealPhoto
                      key={photo.id}
                      mealId={meal.id}
                      hasPhoto
                      photoId={photo.id}
                      size={28}
                      radius={0}
                    />
                  ))}
                {meal.photos.length > 4 && (
                  <View
                    style={{
                      width: 28,
                      height: 28,
                      backgroundColor: theme.color.surface,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text
                      style={[
                        theme.text.meta,
                        { color: theme.color.inkOnSurface },
                      ]}
                    >{`+${meal.photos.length - 3}`}</Text>
                  </View>
                )}
              </View>
            ) : (
              <MealPhoto
                mealId={meal.id}
                hasPhoto={meal.hasPhoto}
                title={meal.title}
                mealType={meal.mealType}
                mealSource={meal.source}
                size={56}
                radius={theme.radius.tile}
              />
            )}
          </Tap>
        )}

        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <Text
            accessibilityRole="header"
            style={[theme.text.bodyStrong, { color: theme.color.ink }]}
          >
            {meal.title}
          </Text>
          <MealMoment meal={meal} onMealType={onMealType} onTime={onTime} />
        </View>
      </View>

      <View style={{ gap: theme.space.xs }}>
        <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6 }}>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.6}
            style={[
              theme.text.figureLarge,
              { flexShrink: 1, color: theme.color.ink },
            ]}
          >
            {formatKcal(meal.totalKcal)}
          </Text>
          {/* A barcode meal has declared values, so it claims no estimate. */}
          <Text
            style={[theme.text.caption, { color: theme.color.inkSecondary }]}
          >
            {meal.kcalLow === meal.kcalHigh ? "cal" : t("home.headline.approx")}
          </Text>
        </View>
        <View
          accessible
          accessibilityLabel={LINE.map((macro) =>
            t("home.headline.macro", {
              label: macro.label,
              grams: Math.round(meal[`${macro.key}G`]),
            })
          ).join(", ")}
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            columnGap: 12,
            rowGap: 2,
          }}
        >
          {LINE.map((macro) => (
            <View
              key={macro.key}
              style={{ flexDirection: "row", alignItems: "center", gap: 5 }}
            >
              <View
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: 999,
                  backgroundColor: theme.color[macro.key],
                }}
              />
              <Text
                style={[
                  theme.text.caption,
                  { color: theme.color.inkSecondary },
                ]}
              >
                {`${Math.round(meal[`${macro.key}G`])} g ${macro.short.toLowerCase()}.`}
              </Text>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}
