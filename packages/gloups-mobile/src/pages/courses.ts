import * as Alert from "@effect/ui-native/kit/Alert";
import * as Share from "@effect/ui-native/kit/Share";
import * as Native from "@effect/ui-native/Native";
import { SavedShopping } from "@gloups/client/saved";
import { Waiting } from "@gloups/client/waiting";
import type { Draft } from "@gloups/client/Write";
import { CheckShoppingItem } from "@gloups/domain/Kitchen/CheckShoppingItem.command";
import { ClearShopping } from "@gloups/domain/Kitchen/ClearShopping.command";
import { RemoveShoppingItem } from "@gloups/domain/Kitchen/RemoveShoppingItem.command";
import { SetPantry } from "@gloups/domain/Kitchen/SetPantry.command";
import type { PersonId } from "@gloups/domain/Person.id";
import * as Arr from "effect/Array";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";
import * as Router from "effect/ui/Router";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { GloupMark } from "#drawings/GloupMark";
import { t } from "#i18n/index";
import { Glass } from "#kit/Glass";
import { Icon } from "#kit/Icon";
import { Scroll } from "#kit/Scroll";
import { Sheet } from "#kit/Sheet";
import { Tap } from "#kit/Tap";
import { Eyebrow, Heading, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import {
  Card,
  confirm,
  Line,
  sayTrouble,
  Tick,
  Ticked,
  Unreached,
} from "#plans/components/parts";
import { Now, onNow } from "#plans/now";
import { isUnreached, shoppingOf, toBuy } from "#plans/sheets";
import { SignedIn } from "#session/components/SignedIn";
import * as Commands from "#shopping/commands";
import { AddField } from "#shopping/components/AddField";
import {
  aboutLine,
  type AisleLines,
  aislesOf,
  nameAndQuantity,
  sharedText,
  type ShoppingLine,
} from "#shopping/lines";

import { AppRoute } from "../routes.ts";

const ids = Schema.Array(Schema.String);

const Message = UiSchema.TaggedEnum({
  ToldNow: { now: Now },
  PressedLine: { ids, checked: Schema.Boolean },
  HeldLine: { ids, name: Schema.String },
  AnsweredHeld: {
    ids,
    name: Schema.String,
    wanted: Schema.NullOr(Schema.Literals(["pantry", "remove"])),
  },
  Added: { name: Schema.String },
  PressedShare: { text: Schema.String },
  PressedClear: {},
  AnsweredClear: { sure: Schema.Boolean },
  PressedPantry: {},
  PressedShop: {},
  PressedRetry: {},
  PressedClose: {},
  /** A gesture was kept, or could not be. */
  Ended: { isKept: Schema.Boolean },
});
type Message = typeof Message.Type;

const Reload = Command.make("CoursesPage.reload", {}, () =>
  SavedShopping.invalidate()
);

const kept = Command.match({
  onFailure: () => Message.Ended({ isKept: false }),
  onSuccess: () => Message.Ended({ isKept: true }),
});

/** What the pantry takes: a word covers every line that has one starting with it. */
const PANTRY_WORD = 40;
const PANTRY_WORDS = 80;

/** Always at home from now on. A pantry that is full keeps what it was told last. */
const withPantry = (
  person: PersonId,
  pantry: readonly string[],
  name: string
): Draft => {
  const word = Str.trim(Str.slice(0, PANTRY_WORD)(Str.toLowerCase(name)));

  return {
    write: SetPantry.make({
      pantry: Arr.takeRight(Arr.append(pantry, word), PANTRY_WORDS),
      person,
    }),
  };
};

const Row = (
  h: Look<Message>,
  { index, line }: { readonly index: number; readonly line: ShoppingLine }
) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);
  const { alternative, checked, ids: items, key, name, usedFor } = line;
  const about = aboutLine({ alternative, language, usedFor });
  const isForTonight = line.tonight && !checked;
  const hold = Message.HeldLine({ ids: items, name });

  return Tap(h, {
    id: key,
    onLongPress: hold,
    onPress: Message.PressedLine({ checked: !checked, ids: items }),
    state: { checked },
  })
    .key(key)
    .props({
      accessibilityActions: [
        {
          label: t(language, "planning.courses.row.action"),
          name: "longpress",
        },
      ],
      accessibilityHint: t(language, "planning.courses.row.hint"),
      accessibilityLabel: isForTonight
        ? t(language, "planning.courses.row.tonightA11y", { name })
        : name,
      role: "checkbox",
    })
    .on("accessibilityAction", () => hold)
    .style({
      alignItems: "center",
      flexDirection: "row",
      gap: space.md,
      paddingLeft: space.lg,
    })
    .children(
      Tick(h, { on: checked }),
      Line(h, index)
        .style({ gap: space.sm })
        .children(
          h.view
            .style({ flex: 1 })
            .children(
              Ticked(h, { on: checked }).children(nameAndQuantity(line)),
              !checked &&
                about !== "" &&
                Text(h, "caption", "inkSecondary")
                  .prop("numberOfLines", 2)
                  .children(about)
            ),
          isForTonight &&
            Text(h, "meta", "accentText").children(
              t(language, "planning.courses.row.tonight")
            )
        )
    );
};

