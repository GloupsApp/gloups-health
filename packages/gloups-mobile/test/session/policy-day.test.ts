import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import { expect, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import { POLICY } from "../../src/session/services/policy-notice.ts";

const PAGES = `${import.meta.dirname}/../../../gloups-front/src/data/legal.ts`;

layer(NodeFileSystem.layer)("the day of the policy", (it) => {
  // An older day here would tell nobody who agreed between the two.
  it.effect("is the one its page says", () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const pages = yield* files.readFileString(PAGES);
      expect(pages).toContain(`export const PUBLISHED = "${POLICY}";`);
    })
  );
});
