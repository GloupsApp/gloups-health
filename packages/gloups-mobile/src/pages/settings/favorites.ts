import { ActivityIndicator } from "@effect/ui-native/kit/ActivityIndicator";
import * as Alert from "@effect/ui-native/kit/Alert";
import * as Native from "@effect/ui-native/Native";
import { shownFavorites } from "@gloups/client/overlay";
import { SavedFavorites } from "@gloups/client/saved";
import { Waiting } from "@gloups/client/waiting";
import { byUse, PinnedFavorite } from "@gloups/domain/Kitchen/Favorites.state";
import { favoriteKcal } from "@gloups/domain/rules/favorite";
import { MealType, Serving } from "@gloups/domain/rules/meal";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";
import * as Router from "effect/ui/Router";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { GloupMark } from "#drawings/GloupMark";
import * as Favorites from "#favorites/commands";
import { FavoriteEditor } from "#favorites/components/FavoriteEditor";
import { FavoriteRow } from "#favorites/components/FavoriteRow";
import { formatCalories } from "#format/format";
import { t } from "#i18n/index";
import { Button } from "#kit/Button";
import { Scroll } from "#kit/Scroll";
import { Sheet } from "#kit/Sheet";
import { Eyebrow, Heading, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import { ToastEffect, Toasts, ToastsMessage } from "#kit/Toasts";
import { SignedIn } from "#session/components/SignedIn";

const Message = UiSchema.TaggedEnum({
  PressedClose: {},
  PressedRetry: {},
  LoggedFavorite: { favorite: PinnedFavorite },
  /** It is on the day, and `undo` takes it off. */
  Logged: { favorite: PinnedFavorite, mealType: MealType, undo: ToastEffect },
  NotLogged: { title: Schema.String },
  EditedFavorite: { favorite: PinnedFavorite },
  ClosedEditor: {},
  SavedEditor: {
    favoriteId: Schema.String,
    title: Schema.String,
    items: Schema.Array(Serving),
  },
  RemovedFavorite: { favorite: PinnedFavorite },
  /** The person confirmed, or thought again. */
  Answered: { favoriteId: Schema.String, removes: Schema.Boolean },
  /** The phone kept it, or could not: the list shows which. */
  Kept: {},
});
type Message = typeof Message.Type;

const Centred = <Msg>(h: Look<Msg>) => {
  const { space } = theme(h.reads.app.scheme);

  return h.view.style({
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.xl,
    paddingTop: space.xxl,
  });
};

const Empty = <Msg>(h: Look<Msg>) => {
  const { language } = h.reads.app;

  return Centred(h)
    .key("empty")
    .children(
      GloupMark(h, { props: { enter: true, size: 64 } }),
      Text(h, "heading")
        .style({ textAlign: "center" })
        .children(t(language, "account.favorites.emptyTitle")),
      Text(h, "body", "inkSecondary")
        .style({ textAlign: "center" })
        .children(t(language, "account.favorites.emptyBody"))
    );
};

/** Nothing is kept of the list, and nobody answers. */
const Unread = (h: Look<Message>) => {
  const { language } = h.reads.app;

  return Centred(h)
    .key("unread")
    .children(
      Text(h, "body", "inkSecondary")
        .style({ textAlign: "center" })
        .children(t(language, "account.agents.loadFailed")),
      Button(h, {
        id: "retry",
        label: t(language, "common.retry"),
        onPress: Message.PressedRetry(),
        variant: "secondary",
      })
    );
};

/** The meals, or the foods, under their name. */
const Group = (
  h: Look<Message>,
  {
    favorites,
    title,
  }: {
    readonly title: string;
    readonly favorites: readonly PinnedFavorite[];
  }
) => {
  const { color, radius, space } = theme(h.reads.app.scheme);

  return h.view
    .key(title)
    .style({ gap: 6 })
    .children(
      Eyebrow(h).style({ paddingHorizontal: space.lg }).children(title),
      h.view
        .style({
          backgroundColor: color.card,
          borderRadius: radius.card,
          overflow: "hidden",
        })
        .children(
          Arr.map(favorites, (favorite, index) =>
            FavoriteRow(h, {
              key: favorite.id,
              onEmit: {
                Edited: () => Message.EditedFavorite({ favorite }),
                Logged: () => Message.LoggedFavorite({ favorite }),
                Removed: () => Message.RemovedFavorite({ favorite }),
              },
              props: { favorite, first: index === 0 },
            })
          )
        )
    );
};

const Lists = (h: Look<Message>, favorites: readonly PinnedFavorite[]) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);
  const sorted = byUse(favorites);
  const meals = Arr.filter(sorted, ({ kind }) => kind === "meal");
  const foods = Arr.filter(sorted, ({ kind }) => kind === "food");

  return [
    Arr.isReadonlyArrayNonEmpty(meals) &&
      Group(h, {
        favorites: meals,
        title: t(language, "account.favorites.meals"),
      }),
    Arr.isReadonlyArrayNonEmpty(foods) &&
      Group(h, {
        favorites: foods,
        title: t(language, "account.favorites.foods"),
      }),
    Text(h, "caption", "inkSecondary")
      .style({ paddingHorizontal: space.lg })
      .children(t(language, "account.favorites.swipeHint")),
  ];
};

/**
 * Where a favourite is found again: it was pinned from a meal, and that meal
 * may be gone.
 */
