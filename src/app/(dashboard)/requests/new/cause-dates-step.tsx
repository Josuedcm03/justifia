"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type FormEvent, useRef, useState, useTransition } from "react";

import { saveDetailsAction } from "@/app/(dashboard)/requests/new/actions";
import { FutureStartNotice } from "@/app/(dashboard)/requests/new/dates-recap";
import {
  Field,
  FieldErrors,
  StepShell,
  errorValuesOf,
  errorsOf,
  invalidProps,
} from "@/app/(dashboard)/requests/new/form-field";
import type { StepFlow } from "@/app/(dashboard)/requests/new/flow";
import {
  FLOW_PATH,
  startsAfterToday,
  stepHref,
} from "@/app/(dashboard)/requests/new/steps";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { CAUSAS, type Causa } from "@/lib/intake/causes";
import type { IntakeLimits } from "@/lib/parameters/derive";
import { errorKey, type FieldError } from "@/lib/validations/solicitud";

type Initial = {
  causa: string | null;
  fechaInicio: string | null;
  fechaFin: string | null;
};

const NEW_FLOW: StepFlow<"saveDetails"> = {
  basePath: FLOW_PATH,
  actions: { saveDetails: saveDetailsAction },
};

/**
 * Step 1: cause and dates (RF-01 b, RN-01, RN-05, RN-23). Nothing is validated
 * here: the action is the authority and answers with every invalid field at
 * once (RF-03), so the form never disagrees with the server. A start after
 * `today` only adds a note (FE-19): it blocks nothing and is no field error.
 * It offers the `causes` it is given, in that order (NP-11); a saved cause that
 * is not among them shows no selection and the inactive-cause alert (JI-CAUSE).
 */
export function CauseDatesStep({
  initial,
  fromReview = false,
  flow = NEW_FLOW,
  today,
  limits,
  causes = CAUSAS,
}: {
  initial: Initial;
  fromReview?: boolean;
  flow?: StepFlow<"saveDetails">;
  /** The Managua calendar day from the server; absent means no notice. */
  today?: string;
  /** The limits in force, which the end-date error states (NP-17). */
  limits?: IntakeLimits;
  /** The causes to offer, in the stored order; the page reads them (NP-11). */
  causes?: readonly Causa[];
}) {
  const t = useTranslations("intake");
  const router = useRouter();
  const inactive =
    initial.causa !== null &&
    initial.causa !== "" &&
    !(causes as readonly string[]).includes(initial.causa);
  const [causa, setCausa] = useState(inactive ? "" : (initial.causa ?? ""));
  // Followed only to decide the notice; the field stays uncontrolled.
  const [start, setStart] = useState(initial.fechaInicio ?? "");
  const [errors, setErrors] = useState<FieldError[]>(
    inactive ? [{ field: "causa", key: errorKey("causa_inactive") }] : [],
  );
  const [pending, startTransition] = useTransition();
  const endRef = useRef<HTMLInputElement>(null);

  // A one-day absence is the common case: picking the start fills an empty end
  // with the same day. The field stays uncontrolled and editable, and a value
  // the student already typed is never overwritten.
  function handleStartChange(value: string) {
    setStart(value);
    const end = endRef.current;
    if (value !== "" && end && end.value === "") end.value = value;
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const details = {
      causa,
      fechaInicio: String(form.get("fechaInicio") ?? ""),
      fechaFin: String(form.get("fechaFin") ?? ""),
    };

    startTransition(async () => {
      const result = await flow.actions.saveDetails(details);
      if (result.ok) {
        setErrors([]);
        router.push(stepHref(fromReview ? 4 : 2, flow.basePath));
      } else {
        setErrors(result.errors);
      }
    });
  }

  const causaErrors = errorsOf(errors, "causa");
  const startErrors = errorsOf(errors, "fechaInicio");
  const endErrors = errorsOf(errors, "fechaFin");

  return (
    <form onSubmit={handleSubmit} noValidate>
      <StepShell
        title={t("details.title")}
        description={t("details.description")}
        footer={
          <Button
            type="submit"
            size="lg"
            disabled={pending}
            className="w-full sm:ml-auto sm:w-auto"
          >
            {pending ? t("actions.saving") : t("actions.next")}
          </Button>
        }
      >
        <Field id="causa" label={t("details.causeLabel")} errors={causaErrors}>
          <RadioGroup
            value={causa}
            onValueChange={(value) => setCausa(String(value))}
            aria-labelledby="causa-label"
            {...invalidProps("causa", causaErrors)}
          >
            {causes.map((code) => (
              <label
                key={code}
                className="flex min-h-11 items-center gap-3 text-sm"
              >
                <RadioGroupItem value={code} className="mt-0.5" />
                {t(`causes.${code}`)}
              </label>
            ))}
          </RadioGroup>
        </Field>

        <div className="grid gap-6 sm:grid-cols-2">
          <Field
            id="fechaInicio"
            htmlFor="fechaInicio"
            label={t("details.startLabel")}
            errors={startErrors}
          >
            <Input
              id="fechaInicio"
              name="fechaInicio"
              type="date"
              defaultValue={initial.fechaInicio ?? ""}
              onChange={(event) => handleStartChange(event.target.value)}
              {...invalidProps("fechaInicio", startErrors)}
            />
          </Field>
          <Field
            id="fechaFin"
            htmlFor="fechaFin"
            label={t("details.endLabel")}
            errors={endErrors}
            values={errorValuesOf(limits)}
          >
            <Input
              id="fechaFin"
              name="fechaFin"
              type="date"
              ref={endRef}
              defaultValue={initial.fechaFin ?? ""}
              {...invalidProps("fechaFin", endErrors)}
            />
          </Field>
        </div>

        {today !== undefined && startsAfterToday({ from: start }, today) ? (
          <FutureStartNotice />
        ) : null}

        <FieldErrors id="form" errors={errorsOf(errors, "form")} />
      </StepShell>
    </form>
  );
}
