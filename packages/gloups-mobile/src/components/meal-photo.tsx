import type { Meal, MealType } from "@gloups/contracts";
import { useEffect, useState } from "react";
import { Image, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { authedImageSource } from "@/api/client";
import { DishArt } from "@/components/dish-art";
import { useTheme } from "@/theme/use-theme";

/**
 * What stands in for a photo: not one plate for everything, since a glance at
 * the journal should tell breakfast from dinner without reading a word.
 */
const GLYPH: Record<MealType, string> = {
  breakfast:
    "M6 8.5h9a3.5 3.5 0 0 1 0 7H6zM6 8.5v7M15.5 10h1.5a2.5 2.5 0 0 1 0 5H15.5M5 19h12",
  dinner: "M7 4v7a2 2 0 0 0 4 0V4M9 11v9M17 4c-1.5 1.5-2 3-2 5s.5 2.5 2 2.5V20",
  lunch: "M4 12.5a8 8 0 0 0 16 0zM3 12.5h18",
  snack: "M12 4.5 14 9l5 .6-3.7 3.4 1 4.9L12 15.5 7.7 17.9l1-4.9L5 9.6 10 9z",
};

interface Source {
  uri: string;
  headers: Record<string, string>;
}

/**
 * The photo of a meal, fetched through the API since it lives behind the same
 * authentication as the meal itself. Falls back to a plate outline: an empty
 * square reads as a bug.
 */
export const MealPhoto = ({
  mealId,
  hasPhoto,
  photoId,
  title,
  mealType,
  mealSource,
  size,
  radius,
}: {
  mealId: string;
  hasPhoto: boolean;
  /** Decides the drawing when there is no photo; without it, an outline of the moment. */
  title?: string;
  /** Decides the outline drawn when there is no photo. */
  mealType?: MealType;
  /** A barcode's photo is the packaging shot, shown whole rather than cropped to the square. */
  mealSource?: Meal["source"];
  /** One shot of an occasion noted in several goes; the first one by default. */
  photoId?: string;
  size: number;
  radius: number;
}) => {
  const theme = useTheme();
  const [source, setSource] = useState<Source | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!hasPhoto) {
      return;
    }

    let alive = true;
    // The API keeps two resized copies; three device pixels per point cover the drawn size.
    const width = size * 3 <= 160 ? 160 : 480;

    const path =
      photoId === undefined
        ? `/meals/${mealId}/photo?w=${width}`
        : `/meals/${mealId}/photos/${photoId}?w=${width}`;

    const load = async () => {
      const next = await authedImageSource(path);

      if (alive) {
        setSource(next);
      }
    };

    void load();

    return () => {
      alive = false;
    };
  }, [mealId, hasPhoto, photoId, size]);

  if (hasPhoto && source !== null && !failed) {
    return (
      <Image
        source={source}
        onError={() => setFailed(true)}
        resizeMethod="resize"
        resizeMode={mealSource === "barcode" ? "contain" : "cover"}
        style={{
          backgroundColor:
            mealSource === "barcode" ? "#FFFFFF" : theme.color.surface,
          borderRadius: radius,
          height: size,
          width: size,
        }}
      />
    );
  }

  // While a photo loads, the plain square stays: a drawing flashing first reads as a mistake.
  if (title !== undefined && (!hasPhoto || failed)) {
    return (
      <DishArt title={title} mealType={mealType} size={size} radius={radius} />
    );
  }

  return (
    <View
      style={{
        alignItems: "center",
        backgroundColor: theme.color.surface,
        borderRadius: radius,
        height: size,
        justifyContent: "center",
        width: size,
      }}
    >
      <Svg
        width={size * 0.5}
        height={size * 0.5}
        viewBox="0 0 24 24"
        fill="none"
        stroke={theme.color.inkTertiary}
        strokeWidth={1.7}
        strokeLinecap="round"
      >
        <Path d={GLYPH[mealType ?? "lunch"]} />
      </Svg>
    </View>
  );
};
