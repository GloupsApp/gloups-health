import { AccountAdmissionGuard } from "@accounts/account-admission.guard";
import { Public } from "@api/public-route.decorator";
import { Controller, Get, UseGuards } from "@nestjs/common";

@Controller("per-method")
export class MethodFixture {
  readonly value = "synthetic";

  @Get("guarded")
  @UseGuards(AccountAdmissionGuard)
  guarded() {
    return this.value;
  }

  @Get("anonymous")
  @Public()
  anonymous() {
    return this.value;
  }
}
