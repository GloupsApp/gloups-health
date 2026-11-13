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

import { Glass } from "@/components/glass";
import { Tap } from "@/components/tap";
import { useTheme } from "@/theme/use-theme";

interface ToastAction {
  label: string;
  onPress: () => void;
}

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
export const showToast = (message: string, action?: ToastAction) => {
  lastId += 1;
  useToastStore.setState({ toast: { action, id: lastId, message } });
};

/** Mounted once at the root. A toast with an action stays longer, to leave time to reach it. */
export const ToastHost = () => {
  const toast = useToastStore((state) => state.toast);
  const insets = useSafeAreaInsets();
  const { color, text, radius, space } = useTheme();
  const { t } = useTranslation();

  useEffect(() => {
    if (toast === null) {
      return;
    }

    AccessibilityInfo.announceForAccessibility(
      toast.action === undefined
        ? toast.message
        : t("logging.toast.withAction", {
            label: toast.action.label,
            message: toast.message,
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
        alignItems: "center",
        bottom: insets.bottom + 112,
        left: 0,
        paddingHorizontal: space.lg,
        position: "absolute",
        right: 0,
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
              alignItems: "center",
              borderRadius: radius.pill,
              flexDirection: "row",
              gap: space.sm,
              minHeight: 48,
              paddingLeft: space.xl,
              paddingRight: toast.action === undefined ? space.xl : space.xs,
              paddingVertical: space.xxs,
            }}
          >
            <Text
              style={[
                text.label,
                { color: color.ink, flex: 1, paddingVertical: space.sm },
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
                  alignItems: "center",
                  justifyContent: "center",
                  minHeight: 44,
                  minWidth: 44,
                  paddingHorizontal: space.lg,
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
};
