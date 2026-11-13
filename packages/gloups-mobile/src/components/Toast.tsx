import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { AccessibilityInfo, Text, View } from "react-native";
import Animated, {
  FadeOutDown,
  Keyframe,
  ReduceMotion,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { create } from "zustand";

import { Glass } from "@/components/Glass";
import { Tap } from "@/components/Tap";
import { useTheme } from "@/theme/useTheme";

type ToastAction = { label: string; onPress: () => void };

const useToastStore = create<{
  toast: { id: number; message: string; action?: ToastAction } | null;
}>(() => ({ toast: null }));

let lastId = 0;

// A transform, not a fade: glass mounted under an ancestor at opacity 0 never shows.
const ARRIVE = new Keyframe({
  0: { transform: [{ translateY: 40 }, { scale: 0.9 }] },
  100: { transform: [{ translateY: 0 }, { scale: 1 }] },
})
  .duration(240)
  .reduceMotion(ReduceMotion.System);

/** Says what just happened, with an optional way back: `showToast('Repas supprimé', { label: 'Annuler', onPress: undo })`. */
export function showToast(message: string, action?: ToastAction) {
  lastId += 1;
  useToastStore.setState({ toast: { id: lastId, message, action } });
}

/** Mounted once at the root. A toast with an action stays longer, to leave time to reach it. */
export function ToastHost() {
  const toast = useToastStore((state) => state.toast);
  const insets = useSafeAreaInsets();
  const { color, text, radius, space } = useTheme();
  const { t } = useTranslation();

  useEffect(() => {
    if (toast === null) return;
    AccessibilityInfo.announceForAccessibility(
      toast.action === undefined
        ? toast.message
        : t("logging.toast.withAction", {
            message: toast.message,
            label: toast.action.label,
          })
    );
    const timer = setTimeout(
      () =>
        useToastStore.setState((state) =>
          state.toast?.id === toast.id ? { toast: null } : state
        ),
      toast.action === undefined ? 3500 : 6000
    );
    return () => clearTimeout(timer);
  }, [toast, t]);

  return (
    <View
      pointerEvents="box-none"
      // Clears the tab bar and the floating "Ajouter un repas" above it.
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: insets.bottom + 112,
        alignItems: "center",
        paddingHorizontal: space.lg,
      }}
    >
      {toast !== null && (
        <Animated.View
          key={toast.id}
          entering={ARRIVE}
          exiting={FadeOutDown.duration(180).reduceMotion(ReduceMotion.System)}
          style={{ maxWidth: 480, width: "100%" }}
        >
          <Glass
            style={{
              minHeight: 48,
              flexDirection: "row",
              alignItems: "center",
              gap: space.sm,
              borderRadius: radius.pill,
              paddingLeft: space.xl,
              paddingRight: toast.action === undefined ? space.xl : space.xs,
              paddingVertical: space.xxs,
            }}
          >
            <Text
              style={[
                text.label,
                { flex: 1, paddingVertical: space.sm, color: color.ink },
              ]}
            >
              {toast.message}
            </Text>
            {toast.action !== undefined && (
              <Tap
                onPress={() => {
                  useToastStore.setState({ toast: null });
                  toast.action?.onPress();
                }}
                accessibilityLabel={toast.action.label}
                style={{
                  minHeight: 44,
                  minWidth: 44,
                  paddingHorizontal: space.lg,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text
                  maxFontSizeMultiplier={1.3}
                  style={[text.label, { color: color.accentText }]}
                >
                  {toast.action.label}
                </Text>
              </Tap>
            )}
          </Glass>
        </Animated.View>
      )}
    </View>
  );
}
