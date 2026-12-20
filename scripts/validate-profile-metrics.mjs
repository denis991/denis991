import { readFile } from "node:fs/promises";

const path = new URL("../docs/data/profile-metrics.json", import.meta.url);
const data = JSON.parse(await readFile(path, "utf8"));
const errors = [];
const assert = (condition, message) => { if (!condition) errors.push(message); };

assert(data.schemaVersion === 3, "Expected metrics schemaVersion 3.");
assert(Array.isArray(data.repositories), "repositories must be an array.");
assert(Array.isArray(data.commits), "commits must be an array.");
assert(Array.isArray(data.languages), "languages must be an array.");
assert(Array.isArray(data.repositoryLanguages), "repositoryLanguages must be an array.");
assert(Array.isArray(data.activity?.daily), "activity.daily must be an array.");
assert(Array.isArray(data.activity?.monthly), "activity.monthly must be an array.");
assert(Array.isArray(data.activity?.byRepository), "activity.byRepository must be an array.");

const repoNames = new Set((data.repositories || []).map(r => r.name));
const commitKeys = new Set();
for (const commit of data.commits || []) {
  assert(repoNames.has(commit.repository), `Commit references unknown repository: ${commit.repository}`);
  assert(/^[a-f0-9]{40}$/i.test(commit.sha || ""), `Invalid commit SHA: ${commit.sha}`);
  assert(Number.isFinite(Date.parse(commit.date)), `Invalid commit date: ${commit.sha}`);
  const key = `${commit.repository}:${commit.sha}`;
  assert(!commitKeys.has(key), `Duplicate commit: ${key}`);
  commitKeys.add(key);
}
assert(data.totals?.authoredCommits === data.commits.length, "authoredCommits total does not match commits array.");

const languageBytes = (data.languages || []).reduce((sum, item) => sum + item.bytes, 0);
assert(languageBytes === data.totals?.languageBytes, "Language byte total does not match language rows.");

for (const day of data.activity?.daily || []) {
  assert(/^\d{4}-\d{2}-\d{2}$/.test(day.date), `Invalid daily date: ${day.date}`);
  const sum = Object.values(day.byRepository || {}).reduce((a, b) => a + b, 0);
  assert(sum === day.total, `Daily total mismatch for ${day.date}`);
}
const dailyTotal = (data.activity?.daily || []).reduce((sum, day) => sum + day.total, 0);
const monthlyTotal = (data.activity?.monthly || []).reduce((sum, month) => sum + month.total, 0);
assert(dailyTotal === data.commits.length, "Daily aggregates do not reconcile to the commit ledger.");
assert(monthlyTotal === data.commits.length, "Monthly aggregates do not reconcile to the commit ledger.");
const commitsByRepository = new Map();
for (const commit of data.commits || []) commitsByRepository.set(commit.repository, (commitsByRepository.get(commit.repository) || 0) + 1);
for (const item of data.activity?.byRepository || []) assert(item.commits === (commitsByRepository.get(item.repository) || 0), "Repository commit total mismatch: " + item.repository);
const languagePercentage = (data.languages || []).reduce((sum, item) => sum + item.percentage, 0);
if (languageBytes > 0) assert(Math.abs(languagePercentage - 100) <= 0.1, "Language percentages must sum to 100% (±0.1).");
assert(data.collection?.repositoryInventoryComplete === true, "Repository inventory must be marked complete.");
assert(Array.isArray(data.collection?.commitHistoryCappedRepositories), "Commit history cap metadata is required.");
for (const month of data.activity?.monthly || []) {
  const sum = Object.values(month.byRepository || {}).reduce((a, b) => a + b, 0);
  assert(sum === month.total, `Monthly total mismatch for ${month.month}`);
}
for (const repo of data.activity?.byRepository || []) {
  assert(repoNames.has(repo.repository), `Activity references unknown repository: ${repo.repository}`);
}
assert(data.activity?.timezone === "UTC", "Activity timezone must be explicitly UTC.");

if (errors.length) {
  console.error("Profile metrics validation failed:");
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}
console.log(`Validated schema v3: ${data.repositories.length} repositories, ${data.commits.length} commits, ${data.activity.daily.length} daily rows, ${data.activity.monthly.length} monthly rows.`);
