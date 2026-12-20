using System;
using System.Diagnostics;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

/// <summary>Keeps WebView2 on the local app and sends user-selected public links to Windows.</summary>
internal static class BrowserPolicy
{
    internal static void Configure(CoreWebView2 core, Uri startup, Uri site, Form owner)
    {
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
        core.NavigationStarting += (sender, args) => {
            if (args.Uri != startup.AbsoluteUri && args.Uri != site.AbsoluteUri) args.Cancel = true;
        };
        core.FrameNavigationStarting += (sender, args) => { args.Cancel = true; };
        core.PermissionRequested += (sender, args) => { args.State = CoreWebView2PermissionState.Deny; };
        core.NewWindowRequested += (sender, args) => OpenSource(owner, args);
    }

    private static void OpenSource(Form owner, CoreWebView2NewWindowRequestedEventArgs args)
    {
        args.Handled = true;
        Uri link;
        if (owner.Disposing || owner.IsDisposed || !args.IsUserInitiated
            || !Uri.TryCreate(args.Uri, UriKind.Absolute, out link)
            || link.Scheme != Uri.UriSchemeHttps || link.UserInfo.Length != 0
            || link.HostNameType != UriHostNameType.Dns || link.IsLoopback || !link.IsDefaultPort) return;
        try {
            Process.Start(new ProcessStartInfo(link.AbsoluteUri) { UseShellExecute = true });
        } catch {
            MessageBox.Show(owner, "Could not open this link in your default browser.", "Buildsmith");
        }
    }
}
