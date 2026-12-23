import * as Alert from "@effect/ui-native/kit/Alert";
import * as Linking from "@effect/ui-native/kit/Linking";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";

export const PRIVACY_URL = "https://gloups.app/privacy";

/** Apple's standard licence, which applies when an app publishes no terms of its own. */
export const TERMS_URL =
  "https://www.apple.com/legal/internet-services/itunes/dev/stdeula/";

/** The address the privacy page gives. */
export const CONTACT_EMAIL = "hello@gloups.app";

/**
 * Writes to `address`. iOS refuses a mailto: link on a phone with no mail app:
 * the address is then shown under `title`, for the person to copy.
 */
export const WriteTo = Command.make(
  "links.writeTo",
  { args: { address: Schema.String, title: Schema.String } },
  ({ address, title }) =>
    Linking.openURL(`mailto:${address}`).pipe(
      Effect.catch(() => Alert.alert({ message: address, title })),
      Effect.ignore
    )
);
