using System;
using System.Diagnostics;
using System.IO;
using System.Security.Cryptography;
using System.Text.RegularExpressions;

/// <summary>Verifies a staged desktop update and starts the installer after app shutdown.</summary>
internal sealed class UpdateInstaller
{
    internal readonly string DirectoryPath = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Buildsmith", "Updates");
    private string pending;

    /// <summary>Only the local service may signal an update. Never use a path from the WebView.</summary>
    internal bool TryPrepare(string folder, string expectedHash)
    {
        if (pending != null || !Regex.IsMatch(folder, @"\ABuildsmith-[A-Za-z0-9]{6}\z")) return false;
        try {
            string file = Path.Combine(DirectoryPath, folder, "Buildsmith-Setup-x64.msi");
            foreach (var entry in new[] { DirectoryPath, Path.GetDirectoryName(file), file }) {
                if ((File.GetAttributes(entry) & FileAttributes.ReparsePoint) != 0) return false;
            }
            using (var sha = SHA256.Create())
            using (var stream = File.OpenRead(file)) {
                if (stream.Length <= 0 || stream.Length > 256L * 1024 * 1024) return false;
                var actual = BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "");
                if (!String.Equals(actual, expectedHash, StringComparison.OrdinalIgnoreCase)) return false;
            }
            pending = file;
            return true;
        } catch (Exception) {
            // Keep the app open for another download if Windows cannot verify the file.
            return false;
        }
    }

    internal void LaunchPending()
    {
        if (pending == null) return;
        var exe = Path.Combine(Environment.SystemDirectory, "msiexec.exe");
        using (Process.Start(new ProcessStartInfo(exe, "/i \"" + pending + "\" /passive /norestart") {
            UseShellExecute = false, WorkingDirectory = Environment.SystemDirectory
        })) { }
    }
}
