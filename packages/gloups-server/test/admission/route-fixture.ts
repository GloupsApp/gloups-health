import { Get } from "@nestjs/common";

export class RouteFixture {
  readonly value = "synthetic";

  @Get("inherited")
  inherited() {
    return this.value;
  }
}
