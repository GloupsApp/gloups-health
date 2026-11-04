import { Controller, Get } from "@nestjs/common";

@Controller("synthetic")
export class DuplicateFixture {
  readonly value = "duplicate";

  @Get("ok")
  get() {
    return this.value;
  }
}
