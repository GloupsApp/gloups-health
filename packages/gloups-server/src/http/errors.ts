type ErrorBody = Readonly<Record<string, unknown>>;

export class HttpException extends Error {
  constructor(
    private readonly body: ErrorBody,
    private readonly status: number,
  ) {
    super(typeof body.message === 'string' ? body.message : undefined);
    this.name = new.target.name;
  }

  getResponse(): ErrorBody {
    return this.body;
  }

  getStatus(): number {
    return this.status;
  }
}

function response(statusCode: number, error: string, body: string | ErrorBody): ErrorBody {
  return typeof body === 'string' ? { statusCode, message: body, error } : body;
}

export class BadRequestException extends HttpException {
  constructor(body: string | ErrorBody) {
    super(response(400, 'Bad Request', body), 400);
  }
}

export class UnauthorizedException extends HttpException {
  constructor(body: string | ErrorBody) {
    super(response(401, 'Unauthorized', body), 401);
  }
}

export class ForbiddenException extends HttpException {
  constructor(body: string | ErrorBody) {
    super(response(403, 'Forbidden', body), 403);
  }
}

export class NotFoundException extends HttpException {
  constructor(body: string | ErrorBody) {
    super(response(404, 'Not Found', body), 404);
  }
}

export class ConflictException extends HttpException {
  constructor(body: string | ErrorBody) {
    super(response(409, 'Conflict', body), 409);
  }
}

export class UnprocessableEntityException extends HttpException {
  constructor(body: string | ErrorBody) {
    super(response(422, 'Unprocessable Entity', body), 422);
  }
}

export class ServiceUnavailableException extends HttpException {
  constructor(body: string | ErrorBody) {
    super(response(503, 'Service Unavailable', body), 503);
  }
}
