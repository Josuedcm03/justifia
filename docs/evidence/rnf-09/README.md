# RNF-09: 10 MB upload at 10 Mbps

RNF-09 requires that a 10 MB file uploaded over a 10 Mbps connection finishes
in 30 seconds or less. Before this measurement, the thesis marked it as "No
ejecutado" (Table 16).

- **Date:** 2026-11-29
- **Commit:** `7a2add7` (branch `chore/rnf-09-upload-load`, from `main`)
- **Result:** PASS. Median 25.4 s and maximum 25.9 s over five runs, against a
  threshold of 30 s.

## Method

- **Script:** `scripts/perf/rnf-09-upload.ts`, using Playwright with Chromium.
- **File:** a valid dummy PDF of exactly 10,000,000 bytes, with a unique name
  per run.
- **Throttle:** CDP `Network.emulateNetworkConditions` on the page session:
  - upload 10 Mbps (1,250,000 B/s);
  - download 100 Mbps;
  - latency 0.
- **Timer:** it starts on the file input's `change` event. It stops when the
  documents step lists the file by name, which happens only after three things
  finish:
  - the Blob PUT;
  - the server's finalize, which reads the stored file back to check and hash
    it;
  - the page refresh.

  So the timer covers everything the student waits for. The PUT alone is also
  recorded (`blobPutMs`).

- **Environment:**
  - App: local `next dev`.
  - Database: the disposable Neon branch `walk-rnf-11`, seeded with
    `npm run db:seed:walk`. The size limit there is `tamano_maximo_mib` = 10.
  - File store: a development Vercel Blob store. Never production.
- **Account:** `walk.est.a.activo`, on its seeded draft, at
  `/requests/new?step=3` in `es`.
- **Cleanup:** after each run the document is removed through the UI, which
  deletes the blob of a draft. At the end the script checks that every test
  blob is gone: 5 were created, 0 were still present and 0 needed deleting.

Run:

```text
BASE_URL=http://localhost:3000 STUDENT_LOGIN=<email or CIF> STUDENT_PASSWORD=<pw> \
npx tsx --env-file=.env scripts/perf/rnf-09-upload.ts
```

## Results

| Run    | Until listed (ms) | Blob PUT (ms) | <= 30 s |
| ------ | ----------------- | ------------- | ------- |
| 1      | 16,870            | 11,555        | PASS    |
| 2      | 25,273            | 8,694         | PASS    |
| 3      | 25,871            | 8,821         | PASS    |
| 4      | 25,886            | 8,605         | PASS    |
| 5      | 25,358            | 8,705         | PASS    |
| Median | **25,358**        | 8,705         | PASS    |

- **Screenshots:** `run-1.png` to `run-5.png` show the document listed after
  each upload.
- **Raw data:** `results.json`.

## Reading the numbers

- **The throttle reached the upload.** The Blob PUT took about 8.7 s, which
  matches the theoretical 8 s minimum for 10,000,000 bytes at 10 Mbps.
- **Most of the time is spent after the upload.** It goes to the server's
  finalize and the page refresh: about 16.5 s in runs 2 to 5, against 5.3 s in
  run 1. This measurement does not explain the difference between run 1 and
  the rest.
- **The margin is small.** The median leaves about 4.6 s before the 30 s
  limit. On a production build or a Vercel preview, finalize may be faster
  than on `next dev`, but that was not measured.

## Limits

- **Dev server only.** It was measured on `next dev`, not on a production
  build or a preview.
- **Emulated network.** CDP throttling replaces a real 10 Mbps connection.
- **One file type.** Only PDF was measured.
