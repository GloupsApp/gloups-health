import { nativeConnection } from "@gloups/client/connection";
import * as Context from "effect/Context";
import type * as HttpClient from "effect/http/HttpClient";
import * as Layer from "effect/Layer";

import type { PhoneSession } from "./KeptSession.ts";

/** What takes a session to the server. A test gives a server of its own. */
export class Connection extends Context.Service<
  Connection,
  {
    /** `https://api.gloups.app`, with no path. */
    readonly origin: string;
    readonly open: (
      session: PhoneSession
    ) => Layer.Layer<
      Layer.Success<ReturnType<typeof nativeConnection>>,
      never,
      HttpClient.HttpClient
    >;
  }
>()("@gloups/mobile/session/services/Connection") {
  static readonly layer = ({ origin }: { readonly origin: string }) =>
    Layer.succeed(
      this,
      Connection.of({
        open: ({ token }) => nativeConnection({ origin, token }),
        origin,
      })
    );
}
