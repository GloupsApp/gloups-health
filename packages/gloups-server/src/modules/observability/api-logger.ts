import { API_CONFIG } from "@api/api-config.module";
import type { ApiConfig } from "@api/config";
import { ConsoleLogger, Inject, Injectable } from "@nestjs/common";
import type { LogLevel } from "@nestjs/common";
import { failureLocation } from "@observability/failure-location";
import {
  operationalEvent,
  operationalLogFields,
} from "@observability/operational-log";
import type { OperationalLogFields } from "@observability/operational-log";
import { isSpanContextValid, trace } from "@opentelemetry/api";

type LoggerConfig = Pick<ApiConfig, "LOG_LEVEL" | "RELEASE_REVISION"> & {
  NODE_ENV: ApiConfig["NODE_ENV"] | "unknown";
};

/** Nest owns level filtering and argument handling; this boundary owns safe output. */
@Injectable()
export class ApiLogger extends ConsoleLogger {
  private readonly config: LoggerConfig;
  private requestContext?: () => OperationalLogFields;

  constructor(@Inject(API_CONFIG) config: LoggerConfig) {
    super({ colors: false, json: true, logLevels: [config.LOG_LEVEL] });
    this.config = config;
  }

  bindRequestContext(context: () => OperationalLogFields) {
    this.requestContext = context;
  }

  protected override printMessages(
    messages: unknown[],
    _context?: string,
    logLevel: LogLevel = "log",
    writeStreamType: "stdout" | "stderr" = "stdout",
    _errorStack?: Error["stack"],
    params?: OperationalLogFields
  ) {
    const event = operationalEvent.safeParse(messages[0]);
    // Framework startup chatter is diagnostic detail. Never serialize its free text.
    const level = !event.success && logLevel === "log" ? "debug" : logLevel;

    if (!this.isLevelEnabled(level)) {
      return;
    }

    const fields = operationalLogFields.parse({
      ...(event.success ? params : { component: "framework" }),
      ...this.requestContext?.(),
    });

    const error = messages.find((message) => message instanceof Error);
    const spanContext = trace.getActiveSpan()?.spanContext();

    const tracing =
      spanContext && isSpanContextValid(spanContext)
        ? { span_id: spanContext.spanId, trace_id: spanContext.traceId }
        : {};

    const record = {
      ...fields,
      ...failureLocation(error),
      ...tracing,
      environment: this.config.NODE_ENV,
      event: event.success ? event.data : "NEST_LOG",
      level: level === "log" ? "info" : level,
      observability: true,
      release: this.config.RELEASE_REVISION,
      service: "gloups-api",
      timestamp: new Date().toISOString(),
    };

    process[writeStreamType].write(`${JSON.stringify(record)}\n`);
  }
}
