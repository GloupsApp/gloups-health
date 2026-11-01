import {
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { useCatalogTheme } from "../catalog-theme";

export interface GuideSection {
  title: string;
  paragraphs: readonly string[];
  code?: string;
  link?: { label: string; url: string };
}

const styles = StyleSheet.create({
  body: { fontSize: 15, lineHeight: 23 },
  code: {
    borderRadius: 12,
    fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
    fontSize: 12,
    lineHeight: 20,
    padding: 16,
  },
  heading: { fontSize: 18, fontWeight: "600", lineHeight: 26 },
  link: { justifyContent: "center", minHeight: 48 },
  page: { gap: 28 },
  section: { gap: 10 },
});

export const Guide = ({ sections }: { sections: readonly GuideSection[] }) => {
  const { palette } = useCatalogTheme();

  return (
    <View style={styles.page}>
      {sections.map((section) => (
        <View key={section.title} style={styles.section}>
          <Text
            accessibilityRole="header"
            style={[styles.heading, { color: palette.ink }]}
          >
            {section.title}
          </Text>
          {section.paragraphs.map((paragraph) => (
            <Text
              key={paragraph}
              style={[styles.body, { color: palette.muted }]}
            >
              {paragraph}
            </Text>
          ))}
          {section.code !== undefined && (
            <Text
              selectable
              style={[
                styles.code,
                { backgroundColor: palette.surface, color: palette.ink },
              ]}
            >
              {section.code}
            </Text>
          )}
          {section.link !== undefined && (
            <Pressable
              accessibilityRole="link"
              onPress={() => {
                if (section.link !== undefined) {
                  void Linking.openURL(section.link.url);
                }
              }}
              style={styles.link}
            >
              <Text style={[styles.body, { color: palette.protein }]}>
                {section.link.label}
              </Text>
            </Pressable>
          )}
        </View>
      ))}
    </View>
  );
};
