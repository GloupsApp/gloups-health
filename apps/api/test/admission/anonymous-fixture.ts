import { RouteFixture } from "@api-test/admission/route-fixture";
import { Public } from "@api/public-route.decorator";
import { Controller } from "@nestjs/common";

@Controller("anonymous")
@Public()
export class AnonymousFixture extends RouteFixture {}
