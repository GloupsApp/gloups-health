import { formatFreeAgain } from "#format/format";
import { t } from "#i18n/index";
import { Button } from "#kit/Button";
import { Icon, type IconName } from "#kit/Icon";
import { Heading, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

import type { Trouble } from "../plate.ts";

const ICONS: Readonly<Record<Trouble, IconName>> = {
  error: "warning",
  nofood: "forkKnife",
  queued: "offline",
  quota: "hourglass",
  tomorrow: "hourglass",
  unavailable: "clock",
  unreadable: "eyeSlash",
  usedUp: "hourglass",
};

/** What each way on from here does. */
interface WaysOn<Msg> {
  readonly onClose: Msg;
  /** To the sentence, from the start. */
  readonly onDescribe: Msg;
  readonly onManual: Msg;
  /** Gives up a question that would be kept, to try again later. */
  readonly onDiscard: Msg;
  readonly onPlans: Msg;
  readonly onRetake: Msg;
  /** Null for a photo nobody has any more. */
  readonly onRetry: Msg | null;
}

/** How an analysis ended without a meal, and the way on from there. */
export const TroublePanel = <Msg>(
  h: Look<Msg>,
  {
    kind,
    now,
    ways,
  }: {
    readonly kind: Trouble;
    readonly now: number;
    readonly ways: WaysOn<Msg>;
  }
) => {
  const { language, scheme } = h.reads.app;
  const { color, space } = theme(scheme);
  const retake = Button(h, {
    icon: "camera",
    id: "retake",
    label: t(language, "logging.photoConfirmation.retakeLabel"),
    onPress: ways.onRetake,
  });

  const manual = Button(h, {
    icon: "pencil",
    id: "manual",
    label: t(language, "logging.log.manualShort"),
    onPress: ways.onManual,
  });
  // The same question under the same name: nothing to do again.
  const retry = ways.onRetry !== null && {
    id: "retry",
    label: t(language, "common.retry"),
    onPress: ways.onRetry,
  };

  const discard = Button(h, {
    id: "discard",
    label: t(language, "logging.log.discard"),
    onPress: ways.onDiscard,
    variant: "ghost",
  });

  // What waits is let go of as they write it by hand, or it would land twice.
  const spent = [
    manual,
    Button(h, {
      id: "plans",
      label: t(language, "logging.log.options"),
      onPress: ways.onPlans,
      variant: "secondary",
    }),
  ];
  const buttons = {
    error: [retry === false ? retake : Button(h, retry)],
    nofood: [
      Button(h, {
        id: "restart",
        label: t(language, "logging.log.restart"),
        onPress: ways.onDescribe,
      }),
    ],
    queued: [
      Button(h, {
        id: "leave",
        label: t(language, "common.close"),
        onPress: ways.onClose,
      }),
    ],
    quota: spent,
    tomorrow: spent,
    unreadable: [
      retake,
      Button(h, {
        icon: "keyboard",
        id: "describe",
        label: t(language, "logging.productScreen.describe"),
        onPress: ways.onDescribe,
        variant: "secondary",
      }),
    ],
    usedUp: [
      manual,
      retry !== false && Button(h, { ...retry, variant: "secondary" }),
      discard,
    ],
    unavailable: [retry === false ? retake : Button(h, retry), discard],
  };

  return h.view.style({ alignItems: "center", paddingHorizontal: 32 }).children(
    h.view
      .style({
        alignItems: "center",
        backgroundColor: color.surface,
        borderRadius: 26,
        height: 52,
        justifyContent: "center",
        width: 52,
      })
      .children(Icon({ color: color.accentText, name: ICONS[kind], size: 24 })),
    Heading(h, "heading")
      .style({ marginTop: space.md, textAlign: "center" })
      .children(t(language, `logging.log.trouble.${kind}.title`)),
    Text(h, "body", "inkSecondary")
      .style({ marginTop: space.sm, textAlign: "center" })
      .children(
        t(language, `logging.log.trouble.${kind}.body`, {
          time: formatFreeAgain(now, h.reads.app),
        })
      ),
    h.view
      .style({ alignSelf: "stretch", gap: space.sm, marginTop: space.xl })
      .children(buttons[kind])
  );
};
