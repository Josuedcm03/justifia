import { render, screen, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { AppSidebar } from "@/components/app-sidebar";
import { SidebarProvider } from "@/components/ui/sidebar";
import type { RolUsuario } from "@/lib/validations/auth";

import enMessages from "../../../../i18n/en.json";
import esMessages from "../../../../i18n/es.json";

const { requireUserMock, getDashboardStatsMock, getQueueSummaryMock, perms } =
  vi.hoisted(() => ({
    requireUserMock: vi.fn(),
    getDashboardStatsMock: vi.fn(),
    getQueueSummaryMock: vi.fn(),
    // `catalogOverride` lets a test flip one sidebar predicate to prove the home
    // reads the same one.
    perms: { catalogOverride: null as boolean | null },
  }));

vi.mock("@/lib/auth/dal", () => ({ requireUser: requireUserMock }));

vi.mock("@/lib/data/users", () => ({
  getDashboardStats: getDashboardStatsMock,
}));

// The secretary's counts come from one loader; its own tests prove the wiring
// and that it writes no audit row.
vi.mock("@/lib/data/queue-summary", () => ({
  getQueueSummary: getQueueSummaryMock,
}));

vi.mock("@/lib/auth/permissions", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/auth/permissions")>();
  return {
    ...actual,
    canManageCatalog: (rol: RolUsuario | undefined) =>
      perms.catalogOverride ?? actual.canManageCatalog(rol),
  };
});

// The page echoes keys, like the other page tests.
vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}));

// The real sidebar reads the real catalogs through this mock (the same shape
// as `app-sidebar.test.tsx`), so a missing label shows up as a missing label.
vi.mock("next-intl", () => ({
  useTranslations: (namespace: string) => (key: string) => {
    const catalog = esMessages as Record<
      string,
      Record<string, unknown> | undefined
    >;
    return catalog[namespace]?.[key] as string | undefined;
  },
}));

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));

// Exposes the `prefetch` prop the Reports shortcut must set to false.
vi.mock("next/link", async () =>
  (await import("@/app/(dashboard)/review/test-support")).linkDouble(),
);

beforeAll(() => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }),
  });
});

beforeEach(() => {
  requireUserMock.mockReset();
  getDashboardStatsMock.mockReset();
  getDashboardStatsMock.mockResolvedValue({
    totalUsuarios: 42,
    usuariosActivos: 17,
    degraded: false,
  });
  getQueueSummaryMock.mockReset();
  getQueueSummaryMock.mockResolvedValue({
    degraded: false,
    pendientes: 9,
    vencidas: 3,
    porVencer: 2,
  });
  perms.catalogOverride = null;
});

function sessionFor(rol: RolUsuario) {
  return { sub: "1", login: "caller", rol, nombre: "Caller" };
}

async function renderHome(rol: RolUsuario) {
  requireUserMock.mockResolvedValue(sessionFor(rol));
  const { default: DashboardPage } =
    await import("@/app/(dashboard)/(home)/page");
  return render(await DashboardPage());
}

/** The shortcut cards: the secretary's count cards are not shortcuts. */
function shortcutHrefs() {
  return screen
    .queryAllByRole("link")
    .filter((a) => !a.hasAttribute("data-count"))
    .map((a) => a.getAttribute("href"));
}

// BS-HOME-1 "Home per role" table.
const HOME_PER_ROLE: readonly (readonly [RolUsuario, string[], boolean])[] = [
  ["estudiante", ["/requests", "/requests/new", "/enrollment"], false],
  ["docente", [], false],
  [
    "administrador",
    ["/catalog/asignaturas", "/catalog/docentes", "/users"],
    true,
  ],
  [
    "coordinacion",
    [
      "/coordination",
      "/reports",
      "/catalog/asignaturas",
      "/catalog/docentes",
      "/users",
    ],
    true,
  ],
  [
    "secretaria",
    [
      "/review",
      "/catalog/asignaturas",
      "/catalog/docentes",
      "/catalog/inscripciones",
      "/catalog/import",
      "/users",
      "/parameters",
    ],
    // The secretary's cards count her own queue, not the users.
    false,
  ],
];

