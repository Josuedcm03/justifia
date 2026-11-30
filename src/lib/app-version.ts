/**
 * The short commit the interface shows (U-02): the first seven characters of
 * the deployed commit, or "local" outside a Vercel deploy.
 */
export function shortCommit(sha: string | undefined): string {
  return sha ? sha.slice(0, 7) : "local";
}
