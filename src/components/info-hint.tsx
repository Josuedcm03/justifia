"use client";

import { Info } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { cn } from "cn";

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

/**
 * The "i" next to a title: an icon button that opens the text which only
 * EXPLAINS how something works. A warning, an error, an empty state or an
 * irreversible action is never hidden behind it; those stay visible in the
 * page. The button is a real button with an accessible name, so the text is
 * reachable by keyboard and screen reader and closes with Escape.
 */
export function InfoHint({
  children,
  label,
  className,
}: {
  /** The explanation, shown in the popover. */
  children: ReactNode;
  /** Accessible name of the button; defaults to "More information". */
  label?: string;
  className?: string;
}) {
  const t = useTranslations("common");

  return (
    <Popover>
      <PopoverTrigger
        aria-label={label ?? t("moreInfo")}
        className={cn(
          "text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring focus-visible:ring-offset-background inline-flex size-8 shrink-0 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-offset-2",
          className,
        )}
      >
        <Info aria-hidden="true" className="size-4" />
      </PopoverTrigger>
      <PopoverContent>{children}</PopoverContent>
    </Popover>
  );
}
