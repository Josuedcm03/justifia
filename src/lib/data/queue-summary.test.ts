// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_PARAMETERS } from "@/lib/parameters/registry";

vi.mock("server-only", () => ({}));

const { scopeMock, countMock, parametersMock, queueReadMock } = vi.hoisted(
  () => ({
    scopeMock: vi.fn(),
    countMock: vi.fn(),
    parametersMock: vi.fn(),
    queueReadMock: vi.fn(),
  }),
);

vi.mock("@/lib/data/request-scope", () => ({ resolveRequestScope: scopeMock }));
vi.mock("@/lib/data/revision-queue", () => ({ countReviewQueue: countMock }));
vi.mock("@/lib/parameters/loader", () => ({
  getNormativeParameters: parametersMock,
}));
// The audited read must never be reached from a count.
vi.mock("@/lib/data/request-reads", () => ({
  recordQueueRead: queueReadMock,
}));

import { getQueueSummary } from "@/lib/data/queue-summary";

const NOW = new Date("2026-10-14T15:00:00.000Z");

beforeEach(() => {
  scopeMock.mockReset();
  scopeMock.mockResolvedValue({ kind: "facultad", facultadId: 4 });
  countMock.mockReset();
  countMock.mockResolvedValue({ pendientes: 5, vencidas: 2, porVencer: 1 });
  parametersMock.mockReset();
  parametersMock.mockResolvedValue({
    values: {
      ...DEFAULT_PARAMETERS,
      remissionBusinessDays: 3,
      alertBusinessDays: 2,
      nonWorkingDays: [{ fecha: "2030-06-15", descripcion: null }],
    },
    fallback: [],
    degraded: false,
  });
  queueReadMock.mockReset();
});

describe("getQueueSummary", () => {
  it("returns the three counts of the caller scope", async () => {
    expect(await getQueueSummary(7, "secretaria", NOW)).toEqual({
      degraded: false,
      pendientes: 5,
      vencidas: 2,
      porVencer: 1,
    });
    expect(scopeMock).toHaveBeenCalledWith(7, "secretaria");
  });

  it("wires the scope, the clock, the calendar and the rules like the queue page", async () => {
    await getQueueSummary(7, "secretaria", NOW);

    const [scope, now, calendar, rules] = countMock.mock.calls[0];
    expect(scope).toEqual({ kind: "facultad", facultadId: 4 });
    expect(now).toBe(NOW);
    expect(calendar.isNonWorkingDay("2030-06-15")).toBe(true);
    expect(rules).toEqual({ remissionBusinessDays: 3, alertBusinessDays: 2 });
  });

  it("writes no queue-read audit row", async () => {
    await getQueueSummary(7, "secretaria", NOW);

    expect(queueReadMock).not.toHaveBeenCalled();
  });

  it.each([
    ["the scope", () => scopeMock.mockRejectedValue(new Error("db down"))],
    ["the parameters", () => parametersMock.mockRejectedValue(new Error("x"))],
    ["the count", () => countMock.mockRejectedValue(new Error("db down"))],
  ])("is degraded, not zeros, when %s cannot be read", async (_name, fail) => {
    fail();

    expect(await getQueueSummary(7, "secretaria", NOW)).toEqual({
      degraded: true,
    });
  });
});
