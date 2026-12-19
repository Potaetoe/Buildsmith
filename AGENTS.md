# Buildsmith

Buildsmith is a personal Windows desktop companion for Path of Exile 2. Keep its source, history, tests and releases independent of PoBo and EtherDesk. Read README.md and desktop/README.md for the current workflow.

## Product decisions

- Use Codex CLI for build reviews. Research other players' strategies with web search, include source links and dates, and explain how each recommendation applies to the imported character.
- Use Path of Building 2 for character imports, sync and versioned passive tree data. The direct GGG OAuth adapter is an inactive prototype. Keep it out of desktop releases.
- Preserve the original character snapshot. Show additions and refunds against the selected plan and keep changes separate from the user's PoB saves. Let the player choose each path.
- Generate PoE2 loot filters and in-game planner files from the selected character and plan. Flag unsupported mappings.
- The first live test case is a level 35 Man at Arms progressing toward Eviscerate and Giant's Blood with two two-handed weapons. Recheck the current import before recommending upgrades.

## Working locally

Use Node.js 22 or later. Run `node --test` from this folder. Use synthetic fixtures and temporary data for automated tests. Keep credentials, character files, exported plans and local review results out of Git and release packages.

On a fresh Windows checkout, run these commands in PowerShell to build and verify the desktop host. Close any running copy before replacing the executable.

```powershell
.\desktop\Build.ps1
Copy-Item -LiteralPath .\desktop\dist\Buildsmith.exe -Destination .\Buildsmith.exe -Force
$test = Start-Process -FilePath .\Buildsmith.exe -ArgumentList '--smoke-test' -WindowStyle Hidden -PassThru -Wait
$test.ExitCode
```

Exit code 0 confirms the desktop smoke test. Open `Buildsmith.exe` for normal use. Report live Codex web review and in-game planner import separately from automated checks. A mocked review or file round trip cannot verify those live steps.
