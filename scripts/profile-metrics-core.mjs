export function deduplicateCommits(commits) {
  const seen = new Set();
  return commits.filter(commit => {
    const key = String(commit.repository) + ":" + String(commit.sha);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function buildActivity(commits, repositories, now = new Date()) {
  const names = repositories.map(repository => repository.name);
  const countsByDay = new Map();
  const summaries = new Map(names.map(name => [name, { repository: name, commits: 0, firstCommitAt: null, lastCommitAt: null, activeDays: 0 }]));
  for (const commit of commits) {
    const timestamp = new Date(commit.date);
    if (!Number.isFinite(timestamp.getTime())) throw new Error("Invalid commit date: " + commit.sha);
    const day = timestamp.toISOString().slice(0, 10);
    if (!countsByDay.has(day)) countsByDay.set(day, {});
    const counts = countsByDay.get(day);
    counts[commit.repository] = (counts[commit.repository] || 0) + 1;
    const summary = summaries.get(commit.repository);
    if (summary) {
      summary.commits += 1;
      if (!summary.firstCommitAt || commit.date < summary.firstCommitAt) summary.firstCommitAt = commit.date;
      if (!summary.lastCommitAt || commit.date > summary.lastCommitAt) summary.lastCommitAt = commit.date;
    }
  }
  const byRepository = [...summaries.values()];
  for (const summary of byRepository) summary.activeDays = [...countsByDay.values()].filter(day => (day[summary.repository] || 0) > 0).length;
  const today = new Date(now); today.setUTCHours(0, 0, 0, 0);
  const first = commits.length ? new Date(Math.min(...commits.map(commit => new Date(commit.date).getTime()))) : new Date(today);
  first.setUTCHours(0, 0, 0, 0);
  const daily = [];
  for (const day = new Date(first); day <= today; day.setUTCDate(day.getUTCDate() + 1)) {
    const date = day.toISOString().slice(0, 10);
    const byRepo = countsByDay.get(date) || {};
    daily.push({ date, total: Object.values(byRepo).reduce((sum, count) => sum + count, 0), byRepository: byRepo });
  }
  const months = [...new Set(daily.map(day => day.date.slice(0, 7)))];
  const monthly = months.map(month => {
    const rows = daily.filter(day => day.date.startsWith(month));
    const byRepo = Object.fromEntries(names.map(name => [name, rows.reduce((sum, day) => sum + (day.byRepository[name] || 0), 0)]));
    return { month, total: Object.values(byRepo).reduce((sum, count) => sum + count, 0), byRepository: byRepo };
  });
  return { byRepository, daily, monthly };
}

export function commitsToCsv(commits) {
  const columns = ["repository", "sha", "date", "message", "url"];
  const quote = value => '"' + String(value ?? "").replace(/"/g, '""') + '"';
  return [columns.join(","), ...commits.map(commit => columns.map(key => quote(commit[key])).join(","))].join("\r\n");
}

const PROFILE_REFRESH_COMMIT_SUBJECT = "chore(profile): refresh dashboard dataset [automated]";

/**
 * Identifies the scheduled profile snapshot commit so it is not shown as
 * authored product-engineering activity in the portfolio dashboard.
 */
export function isProfileRefreshCommit(message) {
  const subject = String(message ?? "").split("\n", 1)[0].trim();
  return subject === PROFILE_REFRESH_COMMIT_SUBJECT;
}
