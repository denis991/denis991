import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const owner = process.env.PROFILE_OWNER || "denis991";
const token = process.env.GITHUB_TOKEN;
if (!token) throw new Error("GITHUB_TOKEN is required.");
const headers = { Accept:"application/vnd.github+json", Authorization:`Bearer ${token}`, "X-GitHub-Api-Version":"2022-11-28" };

async function api(path) {
  const response = await fetch(`https://api.github.com${path}`, { headers });
  if (!response.ok) throw new Error(`GitHub API ${response.status} for ${path}: ${await response.text()}`);
  return response.json();
}
async function pages(path, limit=10) {
  const all=[];
  for(let page=1;page<=limit;page++){
    const batch=await api(`${path}${path.includes("?")?"&":"?"}per_page=100&page=${page}`);
    all.push(...batch);
    if(batch.length<100)break;
  }
  return all;
}
const [profile,repos]=await Promise.all([api(`/users/${owner}`),pages(`/users/${owner}/repos?type=owner&sort=updated`)]);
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
const commitGroups=await Promise.all(owned.map(async r=>{
 const items=await pages(`/repos/${owner}/${r.name}/commits?author=${owner}`,10);
 return items.filter(c=>c.author?.login?.toLowerCase()===owner.toLowerCase()).map(c=>({
  sha:c.sha,shortSha:c.sha.slice(0,7),message:c.commit.message.split("\n")[0],
  date:c.commit.author?.date||c.commit.committer?.date,url:c.html_url,repository:r.name,repositoryUrl:r.url
 }));
}));
const commits=commitGroups.flat().filter(c=>c.date).sort((a,b)=>new Date(b.date)-new Date(a.date));
const byRepository=owned.map(r=>{const own=commits.filter(c=>c.repository===r.name);return {repository:r.name,commits:own.length,firstCommitAt:own.length?own[own.length-1].date:null,lastCommitAt:own.length?own[0].date:null,activeDays:new Set(own.map(c=>c.date.slice(0,10))).size};});
const startDay=commits.length?new Date(commits[commits.length-1].date.slice(0,10)+"T00:00:00Z"):new Date();
const endDay=new Date();endDay.setUTCHours(0,0,0,0);
const countsByDay=new Map();
for(const commit of commits){
 const key=commit.date.slice(0,10);
 if(!countsByDay.has(key))countsByDay.set(key,{});
 const counts=countsByDay.get(key);
 counts[commit.repository]=(counts[commit.repository]||0)+1;
}
const daily=[];
for(let day=new Date(startDay);day<=endDay;day.setUTCDate(day.getUTCDate()+1)){
 const key=day.toISOString().slice(0,10),byRepo=countsByDay.get(key)||{};
 daily.push({date:key,total:Object.values(byRepo).reduce((a,b)=>a+b,0),byRepository:byRepo});
}
const monthKeys=[...new Set(daily.map(x=>x.date.slice(0,7)))];
const monthly=monthKeys.map(month=>{const rows=daily.filter(x=>x.date.startsWith(month)),byRepo={};for(const r of owned)byRepo[r.name]=rows.reduce((s,d)=>s+(d.byRepository[r.name]||0),0);return {month,total:rows.reduce((s,d)=>s+d.total,0),byRepository:byRepo};});
const snapshot={
 schemaVersion:3,source:"GitHub REST API",generatedAt:new Date().toISOString(),
 scope:{
  account:owner,visibility:"public",repositorySelection:"owned, non-fork, non-archived public repositories",
  languageMetric:"GitHub Linguist byte counts aggregated across selected repositories; not a measure of proficiency or time spent.",
  commitMetric:"Commits attributed by GitHub to the account's verified identity; up to 1,000 recent matches per repository.",
  commitLimit:"Commits whose author email is not linked to this GitHub account may be omitted.",
  automation:"Profile refresh bot commits are excluded from the authored commit feed."
 },
 account:{login:profile.login,name:profile.name,avatarUrl:profile.avatar_url,profileUrl:profile.html_url,publicRepositories:profile.public_repos,followers:profile.followers,following:profile.following},
 totals:{repositories:owned.length,stars:owned.reduce((s,r)=>s+r.stars,0),forks:owned.reduce((s,r)=>s+r.forks,0),openItems:owned.reduce((s,r)=>s+r.openItems,0),languageBytes:bytes,authoredCommits:commits.length,activeCommitDays:daily.filter(d=>d.total>0).length},
 repositories:owned.map(r=>({...r,activity:byRepository.find(x=>x.repository===r.name)})),languages,repositoryLanguages,commits,
 activity:{timezone:"UTC",daily,monthly,byRepository,coverage:{from:daily[0]?.date||null,to:daily[daily.length-1]?.date||null,commitLimitPerRepository:1000,zeroActivityDaysIncluded:true}}
};
const output=resolve("docs/data/profile-metrics.json");await mkdir(dirname(output),{recursive:true});
let previous=null;try{previous=JSON.parse(await readFile(output,"utf8"))}catch(e){if(e.code!=="ENOENT")throw e}
if(previous){delete previous.generatedAt;const current={...snapshot};delete current.generatedAt;if(JSON.stringify(previous)===JSON.stringify(current)){console.log("Dashboard dataset unchanged; no commit.");process.exit(0)}}
await writeFile(output,JSON.stringify(snapshot,null,2)+"\n","utf8");
console.log(`Collected ${owned.length} repositories, ${languages.length} languages and ${commits.length} attributed commits.`);
