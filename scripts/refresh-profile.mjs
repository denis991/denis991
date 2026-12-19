import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const owner = process.env.PROFILE_OWNER || process.env.GITHUB_REPOSITORY_OWNER || "denis991";
const token = process.env.GITHUB_TOKEN;

if (!token) {
  throw new Error("GITHUB_TOKEN is required. Run this script inside GitHub Actions or provide a read-only token.");
}

const headers = {
  Accept: "application/vnd.github+json",
  Authorization: `Bearer ${token}`,
  "X-GitHub-Api-Version": "2022-11-28",
  "User-Agent": "denis991-profile-metrics",
};

async function github(path) {
  const response = await fetch(`https://api.github.com${path}`, { headers });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`GitHub API ${response.status} for ${path}: ${detail}`);
  }
  return response.json();
}

const [profile, repositories] = await Promise.all([
  github(`/users/${owner}`),
  github(`/users/${owner}/repos?type=owner&sort=updated&per_page=100`),
]);

const owned = repositories
  .filter((repo) => !repo.fork && !repo.archived)
  .map((repo) => ({
    name: repo.name,
    url: repo.html_url,
    description: repo.description,
    language: repo.language,
    stars: repo.stargazers_count,
    forks: repo.forks_count,
    openItems: repo.open_issues_count,
    pushedAt: repo.pushed_at,
    defaultBranch: repo.default_branch,
  }))
  .sort((a, b) => a.name.localeCompare(b.name));

const snapshot = {
  schemaVersion: 1,
  source: "GitHub REST API",
  scope: {
    account: owner,
    visibility: "public",
    repositorySelection: "owned, non-fork, non-archived repositories",
    note: "Repository metadata is not a measure of personal skill or productivity.",
    openItemsNote: "GitHub's repository open_issues_count includes both issues and pull requests.",
  },
  account: {
    login: profile.login,
    publicRepositories: profile.public_repos,
    followers: profile.followers,
    following: profile.following,
  },
  totals: {
    repositories: owned.length,
    stars: owned.reduce((sum, repo) => sum + repo.stars, 0),
    forks: owned.reduce((sum, repo) => sum + repo.forks, 0),
    openItems: owned.reduce((sum, repo) => sum + repo.openItems, 0),
  },
  repositories: owned,
};

const output = resolve("docs/data/profile-metrics.json");
await mkdir(dirname(output), { recursive: true });

let previous = null;
try {
  previous = await readFile(output, "utf8");
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

if (previous) {
  const previousSnapshot = JSON.parse(previous);
  delete previousSnapshot.generatedAt;

  if (JSON.stringify(previousSnapshot) === JSON.stringify(snapshot)) {
    console.log(`Public metrics are unchanged for ${owned.length} repositories; no snapshot commit is needed.`);
    process.exit(0);
  }
}

snapshot.generatedAt = new Date().toISOString();
const next = `${JSON.stringify(snapshot, null, 2)}\n`;
await writeFile(output, next, "utf8");

console.log(`Collected public metadata for ${owned.length} owned repositories.`);
console.log(`Metrics changed; updated snapshot: ${output}`);
