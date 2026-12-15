import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { isAbsolute, relative, sep } from "node:path";
import { z } from "zod";
import { branchName, pull, type Binding } from "./bindings.ts";

const run = promisify(execFile);
async function read(cwd: string, bin: "git" | "gh", args: string[], signal: AbortSignal) {
  const { stdout } = await run(bin, args, {
    cwd, signal, timeout: 12000, maxBuffer: 1024 * 1024, windowsHide: true,
    env: { ...process.env, GH_PROMPT_DISABLED: "1", GIT_TERMINAL_PROMPT: "0" },
  });
  return stdout.trim();
}

export async function inspect(cwd: string, signal: AbortSignal) {
  const git = (...args: string[]) => read(cwd, "git", args, signal);
  const root = await git("rev-parse", "--show-toplevel");
  const [head, base, remote, history, refs] = await Promise.all([
    git("branch", "--show-current").catch(() => ""),
    git("symbolic-ref", "--short", "refs/remotes/origin/HEAD").catch(() => ""),
    git("remote", "get-url", "origin").catch(() => ""),
    git("reflog", "-500", "--date=unix", "--format=%gD %gs", "--grep-reflog=checkout: moving").catch(() => ""),
    git("for-each-ref", "--sort=-committerdate", "--count=30", "--format=%(refname:short)", "refs/heads").catch(() => ""),
  ]);
  const repo = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i.exec(remote)?.[1] ?? null;
  const moves = history.split(/\r?\n/).flatMap(line => {
    const m = /^HEAD@\{(\d+)\} checkout: moving from (\S+) to (\S+)$/.exec(line);
    return m ? [{ time: +m[1] * 1000, from: m[2], to: m[3] }] : [];
  });
  const choices = [...new Set([head, ...refs.split(/\r?\n/), ...moves.flatMap(m => [m.to, m.from])])]
    .filter(b => branchName.safeParse(b).success).slice(0, 30);
  const defaultBranch = base.replace(/^origin\//, "") || (choices.includes("master") && !choices.includes("main") ? "master" : "main");
  return { root, head, repo, moves, choices, defaultBranch };
}
export type Checkout = Awaited<ReturnType<typeof inspect>>;

export function initialBranch(git: Checkout, created: number, fresh: boolean) {
  const atStart = git.moves.find(m => m.time <= created)?.to;
  return branchName.safeParse(atStart ?? (fresh ? git.head : "")).data ?? null;
}

const completed = z.object({
  type: z.literal("commandExecution"), cwd: z.string(), exitCode: z.literal(0),
  command: z.string(), aggregatedOutput: z.string().nullish(),
});
export function observe(record: Binding, git: Checkout, raw: unknown) {
  const item = completed.safeParse(raw).data;
  if (!item || record.pinned) return;
  const subpath = relative(git.root, item.cwd);
  if (!isAbsolute(item.cwd) || isAbsolute(subpath) || subpath === ".." || subpath.startsWith(".." + sep)) return;
  const cmd = item.command;
  const out = item.aggregatedOutput ?? "";
  if (!/\bgit\s/i.test(cmd) || /\bgit\s+-C\s/.test(cmd)) return;
  const switched = /\bgit\s+(?:switch|checkout)\b/.test(cmd)
    ? [...out.matchAll(/^(?:Switched to (?:a new )?|Already on |Reset )branch '([^']+)'/gm)].at(-1)?.[1]
      ?? /(?:^|[;&'"]\s*|\s-Command\s+['"]?)git\s+(?:switch|checkout)\s+(?:-[cbCB]\s+)?['"]?([^\s'";&|]+)['"]?\s*['"]?\s*$/.exec(cmd)?.[1]
    : undefined;
  const committed = /\bgit\s+commit\b/.test(cmd) ? /^\[([^\s]+) (?:\(root-commit\) )?[a-f0-9]{6,}\]/m.exec(out)?.[1] : undefined;
  const status = !record.branch && /\bgit\s+status\b/.test(cmd) ? /^(?:## |On branch )([^\s]+?)(?:\.\.\.|\s|$)/m.exec(out)?.[1] : undefined;
  const name = branchName.safeParse(committed ?? switched ?? status).data;
  if (!name || name === record.branch || (record.branch && name === git.defaultBranch)) return;
  if (!committed && !switched && !git.choices.includes(name) && !git.moves.some(m => m.to === name)) return;
  record.branch = name;
  record.pr = null;
}

const fields = "number,title,url,headRefName,state,isDraft,isCrossRepository,createdAt";
const githubPR = pull.extend({
  state: z.enum(["OPEN","MERGED","CLOSED"]), isDraft: z.boolean(),
  isCrossRepository: z.boolean(), createdAt: z.string(),
}).transform(({ isDraft, state, createdAt, isCrossRepository, ...pr }) => ({
  ...pr, created: Date.parse(createdAt), fork: isCrossRepository,
  state: state === "MERGED" ? "merged" as const : state === "CLOSED" ? "closed" as const : isDraft ? "draft" as const : "open" as const,
}));
export async function requests(git: Checkout, signal: AbortSignal, number?: number) {
  if (!git.repo) return [];
  const args = number ? ["view", String(number)] : ["list", "--state", "all", "--limit", "100"];
  const json = JSON.parse(await read(git.root, "gh", ["pr", ...args, "--repo", "github.com/" + git.repo, "--json", fields], signal));
  return z.array(z.unknown()).parse(number ? [json] : json).flatMap(value => {
    const parsed = githubPR.safeParse(value);
    return parsed.success && !parsed.data.fork ? [parsed.data] : [];
  });
}
