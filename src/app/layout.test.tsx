import { isValidElement, type ReactElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { ThemeProvider } from "@/components/theme-provider";

// The app opens in the light theme whatever the operating system prefers;
// the theme toggle still offers light, dark and system (U-02 finding).

vi.mock("next/font/google", () => ({
  Inter: () => ({ variable: "font-sans" }),
  Geist_Mono: () => ({ variable: "font-mono" }),
}));
vi.mock("next-intl/server", () => ({
  getMessages: async () => ({}),
  getTranslations: async () => (key: string) => key,
}));
vi.mock("@/i18n/locale", () => ({ getUserLocale: async () => "es" }));
vi.mock("@/components/theme-provider", () => ({
  ThemeProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/components/ui/sonner", () => ({ Toaster: () => null }));

type Props = { children?: ReactNode } & Record<string, unknown>;

// Walks the element tree the layout returns, without rendering <html>.
function findByType(node: ReactNode, type: unknown): ReactElement<Props> {
  const queue: ReactNode[] = [node];
  while (queue.length > 0) {
    const current = queue.shift();
    if (Array.isArray(current)) {
      queue.push(...current);
    } else if (isValidElement<Props>(current)) {
      if (current.type === type) return current;
      queue.push(current.props.children);
    }
  }
  throw new Error("element not found");
}

async function themeProps() {
  const { default: RootLayout } = await import("@/app/layout");
  const tree = await RootLayout({
    children: <p>page body</p>,
    params: Promise.resolve({}),
  } as Parameters<typeof RootLayout>[0]);
  return findByType(tree, ThemeProvider).props;
}

describe("root layout theme", () => {
  it("defaults to the light theme instead of the system one", async () => {
    expect((await themeProps()).defaultTheme).toBe("light");
  });

  it("keeps the system option the theme toggle offers", async () => {
    const props = await themeProps();
    expect(props.enableSystem).toBe(true);
    expect(props.attribute).toBe("class");
  });
});
