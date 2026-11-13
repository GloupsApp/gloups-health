import * as ImageManipulator from "expo-image-manipulator";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { DepthShot } from "@/camera/plate-camera";
import { useTheme } from "@/theme/use-theme";

import { Glass } from "./glass";
import { Icon } from "./icon";
import { Tap } from "./tap";

export function PhotoConfirmation({
  shot,
  onAnalyse,
  onRetake,
  onClose,
  remaining = null,
}: {
  shot: DepthShot;
  /** Analyses left today, read in the button itself; null when unlimited or unknown. */
  remaining?: number | null;
  onAnalyse: (
    base64: string,
    note: string | undefined,
    depth: DepthShot["depth"]
  ) => void;
  onRetake: () => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const note = useRef("");
  const active = useRef(true);
  const sending = useRef(false);
  const prepared = useRef<Promise<string | null> | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [failed, setFailed] = useState(false);
  const [fit, setFit] = useState<"cover" | "contain">("cover");

  const remainingLabel =
    remaining === 1
      ? t("logging.photoConfirmation.remainingOne")
      : t("logging.photoConfirmation.remainingMany", { remaining });

  useEffect(() => {
    active.current = true;

    // Preparation is local; only explicit confirmation may spend an analysis.
    if (prepared.current === null) {
      prepared.current = (async () => {
        try {
          const original = await ImageManipulator.ImageManipulator.manipulate(
            shot.uri
          ).renderAsync();
          const scale = Math.min(
            1,
            Math.sqrt(1_150_000 / (original.width * original.height))
          );
          const context =
            ImageManipulator.ImageManipulator.manipulate(original);
          if (scale < 1)
            context.resize({ width: Math.round(original.width * scale) });
          const compressed = await (
            await context.renderAsync()
          ).saveAsync({
            compress: 0.8,
            format: ImageManipulator.SaveFormat.JPEG,
            base64: true,
          });
          if (!compressed.base64) throw new Error("photo_preparation_failed");
          return compressed.base64;
        } catch {
          if (active.current) setFailed(true);
          return null;
        }
      })();
    }
    return () => {
      active.current = false;
    };
  }, [shot.uri]);

  const confirm = async () => {
    if (sending.current || !active.current || failed) {
      return;
    }
    sending.current = true;
    setWaiting(true);
    const written = note.current.trim();
    Keyboard.dismiss();
    const base64 = await prepared.current;

    if (!active.current) {
      return;
    }
    if (!base64) {
      sending.current = false;
      setWaiting(false);

      return;
    }

    onAnalyse(base64, written || undefined, shot.depth);
  };

  return (
    <View style={{ backgroundColor: theme.overlay.camera, flex: 1 }}>
      <Image
        source={{ uri: shot.uri }}
        resizeMode={fit}
        // A landscape picture from the gallery is shown whole; a plate shot on the phone fills it.
        onLoad={(event) => {
          const { width, height } = event.nativeEvent.source;

          if (width > height) {
            setFit("contain");
          }
        }}
        accessibilityLabel={t("logging.photoConfirmation.photo")}
        style={StyleSheet.absoluteFill}
      />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1, justifyContent: "space-between" }}
      >
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            paddingHorizontal: theme.space.screen,
            paddingTop: insets.top + theme.space.sm,
          }}
        >
          <Tap
            accessibilityLabel={t("common.close")}
            onPress={() => {
              active.current = false;
              Keyboard.dismiss();
              onClose();
            }}
          >
            <Glass
              dark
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
                color={theme.overlay.onGlass}
              />
            </Glass>
          </Tap>
          <Tap
            accessibilityLabel={t("logging.photoConfirmation.retakeLabel")}
            onPress={() => {
              active.current = false;
              Keyboard.dismiss();
              onRetake();
            }}
          >
            <Glass
              dark
              interactive
              style={{
                alignItems: "center",
                borderRadius: 22,
                flexDirection: "row",
                gap: 6,
                minHeight: 44,
                paddingHorizontal: theme.space.lg,
              }}
            >
              <Icon
                name="retake"
                size={16}
                weight="bold"
                color={theme.overlay.onGlass}
              />
              <Text
                style={[theme.text.label, { color: theme.overlay.onGlass }]}
              >
                {t("logging.photoConfirmation.retake")}
              </Text>
            </Glass>
          </Tap>
        </View>

        <View
          style={{
            gap: 10,
            paddingBottom: insets.bottom + theme.space.md,
            paddingHorizontal: theme.space.md,
          }}
        >
          {/* The photo is what gets read; the field only adds what it cannot show. */}
          <Glass dark style={{ borderRadius: 23 }}>
            <TextInput
              accessibilityLabel={t("logging.photoConfirmation.noteLabel")}
              onChangeText={(value) => {
                note.current = value;
              }}
              editable={!waiting}
              maxLength={300}
              multiline
              placeholder={t("logging.photoConfirmation.notePlaceholder")}
              placeholderTextColor={theme.overlay.onGlassDim}
              keyboardAppearance="dark"
              style={{
                minHeight: 46,
                maxHeight: 110,
                paddingHorizontal: theme.space.lg,
                paddingTop: 12,
                paddingBottom: 12,
                ...theme.text.label,
                fontWeight: "400",
                color: theme.overlay.onGlass,
                textAlignVertical: "top",
              }}
            />
          </Glass>
          {failed && (
            <Glass
              dark
              style={{
                borderRadius: theme.radius.tile,
                paddingHorizontal: theme.space.lg,
                paddingVertical: 10,
              }}
            >
              <Text
                accessibilityRole="alert"
                style={[theme.text.label, { color: theme.overlay.onGlass }]}
              >
                {t("logging.photoConfirmation.failed")}
              </Text>
            </Glass>
          )}
          <Tap
            accessibilityLabel={t("logging.photoConfirmation.analyseLabel")}
            accessibilityHint={remaining === null ? undefined : remainingLabel}
            disabled={waiting || failed}
            onPress={() => void confirm()}
            style={{
              alignItems: "center",
              backgroundColor: theme.color.primaryFill,
              borderRadius: 26,
              flexDirection: "row",
              gap: theme.space.sm,
              justifyContent: "center",
              minHeight: 52,
            }}
          >
            {waiting && <ActivityIndicator color={theme.color.onPrimary} />}
            <Text style={[theme.text.button, { color: theme.color.onPrimary }]}>
              {waiting
                ? t("logging.photoConfirmation.preparing")
                : t("logging.photoConfirmation.analyse")}
            </Text>
            {!waiting && remaining !== null && (
              <Text
                style={[
                  theme.text.caption,
                  { color: theme.color.onPrimary, opacity: 0.85 },
                ]}
              >{`· ${remainingLabel}`}</Text>
            )}
          </Tap>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}
