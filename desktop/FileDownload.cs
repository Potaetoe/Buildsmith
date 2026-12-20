using System;
using System.IO;
using System.Linq;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

/// <summary>Prompts for a destination only for supported file exports from this desktop session.</summary>
internal static class FileDownload
{
    private static readonly string[] Extensions = { ".filter", ".build", ".txt", ".json" };

    internal static void Prompt(Form owner, Uri site, bool enabled, CoreWebView2DownloadStartingEventArgs args)
    {
        args.Handled = true;
        string filename = Path.GetFileName(args.ResultFilePath);
        string extension = Path.GetExtension(filename).ToLowerInvariant();
        if (!enabled || !args.DownloadOperation.Uri.StartsWith("blob:" + site.AbsoluteUri, StringComparison.Ordinal)
            || !Extensions.Contains(extension)) {
            args.Cancel = true;
            return;
        }

        // Defer until the WebView event returns so the native dialog has its own message loop.
        var deferral = args.GetDeferral();
        try {
            owner.BeginInvoke((Action)(() => {
                try {
                    using (var dialog = new SaveFileDialog {
                        FileName = filename, Filter = "Buildsmith (*" + extension + ")|*" + extension,
                        AddExtension = true, DefaultExt = extension.Substring(1),
                        OverwritePrompt = true, RestoreDirectory = true
                    }) {
                        if (dialog.ShowDialog(owner) == DialogResult.OK &&
                            String.Equals(Path.GetExtension(dialog.FileName), extension, StringComparison.OrdinalIgnoreCase)) {
                            args.ResultFilePath = dialog.FileName;
                        } else {
                            args.Cancel = true;
                        }
                    }
                } catch {
                    args.Cancel = true;
                } finally {
                    deferral.Complete();
                }
            }));
        } catch (InvalidOperationException) {
            args.Cancel = true;
            deferral.Complete();
        }
    }
}
