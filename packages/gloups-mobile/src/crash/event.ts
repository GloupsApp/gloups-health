// What a crash report holds. It is built from nothing, field by field, and
// each field has a shape no sentence fits: an error's message can quote a
// meal, a weight or an email, so none ever leaves the phone.
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Base64 from "effect/encoding/Base64";
import { flow, pipe } from "effect/Function";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import parseHermesStack, {
  type HermesFrame,
} from "react-native/Libraries/Core/Devtools/parseHermesStack";

const matching = (pattern: RegExp) =>
  Schema.String.check(Schema.isPattern(pattern));

const Identifier = matching(/^[\w.$:<>+~-]{1,160}$/u);
const FileName = matching(/^[\w.+-]{1,160}$/u);
const Code = matching(/^-?[\w.:-]{1,64}$/u);
const BundleFile = matching(/^app:\/\/\/[\w.+-]{1,160}$/u);

const Frame = Schema.Struct({
  filename: BundleFile,
  function: Schema.optionalKey(Identifier),
  lineno: Schema.Int,
  colno: Schema.Int,
});

/** Where an error was caught. */
export const Caught = Schema.Literals([
  /** By no one: React Native ends the app. */
  "onerror",
  /** By no one, in a promise: the app goes on. */
  "onunhandledrejection",
  /** By Effect: a component's fallback, or a Command, a Layer or a fiber. */
  "effect",
]);
export type Caught = typeof Caught.Type;

const CrashEvent = Schema.Struct({
  event_id: matching(/^[\da-f]{32}$/u),
  timestamp: Schema.Finite,
  platform: Schema.Literal("javascript"),
  level: Schema.Literals(["fatal", "error"]),
  environment: Schema.Literal("production"),
  release: Identifier,
  dist: Schema.optionalKey(Identifier),
  exception: Schema.Struct({
    values: Schema.Array(
      Schema.Struct({
        type: matching(/^[\w.$:<>+~-]{1,160}(?:\(-?[\w.:-]{1,64}\))?$/u),
        mechanism: Schema.Struct({ type: Caught, handled: Schema.Boolean }),
        stacktrace: Schema.Struct({ frames: Schema.Array(Frame) }),
      })
    ),
  }),
  debug_meta: Schema.optionalKey(
    Schema.Struct({
      images: Schema.Array(
        Schema.Struct({
          type: Schema.Literal("sourcemap"),
          code_file: BundleFile,
          debug_id: matching(/^[\da-f-]{36}$/u),
        })
      ),
    })
  ),
});
export type CrashEvent = typeof CrashEvent.Type;

const identifier = Schema.decodeUnknownOption(Identifier);
const fileName = Schema.decodeUnknownOption(FileName);
const codeName = Schema.decodeUnknownOption(Code);

/** An address could hold a token, so a frame of one is left out. */
const isAddress = (file: string) => /^https?:/iu.test(file);

