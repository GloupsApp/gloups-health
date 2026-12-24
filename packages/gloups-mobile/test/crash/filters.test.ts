// What the native filters let through, read in their source: CI has neither
// SDK to run them with. `device/ingest.ts` holds what an app on a phone really
// sends to the same list.
import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { flow } from "effect/Function";
import * as Order from "effect/Order";
import * as Record from "effect/Record";
import * as Str from "effect/String";

const sourceOf = (file: string) =>
  FileSystem.FileSystem.use((fs) =>
    fs.readFileString(`${import.meta.dirname}/../../plugins/crash/${file}`)
  ).pipe(Effect.provide(NodeServices.layer));

/** The groups of each match, once each, in the order of the alphabet. */
const found = (source: string, pattern: RegExp): readonly string[] =>
  Arr.sort(
    Arr.dedupe(
      Arr.map(Arr.fromIterable(Str.matchAll(source, pattern)), (match) =>
        Arr.join(Arr.drop([...match], 1), ".")
      )
    ),
    Order.String
  );

/** Each option the SDK is started with. */
const optionsOf = flow(
  Str.matchAll(/^ *options\.(\w+) = (.+)$/gmu),
  Arr.fromIterable,
  Arr.map(([, name = "", value = ""]) => [name, value] as const),
  Record.fromEntries
);

/** What is read of the report the SDK made, and of what it holds. */
const CARRIED = String.raw`((?:event|original\w*)\??\.\w+)`;

const readAsIs = (source: string) =>
  found(
    source,
    new RegExp(
      String.raw`(?<!(?:identifier|filename|stacktrace)\()\b${CARRIED}`,
      "gu"
    )
  );

const readThrough = (source: string) =>
  found(
    source,
    new RegExp(String.raw`\b(identifier|filename|stacktrace)\(${CARRIED}`, "gu")
  );

/** The only words a report may hold: a name in the code, and that of a file. */
const NAME = "^[A-Za-z0-9_.$:<>+~-]{1,160}$";
const FILE = "^[A-Za-z0-9_.+-]{1,160}$";

const NOTHING_ELSE_IS_SENT = {
  attachScreenshot: "false",
  attachViewHierarchy: "false",
  enableAutoSessionTracking: "false",
  maxAttachmentSize: "0",
  maxBreadcrumbs: "0",
  sendClientReports: "false",
  sendDefaultPii: "false",
};

describe("ios", () => {
  const read = sourceOf("crash-reporting.swift");

  it.effect("starts Sentry to send crashes, and nothing else", () =>
    Effect.gen(function* () {
      const options = yield* Effect.map(read, optionsOf);

      expect(options).toMatchObject({
        ...NOTHING_ELSE_IS_SENT,
        beforeBreadcrumb: "{ _ in nil }",
        enableAutoPerformanceTracing: "false",
        enableCaptureFailedRequests: "false",
        enableLogs: "false",
        enableMemoryIntrospection: "false",
        enableSwizzling: "false",
      });
    })
  );

  it.effect(
    "rebuilds each report from nothing, and drops what is attached",
    () =>
      Effect.gen(function* () {
        const source = yield* read;
        const options = optionsOf(source);

        expect(options).toMatchObject({
          beforeSend: "{ event in",
          beforeSendWithHint: "{ event, hint in",
        });
        expect(source).toMatch(
          /let clean = Sentry\.Event\(level: event\.level\)[\s\S]+\n {4}return clean\n {2}\}/u
        );
        // The SDK calls this one alone when both are there.
        expect(source).toMatch(
          /let rebuild = options\.beforeSend\n.+\n {4}hint\.attachments = \[\]\n {4}return rebuild\?\(event\)\n {2}\}\n {2}RNSentryStart\.start/u
        );
      })
  );

  it.effect("takes no word of the app from the report", () =>
    Effect.gen(function* () {
      const source = yield* read;

      expect(source).toContain("Sentry.Exception(value: nil, type:");
      expect(source).toContain('identifier(original.type) ?? "NativeError"');
      expect(source).toContain("registers: [:]");
      expect(source).toContain(`"${NAME}"`);
      expect(source).toContain(`"${FILE}"`);
      expect(readThrough(source)).toStrictEqual([
        "filename.original.codeFile",
        "filename.original.fileName",
        "filename.original.package",
        "identifier.event.dist",
        "identifier.event.releaseName",
        "identifier.original.function",
        "identifier.original.module",
        "identifier.original.platform",
        "identifier.original.type",
        "identifier.originalMechanism.type",
        "stacktrace.event.stacktrace",
        "stacktrace.original.stacktrace",
      ]);
      // Numbers, yes or no, and where the binaries are.
      expect(readAsIs(source)).toStrictEqual([
        "event.debugMeta",
        "event.eventId",
        "event.exceptions",
        "event.level",
        "event.platform",
        "event.threads",
        "event.timestamp",
        "original.columnNumber",
        "original.crashed",
        "original.current",
        "original.debugID",
        "original.imageAddress",
        "original.imageAddressRaw",
        "original.imageSize",
        "original.imageVmAddress",
        "original.imageVmAddressRaw",
        "original.inApp",
        "original.instructionAddress",
        "original.isMain",
        "original.lineNumber",
        "original.mechanism",
        "original.symbolAddress",
        "original.threadId",
        "original.type",
        "originalMechanism.handled",
        "originalMechanism.synthetic",
      ]);
    })
  );
});

