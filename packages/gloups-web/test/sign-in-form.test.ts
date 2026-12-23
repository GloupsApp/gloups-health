import { describe, expect, it } from "bun:test";

import { Effect } from "effect";
import { Router } from "effect/ui";
import { HtmlServer } from "effect/ui/html";

import { SignInPage } from "../src/pages/sign-in-page";
import { AppRoute } from "../src/routes";

describe("the sign-in form the server sends", () => {
  // Until the script runs, Enter submits the form the browser's own way, which
  // writes every named field into the address, and so into request logs.
  it("names no field, so the browser can't put a password in the address", async () => {
    const { html } = await Effect.runPromise(
      HtmlServer.renderToHtml(SignInPage, { fromAgent: true }).pipe(
        Effect.provide(Router.memory({ routes: AppRoute, url: "/sign-in" })),
        Effect.scoped
      )
    );

    expect(html).toContain('type="password"');
    expect(html).not.toMatch(/<(?:input|button)[^>]*\sname=/u);
  });
});
