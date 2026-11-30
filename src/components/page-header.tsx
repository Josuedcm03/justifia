import type { ReactNode } from "react";
import { cn } from "cn";

import { InfoHint } from "@/components/info-hint";

/**
 * The standard opening of every dashboard screen (docs/design-system.md §4.3):
 * one h1 on the display step (24/32 on mobile, 32/40 from `md`), one muted
 * line of context, optional action aligned to the right.
 * Use this rather than hand-rolling a title so the rhythm stays identical
 * across screens.
 *
 * `description` is the one visible line; it may carry inline pieces such as
 * the state badges of the staff detail. `hint` is for a long explanation of
 * how the screen works: it opens from an "i" next to the title instead of
 * taking a paragraph under it.
 */
export function PageHeader({
  title,
  description,
  hint,
  action,
  className,
}: {
  title: string;
  description?: ReactNode;
  hint?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between",
        className,
      )}
    >
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <h1 className="text-display-mobile md:text-display">{title}</h1>
          {hint ? <InfoHint>{hint}</InfoHint> : null}
        </div>
        {description ? (
          <p className="text-muted-foreground max-w-prose">{description}</p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
