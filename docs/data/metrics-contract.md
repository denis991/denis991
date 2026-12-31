# Profile metrics data contract

## Sources and scope
- Repository inventory and profile metadata come from the GitHub REST API.
- Only public repositories owned by the configured account that are neither forks nor archived are included.
- Language composition uses GitHub Linguist byte counts. It is not a measure of proficiency, effort or time spent.
- Commit activity includes commits GitHub attributes to the account identity. Commits with unlinked author emails can be absent.
- Automated profile-refresh commits are excluded from the authored-commit feed.

## Coverage and limits
- Repository inventory pagination continues until GitHub returns fewer than 100 entries. Reaching the safety ceiling fails the run rather than publishing an incomplete inventory.
- Commit history is limited to the latest 1,000 API results per repository. The snapshot lists repositories that hit this cap in collection.commitHistoryCappedRepositories.
- API-derived commit history is not an immutable ledger. Force-pushes, amended commits, deleted repositories and identity changes can affect observed history.
- All daily and monthly buckets use UTC. Zero-activity days are retained from the oldest observed commit through the snapshot date.
- Failed or partial collection must not overwrite the last known-good snapshot.

## Schema v3
- generatedAt: UTC snapshot timestamp.
- scope: account, visibility, selection and attribution definitions.
- collection: inventory completeness and bounded-history metadata.
- repositories, languages, repositoryLanguages: project inventory and language byte counts.
- commits: deduplicated commit observations, keyed by repository + SHA.
- activity.daily, activity.monthly, activity.byRepository: UTC aggregates derived from the commit array.
- totals: headline counts reconciled by the validator.

## Operational guarantees
- Collector requests have timeouts and retry transient failures/rate limits.
- A failed request aborts the run before the JSON snapshot is written.
- Unit tests cover deduplication, UTC boundaries, zero-activity days, month boundaries and empty histories.
- The validator reconciles commit ledger counts against daily, monthly and per-repository aggregates before the workflow can commit.
## CSV export safety
- Exported CSV cells are quoted and escaped according to CSV rules.
- Untrusted cells whose first non-whitespace/control character is `=`, `+`, `-`, or `@` are prefixed with an apostrophe to reduce spreadsheet formula-injection risk.
- This is a defensive CSV export measure; users should still review untrusted files before opening them in spreadsheet software.
