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
import { Glass } from "@/components/glass";
import { Icon } from "@/components/icon";
import { Tap } from "@/components/tap";
import { useTheme } from "@/theme/use-theme";

/**
 * The plate, as large as the screen allows. A thumbnail is enough to tell two
 * meals apart and no help at all for arguing with a portion.
 */
const photoIds = (photos: string | undefined) =>
  photos === undefined || photos.length === 0 ? [] : photos.split(",");

const PhotoScreen = () => {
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
      ? [{ headers: {}, uri: streamPath(`/catalog/image/${id}?size=full`) }]
      : fetched;

  useEffect(() => {
    if (!id || kind === "product") {
      return;
    }

    let alive = true;

    const ids = photoIds(photos);

    const paths =
      ids.length === 0
        ? [`/meals/${id}/photo`]
        : ids.map((one) => `/meals/${id}/photos/${one}`);

    const load = async () => {
      const next = await Promise.all(
        paths.map((path) => authedImageSource(path))
      );

      if (alive) {
        setFetched(next);
      }
    };

    void load();

    return () => {
      alive = false;
    };
  }, [id, photos, kind]);

  return (
    <Tap
      onPress={() => router.back()}
      accessibilityLabel={t("logging.photo.close")}
      style={{ backgroundColor: theme.overlay.camera, flex: 1 }}
    >
      {sources.length === 0 ? (
        <View
          style={{ alignItems: "center", flex: 1, justifyContent: "center" }}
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
              style={{ height: "100%", width }}
              resizeMode="contain"
            />
          ))}
        </ScrollView>
      )}

      <View
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          left: theme.space.lg,
          position: "absolute",
          right: theme.space.lg,
          top: insets.top + theme.space.sm,
        }}
        pointerEvents="none"
      >
        <Glass
          dark
          style={{
            alignItems: "center",
            borderRadius: 22,
            height: 44,
            justifyContent: "center",
            width: 44,
          }}
        >
          <Icon name="close" size={17} weight="bold" color="#FFFFFF" />
        </Glass>
        {sources.length > 1 && (
          <Glass
            dark
            style={{
              borderRadius: theme.radius.pill,
              justifyContent: "center",
              minHeight: 44,
              paddingHorizontal: theme.space.lg,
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
            alignItems: "center",
            alignSelf: "center",
            borderRadius: theme.radius.pill,
            bottom: insets.bottom + 24,
            flexDirection: "row",
            gap: 7,
            height: 28,
            paddingHorizontal: theme.space.md,
            position: "absolute",
          }}
        >
          {sources.map((source, index) => (
            <View
              key={source.uri}
              style={{
                backgroundColor:
                  index === shown ? "#FFFFFF" : "rgba(255, 255, 255, 0.5)",
                borderRadius: 4,
                height: 7,
                width: index === shown ? 18 : 7,
              }}
            />
          ))}
        </Glass>
      )}
    </Tap>
  );
};

export default PhotoScreen;
