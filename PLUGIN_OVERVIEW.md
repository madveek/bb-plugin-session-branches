## One branch per thread

Keep the branch name and GitHub pull request under each thread title in the BB sidebar. Threads in the same checkout can show different branches. Returning to the default branch keeps the previous feature branch and its merged PR visible.

## How it works

Session Branches uses local Git history and successful commands in each thread. Choose **Session branch** in the thread menu to correct a label or pin a branch. Choose **Detect automatically** to rebuild the association. Changing the label leaves your working files alone.

## Requirements

Use BB 0.52 or later with row metadata enabled and Git on the BB server machine. Historical GitHub PRs require an authenticated GitHub CLI and a github.com origin. The built-in GitHub PR Status plugin supplies extra check and review details when its PR matches the saved one.
