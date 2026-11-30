"use client";

import { Search } from "lucide-react";
import type { ComponentProps } from "react";
import { cn } from "cn";

import { Input } from "@/components/ui/input";

/**
 * The search field every table toolbar shares: a `type="search"` input with a
 * decorative magnifier inside its left edge. The icon is `aria-hidden`; the
 * field keeps the visible label the caller renders next to it.
 */
export function SearchInput({
  className,
  ...props
}: Omit<ComponentProps<typeof Input>, "type">) {
  return (
    <div className="relative">
      <Search
        aria-hidden="true"
        className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
      />
      <Input type="search" className={cn("h-11 pl-9", className)} {...props} />
    </div>
  );
}
