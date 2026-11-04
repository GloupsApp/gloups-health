import nodePath from "node:path";
import { fileURLToPath } from "node:url";

import { z } from "zod";

export const sourceLocation = z.strictObject({
  source_column: z.coerce.number().int().min(1).max(1_000_000),
  source_file: z
    .string()
    .max(240)
    .regex(
      /^packages\/gloups-server\/(?:src|dist)\/(?:[A-Za-z\d_-][A-Za-z\d._-]*\/)*[A-Za-z\d_-][A-Za-z\d._-]*\.(?:[cm]?js|tsx?)$/u
    ),
  source_line: z.coerce.number().int().min(1).max(1_000_000),
});

const ownedFrame = (line: string) => {
  const frame =
    /^\s+at (?:[^()\r\n]* \()?(?<location>.+?):(?<line>\d{1,7}):(?<column>\d{1,7})\)?\s*$/u.exec(
      line
    );

  if (!frame) {
    return;
  }

  const location = frame.groups?.["location"] ?? "";

  const file = location.startsWith("file://")
    ? fileURLToPath(location)
    : location;

  if (!nodePath.isAbsolute(file)) {
    return;
  }

  const path =
    /(?:^|\/)(?<source>packages\/gloups-server\/(?:src|dist)\/.+)$/u.exec(file)
      ?.groups?.["source"];

  const parsed = sourceLocation.safeParse({
    source_column: frame.groups?.["column"],
    source_file: path,
    source_line: frame.groups?.["line"],
  });

  return parsed.success ? parsed.data : undefined;
};

/** Retain one owned code location. Error messages and arbitrary stack text never leave memory. */
export const failureLocation = (error: Error | undefined) => {
  let found: z.infer<typeof sourceLocation> | undefined;

  try {
    const rawStack = error?.stack;
    const stack = z.string().safeParse(rawStack);

    if (!error || !stack.success) {
      return;
    }

    const header = error.message
      ? `${error.name}: ${error.message}`
      : error.name;

    if (!stack.data.startsWith(`${header}\n`)) {
      return;
    }

    // Skip the complete message, including embedded newlines and fake frames.
    const lines = stack.data
      .slice(header.length, header.length + 16_384)
      .split("\n")
      .slice(0, 100);

    for (const line of lines) {
      const frame = ownedFrame(line);

      if (frame) {
        found = frame;
        break;
      }
    }
  } catch {
    // Unusual custom Error.stack accessors must not affect application behavior.
  }

  return found;
};
