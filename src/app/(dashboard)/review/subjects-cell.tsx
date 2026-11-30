"use client";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/**
 * The subjects of a request in one short line: the first name and "+N" for
 * the rest, e.g. "Cálculo I +2". The full list shows on hover or focus, and a
 * visually hidden copy of it carries the same text to screen readers, which
 * skip the abbreviated visible text.
 */
export function SubjectsCell({
  names,
  empty,
}: {
  names: readonly string[];
  /** The text for a request with no class rows. */
  empty: string;
}) {
  if (names.length === 0) return <span>{empty}</span>;
  const [first, ...rest] = names;
  if (rest.length === 0) return <span>{first}</span>;

  const full = names.join(", ");
  return (
    <Tooltip>
      <TooltipTrigger render={<span tabIndex={0} className="cursor-default" />}>
        <span aria-hidden="true">
          {first} <span className="text-muted-foreground">+{rest.length}</span>
        </span>
        <span className="sr-only">{full}</span>
      </TooltipTrigger>
      <TooltipContent>{full}</TooltipContent>
    </Tooltip>
  );
}
