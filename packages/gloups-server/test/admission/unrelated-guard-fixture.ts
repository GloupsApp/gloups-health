import { RouteFixture } from "@api-test/admission/route-fixture";
import { UnrelatedGuard } from "@api-test/admission/unrelated-guard";
import { Controller, UseGuards } from "@nestjs/common";

@Controller("unrelated-guard")
@UseGuards(UnrelatedGuard)
export class UnrelatedGuardFixture extends RouteFixture {}
