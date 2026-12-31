# Writes a version and the size of its installer into the page:  bash site/version.sh 0.22.3 106
# It also puts a mark after the name of each file the page uses, which changes when the file does. Browsers keep files
# for some minutes, and without the mark they would show a new page with the old style.
set -euo pipefail
cd "$(dirname "$0")"
sed -i -E "s#download/v[0-9.]+/Braid-Setup-[0-9.]+\.exe#download/v$1/Braid-Setup-$1.exe#g; s#(data-version>)[0-9.]+<#\1$1<#g; s#[0-9]+ MB#$2 MB#g" index.html
for file in *.css *.js *.svg pictures/*.webp; do
  mark=$(sha256sum "$file" | cut -c1-8)
  sed -i -E "s#\"$file(\?v=[0-9a-f]+)?\"#\"$file?v=$mark\"#" index.html
done
