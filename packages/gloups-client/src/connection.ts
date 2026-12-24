import * as Domain from '@alchemy.run/domain';
import { GloupsApi } from '@gloups/domain/GloupsApi.api';
import { Session } from '@gloups/domain/Session.middleware';
import * as Effect from 'effect/Effect';
import * as Headers from 'effect/http/Headers';
import * as HttpClient from 'effect/http/HttpClient';
import * as Layer from 'effect/Layer';
import * as Redacted from 'effect/Redacted';
import * as RpcMiddleware from 'effect/rpc/RpcMiddleware';
import * as Socket from 'effect/socket/Socket';

import { photoServerLive } from './photos.ts';

type OpenSocket = (url: string, headers: Readonly<Record<string, string>>) => WebSocket;

export interface Connection {
  /** `https://api.gloups.app`, with no path. */
  readonly origin: string;
  /** The session, as the sign-in answered it. */
  readonly token: Redacted.Redacted;
  /** Opens a WebSocket that carries these headers. The default is React Native's way. */
  readonly openSocket?: OpenSocket;
}

/** React Native's own takes headers in a third argument, which the browser's type does not know. */
const reactNativeSocket: OpenSocket = (url, headers) =>
  Reflect.construct(globalThis.WebSocket, [url, undefined, { headers }]);

/**
 * The way to the server for an app that keeps its session itself. This is the
 * one place that holds the token: a call carries it inside its message, and a
 * live read or a photo in a header.
 */
export const nativeConnection = ({ openSocket = reactNativeSocket, origin, token }: Connection) => {
  const authorization = `Bearer ${Redacted.value(token)}`;
  const protocol = Domain.protocolWebSocket(`${origin}/api`).pipe(
    // The protocol reads any answer as its own, whatever its status. An error
    // page has to fail with that status, or it cannot be told from a lost reply.
    Layer.provide(Layer.effect(HttpClient.HttpClient, HttpClient.HttpClient.pipe(Effect.map(HttpClient.filterStatusOk)))),
    Layer.provide(Layer.succeed(Socket.WebSocketConstructor, (url) => openSocket(url, { authorization }))),
  );
  const session = RpcMiddleware.layerClient(Session, ({ next, request }) =>
    next({ ...request, headers: Headers.set(request.headers, 'authorization', authorization) }),
  );
  return Layer.merge(
    GloupsApi.layerClient.pipe(Layer.provide([protocol, session])),
    photoServerLive({ origin, token }),
  );
};
