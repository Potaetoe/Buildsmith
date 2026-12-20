using System;
using System.Diagnostics;
using System.IO;
using System.Text.RegularExpressions;
using System.Threading.Tasks;

/// <summary>Owns one local Node process, its startup handshake and its shutdown.</summary>
internal sealed class LocalService : IDisposable
{
    private readonly Process process;
    private readonly TaskCompletionSource<Uri> ready = new TaskCompletionSource<Uri>();

    private static string NodePath(string home)
    {
        var bundled = Path.Combine(home, @"runtime\node.exe");
        if (File.Exists(bundled)) return bundled;
        var standard = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"nodejs\node.exe");
        if (File.Exists(standard)) return standard;
        foreach (var path in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';')) {
            string dir = path.Trim().Trim('"');
            if (!Regex.IsMatch(dir, @"^[A-Za-z]:[\\/]")) continue;
            try {
                string file = Path.Combine(dir, "node.exe");
                if (File.Exists(file)) return file;
            } catch (ArgumentException) {
                // Ignore malformed PATH entries and continue looking for Node.
            }
        }
        throw new FileNotFoundException("Install Node.js 22 or newer for Windows, then reopen Buildsmith.");
    }

    internal LocalService(string home, string updates, string smokeProfile)
    {
        var info = new ProcessStartInfo {
            FileName = NodePath(home), Arguments = "server.mjs --desktop", WorkingDirectory = home,
            UseShellExecute = false, CreateNoWindow = true, WindowStyle = ProcessWindowStyle.Hidden,
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true
        };
        // The packaged server needs no inherited debugger or preload scripts.
        info.EnvironmentVariables.Remove("NODE_OPTIONS");
        info.EnvironmentVariables.Remove("NODE_PATH");
        info.EnvironmentVariables["BUILDSMITH_DOCUMENTS"] = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
        info.EnvironmentVariables["BUILDSMITH_UPDATES"] = updates;
        if (smokeProfile != null) {
            info.EnvironmentVariables["BUILDSMITH_DATA"] = Path.Combine(smokeProfile, "test-data");
            info.EnvironmentVariables["BUILDSMITH_SMOKE"] = "1";
            // A standalone smoke run has no fixture. Never fall back to the player's PoB2 entries.
            foreach (var key in new[] { "BUILDSMITH_POB2_HOME", "BUILDSMITH_POB2_DIR" }) {
                if (String.IsNullOrWhiteSpace(info.EnvironmentVariables[key])) {
                    info.EnvironmentVariables[key] = Path.Combine(smokeProfile, "empty-pob");
                }
            }
        }
        process = new Process { StartInfo = info };
    }

    /// <summary>Returns the one-use loopback URI. Both callbacks run on process event threads.</summary>
    internal Task<Uri> StartAsync(Action<string, string> update, Action exited)
    {
        process.OutputDataReceived += (sender, args) => HandleLine(args.Data, update);
        process.ErrorDataReceived += delegate { };
        process.Exited += delegate { exited(); };
        process.Start();
        process.EnableRaisingEvents = true;
        process.BeginErrorReadLine();
        process.BeginOutputReadLine();
        return ready.Task;
    }

    private void HandleLine(string line, Action<string, string> update)
    {
        if (line == null) {
            ready.TrySetException(new Exception("The Buildsmith service closed during startup. Check Node.js 22+ and folder permissions."));
            return;
        }
        var match = Regex.Match(line, @"^BUILDSMITH_DESKTOP (http://127\.0\.0\.1:[1-9][0-9]{0,4}/desktop/[A-Za-z0-9_-]{16,256})$");
        Uri startup;
        if (match.Success && Uri.TryCreate(match.Groups[1].Value, UriKind.Absolute, out startup)) {
            ready.TrySetResult(startup);
            return;
        }
        var signal = Regex.Match(line, @"^BUILDSMITH_UPDATE (Buildsmith-[A-Za-z0-9]{6}) ([a-f0-9]{64})$");
        if (signal.Success && update != null) update(signal.Groups[1].Value, signal.Groups[2].Value);
    }

    /// <summary>Allow the server to finish cancellation and temporary file cleanup before forcing exit.</summary>
    public void Dispose()
    {
        ready.TrySetCanceled();
        try {
            if (process.HasExited) return;
            try {
                process.StandardInput.WriteLine("stop");
                process.StandardInput.Close();
            } catch (IOException) {
                // The service may already have closed its input.
            }
            if (!process.WaitForExit(3000)) {
                process.Kill();
                process.WaitForExit(2000);
            }
        } catch (InvalidOperationException) {
            // Startup can fail before the process has an OS handle.
        } finally {
            process.Dispose();
        }
    }
}
