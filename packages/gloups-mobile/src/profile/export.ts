import * as Share from "@effect/ui-native/kit/Share";
import * as Native from "@effect/ui-native/Native";
import { assembleExport } from "@gloups/domain/Export/assemble-export";
import { GloupsApi } from "@gloups/domain/GloupsApi.api";
import { dayKey } from "@gloups/domain/rules/calendar";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import * as Command from "effect/ui/Command";

import { Files } from "#native/services/Files";
import { overServices } from "#session/services/over-services";
import { EXPORTS } from "#session/services/phone-change";
import { SignInServer } from "#session/services/SignInServer";
import { phoneZone } from "#sync/moments";

/** How much text Android hands from one app to another. */
const MOST_TEXT = 200_000;

/** Everything the server keeps of this person, a month at a time. */
const wholeJournal = Effect.fnUntraced(function* (token: Redacted.Redacted) {
  const api = yield* GloupsApi.Client;
  const server = yield* SignInServer;
  const createdAt = yield* server.createdAt(token);
  const account = yield* api.ExportAccount({});
  const months = yield* Effect.forEach(
    account.months,
    (month) => api.ExportMonth({ month }),
    { concurrency: 4 }
  );
  const exchanges = yield* Stream.runCollect(api.ExportCoach.entries({}));
  const exportedAt = yield* Clock.currentTimeMillis;

  return yield* Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))(
    assembleExport({ account, createdAt, exchanges, exportedAt, months })
  );
});

/** Hands the file to the phone's share sheet, and leaves no copy of it. */
const shareFile = Effect.fnUntraced(function* (json: string) {
  const files = yield* Files;
  const now = yield* Clock.currentTimeMillis;
  const zone = yield* phoneZone;
  const folder = `${yield* files.cache}${EXPORTS}/`;
  const url = `${folder}gloups-${dayKey(now, zone)}.json`;

  yield* files
    .makeDirectory(folder)
    .pipe(
      Effect.andThen(files.write(url, json)),
      Effect.andThen(Share.share({ url })),
      Effect.ensuring(Effect.ignore(files.remove(folder)))
    );
});

const exportJournal = Effect.fn("exportJournal")(function* (
  token: Redacted.Redacted
) {
  const { os } = yield* Native.Device;
  const json = yield* wholeJournal(token);

  // Android's sheet takes words and no file.
  if (os === "android") {
    return Str.length(json) > MOST_TEXT
      ? yield* Effect.fail("tooLong" as const)
      : yield* Share.share({ message: json, title: "Gloups" });
  }

  return yield* shareFile(json);
});

export const ExportFailure = Schema.Literals(["failed", "tooLong"]);

/** The person's whole journal, which they keep where they like. */
export class ExportJournal extends Command.Service<ExportJournal>()(
  "profile/ExportJournal",
  {
    success: Schema.Void,
    /** They can try again, but for a journal Android will not carry. */
    error: ExportFailure,
  }
) {
  static readonly layer = ({ token }: { readonly token: Redacted.Redacted }) =>
    this.toLayer(
      overServices(() =>
        exportJournal(token).pipe(
          Effect.asVoid,
          Effect.catchCause((cause) =>
            Effect.fail(
              cause.pipe(
                Cause.findErrorOption,
                Option.exists((error) => error === "tooLong")
              )
                ? ("tooLong" as const)
                : ("failed" as const)
            )
          )
        )
      )
    );
}
