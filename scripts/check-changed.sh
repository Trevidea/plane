#!/usr/bin/env bash
set -euo pipefail

target="${1:-}"
if [[ $# -lt 2 || $# -gt 3 || ( "$target" != web && "$target" != api ) ]]; then
  echo "Usage: bash scripts/check-changed.sh <web|api> <base-ref> [head-ref]" >&2
  exit 2
fi

cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
base="$2"
head="$(git rev-parse --verify --end-of-options "${3:-HEAD}^{commit}")"
if [[ "$head" != "$(git rev-parse HEAD)" ]]; then
  echo "Check out the head commit before running this check." >&2
  exit 2
fi
if [[ "$base" == 0000000000000000000000000000000000000000 ]]; then
  # The first push to a branch has no previous tip.
  base="$(git rev-parse --verify "$head^" 2>/dev/null || git hash-object -t tree /dev/null)"
else
  base="$(git rev-parse --verify --end-of-options "$base^{commit}")"
fi

git diff --name-only --diff-filter=ACMR -z "$base" "$head" -- apps packages .github/workflows | (
  mapfile -d '' -t changed
  result=0

  if [[ "$target" == api ]]; then
    files=()
    for file in "${changed[@]}"; do
      if [[ "$file" == apps/api/*.py && -f "$file" && ! -L "$file" ]]; then
        files+=("$file")
      fi
    done
    if ((${#files[@]})); then
      ruff check --no-fix --force-exclude -- "${files[@]}" || result=1
      ruff format --check --force-exclude -- "${files[@]}" || result=1
    else
      echo "No changed Python files."
    fi
    exit "$result"
  fi

  workflows=()
  for file in "${changed[@]}"; do
    if [[ -f "$file" && ! -L "$file" && ( "$file" == .github/workflows/*.yml || "$file" == .github/workflows/*.yaml ) ]]; then
      workflows+=("./$file")
    fi
  done
  if ((${#workflows[@]})); then
    pnpm exec prettier --check -- "${workflows[@]}" || result=1
  fi

  checked=0
  for workspace in apps/* packages/*; do
    [[ "$workspace" != apps/api && -f "$workspace/package.json" ]] || continue
    lint=()
    format=()
    for file in "${changed[@]}"; do
      [[ "$file" == "$workspace/"* && -f "$file" && ! -L "$file" ]] || continue
      relative="./${file#"$workspace/"}"
      case "$file" in
        *.js|*.jsx|*.cjs|*.mjs|*.ts|*.tsx|*.cts|*.mts) lint+=("$relative"); format+=("$relative") ;;
        *.md|*.json|*.css|*.scss) format+=("$relative") ;;
      esac
    done
    if ((${#lint[@]})) && [[ -f "$workspace/.eslintrc.js" || -f "$workspace/.eslintrc.cjs" ]]; then
      checked=1
      pnpm --dir "$workspace" exec eslint -- "${lint[@]}" || result=1
    fi
    if ((${#format[@]})); then
      checked=1
      pnpm --dir "$workspace" exec prettier --check -- "${format[@]}" || result=1
    fi
  done
  if ((checked == 0 && ${#workflows[@]} == 0)); then
    echo "No changed frontend or workflow files."
  fi
  exit "$result"
)
