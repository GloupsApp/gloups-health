import type { ErrorEvent, StackFrame, Stacktrace } from "@sentry/react-native";

/** The part of the SDK's event hint this filter reads. */
interface CrashHint {
  readonly originalException?: unknown;
}

type DebugImage = NonNullable<
  NonNullable<ErrorEvent["debug_meta"]>["images"]
>[number];

const safeIdentifier = (value: string | undefined) =>
  value && /^[\w.$:<>+~-]{1,160}$/u.test(value) ? value : undefined;

const safeFile = (value: string | undefined) => {
  if (value && /^https?:\/\//iu.test(value)) {
    return;
  }

  const file = value?.split(/[?#]/u)[0]?.split(/[\\/]/u).at(-1);

  return file && /^[\w.+-]{1,160}$/u.test(file) ? file : undefined;
};

const frames = (stack: Stacktrace | undefined): Stacktrace => ({
  frames: (stack?.frames ?? []).slice(-100).map((original): StackFrame => {
    const frame: StackFrame = {};
    const file = safeFile(original.filename);
    const name = safeIdentifier(original.function);
    const module = safeIdentifier(original.module);
    const platform = safeIdentifier(original.platform);
    const debugId = safeIdentifier(original.debug_id);

    if (file) {
      frame.filename = original.filename?.startsWith("app:///")
        ? `app:///${file}`
        : file;
    }

    if (name) {
      frame.function = name;
    }

    if (module) {
      frame.module = module;
    }

    if (platform) {
      frame.platform = platform;
    }

    if (debugId) {
      frame.debug_id = debugId;
    }

    if (original.lineno !== undefined) {
      frame.lineno = original.lineno;
    }

    if (original.colno !== undefined) {
      frame.colno = original.colno;
    }

    if (original.in_app !== undefined) {
      frame.in_app = original.in_app;
    }

    if (
      original.instruction_addr &&
      /^0x[\da-f]+$/iu.test(original.instruction_addr)
    ) {
      frame.instruction_addr = original.instruction_addr;
    }

    return frame;
  }),
});

const CODE = /^-?[A-Za-z0-9_.:-]{1,64}$/u;

/**
 * An error raised in native code often reaches JavaScript with no stack, so
 * its code is the only clue to where it came from. It is kept only when it
 * looks like an identifier; the message never is.
 */
const hasCode = (original: unknown): original is { code: string | number } =>
  typeof original === "object" &&
  original !== null &&
  "code" in original &&
  (typeof original.code === "string" || typeof original.code === "number");

const errorCode = (hint: CrashHint | undefined): string | undefined => {
  const original = hint?.originalException;

  if (!hasCode(original)) {
    return;
  }

  const code = String(original.code);

  return CODE.test(code) ? code : undefined;
};

/** Rebuild the event from diagnostic fields; arbitrary context never survives. */
export const sanitizeCrashEvent = (
  event: ErrorEvent,
  hint?: CrashHint
): ErrorEvent => {
  const exceptions = (event.exception?.values ?? []).slice(-5);
  const code = errorCode(hint);

  const clean: ErrorEvent = {
    environment: "production",
    exception: {
      values: exceptions.map((exception, index) => ({
        mechanism: {
          handled: exception.mechanism?.handled ?? false,
          type: safeIdentifier(exception.mechanism?.type) ?? "generic",
        },
        stacktrace: frames(exception.stacktrace),
        // The code rides in the type: the server redacts every value, and a
        // code per issue is the grouping wanted. The SDK lists the original last.
        type:
          (safeIdentifier(exception.type) ?? "Error") +
          (code !== undefined && index === exceptions.length - 1
            ? `(${code})`
            : ""),
      })),
    },
    threads: {
      values: (event.threads?.values ?? []).slice(0, 20).map((thread) => ({
        crashed: thread.crashed ?? false,
        current: thread.current ?? false,
        stacktrace: frames(thread.stacktrace),
      })),
    },
    type: undefined,
  };

  if (event.event_id && /^[\da-f]{32}$/iu.test(event.event_id)) {
    clean.event_id = event.event_id;
  }

  if (event.timestamp !== undefined) {
    clean.timestamp = event.timestamp;
  }

  if (event.level !== undefined) {
    clean.level = event.level;
  }

  const release = safeIdentifier(event.release);

  if (release) {
    clean.release = release;
  }

  const dist = safeIdentifier(event.dist);

  if (dist) {
    clean.dist = dist;
  }

  const platform = safeIdentifier(event.platform);

  if (platform) {
    clean.platform = platform;
  }

  if (event.debug_meta?.images) {
    clean.debug_meta = {
      images: event.debug_meta.images.flatMap((image): DebugImage[] => {
        const debugId = safeIdentifier(image.debug_id);

        if (!debugId) {
          return [];
        }

        if (image.type === "macho" && /^0x[\da-f]+$/iu.test(image.image_addr)) {
          const cleanImage: DebugImage = {
            debug_id: debugId,
            image_addr: image.image_addr,
            type: "macho",
          };

          const file = safeFile(image.code_file);

          if (file) {
            cleanImage.code_file = file;
          }

          if (image.image_size !== undefined) {
            cleanImage.image_size = image.image_size;
          }

          return [cleanImage];
        }

        if (image.type !== "sourcemap") {
          return [];
        }

        return [
          {
            code_file: `app:///${safeFile(image.code_file) ?? "unknown"}`,
            debug_id: debugId,
            type: "sourcemap" as const,
          },
        ];
      }),
    };
  }

  return clean;
};
