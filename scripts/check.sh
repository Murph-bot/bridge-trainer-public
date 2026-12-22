#!/usr/bin/env bash
cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 2

failed=()
step() {
  local name=$1
  shift
  echo "==> $name"
  "$@" || failed+=("$name")
}

if [ ! -d node_modules ]; then
  echo "==> install"
  npm ci --no-audit --no-fund || exit 1
fi

step "typecheck" npm run typecheck
step "test" npm test
step "build" npm run build

if [ "${#failed[@]}" -gt 0 ]; then
  printf 'FAILED: %s\n' "${failed[@]}"
  exit 1
fi
echo "All checks passed"
