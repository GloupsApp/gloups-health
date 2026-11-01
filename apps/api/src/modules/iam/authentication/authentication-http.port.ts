import type { NodeRequest, NodeResponse } from "@nestjs/platform-node";

export abstract class AuthenticationHttp {
  abstract handle(
    request: NodeRequest,
    response: NodeResponse,
    next: () => void
  ): Promise<void>;
}
