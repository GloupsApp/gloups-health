import * as Native from "@effect/ui-native/Native";
import { PersonId } from "@gloups/domain/Person.id";
import {
  Instant,
  IsoDate,
  localMinuteOfDay,
} from "@gloups/domain/rules/calendar";
import { daySummary } from "@gloups/domain/rules/day";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { t } from "#i18n/index";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { theme } from "#kit/theme";

import { present, presentOf } from "../queries.ts";
import { followUps, Suggestion, suggestionsFor } from "../suggestions.ts";

const Message = UiSchema.TaggedEnum({ Pressed: { suggestion: Suggestion } });

export const SuggestionsEvents = UiSchema.TaggedEnum({
  Picked: { suggestion: Suggestion },
});

/** The next questions, one press each, in a row above the field. */
export const Suggestions = Native.component({
  name: "Suggestions",
  props: Schema.Struct({
    person: PersonId,
    today: IsoDate,
    now: Instant,
    /** The phone's clock. */
    zone: Schema.String,
    /** What the conversation has asked already. None yet, and all of them show. */
    asked: Schema.Array(Schema.String),
  }),
  model: Schema.Null,
  message: Message,
  events: SuggestionsEvents,
  reads: { app: Ambient },
  queries: present,
}).make({
  init: () => null,
  update: {
    Pressed: ($, { suggestion }) =>
      $.emit(SuggestionsEvents.Picked({ suggestion })),
  },
  view: (h) => {
    const { language, scheme } = h.reads.app;
    const { color, radius } = theme(scheme);
    const { asked, now, today, zone } = h.props;
    const known = Option.getOrNull(
      presentOf({ ...h.props, queries: h.queries })
    );

    const suggestions = suggestionsFor({
      hour: localMinuteOfDay(now, zone) / 60,
      language,
      skipped: known?.body.profile?.skippedMoments ?? [],
      summary:
        known === null ? null : daySummary({ ...known, date: today, now }),
    });

    return h.scroll
      .props({
        horizontal: true,
        keyboardShouldPersistTaps: "handled",
        showsHorizontalScrollIndicator: false,
      })
      .style({ flexGrow: 0, marginHorizontal: -12 })
      .contentContainerStyle({
        gap: 6,
        paddingHorizontal: 12,
        paddingVertical: 4,
      })
      .children(
        Arr.map(
          asked.length === 0 ? suggestions : followUps({ asked, suggestions }),
          (suggestion) =>
            Tap(h, {
              hitSlop: 4,
              id: suggestion.label,
              onPress: Message.Pressed({ suggestion }),
            })
              .key(suggestion.label)
              .props({
                accessibilityHint: t(
                  language,
                  suggestion.draft === undefined
                    ? "planning.coach.chips.sendHint"
                    : "planning.coach.chips.draftHint"
                ),
                accessibilityLabel: suggestion.label,
              })
              .style({
                backgroundColor: color.card,
                borderRadius: radius.pill,
                justifyContent: "center",
                minHeight: 36,
                paddingHorizontal: 13,
              })
              .children(
                Text(h, "meta", "accentText").children(suggestion.label)
              )
        )
      );
  },
});
