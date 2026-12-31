import { EdgeApi } from "@gloups/contracts";
import { UiHttpApi } from "effect/ui";

import { AccountClient } from "../services/account-client.ts";

/** The assistants this person let in. */
export class GetConnectedAgents extends UiHttpApi.QueryService<GetConnectedAgents>()(
  "agents/GetConnectedAgents",
  {
    api: EdgeApi,
    client: AccountClient,
    endpoint: "list",
    group: "agents",
    // Gone with the page: whoever signs in next must not see it for a moment.
    idleTimeToLive: 0,
    staleTime: "10 seconds",
  }
) {}
