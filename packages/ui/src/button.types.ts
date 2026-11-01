export interface ButtonProps {
  /** A short, verb-led action. Also serves as the accessible name. */
  label: string;
  onPress: () => void;
  variant?: "primary" | "secondary" | "tertiary";
  tone?: "default" | "destructive";
  disabled?: boolean;
  /** Controlled by the caller; blocks interaction while work is pending. */
  loading?: boolean;
  loadingLabel?: string;
  fullWidth?: boolean;
  /** Omit to follow the device appearance. Useful for previews. */
  colorScheme?: "light" | "dark";
  testID?: string;
}
