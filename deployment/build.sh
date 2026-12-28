#!/bin/bash
# The controller runs each phase in its own unprivileged unit.
set -euo pipefail
[[ $EUID != 0 && $2 =~ ^[0-9a-f]{40}$ && $3 =~ ^[0-9a-f]{40}$ ]]
export GIT_TERMINAL_PROMPT=0 CI=1
unset OM_CHMS_STORAGE_PATH
[[ $(node -p 'process.versions.node.split(".")[0]') == 24 ]]

case "$1" in
  prepare)
    git clone --quiet --no-tags --single-branch --branch main --no-checkout \
      https://github.com/Orthodox-Metrics-LLC/om-journey.git .
    git merge-base --is-ancestor "$3" "$2"
    git checkout --quiet --detach "$2"
    [[ $(git rev-parse HEAD) == "$2" && ! -e node_modules && ! -L node_modules ]]
    # Read the two manifests alone. No checkout hooks or scripts in the online step.
    deps=$(mktemp -d)
    trap 'rm -rf -- "$deps"' EXIT
    for manifest in package.json pnpm-lock.yaml; do
      [[ -f $manifest && ! -L $manifest ]]
      cp "$manifest" "$deps/"
    done
    (cd "$deps" && npm exec --yes --package=pnpm@10.34.3 -- pnpm install \
      --frozen-lockfile --ignore-scripts --ignore-pnpmfile --package-import-method=copy)
    mv "$deps/node_modules" .
    ;;
  verify)
    # PrivateNetwork provides a fresh loopback for the compiled HTTP checks.
    export npm_config_offline=true
    npm run typecheck
    npm test
    npm run build
    npm run test:deployment
    ;;
  *) exit 2 ;;
esac
