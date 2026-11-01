import { Public } from "@api/public-route.decorator";
import { Controller, Inject, Post, Req, Res } from "@nestjs/common";
import type { NodeRequest, NodeResponse } from "@nestjs/platform-node";
import { MobileTelemetryHttp } from "@observability/mobile-telemetry-http";

@Controller("api/telemetry/mobile")
export class MobileTelemetryController {
  private readonly http: MobileTelemetryHttp;

  constructor(@Inject(MobileTelemetryHttp) http: MobileTelemetryHttp) {
    this.http = http;
  }

  @Post()
  @Public()
  post(@Req() request: NodeRequest, @Res() response: NodeResponse) {
    return this.http.handle(request, response);
  }
}
