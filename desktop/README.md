# Buildsmith desktop host

Open **Buildsmith** from Start after running the per-user MSI. The host uses a native Windows Forms window with Microsoft Edge WebView2. Its private Node.js process listens only on this PC, on a random port. Closing the window stops that process. Source links you click open in your default browser. Manual file downloads use a Windows Save As dialog.

The host uses the current monitor's working area for the initial window and supports per-monitor DPI changes. Open **Library** from the top bar to switch builds or manage backups. Press Escape to dismiss a dialog or the Tools menu. The passive tree responds to the space in its panel.

## Requirements

- Windows x64, .NET Framework 4.8 and the [WebView2 Evergreen Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). The installer bundles Node.js. Developers need their own x64 Node.js 22 or later.
- The Microsoft WebView2 wrapper and loader components. The launcher checks its local `desktop\sdk` folder, the desktop Office Power Query installation, then the local NuGet package folder. It reads the installed components in place. No changes are made to Office.
- WebView2 stores its own window profile in `%LOCALAPPDATA%\Buildsmith\Desktop`. The character library is separate.

## If Buildsmith reports missing Microsoft components

For an installed app, repair or reinstall the MSI. To prepare a source checkout, open PowerShell in the Buildsmith repository and run the following command.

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

Exit code 0 confirms the five step buttons, Review actions and read-only loot filter preview loaded in a hidden WebView2 window. The test closes its local service automatically. Run `node test-support/desktop-check.mjs` from the source directory to exercise the passive tree and both planner preview paths using synthetic PoB2 files. It does not run a paid Codex request or interact with the game.

## Package Windows x64

Run from the repository root in Windows PowerShell with the official x64 Node.js distribution. Close any running development copy first.

```powershell
node --test
.\desktop\Setup-WebView2.ps1
.\desktop\Package.ps1
```

The packager uses Windows Installer, MakeCab and the Windows .NET compiler. It verifies the publishers of Node.js and the SDK DLLs. To build offline, use `-NodeLicense` with the matching Node.js LICENSE file and `-WebView2Directory` with the three signed 1.0.2365.46 components. It tests a clean staging folder, then verifies the embedded cabinet, file hashes, shortcut, install scope and upgrade rules. Find the result in `dist\Buildsmith-Setup-x64.msi`. The stage excludes personal data, test fixtures and the inactive GGG adapter.

## Maintaining the patch checklist

