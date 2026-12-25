#!/usr/bin/env bash
# Moves the current commit of `dev` to `main`, without what only development needs.
# With --dry nothing is pushed, and the release stays in the directory that is printed.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
root=$PWD

DEV_ONLY=(
  .github/workflows/ci.yml
  .release
  CONTRIBUTING.md
  biome.json
  scripts/inspect.ts
  scripts/release.sh
  scripts/update-timings.ts
  tests
)
DEV_SCRIPTS='["lint","format","test:watch","data:inspect","data:timings","release"]'
dry=${1:-}

if [ -n "$(git status --porcelain)" ]; then
  echo 'Commit your changes first.' >&2
  exit 1
fi
git fetch --quiet origin main

# The scheduled update commits to `main`. Whatever it changed since the last release is newer.
last=$(git log -1 --format=%H origin/main -- .release)
last=${last:-$(git merge-base HEAD origin/main)}
mapfile -t data < <(git diff --name-only --diff-filter=d "$last" origin/main -- public/data)
if [ ${#data[@]} -gt 0 ]; then
  git checkout --quiet origin/main -- "${data[@]}"
  if ! git diff --cached --quiet; then
    git commit --quiet -m 'Take over the data from main'
    echo 'Took over newer data from main. Test and push it, then run this again.'
    exit 1
  fi
fi

source=$(git rev-parse HEAD)
since=$(git show origin/main:.release 2> /dev/null || git merge-base HEAD origin/main)
if [ "$dry" != --dry ]; then
  git fetch --quiet origin dev
  if ! git merge-base --is-ancestor "$source" FETCH_HEAD; then
    echo 'Push this commit to dev first: the update on main fetches the tests from there.' >&2
    exit 1
  fi
fi

release=$(mktemp -d)
git worktree add --quiet --detach "$release" origin/main
cd "$release"
git rm -rq .
git checkout --quiet "$source" -- .
git rm -rqf --ignore-unmatch "${DEV_ONLY[@]}"
DEV_SCRIPTS="$DEV_SCRIPTS" node -e '
  const fs = require("fs");
  const p = JSON.parse(fs.readFileSync("package.json", "utf8"));
  for (const name of JSON.parse(process.env.DEV_SCRIPTS)) delete p.scripts[name];
  fs.writeFileSync("package.json", `${JSON.stringify(p, null, 2)}\n`);
'
echo "$source" > .release
git add -A

if [ "$dry" = --dry ]; then
  git ls-files
  echo "Not committed. Remove it with: git worktree remove --force $release"
  exit
fi
git commit --quiet -m "Release ${source:0:7}" -m "$(git log --reverse --format='- %s' "$since..$source")" \
  -m "$(git log -1 --format='%(trailers)' "$source")"
git push origin HEAD:main
cd "$root"
git worktree remove --force "$release"
