import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";

export const threadId = z.string().regex(/^thr_[a-zA-Z0-9_-]{1,100}$/);
export const branchName = z.string().min(1).max(512)
  .refine(s => !/^(?:-|HEAD$|[a-f0-9]{40}$)|[\s\x00-\x1f\x7f~^:?*\\[]|\.\.|@\{/.test(s));
export const pull = z.object({
  number: z.number().int().positive(), title: z.string().max(1024),
  url: z.string().max(2048), headRefName: branchName,
  state: z.enum(["draft","open","merged","closed"]),
});
export const binding = z.object({
  environmentId: z.string(), branch: branchName.nullable(), pinned: z.boolean(),
  seq: z.number().int().nonnegative(), pr: pull.nullable(), repo: z.string().nullable(),
});
export type Binding = z.infer<typeof binding>;
const row = z.object({
  branch: branchName.nullable(), pinned: z.boolean(), pr: pull.nullable(),
  choices: z.array(branchName), defaultBranch: z.string(),
});
export type Row = z.infer<typeof row>;
export const contract = defineRpcContract({
  sessions: {
    input: z.object({ keys: z.array(threadId).max(1000) }),
    output: z.record(threadId, row.nullable()),
    keyTags: key => ["session:" + key],
  },
  pin: {
    input: z.object({ id: threadId, branch: branchName.nullable() }).strict(),
    output: z.boolean(),
  },
});
