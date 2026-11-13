import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { Glass } from "@/components/glass";
import { Icon } from "@/components/icon";
import { OkButton } from "@/components/ok-button";
import { Tap } from "@/components/tap";
import { useSheetTop } from "@/lib/sheet";
import { useTheme } from "@/theme/use-theme";

/**
 * The top row of a screen presented as a sheet: a glass close button on the left, the title centred, then whatever sits right.
 * A screen that saves as it goes passes `done`: its one way out is the OK on the right, and the close button goes.
 */
export const SheetHeader = ({
  onClose,
  title,
  right,
  done = false,
}: {
  onClose: () => void;
  title?: string;
  right?: ReactNode;
  done?: boolean;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const sheetTop = useSheetTop();

  return (
    <View
      style={{
        alignItems: "center",
        flexDirection: "row",
        justifyContent: "space-between",
        minHeight: sheetTop + 44,
        paddingHorizontal: theme.space.lg,
        paddingTop: sheetTop,
      }}
    >
      {title !== undefined && (
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          style={[
            theme.text.bodyStrong,
            {
              bottom: 11,
              color: theme.color.ink,
              left: 72,
              position: "absolute",
              right: 72,
              textAlign: "center",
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
              color={theme.color.ink}
            />
          </Glass>
        </Tap>
      )}
      {done ? <OkButton compact onPress={onClose} /> : right}
    </View>
  );
};