/** What can be done with the whole list, in the sheet's corner. */
const Actions = (
  h: Look<Message>,
  {
    aisles,
    left,
  }: { readonly aisles: readonly AisleLines[]; readonly left: number }
) => {
  const { language, scheme } = h.reads.app;
  const { color, radius, space } = theme(scheme);

  const pill = (label: string, icon?: "share") =>
    Glass(h, { interactive: true })
      .style({
        alignItems: "center",
        borderRadius: radius.pill,
        flexDirection: "row",
        gap: 6,
        minHeight: 44,
        paddingHorizontal: 14,
      })
      .children(
        icon !== undefined && Icon({ color: color.ink, name: icon, size: 16 }),
        Text(h, "label").prop("maxFontSizeMultiplier", 1.3).children(label)
      );

  return h.view.style({ flexDirection: "row", gap: space.sm }).children(
    left > 0 &&
      Tap(h, {
        id: "share",
        onPress: () =>
          Message.PressedShare({ text: sharedText({ aisles, language }) }),
      })
        .prop("accessibilityLabel", t(language, "planning.courses.share.a11y"))
        .children(pill(t(language, "planning.courses.share.label"), "share")),
    Tap(h, { id: "clear", onPress: Message.PressedClear() })
      .prop("accessibilityLabel", t(language, "planning.courses.clear.a11y"))
      .children(pill(t(language, "planning.courses.clear.label")))
  );
};

/**
 * The list, aisle by aisle in the order a shop is walked, what tonight needs
 * tagged. Nothing empties itself: clearing is the person's own gesture.
 */
