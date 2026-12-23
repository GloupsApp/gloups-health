import * as Axiom from '@alchemy.run/axiom';
import * as Cloudflare from '@alchemy.run/cloudflare';
import * as Alchemy from 'alchemy';
import { adopt } from 'alchemy/AdoptPolicy';
import * as Output from 'alchemy/Output';
import { Effect, pipe, String as Str } from 'effect';

/*
 * Where telemetry is kept. These are production's running resources: a changed
 * logical id or property would replace one, and lose what it holds.
 */

function stageSlug(stage: string) {
  return pipe(stage, Str.replaceAll(/[^a-zA-Z0-9-]/g, '-'), Str.toLowerCase);
}

/** Anonymous events of the app. */
export const MobileEventsDataset = Cloudflare.AnalyticsEngine.Dataset('GloupsMobileEvents', {
  dataset: 'gloups_mobile_events',
});

export const AxiomTraces = Axiom.Dataset(
  'GloupsTraces',
  Alchemy.Stack.useSync(({ stage }) => ({
    name: `gloups-${stageSlug(stage)}-traces`,
    kind: 'otel:traces:v1' as const,
    description: 'Gloups API OpenTelemetry traces',
    retentionDays: 7,
    useRetentionPeriod: true,
  })),
).pipe(adopt(true));

export const AxiomLogs = Axiom.Dataset(
  'GloupsLogs',
  Alchemy.Stack.useSync(({ stage }) => ({
    name: `gloups-${stageSlug(stage)}-logs`,
    kind: 'otel:logs:v1' as const,
    description: 'Gloups API operational logs',
    retentionDays: 7,
    useRetentionPeriod: true,
  })),
).pipe(adopt(true));

export const AxiomMetrics = Axiom.Dataset(
  'GloupsMetrics',
  Alchemy.Stack.useSync(({ stage }) => ({
    name: `gloups-${stageSlug(stage)}-metrics`,
    kind: 'otel:metrics:v1' as const,
    description: 'Gloups API metrics',
    retentionDays: 7,
    useRetentionPeriod: true,
  })),
).pipe(adopt(true));

/** May write to this stage's three datasets, and nothing else. */
export const AxiomIngest = Effect.gen(function* () {
  const { stage } = yield* Alchemy.Stack;
  const traces = yield* AxiomTraces;
  const logs = yield* AxiomLogs;
  const metrics = yield* AxiomMetrics;
  const slug = stageSlug(stage);

  return yield* Axiom.ApiToken('GloupsAxiomIngest', {
    name: `gloups-${slug}-ingest`,
    description: 'Worker OTLP ingest token for Gloups API',
    datasetCapabilities: Output.all(traces.name, logs.name, metrics.name).pipe(
      Output.map(([tracesName, logsName, metricsName]) => ({
        [tracesName]: { ingest: ['create'] },
        [logsName]: { ingest: ['create'] },
        [metricsName]: { ingest: ['create'] },
      })),
    ),
  });
});
