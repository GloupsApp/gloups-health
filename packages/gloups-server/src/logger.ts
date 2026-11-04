import { Effect } from 'effect';

export class Logger {
  constructor(private readonly component: string) {}

  log(message: string) {
    return Effect.logInfo(message).pipe(Effect.annotateLogs('component', this.component));
  }

  warn(message: string) {
    return Effect.logWarning(message).pipe(Effect.annotateLogs('component', this.component));
  }

  error(message: string) {
    return Effect.logError(message).pipe(Effect.annotateLogs('component', this.component));
  }
}
