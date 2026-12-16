#!/usr/bin/env bash
#
# Runs Docker image tests.
#
# Usage:
#   bash tests/docker/run-tests.sh

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=tests/docker/common.sh
source "$SCRIPT_DIR/common.sh"

containers=()
cleanup() {
  if [[ ${#containers[@]} -gt 0 ]]; then
    local id
    for id in "${containers[@]}"; do
      docker rm --force "$id" > /dev/null 2>&1 || true
    done
  fi
}
trap cleanup EXIT

echo "── Building Docker image ──"
build_image "$DOCKER_IMAGE"
echo "✓ Docker build passed"

echo "── Testing runtime configuration ──"
allowed_domains="example.com,quote's.test,back\\slash.test"
catalog_title=$'Earth\'s \\ catalog\nSecond line'
path_prefix="/browser/"
footer_links='[{"label":"Docs","url":"https://example.com/docs"}]'
container_id="$(
  docker run --detach --rm \
    --env "SB_allowedDomains=$allowed_domains" \
    --env "SB_catalogTitle=$catalog_title" \
    --env "SB_pathPrefix=$path_prefix" \
    --env "SB_footerLinks=$footer_links" \
    "$DOCKER_IMAGE"
)"
containers+=("$container_id")

runtime_config=""
for _ in $(seq 1 50); do
  # Image ships an empty stub (`window.STAC_BROWSER_CONFIG = {};`); wait for the
  # entrypoint to replace it. pathPrefix is always written by the entrypoint.
  if runtime_config="$(docker exec "$container_id" cat /usr/share/stac-browser/runtime-config.js 2>/dev/null)" \
    && [[ "$runtime_config" == *'pathPrefix:'* ]]; then
    break
  fi
  sleep 0.1
done
if [[ "$runtime_config" != *'pathPrefix:'* ]]; then
  echo "Runtime config was not generated in time" >&2
  exit 1
fi

RUNTIME_CONFIG="$runtime_config" PATH_PREFIX="$path_prefix" node <<'NODE'
const assert = require("node:assert/strict");

global.window = {};
eval(process.env.RUNTIME_CONFIG);

assert.deepEqual(window.STAC_BROWSER_CONFIG.allowedDomains, [
  "example.com",
  "quote's.test",
  "back\\slash.test",
]);
assert.equal(
  window.STAC_BROWSER_CONFIG.catalogTitle,
  "Earth's \\ catalog\nSecond line",
);
assert.equal(window.STAC_BROWSER_CONFIG.pathPrefix, process.env.PATH_PREFIX);
assert.deepEqual(window.STAC_BROWSER_CONFIG.footerLinks, [
  { label: "Docs", url: "https://example.com/docs" },
]);
NODE

base_href="$(
  docker exec "$container_id" \
    sed -n 's/.*<base href="\([^"]*\)" id="stac-browser-base">.*/\1/p' /usr/share/stac-browser/index.html
)"
if [[ "$base_href" != "$path_prefix" ]]; then
  echo "Expected <base href=\"$path_prefix\">, got: $base_href" >&2
  exit 1
fi

echo "✓ Runtime configuration passed"

echo "── Testing HTTP responses ──"
# Prints "<status> <Location header>" for a request from within the container
request() {
  local cid="$1"
  local port="$2"
  local path="$3"
  docker exec "$cid" \
    curl --silent --output /dev/null --write-out '%{http_code} %header{location}' "http://localhost:${port}${path}"
}
assert_response() {
  local cid="$1"
  local port="$2"
  local path="$3"
  local expected="$4"
  local actual
  actual="$(request "$cid" "$port" "$path")"
  if [[ "$actual" != "$expected" ]]; then
    echo "Expected '$expected' for $path on port $port, got: '$actual'" >&2
    exit 1
  fi
}
wait_for_server() {
  local cid="$1"
  local port="$2"
  local path="$3"
  for _ in $(seq 1 50); do
    if [[ "$(request "$cid" "$port" "$path")" == "200 "* ]]; then
      return 0
    fi
    sleep 0.1
  done
  echo "Server did not become ready at http://localhost:${port}${path} in time" >&2
  exit 1
}
assert_encoding() {
  local cid="$1"
  local port="$2"
  local path="$3"
  local encoding="$4"
  local actual
  actual="$(
    docker exec "$cid" \
      curl --silent --output /dev/null -H "Accept-Encoding: $encoding" --write-out '%header{content-encoding}' "http://localhost:${port}${path}"
  )"
  if [[ "$actual" != "$encoding" ]]; then
    echo "Expected Content-Encoding '$encoding' for $path on port $port, got: '$actual'" >&2
    exit 1
  fi
}

