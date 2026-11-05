import { Effect, Option, type Scope } from 'effect';
import { HttpRouter, type HttpServerRequest, HttpServerResponse } from 'effect/http';
import { BadRequestException, UnauthorizedException } from './errors';
import { EventProducerScope } from '../ai/sse';
import type { Authenticator } from '../account/http/auth.routes';
import { RateLimiter, clientIp, type Throttle } from './rate-limit';
import { failureResponse, parseBody, toResponse } from './request';

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
type Path = `/${string}`;

interface RouteRequest {
  readonly body: unknown;
  readonly headers: HttpServerRequest.HttpServerRequest['headers'];
  readonly param: (key: string) => string;
  readonly query: (key: string) => string | undefined;
}

type RouteEffect = Effect.Effect<unknown, Error, Scope.Scope | EventProducerScope>;
type Handler<Request> = (request: Request) => RouteEffect;

interface RouteOptions {
  readonly body?: boolean;
  readonly status?: number;
  readonly throttle?: Throttle;
}

export interface RouteRegistrar {
  readonly authenticated: (
    method: Method,
    path: Path,
    handle: Handler<RouteRequest & { readonly userId: string }>,
    options?: RouteOptions,
  ) => void;
  readonly public: (
    method: Method,
    path: Path,
    handle: Handler<RouteRequest>,
    options?: RouteOptions,
  ) => void;
}

export function routeRegistrar(
  auth: Authenticator,
  producerScope: Scope.Scope,
  limiter: RateLimiter | undefined,
): {
  readonly registrar: RouteRegistrar;
  readonly routes: readonly HttpRouter.Route[];
} {
  const routes: HttpRouter.Route[] = [];

  function authenticate(headers: RouteRequest['headers']) {
    return Effect.gen(function* () {
      const authorization = headers.authorization;
      if (!authorization?.startsWith('Bearer ')) {
        return yield* Effect.fail(new UnauthorizedException('missing_access_token'));
      }
      const userId = yield* auth.verifyAccessToken(authorization.slice('Bearer '.length));
      if (!(yield* auth.userExists(userId))) {
        return yield* Effect.fail(new UnauthorizedException('user_no_longer_exists'));
      }
      return userId;
    });
  }

  function add(
    method: Method,
    path: Path,
    dispatch: (request: RouteRequest, limit: (userId?: string) => void) => RouteEffect,
    options: RouteOptions = {},
  ): void {
    const status = options.status ?? (method === 'POST' ? 201 : 200);
    routes.push(
      HttpRouter.route(method, path, (request) =>
        Effect.gen(function* () {
          const responseHeaders: Record<string, string> = {};
          const result = yield* Effect.gen(function* () {
            const { value: body } = yield* parseBody(request);
            const params = yield* HttpRouter.params;
            const query = new URL(request.url, 'http://localhost').searchParams;
            const peer = Option.getOrElse(request.peerAddress, () => 'unknown');
            const value = yield* dispatch(
              {
                body: options.body ? body : undefined,
                headers: request.headers,
                param: (key) => {
                  const value = params[key];
                  if (value === undefined) throw new BadRequestException('invalid_parameter');
                  return value;
                },
                query: (key) => query.get(key) ?? undefined,
              },
              (userId) =>
                limiter?.check(
                  `${method} ${path}`,
                  clientIp(peer, request.headers['x-forwarded-for']),
                  userId,
                  responseHeaders,
                  options.throttle,
                ),
            );
            return yield* toResponse(value, status);
          }).pipe(
            Effect.provideService(EventProducerScope, producerScope),
            Effect.catchCause((cause) => failureResponse(cause, method, path)),
          );
          return HttpServerResponse.setHeaders(result, responseHeaders);
        }),
      ),
    );
  }

  return {
    routes,
    registrar: {
      authenticated(method, path, handle, options) {
        add(
          method,
          path,
          (request, limit) =>
            Effect.gen(function* () {
              const userId = yield* authenticate(request.headers);
              limit(userId);
              return yield* handle({ ...request, userId });
            }),
          options,
        );
      },
      public(method, path, handle, options) {
        add(
          method,
          path,
          (request, limit) =>
            Effect.suspend(() => {
              limit();
              return handle(request);
            }),
          options,
        );
      },
    },
  };
}
