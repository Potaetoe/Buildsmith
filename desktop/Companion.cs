using System;
using System.Drawing;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

/// <summary>Owns the Windows form and ties the lifetimes of the renderer and local service to it.</summary>
internal sealed class Companion : Form
{
    private readonly string native;
    private readonly UpdateInstaller installer;
    private readonly Timer startupTimer = new Timer { Interval = 45000 };
    private WebView2 page;
    private LocalService service;
    private Uri site;
    private bool stopping;

    internal int ExitStatus { get; private set; }

    internal Companion(string native, UpdateInstaller installer)
    {
        this.native = native;
        this.installer = installer;
        ExitStatus = 1;
        Text = "Buildsmith  |  Path of Exile 2";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        BackColor = Color.FromArgb(17, 21, 28);
        ForeColor = Color.FromArgb(234, 180, 119);
        AutoScaleMode = AutoScaleMode.Dpi;
        // Use the monitor the player launched from and leave room for the taskbar.
        StartPosition = FormStartPosition.Manual;
        var screen = Screen.FromPoint(System.Windows.Forms.Cursor.Position).WorkingArea;
        MinimumSize = new Size(Math.Min(screen.Width, 360), Math.Min(screen.Height, 320));
        Size = new Size(screen.Width * 9 / 10, screen.Height * 9 / 10);
        Location = new Point(screen.Left + (screen.Width - Width) / 2, screen.Top + (screen.Height - Height) / 2);
        if (Launcher.Smoke) {
            ShowInTaskbar = false;
            Opacity = 0;
        }
        Controls.Add(new Label {
            Text = "Opening Buildsmith...", Dock = DockStyle.Fill,
            TextAlign = ContentAlignment.MiddleCenter, Font = new Font("Segoe UI", 14f)
        });
        startupTimer.Tick += delegate { Error("Buildsmith took too long to start. Check Node.js and the WebView2 Runtime."); };
        Shown += Start;
        FormClosing += delegate { Stop(); };
    }

    private void Error(string message)
    {
        if (stopping) return;
        ExitStatus = 1;
        Stop();
        Launcher.Fail(message);
        Close();
    }

    // A service or renderer callback may arrive while Windows is destroying the form handle.
    private void Post(Action action)
    {
        try {
            BeginInvoke((Action)(() => { if (!stopping) action(); }));
        } catch (InvalidOperationException) {
            // The window has already closed.
        }
    }

    private void AcceptInstaller(string folder, string expectedHash)
    {
        if (installer.TryPrepare(folder, expectedHash)) {
            Close();
        } else {
            MessageBox.Show(this, "The installer could not be verified. Download it again from the Updates window.",
                "Buildsmith", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }
    }

    private async void Start(object sender, EventArgs e)
    {
        startupTimer.Start();
        try {
            service = new LocalService(Launcher.Home, installer.DirectoryPath, Launcher.Smoke ? Launcher.Profile : null);
            Action<string, string> update = null;
            if (!Launcher.Smoke) update = (folder, hash) => Post(() => AcceptInstaller(folder, hash));
            Uri startup = await service.StartAsync(update, () => Post(() =>
                Error("Buildsmith's local service stopped. Check Node.js 22+ and access to the data folder, then reopen Buildsmith.")));
            if (stopping) return;

            site = new Uri(startup.GetLeftPart(UriPartial.Authority));
            CoreWebView2Environment.SetLoaderDllFolderPath(native);
            var environment = await CoreWebView2Environment.CreateAsync(null, Launcher.Profile);
            if (stopping) return;
            page = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = BackColor, AllowExternalDrop = false };
            Controls.Add(page);
            page.BringToFront();
            await page.EnsureCoreWebView2Async(environment);
            if (stopping) return;
            var core = page.CoreWebView2;
            BrowserPolicy.Configure(core, startup, site, this);
            core.ProcessFailed += (s, args) => {
                if (args.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited ||
                    args.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited) {
                    Post(() => Error("The desktop renderer closed unexpectedly. Reopen Buildsmith."));
                }
            };
            core.DownloadStarting += (s, args) => FileDownload.Prompt(this, site, !stopping && !Launcher.Smoke, args);
            core.NavigationCompleted += Loaded;
            core.Navigate(startup.AbsoluteUri);
        } catch (Exception ex) {
            Error("Could not open Buildsmith. Check the WebView2 Runtime and Node.js 22+.\n" + ex.GetBaseException().Message);
        }
    }

    private async void Loaded(object sender, CoreWebView2NavigationCompletedEventArgs args)
    {
        if (stopping) return;
        if (!args.IsSuccess) {
            if (args.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled) {
                Error("The local desktop window could not load. " + args.WebErrorStatus);
            }
            return;
        }
        if (page.CoreWebView2.Source != site.AbsoluteUri) return;
        if (args.HttpStatusCode >= 400) {
            Error("The desktop service rejected this window. Reopen Buildsmith.");
            return;
        }
        if (!Launcher.Smoke) {
            startupTimer.Stop();
            ExitStatus = 0;
            page.Focus();
            return;
        }
        try {
            var smoke = new DesktopSmoke(page.CoreWebView2, () => stopping);
            await smoke.RunAsync(Launcher.SmokeTree);
            if (stopping) return;
            ExitStatus = 0;
            Close();
        } catch (Exception ex) {
            Error("Desktop test failed. " + ex.GetBaseException().Message);
        }
    }

    private void Stop()
    {
        if (stopping) return;
        stopping = true;
        startupTimer.Dispose();
        if (service != null) service.Dispose();
        if (page != null) page.Dispose();
        if (Launcher.Smoke) DesktopSmoke.RemoveTestLibrary(Launcher.Profile);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) Stop();
        base.Dispose(disposing);
    }
}
