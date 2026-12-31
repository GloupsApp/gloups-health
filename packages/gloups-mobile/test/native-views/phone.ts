import * as Css from "@effect/ui-native/kit/Css";
import * as Native from "@effect/ui-native/Native";
import * as NativeHost from "@effect/ui-native/NativeHost";
import { TestDevice } from "@effect/ui-native/testing";
import * as Arr from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Renderer from "effect/ui/Renderer";
import { TestHost } from "effect/ui/testing";
import * as UiSchema from "effect/ui/UiSchema";

export type Os = "ios" | "android";

/** A view as native holds it: what it was asked to create, and the props. */
export interface Drawn {
  readonly name: string;
  readonly props: Readonly<Record<string, unknown>>;
  readonly children: Drawn[];
  readonly handle: unknown;
}

const Said = UiSchema.TaggedEnum({ Said: { what: Schema.Unknown } });
export type Said = typeof Said.Type;

/** What a view gives back: a message whose content becomes the state. */
export const say = (what: unknown): Said => Said.Said({ what });

type Draw = (h: Native.H<Said>, state: unknown) => Native.NoTextInput<Said>;

const flat = (view: Drawn): readonly Drawn[] => [
  view,
  ...Arr.flatMap(view.children, flat),
];

/**
 * Draws `view` on a phone made of what React Native's renderer is asked to do:
 * the last thing an app's own code decides before native takes over.
 */
export const draw = Effect.fn("draw")(function* (
  os: Os,
  view: Draw,
  modules: Readonly<Record<string, object>> = {}
) {
  let root: Drawn = { children: [], handle: null, name: "root", props: {} };
  let dispatch:
    | Parameters<NativeHost.UIManager["registerEventHandler"]>[0]
    | undefined;
  const phone: Native.Device = TestDevice.make(os);
  const device: Native.Device = {
    blur: phone.blur,
    color: (value) => Option.getOrNull(Css.color(value)),
    module: (name) => modules[name] ?? phone.module(name),
    on: phone.on,
    os,
  };

  const native = NativeHost.make({
    device,
    rootTag: 1,
    ui: {
      appendChild: (parent: Drawn, child: Drawn) => {
        parent.children.push(child);
      },
      appendChildToSet: (set: Drawn[], child: Drawn) => {
        set.push(child);
      },
      cloneNodeWithNewChildren: (node: Drawn) => ({ ...node, children: [] }),
      cloneNodeWithNewChildrenAndProps: (node: Drawn, props: object) => ({
        ...node,
        children: [],
        props: { ...node.props, ...props },
      }),
      cloneNodeWithNewProps: (node: Drawn, props: object) => ({
        ...node,
        props: { ...node.props, ...props },
      }),
      completeRoot: (_tag, children: Drawn[]) => {
        root = { ...root, children };
      },
      createChildSet: () => [],
      createNode: (_tag, name, _rootTag, props, handle): Drawn => ({
        children: [],
        handle,
        name,
        props: { ...props },
      }),
      registerEventHandler: (handler) => {
        dispatch = handler;
      },
    } as Partial<NativeHost.UIManager> as NativeHost.UIManager,
  });

  const App = Native.component({
    name: "App",
    model: Schema.Unknown,
    message: Said,
  }).make({
    init: () => null,
    update: { Said: (_, { what }) => what },
    view: (h, state) => h.view.children(view(h, state)),
  });

  const app = yield* Renderer.mount(App, {}, native.root).pipe(
    Effect.provideContext(
      Context.make(Renderer.Renderer, { host: native.host }).pipe(
        Context.add(Native.Host, native.operations),
        Context.add(Native.Device, device)
      )
    )
  );
  yield* TestHost.settle;

  const all = (name: string) =>
    Arr.filter(flat(root), (drawn) => drawn.name === name);

  const first = (name: string): Drawn => {
    const [found] = all(name);

    if (found === undefined) {
      throw new Error(`No ${name} is drawn`);
    }

    return found;
  };

  return {
    all,
    /** Sends an event as native does, and waits for the next picture. */
    fire: (to: Drawn, type: string, payload: unknown) =>
      Effect.andThen(
        Effect.sync(() => {
          dispatch?.(to.handle, type, payload);
        }),
        TestHost.settle
      ),
    first,
    /** What the view said last. */
    said: () => app.model(),
    show: (state: unknown) =>
      Effect.andThen(
        Effect.sync(() => {
          app.send(say(state));
        }),
        TestHost.settle
      ),
  };
});
