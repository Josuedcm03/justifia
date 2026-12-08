import { redirect } from "next/navigation";

import { requireUser } from "@/lib/auth/dal";

/**
 * The sidebar keeps its "Settings" entry, but the account has no settings
 * screen of its own: the profile is where the account lives. Every signed-in
 * role is sent there, so the entry never lands on a 404. Anonymous and flagged
 * callers are handled by the shared guard before the redirect.
 */
export default async function SettingsPage() {
  await requireUser();
  redirect("/profile");
}
