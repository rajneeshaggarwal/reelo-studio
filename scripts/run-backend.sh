#!/usr/bin/env bash
# Starts the Reelo backend. Uses JAVA_HOME / java / mvn from PATH, or a standalone
# toolchain under ~/Documents/Tools (override the directory with REELO_TOOLS).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TOOLS="${REELO_TOOLS:-$HOME/Documents/Tools}"

if [[ -z "${JAVA_HOME:-}" ]]; then
  for candidate in "$TOOLS"/jdk-*/Contents/Home; do
    if [[ -x "$candidate/bin/java" ]]; then export JAVA_HOME="$candidate"; break; fi
  done
fi

if [[ -z "${JAVA_HOME:-}" || ! -x "$JAVA_HOME/bin/java" ]]; then
  echo "Java 21 was not found. Expected a JDK under $TOOLS or JAVA_HOME set." >&2
  exit 1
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

cd "$ROOT/backend"
echo "Reelo backend: http://localhost:8080  (first visit the UI at http://localhost:5173 to create the administrator)"
exec "$MVN" "${MVN_ARGS[@]}" spring-boot:run
