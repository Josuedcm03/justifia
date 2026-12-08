import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { sessionFor } from "@/app/(dashboard)/review/test-support";
import { PASSWORD_CHANGE_PATH } from "@/lib/auth/routes";
import { rolesUsuario } from "@/lib/validations/auth";

vi.mock("server-only", () => ({}));

const { redirectMock, getSessionMock } = vi.hoisted(() => ({
  redirectMock: vi.fn((path: string) => {
    throw new Error(`REDIRECT:${path}`);
  }),
  getSessionMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: redirectMock }));
// The REAL dal runs on a mocked session source (profile page pattern).
vi.mock("@/lib/auth/cookies", () => ({ getSession: getSessionMock }));

let Page: () => Promise<unknown>;

beforeAll(async () => {
  Page = (await import("@/app/(dashboard)/settings/page"))
    .default as unknown as typeof Page;
}, 60_000);

beforeEach(() => {
  redirectMock.mockClear();
  getSessionMock.mockReset();
  getSessionMock.mockResolvedValue(null);
});

describe("SettingsPage", () => {
  it("sends an anonymous caller to /login through the shared guard", async () => {
    await expect(Page()).rejects.toThrow("REDIRECT:/login");
    expect(redirectMock).toHaveBeenCalledTimes(1);
  });

  it("sends a flagged caller to the password change screen", async () => {
    getSessionMock.mockResolvedValue(sessionFor("estudiante", true));

    await expect(Page()).rejects.toThrow(`REDIRECT:${PASSWORD_CHANGE_PATH}`);
  });

  it.each(rolesUsuario)("redirects %s to /profile", async (rol) => {
    getSessionMock.mockResolvedValue(sessionFor(rol));

    await expect(Page()).rejects.toThrow("REDIRECT:/profile");
  });
});
