// Drill evaluation (BK-9, RNF-08). Pure: the CLI feeds it four instants and
// records the verdict. The bounds are decided on the exact milliseconds, never
// on the rounded hours shown in the report.

const HOUR_MS = 3_600_000;

/** Verified restore, manual steps included, at most this long. */
export const RESTORE_BOUND_HOURS = 4;
/** Data loss (failure instant minus snapshot instant), at most this long. */
export const LOSS_BOUND_HOURS = 24;

export type DrillInput = {
  /** The owner's recorded start, before any manual step. */
  drillStart: Date;
  /** The failure instant the owner declares. */
  failureAt: Date;
  /** The instant the restore was verified. */
  end: Date;
  /** `snapshotAt` of the backup header. */
  snapshotAt: Date;
};

export type DrillEvaluation = {
  /** `end - drillStart`, hours, two decimals. */
  restoreHours: number;
  /** `failureAt - snapshotAt`, hours, two decimals. */
  lossHours: number;
  restoreMet: boolean;
  lossMet: boolean;
  /** Both bounds hold. A failed bound means RNF-08 is not met. */
  met: boolean;
};

const hours = (ms: number) => Math.round((ms / HOUR_MS) * 100) / 100;

export function evaluateDrill(input: DrillInput): DrillEvaluation {
  const { drillStart, failureAt, end, snapshotAt } = input;
  for (const instant of [drillStart, failureAt, end, snapshotAt]) {
    if (Number.isNaN(instant.getTime())) {
      throw new RangeError("The drill evaluation needs valid instants.");
    }
  }

  const restoreMs = end.getTime() - drillStart.getTime();
  const lossMs = failureAt.getTime() - snapshotAt.getTime();
  const restoreMet = restoreMs <= RESTORE_BOUND_HOURS * HOUR_MS;
  const lossMet = lossMs <= LOSS_BOUND_HOURS * HOUR_MS;

  return {
    restoreHours: hours(restoreMs),
    lossHours: hours(lossMs),
    restoreMet,
    lossMet,
    met: restoreMet && lossMet,
  };
}
