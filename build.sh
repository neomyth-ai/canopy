#!/bin/zsh
# Builds Canopy.app (universal: Apple Silicon arm64 + Intel x86_64) and Canopy-2.0.dmg
set -e
setopt null_glob
cd "$(dirname "$0")"

VER=${VER:-2.9.0}
TEST_BUILD=${TEST_BUILD:-0}
if [ "$TEST_BUILD" = "1" ]; then
  APP_DISPLAY_NAME="Canopy Test"
  BUNDLE_ID="app.canopy.browser.test"
  VER_LABEL="${VER}-test"
  APP="build/Canopy Test.app"
  DMG_OUT="build/Canopy-Test-${VER}.dmg"
  ZIP_OUT="build/Canopy-Test.app.zip"
  TEST_PLIST_KEY="  <key>CanopyIsTestBuild</key><true/>"
else
  APP_DISPLAY_NAME="Canopy"
  BUNDLE_ID="app.canopy.browser"
  VER_LABEL="${VER}"
  APP="build/Canopy.app"
  DMG_OUT="build/Canopy-${VER}.dmg"
  ZIP_OUT="build/Canopy.app.zip"
  TEST_PLIST_KEY=""
fi
STAGE="/tmp/canopy_build_stage_$$"

rm -rf "$APP" "$ZIP_OUT" build/dmg build/AppIcon.iconset "$STAGE"
if [ "$TEST_BUILD" = "1" ]; then
  rm -f build/Canopy-Test-*.dmg
else
  rm -f build/Canopy-[0-9]*.dmg
fi
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources" build "$STAGE/AppIcon.iconset" "$STAGE/dmg"
trap 'rm -rf "$STAGE"' EXIT

if [ ! -f build/icon_1024.png ]; then
  python3 tools/make_icon.py build/icon_1024.png
fi

FRAMEWORKS=(
  -framework Cocoa
  -framework Carbon
  -framework CoreServices
  -framework WebKit
  -framework QuickLookUI
  -framework QuickLookThumbnailing
  -framework UniformTypeIdentifiers
  -framework DiskArbitration
  -framework AVFoundation
  -framework PDFKit
  -framework ImageIO
  -framework IOKit
  -lsqlite3
)

echo "Compiling Canopy (arm64)..."
swiftc -O -target arm64-apple-macos13.0 mac/*.swift -o "$STAGE/canopy-arm64" "${FRAMEWORKS[@]}"

echo "Compiling Canopy (x86_64)..."
swiftc -O -target x86_64-apple-macos13.0 mac/*.swift -o "$STAGE/canopy-x86_64" "${FRAMEWORKS[@]}"

echo "Creating universal binary..."
lipo -create "$STAGE/canopy-arm64" "$STAGE/canopy-x86_64" -output "$APP/Contents/MacOS/Canopy"

rsync -a --exclude '.DS_Store' web/ "$APP/Contents/Resources/web/"

# Generate AppIcon.icns in fast /tmp stage
for s in 16 32 128 256 512; do
  sips -z $s $s build/icon_1024.png --out "$STAGE/AppIcon.iconset/icon_${s}x${s}.png" >/dev/null
  d=$((s*2))
  sips -z $d $d build/icon_1024.png --out "$STAGE/AppIcon.iconset/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$STAGE/AppIcon.iconset" -o "$APP/Contents/Resources/AppIcon.icns"

cat > "$APP/Contents/Info.plist" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>${APP_DISPLAY_NAME}</string>
  <key>CFBundleDisplayName</key><string>${APP_DISPLAY_NAME}</string>
  <key>CFBundleIdentifier</key><string>${BUNDLE_ID}</string>
  <key>CFBundleExecutable</key><string>Canopy</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${VER_LABEL}</string>
  <key>CFBundleVersion</key><string>${VER}</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>NSHighResolutionCapable</key><true/>
${TEST_PLIST_KEY}
  <key>LSApplicationCategoryType</key><string>public.app-category.productivity</string>
  <key>NSDesktopFolderUsageDescription</key><string>Canopy displays and organizes your Desktop folders on the spatial canvas.</string>
  <key>NSDocumentsFolderUsageDescription</key><string>Canopy displays and organizes your Documents folders on the spatial canvas.</string>
  <key>NSDownloadsFolderUsageDescription</key><string>Canopy displays and organizes your Downloads folders on the spatial canvas.</string>
  <key>NSRemovableVolumesUsageDescription</key><string>Canopy indexes and manages your external hard drives and SD cards on the spatial canvas, even when unplugged.</string>
  <key>NSNetworkVolumesUsageDescription</key><string>Canopy displays and manages your mounted cloud and network storage volumes.</string>
  <key>NSAppleEventsUsageDescription</key><string>Canopy integrates with macOS Finder for safe Trash recycling, Put Back undo recovery, and revealing selected files.</string>
  <key>NSHumanReadableCopyright</key><string>Created by NeoMyth.ai — Canopy Spatial File Workspace</string>
</dict>
</plist>
PL

codesign --force --deep -s - "$APP"

# Package OTA Auto-Updater ZIP archive (Canopy.app.zip) for 1-click in-app GitHub updates
ditto -c -k --sequesterRsrc --keepParent "$APP" "$ZIP_OUT"

cp -R "$APP" "$STAGE/dmg/"
ln -s /Applications "$STAGE/dmg/Applications"
cp "READ ME FIRST.txt" "$STAGE/dmg/"
hdiutil create -volname "$APP_DISPLAY_NAME" -srcfolder "$STAGE/dmg" -ov -format UDZO "$DMG_OUT" >/dev/null

echo "Built $APP, $DMG_OUT, and $ZIP_OUT"
