import { AccountAdmissionGuard } from "@accounts/account-admission.guard";
import { RouteFixture } from "@api-test/admission/route-fixture";
import { Controller, UseGuards } from "@nestjs/common";

@Controller("guarded")
@UseGuards(AccountAdmissionGuard)
export class GuardedFixture extends RouteFixture {}
