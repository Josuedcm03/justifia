import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { renderIntl } from "@/app/(dashboard)/review/test-support";
import { PageHeader } from "@/components/page-header";

describe("PageHeader", () => {
  it("renders the title, the one-line description and the action as before", () => {
    renderIntl(
      <PageHeader
        title="Users"
        description="Manage accounts"
        action={<button type="button">New</button>}
      />,
    );

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Users",
    );
    expect(screen.getByText("Manage accounts")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "More information" }),
    ).toBeNull();
  });

  it("accepts inline pieces in the description, such as the state badges", () => {
    renderIntl(
      <PageHeader
        title="Request"
        description={
          <span>
            Request 6 · <strong>Pending</strong>
          </span>
        }
      />,
    );

    expect(screen.getByText("Pending").tagName).toBe("STRONG");
  });

  it("opens a long explanation from an i next to the title", async () => {
    renderIntl(
      <PageHeader title="Reports" hint="How the rankings are computed." />,
    );

    const title = screen.getByRole("heading", { level: 1 });
    expect(screen.queryByText("How the rankings are computed.")).toBeNull();
    await userEvent.click(
      within(title.parentElement as HTMLElement).getByRole("button", {
        name: "More information",
      }),
    );

    expect(
      await screen.findByText("How the rankings are computed."),
    ).toBeInTheDocument();
  });
});
