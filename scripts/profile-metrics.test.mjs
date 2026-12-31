import test from "node:test";
import assert from "node:assert/strict";
import { buildActivity, commitsToCsv, deduplicateCommits, isProfileRefreshCommit, neutralizeSpreadsheetFormula } from "./profile-metrics-core.mjs";

const repositories = [{ name: "alpha" }, { name: "beta" }];
const commit = (repository, sha, date, message = "change") => ({ repository, sha, date, message, url: "https://example.test/" + sha });

test("deduplicates by repository and SHA without collapsing different repositories", () => {
  const rows = [commit("alpha", "a", "2026-01-01T10:00:00Z"), commit("alpha", "a", "2026-01-01T10:00:00Z"), commit("beta", "a", "2026-01-01T10:00:00Z")];
  assert.equal(deduplicateCommits(rows).length, 2);
});

test("groups commit dates in UTC even when author offsets differ", () => {
  const result = buildActivity([commit("alpha", "a", "2026-01-02T00:30:00+02:00")], repositories, new Date("2026-01-02T12:00:00Z"));
  assert.equal(result.daily[0].date, "2026-01-01");
  assert.equal(result.daily[0].total, 1);
});

test("preserves zero-activity days and includes repositories with no commits", () => {
  const result = buildActivity([commit("alpha", "a", "2026-02-01T10:00:00Z"), commit("alpha", "b", "2026-02-03T10:00:00Z")], repositories, new Date("2026-02-03T12:00:00Z"));
  assert.deepEqual(result.daily.map(day => day.total), [1, 0, 1]);
  assert.equal(result.byRepository.find(item => item.repository === "beta").commits, 0);
});

test("aggregates monthly totals across a month boundary", () => {
  const result = buildActivity([commit("alpha", "a", "2026-01-31T23:59:00Z"), commit("beta", "b", "2026-02-01T00:01:00Z")], repositories, new Date("2026-02-01T12:00:00Z"));
  assert.deepEqual(result.monthly.map(month => month.total), [1, 1]);
});

test("handles empty histories with a valid current-day zero row", () => {
  const result = buildActivity([], repositories, new Date("2026-04-05T15:00:00Z"));
  assert.equal(result.daily.length, 1);
  assert.equal(result.daily[0].date, "2026-04-05");
  assert.equal(result.daily[0].total, 0);
});

test("escapes quotes in CSV cells", () => {
  const csv = commitsToCsv([commit("alpha", "abc", "2026-01-01T00:00:00Z", 'say "hello"')]);
  assert.match(csv, /"say ""hello"""/);
  assert.match(csv, /repository,sha,date,message,url/);
});
 
test("identifies the exact owner-authored automated profile refresh commit", () => {
  assert.equal(isProfileRefreshCommit("chore(profile): refresh dashboard dataset [automated]"), true);
  assert.equal(isProfileRefreshCommit("chore(profile): refresh dashboard dataset [automated]\n\nDaily snapshot update"), true);
});

test("does not exclude normal engineering commits that mention profile data", () => {
  assert.equal(isProfileRefreshCommit("fix(profile): correct repository filter"), false);
  assert.equal(isProfileRefreshCommit("chore(profile): refresh dashboard dataset"), false);
  assert.equal(isProfileRefreshCommit("docs: explain chore(profile): refresh dashboard dataset [automated]"), false);
  assert.equal(isProfileRefreshCommit(undefined), false);
});

test("compares first and last commit timestamps chronologically across timezone offsets", () => {
  const rows = [
    commit("alpha", "early", "2026-01-01T10:00:00+02:00"),
    commit("alpha", "late", "2026-01-01T09:30:00Z")
  ];
  const result = buildActivity(rows, repositories, new Date("2026-01-01T23:00:00Z"));
  const summary = result.byRepository.find(item => item.repository === "alpha");
  assert.equal(summary.firstCommitAt, "2026-01-01T10:00:00+02:00");
  assert.equal(summary.lastCommitAt, "2026-01-01T09:30:00Z");
});

test("rejects commits outside the selected repository inventory", () => {
  assert.throws(() => buildActivity([commit("unknown", "a", "2026-01-01T00:00:00Z")], repositories, new Date("2026-01-01T12:00:00Z")), /outside the selected inventory/);
});

test("rejects future-dated commits instead of creating unreconciled daily totals", () => {
  assert.throws(() => buildActivity([commit("alpha", "future", "2026-01-03T00:00:00Z")], repositories, new Date("2026-01-02T12:00:00Z")), /after the activity snapshot date/);
});

test("handles large histories without spreading all timestamps into Math.min", () => {
  const rows = Array.from({ length: 12000 }, (_, index) =>
    commit("alpha", String(index), "2026-01-01T00:00:00Z")
  );
  const result = buildActivity(rows, repositories, new Date("2026-01-01T12:00:00Z"));
  assert.equal(result.byRepository.find(item => item.repository === "alpha").commits, 12000);
  assert.equal(result.daily[0].total, 12000);
});

test("neutralizes spreadsheet formula prefixes in exported untrusted cells", () => {
  for (const value of ["=1+1", "+SUM(A1:A2)", "-1+2", "@SUM(A1)", " =1+1", "\\t=1+1", "\\r@cmd"]) {
    assert.equal(neutralizeSpreadsheetFormula(value), "'" + value);
  }
  assert.equal(neutralizeSpreadsheetFormula("safe message"), "safe message");
});

test("CSV escaping and formula neutralization compose without breaking commas, quotes, or newlines", () => {
  const csv = commitsToCsv([
    commit("alpha", "a", "2026-01-01T00:00:00Z", '  =HYPERLINK("https://evil.test","open"),\nnext line')
  ]);
  assert.match(csv, /"  '=HYPERLINK\(""https:\/\/evil\.test"",""open""\),\r?\nnext line"/);
  assert.match(csv, /\r\n/);
});