For patch coverage updates, inspect the rendered [official forum](https://pathofexile2.com/community/patch-notes/new) in newest order through the league launch, including any earlier pre-release notes. Compare the complete set of IDs with the independent log. Check original and later staff posts before changing correction pairs. Update the dated inventory and league in `lib/patch-index.mjs` and its tests together. Keep community links as discovery leads. Run `node --test test/patch-index.test.mjs test/news.test.mjs test/design.test.mjs` and a live news search against the current import.

## Module responsibilities

Give each module one reason to change. Import the module that owns a capability directly and keep dependencies one-way. Sharing a function across multiple callers is fine. The distribution tests check for cycles and keep research execution out of parsers, validators and views.

| Change | Where to work |
| --- | --- |
| Codex detection or launch | `codex-install.mjs` for availability, `agent.mjs` for execution |
| Search results | `search-events.mjs` for CLI records, `source-links.mjs` for URL validation |
| Review or news contract | The matching `-job.mjs` builds input and `-report.mjs` validates output |
| Preferences and local coaching | `preferences.mjs`, `experiments.mjs`, `settings.js`, `coach.js` and `equipment.js` |
| Character and plan changes | `character-import.mjs`, `build-review.mjs`, `build-ideas.mjs` and `plan-history.mjs` own their respective operations |
| File generation and placement | `game-exports.mjs` coordinates planner and filter exports, `game-files.mjs` owns placement |
| Guided steps | `navigation.js` defines the order. `workflow.js` mounts only the chosen step. `session.js` owns the selected build and request version. |
| Character sync | `pob-client.mjs` starts PoB2. `pob-response.mjs` reads the latest response. `pob-saves.mjs` resolves saves. `character-sync.mjs` checks for conflicts. |
| Manual exports | `game-files.js` lays out the Export step. `planner.js` and `loot-filter.js` own their respective previews. `receipts.js` tracks saved versions. |
| Editor | `tree-plan.js` owns draft rules. `tree-layout.js` projects node positions. `tree-canvas.js` draws the graph. `tree-controls.js` and `tree-search.js` handle interaction. |
| Desktop host | `LocalService.cs` runs Node. `Companion.cs` hosts the window. `BrowserPolicy.cs`, `FileDownload.cs` and `UpdateInstaller.cs` isolate browser navigation, saving and update checks. |

## Code boundaries

- Keep navigation and native file dialogs in the Windows host. Restrict the WebView to the local app. Open public source links in the default browser. See [Microsoft WebView2 security guidance](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/security).
- Keep request validation and cancellation in `server.mjs`. Dispatch commands in `lib/api.mjs`. The review session owns cancellation and progress for one request. The workspace commits validated commands and maintains the sync index. Library reads are detached snapshots. Stage and flush replacements beside their destination and check for external edits before publishing. These checks are optimistic and cannot lock out another writer.
- Give each search its own input, output schema, abort signal and event parser. Never resume a prior conversation. Wait for the child’s streams to close before deleting its working directory. See [Codex non-interactive mode](https://developers.openai.com/codex/noninteractive/) and [Node child process events](https://nodejs.org/api/child_process.html#event-close).
- Wire the application in `app.js`. Keep state in `session.js`, shared markup in `views.js` and report rendering in the `report-*.js` modules. Pass the current report and display state explicitly. Register new modules in the installer and browser allowlists as appropriate. See [JavaScript modules](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Modules).
- Use names to describe actions. Comment on constraints, ownership and surprising failure cases. Use JSDoc for public contracts where the types or side effects need explanation. Keep fixtures synthetic and test the behavior that a comment protects. See [Google’s JavaScript style guide](https://google.github.io/styleguide/jsguide.html#formatting-comments).

## Formatting and comments

Use the repository’s `.editorconfig` and `biome.json` for JavaScript and CSS. With Biome 2.5.15 installed, run `biome format lib public server.mjs test test-support desktop/Check-Upgrade.mjs` to check formatting. Use `--write` to apply it. Formatting has no runtime dependency.

- Document JavaScript contracts with `/** … */` JSDoc. Explain inputs or returns when a name cannot convey their meaning. State any file writes, mutations, consent checks or cancellation behaviour that callers need to handle.
- Use XML `/// <summary>` comments for C# contracts. Use native line comments for implementation constraints in JavaScript, C#, PowerShell and Lua. Keep comments beside the code they explain.
- Use synthetic fixtures. Check that changing filter options leaves the game directory empty, and that an explicit save uses the selected character and saved plan. Confirm that the installer contains only the runtime modules and allowed assets.

## Automatic releases

The Windows workflow runs on pull requests, pushes to main and manual dispatch. A disposable Windows runner installs a synthetic older version, upgrades to the staged installer, checks the Start menu and runs the native smoke tests. It uninstalls the app and checks for leftovers.

For a release, increase the three-part numeric version in `package.json` and merge the tested change to main. Use major and minor numbers up to 255 and a patch number up to 65534. The build derives the launcher, manifest, MSI and release tag from this version. A separate job publishes the tested MSI and SHA-256 file from the current head of main in Potaetoe/Buildsmith. It skips previously released and older versions. Pull requests receive read-only permissions. Preserve published tags and use a new version for corrections.

The installed app checks only the latest stable release in that repository. It accepts the exact `Buildsmith-Setup-x64.msi` asset for a higher version. A matching checksum is required before offering installation and is checked again by the Windows host before closing. Failure leaves the running version available. The automatic check does not require a GitHub account or access to a character.

The pre-release Windows job verifies a per-user upgrade, removal of obsolete files, downgrade rejection and preservation of a synthetic library, backup, planner and filter through uninstall. After a new stable release, a separate hosted Windows job installs the previous public MSI, runs its bundled updater against GitHub, checks its installation signal and uses silent Windows Installer for the upgrade. This delivery check runs after publication. It cannot verify interactive prompts or game imports. To repeat it on a fresh hosted runner, run `desktop\Test-Installed.ps1 -LiveUpgrade -PreviousVersion 0.6.0` from the newer release checkout with Node 24 available.


## Search controls

`search-budget.mjs` holds guided limits. `search-events.mjs` reads incremental CLI events and `search-runner.mjs` applies limits to one process. The progress count uses unique completed events. A start above the limit interrupts the process before storing a report. Tests cover split events, duplicate IDs, excess starts and preservation of fresh citation boundaries. Discovery history holds small source excerpts scoped to one setup. Reuse never adds URLs to the new CLI trace.

## Research and PoB2

Each guided action uses one CLI session. Validate candidate sources before dispatching up to three individual trials plus any passive comparison. The ranking module compares each trial against its own baseline and keeps unsupported results out of the ranking. Changing the per-build priority reuses saved results. New active gems run in an isolated socket group to measure mana cost. Trigger timing and boss effects need an in-game check.

The server prepares a local baseline for character checks. `lib/recommendations.mjs` projects numeric stats and saved group names into the guided request. `lib/simulation.mjs` validates each proposed simulation. Only the internal caller can supply a verified passive target or typed support or modifier. The public comparison route accepts the manual controls only. Model output cannot select a file or supply Lua code. The result is saved with the report after the local checks finish.

## Technique selection

`discovery-plan.mjs` projects prior technique titles, steps, additions and applicability separately from recent evidence. The local comparison can also use older change summaries. `news-ideas.mjs` validates at most five returned technique candidates before selection. Prefer current ideas and eligible reminders, then observed player links and breadth of supporting sites. This is a relevance heuristic. PoB2 independently ranks the selected changes. No follow-up search is scheduled.

## Trial isolation

`trial-batch.mjs` groups independent proposals for a single verification turn. The server validates each plan and passes at most eight changes to the local helper. The Lua adapter loads the engine once per batch and rebuilds the original XML before each change. Check equivalence against standalone trials in forward and reverse order when upgrading PoB2. An unsupported trial stays unranked. On engine failure the runner can retry locally in sequence. Cancellation must reject all pending work.

## Local PoB2 calculations

Build.ps1 also builds the x64 Calculator.exe helper and embeds Calculator.lua. Development runs use desktop/dist. The MSI installs the helper under runtime. The helper uses the player's local PoB2 LuaJIT and modules, which are not redistributed. Use a trusted Windows PoB2 installation. The local adapter implements headless callbacks based on the [PoB2 headless interface](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/dev/src/HeadlessWrapper.lua). Tested with PoB2 0.26.0. Changes to PoB2 internals can require an adapter update.

The server resolves the linked XML from known save folders, validates the saved plan, and sends JSON over a pipe. The worker runs with PoB2 as its working directory. It has a 25 second timeout, skips PoB2 updates and does not persist the comparison. Normal application permissions apply. The worker is not a sandbox. To verify a release with PoB2 installed, compare baseline life, attributes and resistances with the save. Check an item, a gem, a passive plan, and all three together. Confirm the original XML and library are unchanged.