describe("DashboardPage (BS-HOME-1)", () => {
  beforeAll(async () => {
    // The first dynamic import transforms the whole page tree.
    await import("@/app/(dashboard)/(home)/page");
  }, 60_000);

  it.each(HOME_PER_ROLE)(
    "%s sees exactly its shortcut cards, in menu order",
    async (rol, hrefs) => {
      await renderHome(rol);

      expect(shortcutHrefs()).toEqual(hrefs);
    },
  );

  it.each(HOME_PER_ROLE)(
    "%s sees user-count cards only when it may open /users",
    async (rol, _hrefs, showsCounts) => {
      await renderHome(rol);

      if (showsCounts) {
        expect(screen.getByText("totalUsers")).toBeInTheDocument();
        expect(screen.getByText("42")).toBeInTheDocument();
        expect(screen.getByText("activeUsers")).toBeInTheDocument();
        expect(screen.getByText("17")).toBeInTheDocument();
      } else {
        expect(screen.queryByText("totalUsers")).not.toBeInTheDocument();
        expect(screen.queryByText("activeUsers")).not.toBeInTheDocument();
        expect(screen.queryByText("42")).not.toBeInTheDocument();
      }
    },
  );

  it.each([["estudiante"], ["docente"]] as const)(
    "does not perform the stats read for %s",
    async (rol) => {
      await renderHome(rol);

      expect(getDashboardStatsMock).not.toHaveBeenCalled();
    },
  );

  it.each([["administrador"], ["coordinacion"]] as const)(
    "performs the stats read once for %s",
    async (rol) => {
      await renderHome(rol);

      expect(getDashboardStatsMock).toHaveBeenCalledTimes(1);
      expect(getQueueSummaryMock).not.toHaveBeenCalled();
    },
  );

  it("reads the queue counts, and not the user stats, for secretaria", async () => {
    await renderHome("secretaria");

    expect(getQueueSummaryMock).toHaveBeenCalledTimes(1);
    expect(getQueueSummaryMock).toHaveBeenCalledWith(1, "secretaria");
    expect(getDashboardStatsMock).not.toHaveBeenCalled();
  });

  it.each([
    ["estudiante"],
    ["docente"],
    ["administrador"],
    ["coordinacion"],
  ] as const)("does not read the queue counts for %s", async (rol) => {
    await renderHome(rol);

    expect(getQueueSummaryMock).not.toHaveBeenCalled();
    expect(document.querySelector("[data-count]")).toBeNull();
  });

  it("shows secretaria three equal count cards in the shortcut grid, linking to the filtered queue", async () => {
    await renderHome("secretaria");

    const cards = [...document.querySelectorAll<HTMLElement>("[data-count]")];
    expect(cards.map((card) => card.getAttribute("data-count"))).toEqual([
      "pending",
      "overdue",
      "dueSoon",
    ]);
    expect(cards.map((card) => card.getAttribute("href"))).toEqual([
      "/review",
      "/review?plazo=vencida",
      "/review?plazo=por_vencer",
    ]);
    expect(cards.map((card) => card.textContent)).toEqual([
      "queueCounts.pending9queueCounts.pendingHint",
      "queueCounts.overdue3queueCounts.overdueHint",
      "queueCounts.dueSoon2queueCounts.dueSoonHint",
    ]);
    // The queue page is an audited read: the count cards never prefetch it.
    for (const card of cards) {
      expect(card).toHaveAttribute("data-prefetch", "false");
    }
    // Same 3-column grid as the shortcut cards, and no user totals.
    expect(cards[0].parentElement).toHaveClass("grid", "lg:grid-cols-3");
    expect(cards[0].parentElement).toBe(cards[2].parentElement);
    expect(screen.queryByText("totalUsers")).not.toBeInTheDocument();
    expect(screen.queryByText("activeUsers")).not.toBeInTheDocument();
  });

  it("shows zero counts as zeros, not as a failure", async () => {
    getQueueSummaryMock.mockResolvedValue({
      degraded: false,
      pendientes: 0,
      vencidas: 0,
      porVencer: 0,
    });

    await renderHome("secretaria");

    expect(document.querySelectorAll("[data-count]")).toHaveLength(3);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("shows one short sentence, no cards and no links, to a docente", async () => {
    await renderHome("docente");

    expect(screen.getByText("emptyDocente")).toBeInTheDocument();
    expect(screen.queryByText("empty")).not.toBeInTheDocument();
    expect(screen.queryAllByRole("link")).toHaveLength(0);
  });

  it.each([
    "estudiante",
    "administrador",
    "coordinacion",
    "secretaria",
  ] as const)(
    "shows no empty sentence to %s, who has shortcuts",
    async (rol) => {
      await renderHome(rol);

      expect(screen.queryByText("empty")).not.toBeInTheDocument();
    },
  );

  it.each(HOME_PER_ROLE)(
    "%s has exactly one h1 and no card links to /settings or /",
    async (rol) => {
      await renderHome(rol);

      expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
      // The layout owns the single `main`; the page must not add a second.
      expect(screen.queryByRole("main")).not.toBeInTheDocument();
      const hrefs = shortcutHrefs();
      expect(hrefs).not.toContain("/settings");
      expect(hrefs).not.toContain("/");
    },
  );

  it.each(HOME_PER_ROLE)(
    "%s wraps its content in the page frame with exactly one h1",
    async (rol) => {
      await renderHome(rol);

      const frames = document.querySelectorAll('[data-slot="page-frame"]');
      expect(frames).toHaveLength(1);
      const frame = frames[0] as HTMLElement;
      expect(frame).toHaveClass("flex", "flex-col", "gap-8");
      expect(within(frame).getAllByRole("heading", { level: 1 })).toHaveLength(
        1,
      );
      expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    },
  );

  it("offers coordinacion the Reports shortcut right after the escalated requests, not prefetched", async () => {
    await renderHome("coordinacion");

    const card = screen.getByRole("link", { name: /reports/ });

    expect(card).toHaveAttribute("href", "/reports");
    expect(card).toHaveAttribute("data-prefetch", "false");
    expect(within(card).getByText("shortcuts.reports")).toBeInTheDocument();
    expect(shortcutHrefs().slice(0, 2)).toEqual(["/coordination", "/reports"]);
  });

  it.each(["administrador", "secretaria", "docente", "estudiante"] as const)(
    "shows %s no Reports card and no link to /reports",
    async (rol) => {
      await renderHome(rol);

      expect(shortcutHrefs()).not.toContain("/reports");
      expect(screen.queryByText("shortcuts.reports")).not.toBeInTheDocument();
    },
  );

  it("offers secretaria the Inscripciones shortcut between Docentes and Import, not prefetched", async () => {
    await renderHome("secretaria");

    const card = screen.getByRole("link", { name: /catalogInscripciones/ });

    expect(card).toHaveAttribute("href", "/catalog/inscripciones");
    expect(card).toHaveAttribute("data-prefetch", "false");
    expect(
      within(card).getByText("shortcuts.catalogInscripciones"),
    ).toBeInTheDocument();
    const hrefs = shortcutHrefs();
    expect(hrefs.indexOf("/catalog/inscripciones")).toBe(
      hrefs.indexOf("/catalog/docentes") + 1,
    );
    expect(hrefs.indexOf("/catalog/inscripciones")).toBe(
      hrefs.indexOf("/catalog/import") - 1,
    );
  });

  it.each(["administrador", "coordinacion", "docente", "estudiante"] as const)(
    "shows %s no Inscripciones card and no link to /catalog/inscripciones",
    async (rol) => {
      await renderHome(rol);

      expect(shortcutHrefs()).not.toContain("/catalog/inscripciones");
      expect(
        screen.queryByText("shortcuts.catalogInscripciones"),
      ).not.toBeInTheDocument();
    },
  );

  it("gives each shortcut a title, one muted sentence and a hidden icon chip", async () => {
    await renderHome("secretaria");

    const link = screen.getByRole("link", { name: /catalogImport/ });
    expect(within(link).getByText("catalogImport")).toBeInTheDocument();
    const description = within(link).getByText("shortcuts.catalogImport");
    expect(description).toHaveClass("text-muted-foreground");
    expect(link.querySelector("[aria-hidden='true']")).not.toBeNull();
  });

  it("leads the secretary's home with the review card, above the counts", async () => {
    await renderHome("secretaria");

    const featured = screen.getByRole("link", { name: /featured.description/ });
    expect(featured).toHaveAttribute("href", "/review");
    expect(featured).toHaveAttribute("data-featured", "true");
    expect(featured).toHaveClass("border-primary");
    expect(within(featured).getByText("review")).toBeInTheDocument();
    expect(within(featured).getByText("featured.action")).toBeInTheDocument();
    // First link of the page and before the first count card.
    expect(screen.getAllByRole("link")[0]).toBe(featured);
    expect(
      featured.compareDocumentPosition(
        screen.getByText("queueCounts.pending"),
      ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // It replaces the review card in the grid: /review is offered once.
    expect(shortcutHrefs().filter((href) => href === "/review")).toHaveLength(
      1,
    );
  });

  it.each(["estudiante", "docente", "administrador", "coordinacion"] as const)(
    "features no card for %s",
    async (rol) => {
      await renderHome(rol);

      expect(document.querySelector("[data-featured]")).toBeNull();
    },
  );

  it("words the home and login copy formally, without 'backoffice'", () => {
    expect(esMessages.dashboard.subtitle).toBe(
      "Inicio de su trabajo en Justifia",
    );
    expect(esMessages.dashboard.featured.description).toBe(
      "Empiece aquí: revise las solicitudes pendientes de su facultad.",
    );
    for (const text of [
      esMessages.dashboard.subtitle,
      esMessages.dashboard.degraded,
      esMessages.dashboard.empty,
      esMessages.dashboard.emptyDocente,
      esMessages.dashboard.shortcuts.review,
      esMessages.auth.login.subtitle,
      esMessages.auth.login.isStudent,
      esMessages.auth.login.registerLink,
    ]) {
      expect(text).not.toMatch(
        /backoffice|tu|tienes|Revisa |Accede|Inténtalo|Eres|Regístrate/i,
      );
    }
    expect(esMessages.dashboard.emptyDocente).toBe(
      "Los docentes reciben las justificaciones aprobadas por correo institucional. No necesita usar el sistema.",
    );
    expect(enMessages.dashboard.subtitle).not.toMatch(/backoffice/i);
  });

  it("tints a shortcut on hover only (hover-capable pointers)", async () => {
    await renderHome("estudiante");

    const link = screen.getAllByRole("link")[0]!;
    expect(link.className).toContain("hover:bg-primary/5");
    expect(link.className.split(/\s+/)).not.toContain("bg-primary/5");
  });

  it("keeps the shortcut grid to one column below sm", async () => {
    await renderHome("secretaria");

    const grid = screen.getByRole("link", { name: /users/ }).parentElement!;
    expect(grid).toHaveClass("grid");
    expect(grid.className).toMatch(/\bsm:grid-cols-2\b/);
    expect(grid.className).not.toMatch(/(^|\s)grid-cols-[2-9]/);
  });

  describe("when the stats read degrades", () => {
    beforeEach(() => {
      getDashboardStatsMock.mockResolvedValue({
        totalUsuarios: 0,
        usuariosActivos: 0,
        degraded: true,
      });
    });

    it.each([["administrador"], ["coordinacion"]] as const)(
      "%s sees the degraded alert and no zeros presented as counts",
      async (rol) => {
        await renderHome(rol);

        expect(screen.getByRole("status")).toHaveTextContent("degraded");
        expect(screen.queryByText("totalUsers")).not.toBeInTheDocument();
        expect(screen.queryByText("activeUsers")).not.toBeInTheDocument();
        expect(screen.queryByText("0")).not.toBeInTheDocument();
      },
    );

    it("still shows the shortcut cards beside the alert", async () => {
      await renderHome("administrador");

      expect(shortcutHrefs()).toEqual([
        "/catalog/asignaturas",
        "/catalog/docentes",
        "/users",
      ]);
    });

    it("shows secretaria the degraded alert, and no zeros, when the queue counts fail", async () => {
      getQueueSummaryMock.mockResolvedValue({ degraded: true });

      await renderHome("secretaria");

      expect(screen.getByRole("status")).toHaveTextContent("degraded");
      expect(document.querySelector("[data-count]")).toBeNull();
      expect(screen.queryByText("0")).not.toBeInTheDocument();
      // The review card still leads the page beside the alert.
      expect(document.querySelector("[data-featured]")).not.toBeNull();
    });

    it("does not show an alert to a role that never read the stats", async () => {
      await renderHome("estudiante");

      expect(screen.queryByRole("status")).not.toBeInTheDocument();
    });
  });

  // BS-HOME-1 "Predicates stay in step": the home and the sidebar read the same
  // configuration, so flipping one predicate moves both.
  describe("stays in step with the sidebar", () => {
    function sidebarDestinations() {
      const links = screen.getAllByRole("link", { hidden: true });
      return links
        .map((a) => a.getAttribute("href"))
        .filter((href) => href !== "/" && href !== "/settings");
    }

    async function homeAndSidebar(rol: RolUsuario) {
      const home = await renderHome(rol);
      const homeHrefs = shortcutHrefs();
      home.unmount();

      render(
        <SidebarProvider>
          <AppSidebar rol={rol} nombre="Caller" version="local" />
        </SidebarProvider>,
      );
      return { homeHrefs, sidebarHrefs: sidebarDestinations() };
    }

    it.each(HOME_PER_ROLE)(
      "%s: every home shortcut is a sidebar destination and vice versa",
      async (rol) => {
        const { homeHrefs, sidebarHrefs } = await homeAndSidebar(rol);

        expect(homeHrefs.length).toBe(sidebarHrefs.length);
        expect([...homeHrefs].sort()).toEqual([...sidebarHrefs].sort());
      },
    );

    it("hides Asignaturas and Docentes from both when the catalog predicate flips", async () => {
      perms.catalogOverride = false;

      const { homeHrefs, sidebarHrefs } = await homeAndSidebar("secretaria");

      // Inscripciones stays: it reads `canManageEnrollments`, not the catalog
      // predicate (D8).
      expect(homeHrefs).toEqual([
        "/review",
        "/catalog/inscripciones",
        "/catalog/import",
        "/users",
        "/parameters",
      ]);
      expect([...sidebarHrefs].sort()).toEqual([...homeHrefs].sort());
    });
  });
});

describe("DashboardPage copy", () => {
  it("is built from the catalogs: every shortcut description exists in both locales", () => {
    for (const messages of [esMessages, enMessages]) {
      const shortcuts = (
        messages as unknown as {
          dashboard: { shortcuts: Record<string, string> };
        }
      ).dashboard.shortcuts;
      for (const key of [
        "myRequests",
        "newRequest",
        "enrollment",
        "review",
        "coordination",
        "reports",
        "catalogAsignaturas",
        "catalogDocentes",
        "catalogInscripciones",
        "catalogImport",
        "users",
        "parameters",
      ]) {
        expect(shortcuts[key]?.trim()).toBeTruthy();
      }
    }
  });
});
