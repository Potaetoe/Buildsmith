using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;
using System.Runtime.CompilerServices;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("Buildsmith")]
[assembly: AssemblyProduct("Buildsmith for Path of Exile 2")]

internal static class Launcher
{
    internal static readonly string Home = AppDomain.CurrentDomain.BaseDirectory;
    internal static bool Smoke, SmokeTree;
    internal static string Libraries, Native;
    internal static readonly string Version = "1.0.2365.46";
    internal static string Profile;
    internal static int ExitStatus = 1;
    internal static string PendingMsi;
    internal static readonly string Updates = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Buildsmith", "Updates");
    private static readonly string[] Assemblies = { "Microsoft.Web.WebView2.Core", "Microsoft.Web.WebView2.WinForms" };

    private static bool FindSdk()
    {
        string folder = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        string office = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
            @"Microsoft Office\root\Office16\ADDINS\Microsoft Power Query for Excel Integrated\bin");
        foreach (string baseDir in new string[] {
            Path.Combine(Home, "desktop", "sdk"), office,
            Path.Combine(folder, @".nuget\packages\microsoft.web.webview2", Version)
        }) {
            bool nuget = Directory.Exists(Path.Combine(baseDir, @"lib\net45"));
            string managed = nuget ? Path.Combine(baseDir, @"lib\net45") : baseDir;
            string native = nuget ? Path.Combine(baseDir, @"runtimes\win-x64\native") : baseDir;
            try {
                if (!File.Exists(Path.Combine(native, "WebView2Loader.dll"))) continue;
                if (!Assemblies.All(name => {
                    var id = AssemblyName.GetAssemblyName(Path.Combine(managed, name + ".dll"));
                    return id.Name == name && BitConverter.ToString(id.GetPublicKeyToken()) == "2A-8A-B4-80-44-D2-60-1E"
                        && id.Version >= new Version(Version);
                })) continue;
                Libraries = managed;
                Native = native;
                return true;
            } catch (Exception) { }
        }
        return false;
    }

    internal static void Fail(string message) {
        ExitStatus = 1;
        if (Smoke) Console.Error.WriteLine(message);
        else MessageBox.Show(message, "Buildsmith", MessageBoxButtons.OK, MessageBoxIcon.Error);
    }

    [STAThread]
    public static int Main(string[] args) {
        SmokeTree = args.Length == 1 && args[0] == "--smoke-tree";
        Smoke = SmokeTree || (args.Length == 1 && args[0] == "--smoke-test");
        bool first;
        Profile = Path.Combine(Smoke ? Path.GetTempPath() : Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "Buildsmith", Smoke ? ("Test-" + Guid.NewGuid().ToString("N")) : "Desktop");
        using (var mutex = new Mutex(true, @"Local\BuildsmithDesktop-PoE2" + (Smoke ? Guid.NewGuid().ToString("N") : ""), out first)) {
            if (!first) { Fail("Buildsmith is already open. Switch to its window on the taskbar."); return 1; }
            try {
                if (!File.Exists(Path.Combine(Home, "server.mjs"))) {
                    Fail("Extract the full Buildsmith folder before opening Buildsmith.exe.");
                } else if (!FindSdk()) {
                    Fail("Buildsmith needs the Microsoft WebView2 desktop components. Run desktop\\Setup-WebView2.ps1 once in PowerShell, then reopen Buildsmith.");
                } else {
                    AppDomain.CurrentDomain.AssemblyResolve += delegate(object sender, ResolveEventArgs e) {
                        var id = new AssemblyName(e.Name);
                        if (!Assemblies.Contains(id.Name)) return null;
                        return Assembly.LoadFrom(Path.Combine(Libraries, id.Name + ".dll"));
                    };
                    Run();
                }
            } catch (Exception ex) {
                Fail("Unable to start Buildsmith. Check the WebView2 setup in desktop\\README.md.\n" + ex.GetBaseException().Message);
            } finally { mutex.ReleaseMutex(); }
        }
        // Launch Windows Installer only after closing WebView2 and its local service.
        if (PendingMsi != null && !Smoke) {
            try {
                var exe = Path.Combine(Environment.SystemDirectory, "msiexec.exe");
                Process.Start(new ProcessStartInfo(exe, "/i \"" + PendingMsi + "\" /passive /norestart") {
                    UseShellExecute = false, WorkingDirectory = Environment.SystemDirectory
                });
            } catch {
                Fail("Windows Installer could not start. Open Buildsmith to retry or download the release from GitHub.");
            }
        }
        return ExitStatus;
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    private static void Run() {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        using (var window = new Companion()) Application.Run(window);
    }
}

