using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("Download Everything From Everywhere")]
[assembly: AssemblyProduct("Download Everything From Everywhere")]
[assembly: AssemblyVersion("1.12.0.0")]
[assembly: AssemblyFileVersion("1.12.0.0")]

internal static class Launcher
{
    private const string AppName = "Download Everything From Everywhere";
    private const string Local = "127.0.0.1";
    private static readonly List<Process> Services = new List<Process>();
    private static readonly object LogLock = new object();
    private static string LogPath;

    [STAThread]
    private static int Main(string[] args)
    {
        AppContext.SetSwitch("Switch.System.IO.UseLegacyPathHandling", false);
        AppContext.SetSwitch("Switch.System.IO.BlockLongPaths", false);
        string overrideDirectory = Environment.GetEnvironmentVariable("DEFE_DESKTOP_DATA_DIR");
        string dataDirectory = String.IsNullOrEmpty(overrideDirectory)
            ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), AppName)
            : Path.GetFullPath(overrideDirectory);
        string testReport = args.Length == 2 && args[0] == "--smoke-test" ? Path.GetFullPath(args[1]) : null;
        bool mutexCreated;
        string instance = "Local\\DownloadEverythingFromEverywhere";
        if (testReport != null) instance += "-smoke-" + Process.GetCurrentProcess().Id;

        using (var mutex = new Mutex(true, instance, out mutexCreated))
        {
            if (!mutexCreated)
            {
                for (int attempt = 0; attempt < 25; attempt++)
                {
                    if (ActivateExisting(dataDirectory)) break;
                    Thread.Sleep(120);
                }
                return 0;
            }
            try
            {
                Directory.CreateDirectory(dataDirectory);
                LogPath = Path.Combine(dataDirectory, "desktop.log");
                if (File.Exists(LogPath) && new FileInfo(LogPath).Length > 3000000) File.Delete(LogPath);
                Run(dataDirectory, testReport);
                return 0;
            }
            catch (Exception error)
            {
                Log("launcher", error.ToString());
                if (testReport != null)
                    File.WriteAllText(testReport, error.ToString());
                else
                    MessageBox.Show(error.Message + "\n\nLog file\n" + LogPath, AppName, MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 1;
            }
            finally
            {
                for (int i = Services.Count - 1; i >= 0; i--)
                {
                    try
                    {
                        if (!Services[i].HasExited) Services[i].Kill();
                        Services[i].WaitForExit(3000);
                    }
                    catch (InvalidOperationException) { }
                    catch (System.ComponentModel.Win32Exception) { }
                    Services[i].Dispose();
                }
                mutex.ReleaseMutex();
            }
        }
    }

    private static void Run(string dataDirectory, string testReport)
    {
        string payload = Unpack(dataDirectory);
        if (testReport != null)
        {
            string appUrl = StartServices(payload, dataDirectory, CancellationToken.None);
            string homeHtml = Read(appUrl + "/?scope=screen");
            string animeHtml = Read(appUrl + "/?scope=anime");
            string moviesHtml = Read(appUrl + "/?scope=screen&browse=movie");
            string televisionHtml = Read(appUrl + "/?scope=screen&browse=tv");
            string settingsHtml = Read(appUrl + "/desktop/settings");
            if (!homeHtml.Contains("/desktop/settings") || !homeHtml.Contains("Search category") ||
                !homeHtml.Contains("Popular TV shows") || !homeHtml.Contains("App by CJ") || homeHtml.Contains("in queue") ||
                !animeHtml.Contains("id=\"shelf-popular-anime\"") || animeHtml.Contains("id=\"shelf-popular-tv\"") ||
                !moviesHtml.Contains("aria-pressed=\"true\">Movies</button>") ||
                !televisionHtml.Contains("aria-pressed=\"true\">TV shows</button>") ||
                !settingsHtml.Contains("Appearance") || !settingsHtml.Contains("API Read Access Token") ||
                !settingsHtml.Contains("Starting volume"))
                throw new InvalidDataException("The Discover or settings page could not be verified.");
            File.WriteAllText(testReport, "Home OK\nSettings OK\n" +
                "API " + Read(appUrl + "/desktop/scrape/health") + "\n");
            return;
        }

        string shell = Path.Combine(payload, "desktop");
        ResolveEventHandler resolve = delegate(object sender, ResolveEventArgs args)
        {
            string name = new AssemblyName(args.Name).Name;
            if (name == "Microsoft.Web.WebView2.Core" || name == "Microsoft.Web.WebView2.WinForms")
                return Assembly.LoadFrom(Path.Combine(shell, name + ".dll"));
            return null;
        };
        AppDomain.CurrentDomain.AssemblyResolve += resolve;
        try
        {
            ShowDesktopWindow(dataDirectory, shell, delegate(CancellationToken cancellation)
            {
                return StartServices(payload, dataDirectory, cancellation);
            });
        }
        finally
        {
            AppDomain.CurrentDomain.AssemblyResolve -= resolve;
        }
    }

    private static string StartServices(string payload, string dataDirectory, CancellationToken cancellation)
    {
        cancellation.ThrowIfCancellationRequested();
        string node = Path.Combine(payload, "node", "node.exe");
        string python = Path.Combine(payload, "python", "python.exe");
        string web = Path.Combine(payload, "web");
        string settings = Path.Combine(dataDirectory, "settings");
        Directory.CreateDirectory(settings);

        var usedPorts = new HashSet<int>();
        int apiPort = FreePort(usedPorts);
        int frontendPort = FreePort(usedPorts);
        int gatewayPort = FreePort(usedPorts);
        string appUrl = Address(gatewayPort);

        var api = StartService("api", python, payload, new[] { "-E", "-s", "-B", "-m", "api.desktop", apiPort.ToString() },
            new Dictionary<string, string> { { "FRONTEND_ORIGIN", appUrl } });
        var frontend = StartService("web", node, web, new[] { "desktop-vinext.mjs", frontendPort.ToString() },
            new Dictionary<string, string> { { "DEFE_SETTINGS_DIR", settings }, { "DEFE_CATALOG_ORIGIN", appUrl },
                { "NODE_ENV", "production" }, { "SITE_URL", appUrl } });
        var gateway = StartService("desktop", node, web,
            new[] { "gateway.mjs", gatewayPort.ToString(), frontendPort.ToString(), apiPort.ToString(), settings }, null);

        WaitFor(api, Address(apiPort) + "/health", "\"ok\":true", cancellation);
        WaitFor(frontend, Address(frontendPort) + "/guide", "<html", cancellation);
        WaitFor(gateway, appUrl + "/desktop/scrape/health", "\"ok\":true", cancellation);
        Log("launcher", "Local services ready at " + appUrl);
        return appUrl;
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    private static void ShowDesktopWindow(string dataDirectory, string shell, Func<CancellationToken, string> start)
    {
        const uint searchFlags = 0x00000100 | 0x00001000;
        if (LoadLibraryEx(Path.Combine(shell, "WebView2Loader.dll"), IntPtr.Zero, searchFlags) == IntPtr.Zero)
            throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(), "The desktop window could not load WebView2.");

        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        using (var window = new DesktopWindow(AppName, Path.Combine(dataDirectory, "webview"),
            start, GetServiceFailure, delegate(string message) { Log("window", message); }))
        {
            string windowRecord = Path.Combine(dataDirectory, "window.pid");
            try
            {
                using (var current = Process.GetCurrentProcess())
                    File.WriteAllText(windowRecord, current.Id.ToString());
                Application.Run(window);
            }
            finally
            {
                File.Delete(windowRecord);
            }
        }
    }

    private static string GetServiceFailure()
    {
        foreach (var process in Services)
        {
            if (process.HasExited)
                return Path.GetFileName(process.StartInfo.FileName) + " stopped with exit code " + process.ExitCode;
        }
        return null;
    }

    private static string Unpack(string dataDirectory)
    {
        string destination = Path.Combine(dataDirectory, "app-" + BuildInfo.PayloadId);
        if (File.Exists(Path.Combine(destination, "web", "gateway.mjs")) &&
            File.Exists(Path.Combine(destination, "node", "node.exe")) &&
            File.Exists(Path.Combine(destination, "python", "python.exe"))) return destination;

        if (Directory.Exists(destination))
            throw new IOException("The app files are incomplete. Rename this folder and reopen the executable.\n" + destination);
        string staging = Path.Combine(dataDirectory, "unpack-" + Guid.NewGuid().ToString("N").Substring(0, 12));
        Directory.CreateDirectory(staging);
        try
        {
            using (Stream payload = Assembly.GetExecutingAssembly().GetManifestResourceStream("desktop.payload.zip"))
            using (var archive = new ZipArchive(payload, ZipArchiveMode.Read))
            {
                foreach (ZipArchiveEntry entry in archive.Entries)
                {
                    string target = Path.GetFullPath(Path.Combine(staging, entry.FullName));
                    if (!target.StartsWith(staging + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                        throw new InvalidDataException("Invalid path in the app package.");
                    if (String.IsNullOrEmpty(entry.Name))
                        Directory.CreateDirectory(target);
                    else
                    {
                        Directory.CreateDirectory(Path.GetDirectoryName(target));
                        entry.ExtractToFile(target);
                    }
                }
            }
            Directory.Move(staging, destination);
            return destination;
        }
        finally
        {
            if (Directory.Exists(staging)) Directory.Delete(staging, true);
        }
    }

    private static Process StartService(string name, string path, string cwd, string[] args, Dictionary<string, string> env)
    {
        var start = new ProcessStartInfo(path, Arguments(args));
        start.WorkingDirectory = cwd;
        start.UseShellExecute = false;
        start.CreateNoWindow = true;
        start.RedirectStandardOutput = true;
        start.RedirectStandardError = true;
        start.EnvironmentVariables.Remove("NODE_OPTIONS");
        start.EnvironmentVariables.Remove("NODE_PATH");
        start.EnvironmentVariables.Remove("TURNSTILE_SECRET");
        start.EnvironmentVariables.Remove("SUGGEST_WEBHOOK_URL");
        if (env != null)
            foreach (var entry in env) start.EnvironmentVariables[entry.Key] = entry.Value;
        var process = new Process { StartInfo = start };
        process.OutputDataReceived += delegate(object sender, DataReceivedEventArgs e) { Log(name, e.Data); };
        process.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs e) { Log(name, e.Data); };
        if (!process.Start()) throw new InvalidOperationException("Could not start the " + name + " service.");
        Services.Add(process);
        process.BeginOutputReadLine();
        process.BeginErrorReadLine();
        return process;
    }

    private static void Log(string name, string line)
    {
        if (LogPath == null || String.IsNullOrEmpty(line)) return;
        lock (LogLock)
        {
            try { File.AppendAllText(LogPath, DateTime.Now.ToString("s") + " " + name + " " + line + Environment.NewLine); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
    }

    private static void WaitFor(Process process, string url, string expected, CancellationToken cancellation)
    {
        var watch = Stopwatch.StartNew();
        while (watch.Elapsed < TimeSpan.FromSeconds(35))
        {
            cancellation.ThrowIfCancellationRequested();
            if (process.HasExited)
                throw new InvalidOperationException("An app service stopped while starting. Exit code " + process.ExitCode + ".");
            try
            {
                if (Read(url).IndexOf(expected, StringComparison.OrdinalIgnoreCase) >= 0) return;
            }
            catch (WebException) { }
            cancellation.WaitHandle.WaitOne(150);
        }
        throw new TimeoutException("The app service did not respond in time. " + url);
    }

    private static string Read(string url)
    {
        var request = (HttpWebRequest)WebRequest.Create(url);
        request.Proxy = null;
        request.Timeout = 2000;
        request.ReadWriteTimeout = 3000;
        using (var response = request.GetResponse())
        using (var reader = new StreamReader(response.GetResponseStream()))
            return reader.ReadToEnd();
    }

    private static int FreePort(HashSet<int> used)
    {
        while (true)
        {
            var listener = new TcpListener(IPAddress.Loopback, 0);
            listener.Start();
            int port;
            try { port = ((IPEndPoint)listener.LocalEndpoint).Port; }
            finally { listener.Stop(); }
            if (used.Add(port)) return port;
        }
    }

    private static string Address(int port) { return "http://" + Local + ":" + port; }

    private static string Arguments(params string[] args)
    {
        var result = new StringBuilder();
        foreach (string arg in args)
        {
            if (result.Length > 0) result.Append(' ');
            result.Append('"');
            int slashes = 0;
            foreach (char ch in arg)
            {
                if (ch == '\\') { slashes++; continue; }
                if (ch == '"') result.Append('\\', slashes + 1);
                result.Append('\\', slashes).Append(ch);
                slashes = 0;
            }
            result.Append('\\', slashes * 2).Append('"');
        }
        return result.ToString();
    }

    private static bool ActivateExisting(string dataDirectory)
    {
        try
        {
            int pid;
            if (!Int32.TryParse(File.ReadAllText(Path.Combine(dataDirectory, "window.pid")), out pid)) return false;
            using (Process process = Process.GetProcessById(pid))
            {
                if (!String.Equals(process.ProcessName, AppName, StringComparison.OrdinalIgnoreCase)) return false;
                IntPtr handle = process.MainWindowHandle;
                if (handle == IntPtr.Zero) return false;
                if (IsIconic(handle)) ShowWindowAsync(handle, 9);
                SetForegroundWindow(handle);
                return true;
            }
        }
        catch (IOException) { return false; }
        catch (ArgumentException) { return false; }
        catch (InvalidOperationException) { return false; }
    }

    [DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr hwnd);

    [DllImport("user32.dll")]
    private static extern bool ShowWindowAsync(IntPtr hwnd, int command);

    [DllImport("user32.dll")]
    private static extern bool IsIconic(IntPtr hwnd);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern IntPtr LoadLibraryEx(string fileName, IntPtr reserved, uint flags);
}
