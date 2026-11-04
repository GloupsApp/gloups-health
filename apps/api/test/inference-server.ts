import "reflect-metadata";
import { once } from "node:events";

import { API_CONFIG } from "@api/api-config.module";
import { AppModule } from "@api/app.module";
import type { ApiConfig } from "@api/config";
import {
  configureHttpApplication,
  httpApplicationOptions,
} from "@api/http-application";
import { Public } from "@api/public-route.decorator";
import { BriefProvider } from "@companion/application/ports/brief-provider.port";
import type { ReadyContext } from "@companion/domain/inference-brief";
import { SyntheticBriefProvider } from "@companion/integrations/synthetic-brief.provider";
import { Controller, Get, Param, Post } from "@nestjs/common";
import { NodeAdapter } from "@nestjs/platform-node";
import type { NestNodeApplication } from "@nestjs/platform-node";
import { Test } from "@nestjs/testing";
import { z } from "zod";

const modes = z.enum(["normal", "hold", "failure", "invalid"]);

interface InferenceFixtureState {
  calls: number;
  followUps: number;
  last: ReadyContext | null;
  lastFollowUp: Parameters<BriefProvider["followUp"]>[0] | null;
  mode: z.infer<typeof modes>;
  release: EventTarget;
}

const state: InferenceFixtureState = {
  calls: 0,
  followUps: 0,
  last: null,
  lastFollowUp: null,
  mode: modes.parse("normal"),
  release: new EventTarget(),
};

const synthetic = new SyntheticBriefProvider();

const invalid = {
  result: {
    action: null,
    kind: "observations" as const,
    references: ["foreign-reference"],
  },
  units: 2,
};

const provider: BriefProvider = {
  async followUp(input, signal) {
    state.lastFollowUp = input;
    state.followUps += 1;
    const currentMode = state.mode;

    if (currentMode === "hold") {
      // Simulate a provider that can still deliver a result after a stop.
      const releaseSignal = AbortSignal.timeout(7500);
      await once(state.release, "release", { signal: releaseSignal });

      return synthetic.followUp(input, releaseSignal);
    }

    if (currentMode === "failure") {
      throw new Error("Synthetic follow-up failure");
    }

    return currentMode === "invalid"
      ? invalid
      : synthetic.followUp(input, signal);
  },
  async generate(context, signal) {
    state.last = context;
    state.calls += 1;
    const currentMode = state.mode;

    if (currentMode === "hold") {
      await once(state.release, "release", { signal });
    }

    if (currentMode === "failure") {
      throw new Error("Synthetic provider failure");
    }

    if (currentMode === "invalid") {
      return invalid;
    }

    return synthetic.generate(context, signal);
  },
};

@Controller("__fixture/inference")
@Public()
class InferenceFixtureController {
  private readonly state = state;

  @Get()
  read() {
    const { calls, followUps, last, lastFollowUp } = this.state;

    return { calls, followUps, last, lastFollowUp };
  }

  @Post(":mode")
  change(@Param("mode") input: string) {
    const next = modes.parse(input);
    this.state.release.dispatchEvent(new Event("release"));
    this.state.release = new EventTarget();
    this.state.mode = next;

    return { mode: next };
  }
}

const fixture = await Test.createTestingModule({
  controllers: [InferenceFixtureController],
  imports: [AppModule],
})
  .overrideProvider(BriefProvider)
  .useValue(provider)
  .compile();

const app = fixture.createNestApplication<NestNodeApplication>(
  new NodeAdapter(),
  httpApplicationOptions
);

const config = app.get<ApiConfig>(API_CONFIG);

configureHttpApplication(app);

app.enableShutdownHooks();

await app.listen(config.PORT, config.API_HOST);
