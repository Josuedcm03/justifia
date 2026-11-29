import { describe, expect, it } from "vitest";

import { evaluateDrill } from "./drill";

const at = (iso: string) => new Date(iso);

// Snapshot instant S and drill start fixed; each case moves the end or the
// failure instant. Bounds: restore at most 4 h, loss at most 24 h (RNF-08).
const SNAPSHOT = "2026-11-29T12:00:00.000Z";
const START = "2026-11-30T14:00:00.000Z";
// 22 h after the snapshot: inside the loss bound.
const FAILURE_WITHIN = "2026-11-30T10:00:00.000Z";

function evaluate(endIso: string, failureIso: string = FAILURE_WITHIN) {
  return evaluateDrill({
    drillStart: at(START),
    failureAt: at(failureIso),
    end: at(endIso),
    snapshotAt: at(SNAPSHOT),
  });
}

describe("evaluateDrill: restore bound", () => {
  it("is met at 3 h 59", () => {
    const result = evaluate("2026-11-30T17:59:00.000Z");
    expect(result.restoreHours).toBeCloseTo(3.98, 2);
    expect(result.restoreMet).toBe(true);
    expect(result.met).toBe(true);
  });

  it("is met at exactly 4 h", () => {
    const result = evaluate("2026-11-30T18:00:00.000Z");
    expect(result.restoreHours).toBe(4);
    expect(result.restoreMet).toBe(true);
    expect(result.met).toBe(true);
  });

  it("is not met at 4 h 01", () => {
    const result = evaluate("2026-11-30T18:01:00.000Z");
    expect(result.restoreHours).toBeCloseTo(4.02, 2);
    expect(result.restoreMet).toBe(false);
    expect(result.met).toBe(false);
  });

  it("is not met one millisecond past 4 h, whatever the rounding shows", () => {
    const result = evaluate("2026-11-30T18:00:00.001Z");
    expect(result.restoreHours).toBe(4);
    expect(result.restoreMet).toBe(false);
    expect(result.met).toBe(false);
  });
});

describe("evaluateDrill: loss bound (Bound exceeded)", () => {
  it("is met at exactly 24 h between the snapshot and the failure", () => {
    const result = evaluate(
      "2026-11-30T15:00:00.000Z",
      "2026-11-30T12:00:00.000Z",
    );
    expect(result.lossHours).toBe(24);
    expect(result.lossMet).toBe(true);
    expect(result.met).toBe(true);
  });

  it("is met at 23 h 59", () => {
    const result = evaluate(
      "2026-11-30T15:00:00.000Z",
      "2026-11-30T11:59:00.000Z",
    );
    expect(result.lossHours).toBeCloseTo(23.98, 2);
    expect(result.lossMet).toBe(true);
  });

  it("is not met at 25 h", () => {
    const result = evaluate(
      "2026-11-30T15:00:00.000Z",
      "2026-11-30T13:00:00.000Z",
    );
    expect(result.lossHours).toBe(25);
    expect(result.lossMet).toBe(false);
    expect(result.met).toBe(false);
  });
});

describe("evaluateDrill: both bounds", () => {
  it("needs both: a met restore with an exceeded loss is not met", () => {
    const result = evaluate(
      "2026-11-30T15:00:00.000Z",
      "2026-11-30T13:00:00.000Z",
    );
    expect(result.restoreMet).toBe(true);
    expect(result.lossMet).toBe(false);
    expect(result.met).toBe(false);
  });

  it("needs both: a met loss with an exceeded restore is not met", () => {
    const result = evaluate("2026-11-30T19:00:00.000Z");
    expect(result.restoreMet).toBe(false);
    expect(result.lossMet).toBe(true);
    expect(result.met).toBe(false);
  });

  it("rejects an instant that is not a date", () => {
    expect(() =>
      evaluateDrill({
        drillStart: new Date("not a date"),
        failureAt: at(START),
        end: at(START),
        snapshotAt: at(SNAPSHOT),
      }),
    ).toThrow(RangeError);
  });
});
