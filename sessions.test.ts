import { test } from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { initialBranch, observe, type Checkout } from "./history.ts";
import { binding, branchName, type Binding } from "./bindings.ts";
import { resolveSettings } from "./badges.ts";

const git: Checkout = {
  root: process.cwd(), head: "feature/b", repo: "example/project",
  choices: ["main", "feature/a", "feature/b"], defaultBranch: "main",
  moves: [{ time: 20, from: "feature/a", to: "feature/b" }, { time: 10, from: "main", to: "feature/a" }],
};
function session(): Binding {
  return { environmentId: "shared", branch: "feature/a", repo: git.repo, seq: 1, pinned: false,
    pr: { number: 7, title: "First", url: "https://github.com/example/project/pull/7",
      state: "merged", headRefName: "feature/a" } };
}
const command = (command: string, aggregatedOutput = "") => ({
  type: "commandExecution", cwd: git.root, exitCode: 0, command, aggregatedOutput,
});

test("older threads use the reflog at creation, never today's HEAD", () => {
  assert.equal(initialBranch(git, 15, false), "feature/a");
  assert.equal(initialBranch(git, 25, false), "feature/b");
  assert.equal(initialBranch(git, 5, false), null);
  assert.equal(initialBranch({ ...git, moves: [] }, 5, true), git.head);
});
test("switching one session leaves the other session and its merged PR intact", () => {
  const first = session(), second = session();
  observe(first, git, command("git switch main"));
  observe(second, git, command("git switch -c feature/b"));
  assert.deepEqual(first, session());
  assert.equal(second.branch, "feature/b");
  assert.equal(second.pr, null);
  assert.deepEqual(binding.parse(JSON.parse(JSON.stringify(first))), first);
});
test("pinned branches ignore even a successful commit on another branch", () => {
  const row = { ...session(), pinned: true };
  const event = command("git commit -m change", "[feature/b 123abcd] change");
  observe(row, git, event);
  assert.equal(row.branch, "feature/a");
  row.pinned = false;
  observe(row, git, event);
  assert.equal(row.branch, "feature/b");
});
test("failed, unrelated and out-of-tree commands do not change the binding", () => {
  const row = session();
  const event = command("git switch feature/b");
  observe(row, git, { ...event, exitCode: 1 });
  observe(row, git, { ...event, cwd: resolve(git.root, "../other") });
  observe(row, git, command("git status -sb", "## feature/b...origin/feature/b"));
  observe(row, git, command("git -C ../other switch feature/b"));
  assert.deepEqual(row, session());
});
test("a new branch can appear before the checkout cache refreshes", () => {
  const row = session();
  observe(row, git, command("git switch -c feature/new", "Switched to a new branch 'feature/new'"));
  assert.equal(row.branch, "feature/new");
});
test("invalid saved data and option-like names are rejected", () => {
  for (const name of ["--help", "HEAD", "bad..ref", "two words", "a\nb"])
    assert.equal(branchName.safeParse(name).success, false);
  assert.equal(binding.safeParse({ ...session(), seq: -1 }).success, false);
  assert.equal(resolveSettings({ hideDefaultBranch: "false" }).hideDefaultBranch, false);
});
