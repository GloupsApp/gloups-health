import * as AccessibilityInfo from "@effect/ui-native/kit/AccessibilityInfo";
import { ActivityIndicator } from "@effect/ui-native/kit/ActivityIndicator";
import * as Alert from "@effect/ui-native/kit/Alert";
import * as Native from "@effect/ui-native/Native";
import { SavedBody, stateOf } from "@gloups/client/saved";
import type { BodyState } from "@gloups/domain/Body/Body.state";
import { dayKey } from "@gloups/domain/rules/calendar";
import type { Language } from "@gloups/domain/rules/language";
import {
  type Goal,
  MAX_GAIN_SHARE,
  usualActivity,
} from "@gloups/domain/rules/nutrition";
import { progressReport } from "@gloups/domain/rules/progress-report";
import * as Arr from "effect/Array";
import * as Equal from "effect/Equal";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import type * as Query from "effect/ui/Query";
import * as Router from "effect/ui/Router";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { Unsaved } from "#ambient/components/Unsaved";
import { ExpectingNote } from "#cards/ExpectingNote";
import { SourcesLink } from "#cards/SourcesLink";
import { formatArrival } from "#format/progress-format";
import { formatDecimal } from "#i18n/format";
import { t } from "#i18n/index";
import { AboveKeyboard } from "#kit/AboveKeyboard";
import { Button } from "#kit/Button";
import { makeRoom } from "#kit/motion";
import { Scroll } from "#kit/Scroll";
import { Segmented } from "#kit/Segmented";
import { sheetTop } from "#kit/Sheet";
import { Tap } from "#kit/Tap";
import { Eyebrow, Heading, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import { LARGEST_IN_BAR } from "#kit/typography";
import { BudgetCard } from "#profile/components/BudgetCard";
import { Details, Panel } from "#profile/components/Details";
import { GoalCard } from "#profile/components/GoalCard";
import { PaceCard } from "#profile/components/PaceCard";
import {
  budgetOf,
  Change,
  changed,
  changesIn,
  draftOf,
  gentlePace,
  isSavable,
  isTooFast,
  type Limits,
  limitsOf,
  ProfileDraft,
  rebased,
  suggestedTarget,
} from "#profile/draft";
import { ratesOf } from "#profile/rates";
import { HoldProfile, Said, SaveProfile } from "#profile/save";
import { SignedIn } from "#session/components/SignedIn";
import { AskAgain } from "#session/refresh";
import { PhoneTime, ReadTime } from "#sync/clock";

import { AppRoute } from "../../routes.ts";
import { Opening } from "../Opening.ts";
import { Unavailable } from "../Unavailable.ts";

const Message = UiSchema.TaggedEnum({
  Started: { moment: PhoneTime },
  /** The server's profile came, or changed. */
  Learned: {},
  Changed: { change: Change },
  Toggled: { panel: Panel },
  PressedLinkHealth: {},
  PressedSave: {},
  /** The server has it, as this version. */
  Taken: { version: Schema.Int },
  /** This phone holds it too, or is no longer waited for. */
  Held: {},
  /** What was over this page is gone. */
  Uncovered: {},
  NotSaved: {},
  PressedClose: {},
  PressedRetry: {},
  /** What opens over this page is there, or not. */
  Passed: {},
  /** They tried to leave with changes the sheet would lose. */
  Leaving: { attempt: Router.Attempt },
  Answered: { attempt: Router.Attempt, discards: Schema.Boolean },
});
type Message = typeof Message.Type;

const Model = Schema.Struct({
  moment: Schema.NullOr(PhoneTime),
  /** The profile as the server has it, and as they changed it. */
  form: Schema.NullOr(
    Schema.Struct({ draft: ProfileDraft, saved: ProfileDraft })
  ),
  open: Schema.NullOr(Panel),
  /** What they saved, until this phone holds it. */
  sent: Schema.NullOr(Said),
  /**
   * "taken" by the server, it is saved, and only this phone is waited for. Once
   * "done", the page leaves as soon as nothing is over it.
   */
  saving: Schema.Literals(["no", "now", "failed", "taken", "done"]),
  /** The sources are about to open over this page, which loses nothing by it. */
  passing: Schema.Boolean,
});

const Props = Schema.Struct({
  /** Whether another screen is over it: closing that one leaves this one. */
  covered: Schema.Boolean,
});

type Saving = (typeof Model.Type)["saving"];

const isBusy = (saving: Saving): boolean =>
  saving === "now" || saving === "taken";

/** Whether leaving now would lose what they changed. */
const holds = (
  { form, passing }: typeof Model.Type,
  { covered }: typeof Props.Type
): boolean =>
  form !== null &&
  !passing &&
  !covered &&
  !Equal.equals(form.draft, form.saved);

const SOURCES = AppRoute.Sources.href();

const back = Router.Back.make({}).pipe(Command.asNoop);

const bodyOf = (body: Query.Result<typeof SavedBody>): BodyState | null =>
  stateOf(body).pipe(Option.getOrNull);

/** A profile the server would refuse offers its own way out. */
const fixOf = ({
  language,
  limits,
  suggestedKg,
}: {
  readonly language: Language;
  readonly limits: Limits;
  readonly suggestedKg: number | null;
}): { readonly change: Change; readonly label: string } | null => {
  if (limits.isMinor) {
    return null;
  }

  if (limits.isExpectingLoss || limits.isUnderFloor) {
    return {
      change: Change.Goal({
        goal: "maintain",
        keepsTarget: true,
        safeRateKgPerWeek: 0,
      }),
      label: t(language, "account.profile.fix.maintain"),
    };
  }

  const missing = limits.lacksTarget ? suggestedKg : null;
  const value = limits.aimsUnderFloor ? limits.floor : missing;

  return value === null
    ? null
    : {
        change: Change.Figure({ field: "targetWeightKg", value }),
        label: t(language, "account.profile.fix.aim", { kg: value }),
      };
};

const GOALS = ["lose", "maintain", "gain"] as const;

const say = (change: Change) => Message.Changed({ change });

const Section = <R>(
  h: Look<Message>,
  title: string,
  ...children: readonly Native.NoTextInput<Message, R>[]
) => {
  const { space } = theme(h.reads.app.scheme);

  return h.view
    .key(title)
    .style({ gap: space.sm })
    .children(
      Eyebrow(h).style({ paddingHorizontal: space.lg }).children(title),
      ...children
    );
};

/** A line under a group, or a warning in its place. */
const Note = (h: Look<Message>, words: string, isWarning = false) =>
  Text(h, "caption", isWarning ? "accentText" : "inkSecondary")
    .style({ paddingHorizontal: theme(h.reads.app.scheme).space.lg })
    .children(words);

const TopRow = (
  h: Look<Message>,
  {
    canSave,
    isSaving,
  }: { readonly canSave: boolean; readonly isSaving: boolean }
) => {
  const { app } = h.reads;
  const { language, scheme } = app;
  const { color, space } = theme(scheme);
  const top = sheetTop(app);
  const save = t(language, "common.save");
  const cancel = t(language, "common.cancel");
  const side = {
    justifyContent: "center",
    minHeight: 44,
    minWidth: 100,
    paddingHorizontal: space.sm,
  } as const;

  return h.view
    .style({
      alignItems: "center",
      flexDirection: "row",
      minHeight: top + 44,
      paddingHorizontal: space.sm,
      paddingTop: top,
    })
    .children(
      Tap(h, { id: "cancel", onPress: Message.PressedClose() })
        .prop("accessibilityLabel", cancel)
        .style(side)
        .children(
          Text(h, "body", "accentText")
            .prop("maxFontSizeMultiplier", LARGEST_IN_BAR)
            .children(cancel)
        ),
      Heading(h, "bodyStrong")
        .props({ maxFontSizeMultiplier: LARGEST_IN_BAR, numberOfLines: 1 })
        .style({ flex: 1, textAlign: "center" })
        .children(t(language, "account.profile.title")),
      Tap(h, {
        dim: !isSaving,
        disabled: isSaving || !canSave,
        id: "save",
        onPress: Message.PressedSave(),
        state: { busy: isSaving },
      })
        .prop("accessibilityLabel", save)
        .style({ ...side, alignItems: "flex-end" })
        .children(
          isSaving
            ? ActivityIndicator(h, { props: { color: color.accent } })
            : Text(h, "bodyStrong", "accentText")
                .prop("maxFontSizeMultiplier", LARGEST_IN_BAR)
                .style({ fontWeight: "700" })
                .children(save)
        )
    );
};

/** What the form holds, with all that it comes to. */
const Form = (
  h: Look<Message>,
  {
    body,
    failed,
    form: { draft, saved },
    limits,
    moment: { now, zone },
    open,
  }: {
    readonly body: BodyState;
    readonly form: NonNullable<(typeof Model.Type)["form"]>;
    readonly limits: Limits;
    readonly moment: PhoneTime;
    readonly open: Panel | null;
    readonly failed: boolean;
  }
) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);
  const usualMovingKcal = usualActivity(
    body.activity,
    dayKey(now, zone)
  ).usualKcal;
  const measured = { adjustKcal: body.adjustKcal, now, usualMovingKcal };
  // The server's own arithmetic. Half typed, the figures of before stay.
  const budget =
    budgetOf({ ...measured, draft }) ?? budgetOf({ ...measured, draft: saved });
  const {
    adjustKcal = 0,
    baseKcal = 0,
    maintenanceKcal = 0,
    safeRateKgPerWeek = 0.25,
  } = budget ?? {};
  const rates = ratesOf({ draft, language, maintenanceKcal, now });
  const arrival = Arr.findFirst(
    rates,
    ({ kgPerWeek }) => kgPerWeek === draft.rateKgPerWeek
  ).pipe(
    Option.map((rate) => rate.arrival),
    Option.getOrNull
  );
  // As it is saved, the road is the one the progress tab draws from the scale:
  // the same dates in both places. Once goal or target move, only the pace can
  // say where it leads.
  const { projection } = progressReport({
    body,
    days: [],
    now,
    portionFixes: [],
  });
  const trendArrival =
    projection !== null &&
    draft.goal === saved.goal &&
    draft.targetWeightKg === saved.targetWeightKg
      ? formatArrival(projection, { language, now })
      : null;
  const { aimsUnderFloor, floor, isExpectingLoss, isMinor, isUnderFloor } =
    limits;
  const suggestedKg = suggestedTarget(draft);
  const isBelow = isUnderFloor || aimsUnderFloor;
  const isLosing = draft.goal === "lose";
  const fix = fixOf({ language, limits, suggestedKg });
  const goals: readonly { readonly label: string; readonly value: Goal }[] =
    Arr.map(GOALS, (goal) => ({
      label: t(language, `account.profile.goals.${goal}`),
      value: goal,
    }));

  return h.view.style({ gap: space.xl, paddingTop: space.xs }).children(
    h.view.children(
      BudgetCard(h, {
        props: {
          adjustKcal,
          dim: !isSavable(limits),
          goal: draft.goal,
          kcal: baseKcal,
          maintenanceKcal,
        },
      }),
      ExpectingNote(h, draft),
      h.view
        .style({ paddingHorizontal: space.lg })
        .children(SourcesLink(h, { props: { look: "line" } }))
    ),
    Section(
      h,
      t(language, "account.profile.goal"),
      Segmented(h, {
        id: "goal",
        onPick: (goal) =>
          say(Change.Goal({ goal, keepsTarget: true, safeRateKgPerWeek })),
        options: goals,
        value: draft.goal,
      }),
      isExpectingLoss &&
        Note(h, t(language, "account.profile.expecting"), true),
      GoalCard(h, {
        aimsUnderFloor,
        arrival,
        draft,
        onChange: say,
        suggestedKg,
        trendArrival,
      }),
      // Always there, a fact or a warning: crossing it as they type moves
      // nothing.
      isLosing &&
        Note(
          h,
          t(
            language,
            isBelow
              ? "account.profile.floorWarning"
              : "account.profile.floorFact",
            {
              floor,
            }
          ),
          isBelow
        ).style({ minHeight: 36 }),
      fix !== null &&
        Button(h, {
          id: "fix",
          label: fix.label,
          onPress: say(fix.change),
          variant: "secondary",
        })
    ),
    draft.goal !== "maintain" &&
      Section(
        h,
        t(
          language,
          arrival === null ? "account.profile.pace" : "account.profile.keepPace"
        ),
        PaceCard(h, { chosen: draft.rateKgPerWeek, onChange: say, rates }),
        Note(
          h,
          t(
            language,
            isLosing ? "account.profile.maxPace" : "account.profile.maxGain",
            {
              percent: formatDecimal(MAX_GAIN_SHARE * 100, language),
              rate: formatDecimal(
                gentlePace({ draft, maintenanceKcal }),
                language
              ),
            }
          ),
          isTooFast({ draft, maintenanceKcal })
        )
      ),
    h.view.style({ gap: 6 }).children(
      Details(h, {
        draft,
        onChange: say,
        onLinkHealth: Message.PressedLinkHealth(),
        onToggle: (panel) => Message.Toggled({ panel }),
        open,
        usualMovingKcal,
      }),
      isMinor && Note(h, t(language, "account.profile.minor"), true)
    ),
    failed &&
      Text(h, "caption", "danger")
        .style({ paddingHorizontal: space.lg })
        .children(t(language, "account.profile.failed"))
  );
};

