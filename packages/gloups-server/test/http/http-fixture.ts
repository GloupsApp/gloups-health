import { Controller, Get, Post } from "@nestjs/common";

@Controller("synthetic")
export class HttpFixture {
  readonly value = "synthetic private failure";

  @Get("ok")
  get() {
    return this.value;
  }

  @Post("ok")
  post() {
    return this.value;
  }

  @Get("failure")
  fail() {
    throw new Error(this.value);
  }
}
