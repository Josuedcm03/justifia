"use client";

import { useId } from "react";

import { Label } from "@/components/ui/label";

/** The select control the table toolbars share (native, so GET works). */
export const TOOLBAR_SELECT_CLASS =
  "border-input bg-card text-foreground focus-visible:border-primary focus-visible:ring-ring/40 h-11 w-full rounded-lg border px-3 text-sm outline-none focus-visible:ring-3";

export type ToolbarSelectOption = { value: string; label: string };

/**
 * A labelled native select for a toolbar. It is uncontrolled and keyed by the
 * URL value, so it follows a clear link or the back button; `autoSubmit`
 * submits the surrounding GET form as soon as an option is chosen.
 */
export function ToolbarSelect({
  name,
  label,
  value,
  options,
  autoSubmit = false,
}: {
  name: string;
  label: string;
  value: string;
  options: readonly ToolbarSelectOption[];
  autoSubmit?: boolean;
}) {
  const id = useId();

  return (
    <div className="flex w-full flex-col gap-1.5 sm:w-auto">
      <Label htmlFor={id}>{label}</Label>
      <select
        key={value}
        id={id}
        name={name}
        defaultValue={value}
        onChange={
          autoSubmit
            ? (event) => event.currentTarget.form?.requestSubmit()
            : undefined
        }
        className={TOOLBAR_SELECT_CLASS}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}
