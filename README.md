# Download Everything From Everywhere

I have adapted the original Download Everything From Everywhere website into a desktop app for browsing movies, TV shows, and anime. Discover features hand-picked and live catalog rows. The Movies and TV shows tabs add continuous browsing with sorting and filters for year, genre, language, and rating.

Movie pages have a **Stream** button that starts the built-in player and picks from the available compatible sources. **Find downloads** lists the results the app finds for a title. Direct file links download from inside the app. Series pages have season and episode controls, with **Play in app** on compatible sources. Source availability varies by title and provider.

Source searches run live when no recent result is available. Completed searches are reused briefly, with a 20-second minimum between explicit refreshes of the same completed search. File requests honor server-provided HTTP 429 Retry-After delays, defaulting to 60 seconds when absent. File-shaped URLs are candidates until the download service receives a valid file response; an expired link, permission denial, server error, unsupported response or connection problem is reported separately. An incomplete search may still show results from sources that responded.

When a file request confirms that a URL is unavailable (including access denied), the app suppresses that exact URL for the current title session. The unavailable results can still be inspected, and a browser playback error does not prevent downloading an otherwise accessible file. A provider's refusal cannot be corrected by the app.

## Download

[Get the latest release](https://github.com/coenepj/downloadeverythingfromeverywhere/releases/latest) or [browse the archived Windows versions](https://github.com/coenepj/downloadeverythingfromeverywhere/releases/tag/windows-archive). Each release includes SHA-256 checksums for its installers.

[Download the single-file browser edition](https://github.com/coenepj/downloadeverythingfromeverywhere/releases/download/browser-html/Download-Everything-From-Everywhere.html) and open it in Chrome or Edge. The HTML includes Discover, title search, optional TMDB catalogs, and playback for open films, direct HTTPS video links, and local video files. The desktop build supplies the provider search and download features.

| Platform | Filename ending | How to open |
| --- | --- | --- |
| Windows 10 or 11, x64 | `windows-x64.exe` | Open the EXE. The window uses the Microsoft Edge WebView2 Runtime. |
| Debian Linux, Intel or AMD | `amd64.deb` | Install the package and open the app from the application menu. |
| Debian Linux, ARM64 | `arm64.deb` | Install the package and open the app from the application menu. |
| ChromeOS | Matching Linux `.deb` | Enable the Linux development environment and open the downloaded `.deb` in Files to install it. The app opens in Chrome. |

On Linux or ChromeOS, `dpkg --print-architecture` will tell you which installer to pick. See [ChromeOS Linux setup](https://chromeos.dev/en/linux/setup) and [WebView2 supported versions](https://learn.microsoft.com/microsoft-edge/webview2/).

## Settings and catalogs

Each user supplies their own [TMDB API key or read access token](https://developer.themoviedb.org/docs/authentication-application) for the full Movies and TV catalog, trending titles, and additional artwork. Basic search, built-in Discover rows, and anime browsing are available before setup. Open **Set up TMDB** on the home screen to verify and save your credential on your device.

Use the gear icon to set the theme, scale, layout density, artwork, reduced motion, startup category and tab, search focus, live Discover rows, catalog order and pagination, and starting playback volume. **Save changes** applies these preferences and keeps them for the next launch.

## Source and support

The frontend uses Vinext and React. A local Node.js gateway connects it to the FastAPI backend. The Windows package uses WebView2, and Linux packages open the user's default browser.

- [Build and run from source](docs/build.md)
- [MIT License](LICENSE)
- [Report an issue](https://github.com/coenepj/downloadeverythingfromeverywhere/issues)

## Credits

Desktop adaptation by CJ. The original website creators are unconfirmed. The [MIT License](LICENSE) preserves the copyright notice from the original website’s source release.