describe("android", () => {
  const read = sourceOf("crash-reporting.kt");

  it.effect("starts Sentry to send crashes, and nothing else", () =>
    Effect.gen(function* () {
      const source = yield* read;
      const options = Record.mapKeys(optionsOf(source), (name) =>
        Str.uncapitalize(Str.replace(name, /^is/u, ""))
      );

      expect(options).toMatchObject(NOTHING_ELSE_IS_SENT);
      expect(source).toContain("options.setBeforeBreadcrumb { _, _ -> null }");
    })
  );

  it.effect(
    "rebuilds each report from nothing, and drops what is attached",
    () =>
      Effect.gen(function* () {
        const source = yield* read;

        expect(source).toMatch(
          /options\.setBeforeSend \{ event, hint ->\n {4}hint\.clearAttachments\(\)\n/u
        );
        // The last expression of the block, which is what the SDK sends.
        expect(source).toMatch(
          /\n {4}io\.sentry\.SentryEvent\(event\.timestamp\)\.apply \{[\s\S]+?\n {4}\}\n {2}\}\n\}/u
        );
      })
  );

  it.effect("takes no word of the app from the report", () =>
    Effect.gen(function* () {
      const source = yield* read;

      expect(source).toContain(`"${NAME}"`);
      expect(source).toContain(`"${FILE}"`);
      expect(source).toContain('identifier(original.type) ?: "NativeError"');
      expect(readThrough(source)).toStrictEqual([
        "filename.original.codeFile",
        "filename.original.debugFile",
        "filename.original.filename",
        "filename.original.getPackage",
        "identifier.event.dist",
        "identifier.event.release",
        "identifier.original.function",
        "identifier.original.module",
        "identifier.original.platform",
        "identifier.original.type",
        "identifier.originalMechanism.type",
        "stacktrace.original.stacktrace",
      ]);
      expect(readAsIs(source)).toStrictEqual([
        "event.debugMeta",
        "event.eventId",
        "event.exceptions",
        "event.level",
        "event.platform",
        "event.threads",
        "event.timestamp",
        "original.arch",
        "original.codeId",
        "original.colno",
        "original.debugId",
        "original.id",
        "original.imageAddr",
        "original.imageSize",
        "original.instructionAddr",
        "original.isCrashed",
        "original.isCurrent",
        "original.isInApp",
        "original.isMain",
        "original.lineno",
        "original.mechanism",
        "original.symbolAddr",
        "original.threadId",
        "original.type",
        "original.uuid",
        "originalMechanism.isHandled",
        "originalMechanism.synthetic",
        "originalMeta.images",
      ]);
    })
  );
});
