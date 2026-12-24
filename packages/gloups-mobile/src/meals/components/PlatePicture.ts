import { Image } from "@effect/ui-native/kit/Image";
import * as Native from "@effect/ui-native/Native";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as UiSchema from "effect/ui/UiSchema";

import { FindPhoto, imageOf, PhotoSource } from "#cards/FindPhoto";
import { Files } from "#native/services/Files";

import { shotName, shotsFolder } from "../shots.ts";
import { FILL } from "./look.ts";

/** Says where the picture just taken of a meal is, on this phone. */
export class FindShot extends Command.Service<FindShot>()("meals/FindShot", {
  args: { mealId: Schema.String },
  success: Schema.NullOr(Schema.String),
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      Files,
      (files) =>
        ({ mealId }) =>
          Effect.provideService(shotsFolder, Files, files).pipe(
            Effect.map((folder) => `${folder}${shotName(mealId)}`),
            Effect.orElseSucceed(() => null)
          )
    )
  );
}

const Message = UiSchema.TaggedEnum({
  FoundShot: { uri: Schema.NullOr(Schema.String) },
  /** This phone does not have it any more: the server does. */
  LostShot: {},
  FoundPhoto: { photo: Schema.NullOr(PhotoSource) },
});

/** The picture a meal is read from, filling the view around it. */
export const PlatePicture = Native.component({
  name: "PlatePicture",
  props: Schema.Struct({
    mealId: Schema.String,
    /** Where the server keeps it. */
    photo: Schema.String,
  }),
  model: Schema.Struct({
    shot: Schema.NullOr(Schema.String),
    photo: Schema.NullOr(PhotoSource),
  }),
  message: Message,
}).make({
  init: ($) =>
    $.set({ photo: null, shot: null }).run(
      FindShot.make({ mealId: $.props.mealId }).pipe(
        Command.map((uri) => Message.FoundShot({ uri }))
      )
    ),
  update: {
    FoundPhoto: ($, { photo }) => $.evolve({ photo: () => photo }),
    FoundShot: ($, { uri }) => $.evolve({ shot: () => uri }),
    LostShot: ($) =>
      $.evolve({ shot: () => null }).run(
        FindPhoto.make({ key: $.props.photo }).pipe(
          Command.map((photo) => Message.FoundPhoto({ photo }))
        )
      ),
  },
  view: (h, { photo, shot }) => {
    if (photo !== null) {
      return Image(h, { source: imageOf(photo) }).style(FILL);
    }

    return shot === null
      ? h.view
      : Image(h, { source: { uri: shot } })
          .on("error", Message.LostShot())
          .style(FILL);
  },
});
