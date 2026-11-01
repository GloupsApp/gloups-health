import { AuthenticationHttp } from "@authentication/authentication-http.port";
import { Inject, Injectable } from "@nestjs/common";
import type { NestMiddleware } from "@nestjs/common";
import type { NodeRequest, NodeResponse } from "@nestjs/platform-node";

@Injectable()
export class AuthenticationMiddleware implements NestMiddleware {
  private readonly http: AuthenticationHttp;
  constructor(@Inject(AuthenticationHttp) http: AuthenticationHttp) {
    this.http = http;
  }
  use(request: NodeRequest, response: NodeResponse, next: () => void) {
    return this.http.handle(request, response, next);
  }
}
