#!/usr/bin/env bash
# Runs backend unit/integration tests and the frontend type-check + production build.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TOOLS="${REELO_TOOLS:-$HOME/Documents/Tools}"

if [[ -z "${JAVA_HOME:-}" ]]; then
  for candidate in "$TOOLS"/jdk-*/Contents/Home; do
    if [[ -x "$candidate/bin/java" ]]; then export JAVA_HOME="$candidate"; break; fi
  done
fi
if [[ -n "${JAVA_HOME:-}" && -x "$JAVA_HOME/bin/java" ]]; then
  export PATH="$JAVA_HOME/bin:$PATH"
elif ! command -v java >/dev/null 2>&1; then
  echo "Java was not found. Install JDK 17+ or set JAVA_HOME." >&2
  exit 1
fi

MVN="$TOOLS/apache-maven-3.9.11/bin/mvn"
if [[ ! -x "$MVN" ]]; then
  MVN="$(command -v mvn || true)"
fi
if [[ -z "$MVN" || ! -x "$MVN" ]]; then
  echo "Maven 3.9+ was not found on PATH or under $TOOLS." >&2
  exit 1
fi
MVN_ARGS=()
if [[ -d "$TOOLS/m2" ]]; then
  MVN_ARGS+=("-Dmaven.repo.local=$TOOLS/m2")
fi

echo "== Backend tests =="
cd "$ROOT/backend"
"$MVN" "${MVN_ARGS[@]}" clean test

echo
echo "== Frontend type-check and build =="
cd "$ROOT/frontend"
[[ -d node_modules ]] || npm install --no-audit --no-fund
npm run build
