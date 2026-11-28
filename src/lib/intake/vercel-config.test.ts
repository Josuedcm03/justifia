// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

// D10: the sweep runs on the platform scheduler, once a day (the Hobby ceiling).
// D11: functions run next to the database. Neon is in aws-us-east-2 (Ohio),
// whose Vercel counterpart is cle1 (Cleveland).

const CONFIG = resolve(__dirname, "../../../vercel.json");

describe("vercel.json (task 5.5)", () => {
  it("schedules the intake sweep daily at 09:00 UTC (03:00 Managua)", () => {
    expect(existsSync(CONFIG)).toBe(true);
    const config = JSON.parse(readFileSync(CONFIG, "utf8"));
    expect(config.crons).toContainEqual({
      path: "/api/cron/intake-sweep",
      schedule: "0 9 * * *",
    });
  });

  it("retries pending teacher remissions daily at 10:00 UTC (TR-12, Hobby ceiling)", () => {
    const config = JSON.parse(readFileSync(CONFIG, "utf8"));
    expect(config.crons).toContainEqual({
      path: "/api/cron/remission-retry",
      schedule: "0 10 * * *",
    });
  });

  it("runs data retention daily at 11:00 UTC (05:00 Managua, DR-11)", () => {
    const config = JSON.parse(readFileSync(CONFIG, "utf8"));
    expect(config.crons).toContainEqual({
      path: "/api/cron/retention",
      schedule: "0 11 * * *",
    });
  });

  it("runs the backup daily at 12:00 UTC, after retention, so it mirrors the day's deletions (DR-11, BK-1)", () => {
    const config = JSON.parse(readFileSync(CONFIG, "utf8"));
    expect(config.crons).toContainEqual({
      path: "/api/cron/backup",
      schedule: "0 12 * * *",
    });
    const hourOf = (path: string) =>
      Number(
        config.crons
          .find((c: { path: string }) => c.path === path)
          .schedule.split(" ")[1],
      );
    expect(hourOf("/api/cron/backup")).toBeGreaterThan(
      hourOf("/api/cron/retention"),
    );
  });

  it("registers exactly the four scheduled jobs, each once (DR-11)", () => {
    const config = JSON.parse(readFileSync(CONFIG, "utf8"));
    expect(config.crons).toHaveLength(4);
    expect(config.crons.map((c: { path: string }) => c.path).sort()).toEqual([
      "/api/cron/backup",
      "/api/cron/intake-sweep",
      "/api/cron/remission-retry",
      "/api/cron/retention",
    ]);
  });

  it("pins functions to cle1, next to Neon aws-us-east-2", () => {
    const config = JSON.parse(readFileSync(CONFIG, "utf8"));
    expect(config.regions).toEqual(["cle1"]);
  });
});
