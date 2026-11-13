import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Image,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { authedImageSource, streamPath } from "@/api/client";
import { Glass } from "@/components/Glass";
import { Icon } from "@/components/Icon";
import { Tap } from "@/components/Tap";
import { useTheme } from "@/theme/useTheme";

/**
 * The plate, as large as the screen allows. A thumbnail is enough to tell two
 * meals apart and no help at all for arguing with a portion.
 */
const photoIds = (photos: string | undefined) =>
  photos === undefined || photos.length === 0 ? [] : photos.split(",");

export default function PhotoScreen() {
  // The ids travel with the route: the meal screen already has them, and
  // fetching the meal again here would fight with the store that holds it.
  const { id, photos, kind } = useLocalSearchParams<{
    id: string;
    photos?: string;
    kind?: "product";
  }>();
  const theme = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [fetched, setFetched] = useState<
    { uri: string; headers: Record<string, string> }[]
  >([]);
  const [shown, setShown] = useState(0);
  // A product's packaging is public photography: served full size, without a token.
  const sources =
    kind === "product" && id
      ? [{ uri: streamPath(`/catalog/image/${id}?size=full`), headers: {} }]
      : fetched;

  useEffect(() => {
    if (!id || kind === "product") return;
    let alive = true;

    const ids = photoIds(photos);
    const paths =
      ids.length === 0
        ? [`/meals/${id}/photo`]
        : ids.map((one) => `/meals/${id}/photos/${one}`);
    void Promise.all(paths.map((path) => authedImageSource(path))).then(
      (next) => {
        if (alive) setFetched(next);
      }
    );

    return () => {
      alive = false;
    };
  }, [id, photos, kind]);

  return (
    <Tap
      onPress={() => router.back()}
      accessibilityLabel={t("logging.photo.close")}
      style={{ flex: 1, backgroundColor: theme.overlay.camera }}
    >
      {sources.length === 0 ? (
        <View
          style={{ flex: 1, alignItems: "center", justifyContent: "center" }}
        >
          <ActivityIndicator color="#FFF6EC" />
        </View>
      ) : (
        <ScrollView
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          scrollEnabled={sources.length > 1}
          onMomentumScrollEnd={({ nativeEvent }) =>
            setShown(Math.round(nativeEvent.contentOffset.x / width))
          }
        >
          {sources.map((source) => (
            <Image
              key={source.uri}
              source={source}
              style={{ width, height: "100%" }}
              resizeMode="contain"
            />
          ))}
        </ScrollView>
      )}

      <View
        style={{
          position: "absolute",
          top: insets.top + theme.space.sm,
          left: theme.space.lg,
          right: theme.space.lg,
          flexDirection: "row",
          justifyContent: "space-between",
        }}
        pointerEvents="none"
      >
        <Glass
          dark
          style={{
            width: 44,
            height: 44,
            borderRadius: 22,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon name="close" size={17} weight="bold" color="#FFFFFF" />
        </Glass>
        {sources.length > 1 && (
          <Glass
            dark
            style={{
              minHeight: 44,
              borderRadius: theme.radius.pill,
              paddingHorizontal: theme.space.lg,
              justifyContent: "center",
            }}
          >
            <Text
              style={[theme.text.label, { color: "#FFFFFF" }]}
            >{`${shown + 1} / ${sources.length}`}</Text>
          </Glass>
        )}
      </View>

      {sources.length > 1 && (
        <Glass
          pointerEvents="none"
          dark
          style={{
            position: "absolute",
            bottom: insets.bottom + 24,
            alignSelf: "center",
            height: 28,
            borderRadius: theme.radius.pill,
            paddingHorizontal: theme.space.md,
            flexDirection: "row",
            alignItems: "center",
            gap: 7,
          }}
        >
          {sources.map((source, index) => (
            <View
              key={source.uri}
              style={{
                width: index === shown ? 18 : 7,
                height: 7,
                borderRadius: 4,
                backgroundColor:
                  index === shown ? "#FFFFFF" : "rgba(255, 255, 255, 0.5)",
              }}
            />
          ))}
        </Glass>
      )}
    </Tap>
  );
}
