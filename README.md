# Session Branches

Keep a Git branch and GitHub pull request under each BB thread, even when several threads share one checkout. Switching back to the default branch keeps the last feature branch and its PR visible.

## Install

Requires BB 0.52.0 or later with Plugin SDK 0.6.255 or later and Git on the BB server machine. For historical pull requests, install [GitHub CLI](https://cli.github.com/) and sign in to github.com with access to the repository.

```sh
bb plugin install "git:https://github.com/madveek/bb-plugin-session-branches.git@~1.0.0"
bb thread-list prefs set showRowMetadata true
```

If you use Branch Badges, disable it to avoid duplicate rows. Run `bb plugin update session-branches` to pick up compatible 1.0.x releases.

## Use

- Open a thread's **⋯ → Session branch** menu to pin a local or recent branch. **Detect automatically** clears the pin and rebuilds the association.
- Automatic mode reads the Git reflog at thread creation and successful Git commands reported by BB. A new thread can use a snapshot of HEAD. A successful switch or commit can change that thread's label. Returning to the default branch preserves the previous feature branch.
- The menu lists up to 30 branches plus the saved one. A missing reflog, commands outside BB, providers that omit command results or an incomplete history may require a manual pin. Initial recovery reads up to 300 recently completed items and 500 checkout movements.
- A label never checks out a branch. All threads sharing a checkout still edit the same files.
- In plugin settings, toggle **Show branch**, **Hide the default branch** or **Show pull request**. The built-in GitHub PR Status badge is hidden on matching rows using BB's sidebar markup, which may change between releases.

## Privacy and scope

The plugin runs locally on the BB server. It reads completed command events and Git metadata for local checkouts. Its private BB storage holds the thread association, event cursor and PR metadata. It does not store transcripts. Removing the plugin deletes its storage. Disabling it preserves the data.

With PRs enabled, it uses `gh` to read up to 100 recent PRs per github.com origin, excluding forks. It refreshes known PRs by number and keeps the last result when GitHub is unavailable. Merged PRs are retained. The built-in GitHub PR Status plugin supplies matching check and review details. No extra token is required.

## Develop

Use Node.js 22.19+ and the BB CLI. The Plugin SDK is a runtime dependency because BB omits development dependencies on Git installs.

```sh
npm ci --ignore-scripts
bb plugin types --check
npm run typecheck
npm test
bb plugin build .
bb plugin install .
```

After changes, rebuild and run `bb plugin reload session-branches`. A path install follows the local directory. Use the Git installation above for versioned updates.

## Credits

Derived from [Branch Badges v1.1.1](https://github.com/alexkli/bb-plugin-branch-badges/tree/v1.1.1) by Alexander Klimetschek. Session binding, history recovery and pinning by madveek. Distributed under the [MIT license](LICENSE).
