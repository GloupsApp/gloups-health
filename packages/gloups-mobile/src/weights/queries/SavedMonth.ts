import { GloupsUI } from "@gloups/client/GloupsUI";
import { MonthId } from "@gloups/domain/Journal/Month.id";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Stream from "effect/Stream";
import * as Query from "effect/ui/Query";

/**
 * A month of the journal, live, and kept for a start with no network. It ends
 * as the journal's own does, with what was last seen still there.
 */
export class SavedMonth extends Query.StreamService<SavedMonth>()(
  "weights/SavedMonth",
  {
    args: { month: MonthId },
    success: GloupsUI.MonthBook.SnapshotSchema,
    error: GloupsUI.MonthBook.error,
    persist: true,
  }
) {
  static readonly layer = this.toLayer(({ month }) =>
    GloupsUI.MonthBook.changes({ key: month }).pipe(
      Stream.flatMap((result) => {
        if (AsyncResult.isSuccess(result)) {
          return Stream.succeed(result.value);
        }

        return AsyncResult.isFailure(result) &&
          !result.waiting &&
          !Cause.hasInterruptsOnly(result.cause)
          ? Stream.failCause(result.cause)
          : Stream.empty;
      })
    )
  );
}
