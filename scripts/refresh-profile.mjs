import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { buildActivity, deduplicateCommits, isProfileRefreshCommit } from "./profile-metrics-core.mjs";

const owner = process.env.PROFILE_OWNER || "denis991";
const token = process.env.GITHUB_TOKEN;
if (!token) throw new Error("GITHUB_TOKEN is required.");
const headers = { Accept:"application/vnd.github+json", Authorization:`Bearer ${token}`, "X-GitHub-Api-Version":"2022-11-28" };

async function api(path) {
  const maxAttempts = 5;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let response;
    try { response = await fetch("https://api.github.com" + path, { headers, signal: AbortSignal.timeout(30000) }); }
    catch (error) {
      if (attempt === maxAttempts) throw new Error("GitHub API request failed for " + path + ": " + error.message);
      await new Promise(resolve => setTimeout(resolve, Math.min(1000 * 2 ** (attempt - 1), 15000)));
      continue;
    }
    if (response.ok) return response.json();
    const body = await response.text();
    const limited = response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0";
    const retryable = response.status === 429 || response.status >= 500 || limited;
    if (!retryable || attempt === maxAttempts) throw new Error("GitHub API " + response.status + " for " + path + ": " + body);
    const retryAfter = Number(response.headers.get("retry-after")) || 0;
    const resetAt = Number(response.headers.get("x-ratelimit-reset")) || 0;
    const resetDelay = limited && resetAt ? Math.max(0, resetAt * 1000 - Date.now()) : 0;
    const delay = Math.min(Math.max(retryAfter * 1000, resetDelay, 1000 * 2 ** (attempt - 1)), 30000);
    console.warn("GitHub API retry in " + delay + "ms (attempt " + attempt + "/" + maxAttempts + ").");
    await new Promise(resolve => setTimeout(resolve, delay));
  }
  throw new Error("GitHub API retry loop exhausted for " + path);
}
async function pages(path, limit = 10, failOnPageLimit = false) {
  const all = [];
  for (let page = 1; page <= limit; page++) {
    const batch = await api(path + (path.includes("?") ? "&" : "?") + "per_page=100&page=" + page);
    if (!Array.isArray(batch)) throw new Error("Expected paginated array from " + path);
    all.push(...batch);
    if (batch.length < 100) return all;
    if (page === limit && failOnPageLimit) throw new Error("Repository inventory pagination safety limit reached; refusing partial data.");
  }
  return all;
}
const [profile, repos] = await Promise.all([api("/users/" + owner), pages("/users/" + owner + "/repos?type=owner&sort=updated", 100, true)]);
const owned=repos.filter(r=>!r.fork&&!r.archived&&r.visibility==="public").map(r=>({
 name:r.name,url:r.html_url,description:r.description,language:r.language,stars:r.stargazers_count,
 forks:r.forks_count,openItems:r.open_issues_count,pushedAt:r.pushed_at,defaultBranch:r.default_branch
})).sort((a,b)=>a.name.localeCompare(b.name));
const languageMaps=await Promise.all(owned.map(async r=>({repository:r.name,values:await api(`/repos/${owner}/${r.name}/languages`)})));
const totals={};
for(const item of languageMaps)for(const [name,bytes] of Object.entries(item.values))totals[name]=(totals[name]||0)+bytes;
const bytes=Object.values(totals).reduce((a,b)=>a+b,0);
const languages=Object.entries(totals).map(([name,count])=>({name,bytes:count,percentage:bytes?Number((count/bytes*100).toFixed(2)):0})).sort((a,b)=>b.bytes-a.bytes);
const repositoryLanguages=languageMaps.map(x=>({repository:x.repository,languages:Object.entries(x.values).map(([name,bytes])=>({name,bytes})).sort((a,b)=>b.bytes-a.bytes)}));
const commitGroups = await Promise.all(owned.map(async repository => {
  const items = await pages("/repos/" + owner + "/" + repository.name + "/commits?author=" + owner, 10);
  return { repository: repository.name, cappedAtApiLimit: items.length === 1000, commits: items.filter(item => item.author?.login?.toLowerCase() === owner.toLowerCase()).map(item => ({
    sha: item.sha, shortSha: item.sha.slice(0, 7), message: item.commit.message.split("\n")[0],
    date: item.commit.author?.date || item.commit.committer?.date, url: item.html_url, repository: repository.name, repositoryUrl: repository.url
  })) };
}));
const commitHistoryCappedRepositories = commitGroups.filter(group => group.cappedAtApiLimit).map(group => group.repository);
const commits = deduplicateCommits(commitGroups.flatMap(group => group.commits).filter(item => item.date && !isProfileRefreshCommit(item.message))).sort((left, right) => new Date(right.date) - new Date(left.date));
const { byRepository, daily, monthly } = buildActivity(commits, owned, new Date());
const snapshot={
 schemaVersion:3,source:"GitHub REST API",generatedAt:new Date().toISOString(),
 scope:{
  account:owner,visibility:"public",repositorySelection:"owned, non-fork, non-archived public repositories",
  languageMetric:"GitHub Linguist byte counts aggregated across selected repositories; not a measure of proficiency or time spent.",
  commitMetric:"Commits attributed by GitHub to the account's verified identity; up to 1,000 recent matches per repository, excluding the exact automated profile-refresh commit subject.",
  commitLimit:"Commits whose author email is not linked to this GitHub account may be omitted.",
  automation:"The owner-authored scheduled snapshot-refresh commit, labelled [automated], is excluded from the authored engineering feed."
 },
 account:{login:profile.login,name:profile.name,avatarUrl:profile.avatar_url,profileUrl:profile.html_url,publicRepositories:profile.public_repos,followers:profile.followers,following:profile.following},
 totals:{repositories:owned.length,stars:owned.reduce((s,r)=>s+r.stars,0),forks:owned.reduce((s,r)=>s+r.forks,0),openItems:owned.reduce((s,r)=>s+r.openItems,0),languageBytes:bytes,authoredCommits:commits.length,activeCommitDays:daily.filter(d=>d.total>0).length},
 repositories:owned.map(r=>({...r,activity:byRepository.find(x=>x.repository===r.name)})),languages,repositoryLanguages,commits,
 collection:{repositoryInventoryComplete:true,repositoryInventoryPageLimit:10000,commitHistoryLimitPerRepository:1000,commitHistoryCappedRepositories},
 activity:{timezone:"UTC",daily,monthly,byRepository,coverage:{from:daily[0]?.date||null,to:daily[daily.length-1]?.date||null,commitLimitPerRepository:1000,zeroActivityDaysIncluded:true}}
};
const output=resolve("docs/data/profile-metrics.json");await mkdir(dirname(output),{recursive:true});
let previous=null;try{previous=JSON.parse(await readFile(output,"utf8"))}catch(e){if(e.code!=="ENOENT")throw e}
if(previous){delete previous.generatedAt;const current={...snapshot};delete current.generatedAt;if(JSON.stringify(previous)===JSON.stringify(current)){console.log("Dashboard dataset unchanged; no commit.");process.exit(0)}}
await writeFile(output,JSON.stringify(snapshot,null,2)+"\n","utf8");
console.log(`Collected ${owned.length} repositories, ${languages.length} languages and ${commits.length} attributed commits.`);
