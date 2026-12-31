import * as BackHandler from "@effect/ui-native/kit/BackHandler";
import * as Native from "@effect/ui-native/Native";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@gloups/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";
import * as Renderer from "effect/ui/Renderer";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { GloupMark } from "#drawings/GloupMark";
import { t } from "#i18n/index";
import { AboveKeyboard } from "#kit/AboveKeyboard";
import { Button } from "#kit/Button";
import { Heading, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import { AppleButton } from "#native/AppleButton";
import { GoogleButton } from "#session/components/GoogleButton";
import { Session, SessionMessage } from "#session/components/Session";
import { SignInTrouble } from "#session/services/SignInServer";
import { AppleOffered, SignIn, SignInAnswer, Way } from "#session/sign-in";

import { AppRoute } from "../routes.ts";

const Mode = Schema.Literals(["sign-up", "sign-in"]);

const Message = UiSchema.TaggedEnum({
  OfferedApple: { apple: Schema.Boolean },
  TypedEmail: { email: Schema.String },
  TypedPassword: { password: Schema.Redacted(Schema.String) },
  LeftEmail: {},
  Submitted: {},
  PressedApple: {},
  PressedGoogle: {},
  Answered: { answer: SignInAnswer },
  Switched: {},
  PressedBack: {},
});
type Message = typeof Message.Type;

const passwordField = Native.ref("password");

const FocusPassword = Command.make(
  "SignInPage.focusPassword",
  {},
  Effect.fnUntraced(function* () {
    const { focus } = yield* Native.Host;
    const refs = yield* Renderer.Refs;
    const node = yield* refs.lookup(passwordField);

    if (Option.isSome(node)) {
      focus(node.value);
    }

    return Component.noop;
  })
);

const signIn = (way: Way) =>
  SignIn.make({ way }).pipe(
    Command.map((answer) => Message.Answered({ answer }))
  );

/** A field of the form, with the native names that fill it from a keychain. */
const Field = (h: Look<Message>, label: string) => {
  const { color, font, radius, space } = theme(h.reads.app.scheme);

  return h.input
    .props({
      accessibilityLabel: label,
      autoCapitalize: "none",
      autoCorrect: false,
      placeholderTextColor: color.inkTertiary,
    })
    .style({
      ...font.body,
      backgroundColor: color.card,
      borderCurve: "continuous",
      borderRadius: radius.card,
      color: color.ink,
      fontSize: 17,
      minHeight: 50,
      paddingHorizontal: space.lg,
    });
};

const OrEmail = (h: Look<Message>) => {
  const { hairline, language, scheme } = h.reads.app;
  const { color, space } = theme(scheme);
  const line = h.view.style({
    backgroundColor: color.line,
    flex: 1,
    height: hairline,
  });

  return h.view
    .style({
      alignItems: "center",
      flexDirection: "row",
      gap: space.sm,
      marginVertical: space.xs,
    })
    .children(
      line,
      Text(h, "caption", "inkSecondary").children(
        t(language, "account.signIn.orEmail")
      ),
      line
    );
};

/** Signs in, or makes an account: with Apple, Google or an address. */
export const SignInPage = Native.component({
  name: "SignInPage",
  props: Schema.Struct(AppRoute.routes.SignIn.search),
  model: Schema.Struct({
    mode: Mode,
    email: Schema.String,
    password: Schema.Redacted(Schema.String),
    /** Offered where Apple's own sheet exists. */
    apple: Schema.Boolean,
    busy: Schema.NullOr(Schema.Literals(["Apple", "Google", "Email"])),
    trouble: Schema.NullOr(
      Schema.Literals([...SignInTrouble.literals, "empty"])
    ),
  }),
  message: Message,
  reads: { app: Ambient },
}).make({
  // Android's own Back would leave the app.
  subscriptions: () => [BackHandler.onPress(Message.PressedBack())],
  init: ($) =>
    $.set({
      apple: false,
      busy: null,
      email: "",
      mode: $.props.mode ?? "sign-up",
      password: Redacted.make(""),
      trouble: null,
    }).run(
      AppleOffered.make().pipe(
        Command.map((apple) => Message.OfferedApple({ apple }))
      )
    ),
  update: {
    Answered: ($, { answer }) =>
      SignInAnswer.match(answer, {
        Cancelled: () => $.evolve({ busy: null }),
        // The app changes hands, and takes this page away.
        Opened: ({ session }) =>
          $.send(Session, SessionMessage.Opened({ session })),
        Refused: ({ trouble }) => $.evolve({ busy: null, trouble }),
      }),
    LeftEmail: ($) => $.run(FocusPassword.make()),
    OfferedApple: ($, { apple }) => $.evolve({ apple }),
    PressedApple: ($) =>
      $.model.busy === null
        ? $.evolve({ busy: "Apple", trouble: null }).run(signIn(Way.Apple()))
        : $.model,
    PressedBack: ($) =>
      $.model.busy === null
        ? $.run(AppRoute.Welcome.replace().pipe(Command.asNoop))
        : $.model,
    PressedGoogle: ($) =>
      $.evolve({ busy: "Google", trouble: null }).run(signIn(Way.Google())),
    Submitted: ($) => {
      const { busy, email, mode, password } = $.model;
      const { length } = Redacted.value(password);

      if (busy !== null) {
        return $.model;
      }

      if (Str.isEmpty(Str.trim(email)) || length === 0) {
        return $.evolve({ trouble: "empty" });
      }

      // The server would say so too, after a round trip.
      if (mode === "sign-up" && length < PASSWORD_MIN_LENGTH) {
        return $.evolve({ trouble: "password_too_short" });
      }

      return $.evolve({ busy: "Email", trouble: null }).run(
        signIn(Way.Email({ email, isNew: mode === "sign-up", password }))
      );
    },
    Switched: ($) =>
      $.evolve({
        mode: (mode) => (mode === "sign-up" ? "sign-in" : "sign-up"),
        trouble: null,
      }),
    TypedEmail: ($, { email }) => $.evolve({ email }),
    TypedPassword: ($, { password }) => $.evolve({ password: () => password }),
  },
  view: (h, { apple, busy, email, mode, password, trouble }) => {
    const { insets, language, largeText, os, scheme } = h.reads.app;
    const { color, space } = theme(scheme);
    const isNew = mode === "sign-up";
    const words = isNew ? "signUp" : "signIn";
    const isIos = os === "ios";
    const emailLabel = t(language, "account.signIn.email");
    const passwordLabel = t(language, "account.signIn.password");
    const newPassword = t(language, "account.signIn.newPassword", {
      min: PASSWORD_MIN_LENGTH,
    });

    const page = h.scroll
      .props({
        automaticallyAdjustKeyboardInsets: true,
        keyboardShouldPersistTaps: "handled",
      })
      .style({ backgroundColor: color.background, flex: 1 })
      .contentContainerStyle({
        flexGrow: 1,
        gap: space.md,
        paddingBottom: insets.bottom + space.lg,
        paddingHorizontal: space.screen,
        paddingTop: insets.top + 28,
      })
      .children(
        h.view.style({ alignItems: "center", marginBottom: space.lg }).children(
          GloupMark(h, { props: { enter: false, size: 56 } }),
          Heading(h, "title")
            .style({ marginTop: 16, textAlign: "center" })
            .children(t(language, `account.signIn.title.${words}`)),
          Text(h, "body", "inkSecondary")
            .style({ marginTop: 8, maxWidth: 320, textAlign: "center" })
            .children(t(language, `account.signIn.subtitle.${words}`))
        ),
        apple &&
          h.view
            .style({ opacity: busy !== null && busy !== "Apple" ? 0.5 : 1 })
            .children(
              AppleButton(h, {
                dark: scheme === "dark",
                onPress: Message.PressedApple(),
                signsUp: isNew,
              })
            ),
        GoogleButton(h, {
          disabled: busy !== null && busy !== "Google",
          loading: busy === "Google",
          onPress: Message.PressedGoogle(),
        }),
        OrEmail(h),
        Field(h, emailLabel)
          .value(email)
          .placeholder(emailLabel)
          .props({
            keyboardType: "email-address",
            maxLength: 254,
            returnKeyType: "next",
            submitBehavior: "submit",
            ...(isIos
              ? { textContentType: isNew ? "username" : "emailAddress" }
              : { autoComplete: "email" }),
          })
          .on("input", ({ value }) => Message.TypedEmail({ email: value }))
          .on("submit", Message.LeftEmail()),
        Field(h, passwordLabel)
          .ref(passwordField)
          .value(Redacted.value(password))
          .placeholder(isNew && !largeText ? newPassword : passwordLabel)
          .props({
            maxLength: PASSWORD_MAX_LENGTH,
            returnKeyType: "go",
            secureTextEntry: true,
            ...(isIos
              ? { textContentType: isNew ? "newPassword" : "password" }
              : { autoComplete: isNew ? "password-new" : "password" }),
          })
          .on("input", ({ value }) =>
            Message.TypedPassword({ password: Redacted.make(value) })
          )
          .on("submit", Message.Submitted()),
        // In the field, large text would cut how long it has to be.
        isNew &&
          largeText &&
          Text(h, "caption", "inkSecondary").children(newPassword),
        trouble !== null &&
          Text(h, "caption", "danger")
            .prop("accessibilityLiveRegion", "polite")
            .children(
              trouble === "empty"
                ? t(language, "account.signIn.emptyFields")
                : t(language, `account.signIn.troubles.${trouble}`, {
                    max: PASSWORD_MAX_LENGTH,
                    min: PASSWORD_MIN_LENGTH,
                  })
            ),
        Button(h, {
          disabled: busy !== null && busy !== "Email",
          haptic: true,
          id: "submit",
          label: t(language, `account.signIn.submit.${words}`),
          loading: busy === "Email",
          onPress: Message.Submitted(),
        }),
        Button(h, {
          disabled: busy !== null,
          id: "switch",
          label: t(language, `account.signIn.switchMode.${words}`),
          onPress: Message.Switched(),
          variant: "ghost",
        }),
        h.view.style({ flex: 1 }),
        Button(h, {
          disabled: busy !== null,
          id: "back",
          label: t(language, "common.back"),
          onPress: Message.PressedBack(),
          size: "compact",
          variant: "ghost",
        })
      );

    return AboveKeyboard(h, h.view.style({ flex: 1 }).children(page));
  },
});
