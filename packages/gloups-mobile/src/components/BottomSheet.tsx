import type { ReactNode } from "react";
import {
  Modal,
  Pressable,
  Text,
  View,
  type DimensionValue,
} from "react-native";
import { initialWindowMetrics } from "react-native-safe-area-context";

import { OkButton } from "@/components/OkButton";
import { useTheme } from "@/theme/useTheme";

/** The window's own inset: inside a tab, the screen's bottom inset also counts the tab bar the sheet covers. */
const HOME_INDICATOR = initialWindowMetrics?.insets.bottom ?? 0;

/**
 * A detached sheet floating over the screen, inset from its edges the way iOS
 * shows a sheet at its smallest height, closed by its OK, the dimmed backdrop or the
 * VoiceOver escape gesture. The backdrop is a plain Pressable: it must not
 * give under the finger, and VoiceOver reaches the OK instead.
 */
export function BottomSheet({
  visible,
  onClose,
  onDismiss,
  title,
  background,
  maxHeight = "90%",
  gap = 12,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  onDismiss?: () => void;
  /** Heads the sheet on the OK's row: a string becomes the heading, anything else is laid out as given. */
  title?: ReactNode;
  /** Defaults to the card colour; pass the background when the content is made of cards. */
  background?: string;
  maxHeight?: DimensionValue;
  gap?: number;
  children: ReactNode;
}) {
  const theme = useTheme();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      onDismiss={onDismiss}
    >
      <Pressable
        onPress={onClose}
        accessible={false}
        importantForAccessibility="no"
        style={{ flex: 1, backgroundColor: theme.overlay.backdrop }}
      />
      <View
        accessibilityViewIsModal
        onAccessibilityEscape={onClose}
        style={{
          maxHeight,
          marginHorizontal: 8,
          marginBottom: 8,
          backgroundColor: background ?? theme.color.card,
          borderRadius: theme.radius.sheet,
          borderCurve: "continuous",
          paddingHorizontal: theme.space.xl,
          paddingTop: theme.space.sm,
          paddingBottom:
            Math.max(HOME_INDICATOR - 8 - theme.space.md, 0) + theme.space.md,
          gap,
          shadowColor: "#000000",
          shadowOpacity: 0.18,
          shadowRadius: 24,
          shadowOffset: { width: 0, height: 8 },
        }}
      >
        <View
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: 5,
            alignItems: "center",
          }}
        >
          <View
            style={{
              width: 36,
              height: 5,
              borderRadius: theme.radius.pill,
              backgroundColor: theme.color.inkTertiary,
              opacity: 0.35,
            }}
          />
        </View>
        <View
          style={{
            minHeight: 44,
            marginTop: theme.space.sm,
            flexDirection: "row",
            alignItems: "center",
            gap: theme.space.md,
          }}
        >
          <View style={{ flex: 1 }}>
            {typeof title === "string" ? (
              <Text
                accessibilityRole="header"
                style={[theme.text.heading, { color: theme.color.ink }]}
              >
                {title}
              </Text>
            ) : (
              title
            )}
          </View>
          <OkButton compact onPress={onClose} />
        </View>
        {children}
      </View>
    </Modal>
  );
}
