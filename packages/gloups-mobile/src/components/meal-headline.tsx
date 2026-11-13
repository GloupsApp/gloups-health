import type { Meal, MealType } from "@gloups/contracts";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { Tap } from "@/components/tap";
import { formatKcal } from "@/lib/format";
import { MACROS } from "@/lib/macros";
import { useTheme } from "@/theme/use-theme";

import { MealMoment } from "./meal-moment";
import { MealPhoto } from "./meal-photo";

/** The macros on the headline line; fibre waits in the opened rows. */
const LINE = MACROS.filter((macro) => macro.key !== "fiber");

/**
 * The top of a meal: what it was, when, what it costs, and one line of macros.
 * The photo is a thumbnail that opens full screen, so the figure people came
 * for is on screen without scrolling.
 */
export const MealHeadline = ({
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
}) => {
  const theme = useTheme();
  const { t } = useTranslation();

  return (
    <View style={{ gap: theme.space.md }}>
      <View
        style={{
          alignItems: "center",
          flexDirection: "row",
          gap: theme.space.md,
        }}
      >
        {thumbnail && (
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
                ? t("home.headline.photos", { n: meal.photos.length })
                : t("home.headline.photo")
            }
          >
            {/* Several photos keep the square: three of them and a count, rather than a strip pushing the title off the line. */}
            {meal.photos.length > 1 ? (
              <View
                style={{
                  borderCurve: "continuous",
                  borderRadius: theme.radius.tile,
                  flexDirection: "row",
                  flexWrap: "wrap",
                  height: 56,
                  overflow: "hidden",
                  width: 56,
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
                      alignItems: "center",
                      backgroundColor: theme.color.surface,
                      height: 28,
                      justifyContent: "center",
                      width: 28,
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

        <View style={{ flex: 1, gap: 3, minWidth: 0 }}>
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
        <View style={{ alignItems: "baseline", flexDirection: "row", gap: 6 }}>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.6}
            style={[
              theme.text.figureLarge,
              { color: theme.color.ink, flexShrink: 1 },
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
              grams: Math.round(meal[`${macro.key}G`]),
              label: macro.label,
            })
          ).join(", ")}
          style={{
            columnGap: 12,
            flexDirection: "row",
            flexWrap: "wrap",
            rowGap: 2,
          }}
        >
          {LINE.map((macro) => (
            <View
              key={macro.key}
              style={{ alignItems: "center", flexDirection: "row", gap: 5 }}
            >
              <View
                style={{
                  backgroundColor: theme.color[macro.key],
                  borderRadius: 999,
                  height: 7,
                  width: 7,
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
};