/** Who they are and where they want to go. Nothing is saved until they say so. */
export const ProfilePage = Native.component({
  name: "ProfilePage",
  props: Props,
  model: Model,
  message: Message,
  queries: {
    body: {
      query: SavedBody,
      args: ({ reads }) => ({ person: reads.person }),
      onChange: () => Message.Learned(),
    },
  },
  reads: {
    app: Ambient,
    person: SignedIn,
    unsaved: { provider: Unsaved, report: holds },
  },
}).make({
  init: ($) =>
    $.set({
      form: null,
      moment: null,
      open: null,
      passing: false,
      saving: "no",
      sent: null,
    }).run(
      ReadTime.make().pipe(Command.map((moment) => Message.Started({ moment })))
    ),
  onPropsChange: ({ covered }, before) =>
    before.covered && !covered ? Message.Uncovered() : undefined,
  subscriptions: ({ model, props }) => [
    holds(model, props) &&
      Router.blocked("profile", (attempt) => Message.Leaving({ attempt })),
  ],
  update: {
    Answered: ($, { attempt, discards }) =>
      discards
        ? $.evolve({
            form: (form) =>
              form === null ? null : { ...form, draft: form.saved },
          }).run(Router.Retry.make({ attempt }).pipe(Command.asNoop))
        : $.model,
    Changed: ($, { change }) =>
      $.evolve({
        form: (form) =>
          form === null
            ? null
            : { ...form, draft: changed({ change, draft: form.draft }) },
      }).viewTransition(makeRoom($.reads.app)),
    // What they changed meanwhile was not sent: the page stays with it. Going
    // back would close what opened over it.
    Held: ($) => {
      const { form } = $.model;
      const isMoved = form !== null && !Equal.equals(form.draft, form.saved);
      const held = $.evolve({
        saving: isMoved ? "no" : "done",
        sent: () => null,
      });

      return isMoved || $.props.covered ? held : held.run(back);
    },
    // A fresher profile takes the place of all they have not changed.
    Learned: ($) => {
      const profile = bodyOf($.queries.body)?.profile ?? null;

      if (profile === null) {
        return $.model;
      }

      const { saving, sent } = $.model;
      const fresh = draftOf(profile);
      // It may be of before what they saved, or of after: only what they
      // changed since is a change.
      const onto = { ...fresh, ...sent };

      return $.evolve({
        form: (form) => ({
          draft:
            form === null
              ? fresh
              : rebased({
                  draft: form.draft,
                  from: { ...form.saved, ...sent },
                  onto,
                }),
          saved: saving === "taken" ? onto : fresh,
        }),
      });
    },
    Leaving: ($, { attempt }) => {
      const { language } = $.reads.app;

      if (Predicate.isTagged(attempt, "Navigate") && attempt.href === SOURCES) {
        return $.evolve({ passing: true }).run(
          Router.Retry.make({ attempt }).pipe(
            Command.map(() => Message.Passed())
          )
        );
      }

      return $.run(
        Alert.Alert.make({
          buttons: [
            {
              id: "stay",
              style: "cancel",
              text: t(language, "common.continue"),
            },
            {
              id: "discard",
              style: "destructive",
              text: t(language, "account.profile.discard.confirm"),
            },
          ],
          message: t(language, "account.profile.discard.body"),
          title: t(language, "account.profile.discard.title"),
        }).pipe(
          Command.map((pressed) =>
            Message.Answered({
              attempt,
              discards: Result.getOrUndefined(pressed) === "discard",
            })
          )
        )
      );
    },
    NotSaved: ($) =>
      $.evolve({ saving: "failed", sent: () => null }).run(
        AccessibilityInfo.Announce.make({
          announcement: t($.reads.app.language, "account.profile.failed"),
        }).pipe(Command.asNoop)
      ),
    Passed: ($) => $.evolve({ passing: false }),
    PressedClose: ($) => $.run(back),
    PressedLinkHealth: ($) =>
      $.run(AppRoute.Health.push().pipe(Command.asNoop)),
    PressedRetry: ($) => $.run(AskAgain.make()),
    PressedSave: ($) => {
      const { form, moment, saving } = $.model;

      if (form === null || moment === null || isBusy(saving)) {
        return $.model;
      }

      // Not all of it: the profile kept here may be days old, and its weight
      // would be saved as one of now.
      const said = changesIn({ draft: form.draft, from: form.saved });

      return $.evolve({ saving: "now", sent: () => said }).run(
        SaveProfile.make({ said, timeZone: moment.zone }).pipe(
          Command.match({
            onFailure: () => Message.NotSaved(),
            onSuccess: (version) => Message.Taken({ version }),
          })
        )
      );
    },
    Started: ($, { moment }) => $.evolve({ moment: () => moment }),
    // What was sent is saved from here on, so it no longer holds the sheet.
    Taken: ($, { version }) => {
      const { sent } = $.model;

      return $.evolve({
        form: (form) =>
          form === null ? null : { ...form, saved: { ...form.saved, ...sent } },
        saving: "taken",
      }).run(
        HoldProfile.make({ version }).pipe(Command.map(() => Message.Held()))
      );
    },
    Toggled: ($, { panel }) =>
      $.evolve({
        open: (open) => (open === panel ? null : panel),
      }).viewTransition(makeRoom($.reads.app)),
    Uncovered: ($) => ($.model.saving === "done" ? $.run(back) : $.model),
  },
  view: (h, { form, moment, open, saving }) => {
    const { color } = theme(h.reads.app.scheme);
    const body = bodyOf(h.queries.body);

    if (form === null || moment === null || body === null) {
      return AsyncResult.isFailure(h.queries.body)
        ? Unavailable(h, {
            onClose: Message.PressedClose(),
            onRetry: Message.PressedRetry(),
          })
        : Opening(h);
    }

    const limits = limitsOf({ draft: form.draft, now: moment.now });

    const page = h.view
      .style({ backgroundColor: color.background, flex: 1 })
      .children(
        TopRow(h, { canSave: isSavable(limits), isSaving: isBusy(saving) }),
        Scroll(h, { sheet: true })
          .prop("automaticallyAdjustKeyboardInsets", true)
          .children(
            Form(h, {
              body,
              failed: saving === "failed",
              form,
              limits,
              moment,
              open,
            })
          )
      );

    return AboveKeyboard(h, page);
  },
});
