# Buildsmith desktop host

Open **Buildsmith.exe** in the extracted Buildsmith folder. The host uses a native Windows Forms window with Microsoft Edge WebView2. Its private Node.js process listens only on this PC, on a random port. Closing the window stops that process. Source links you click open in your default browser. Downloads use a Windows Save As dialog.

The host uses the current monitor's working area for the initial window and supports per-monitor DPI changes. For compact windows, open **Library** or **Codex** from the top bar. Press Escape to dismiss a drawer. The passive tree responds to the space in its panel.

## Requirements

- Windows x64, .NET Framework 4.8, Node.js 22 or later and the [WebView2 Evergreen Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).
- The Microsoft WebView2 wrapper and loader components. The launcher checks its local `desktop\sdk` folder, the desktop Office Power Query installation, then the local NuGet package folder. It reads the installed components in place. No changes are made to Office.
- WebView2 stores its own window profile in `%LOCALAPPDATA%\Buildsmith\Desktop`. The character library is separate.

## If Buildsmith reports missing Microsoft components

Open PowerShell in the extracted Buildsmith directory and run the following command.

```powershell
.\desktop\Setup-WebView2.ps1
```

The helper downloads the [Microsoft.Web.WebView2 package](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.2365.46) from NuGet and checks Microsoft Authenticode signatures before installing three files into `desktop\sdk`. It requires internet access. If your organization manages PowerShell scripts, you can instead install the same package into your standard NuGet cache. Keep the WebView2 Evergreen Runtime updated.

## Rebuild and test

Open a PowerShell window in the Buildsmith directory. The included source uses the .NET Framework C# compiler bundled with Windows.

```powershell
.\desktop\Build.ps1
Copy-Item -LiteralPath .\desktop\dist\Buildsmith.exe -Destination .\Buildsmith.exe -Force
$test = Start-Process -FilePath .\Buildsmith.exe -ArgumentList '--smoke-test' -PassThru -WindowStyle Hidden -Wait
$test.ExitCode
```

Exit code 0 means WebView2 rendered the library, character area and agent panels in a hidden window using temporary data. The test closes its local service automatically. Run `node test-support/desktop-check.mjs` from the extracted directory to include the tree and planner using synthetic PoB2 files. It does not run a paid Codex request or interact with the game.

