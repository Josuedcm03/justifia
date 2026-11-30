import Link from "next/link";
import {
  ArrowRight,
  Clock,
  Inbox,
  TriangleAlert,
  UserCheck,
  Users,
} from "lucide-react";
import { getTranslations } from "next-intl/server";

import { DegradedAlert } from "@/components/degraded-alert";
import { PageFrame } from "@/components/page-frame";
import { PageHeader } from "@/components/page-header";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/dal";
import { canCreateUsers } from "@/lib/auth/permissions";
import { getQueueSummary } from "@/lib/data/queue-summary";
import { getDashboardStats } from "@/lib/data/users";
import { shortcutsFor } from "@/lib/navigation";

/**
 * Role-aware home (BS-HOME-1, design decision 9 of `backoffice-ui-refresh`).
 *
 * - Shortcuts come from `shortcutsFor(rol)`, the same configuration and
 *   predicates as the sidebar, so the two cannot disagree. The dashboard and
 *   `/settings` are never offered.
 * - The user counts are system-wide totals (A-HOME-SCOPE, confirmed): they show
 *   only to roles that may open `/users`, and the stats read is not performed
 *   for any other role.
 * - A failed stats read shows the degraded alert instead of zeros (R10).
 * - For the secretary, the review shortcut leads the page as a featured card,
 *   above the counts: it is where her work starts. Same link, same order.
 * - The secretary's counts are her own work, not the user totals: pending,
 *   overdue and due-soon requests of her scope, each linking to the queue with
 *   the matching deadline filter. They are counts only and write no audit row.
 */
