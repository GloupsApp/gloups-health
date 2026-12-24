import { EdgeApi } from "@gloups/contracts";
import * as Layer from "effect/Layer";
import * as UiHttpApi from "effect/ui/UiHttpApi";

import { ConnectedAgents } from "./queries/ConnectedAgents.ts";
import { EdgeClient } from "./services/EdgeClient.ts";

/** Ends an assistant's access at once: its grant, and every token it holds. */
export class DisconnectAgent extends UiHttpApi.CommandService<DisconnectAgent>()(
  "agents/DisconnectAgent",
  {
    api: EdgeApi,
    client: EdgeClient,
    endpoint: "disconnect",
    group: "agents",
    invalidates: () => [ConnectedAgents],
  }
) {}

/** The connected assistants, over the session's own client. */
export const layer = Layer.merge(ConnectedAgents.layer, DisconnectAgent.layer);
