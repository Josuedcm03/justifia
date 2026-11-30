# RNF-11: student screens at 360 px

RNF-11 requires the student screens to show no horizontal scroll from 360 px
wide. Before this measurement the thesis marked it as "Parcial", because only a
static test existed.

- **Date:** 2026-11-29
- **Commit:** `7a2add7` (branch `chore/rnf-11-360-audit`, from `main`)
- **Result:** 28 of 28 PASS (14 screens × 2 locales). No screen failed, so no
  follow-up change is needed.

## Method

- Script: `scripts/rnf-11-360.ts` (Playwright, Chromium, viewport 360 × 800).
- Check: `document.documentElement.scrollWidth <= 360`. The script also
  takes a full-page screenshot of every screen.
- Locales: `es` and `en`, switched with the `NEXT_LOCALE` cookie.
- Environment:
  - App: local `next dev`.
  - Database: the disposable Neon branch `walk-rnf-11`, forked from
    production and seeded with `npm run db:seed:walk`.
- Account: `walk.est.a.activo`, signed in through the real login form.
- Requests:
  - 11: `devuelta`.
  - 10: measured as `pendiente`. Then, with the owner's approval, it was set to
    `aprobada` on the disposable branch and measured again.
- `/requests/new` resumes the seeded draft. The script opens each step
  directly with `?step=1..4`. No file is attached and nothing is submitted.

Run:

```text
BASE_URL=http://localhost:3000 STUDENT_LOGIN=<email or CIF> STUDENT_PASSWORD=<pw> \
REQ_PENDIENTE=<id> REQ_DEVUELTA=<id> REQ_APROBADA=<id> \
npx tsx scripts/rnf-11-360.ts
```

## Results

| Screen                     | Path                   | es       | en       |
| -------------------------- | ---------------------- | -------- | -------- |
| Login                      | `/login`               | 360 PASS | 360 PASS |
| Home                       | `/`                    | 360 PASS | 360 PASS |
| Requests                   | `/requests`            | 360 PASS | 360 PASS |
| New request, step 1        | `/requests/new?step=1` | 360 PASS | 360 PASS |
| New request, step 2        | `/requests/new?step=2` | 360 PASS | 360 PASS |
| New request, step 3        | `/requests/new?step=3` | 360 PASS | 360 PASS |
| New request, step 4        | `/requests/new?step=4` | 360 PASS | 360 PASS |
| Request, pending           | `/requests/10`         | 360 PASS | 360 PASS |
| Request, approved          | `/requests/10`         | 360 PASS | 360 PASS |
| Request, returned          | `/requests/11`         | 360 PASS | 360 PASS |
| Correct a returned request | `/requests/11/correct` | 360 PASS | 360 PASS |
| Enrollment                 | `/enrollment`          | 360 PASS | 360 PASS |
| Profile                    | `/profile`             | 360 PASS | 360 PASS |
| Change password            | `/change-password`     | 360 PASS | 360 PASS |

Screenshots: `<locale>-<screen>.png` in this folder. Raw data:
`results-phase-a.json` (every screen except the approved request) and
`results-phase-b.json` (the approved request).

## Limits

- **Dev server only.** The screens were measured on `next dev`, not on a
  production build or a Vercel preview. The dev indicator in the corner is
  `position: fixed` and does not affect `scrollWidth`.
- **One data shape.** Each screen was measured with the seeded data. A much
  longer value, such as a long subject name or an unbroken file name, was not
  measured.
- **Correct a returned request.** Only its default step was measured.
- **Not measured:** `/requests/new/confirmation`, which can only be reached
  by submitting a request.
