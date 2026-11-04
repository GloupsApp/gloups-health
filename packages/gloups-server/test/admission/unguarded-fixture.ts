import { RouteFixture } from "@api-test/admission/route-fixture";
import { Controller } from "@nestjs/common";

@Controller("unguarded")
export class UnguardedFixture extends RouteFixture {}