export default async function DashboardPage() {
  const user = await requireUser();
  const t = await getTranslations("dashboard");
  const nav = await getTranslations("nav");

  const allShortcuts = shortcutsFor(user.rol);
  const featured =
    user.rol === "secretaria"
      ? allShortcuts.find((link) => link.key === "review")
      : undefined;
  const shortcuts = allShortcuts.filter((link) => link !== featured);
  const isSecretary = user.rol === "secretaria";
  const stats =
    !isSecretary && canCreateUsers(user.rol) ? await getDashboardStats() : null;
  const summary = isSecretary
    ? await getQueueSummary(Number(user.sub), user.rol)
    : null;

  const queueCounts =
    summary && !summary.degraded
      ? [
          {
            key: "pending",
            label: t("queueCounts.pending"),
            hint: t("queueCounts.pendingHint"),
            value: summary.pendientes,
            icon: Inbox,
            href: "/review",
            tone: "border-t-primary",
            chip: "bg-primary/10 text-primary",
            figure: "",
          },
          {
            key: "overdue",
            label: t("queueCounts.overdue"),
            hint: t("queueCounts.overdueHint"),
            value: summary.vencidas,
            icon: TriangleAlert,
            href: "/review?plazo=vencida",
            tone: "border-t-destructive",
            chip: "bg-destructive/10 text-destructive-ink",
            figure: summary.vencidas > 0 ? "text-destructive-ink" : "",
          },
          {
            key: "dueSoon",
            label: t("queueCounts.dueSoon"),
            hint: t("queueCounts.dueSoonHint"),
            value: summary.porVencer,
            icon: Clock,
            href: "/review?plazo=por_vencer",
            tone: "border-t-warning",
            chip: "bg-warning/10 text-warning-ink",
            figure: summary.porVencer > 0 ? "text-warning-ink" : "",
          },
        ]
      : [];

  const counts = stats
    ? [
        { label: t("totalUsers"), value: stats.totalUsuarios, icon: Users },
        {
          label: t("activeUsers"),
          value: stats.usuariosActivos,
          icon: UserCheck,
        },
      ]
    : [];

  return (
    <PageFrame>
      <PageHeader title={t("title")} description={t("subtitle")} />

      {featured ? (
        <Link
          href={featured.href}
          prefetch={"prefetch" in featured ? featured.prefetch : undefined}
          data-featured="true"
          className="border-primary bg-primary/5 text-card-foreground shadow-soft hover:bg-primary/10 focus-visible:ring-ring focus-visible:ring-offset-background flex flex-col gap-4 rounded-xl border-2 p-6 outline-none focus-visible:ring-2 focus-visible:ring-offset-2 sm:flex-row sm:items-center"
        >
          <span
            aria-hidden="true"
            className="bg-primary text-primary-foreground flex size-14 shrink-0 items-center justify-center rounded-lg"
          >
            <featured.icon className="size-7" />
          </span>
          <span className="flex flex-1 flex-col gap-1">
            <span className="text-headline">{nav(featured.key)}</span>
            <span className="text-foreground">{t("featured.description")}</span>
          </span>
          <span className="bg-primary text-primary-foreground inline-flex h-11 w-fit shrink-0 items-center gap-2 rounded-lg px-6 text-sm font-medium">
            {t("featured.action")}
            <ArrowRight aria-hidden="true" className="size-4" />
          </span>
        </Link>
      ) : null}

      {stats?.degraded || summary?.degraded ? (
        <DegradedAlert message={t("degraded")} />
      ) : queueCounts.length > 0 ? (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {queueCounts.map((card) => (
            // The audited queue page is never prefetched (SR-11).
            <Link
              key={card.key}
              href={card.href}
              prefetch={false}
              data-count={card.key}
              className={`group border-border bg-card text-card-foreground shadow-soft hover:bg-muted/40 focus-visible:ring-ring focus-visible:ring-offset-background flex flex-col gap-1 rounded-xl border border-t-4 p-6 outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${card.tone}`}
            >
              <span className="mb-3 flex items-start justify-between">
                <span
                  aria-hidden="true"
                  className={`flex size-12 items-center justify-center rounded-lg ${card.chip}`}
                >
                  <card.icon className="size-6" />
                </span>
                <ArrowRight
                  aria-hidden="true"
                  className="text-muted-foreground size-5 transition-transform group-hover:translate-x-0.5"
                />
              </span>
              <span className="text-label text-muted-foreground">
                {card.label}
              </span>
              <span className={`text-display tabular-nums ${card.figure}`}>
                {card.value}
              </span>
              <span className="text-muted-foreground text-sm">{card.hint}</span>
            </Link>
          ))}
        </div>
      ) : counts.length > 0 ? (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {counts.map((card) => (
            <Card key={card.label}>
              <CardHeader className="gap-1">
                {/* Metric card — docs/design-system.md §5: a tinted icon chip,
                    the label, then the figure on the display step. */}
                <div
                  aria-hidden="true"
                  className="bg-brand-ink/10 text-primary mb-3 flex size-12 items-center justify-center rounded-lg"
                >
                  <card.icon className="size-6" />
                </div>
                <p className="text-label text-muted-foreground">{card.label}</p>
                <CardTitle className="text-display tabular-nums">
                  {card.value}
                </CardTitle>
              </CardHeader>
            </Card>
          ))}
        </div>
      ) : null}

      {shortcuts.length > 0 ? (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {shortcuts.map((link) => (
            // Shortcut card — docs/design-system.md §5: the tinted icon chip,
            // a title and one muted sentence; hover tint only on
            // hover-capable pointers, focus is the shared ring.
            <Link
              key={link.key}
              href={link.href}
              prefetch={"prefetch" in link ? link.prefetch : undefined}
              className="border-border bg-card text-card-foreground shadow-soft hover:bg-primary/5 focus-visible:ring-ring focus-visible:ring-offset-background flex flex-col gap-1 rounded-xl border p-6 outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
            >
              <span
                aria-hidden="true"
                className="bg-brand-ink/10 text-primary mb-3 flex size-12 items-center justify-center rounded-lg"
              >
                <link.icon className="size-6" />
              </span>
              <span className="text-title">{nav(link.key)}</span>
              <span className="text-muted-foreground text-sm">
                {t(`shortcuts.${link.key}`)}
              </span>
            </Link>
          ))}
        </div>
      ) : !stats && !summary && !featured ? (
        <p className="text-muted-foreground">
          {t(user.rol === "docente" ? "emptyDocente" : "empty")}
        </p>
      ) : null}
    </PageFrame>
  );
}
