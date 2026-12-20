using System;
using System.IO;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("Buildsmith")]
[assembly: AssemblyProduct("Buildsmith for Path of Exile 2")]

/// <summary>Coordinates process startup and the handoff to a verified Windows installer.</summary>
internal static class Launcher
{
    internal static readonly string Home = AppDomain.CurrentDomain.BaseDirectory;
    internal static bool Smoke { get; private set; }
    internal static bool SmokeTree { get; private set; }
    internal static string Profile { get; private set; }

    internal static void Fail(string message)
    {
        if (Smoke) Console.Error.WriteLine(message);
        else MessageBox.Show(message, "Buildsmith", MessageBoxButtons.OK, MessageBoxIcon.Error);
    }

    /// <summary>Starts one interactive desktop session or an isolated hidden smoke test.</summary>
    /// <returns>Zero when the window loaded or the requested smoke checks passed.</returns>
    [STAThread]
    public static int Main(string[] args)
    {
        SmokeTree = args.Length == 1 && args[0] == "--smoke-tree";
        Smoke = SmokeTree || (args.Length == 1 && args[0] == "--smoke-test");
        Profile = Path.Combine(Smoke ? Path.GetTempPath() : Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "Buildsmith", Smoke ? "Test-" + Guid.NewGuid().ToString("N") : "Desktop");

        var installer = new UpdateInstaller();
        string mutexName = @"Local\BuildsmithDesktop-PoE2" + (Smoke ? Guid.NewGuid().ToString("N") : "");
        bool first;
        int status;
        using (var mutex = new Mutex(true, mutexName, out first)) {
            if (!first) {
                Fail("Buildsmith is already open. Switch to its window on the taskbar.");
                return 1;
            }
            try {
                if (!File.Exists(Path.Combine(Home, "server.mjs"))) {
                    Fail("Extract the full Buildsmith folder before opening Buildsmith.exe.");
                    return 1;
                }
                string native = WebViewSdk.Register(Home);
                if (native == null) {
                    Fail("Buildsmith needs the Microsoft WebView2 desktop components. Run desktop\\Setup-WebView2.ps1 once in PowerShell, then reopen Buildsmith.");
                    return 1;
                }
                status = Run(native, installer);
            } catch (Exception ex) {
                Fail("Unable to start Buildsmith. Check the WebView2 setup in desktop\\README.md.\n" + ex.GetBaseException().Message);
                return 1;
            } finally {
                mutex.ReleaseMutex();
            }
        }

        // Release the form, local service and single-instance mutex before invoking Windows Installer.
        if (!Smoke && status == 0) {
            try {
                installer.LaunchPending();
            } catch {
                Fail("Windows Installer could not start. Open Buildsmith to retry or download the release from GitHub.");
                return 1;
            }
        }
        return status;
    }

    // The JIT must resolve WebView2 types only after the SDK resolver is registered.
    [MethodImpl(MethodImplOptions.NoInlining)]
    private static int Run(string native, UpdateInstaller installer)
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        using (var window = new Companion(native, installer)) {
            Application.Run(window);
            return window.ExitStatus;
        }
    }
}
