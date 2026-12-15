#!/bin/sh
set -e
# echo a string, handling different types
safe_echo() {
    # $1 = value
    if [ -z "$1" ]; then
        printf 'null'
    else
        encoded_value="$(jq -cn --arg value "$1" '$value')"
        printf '%s' "$encoded_value"
    fi
}

#  handle boolean
bool() {
    # $1 = value
    case "$1" in
        true | TRUE | yes | t | True)
            printf 'true' ;;
        false | FALSE | no | n | False)
            printf 'false' ;;
        *)
            printf 'Err: Unknown boolean value "%s"\n' "$1" >&2
            exit 1 ;;
    esac
}

# handle array values: JSON-encoded or a comma-separated list
array() {
    # $1 = value
    # $2 = arraytype
    if [ -z "$1" ]; then
        printf '[]'
    else
        # A full JSON array (e.g. '[{"label":"a","url":"b"}]') is used as-is,
        # which allows arrays of objects.
        case "$(printf '%s' "$1" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')" in
            \[*\])
                if ! printf '%s' "$1" | jq -e . >/dev/null 2>&1; then
                    printf 'Err: Invalid JSON array: %s\n' "$1" >&2
                    exit 1
                fi
                printf '%s' "$1"
                ;;
            *)
                case "$2" in
                    string)
                        # Split on commas, trim each element, and drop empty elements, like parseArrayEnv() in vite.config.js.
                        encoded_value="$(jq -cn --arg value "$1" '$value | split(",") | map(gsub("^\\s+|\\s+$";"")) | map(select(length > 0))')"
                        printf '%s' "$encoded_value"
                        ;;
                    *)
                        printf '[%s]' "$1"
                        ;;
                esac
                ;;
        esac
    fi
}

# handle object values
object() {
    # $1 = value
    if [ -z "$1" ]; then
        printf 'null'
    else
        printf '%s' "$1"
    fi
}

STAC_PATH_PREFIX=$(printf '%s' "${SB_pathPrefix:-/}" | sed -e 's|^/*|/|' -e 's|/*$|/|')

# Allow only URL path-safe characters so values cannot break the Caddyfile/sed.
if ! printf '%s' "$STAC_PATH_PREFIX" | grep -Eq '^[A-Za-z0-9/_.~-]+$'; then
    echo "Err: SB_pathPrefix contains unsupported characters: ${SB_pathPrefix}" >&2
    exit 1
fi

export SB_pathPrefix="$STAC_PATH_PREFIX"
export STAC_PATH_PREFIX

PORT="${PORT:-8080}"
if ! printf '%s' "$PORT" | grep -Eq '^[1-9][0-9]{0,4}$' || [ "$PORT" -gt 65535 ]; then
    echo "Err: PORT must be an integer between 1 and 65535: ${PORT}" >&2
    exit 1
fi
export PORT

# Redirect the bare prefix to the prefix with trailing slash (e.g. /browser -> /browser/), keeping the query string.
# Caddy substitutes STAC_PATH_PREFIX and STAC_PREFIX_REDIRECT into the Caddyfile at startup.
barePrefix=$(printf '%s' "$STAC_PATH_PREFIX" | sed 's|/*$||')
if [ -n "$barePrefix" ] && [ "$barePrefix" != "/" ]; then
    STAC_PREFIX_REDIRECT="redir ${barePrefix} ${STAC_PATH_PREFIX}{?query} 301"
else
    STAC_PREFIX_REDIRECT=""
fi
export STAC_PREFIX_REDIRECT

html_dir=/usr/share/stac-browser

# Point the <base> tag (emitted by SB_RUNTIME builds) at the path prefix so
# relative asset URLs resolve against it (Vite builds with base "./").
# The tag's href must be REPLACED (not skipped) when the tag exists — it is
# baked with the build-time prefix and needs to follow SB_pathPrefix.
# Updating in place keeps this idempotent across container restarts.
index_html="$html_dir/index.html"
if [ -f "$index_html" ] && grep -q 'id="stac-browser-base"' "$index_html"; then
    sed -i "s|<base [^>]*id=\"stac-browser-base\"[^>]*>|<base href=\"${STAC_PATH_PREFIX}\" id=\"stac-browser-base\">|" "$index_html"
elif [ "$STAC_PATH_PREFIX" != "/" ]; then
    echo "Warn: SB_pathPrefix is set, but index.html contains no stac-browser-base tag (image built with SB_RUNTIME=false?). The path prefix must be set at build time instead." >&2
fi

config_schema=$(cat /etc/stac-browser/config.schema.json)
runtime_config_tmp="$html_dir/runtime-config.js.tmp"
runtime_config="$html_dir/runtime-config.js"

# Resolve a JSON Schema "type" keyword to a single type name. The keyword may be
# a string ("array") or an array of strings (["array", "null"]); take the first.
schema_type() {
    # $1 = jq path expression pointing at the "type" keyword
    printf '%s\n' "$config_schema" | jq -r "$1 | if type == \"array\" then .[0] else . end"
}

# Iterate over environment variables with "SB_" prefix.
# SB_CONFIG and SB_RUNTIME are build-time only and must not
# end up in the runtime config.
env -0 | tr '\0' '\n' | cut -f1 -d= | grep "^SB_" | grep -v -e "^SB_CONFIG$" -e "^SB_RUNTIME$" | {
    echo "window.STAC_BROWSER_CONFIG = {"
    while IFS='=' read -r name; do
        # Strip the prefix
        argname="${name#SB_}"
        # Read the variable's value
        value="$(printenv "$name")"

        # Get the argument type from the schema
        argtype="$(schema_type ".properties.\"$argname\".type")"
        arraytype="$(schema_type ".properties.\"$argname\".items.type")"

        # Encode key/value
        printf '  %s: ' "$argname"
        case "$argtype" in
            string)
                safe_echo "$value"
                ;;
            boolean)
                bool "$value"
                ;;
            integer | number | object)
                object "$value"
                ;;
            array)
                array "$value" "$arraytype"
                ;;
            *)
                safe_echo "$value"
                ;;
        esac
        echo ","
    done
    echo "}"
} > "$runtime_config_tmp"
mv -f "$runtime_config_tmp" "$runtime_config"

# Start the server (CMD of the Dockerfile)
exec "$@"
