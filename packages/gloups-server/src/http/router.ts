import { promisify } from 'node:util';
import { brotliDecompress, gunzip, inflate } from 'node:zlib';
import { ByteSize, Cause, Effect, Option, type Scope } from 'effect';
import { HttpRouter, HttpServerError, HttpServerRequest, HttpServerResponse } from 'effect/http';
import { BadRequestException, HttpException, UnauthorizedException } from './errors';
import { EventProducerScope } from '../ai/sse';
import type { AuthService } from '../auth/auth.service';
import { RateLimiter, clientIp, type Throttle } from './rate-limit';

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

type Authenticator = Pick<AuthService, 'verifyAccessToken' | 'userExists'>;

const bodyLimit = ByteSize.mebibytes(8);
const decompressors = {
  br: promisify(brotliDecompress),
  deflate: promisify(inflate),
  gzip: promisify(gunzip),
};

function bodyTooLarge(): HttpException {
  return new HttpException({ statusCode: 413, message: 'request entity too large' }, 413);
}

function parseBody(request: HttpServerRequest.HttpServerRequest) {
  const contentType = request.headers['content-type']?.split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json') return Effect.undefined;
  const encoding = request.headers['content-encoding']?.toLowerCase() ?? 'identity';
  if (encoding !== 'identity' && encoding !== 'br' && encoding !== 'deflate' && encoding !== 'gzip') {
    return Effect.fail(
      new HttpException({ statusCode: 415, message: `unsupported content encoding "${encoding}"` }, 415),
    );
  }

  return request.arrayBuffer.pipe(
    Effect.provideService(HttpServerRequest.MaxBodySize, bodyLimit),
    Effect.mapError(({ reason }) => {
      if (reason instanceof HttpServerError.RequestParseError && reason.reason === 'BodyTooLarge') {
        return bodyTooLarge();
      }
      return new BadRequestException('invalid_body');
    }),
    Effect.flatMap((bytes) =>
      encoding === 'identity'
        ? Effect.succeed(Buffer.from(bytes))
        : Effect.tryPromise({
            try: () =>
              decompressors[encoding](Buffer.from(bytes), { maxOutputLength: Number(bodyLimit) }),
            catch: (error) =>
              error instanceof RangeError && 'code' in error && error.code === 'ERR_BUFFER_TOO_LARGE'
                ? bodyTooLarge()
                : new BadRequestException('invalid_body'),
          }),
    ),
    Effect.flatMap((text) =>
      Effect.try({
        try: (): unknown => {
          if (text.length === 0) return undefined;
          const body: unknown = JSON.parse(new TextDecoder().decode(text));
          if (body === null || typeof body !== 'object') throw new BadRequestException('invalid_body');
          return body;
        },
        catch: () => new BadRequestException('invalid_body'),
      }),
    ),
  );
}

function toResponse(value: unknown, status: number) {
  if (HttpServerResponse.isHttpServerResponse(value)) return Effect.succeed(value);
  if (status === 204 || value === undefined) return Effect.succeed(HttpServerResponse.empty({ status }));
  return HttpServerResponse.json(value, { status });
}

export function routeFailure(cause: Cause.Cause<unknown>, method: string, path: string) {
  if (Cause.hasInterruptsOnly(cause)) return Effect.interrupt;
  const error = Cause.squash(cause);
  if (error instanceof HttpException) {
    return Effect.succeed(HttpServerResponse.jsonUnsafe(error.getResponse(), { status: error.getStatus() }));
  }
  return Effect.logError('Unhandled HTTP request failure').pipe(
    Effect.annotateLogs({ method, route: path }),
    Effect.as(
      HttpServerResponse.jsonUnsafe({ statusCode: 500, message: 'Internal server error' }, { status: 500 }),
    ),
  );
}

export function routeRegistrar(auth: Authenticator, producerScope: Scope.Scope, throttleRequests: boolean) {
  const routes: HttpRouter.Route[] = [];
  const limiter = throttleRequests ? new RateLimiter() : undefined;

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

  function withRequest<E, R>(
    method: string,
    path: string,
    handle: (
      request: HttpServerRequest.HttpServerRequest,
      body: unknown,
      limit: (userId?: string) => void,
    ) => Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>,
    throttle?: Throttle,
  ) {
    return Effect.gen(function* () {
      const responseHeaders: Record<string, string> = {};
      const result = yield* Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const body = yield* parseBody(request);
        const peer = Option.getOrElse(request.peerAddress, () => 'unknown');
        return yield* handle(request, body, (userId) =>
          limiter?.check(
            `${method} ${path}`,
            clientIp(peer, request.headers['x-forwarded-for']),
            userId,
            responseHeaders,
            throttle,
          ),
        );
      }).pipe(Effect.catchCause((cause) => routeFailure(cause, method, path)));
      return HttpServerResponse.setHeaders(result, responseHeaders);
    });
  }

  function withAuthenticatedRequest<E, R>(
    method: string,
    path: string,
    handle: (userId: string, body: unknown) => Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>,
  ) {
    return withRequest(method, path, (request, body, limit) =>
      withUser(request.headers, limit, (userId) => handle(userId, body)),
    );
  }

  function withUser<A, E, R>(
    headers: RouteRequest['headers'],
    limit: (userId: string) => void,
    handle: (userId: string) => Effect.Effect<A, E, R>,
  ) {
    return authenticate(headers).pipe(
      Effect.flatMap((userId) => {
        limit(userId);
        return handle(userId);
      }),
    );
  }

  function add(
    method: Method,
    path: Path,
    dispatch: (request: RouteRequest, limit: (userId?: string) => void) => RouteEffect,
    options: RouteOptions = {},
  ): void {
    const status = options.status ?? (method === 'POST' ? 201 : 200);
    const handle = withRequest(
      method,
      path,
      (request, body, limit) =>
        Effect.gen(function* () {
          const params = yield* HttpRouter.params;
          const query = new URL(request.url, 'http://localhost').searchParams;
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
            limit,
          );
          return yield* toResponse(value, status);
        }).pipe(Effect.provideService(EventProducerScope, producerScope)),
      options.throttle,
    );
    routes.push(HttpRouter.route(method, path, handle));
  }

  const registrar: RouteRegistrar = {
    authenticated(method, path, handle, options) {
      add(
        method,
        path,
        (request, limit) => withUser(request.headers, limit, (userId) => handle({ ...request, userId })),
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
  };
  return { routes, registrar, withAuthenticatedRequest };
}
