import { NO_STORE, isScheduler } from "@/app/api/cron/scheduler-auth";
import { env } from "@/env";
import { getBackupDeps } from "@/lib/backup/deps";
import { runBackup } from "@/lib/backup/run";

// Daily backup (RNF-08): copies the whole database to one gzipped object and
// mirrors the documents into a separate private store. Only the platform
// scheduler may call it (shared credential check in `../scheduler-auth`).
// `?dry=1` reads everything and writes nothing to the backup store (BK-1). The
// run logs counts only and answers counts only: no id, name, pathname or text.
// While the backup token is unset the route answers `not_configured` and
// reads nothing (BK-6).

// One database object plus up to 200 documents a run; the mirror stops at 240 s.
// Next reads segment config statically, so this must be a literal, not an import.
export const maxDuration = 300;

export async function GET(request: Request): Promise<Response> {
  if (!isScheduler(request, env.CRON_SECRET)) {
    return Response.json(
      { error: "unauthorized" },
      { status: 401, headers: NO_STORE },
    );
  }

  // `new URL(request.url)`, not `nextUrl`: the access matrix passes a plain
  // `Request`.
  const dryRun = new URL(request.url).searchParams.get("dry") === "1";

  try {
    const wiring = getBackupDeps();
    if (!wiring.configured) {
      return Response.json(
        { error: "not_configured" },
        { status: 500, headers: NO_STORE },
      );
    }

    const counts = await runBackup(new Date(), wiring.deps, { dryRun });
    console.info(JSON.stringify({ event: "backup.run", ...counts }));
    return Response.json(counts, { headers: NO_STORE });
  } catch {
    // The event only: the error text may quote a row or a connection string.
    console.error(JSON.stringify({ event: "backup.failed" }));
    return Response.json(
      { error: "backup_failed" },
      { status: 500, headers: NO_STORE },
    );
  }
}