const fileOf = (path: string): Option.Option<string> =>
  isAddress(path)
    ? Option.none()
    : Option.flatMap(
        Arr.last(Str.split(/[\\/]/u)(Str.replace(path, /[?#].*$/u, ""))),
        fileName
      );

/** A message may imitate a frame, so the frames are read after it. */
const afterMessage = ({ message, stack = "" }: Error): string =>
  Option.match(Str.indexOf(stack, message), {
    onNone: () => stack,
    onSome: (at) => Str.slice(at + message.length)(stack),
  });

const frameOf = ({
  functionName,
  location,
}: HermesFrame): Option.Option<typeof Frame.Type> => {
  if (location.type !== "SOURCE" && location.type !== "BYTECODE") {
    return Option.none();
  }

  const name = identifier(functionName);

  return Option.map(fileOf(location.sourceUrl), (file) => ({
    filename: `app:///${file}`,
    ...(Option.isSome(name) ? { function: name.value } : {}),
    lineno: location.line1Based,
    colno:
      location.type === "SOURCE"
        ? location.column1Based
        : location.virtualOffset0Based + 1,
  }));
};

/** The nearest hundred frames, the deepest last, as Sentry reads them. */
const framesOf = (thrown: unknown): readonly (typeof Frame.Type)[] =>
  thrown instanceof Error && typeof thrown.stack === "string"
    ? pipe(
        parseHermesStack(afterMessage(thrown)).entries,
        Arr.map((entry) =>
          entry.type === "FRAME" ? frameOf(entry) : Option.none()
        ),
        Arr.getSomes,
        Arr.take(100),
        Arr.reverse
      )
    : [];

const codeOf = (thrown: unknown): string => {
  const code = Predicate.hasProperty(thrown, "code") ? thrown.code : undefined;

  return Option.match(codeName(typeof code === "number" ? `${code}` : code), {
    onNone: () => "",
    onSome: (known) => `(${known})`,
  });
};

const typeOf: (thrown: unknown) => string = flow(
  (thrown) => (thrown instanceof Error ? thrown.name : undefined),
  identifier,
  Option.getOrElse(() => "Error")
);

const causeOf = (thrown: unknown): Option.Option<unknown> =>
  thrown instanceof Error ? Option.fromNullishOr(thrown.cause) : Option.none();

/** What was thrown, then its cause, and the cause of that, five at most. */
const chainOf = (thrown: unknown): readonly unknown[] =>
  Arr.unfold({ left: 5, next: Option.some(thrown) }, ({ left, next }) =>
    left === 0
      ? Option.none()
      : Option.map(next, (error) => [
          error,
          { left: left - 1, next: causeOf(error) },
        ])
  );

export interface Crash {
  readonly thrown: unknown;
  readonly caught: Caught;
  readonly fatal: boolean;
  /** 32 hexadecimal digits. */
  readonly id: string;
  /** In milliseconds. */
  readonly at: number;
  readonly release: string;
  /** The build's number, when native tells it. */
  readonly build: string | undefined;
  /** The id of the bundle's source map, which a release has. */
  readonly debugId: string | undefined;
}

export const crashEvent = ({
  at,
  build,
  caught,
  debugId,
  fatal,
  id,
  release,
  thrown,
}: Crash): CrashEvent => {
  // Sentry lists the first error of a chain last.
  const values = Arr.reverse(
    Arr.map(chainOf(thrown), (error, index) => ({
      // The code rides in the type, for one issue per code. It is often all a
      // refusal from native tells of where it came from.
      type: `${typeOf(error)}${index === 0 ? codeOf(error) : ""}`,
      mechanism: { type: caught, handled: caught !== "onerror" },
      stacktrace: { frames: framesOf(error) },
    }))
  );
  const files = Arr.dedupe(
    Arr.flatMap(values, ({ stacktrace }) =>
      Arr.map(stacktrace.frames, ({ filename }) => filename)
    )
  );
  const dist = identifier(build);

  return {
    event_id: id,
    timestamp: at / 1000,
    platform: "javascript",
    level: fatal ? "fatal" : "error",
    environment: "production",
    release,
    ...(Option.isSome(dist) ? { dist: dist.value } : {}),
    exception: { values },
    ...(debugId === undefined
      ? {}
      : {
          debug_meta: {
            images: Arr.map(files, (code_file) => ({
              type: "sourcemap" as const,
              code_file,
              debug_id: debugId,
            })),
          },
        }),
  };
};

const Envelope = Schema.fromJsonString(
  Schema.Struct({ event_id: CrashEvent.fields.event_id })
);

const Item = Schema.fromJsonString(
  Schema.Struct({
    type: Schema.Literal("event"),
    content_type: Schema.Literal("application/json"),
    length: Schema.Int,
  })
);

/**
 * The envelope of one event, in Base64 as native takes it. An event with a
 * field of another shape fails rather than leave. Every shape is of ASCII
 * characters, so the length in characters is the length in bytes.
 */
export const envelope = Effect.fnUntraced(function* (event: CrashEvent) {
  const header = yield* Schema.encodeEffect(Envelope)(event);
  const payload = yield* Schema.encodeEffect(Schema.fromJsonString(CrashEvent))(
    event
  );
  const item = yield* Schema.encodeEffect(Item)({
    type: "event",
    content_type: "application/json",
    length: payload.length,
  });

  return Base64.encode(`${header}\n${item}\n${payload}\n`);
});