export const CoursesPageNoDeps = Native.component({
  name: "CoursesPage",
  /** The clock is null until it is read. */
  model: Schema.Struct({ now: Schema.NullOr(Now) }),
  message: Message,
  reads: { app: Ambient, person: SignedIn },
  queries: {
    outbox: { query: Waiting, args: () => ({}) },
    shopping: {
      query: SavedShopping,
      args: ({ reads }) => ({ person: reads.person }),
    },
  },
}).make({
  init: () => ({ now: null }),
  subscriptions: () => [onNow((now) => Message.ToldNow({ now }))],
  update: {
    Added: ($, { name }) =>
      $.run(Commands.AddLine.make({ name, person: $.reads.person }).pipe(kept)),
    AnsweredClear: ($, { sure }) =>
      sure
        ? $.run(
            Commands.KeepAll.make({
              drafts: [
                {
                  write: ClearShopping.make({
                    onlyChecked: false,
                    person: $.reads.person,
                  }),
                },
              ],
            }).pipe(kept)
          )
        : $.model,
    AnsweredHeld: ($, { ids: items, name, wanted }) => {
      const { person } = $.reads;
      const { outbox, shopping } = $.queries;

      if (wanted === null) {
        return $.model;
      }

      const removed = Arr.map(items, (itemId): Draft => ({
        write: RemoveShoppingItem.make({ itemId, person }),
      }));
      const { pantry } = shoppingOf({ outbox, person, shopping });

      return $.run(
        Commands.KeepAll.make({
          drafts:
            wanted === "pantry"
              ? [withPantry(person, pantry, name), ...removed]
              : removed,
        }).pipe(kept)
      );
    },
    Ended: ($, { isKept }) =>
      isKept ? $.model : $.run(sayTrouble($.reads.app.language, "unknown")),
    HeldLine: ($, { ids: items, name }) => {
      const { language } = $.reads.app;

      return $.run(
        Alert.Alert.make({
          buttons: [
            {
              id: "pantry",
              // Kept at home for good: off the list now, and never put back on.
              text: t(language, "planning.courses.hold.pantry"),
            },
            {
              id: "remove",
              style: "destructive",
              text: t(language, "planning.courses.hold.remove"),
            },
            {
              id: "cancel",
              style: "cancel",
              text: t(language, "common.cancel"),
            },
          ],
          title: name,
        }).pipe(
          Command.map((pressed) => {
            const wanted = Result.getOrUndefined(pressed);

            return Message.AnsweredHeld({
              ids: items,
              name,
              wanted:
                wanted === "pantry" || wanted === "remove" ? wanted : null,
            });
          })
        )
      );
    },
    PressedClear: ($) => {
      const { language } = $.reads.app;

      return $.run(
        confirm({
          confirm: t(language, "planning.courses.clear.confirm"),
          keep: t(language, "common.cancel"),
          message: t(language, "planning.courses.clear.message"),
          title: t(language, "planning.courses.clear.title"),
        }).pipe(
          Command.map((pressed) =>
            Message.AnsweredClear({
              sure: Result.getOrUndefined(pressed) === "confirm",
            })
          )
        )
      );
    },
    PressedClose: ($) => $.run(Router.Back.make({}).pipe(Command.asNoop)),
    PressedLine: ($, { checked, ids: items }) =>
      $.run(
        Commands.KeepAll.make({
          drafts: Arr.map(items, (itemId) => ({
            write: CheckShoppingItem.make({
              checked,
              itemId,
              person: $.reads.person,
            }),
          })),
        }).pipe(kept)
      ),
    PressedPantry: ($) => $.run(AppRoute.Kitchen.push().pipe(Command.asNoop)),
    PressedRetry: ($) => $.run(Reload.make({}).pipe(Command.asNoop)),
    PressedShare: ($, { text }) =>
      $.run(
        Share.Share.make({
          message: text,
          title: t($.reads.app.language, "planning.courses.share.title"),
        }).pipe(Command.asNoop)
      ),
    PressedShop: ($) =>
      $.run(
        AppRoute.Scanner.push({ search: { mode: "shop" } }).pipe(Command.asNoop)
      ),
    ToldNow: ($, { now }) => $.evolve({ now: () => now }),
  },
  view: (h, { now }) => {
    const { person } = h.reads;
    const { language, scheme } = h.reads.app;
    const { space } = theme(scheme);
    const { outbox, shopping } = h.queries;
    const list = shoppingOf({ outbox, person, shopping });
    const { items, pantry } = list;
    const left = toBuy(list);
    const aisles = aislesOf({ items, language, today: now?.date ?? "" });
    const isEmpty = items.length === 0;
    const isLost = isUnreached(shopping);
    // Nobody can say yet that there is nothing to buy.
    const isUnread = isEmpty && (isLost || AsyncResult.isInitial(shopping));

    const about = isEmpty
      ? t(language, "planning.courses.nothing")
      : t(
          language,
          left === 1
            ? "planning.courses.leftOne"
            : "planning.courses.leftOther",
          { left, total: items.length }
        );

    // Under the cards the notes line up with the rows; with no card, with the text above.
    const Note = () =>
      Text(h, "caption", "inkSecondary").style({
        paddingHorizontal: isEmpty ? 0 : space.lg,
      });

    const body = Scroll(h, { sheet: true })
      .contentContainerStyle({
        gap: space.xl,
        paddingBottom: 32,
        paddingTop: space.xs,
      })
      .children(
        h.view
          .style({ gap: space.xxs })
          .children(
            Heading(h, "title").children(t(language, "planning.courses.title")),
            !isUnread && Text(h, "body", "inkSecondary").children(about)
          ),
        isLost && Unreached(h, { onRetry: Message.PressedRetry() }),
        Arr.map(aisles, ({ aisle, lines }) =>
          h.view
            .key(aisle)
            .style({ gap: 6 })
            .children(
              Eyebrow(h)
                .style({ paddingHorizontal: space.lg })
                .children(t(language, `planning.courses.aisles.${aisle}`)),
              Card(h).children(
                Arr.map(lines, (line, index) => Row(h, { index, line }))
              )
            )
        ),
        isEmpty &&
          !isUnread &&
          h.view
            .style({
              alignItems: "center",
              gap: space.sm,
              paddingHorizontal: space.xl,
            })
            .children(
              GloupMark(h, { props: { enter: true, size: 64 } }),
              Text(h, "body", "inkSecondary")
                .style({ textAlign: "center" })
                .children(t(language, "planning.courses.empty"))
            ),
        h.view.style({ gap: space.sm }).children(
          !isEmpty && Note().children(t(language, "planning.courses.holdTip")),
          pantry.length > 0 &&
            Tap(h, { id: "pantry", onPress: Message.PressedPantry() })
              .prop(
                "accessibilityLabel",
                t(language, "planning.courses.pantryA11y")
              )
              .style({ justifyContent: "center", minHeight: 44 })
              .children(
                Note().children(
                  t(language, "planning.courses.pantry", {
                    items: Arr.join(pantry, ", "),
                  })
                )
              )
        )
      );

    return Sheet(h, {
      children: [
        body,
        AddField(h, {
          onEmit: {
            Added: ({ name }) => Message.Added({ name }),
            Shopped: () => Message.PressedShop(),
          },
          props: { shops: !isEmpty },
        }),
      ],
      onClose: Message.PressedClose(),
      right: !isEmpty && Actions(h, { aisles, left }),
    });
  },
});

export const CoursesPage = CoursesPageNoDeps.pipe(
  Component.provide(Commands.layer)
);
