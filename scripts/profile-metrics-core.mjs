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
  const knownRepositories = new Set(names);
  if (knownRepositories.size !== names.length) {
    throw new Error("Repository inventory contains duplicate names.");
  }

  const today = new Date(now);
  if (!Number.isFinite(today.getTime())) throw new Error("Invalid activity snapshot date.");
  today.setUTCHours(0, 0, 0, 0);

  const countsByDay = new Map();
  const summaries = new Map(names.map(name => [name, {
    repository: name, commits: 0, firstCommitAt: null, lastCommitAt: null,
    firstCommitTimestamp: null, lastCommitTimestamp: null, activeDays: 0
  }]));
  let firstTimestamp = null;

  for (const commit of commits) {
    const timestamp = new Date(commit.date);
    const time = timestamp.getTime();
    if (!Number.isFinite(time)) throw new Error("Invalid commit date: " + commit.sha);
    if (time > new Date(today.getTime() + 24 * 60 * 60 * 1000 - 1).getTime()) {
      throw new Error("Commit date is after the activity snapshot date: " + commit.sha);
    }
    if (!knownRepositories.has(commit.repository)) {
      throw new Error("Commit references a repository outside the selected inventory: " + commit.repository);
    }

    if (firstTimestamp === null || time < firstTimestamp) firstTimestamp = time;
    const day = timestamp.toISOString().slice(0, 10);
    if (!countsByDay.has(day)) countsByDay.set(day, {});
    const counts = countsByDay.get(day);
    counts[commit.repository] = (counts[commit.repository] || 0) + 1;

    const summary = summaries.get(commit.repository);
    summary.commits += 1;
    if (summary.firstCommitTimestamp === null || time < summary.firstCommitTimestamp) {
      summary.firstCommitTimestamp = time;
      summary.firstCommitAt = commit.date;
    }
    if (summary.lastCommitTimestamp === null || time > summary.lastCommitTimestamp) {
      summary.lastCommitTimestamp = time;
      summary.lastCommitAt = commit.date;
    }
  }

  const byRepository = [...summaries.values()].map(({ firstCommitTimestamp, lastCommitTimestamp, ...summary }) => summary);
  for (const summary of byRepository) {
    summary.activeDays = [...countsByDay.values()].filter(day => (day[summary.repository] || 0) > 0).length;
  }

  const first = firstTimestamp === null ? new Date(today) : new Date(firstTimestamp);
  first.setUTCHours(0, 0, 0, 0);
  const daily = [];
  for (const day = new Date(first); day <= today; day.setUTCDate(day.getUTCDate() + 1)) {
    const date = day.toISOString().slice(0, 10);
    const byRepo = countsByDay.get(date) || {};
    daily.push({
      date,
      total: Object.values(byRepo).reduce((sum, count) => sum + count, 0),
      byRepository: byRepo
    });
  }

  const months = [...new Set(daily.map(day => day.date.slice(0, 7)))];
  const monthly = months.map(month => {
    const rows = daily.filter(day => day.date.startsWith(month));
    const byRepo = Object.fromEntries(names.map(name => [
      name, rows.reduce((sum, day) => sum + (day.byRepository[name] || 0), 0)
    ]));
    return {
      month,
      total: Object.values(byRepo).reduce((sum, count) => sum + count, 0),
      byRepository: byRepo
    };
  });

  return { byRepository, daily, monthly };
}

export function neutralizeSpreadsheetFormula(value) {
  const text = String(value ?? "");
  // Excel/LibreOffice may trim leading whitespace and control characters before evaluating a cell.
  return /^[\u0000-\u0020\u007f]*[=+@-]/.test(text) ? "'" + text : text;
}

export function commitsToCsv(commits) {
  const columns = ["repository", "sha", "date", "message", "url"];
  const quote = value => '"' + neutralizeSpreadsheetFormula(value).replace(/"/g, '""') + '"';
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
