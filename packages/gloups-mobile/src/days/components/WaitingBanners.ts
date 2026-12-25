import * as Alert from "@effect/ui-native/kit/Alert";
import * as Native from "@effect/ui-native/Native";
import type { OutboxState } from "@gloups/client/Outbox";
import { Waiting } from "@gloups/client/waiting";
import type { Language } from "@gloups/domain/rules/language";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { t } from "#i18n/index";
import { LegacyMeals, LostMeals } from "#sync/LegacyQueue";
import { bringsMeal, roots } from "#sync/writes";

import { AcknowledgeDropped, ForgetWaiting, SendWaiting } from "../commands.ts";
import { Banner } from "./Banner.ts";

const Message = UiSchema.TaggedEnum({
  PressedSend: {},
  PressedForget: { commandId: Schema.String },
  Answered: { commandId: Schema.String, forgets: Schema.Boolean },
  PressedGotIt: {},
});

const count = (meals: AsyncResult.AsyncResult<number, never>) =>
  meals.pipe(
    AsyncResult.value,
    Option.getOrElse(() => 0)
  );

/** What could not be sent, in one heading and one line. Null for nothing. */
const droppedWords = ({
  dropped,
  language,
  lost,
  unread,
}: Pick<OutboxState, "dropped" | "unread"> & {
  readonly language: Language;
  /** The meals of an earlier build among them. */
  readonly lost: number;
}) => {
  // What a dropped plan took with it is told with the plan.
  const gone = roots(Arr.map(dropped, ({ entry }) => entry));
  const total = gone.length + unread.length + lost;
  const reasons = {
    expired: t(language, "home.today.dropped.expired"),
    refused: t(language, "home.today.dropped.refused"),
  };
  const [first] = dropped;
  const reason =
    first === undefined
      ? null
      : reasons[first.reason === "Expired" ? "expired" : "refused"];

  if (total === 0) {
    return null;
  }

  // Nobody knows what a row was that cannot be read.
  if (Arr.isReadonlyArrayEmpty(unread) && Arr.every(gone, bringsMeal)) {
    return total === 1
      ? {
          body: t(language, "home.today.dropped.bodyOne", {
            reason: reason ?? reasons.refused,
          }),
          title: t(language, "home.today.dropped.titleOne"),
        }
      : {
          body: t(language, "home.today.dropped.bodyMany"),
          title: t(language, "home.today.dropped.titleMany", { count: total }),
        };
  }

  return total === 1
    ? {
        body: Arr.join(
          [
            ...Arr.fromNullishOr(reason),
            t(language, "home.today.dropped.changeBodyOne"),
          ],
          " "
        ),
        title: t(language, "home.today.dropped.changeOne"),
      }
    : {
        body: t(language, "home.today.dropped.changeBodyMany"),
        title: t(language, "home.today.dropped.changeMany", { count: total }),
      };
};

/**
 * The meals that wait for a network, to be sent now or given up, and what
 * could not be sent at all, until the person has read of it. A banner that
 * only waits is one nobody can do anything about.
 */
export const WaitingBanners = Native.component({
  name: "WaitingBanners",
  model: Schema.Null,
  message: Message,
  queries: {
    legacy: { query: LegacyMeals, args: () => ({}) },
    lost: { query: LostMeals, args: () => ({}) },
    outbox: { query: Waiting, args: () => ({}) },
  },
  reads: { app: Ambient },
}).make({
  init: () => null,
  update: {
    Answered: ($, { commandId, forgets }) =>
      forgets ? $.run(ForgetWaiting.make({ commandId })) : $.model,
    PressedForget: ($, { commandId }) => {
      const { language } = $.reads.app;

      return $.run(
        Alert.Alert.make({
          buttons: [
            {
              id: "cancel",
              style: "cancel",
              text: t(language, "common.cancel"),
            },
            {
              id: "forget",
              style: "destructive",
              text: t(language, "home.today.pending.forget"),
            },
          ],
          message: t(language, "home.today.pending.forgetMessage"),
          title: t(language, "home.today.pending.forgetTitle"),
        }).pipe(
          Command.map((pressed) =>
            Message.Answered({
              commandId,
              forgets: Result.getOrUndefined(pressed) === "forget",
            })
          )
        )
      );
    },
    PressedGotIt: ($) => $.run(AcknowledgeDropped.make()),
    PressedSend: ($) => $.run(SendWaiting.make()),
  },
  view: (h) => {
    const { language } = h.reads.app;

    return h.queries.outbox.pipe(
      AsyncResult.value,
      Option.match({
        onNone: () => h.view,
        onSome: ({ dropped, entries, unread }) => {
          const meals = Arr.filter(
            entries,
            (entry) => entry.committed === null && bringsMeal(entry)
          );
          const [oldest] = meals;
          const total = meals.length + count(h.queries.legacy);
          const lost = droppedWords({
            dropped,
            language,
            lost: count(h.queries.lost),
            unread,
          });

          return h.view.children(
            total > 0 &&
              Banner(h, {
                actions: [
                  {
                    id: "send",
                    label: t(language, "home.today.pending.send"),
                    onPress: Message.PressedSend(),
                    spoken: t(language, "home.today.pending.sendNow"),
                  },
                  // One an earlier build left cannot be given up from here.
                  ...(oldest === undefined
                    ? []
                    : [
                        {
                          id: "forget",
                          label: t(language, "home.today.pending.forget"),
                          onPress: Message.PressedForget({
                            commandId: oldest.commandId,
                          }),
                          spoken: t(language, "home.today.pending.forgetLabel"),
                          tone: "inkSecondary" as const,
                        },
                      ]),
                ],
                body: t(
                  language,
                  total === 1
                    ? "home.today.pending.bodyOne"
                    : "home.today.pending.bodyMany"
                ),
                icon: "clock",
                title: t(language, "home.today.pending.title", {
                  count: total,
                }),
              }).key("waiting"),
            lost !== null &&
              Banner(h, {
                ...lost,
                actions: [
                  {
                    id: "got it",
                    label: t(language, "home.today.dropped.gotIt"),
                    onPress: Message.PressedGotIt(),
                  },
                ],
                icon: "warning",
              }).key("dropped")
          );
        },
      })
    );
  },
});
