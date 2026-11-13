import { isValidElement } from "react";
import type { ReactElement, ReactNode } from "react";
import { Modal, Pressable, Text, View } from "react-native";
import type { DimensionValue } from "react-native";
import { initialWindowMetrics } from "react-native-safe-area-context";

import { OkButton } from "@/components/ok-button";
import { useTheme } from "@/theme/use-theme";

/** The window's own inset: inside a tab, the screen's bottom inset also counts the tab bar the sheet covers. */
const HOME_INDICATOR = initialWindowMetrics?.insets.bottom ?? 0;

/**
 * A detached sheet floating over the screen, inset from its edges the way iOS
 * shows a sheet at its smallest height, closed by its OK, the dimmed backdrop or the
 * VoiceOver escape gesture. The backdrop is a plain Pressable: it must not
 * give under the finger, and VoiceOver reaches the OK instead.
 */
export const BottomSheet = ({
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
  title?: string | ReactElement | false | null;
  /** Defaults to the card colour; pass the background when the content is made of cards. */
  background?: string;
  maxHeight?: DimensionValue;
  gap?: number;
  children: ReactNode;
}) => {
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
        style={{ backgroundColor: theme.overlay.backdrop, flex: 1 }}
      />
      <View
        accessibilityViewIsModal
        onAccessibilityEscape={onClose}
        style={{
          backgroundColor: background ?? theme.color.card,
          borderCurve: "continuous",
          borderRadius: theme.radius.sheet,
          gap,
          marginBottom: 8,
          marginHorizontal: 8,
          maxHeight,
          paddingBottom:
            Math.max(HOME_INDICATOR - 8 - theme.space.md, 0) + theme.space.md,
          paddingHorizontal: theme.space.xl,
          paddingTop: theme.space.sm,
          shadowColor: "#000000",
          shadowOffset: { height: 8, width: 0 },
          shadowOpacity: 0.18,
          shadowRadius: 24,
        }}
      >
        <View
          style={{
            alignItems: "center",
            left: 0,
            position: "absolute",
            right: 0,
            top: 5,
          }}
        >
          <View
            style={{
              backgroundColor: theme.color.inkTertiary,
              borderRadius: theme.radius.pill,
              height: 5,
              opacity: 0.35,
              width: 36,
            }}
          />
        </View>
        <View
          style={{
            alignItems: "center",
            flexDirection: "row",
            gap: theme.space.md,
            marginTop: theme.space.sm,
            minHeight: 44,
          }}
        >
          <View style={{ flex: 1 }}>
            {title === undefined ||
            title === null ||
            title === false ||
            isValidElement(title) ? (
              title
            ) : (
              <Text
                accessibilityRole="header"
                style={[theme.text.heading, { color: theme.color.ink }]}
              >
                {title}
              </Text>
            )}
          </View>
          <OkButton compact onPress={onClose} />
        </View>
        {children}
      </View>
    </Modal>
  );
};
