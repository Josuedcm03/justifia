import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { renderIntl } from "@/app/(dashboard)/review/test-support";
import { InfoHint } from "@/components/info-hint";

describe("InfoHint", () => {
  it("renders a labelled button and keeps the text hidden until it is pressed", () => {
    renderIntl(<InfoHint>How this works</InfoHint>, "es");

    const button = screen.getByRole("button", { name: "Más información" });
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("How this works")).not.toBeInTheDocument();
  });

  it("uses the English label in the English catalog", () => {
    renderIntl(<InfoHint>How this works</InfoHint>, "en");

    expect(
      screen.getByRole("button", { name: "More information" }),
    ).toBeInTheDocument();
  });

  it("opens the explanation on press and closes it with Escape", async () => {
    renderIntl(<InfoHint>How this works</InfoHint>, "es");

    await userEvent.click(
      screen.getByRole("button", { name: "Más información" }),
    );
    expect(await screen.findByText("How this works")).toBeInTheDocument();

    await userEvent.keyboard("{Escape}");
    expect(screen.queryByText("How this works")).not.toBeInTheDocument();
  });

  it("opens from the keyboard", async () => {
    renderIntl(<InfoHint>How this works</InfoHint>, "es");

    await userEvent.tab();
    expect(
      screen.getByRole("button", { name: "Más información" }),
    ).toHaveFocus();
    await userEvent.keyboard("{Enter}");

    expect(await screen.findByText("How this works")).toBeInTheDocument();
  });

  it("accepts a custom accessible name", () => {
    renderIntl(<InfoHint label="About the signals">Text</InfoHint>, "es");

    expect(
      screen.getByRole("button", { name: "About the signals" }),
    ).toBeInTheDocument();
  });
});
