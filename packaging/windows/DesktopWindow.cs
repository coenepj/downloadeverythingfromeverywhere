using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal sealed class DesktopWindow : Form
{
    private readonly string profile;
    private readonly Func<CancellationToken, string> startServices;
    private readonly Func<string> getServiceFailure;
    private readonly Action<string> log;
    private readonly CancellationTokenSource cancellation = new CancellationTokenSource();
    private readonly System.Windows.Forms.Timer monitor = new System.Windows.Forms.Timer();
    private readonly Label status;
    private readonly Icon appIcon;
    private Task<string> startup;
    private WebView2 view;
    private Uri appOrigin;
    private bool disposed;

    public DesktopWindow(string title, string profile, Func<CancellationToken, string> startServices,
        Func<string> getServiceFailure, Action<string> log)
    {
        this.profile = profile;
        this.startServices = startServices;
        this.getServiceFailure = getServiceFailure;
        this.log = log;

        Text = title;
        appIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        Icon = appIcon;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(1040, 760);
        MinimumSize = new Size(350, 300);
        BackColor = Color.FromArgb(18, 18, 18);
        status = new Label
        {
            Text = "Starting the app…",
            Dock = DockStyle.Fill,
            TextAlign = ContentAlignment.MiddleCenter,
            ForeColor = Color.Gainsboro,
            Padding = new Padding(24)
        };
        Controls.Add(status);
        monitor.Interval = 1500;
        monitor.Tick += CheckServices;
        Shown += OpenApp;
    }

    private async void OpenApp(object sender, EventArgs args)
    {
        try
        {
            var token = cancellation.Token;
            startup = Task.Run(() => startServices(token), token);
            appOrigin = new Uri(await startup + "/");
            if (token.IsCancellationRequested || IsDisposed) return;

            view = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = BackColor };
            Controls.Add(view);
            status.BringToFront();
            var environment = await CoreWebView2Environment.CreateAsync(null, profile);
            if (token.IsCancellationRequested || IsDisposed) return;
            await view.EnsureCoreWebView2Async(environment);
            if (token.IsCancellationRequested || IsDisposed) return;

            var web = view.CoreWebView2;
            web.Settings.AreHostObjectsAllowed = false;
            web.Settings.IsWebMessageEnabled = false;
            web.NavigationStarting += Navigate;
            web.NavigationCompleted += PageLoaded;
            web.NewWindowRequested += NewWindow;
            web.DownloadStarting += MonitorDownload;
            web.ProcessFailed += WebProcessFailed;
            web.Navigate(appOrigin.AbsoluteUri);
            monitor.Start();
        }
        catch (OperationCanceledException) { }
        catch (WebView2RuntimeNotFoundException error)
        {
            Fail("Microsoft Edge WebView2 Runtime is required to open this app.", error.ToString());
        }
        catch (Exception error)
        {
            Fail("The app window could not start. Close it and try again.", error.ToString());
        }
    }

    private bool IsLocal(Uri destination)
    {
        return destination != null && destination.Scheme == appOrigin.Scheme &&
            destination.Host == appOrigin.Host && destination.Port == appOrigin.Port;
    }

    private void Navigate(object sender, CoreWebView2NavigationStartingEventArgs args)
    {
        Uri destination;
        Uri.TryCreate(args.Uri, UriKind.Absolute, out destination);
        if (IsLocal(destination)) return;

        args.Cancel = true;
        if (args.IsUserInitiated) OpenExternal(destination);
    }

    private void NewWindow(object sender, CoreWebView2NewWindowRequestedEventArgs args)
    {
        args.Handled = true;
        Uri destination;
        if (!args.IsUserInitiated || !Uri.TryCreate(args.Uri, UriKind.Absolute, out destination)) return;
        if (IsLocal(destination)) view.CoreWebView2.Navigate(destination.AbsoluteUri);
        else OpenExternal(destination);
    }

    private void OpenExternal(Uri destination)
    {
        if (destination == null || (destination.Scheme != Uri.UriSchemeHttp && destination.Scheme != Uri.UriSchemeHttps)) return;
        try
        {
            using (Process.Start(new ProcessStartInfo(destination.AbsoluteUri) { UseShellExecute = true })) { }
        }
        catch (System.ComponentModel.Win32Exception error) { log("Could not open link: " + error.Message); }
    }

    private void MonitorDownload(object sender, CoreWebView2DownloadStartingEventArgs args)
    {
        var download = args.DownloadOperation;
        Uri destination;
        if (!Uri.TryCreate(download.Uri, UriKind.Absolute, out destination) || !IsLocal(destination)) return;
        var route = Regex.Match(destination.AbsolutePath, @"^/desktop/download/([0-9a-f-]{36})$");
        if (!route.Success) return;
        var id = route.Groups[1].Value;
        download.StateChanged += (s, e) => ReportDownload(download, id);
        ReportDownload(download, id);

        var deferral = args.GetDeferral();
        try
        {
            BeginInvoke((Action)(() =>
            {
                try
                {
                    using (var dialog = new SaveFileDialog())
                    {
                        dialog.Title = "Save download";
                        dialog.FileName = Path.GetFileName(args.ResultFilePath);
                        dialog.InitialDirectory = Path.GetDirectoryName(args.ResultFilePath);
                        dialog.OverwritePrompt = true;
                        if (dialog.ShowDialog(this) == DialogResult.OK)
                            args.ResultFilePath = dialog.FileName;
                        else
                            args.Cancel = true;
                    }
                }
                finally { deferral.Complete(); }
            }));
        }
        catch (InvalidOperationException)
        {
            args.Cancel = true;
            deferral.Complete();
        }
    }

    private async void ReportDownload(CoreWebView2DownloadOperation download, string id)
    {
        if (download.State == CoreWebView2DownloadState.InProgress || IsDisposed) return;
        Uri page;
        if (!Uri.TryCreate(view.CoreWebView2.Source, UriKind.Absolute, out page) || !IsLocal(page)) return;
        string state = download.State == CoreWebView2DownloadState.Completed ? "completed" : "interrupted";
        // Both strings come from the validated local route and WebView2's enum.
        string reason = state == "completed" ? "" : download.InterruptReason.ToString();
        string script = "window.dispatchEvent(new CustomEvent('defe-download-result',{detail:{id:'" +
            id + "',state:'" + state + "',reason:'" + reason + "'}}));";
        try { await view.CoreWebView2.ExecuteScriptAsync(script); }
        catch (ObjectDisposedException) { }
        catch (InvalidOperationException) { }
    }

    private void PageLoaded(object sender, CoreWebView2NavigationCompletedEventArgs args)
    {
        if (args.IsSuccess)
        {
            if (status.Visible)
            {
                status.Hide();
                view.Focus();
                log("Desktop window loaded.");
            }
        }
        else if (args.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled)
        {
            Fail("The app window lost its connection. Close it and reopen the app.", args.WebErrorStatus.ToString());
        }
    }

    private void CheckServices(object sender, EventArgs args)
    {
        string failure = getServiceFailure();
        if (failure != null) Fail("A local app service stopped. Close and reopen the app to reconnect.", failure);
    }

    private void WebProcessFailed(object sender, CoreWebView2ProcessFailedEventArgs args)
    {
        if (args.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited ||
            args.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited)
            Fail("The app window stopped responding. Close and reopen the app.", args.ProcessFailedKind.ToString());
    }

    private void Fail(string message, string detail)
    {
        if (IsDisposed || Disposing) return;
        monitor.Stop();
        log(detail);
        status.Text = message;
        status.Show();
        status.BringToFront();
    }

    private void FinishStartup()
    {
        monitor.Stop();
        cancellation.Cancel();
        if (startup == null) return;
        try { startup.GetAwaiter().GetResult(); }
        catch (OperationCanceledException) { }
        catch (Exception error) { log(error.Message); }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing && !disposed)
        {
            disposed = true;
            FinishStartup();
            monitor.Dispose();
            cancellation.Dispose();
            if (appIcon != null) appIcon.Dispose();
        }
        base.Dispose(disposing);
    }
}
