import { useEffect } from "react";
import { contract, type Row } from "./bindings";
import { defineRpcContract } from "@get-bb/plugin-sdk";
import {
  definePluginApp, useRpc,
  experimental_Icon as Icon,
  experimental_useRpcKeyedQuery as useRpcKeyedQuery,
  useSettings,
  type ExperimentalThreadRowMetadataDataInput as DataInput,
  type ExperimentalThreadRowMetadataProps as ItemProps,
} from "@get-bb/plugin-sdk/app";
import { z } from "zod";
import {
  MUTED,
  STATE_STYLE,
  attentionGlyph,
  describe,
  environmentIds,
  resolveSettings,
  type PullRequest,
  type Settings,
} from "./badges";

// ---------------------------------------------------------------------------
// Settings (declared in server.ts)

function useThreadBadgesSettings(): Settings {
  const { values } = useSettings();
  return resolveSettings(values);
}

// ---------------------------------------------------------------------------
// Use the built-in PR details only when they match this thread.

const keysInput = z.object({ keys: z.array(z.string()) });

const pullRequestSchema = z.object({
  number: z.number(),
  title: z.string(),
  url: z.string(),
  headRefName: z.string(),
  state: z.enum(["draft", "open", "merged", "closed"]),
  attention: z.string(),
  checks: z.object({
    state: z.string(),
    totalCount: z.number(),
    passedCount: z.number(),
    failedCount: z.number(),
    pendingCount: z.number(),
  }),
  review: z.object({ state: z.string() }),
});

const prContract = defineRpcContract({
  pullRequests: {
    input: keysInput,
    output: z.record(
      z.string(),
      z.discriminatedUnion("outcome", [
        z.object({ outcome: z.literal("available"), pullRequest: pullRequestSchema }),
        z.object({ outcome: z.literal("absent") }),
        z.object({ outcome: z.literal("unavailable"), message: z.string() }),
      ]),
    ),
  },
});

// ---------------------------------------------------------------------------
// Data: one batched read per source for every listed thread.

type GitData = {
  settings: Settings;
  sessions: Record<string, Row | null>;
  pullRequests: Record<string, PullRequest>;
};

function useSessions(keys: readonly string[]) {
  return useRpcKeyedQuery({ contract, method: "sessions", keys, enabled: keys.length > 0 });
}

function useGitData({ threads }: DataInput): GitData {
  const settings = useThreadBadgesSettings();
  const keys = environmentIds(threads);
  const sessions = useSessions(threads.filter(t => t.environment).map(t => t.id));
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) void sessions.refetch();
    }, 75000);
    return () => clearInterval(timer);
  }, [sessions.refetch]);
  const pullRequests = useRpcKeyedQuery({
    pluginId: "bb--github-pr-status",
    contract: prContract,
    method: "pullRequests",
    keys,
    enabled: settings.showPullRequest && keys.length > 0,
    select: (rows) => {
      const result: Record<string, PullRequest> = {};
      for (const [id, row] of Object.entries(rows)) {
        if (row.outcome === "available") result[id] = row.pullRequest;
      }
      return result;
    },
  }).data;
  return { settings, sessions: sessions.data ?? {}, pullRequests: pullRequests ?? {} };
}

// ---------------------------------------------------------------------------
// The row item: one leading icon, the branch in muted text, then the PR.
//
//   ⇡ feature-x #42 ✕    PR: the icon and number take the PR state's color
//   ⑂ feature-x          no PR: a muted branch icon

