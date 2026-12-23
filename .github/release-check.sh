#!/usr/bin/env bash
# Checks that a version can be released from this checkout, and prints its
# section of CHANGELOG.md: .github/release-check.sh 2.1.0
set -euo pipefail
cd "$(dirname "$0")/.."

die() { echo "$1" >&2; exit 1; }
version=${1:-}

[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "\"$version\" is not a version like 2.1.0"
[ "${GITHUB_REF:-refs/heads/main}" = refs/heads/main ] || die "Releases are made from main only"

for file in api-rs/Cargo.toml api-rs/Cargo.lock web/package.json web/package-lock.json; do
  case $file in
    *.toml) found=$(sed -n 's/^version = "\(.*\)"/\1/p' "$file" | head -n 1) ;;
    *.lock) found=$(sed -n '/^name = "rackpath"$/{n;s/^version = "\(.*\)"/\1/p}' "$file") ;;
    *) found=$(jq -r .version "$file") ;;
  esac
  [ "$found" = "$version" ] || die "$file says version $found, not $version"
done

newest=$(git tag --list 'v[0-9]*' | sed 's/^v//' | sort -V | tail -n 1)
if [ -n "$newest" ]; then
  [ "$newest" != "$version" ] || die "Version $version is already released"
  [ "$(printf '%s\n' "$newest" "$version" | sort -V | tail -n 1)" = "$version" ] ||
    die "Version $version is older than $newest, which is already released"
fi

notes=$(awk -v head="## $version" '$0 == head { on = 1; next } /^## / { on = 0 } on' CHANGELOG.md | sed '/./,$!d')
[ -n "$notes" ] || die "CHANGELOG.md has no section \"## $version\""
printf '%s\n' "$notes"
