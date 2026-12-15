import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { binding, contract, pull, type Binding, type Row } from "./bindings";
import { inspect, initialBranch, observe, requests, type Checkout } from "./history";

function memo<T>(ttl: number) {
  const values = new Map<string, { until: number; value: Promise<T> }>();
  return (key: string, load: () => Promise<T>) => {
    const now = Date.now();
    const found = values.get(key);
    if (found && found.until > now) return found.value;
    for (const [k,v] of values) if (v.until <= now) values.delete(k);
    const value = load();
    values.set(key, { until: now + ttl, value });
    return value;
  };
}

export function register(bb: BbPluginApi, showPR: () => Promise<boolean>) {
  const controller = new AbortController();
  const { signal } = controller;
  const checkout = memo<Checkout>(5000);
  const github = memo<Awaited<ReturnType<typeof requests>>>(60000);
  const local = memo<string | null>(60000);
  const locks = new Map<string, Promise<unknown>>();
  const kv = bb.storage.kv;
  const pending = new Map<string, ReturnType<typeof setTimeout>>();
  const invalidate = (id: string) => bb.rpc.experimental_invalidate(["session:" + id]);
  function serial<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const next = (locks.get(id) ?? Promise.resolve()).then(fn, fn);
    locks.set(id, next);
    const done = () => { if (locks.get(id) === next) locks.delete(id); };
    void next.then(done, done);
    return next;
  }

  async function load(id: string, pin?: string | null, fresh = false): Promise<Row | null> {
    const thread = await bb.sdk.threads.get({ threadId: id });
    const environmentId = thread.environmentId;
    if (!environmentId || thread.deletedAt) return null;
    const key = "session:" + id;
    const stored = binding.safeParse(await kv.get(key)).data;
    let old = stored?.environmentId === environmentId ? stored : undefined;
    const env = await bb.sdk.environments.get({ environmentId });
    const host = await local("local", async () => (await bb.sdk.system.config()).primaryHostId);
    if (!env.path || !host || env.hostId !== host) return null;
    const git = await (fresh ? inspect(env.path, signal) : checkout(env.path, () => inspect(env.path!, signal))).catch(() => null);
    if (!git) return old && pin === undefined ? { ...old, choices: [], defaultBranch: "" } : null;

    if (old?.repo && git.repo && old.repo !== git.repo) old = undefined;
    if (pin && !git.choices.includes(pin) && pin !== old?.branch) return null;
    const record: Binding = old && pin !== null ? { ...old } : {
      environmentId, branch: initialBranch(git, thread.createdAt, fresh), seq: 0,
      pinned: false, pr: null, repo: git.repo,
    };
    if (pin) {
      if (pin !== record.branch) record.pr = null;
      record.branch = pin;
      record.pinned = true;
    }
    if (!record.pinned) {
      // Read only completed work, newest first on initial backfill. Never store transcripts.
      let beforeSeq: number | undefined;
      const pages = [];
      for (let i = 0; i < 6; i++) {
        const page = await bb.sdk.threads.events.list({
          threadId: id, order: "desc", beforeSeq, afterSeq: record.seq || undefined,
          types: ["item/completed"], limit: 50, signal,
        });
        pages.push(...page);
        if (page.length < 50) break;
        beforeSeq = page.at(-1)!.seq;
      }
      for (const event of pages.reverse()) {
        if (event.type === "item/completed" && event.createdAt >= thread.createdAt)
          observe(record, git, event.data.item);
        record.seq = Math.max(record.seq, event.seq);
      }
    }
    if (git.repo && record.repo !== git.repo) {
      record.repo = git.repo;
      record.pr = null;
    }
    if (record.branch && record.branch !== git.defaultBranch && git.repo && await showPR() && record.pr?.state !== "merged") {
      const list = await github(git.repo, () => requests(git, signal)).catch(() => null);
      if (list) {
        const number = record.pr?.number;
        const match = number
          ? list.find(p => p.number === number) ?? (await github(git.repo + "#" + number, () => requests(git, signal, number)).catch(() => []))[0]
          : list.find(p => p.headRefName === record.branch && (record.pinned || p.created >= thread.createdAt - 86400000 || p.state === "open" || p.state === "draft"));
        if (match && match.headRefName === record.branch) record.pr = pull.parse(match);
      }
    }
    if (!signal.aborted && JSON.stringify(old) !== JSON.stringify(record)) await kv.set(key, record);
    return { branch: record.branch, pinned: record.pinned, pr: record.pr,
      choices: git.choices, defaultBranch: git.defaultBranch };
  }

  bb.rpc.register(contract, {
    async sessions({ keys }) {
      const result: Record<string, Row | null> = {};
      const queue = [...new Set(keys)];
      await Promise.all(Array.from({ length: Math.min(queue.length, 5) }, async () => {
        while (queue.length && !signal.aborted) {
          const id = queue.shift()!;
          result[id] = await serial(id, () => load(id)).catch(() => null);
        }
      }));
      return result;
    },
    async pin({ id, branch }) {
      const row = await serial(id, () => load(id, branch));
      invalidate(id);
      return !!row;
    },
  });
  bb.events.on("thread.created", ({ thread }) => {
    if (thread.environmentId) void serial(thread.id, () => load(thread.id, undefined, true))
      .then(() => invalidate(thread.id)).catch(() => {});
  });
  bb.events.on("experimental_thread.events", ({ thread }) => {
    if (!thread.environmentId || pending.has(thread.id)) return;
    pending.set(thread.id, setTimeout(() => {
      pending.delete(thread.id);
      if (!signal.aborted) invalidate(thread.id);
    }, 3500));
  });
  bb.events.on("thread.idle", ({ thread }) => invalidate(thread.id));
  bb.events.on("thread.deleted", ({ thread }) => {
    clearTimeout(pending.get(thread.id));
    pending.delete(thread.id);
    return serial(thread.id, () => kv.delete("session:" + thread.id));
  });
  bb.onDispose(() => {
    controller.abort();
    for (const timer of pending.values()) clearTimeout(timer);
    pending.clear();
  });
}