function GitItem({ thread, data }: ItemProps<GitData>) {
  const row = data.sessions[thread.id];
  if (!row) return null;
  const branch = data.settings.showBranch && (!data.settings.hideDefaultBranch || row.branch !== row.defaultBranch)
    ? row.branch : null;
  const live = data.settings.showPullRequest && thread.environment?.id ? data.pullRequests[thread.environment.id] : undefined;
  const saved = data.settings.showPullRequest ? row.pr : null;
  const details = live && live.headRefName === row.branch && (!saved || (saved.url === live.url && saved.state === live.state)) ? live : null;
  const pr = details ?? saved;
  if (!branch && !pr) return live ? <span hidden {...{ [PR_ITEM_ATTRIBUTE]: "", [STALE_ONLY_ATTRIBUTE]: "" }} /> : null;

  const style = pr ? STATE_STYLE[pr.state] : { icon: "GitBranch", className: MUTED };
  const glyph = details && (details.state === "open" || details.state === "draft") ? attentionGlyph(details.attention) : null;
  const tooltip = [
    branch ? `Branch: ${branch}` : null,
    details ? describe(details) : pr ? `#${pr.number} ${pr.title} · ${pr.state}` : null,
    glyph?.label ?? null,
  ]
    .filter(Boolean)
    .join("\n");
  // Marks rows where this item stands in for bb's PR badge, so the style below hides that badge.
  const marker = !data.settings.showPullRequest ? {} : { [PR_ITEM_ATTRIBUTE]: "" };

  return (
    <span className="flex min-w-0 items-center gap-1" style={pr ? { flex: "1 1 0%", width: "100%" } : { maxWidth: "18rem" }} title={tooltip} {...marker}>
      <Icon name={style.icon} fallback="GitBranch" className={`size-3 shrink-0 ${style.className}`} aria-hidden />
      {branch ? <span className={`min-w-0 truncate ${MUTED}`}>{branch}</span> : null}
      {pr ? (
        <span data-session-branches-number="" className="ml-auto inline-flex shrink-0 items-center gap-0.5 tabular-nums">
          {glyph ? (
            <Icon name={glyph.icon} fallback="Dot" className={`size-3 shrink-0 ${glyph.className}`} aria-label={glyph.label} />
          ) : null}
          <span className={style.className}>#{pr.number}</span>
        </span>
      ) : null}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Replacing bb's own PR badge
//
// bb's GitHub PR Status plugin draws its PR badge on the same line and has no
// setting to hide it. This style hides it only on rows where our item stands
// in for it (it shows the PR, or knows the PR is stale), so a row without our
// item (setting off, no data yet, or a crash) still shows bb's badge. It relies
// on bb's markup: each item sits in a `[data-bb-plugin-root]` wrapper
// with `data-bb-plugin="<id>"` directly inside `[data-thread-row-metadata]`,
// and the row pads itself while the line has `data-has-items`.
//
// When the PR is stale and the branch is hidden, our item is only a hidden
// marker, yet bb still counts the line as having items (bb's own badge is
// there). The last two rules hide that otherwise empty line with its wrapper
// span and give the row back its padding without the line (`py-1` in bb's
// thread list, which nests the line as row span > wrapper span > line).

const PR_ITEM_ATTRIBUTE = "data-session-branches-pull-request";
const STALE_ONLY_ATTRIBUTE = "data-session-branches-stale-only";
const EMPTY_LINE = `[data-thread-row-metadata]:has([${STALE_ONLY_ATTRIBUTE}]):not(:has(> [data-bb-plugin-root]:not([data-bb-plugin="bb--github-pr-status"]):not(:has([${STALE_ONLY_ATTRIBUTE}])):not(:empty)))`;
const HIDE_BUILT_IN_BADGE_CSS = `
[data-thread-row-metadata] > [data-bb-plugin="session-branches"]:has([data-session-branches-number]) {
  flex: 1 1 0%;
  min-width: 0;
}
[data-thread-row-metadata]:has([${PR_ITEM_ATTRIBUTE}]) > [data-bb-plugin="bb--github-pr-status"] {
  display: none !important;
}
${EMPTY_LINE}, :has(> ${EMPTY_LINE}) {
  display: none !important;
}
:has(> * > ${EMPTY_LINE}) {
  padding-block: calc(var(--spacing) * 1) !important;
}`;

function hideBuiltInBadge() {
  const style = document.createElement("style");
  style.dataset.threadBadges = "hide-built-in-pr-badge";
  style.textContent = HIDE_BUILT_IN_BADGE_CSS;
  document.head.append(style);
  return () => style.remove();
}

// ---------------------------------------------------------------------------
// Registration. Items draw left to right by `order`; bb's built-in PR badge
// sets no order, so it would draw after ours. Add further items here.

const ru = typeof navigator !== "undefined" && navigator.language.startsWith("ru");
const menuTitle = ru ? "Ветка сессии" : "Session branch";

export default definePluginApp((app) => {
  app.slots.experimental_threadAction({
    id: "session-branch", title: menuTitle, icon: "GitBranch", group: "session-branches",
    useData: ({ threadIds }) => ({ rows: useSessions(threadIds).data, rpc: useRpc<typeof contract>() }),
    item: ({ thread, data }) => {
      const row = data.rows?.[thread.id];
      if (!row?.choices.length) return null;
      const names = [...new Set([...(row.branch ? [row.branch] : []), ...row.choices])];
      return {
        label: menuTitle, icon: "GitBranch",
        choices: {
          hint: ru ? "Меняет только подпись сессии. Git остаётся на текущей ветке." : "Only changes this thread’s label. The checkout stays on its current branch.",
          items: [
            { id: "auto", label: ru ? "Определять автоматически" : "Detect automatically", selected: !row.pinned },
            ...names.map((name, i) => ({ id: String(i), label: name, selected: row.pinned && row.branch === name })),
          ],
        },
        async run({ value }) {
          if (value) await data.rpc.call("pin", { id: thread.id, branch: value === "auto" ? null : names[Number(value)] });
        },
      };
    },
  });
  app.contentScripts.register({ id: "hide-built-in-pr-badge", mount: hideBuiltInBadge });
  app.slots.experimental_threadRowMetadata<GitData>({
    id: "git",
    order: 10,
    useData: useGitData,
    component: GitItem,
  });
});
