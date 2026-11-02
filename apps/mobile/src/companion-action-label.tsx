import * as nativeModifiers from "@expo/ui/swift-ui/modifiers";
import { Text as NativeText } from "@gloups/ui";
import { Platform, StyleSheet } from "react-native";

const styles = StyleSheet.create({
  label: { paddingVertical: 10 },
  text: { textAlign: "center" },
});

const labelModifiers =
  Platform.OS === "ios"
    ? [
        nativeModifiers.frame({ maxWidth: Infinity, minHeight: 44 }),
        nativeModifiers.contentShape(nativeModifiers.shapes.rectangle()),
      ]
    : [];

export const CompanionActionLabel = ({
  children,
  color,
}: {
  children: string;
  color: string;
}) => (
  <NativeText
    modifiers={labelModifiers}
    style={styles.label}
    textStyle={{ ...styles.text, color }}
  >
    {children}
  </NativeText>
);
