import { register } from "./sessions";
import type { BbPluginApi } from "@get-bb/plugin-sdk";

export default async function plugin(bb: BbPluginApi) {
  const settings = bb.settings.define({
    showBranch: {
      type: "boolean",
      label: "Show branch",
      description: "Show the branch saved for each thread.",
      default: true,
    },
    hideDefaultBranch: {
      type: "boolean",
      label: "Hide the default branch",
      description:
        "Leave the branch out when a thread sits on its repository's default branch, such as main.",
      default: false,
    },
    showPullRequest: {
      type: "boolean",
      label: "Show pull request",
      description:
        "Show the branch's GitHub pull request with its state, checks and review, in place of bb's own PR badge on that row.",
      default: true,
    },
  });
  register(bb, async () => (await settings.get()).showPullRequest);
  settings.onChange(() => bb.rpc.experimental_invalidateAll());
}