internal sealed class Companion : Form
{
    private WebView2 page;
    private Process service;
    private Uri site;
    private bool stopping;
    private readonly System.Windows.Forms.Timer startupTimer = new System.Windows.Forms.Timer { Interval = 45000 };

    public Companion() {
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
        if (Launcher.Smoke) { ShowInTaskbar = false; Opacity = 0; }
        var label = new Label { Text = "Opening Buildsmith...", Dock = DockStyle.Fill,
            TextAlign = ContentAlignment.MiddleCenter, Font = new Font("Segoe UI", 14f) };
        Controls.Add(label);
        startupTimer.Tick += delegate { Error("Buildsmith took too long to start. Check Node.js and the WebView2 Runtime."); };
        Shown += Start;
        FormClosing += delegate { Stop(); };
    }

    private void Error(string message) {
        if (stopping) return;
        Stop();
        Launcher.Fail(message);
        Close();
    }

    private static string NodePath() {
        var bundled = Path.Combine(Launcher.Home, @"runtime\node.exe");
        if (File.Exists(bundled)) return bundled;
        var standard = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"nodejs\node.exe");
        if (File.Exists(standard)) return standard;
        foreach (var path in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';')) {
            string dir = path.Trim().Trim('"');
            if (!Regex.IsMatch(dir, @"^[A-Za-z]:[\\/]")) continue;
            try {
                string file = Path.Combine(dir, "node.exe");
                if (File.Exists(file)) return file;
            } catch (ArgumentException) { }
        }
        throw new FileNotFoundException("Install Node.js 22 or newer for Windows, then reopen Buildsmith.");
    }

    private void AcceptInstaller(string folder, string expectedHash) {
        if (Launcher.Smoke || stopping || Launcher.PendingMsi != null) return;
        try {
            string file = Path.Combine(Launcher.Updates, folder, "Buildsmith-Setup-x64.msi");
            foreach (var entry in new [] { Launcher.Updates, Path.GetDirectoryName(file), file }) {
                if ((File.GetAttributes(entry) & FileAttributes.ReparsePoint) != 0) throw new IOException();
            }
            using (var sha = SHA256.Create())
            using (var stream = File.OpenRead(file)) {
                if (stream.Length <= 0 || stream.Length > 256L * 1024 * 1024 ||
                    !String.Equals(BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", ""), expectedHash,
                                   StringComparison.OrdinalIgnoreCase)) throw new IOException();
            }
            Launcher.PendingMsi = file;
            Close();
        } catch (Exception) {
            MessageBox.Show(this, "The installer could not be verified. Download it again from the Updates window.",
                "Buildsmith", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }
    }

    private async void Start(object sender, EventArgs e) {
        startupTimer.Start();
        try {
            var info = new ProcessStartInfo {
                FileName = NodePath(), Arguments = "server.mjs --desktop", WorkingDirectory = Launcher.Home,
                UseShellExecute = false, CreateNoWindow = true, WindowStyle = ProcessWindowStyle.Hidden,
                RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true
            };
            // The packaged server needs no inherited debugger or preload scripts.
            info.EnvironmentVariables.Remove("NODE_OPTIONS");
            info.EnvironmentVariables.Remove("NODE_PATH");
            info.EnvironmentVariables["BUILDSMITH_DOCUMENTS"] = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
            info.EnvironmentVariables["BUILDSMITH_UPDATES"] = Launcher.Updates;
            if (Launcher.Smoke) {
                info.EnvironmentVariables["BUILDSMITH_DATA"] = Path.Combine(Launcher.Profile, "test-data");
                info.EnvironmentVariables["BUILDSMITH_SMOKE"] = "1";
            }
            service = new Process { StartInfo = info };
            var ready = new TaskCompletionSource<Uri>();
            service.OutputDataReceived += (s, args) => {
                if (args.Data == null) { ready.TrySetException(new Exception("The Buildsmith service closed during startup. Check Node.js 22+ and folder permissions.")); return; }
                var match = Regex.Match(args.Data, @"^BUILDSMITH_DESKTOP (http://127\.0\.0\.1:[1-9][0-9]{0,4}/desktop/[A-Za-z0-9_-]{16,256})$");
                var update = Regex.Match(args.Data, @"^BUILDSMITH_UPDATE (Buildsmith-[A-Za-z0-9]{6}) ([a-f0-9]{64})$");
                if (!Launcher.Smoke && update.Success && !stopping) {
                    try { BeginInvoke((Action)(() => AcceptInstaller(update.Groups[1].Value, update.Groups[2].Value))); }
                    catch (InvalidOperationException) { }
                    return;
                }
                Uri start;
                if (match.Success && Uri.TryCreate(match.Groups[1].Value, UriKind.Absolute, out start)) ready.TrySetResult(start);
            };
            service.ErrorDataReceived += delegate { };
            service.Start();
            service.Exited += delegate {
                try { BeginInvoke((Action)(() => Error("Buildsmith's local service stopped. Check Node.js 22+ and access to the data folder, then reopen Buildsmith."))); }
                catch (InvalidOperationException) { }
            };
            service.EnableRaisingEvents = true;
            service.BeginErrorReadLine();
            service.BeginOutputReadLine();
            Uri startup = await ready.Task;
            if (stopping) return;
            site = new Uri(startup.GetLeftPart(UriPartial.Authority));
            CoreWebView2Environment.SetLoaderDllFolderPath(Launcher.Native);
            var environment = await CoreWebView2Environment.CreateAsync(null, Launcher.Profile);
            if (stopping) return;
            page = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = BackColor, AllowExternalDrop = false };
            Controls.Add(page);
            page.BringToFront();
            await page.EnsureCoreWebView2Async(environment);
            if (stopping) return;
            var core = page.CoreWebView2;
            ConfigureBrowser(core, startup);
            core.ProcessFailed += (s, a) => {
                if (a.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited ||
                    a.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited)
                    BeginInvoke((Action)(() => Error("The desktop renderer closed unexpectedly. Reopen Buildsmith.")));
            };
            core.DownloadStarting += Download;
            core.NavigationCompleted += Loaded;
            core.Navigate(startup.AbsoluteUri);
        } catch (Exception ex) {
            if (!stopping) Error("Could not open Buildsmith. Check the WebView2 Runtime and Node.js 22+.\n" + ex.GetBaseException().Message);
        }
    }

    private void ConfigureBrowser(CoreWebView2 core, Uri startup) {
        var settings = core.Settings;
        settings.IsStatusBarEnabled = false;
        settings.AreDefaultContextMenusEnabled = false;
        settings.AreDefaultScriptDialogsEnabled = false;
        settings.AreDevToolsEnabled = false;
        settings.AreHostObjectsAllowed = false;
        settings.IsWebMessageEnabled = false;
        settings.AreBrowserAcceleratorKeysEnabled = false;
        settings.IsPasswordAutosaveEnabled = false;
        settings.IsGeneralAutofillEnabled = false;
        settings.IsSwipeNavigationEnabled = false;

        // Only the one-time bootstrap and application root are top-level documents.
        core.NavigationStarting += (s, a) => {
            if (a.Uri != startup.AbsoluteUri && a.Uri != site.AbsoluteUri) a.Cancel = true;
        };
        core.FrameNavigationStarting += (s, a) => { a.Cancel = true; };
        core.PermissionRequested += (s, a) => { a.State = CoreWebView2PermissionState.Deny; };
        core.NewWindowRequested += OpenSource;
    }

    private void OpenSource(object sender, CoreWebView2NewWindowRequestedEventArgs args) {
        args.Handled = true;
        Uri link;
        if (stopping || !args.IsUserInitiated || !Uri.TryCreate(args.Uri, UriKind.Absolute, out link)
            || link.Scheme != Uri.UriSchemeHttps || link.UserInfo.Length != 0
            || link.HostNameType != UriHostNameType.Dns || link.IsLoopback || !link.IsDefaultPort) return;
        try { Process.Start(new ProcessStartInfo(link.AbsoluteUri) { UseShellExecute = true }); }
        catch { MessageBox.Show(this, "Could not open this link in your default browser.", "Buildsmith"); }
    }

    private async void Loaded(object sender, CoreWebView2NavigationCompletedEventArgs args) {
        if (stopping) return;
        if (!args.IsSuccess) {
            if (args.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled)
                Error("The local desktop window could not load. " + args.WebErrorStatus);
            return;
        }
        if (page.CoreWebView2.Source != site.AbsoluteUri) return;
        if (args.HttpStatusCode >= 400) { Error("The desktop service rejected this window. Reopen Buildsmith."); return; }
        if (!Launcher.Smoke) { startupTimer.Stop(); Launcher.ExitStatus = 0; page.Focus(); return; }
        try {
            for (int i = 0; i < 80 && !stopping; i++) {
                string ready = await page.CoreWebView2.ExecuteScriptAsync(
                    "!!(document.querySelector('#side button') && document.querySelector('#main button'))");
                if (ready == "true") {
                    string guided = await page.CoreWebView2.ExecuteScriptAsync(
                        "['impact','techniques'].every(m => document.querySelector('[data-act=explore-news][data-value='+m+']')?.getBoundingClientRect().width > 0) && !document.querySelector('#agent,#request,#ask,[data-act=toggle-agent]')");
                    if (guided != "true") { Error("Guided build checks did not load."); return; }
                    Console.WriteLine("Both guided build checks are available without a chat interface.");
                    if (Launcher.SmokeTree) {
                        string[] steps = {
                            "document.querySelector('[data-act=tab][data-value=tree]')?.click()",
                            "document.querySelector('[data-pt=export]:enabled')?.click()"
                        };
                        string[] checks = {
                            "document.querySelector('#tree-panel canvas')?.getBoundingClientRect().width > 200 && !!document.querySelector('[data-pt=export]:enabled')",
                            "!!document.querySelector('dialog[open] .planner-result pre')"
                        };
                        for (int step = 0; step < checks.Length; step++) {
                            await page.CoreWebView2.ExecuteScriptAsync(steps[step]);
                            bool passed = false;
                            for(int t=0;t<90 && !stopping;t++) {
                                if ((await page.CoreWebView2.ExecuteScriptAsync(checks[step]))=="true") {passed=true; break;}
                                await Task.Delay(100);
                            }
                            if(!passed){Error("The native tree or planner could not load. Import a character in PoB2 first.");return;}
                        }
                        Console.WriteLine("Native passive tree and in-game planner preview passed.");
                    }
                    Console.WriteLine("Buildsmith desktop smoke test passed.");
                    Launcher.ExitStatus = 0;
                    Close();
                    return;
                }
                await Task.Delay(100);
            }
            if (!stopping) Error("The app did not render all three desktop panels.");
        } catch (Exception ex) { if (!stopping) Error("Desktop test failed. " + ex.GetBaseException().Message); }
    }

    private void Download(object sender, CoreWebView2DownloadStartingEventArgs a) {
        a.Handled = true;
        string filename = Path.GetFileName(a.ResultFilePath);
        string extension = Path.GetExtension(filename).ToLowerInvariant();
        if (stopping || Launcher.Smoke || !a.DownloadOperation.Uri.StartsWith("blob:" + site.AbsoluteUri, StringComparison.Ordinal)
            || !new string[] { ".filter", ".build", ".txt", ".json" }.Contains(extension)) { a.Cancel = true; return; }
        var deferral = a.GetDeferral();
        BeginInvoke((Action)(() => {
            try {
                using (var dialog = new SaveFileDialog { FileName = filename, Filter = "Buildsmith (*" + extension + ")|*" + extension,
                    AddExtension = true, DefaultExt = extension.Substring(1), OverwritePrompt = true, RestoreDirectory = true }) {
                    if (dialog.ShowDialog(this) == DialogResult.OK && Path.GetExtension(dialog.FileName).ToLowerInvariant() == extension)
                        a.ResultFilePath = dialog.FileName;
                    else a.Cancel = true;
                }
            } catch { a.Cancel = true; }
            finally { deferral.Complete(); }
        }));
    }

    private void Stop() {
        if (stopping) return;
        stopping = true;
        startupTimer.Stop();
        startupTimer.Dispose();
        if (service != null) {
            try {
                if (!service.HasExited) {
                    try { service.StandardInput.WriteLine("stop"); service.StandardInput.Close(); }
                    catch (IOException) { }
                    if (!service.WaitForExit(3000)) { service.Kill(); service.WaitForExit(2000); }
                }
            } catch (InvalidOperationException) { }
            finally { service.Dispose(); }
        }
        if (page != null) page.Dispose();
        if (Launcher.Smoke) {
            foreach (string leaf in new [] {"builds.json","builds.json.bak","builds.json.tmp"}) {
                try { File.Delete(Path.Combine(Launcher.Profile, "test-data", leaf)); } catch (IOException) {}
            }
        }
    }
}
