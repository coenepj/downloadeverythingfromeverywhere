# Build and run from source

The frontend build uses Node.js 24 and npm. The backend uses Python 3.12. Run these from the repository root with a clean checkout.

```sh
npm ci --prefix frontend
npm run build --prefix frontend
```

Create a Python environment and install the backend dependencies.

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install -r backend/api/requirements.txt
```

On Windows, run `py -3.12 -m venv .venv` and `.\.venv\Scripts\python.exe -m pip install -r backend/api/requirements.txt` from PowerShell.

Start the local development services from the repository root, then open `http://127.0.0.1:38080`.

```sh
node scripts/run-local.mjs
```

Press Ctrl+C to stop the services. Development settings are stored in `.data`. Add a TMDB credential through the app Settings screen if you want full catalog browsing.

## Build the browser HTML file

With the frontend dependencies installed, run this from the repository root. Open the generated `.build/Download-Everything-From-Everywhere.html` in Chrome or Edge.

```sh
node packaging/browser/build.mjs
```

The generated file bundles the interface, shared styles, and Discover catalog. The browser contacts public metadata APIs and video hosts directly. Settings and any TMDB credential are stored by the browser for that file.

## Package for Windows

Build the frontend first. On Windows, prepare a clean Windows x64 Node distribution, a dedicated Python 3.12 runtime with `backend/api/requirements.txt` installed, and an extracted [Microsoft.Web.WebView2 SDK package](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4370.26). The Python runtime directory must contain `python.exe`, its standard library, and the installed dependencies. Use a dedicated runtime directory because the packager includes its contents.

From the repository root in PowerShell, point the three parameters at those runtime folders.

```powershell
& .\packaging\windows\build.ps1 -NodeRuntime .\.runtime\node -PythonRuntime .\.runtime\python -WebView2Sdk .\.runtime\webview2
```

The Windows .NET Framework compiler creates the x64 EXE under `.build`. Running it requires the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).

## Package for Debian and ChromeOS

Build the frontend first on an x86-64 Debian system. The package script uses Bash, `tar`, `xz`, `dpkg-deb`, and `desktop-file-validate` from the `desktop-file-utils` package. Download the verified runtime archives into `.runtime` and keep the Node filenames unchanged. Rename the Python archives as shown below.

| Runtime archive in `.runtime` | Source |
| --- | --- |
| `node-v24.22.3-linux-x64.tar.xz` | [Node.js Linux x64 release](https://nodejs.org/en/download/archive/v24.22.3) |
| `node-v24.22.3-linux-arm64.tar.xz` | [Node.js Linux ARM64 release](https://nodejs.org/en/download/archive/v24.22.3) |
| `python-3.12.16-x86_64.tar.gz` | `cpython-3.12.16+20261124-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz` from [Python Build Standalone](https://github.com/astral-sh/python-build-standalone/releases/tag/20261124) |
| `python-3.12.16-aarch64.tar.gz` | `cpython-3.12.16+20261124-aarch64-unknown-linux-gnu-install_only_stripped.tar.gz` from [Python Build Standalone](https://github.com/astral-sh/python-build-standalone/releases/tag/20261124) |

```sh
mkdir -p .build
bash packaging/linux/build-deb.sh .build .runtime amd64
bash packaging/linux/build-deb.sh .build .runtime arm64
```

The script downloads matching Linux Python wheels and writes the `.deb` installers to `.build`. The ARM64 build uses the x86-64 Python archive as its packaging interpreter and the ARM64 archive in the finished package.

The public `windows-archive` release groups recoverable historical Windows executables. The source on the default branch is the current desktop port.
