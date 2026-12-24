import * as Native from "@effect/ui-native/Native";
import { shownFavorites } from "@gloups/client/overlay";
import { SavedFavorites, SavedHabits, SavedMe } from "@gloups/client/saved";
import { Waiting } from "@gloups/client/waiting";
import * as Arr from "effect/Array";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { HabitRow } from "#cards/HabitRow";
import { t } from "#i18n/index";
import { Eyebrow, Text } from "#kit/Text";
import { theme } from "#kit/theme";
import { SignedIn } from "#session/components/SignedIn";

import { LogKnown, Told } from "../commands.ts";
import { answers, entriesOf, mealsOf, sheetOf } from "../saved.ts";
import { Known, usuals } from "../usual.ts";
import { Card } from "./look.ts";

const Message = UiSchema.TaggedEnum({
  Pressed: { id: Schema.String, known: Known },
  Logged: { told: Told },
  Failed: {},
});

export const UsualMealsEvents = UiSchema.TaggedEnum({
  /** One is logged: `told` is for a toast, once the page is gone. */
  Logged: { told: Told },
});

/**
 * What this person logs again and again, each one press away and with no
 * model: logging is the first thing people give up on.
 */
export const UsualMeals = Native.component({
  name: "UsualMeals",
  props: Schema.Struct({
    /** `panel` fills a card that is there, `group` draws its own under a title. */
    as: Schema.Literals(["group", "panel"]),
  }),
  model: Schema.Struct({
    /** The one on its way: one goes at a time. */
    logging: Schema.NullOr(Schema.String),
    failed: Schema.Boolean,
  }),
  message: Message,
  events: UsualMealsEvents,
  reads: { app: Ambient, person: SignedIn },
  queries: {
    favorites: {
      query: SavedFavorites,
      args: ({ reads }) => ({ person: reads.person }),
    },
    habits: {
      query: SavedHabits,
      args: ({ reads }) => ({ person: reads.person }),
    },
    me: { query: SavedMe, args: ({ reads }) => ({ person: reads.person }) },
    outbox: { query: Waiting, args: () => ({}) },
  },
}).make({
  init: () => ({ failed: false, logging: null }),
  update: {
    Failed: ($) => $.set({ failed: true, logging: null }),
    Logged: ($, { told }) =>
      $.evolve({ logging: () => null }).emit(UsualMealsEvents.Logged({ told })),
    // Two presses can come before the rows are drawn as disabled.
    Pressed: ($, { id, known }) =>
      $.model.logging === null
        ? $.set({ failed: false, logging: id }).run(
            LogKnown.make({
              known,
              language: $.reads.app.language,
              online: answers($.queries.me),
              person: $.reads.person,
            }).pipe(
              Command.match({
                onFailure: () => Message.Failed(),
                onSuccess: (told) => Message.Logged({ told }),
              })
            )
          )
        : $.model,
  },
  view: (h, { failed, logging }) => {
    const { app, person } = h.reads;
    const { language, scheme } = app;
    const { space } = theme(scheme);
    const { favorites, habits, outbox } = h.queries;
    const isPanel = h.props.as === "panel";

    const found = usuals({
      favorites: shownFavorites({
        entries: entriesOf(outbox),
        person,
        sheet: sheetOf(favorites),
      }).favorites,
      language,
      meals: mealsOf(habits),
    });
    const rows = Arr.map(found, (usual, index) =>
      HabitRow(h, {
        divider: index > 0,
        habit: usual,
        logging,
        onLog: Message.Pressed({ id: usual.id, known: usual.known }),
      }).key(usual.id)
    );
    const trouble = Text(h, "caption", "danger")
      .prop("role", "alert")
      .children(t(language, "logging.log.habitFailed"));

    if (isPanel) {
      return Arr.isReadonlyArrayEmpty(rows)
        ? Text(h, "caption", "inkSecondary")
            .style({ paddingRight: space.lg, paddingVertical: space.md })
            .children(t(language, "logging.camera.noHabits"))
        : h.scroll
            .prop("showsVerticalScrollIndicator", false)
            .style({ maxHeight: 280 })
            .children(
              failed &&
                trouble.style({ paddingRight: space.lg, paddingTop: 10 }),
              rows
            );
    }

    return Arr.isReadonlyArrayEmpty(rows)
      ? // Out of the layout, or the page would leave a gap on each side of it.
        h.view.style({ display: "none" })
      : h.view
          .style({ gap: space.sm })
          .children(
            Eyebrow(h)
              .style({ marginLeft: space.lg })
              .children(t(language, "logging.log.habits")),
            Card(h).style({ paddingLeft: space.lg }).children(rows),
            failed && trouble.style({ marginLeft: space.lg })
          );
  },
});
