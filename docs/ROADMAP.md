# Project roadmap — GitHub portfolio and engineering dashboard

**Repository:** [denis991/denis991](https://github.com/denis991/denis991)  
**Current stage:** Data collector and dashboard source exist; scheduled refresh is active. Public Pages deployment is not yet verified.

## Product goal

Provide a transparent, useful view of the public engineering portfolio: what projects exist, how their technology is distributed, what work has actually shipped, and how the portfolio changes over time.

The dashboard is an evidence view, not a score for skill or productivity. Every number needs a source, scope, timestamp, and limitation.

## Current baseline

- `docs/index.html` contains a responsive, custom-styled dashboard with repository totals, language distribution, authored-commit activity, repository filters, a recent commit feed, and CSV export.
- `scripts/refresh-profile.mjs` collects public repository metadata, GitHub Linguist byte counts, and recent attributed commits.
- `scripts/profile-metrics-core.mjs` owns deterministic activity aggregation and CSV formatting.
- `scripts/validate-profile-metrics.mjs` validates the versioned snapshot and reconciles aggregates.
- `.github/workflows/refresh-profile.yml` runs tests, collection, validation, and publishes changed snapshots.
- `docs/data/profile-metrics.json` is the current schema-v3 dataset.
- GitHub Pages hosting is not yet confirmed, so do not claim a public dashboard URL.

## Roadmap

### P0 — Make the data trustworthy

- Keep the collector limited to owned, public, non-fork, non-archived repositories. The private `plan` repository must never enter public metrics.
- Exclude the explicitly labelled profile snapshot-refresh commit from the dashboard's authored engineering feed while preserving it as a clearly labelled account-attributed maintenance commit in Git history.
- Keep commit identity matching, API caps, pagination completeness, time zone, and collection windows explicit.
- Validate repository totals, language bytes, daily/monthly rollups, unique commit keys, and snapshot schema before publishing.
- Preserve the last known-good snapshot when the API or validation fails.

**Exit criteria:** a refresh can be repeated without double-counting; the authored engineering feed excludes the refresh job itself; the snapshot passes all consistency checks and records its generation time.

### P1 — Finish the dashboard experience

- Review chart semantics so language bytes are never presented as personal proficiency.
- Keep daily and monthly activity, per-repository filtering, recent commits, and CSV export consistent with the same filtered dataset.
- Add accessible text/table equivalents, useful empty/loading/error states, keyboard support, reduced-motion behavior, and mobile layouts.
- Add a project inventory/constellation only when relationships are supported by manifests or other verifiable evidence.
- Add release/deployment signals only from real release and workflow data.

**Exit criteria:** each visualization has a definition, source, scope, date range, and accessible equivalent; filtered exports match the on-screen selection.

### P1 — Publish and operate the dashboard

- Enable GitHub Pages for `main /docs` after checking the base path and repository settings.
- Verify the live page over HTTPS and test refresh behavior after a new snapshot is committed.
- Document manual workflow dispatch, failed-run diagnosis, API limits, rollback, and last-known-good recovery.
- Keep the profile README useful when the dashboard or an external badge service is unavailable.

**Exit criteria:** a clean deployment can be reproduced from committed source; the site loads on desktop and mobile; failed collection cannot publish an invalid snapshot.

### P2 — Improve portfolio intelligence

- Add release and deployment history as separate events, not as commits.
- Build a repository capability map only from verified source/manifests.
- Add snapshot comparison and provenance hashes when there is a clear user benefit.
- Consider a maintenance timeline and reliability signals, each with explicit observation windows.

## Daily profile-data refresh

The existing workflow is the source of truth for the daily chart refresh:

- Runs daily at **09:17 Europe/Madrid** on the default `main` branch and supports manual dispatch. The workflow uses a timezone-aware schedule so the local target stays stable across daylight-saving changes.
- The commit is authored as `deniska` using the GitHub account's linked noreply identity (`225930021+denis991@users.noreply.github.com`).
- Commit message: `chore(profile): refresh dashboard dataset [automated]`.
- It publishes only a validated, changed dataset. The daily activity series advances its date coverage, so a new day creates a real snapshot change even when no new authored work occurred.
- Such a commit can appear on the GitHub contribution graph when it satisfies GitHub's contribution rules. It is automated data maintenance, not a claim of manual product development.
- The custom dashboard must exclude this refresh commit from its authored-engineering activity feed.

GitHub may delay or drop scheduled events under load. Keep the workflow status visible and retain manual dispatch.

## Non-goals

- No artificial commits, empty commits, backdated timestamps, or meaningless file churn.
- No publishing private repository metadata.
- No opaque productivity or developer-skill score.
- No guarantee that the available GitHub API history is a complete lifetime commit ledger.

## Next execution milestones

1. Correct and test the automated-refresh exclusion in the collector.
2. Keep the daily workflow author and local-time schedule explicit and documented.
3. Verify current metrics and dashboard rendering from the refreshed snapshot.
4. Configure and verify GitHub Pages.
5. Continue accessibility, mobile, and data-quality improvements.
