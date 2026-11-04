import { Context } from "effect";
import type { Effect } from "effect";

import type { UserId } from "../../core/auth/UserId";
import type { PersistenceError } from "../Errors/PersistenceError";

export class Accounts extends Context.Service<
  Accounts,
  {
    readonly exists: (id: UserId) => Effect.Effect<boolean, PersistenceError>;
  }
>()("gloups-v2/Accounts") {}