export const FavoritesPage = Native.component({
  name: "FavoritesPage",
  model: Schema.Struct({
    editing: Schema.NullOr(PinnedFavorite),
    /** One is logged at a time. */
    logging: Schema.Boolean,
  }),
  message: Message,
  reads: { app: Ambient, person: SignedIn },
  queries: {
    favorites: {
      query: SavedFavorites,
      args: ({ reads }) => ({ person: reads.person }),
    },
    outbox: { query: Waiting, args: () => ({}) },
  },
})
  .make({
    init: () => ({ editing: null, logging: false }),
    update: {
      Answered: ($, { favoriteId, removes }) =>
        removes
          ? $.run(
              Favorites.Unpin.make({
                favoriteId,
                person: $.reads.person,
              }).pipe(
                Command.match({
                  onFailure: () => Message.Kept(),
                  onSuccess: () => Message.Kept(),
                })
              )
            )
          : $.model,
      ClosedEditor: ($) => $.evolve({ editing: null }),
      EditedFavorite: ($, { favorite }) =>
        $.evolve({ editing: () => favorite }),
      Kept: ($) => $.model,
      // The toast shows once this sheet is gone.
      Logged: ($, { favorite, mealType, undo }) => {
        const { language } = $.reads.app;

        return $.send(
          Toasts,
          ToastsMessage.Shown({
            toast: {
              action: { label: t(language, "logging.logged.undo"), run: undo },
              message: t(language, `logging.logged.added.${mealType}`, {
                calories: formatCalories(
                  favoriteKcal(favorite.items),
                  language
                ),
              }),
            },
          })
        ).run(Router.Back.make({}).pipe(Command.asNoop));
      },
      LoggedFavorite: ($, { favorite }) =>
        $.model.logging
          ? $.model
          : $.evolve({ logging: true }).run(
              Favorites.LogFavorite.make({
                favorite,
                person: $.reads.person,
                undoFailed: t(
                  $.reads.app.language,
                  "logging.logged.undoFailed"
                ),
              }).pipe(
                Command.match({
                  onFailure: () => Message.NotLogged({ title: favorite.title }),
                  onSuccess: ({ mealType, undo }) =>
                    Message.Logged({ favorite, mealType, undo }),
                })
              )
            ),
      NotLogged: ($, { title }) => {
        const { language } = $.reads.app;

        return $.evolve({ logging: false }).run(
          Alert.Alert.make({
            message: t(language, "account.favorites.notLoggedBody", { title }),
            title: t(language, "account.favorites.notLoggedTitle"),
          }).pipe(Command.asNoop)
        );
      },
      PressedClose: ($) => $.run(Router.Back.make({}).pipe(Command.asNoop)),
      PressedRetry: ($) => $.run(Favorites.ReadAgain.make({})),
      RemovedFavorite: ($, { favorite: { id, title } }) => {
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
                id: "remove",
                style: "destructive",
                text: t(language, "account.favorites.remove"),
              },
            ],
            message: t(language, "account.favorites.removeBody"),
            title: t(language, "account.favorites.removeTitle", { title }),
          }).pipe(
            Command.map((pressed) =>
              Message.Answered({
                favoriteId: id,
                removes: Result.getOrUndefined(pressed) === "remove",
              })
            )
          )
        );
      },
      SavedEditor: ($, retouched) =>
        $.evolve({ editing: null }).run(
          Favorites.Retouch.make({
            favoriteId: retouched.favoriteId,
            items: retouched.items,
            person: $.reads.person,
            title: retouched.title,
          }).pipe(
            Command.match({
              onFailure: () => Message.Kept(),
              onSuccess: () => Message.Kept(),
            })
          )
        ),
    },
    view: (h, { editing }) => {
      const { language, scheme } = h.reads.app;
      const { color, space } = theme(scheme);
      const sheet = AsyncResult.value(h.queries.favorites);
      const { favorites } = shownFavorites({
        entries: AsyncResult.value(h.queries.outbox).pipe(
          Option.match({
            onNone: () => [],
            onSome: ({ entries }) => entries,
          })
        ),
        person: h.reads.person,
        sheet,
      });

      const list = () => {
        if (Arr.isReadonlyArrayNonEmpty(favorites)) {
          return Lists(h, favorites);
        }

        if (Option.isSome(sheet)) {
          return Empty(h);
        }

        return AsyncResult.isFailure(h.queries.favorites) &&
          !h.queries.favorites.waiting
          ? Unread(h)
          : ActivityIndicator(h, { props: { color: color.accent } });
      };

      return h.view.style({ flex: 1 }).children(
        Sheet(h, {
          children: Scroll(h, { sheet: true })
            .contentContainerStyle({
              gap: space.xl,
              paddingTop: space.xs,
            })
            .children(
              Heading(h, "title")
                .style({ paddingHorizontal: space.xs })
                .children(t(language, "account.favorites.title")),
              list()
            ),
          done: true,
          onClose: Message.PressedClose(),
        }),
        editing !== null &&
          FavoriteEditor(h, {
            key: editing.id,
            onEmit: {
              Closed: () => Message.ClosedEditor(),
              Saved: ({ items, title }) =>
                Message.SavedEditor({ favoriteId: editing.id, items, title }),
            },
            props: { favorite: editing },
          })
      );
    },
  })
  .pipe(Component.provide(Favorites.layer));
