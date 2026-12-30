#!/bin/sh
# Only for building the Windows installer on Linux without a working Wine.
# electron-builder calls "wine <installer>" once, to get the uninstaller out of it.
# It also ships a pure JavaScript way to do that (used on Macs); this calls that instead.
# Put this file on PATH under the name "wine".
exec node -e '
const { UninstallerReader } = require(process.cwd() + "/node_modules/app-builder-lib/out/targets/nsis/nsisUtil.js")
const file = process.argv[1]
UninstallerReader.exec(file, require("path").join(require("path").dirname(file), require("path").basename(file, "exe") + "__uninstaller.exe")).catch((e) => { console.error(e); process.exit(1) })
' "$1"
