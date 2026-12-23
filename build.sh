#!/usr/bin/env bash
#
# Reproducible build for the Abbreviation Helper .xpi.
#
#   ./build.sh            build using the version in manifest.json
#   ./build.sh --check    build, then run every test on the files in the package
#
# Two things this script exists to get right, both of which have broken
# installs before:
#
#   1. `update_url` must be present in manifest.json. Without it Zotero refuses
#      to install the plugin and reports "may be incompatible with this version
#      of Zotero", which points at the version fields and wastes your time.
#   2. Files must sit at the archive root — manifest.json at the top level, not
#      inside a directory.
#
set -euo pipefail
cd "$(dirname "$0")"

SRC="src"
# prefs.js is Zotero's default-preferences file and must sit in the archive
# root under exactly that name; the Settings pane's own files are settings.*
# precisely so they do not collide with it.
# The plugin's own scripts are listed in bootstrap.js, which loads them.
SCRIPTS=($(node -p "require('./test/load-plugin.js').scriptsOf('$SRC').join(' ')"))
FILES=(manifest.json install.rdf bootstrap.js prefs.js "${SCRIPTS[@]}"
       settings.xhtml settings.js settings.css
       icon32.png icon48.png icon96.png data/abbreviations.json data/glossary.json
       data/NOTICE.txt LICENSE)

VERSION=$(node -p "require('./$SRC/manifest.json').version")
OUT="abbreviation-helper-${VERSION}.xpi"

# ---- preflight -------------------------------------------------------------
node -e "
const m = require('./$SRC/manifest.json');
const z = m.applications && m.applications.zotero;
if (!z)            { console.error('FAIL: applications.zotero missing'); process.exit(1); }
if (!z.update_url) { console.error('FAIL: update_url missing - Zotero will refuse to install'); process.exit(1); }
if (!z.id)         { console.error('FAIL: id missing'); process.exit(1); }
if (!z.strict_max_version || z.strict_max_version === '*') {
  console.error('WARN: strict_max_version should name a tested version, e.g. 9.*');
}
console.log('manifest OK  ' + z.id + '  ' + m.version + '  Zotero ' + z.strict_min_version + '-' + z.strict_max_version);
"
for f in bootstrap.js settings.js "${SCRIPTS[@]}"; do node --check "$SRC/$f"; done
node -e "for (const f of ['abbreviations', 'glossary']) JSON.parse(require('fs').readFileSync('$SRC/data/' + f + '.json', 'utf8'))"
python3 -c "import xml.dom.minidom; xml.dom.minidom.parse('$SRC/install.rdf')"

# Every file comes from src/, except the licence, which stands at the top.
source_of() { [ "$1" = LICENSE ] && echo LICENSE || echo "$SRC/$1"; }
for f in "${FILES[@]}"; do
  [ -f "$(source_of "$f")" ] || { echo "FAIL: missing $(source_of "$f")"; exit 1; }
done

# ---- package ---------------------------------------------------------------
# Build to a temporary file and move into place, so a partially written
# archive is never left behind (and so this works on mounted filesystems
# that disallow in-place zip replacement).
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
# Normalise timestamps so identical content always produces an identical
# archive — otherwise the SHA-256 in update.json changes on every rebuild.
for f in "${FILES[@]}"; do mkdir -p "$TMP/pkg/$(dirname "$f")"; cp "$(source_of "$f")" "$TMP/pkg/$f"; done
find "$TMP/pkg" -exec touch -t 202001010000.00 {} +
( cd "$TMP/pkg" && zip -X -9 -q "$TMP/out.xpi" "${FILES[@]}" )
unzip -tq "$TMP/out.xpi" >/dev/null
# Exactly the files listed above, each the same as its source.
diff <(printf '%s\n' "${FILES[@]}" | sort) <(unzip -Z1 "$TMP/out.xpi" | sort) \
  || { echo "FAIL: the package does not hold the listed files"; exit 1; }
for f in "${FILES[@]}"; do
  unzip -p "$TMP/out.xpi" "$f" | cmp -s - "$(source_of "$f")" || { echo "FAIL: $f differs in the package"; exit 1; }
done
cp -f "$TMP/out.xpi" "$OUT"

HASH=$(sha256sum "$OUT" | cut -d' ' -f1)
echo "built $OUT  ($(stat -c%s "$OUT" 2>/dev/null || stat -f%z "$OUT") bytes)"
echo "sha256 $HASH"
echo
echo "Put this in update.json:"
echo "  \"update_hash\": \"sha256:$HASH\""

# ---- optional verification --------------------------------------------------
# The tests run on a copy of the repository whose src/ is the unpacked package,
# so they test what users install.
if [ "${1:-}" = "--check" ]; then
  echo
  mkdir "$TMP/repo"
  cp -r test eval docs README.md CHANGELOG.md LICENSE build.sh "$TMP/repo"
  unzip -q "$OUT" -d "$TMP/repo/$SRC"
  failed=0
  for t in test/test-*.js; do
    name=$(basename "$t" .js)
    if node "$TMP/repo/$t" >"$TMP/log" 2>&1; then
      printf '  %-18s PASS  (%s checks)\n' "$name" "$(grep -c '^PASS' "$TMP/log")"
    else
      printf '  %-18s FAIL\n' "$name"
      grep -v '^PASS' "$TMP/log" | sed 's/^/      /' | head -40
      failed=1
    fi
  done
  [ "$failed" = 0 ] || { echo; echo "FAIL: not every test passed"; exit 1; }
  echo
  echo "Accuracy is not checked here, since the paper texts are not in the repository:"
  echo "  node eval/benchmark/score.js test <folder with the texts>   (all 39 papers, or it fails)"
fi
