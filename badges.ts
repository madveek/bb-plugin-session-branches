export interface Settings {
  showBranch: boolean;
  hideDefaultBranch: boolean;
  showPullRequest: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  showBranch: true,
  hideDefaultBranch: false,
  showPullRequest: true,
};

export function resolveSettings(values: Record<string, unknown> | null | undefined): Settings {
  const flag = (key: keyof Settings) =>
    typeof values?.[key] === "boolean" ? (values[key] as boolean) : DEFAULT_SETTINGS[key];
  return {
    showBranch: flag("showBranch"),
    hideDefaultBranch: flag("hideDefaultBranch"),
    showPullRequest: flag("showPullRequest"),
  };
}

export interface ThreadLike {
  environment?: {
    id?: string | null;
  } | null;
}

export interface PullRequest {
  number: number;
  title: string;
  url: string;
  headRefName: string;
  state: "draft" | "open" | "merged" | "closed";
  attention: string;
  checks: {
    state: string;
    totalCount: number;
    passedCount: number;
    failedCount: number;
    pendingCount: number;
  };
  review: { state: string };
}

/** Distinct environment ids of every thread a list may draw. */
export function environmentIds(threads: readonly ThreadLike[]): string[] {
  const ids = new Set<string>();
  for (const thread of threads) {
    if (thread.environment?.id) ids.add(thread.environment.id);
  }
  return [...ids];
}

// bb's theme tokens, the same ones its own PR badge uses, so custom palettes apply.
export const FAILURE = "text-destructive-text";
export const PENDING = "text-[color:var(--attention)]";
export const SUCCESS = "text-success-foreground";
export const MUTED = "text-muted-foreground";

export const STATE_STYLE: Record<PullRequest["state"], { icon: string; className: string }> = {
  open: { icon: "GitPullRequest", className: SUCCESS },
  draft: { icon: "GitPullRequestDraft", className: MUTED },
  merged: { icon: "GitMerge", className: "text-pr-merged" },
  closed: { icon: "GitPullRequestClosed", className: FAILURE },
};

/** A trailing glyph for what the PR is waiting on; null when nothing stands out. */
export function attentionGlyph(attention: string): { icon: string; className: string; label: string } | null {
  switch (attention) {
    case "checks_failed":
      return { icon: "X", className: FAILURE, label: "Checks failed" };
    case "changes_requested":
      return { icon: "X", className: FAILURE, label: "Changes requested" };
    case "conflicts":
      return { icon: "X", className: FAILURE, label: "Merge conflicts" };
    case "blocked":
      return { icon: "X", className: FAILURE, label: "Blocked" };
    case "checks_pending":
      return { icon: "Dot", className: PENDING, label: "Checks running" };
    case "queued":
      return { icon: "Dot", className: PENDING, label: "In merge queue" };
    case "review_requested":
      return { icon: "Eye", className: MUTED, label: "Review requested" };
    case "ready_to_merge":
      return { icon: "Check", className: SUCCESS, label: "Ready to merge" };
    default:
      return null;
  }
}

export function describe(pr: PullRequest): string {
  const { checks } = pr;
  const checkText =
    checks.totalCount === 0
      ? "no checks"
      : [
          `${checks.passedCount}/${checks.totalCount} passed`,
          checks.failedCount ? `${checks.failedCount} failed` : null,
          checks.pendingCount ? `${checks.pendingCount} running` : null,
        ]
          .filter(Boolean)
          .join(", ");
  return [
    `#${pr.number} ${pr.title}`,
    `State: ${pr.state} · Review: ${pr.review.state.replace(/_/g, " ")}`,
    `Checks: ${checkText}`,
  ].join("\n");
}