wait_for_server "$container_id" 8080 "$path_prefix"

bare_prefix="${path_prefix%/}"
assert_response "$container_id" 8080 "$path_prefix" "200 "
assert_response "$container_id" 8080 "${path_prefix}runtime-config.js" "200 "
# Single-page application routes are served by index.html
assert_response "$container_id" 8080 "${path_prefix}collections/example" "200 "
# The bare prefix redirects to the prefix with trailing slash, keeping the query string
assert_response "$container_id" 8080 "$bare_prefix" "301 $path_prefix"
assert_response "$container_id" 8080 "${bare_prefix}?a=1&b=2" "301 ${path_prefix}?a=1&b=2"
# Nothing is served outside of the prefix
assert_response "$container_id" 8080 "/" "404 "
assert_response "$container_id" 8080 "/other" "404 "

assert_encoding "$container_id" 8080 "$path_prefix" "gzip"
assert_encoding "$container_id" 8080 "$path_prefix" "zstd"

spa_page="$(docker exec "$container_id" curl --silent "http://localhost:8080${path_prefix}collections/example")"
if [[ "$spa_page" != *'id="stac-browser-base"'* ]]; then
  echo "Expected index.html for a single-page application route" >&2
  exit 1
fi

echo "✓ HTTP responses passed"

echo "── Testing root path, custom port, and arbitrary UID ──"
root_container_id="$(
  docker run --detach --rm \
    --user 12345:0 \
    --env "PORT=9090" \
    "$DOCKER_IMAGE"
)"
containers+=("$root_container_id")

wait_for_server "$root_container_id" 9090 "/"

root_runtime_config="$(docker exec "$root_container_id" cat /usr/share/stac-browser/runtime-config.js)"
if [[ "$root_runtime_config" != *'pathPrefix: "/"'* ]]; then
  echo "Expected pathPrefix: \"/\" in runtime-config.js, got:" >&2
  echo "$root_runtime_config" >&2
  exit 1
fi

root_base_href="$(
  docker exec "$root_container_id" \
    sed -n 's/.*<base href="\([^"]*\)" id="stac-browser-base">.*/\1/p' /usr/share/stac-browser/index.html
)"
if [[ "$root_base_href" != "/" ]]; then
  echo "Expected <base href=\"/\">, got: $root_base_href" >&2
  exit 1
fi

assert_response "$root_container_id" 9090 "/" "200 "
assert_response "$root_container_id" 9090 "/runtime-config.js" "200 "
assert_response "$root_container_id" 9090 "/collections/example" "200 "
assert_encoding "$root_container_id" 9090 "/" "gzip"

root_spa_page="$(docker exec "$root_container_id" curl --silent "http://localhost:9090/collections/example")"
if [[ "$root_spa_page" != *'id="stac-browser-base"'* ]]; then
  echo "Expected index.html for a root single-page application route" >&2
  exit 1
fi

echo "✓ Root path, custom port, and arbitrary UID passed"

echo "── Testing invalid startup configuration ──"
assert_invalid_startup() {
  local description="$1"
  shift
  if docker run --rm "$@" "$DOCKER_IMAGE" true > /dev/null 2>&1; then
    echo "Expected startup to fail for $description" >&2
    exit 1
  fi
}

assert_invalid_startup "invalid SB_pathPrefix" --env "SB_pathPrefix=/bad;prefix"
assert_invalid_startup "non-numeric PORT" --env "PORT=notaport"
assert_invalid_startup "out-of-range PORT" --env "PORT=70000"
assert_invalid_startup "invalid boolean option" --env "SB_allowExternalAccess=maybe"

echo "✓ Invalid startup configuration passed"
