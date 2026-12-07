#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "$0")/../.." && pwd)
src=$root/packaging/linux
output=$(realpath "$1")
assets=$(realpath "$2")
architecture=$3
version=1.12.0-1
app_id=downloadeverythingfromeverywhere
node_version=24.22.3
python_version=3.12.16
case "$architecture" in
    amd64) node_arch=x64; python_arch=x86_64 ;;
    arm64) node_arch=arm64; python_arch=aarch64 ;;
    *) printf 'Expected amd64 or arm64.\n' >&2; exit 1 ;;
esac

temporary=$(mktemp -d /tmp/defe-deb.XXXXXXXX)
trap 'rm -rf -- "$temporary"' EXIT
package=$temporary/package
app=$package/opt/$app_id
doc=$package/usr/share/doc/$app_id
mkdir -p "$app/node" "$app/web" "$app/backend" "$doc" "$package/DEBIAN"

tar -xJf "$assets/node-v$node_version-linux-$node_arch.tar.xz" -C "$app/node" --strip-components=1 \
    "node-v$node_version-linux-$node_arch/bin/node" "node-v$node_version-linux-$node_arch/LICENSE"
tar -xzf "$assets/python-$python_version-$python_arch.tar.gz" -C "$app" --exclude='*/__pycache__'
mkdir -p "$temporary/build-python"
tar -xzf "$assets/python-$python_version-x86_64.tar.gz" -C "$temporary/build-python"
builder=$temporary/build-python/python/bin/python3
if ! "$builder" -m pip --version >/dev/null 2>&1; then
    "$builder" -m ensurepip --default-pip
fi
"$builder" -m pip --disable-pip-version-check install --no-compile --only-binary=:all: \
    --implementation cp --python-version 3.12 --abi cp312 \
    --platform "manylinux_2_36_$python_arch" --platform "manylinux_2_34_$python_arch" \
    --platform "manylinux_2_28_$python_arch" --platform "manylinux_2_17_$python_arch" \
    --platform "manylinux2014_$python_arch" \
    --target "$app/python/lib/python3.12/site-packages" -r "$src/requirements.txt"

tar -C "$root/frontend/dist/standalone" --exclude='*.map' -cf - . | tar -xf - -C "$app/web"
install -m 644 "$root/frontend/desktop-vinext.mjs" "$app/web/desktop-vinext.mjs"
tar -C "$root/backend" --exclude='__pycache__' -cf - api scrapers | tar -xf - -C "$app/backend"
for file in gateway.mjs catalog.mjs discover.mjs discover-data.json preferences.mjs tmdb-request.mjs artwork.mjs streams.mjs downloads.mjs browse.mjs; do
    install -m 644 "$root/desktop-server/$file" "$app/web/$file"
done
install -m 644 "$src/launcher.mjs" "$app/launcher.mjs"
install -Dm 755 "$src/download-everything-from-everywhere" "$package/usr/bin/download-everything-from-everywhere"
install -Dm 644 "$src/downloadeverythingfromeverywhere.desktop" "$package/usr/share/applications/$app_id.desktop"
install -Dm 644 "$root/frontend/public/icon-512.png" "$package/usr/share/icons/hicolor/512x512/apps/$app_id.png"
install -m 644 "$src/README.md" "$doc/README.md"
install -m 644 "$root/LICENSE" "$doc/copyright"
desktop-file-validate "$package/usr/share/applications/$app_id.desktop"

read -r installed_size _ < <(du -sk "$package")
cat > "$package/DEBIAN/control" <<EOF
Package: $app_id
Version: $version
Section: video
Priority: optional
Architecture: $architecture
Maintainer: Local package build <build@localhost>
Installed-Size: $installed_size
Depends: libc6 (>= 2.28), libstdc++6, libgcc-s1, libatomic1, ca-certificates, util-linux, xdg-utils
Description: Download Everything From Everywhere
 Browse movies, TV shows, and anime and open the local player in your browser.
EOF
file="download-everything-from-everywhere_${version}_${architecture}.deb"
dpkg-deb --root-owner-group --threads-max=2 -Zxz -z6 --build "$package" "$temporary/$file"
install -m 644 "$temporary/$file" "$output/$file"
