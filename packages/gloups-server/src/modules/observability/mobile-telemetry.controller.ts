import {
  ApiContractOperation,
  ApiErrorResponses,
  apiSchemaRef,
} from "@api/openapi";
import { Public } from "@api/public-route.decorator";
import { Controller, Inject, Post, Req, Res } from "@nestjs/common";
import type { NodeRequest, NodeResponse } from "@nestjs/platform-node";
import { ApiAcceptedResponse, ApiBody } from "@nestjs/swagger";
import { MobileTelemetryHttp } from "@observability/mobile-telemetry-http";

@Controller("api/telemetry/mobile")
export class MobileTelemetryController {
  private readonly http: MobileTelemetryHttp;

  constructor(@Inject(MobileTelemetryHttp) http: MobileTelemetryHttp) {
    this.http = http;
  }

  @Post()
  @Public()
  @ApiContractOperation({
    operationId: "recordMobileTelemetry",
    security: [],
    summary: "Record bounded anonymous mobile operational events",
  })
  @ApiBody({ required: true, schema: apiSchemaRef("MobileTelemetryBatch") })
  @ApiAcceptedResponse({
    description: "Mobile operational events accepted",
    schema: apiSchemaRef("MobileTelemetryAccepted"),
  })
  @ApiErrorResponses(400, 413, 429, 503)
  post(@Req() request: NodeRequest, @Res() response: NodeResponse) {
    return this.http.handle(request, response);
  }
}
