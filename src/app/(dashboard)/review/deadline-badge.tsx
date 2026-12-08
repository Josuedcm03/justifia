import { cn } from "cn";

import type { DeadlineStatus } from "@/lib/intake/business-days";

/**
 * What the badge can show: the RN-08 state, or `en_pausa` for a request in
 * coordination (ES-5). `en_pausa` is a display status only; `DeadlineStatus`
 * stays the three computed states.
 */
export type DeadlineBadgeStatus = DeadlineStatus | "en_pausa";

// The RN-08 state as a status pill (docs/design-system.md §5 Badge, §2.5). The
// state is always written as text; colour only reinforces it (§7). A paused
// deadline is muted: it is not an alarm.
const TONES: Record<DeadlineBadgeStatus, string> = {
  en_plazo: "bg-muted text-muted-foreground",
  por_vencer: "bg-warning/10 text-warning-ink",
  vencida: "bg-destructive/10 text-destructive-ink",
  en_pausa: "bg-muted text-muted-foreground",
};

/**
 * The row of the request that is due first (FE-2): a left accent bar and a
 * faint tint. It is a position, not a state, so it is deliberately quiet; the
 * words reach assistive technology through `FirstDueMark`, because colour and
 * a border alone never carry meaning (§7).
 */
export const FIRST_DUE_ROW = "border-l-4 border-l-primary bg-primary/5";

/** The hidden words that announce the first-due row to a screen reader. */
export function FirstDueMark({ label }: { label: string }) {
  return <span className="sr-only">{label}</span>;
}

export function DeadlineBadge({
  status,
  label,
  title,
}: {
  status: DeadlineBadgeStatus;
  label: string;
  /** Longer wording on hover, e.g. the alert window of a due-soon state. */
  title?: string;
}) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex w-fit items-center rounded-full px-3 py-1 text-xs font-medium",
        TONES[status],
      )}
    >
      {label}
    </span>
  );
}
