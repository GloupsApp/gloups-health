import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { Glass } from "@/components/Glass";
import { Icon } from "@/components/Icon";
import { OkButton } from "@/components/OkButton";
import { Tap } from "@/components/Tap";
import { useSheetTop } from "@/lib/sheet";
import { useTheme } from "@/theme/useTheme";

/**
 * The top row of a screen presented as a sheet: a glass close button on the left, the title centred, then whatever sits right.
 * A screen that saves as it goes passes `done`: its one way out is the OK on the right, and the close button goes.
 */
export function SheetHeader({
  onClose,
  title,
  right,
  done = false,
}: {
  onClose: () => void;
  title?: string;
  right?: ReactNode;
  done?: boolean;
}) {
  const theme = useTheme();
  const { t } = useTranslation();
  const sheetTop = useSheetTop();

  return (
    <View
      style={{
        paddingTop: sheetTop,
        paddingHorizontal: theme.space.lg,
        minHeight: sheetTop + 44,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
      }}
    >
      {title !== undefined && (
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          style={[
            theme.text.bodyStrong,
            {
              position: "absolute",
              left: 72,
              right: 72,
              bottom: 11,
              textAlign: "center",
              color: theme.color.ink,
            },
          ]}
        >
          {title}
        </Text>
      )}
      {done ? (
        <View />
      ) : (
        <Tap onPress={onClose} accessibilityLabel={t("common.close")}>
          <Glass
            interactive
            fallback={theme.color.surface}
            style={{
              width: 44,
              height: 44,
              borderRadius: 22,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Icon
              name="close"
              size={17}
              weight="bold"
              color={theme.color.ink}
            />
          </Glass>
        </Tap>
      )}
      {done ? <OkButton compact onPress={onClose} /> : right}
    </View>
  );
}
