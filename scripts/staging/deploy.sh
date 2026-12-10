#!/usr/bin/env bash
# Run as the staging service account. The first release is installed through BT Panel.
set -euo pipefail

base=/srv/voltaku
repo=https://github.com/ArcAmberTeam/Voltaku.git
runs=https://api.github.com/repos/ArcAmberTeam/Voltaku/actions/workflows/staging.yml/runs
export PATH=/usr/local/bin:/usr/bin:/bin
umask 027

exec 9>"$base/deploy.lock"
flock -n 9 || exit 0
previous=$(readlink -e "$base/current")
test -s "$base/shared/config.json"
head_sha=$(git ls-remote --exit-code "$repo" refs/heads/develop | cut -f1)
[[ $head_sha =~ ^[a-f0-9]{40}$ ]]
release="$base/releases/$head_sha"
[[ $previous != "$release" ]] || exit 0

# Accept only a successful run for this exact protected branch head in the upstream repo.
eligible=$(curl -fsSL --retry 2 --max-time 30 "$runs?branch=develop&head_sha=$head_sha&status=success&per_page=10" |
  jq --arg sha "$head_sha" 'any(.workflow_runs[]; .head_sha == $sha and .head_branch == "develop" and
    .head_repository.full_name == "ArcAmberTeam/Voltaku" and (.event == "push" or .event == "workflow_dispatch"))')
[[ $eligible == true ]] || exit 0

if [[ ! -f $release/.staging-built ]]; then
  # Dependencies and NodeBB assets can contain absolute symlinks. Build at the final path.
  rm -rf -- "$release"
  mkdir -p "$release"
  git -C "$release" init --quiet
  git -C "$release" fetch --quiet --depth=1 "$repo" refs/heads/develop
  [[ $(git -C "$release" rev-parse FETCH_HEAD) == "$head_sha" ]] || exit 0
  git -C "$release" checkout --quiet --detach FETCH_HEAD
  rm -rf -- "$release/runtime" "$release/forum/public/uploads"
  ln -s "$base/shared/runtime" "$release/runtime"
  ln -s "$base/shared/uploads" "$release/forum/public/uploads"
  ln -s "$base/shared/config.json" "$release/forum/config.json"
  (
    cd "$release/forum"
    npm ci --omit=dev --no-audit --no-fund
    node nodebb build
  )
  touch "$release/.staging-built"
fi

switch_release() {
  ln -sfn -- "$1" "$base/current.next" || return 1
  mv -Tf -- "$base/current.next" "$base/current" || return 1
  sudo -n /usr/bin/systemctl restart voltaku-staging.service
}

# A newer push can arrive during the build. Let the next timer run pick it up.
[[ $(git ls-remote --exit-code "$repo" refs/heads/develop | cut -f1) == "$head_sha" ]] || exit 0
healthy() {
  for ((attempt=0; attempt<30; attempt++)); do
    if curl -fsS --max-time 3 http://127.0.0.1:4567/api/maker/health 2>/dev/null |
      jq -e '.service == "maker-community"' >/dev/null; then return 0; fi
    sleep 2
  done
  return 1
}
if switch_release "$release" && healthy; then
  echo "Deployed $head_sha"
else
  echo "Failed to start $head_sha, restoring $previous" >&2
  switch_release "$previous"
  healthy
  exit 1
fi
