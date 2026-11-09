import { list } from '@gloups/contracts';
import { Schema } from 'effect';
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from 'effect/http-api';
import { agentScopeSchema } from '../domain/agent-access';
import { SignedIn } from '../../http/middleware';
import { NotFoundBody } from '../../http/errors';

const ConnectedAgent = Schema.Struct({
  clientId: Schema.String,
  name: Schema.String,
  uri: Schema.NullOr(Schema.String),
  icon: Schema.NullOr(Schema.String),
  scopes: list(agentScopeSchema),
  connectedAt: Schema.Date,
});

/**
 * The agents someone let into their account, and sending one away. The app
 * calls these with its token; the web's pages, with their session cookie.
 */
export const agentsApi = HttpApiGroup.make('agents')
  .add(HttpApiEndpoint.get('list', '/me/agents', { success: Schema.Struct({ agents: list(ConnectedAgent) }) }))
  .add(
    HttpApiEndpoint.delete('disconnect', '/me/agents/:clientId', {
      params: { clientId: Schema.String },
      success: HttpApiSchema.NoContent,
      error: NotFoundBody,
    }),
  )
  .middleware(SignedIn);
