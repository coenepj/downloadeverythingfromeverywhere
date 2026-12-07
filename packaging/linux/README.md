# Download Everything From Everywhere for Linux

The Debian package includes the app, Node.js, and Python. It runs on Debian 12 or newer and uses your default browser for the interface.

On ChromeOS, enable the Linux development environment. Open the matching `.deb` in Files, choose **Install with Linux**, and launch **Download Everything From Everywhere** from the app launcher. On Debian, install the package with `sudo apt install ./PACKAGE.deb`.

Use `amd64` for Intel or AMD x86-64 and `arm64` for ARM64. `dpkg --print-architecture` shows the architecture in the Linux Terminal.

Settings are separate from the Windows app. Add your own TMDB key in the app’s Settings to enable the full Movies and TV catalogs. The key is stored locally.

The app starts local services and opens a browser tab. Closing the tab leaves the services ready for the next launch. Run `download-everything-from-everywhere --stop` to stop them. If the browser does not open automatically, run `download-everything-from-everywhere --no-open` to get the local address.
