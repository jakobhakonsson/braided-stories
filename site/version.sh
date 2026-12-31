# Writes a version and the size of its installer into the page:  bash site/version.sh 0.22.3 106
set -euo pipefail
sed -i -E "s#download/v[0-9.]+/Braid-Setup-[0-9.]+\.exe#download/v$1/Braid-Setup-$1.exe#g; s#(data-version>)[0-9.]+<#\1$1<#g; s#[0-9]+ MB#$2 MB#g" "$(dirname "$0")/index.html"
