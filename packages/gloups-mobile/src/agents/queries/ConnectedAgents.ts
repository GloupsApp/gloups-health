import { EdgeApi } from "@gloups/contracts";
import * as UiHttpApi from "effect/ui/UiHttpApi";

import { EdgeClient } from "../services/EdgeClient.ts";

/** The assistants this person let into their account, asked for each time. */
export class ConnectedAgents extends UiHttpApi.QueryService<ConnectedAgents>()(
  "agents/ConnectedAgents",
  {
    api: EdgeApi,
    client: EdgeClient,
    endpoint: "list",
    group: "agents",
    idleTimeToLive: 0,
    staleTime: 0,
  }
) {}
