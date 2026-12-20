using System;
using System.IO;
using System.Linq;
using System.Reflection;

/// <summary>Resolves the managed WebView2 wrappers and their matching native loader.</summary>
internal static class WebViewSdk
{
    private static readonly Version MinimumVersion = new Version("1.0.2365.46");
    private static readonly string[] Assemblies = {
        "Microsoft.Web.WebView2.Core", "Microsoft.Web.WebView2.WinForms"
    };

    private static bool IsSupported(string directory, string name)
    {
        var id = AssemblyName.GetAssemblyName(Path.Combine(directory, name + ".dll"));
        return id.Name == name && id.Version >= MinimumVersion
            && BitConverter.ToString(id.GetPublicKeyToken()) == "2A-8A-B4-80-44-D2-60-1E";
    }

    /// <summary>Registers assembly resolution before any WebView2 types load. Returns the loader directory.</summary>
    internal static string Register(string home)
    {
        string office = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
            @"Microsoft Office\root\Office16\ADDINS\Microsoft Power Query for Excel Integrated\bin");
        string package = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
            @".nuget\packages\microsoft.web.webview2", MinimumVersion.ToString());
        foreach (var directory in new[] { Path.Combine(home, "desktop", "sdk"), office, package }) {
            bool nuget = Directory.Exists(Path.Combine(directory, @"lib\net45"));
            string managed = nuget ? Path.Combine(directory, @"lib\net45") : directory;
            string native = nuget ? Path.Combine(directory, @"runtimes\win-x64\native") : directory;
            try {
                if (!File.Exists(Path.Combine(native, "WebView2Loader.dll"))) continue;
                if (!Assemblies.All(name => IsSupported(managed, name))) continue;
            } catch (IOException) {
                continue;
            } catch (BadImageFormatException) {
                continue;
            } catch (UnauthorizedAccessException) {
                continue;
            }
            AppDomain.CurrentDomain.AssemblyResolve += (sender, args) => {
                var id = new AssemblyName(args.Name);
                if (!Assemblies.Contains(id.Name)) return null;
                return Assembly.LoadFrom(Path.Combine(managed, id.Name + ".dll"));
            };
            return native;
        }
        return null;
    }
}
