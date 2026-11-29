# Delta for Data Retention

## MODIFIED Requirements

### Requirement: DR-11 Daily schedule (RNF-04, RN-27, RNF-08)

`vercel.json` MUST schedule `/api/cron/retention` daily at `0 11 * * *`, in
addition to the two existing jobs, and MUST schedule `/api/cron/backup` daily at
`0 12 * * *`, after retention, so the backup mirrors the day's deletions (four
in total).
(Previously: three jobs in total; only retention at `0 11 * * *` was pinned.)

#### Scenario: Config pinned

- GIVEN `vercel.json`
- WHEN parsed
- THEN exactly four jobs exist, retention is `0 11 * * *` and backup is `0 12 * * *`
