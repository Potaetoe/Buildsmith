using System;
using System.IO;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;

/// <summary>Exercises the guided WebView without requesting research or saving game files.</summary>
internal sealed class DesktopSmoke
{
    private readonly CoreWebView2 core;
    private readonly Func<bool> stopping;

    internal DesktopSmoke(CoreWebView2 core, Func<bool> stopping)
    {
        this.core = core;
        this.stopping = stopping;
    }

    private async Task WaitForAsync(string condition, string error)
    {
        for (int attempt = 0; attempt < 80; attempt++) {
            if (stopping()) throw new OperationCanceledException();
            if (await core.ExecuteScriptAsync(condition) == "true") return;
            await Task.Delay(100);
        }
        throw new TimeoutException(error);
    }

    private async Task ClickAsync(string selector)
    {
        var script = "(() => { const button = document.querySelector('" + selector + "');" +
            " if (!button || button.disabled) return false; button.click(); return true; })()";
        if (await core.ExecuteScriptAsync(script) != "true") {
            throw new InvalidOperationException("Control unavailable: " + selector);
        }
    }

    private Task SelectStepAsync(string step)
    {
        return ClickAsync("#main nav.steps [data-act=tab][data-value=" + step + "]");
    }

    private async Task PreviewPlannerAsync(string selector)
    {
        await ClickAsync(selector);
        await WaitForAsync("!!document.querySelector('dialog[open] .planner-result pre')?.textContent",
            "The in-game planner preview did not load.");
        if (await core.ExecuteScriptAsync("!!document.querySelector('dialog[open] .file-status')") == "true") {
            throw new InvalidOperationException("The planner preview attempted to save a file.");
        }
        await ClickAsync("dialog[open] [data-act=close]");
    }

    internal async Task RunAsync(bool includeTree)
    {
        await WaitForAsync("!!(document.querySelector('#side button') && document.querySelector('#main nav.steps'))",
            "The library and guided steps did not load.");
        var order = await core.ExecuteScriptAsync(
            "[...document.querySelectorAll('#main nav.steps [data-act=tab]')].map(b => b.dataset.value)" +
            ".join(',') === 'overview,goal,discoveries,tree,export'");
        if (order != "true") throw new InvalidOperationException("The guided steps are missing or out of order.");

        await SelectStepAsync("goal");
        await SelectStepAsync("discoveries");
        // Saved reports can collapse the controls. Open the disclosures without starting a live check.
        await WaitForAsync(@"['impact','techniques'].every(mode => {
            const button = document.querySelector('[data-act=explore-news][data-value='+mode+']');
            for (let n = button?.closest('details'); n; n = n.parentElement.closest('details')) n.open = true;
            return button?.getBoundingClientRect().width > 0;
        }) && !document.querySelector('#agent,#request,#ask,[data-act=toggle-agent]')",
            "Guided build checks did not load.");
        Console.WriteLine("Both guided build checks are available without a chat interface.");

        await SelectStepAsync("export");
        await WaitForAsync("!!document.querySelector('#loot-preview [data-act=download-filter]:enabled')",
            "The loot filter preview did not load.");
        if (await core.ExecuteScriptAsync("!!document.querySelector('#loot-preview .file-status')") == "true") {
            throw new InvalidOperationException("The loot filter preview attempted to save a file.");
        }
        Console.WriteLine("Loot filter preview passed.");

        if (includeTree) {
            await PreviewPlannerAsync("#main [data-act=planner]");
            await SelectStepAsync("tree");
            await WaitForAsync("document.querySelector('#tree-panel canvas')?.getBoundingClientRect().width > 200" +
                " && !!document.querySelector('[data-pt=export]:enabled')", "The native passive tree did not load.");
            await PreviewPlannerAsync("[data-pt=export]:enabled");
            Console.WriteLine("Native passive tree and in-game planner preview passed.");
        }
        Console.WriteLine("Buildsmith desktop smoke test passed.");
    }

    internal static void RemoveTestLibrary(string profile)
    {
        foreach (string leaf in new[] { "builds.json", "builds.json.bak", "builds.json.tmp" }) {
            try {
                File.Delete(Path.Combine(profile, "test-data", leaf));
            } catch (IOException) {
                // A locked test file should not block application shutdown.
            }
        }
    }
}
