import { useTranslation } from "react-i18next";

import { Button } from "@/components/button";

/**
 * The way out of a screen or sheet whose choices save as they are made:
 * without it, people hunt for a confirmation that already happened.
 * Compact sits in a sheet's top row; the full one closes a screen.
 */
export const OkButton = ({
  onPress,
  compact = false,
}: {
  onPress: () => void;
  compact?: boolean;
}) => {
  const { t } = useTranslation();

  return compact ? (
    <Button
      label={t("common.ok")}
      onPress={onPress}
      variant="secondary"
      size="compact"
      style={{ minWidth: 64 }}
    />
  ) : (
    <Button label={t("common.ok")} onPress={onPress} />
  );
};
