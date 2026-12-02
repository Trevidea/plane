#!/usr/bin/env bash
set -euo pipefail

origin="${1:?Usage: bash test-upload-routing.sh <proxy-origin> [bucket]}"
bucket="${2:-uploads}"
for suffix in "" "/"; do
  # An empty unsigned POST cannot store a file. MinIO returns XML, not a redirect.
  reply="$(curl --silent --show-error --max-time 10 --request POST --data '' \
    --write-out $'\n%{http_code}' "${origin%/}/${bucket}${suffix}")"
  if [[ "${reply##*$'\n'}" != 400 || "$reply" != *'<Error>'* ]]; then
    printf 'FAIL: POST /%s%s returned HTTP %s instead of a storage error.\n' \
      "$bucket" "$suffix" "${reply##*$'\n'}" >&2
    exit 1
  fi
done
echo "PASS: Both bucket paths reach object storage without redirecting."
