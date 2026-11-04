import { Effect } from 'effect';

export class Logger {
  constructor(private readonly component: string) {}

  log(message: string): void {
    Effect.runSync(Effect.logInfo(message).pipe(Effect.annotateLogs('component', this.component)));
  }

  warn(message: string): void {
    Effect.runSync(Effect.logWarning(message).pipe(Effect.annotateLogs('component', this.component)));
  }

  error(message: string): void {
    Effect.runSync(Effect.logError(message).pipe(Effect.annotateLogs('component', this.component)));
  }
}
