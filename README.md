# Buildsmith 0.4 for Windows · Path of Exile 2

Buildsmith runs in its own Windows desktop window. It reads your Path of Building 2 imports and saves, keeps a separate editable plan, researches other players with Codex and generates a loot filter from that plan. Your PoB2 installation, account settings and game files stay unchanged during sync.

## Start here

1. Extract the complete ZIP. Open **Buildsmith.exe**. Keep the files together. This personal build is unsigned. Windows x64, Node.js 22 or later and Microsoft WebView2 are required. See [desktop setup](desktop/README.md) if the launcher reports a missing component.
2. If a recent PoB2 character response is available, the character appears automatically. Verify the source date. Otherwise choose **My characters → Open PoB2**. In PoB2 open **Import/Export Build**, authorize with Path of Exile if prompted, choose your league and character and import **Passive Tree and Jewels** and **Items and Skills**.
3. Return to Buildsmith. Choose **Rescan** if the dialog is open. Select the character or save to inspect the imported fields. **Save only** keeps everything local. **Review with Codex** asks for prioritized upgrades, current player examples and one practical test. Separate imports appear in the sidebar.
4. Open **Loot filter** to regenerate a filter after a gear, level or skill change. The included level 35 campaign filter is an optional starting point for bleed into Eviscerate.

## Review this character

Choose **Check Codex** in the left sidebar to check the native CLI, its account status, structured output support and any host restrictions. Those checks use no model calls. **Run live review** starts one Codex request using the imported character and web search. **Review with Codex** on the character does the same when Web search is enabled. Look under **Research** for the result, source links and search count. A dated campaign guide is distinguished from a completed live CLI review. A failed search leaves the previous report intact.

The signed-in Windows account needs access to its normal Codex state directory and network. If a restricted launch reports access denied, open the extracted desktop application directly in your signed-in session. Do not copy access tokens or account files. If the CLI is missing, use the setup link below.

## Compare passive allocations

Open **Passive tree** on an imported PoE2 character. Buildsmith reads the graph, node details and supported artwork from the installed PoB2 tree version. It keeps implicit start nodes, quest bonuses and unmapped IDs separate from spent points. The panel lists the changes and lets you locate them. Hover for modifiers, scroll to zoom, drag to pan or search by name or numeric ID. Gold marks retained nodes, green marks additions and red marks refunds.

Use **Compare** to switch between your current character, a saved plan, suggestions and available earlier imports. In your plan, click an adjacent node to add it and right-click to refund. The app checks connectivity and exclusive choices. It does not spend points, automatically find paths, calculate DPS or verify every in-game requirement. Verify weapon sets, available points, jewel exceptions and variant selections in PoB2. A change involving a selectable attribute is a written recommendation until you choose it in game.

**Save suggestion** or **Save plan** keeps a target in Buildsmith. As you reimport, points you have taken disappear from the outstanding additions. Newly allocated points are retained when possible. Conflicts are flagged for comparison. Sync pauses while the tree is open to keep the displayed snapshot stable. Switch back to Overview to refresh. The full desktop library retains tree plans and their history. Individual JSON plan backups cover editable fields and sources only.

## PoE2 Build Planner

1. Open **Passive tree**, select the desired comparison, then choose **Export to PoE2**. On the Overview screen **Export .build** uses the saved target, or current passives when none is saved.
2. Check the passive count, skill links, equipment hints and warnings. For the Eviscerate goal, leave the level 41 milestone enabled if you want it in your plan. Granted skills and unsupported mappings are reported. The planner cannot represent a third weapon set.
3. Use **Save to PoE2** if your Windows BuildPlanner folder is detected. Otherwise choose **Download .build** and save the file in `Documents\My Games\Path of Exile 2\BuildPlanner`. Select it in the game's planner. Each distinct plan gets a new filename. The game applies guidance only.
4. **Compare a .build** loads another planner file at your selected target level. This comparison uses mapped passive allocations. Your character's skills, equipment and weapon-set assignments stay separate. Review differences before saving. Incomplete imports are rejected.

The export uses [GGG’s experimental version 1 format](https://www.pathofexile.com/developer/docs/game). A successful round trip checks structure and ID mapping. The game client makes the final compatibility check.

## How sync works

Outside the tree view, Buildsmith checks PoB2 locally at startup, on focus and about every four seconds. It pauses while a dialog or Codex request is active. It does not poll GGG. To update from the game, reimport the character in PoB2. Buildsmith uses the newest single-character response that PoB2 writes to its installation directory. Other PoB2 requests can replace this temporary file. A list alone has insufficient data for a gear review. Import one character at a time and let it appear in the sidebar before switching. If unavailable, save with **Ctrl+S** and choose the XML under **My characters**.

- Standard folders are `%APPDATA%\Path of Building Community (PoE2)` and `Documents\Path of Building (PoE2)\Builds`, including OneDrive Documents. For portable installations set `BUILDSMITH_POB2_HOME` to the trusted PoB2 install directory and `BUILDSMITH_POB2_DIR` to the saved builds directory before launching. The Open PoB2 button starts the installed executable in the installation directory.
- Selecting a listed XML save links that file. Save over the same file in PoB2 to sync it. **File or code** imports a one-time snapshot. A planned XML can differ from the game character. Imported PoB2 configuration totals reflect the saved conditions. The app does not run the calculation engine.
- A GGG character is matched by a local key derived from its ID. Separate XML files have their own keys. Only linked, unchanged setups refresh automatically. If you changed class, level, equipment, skills or passives, **Refresh** shows the incoming fields before replacing them. A refresh preserves goals, rotation and notes. Missing fields clear outdated equipment and skills. Use **History** to restore the earlier plan. Archived characters stay archived.
- The matching installed PoB2 tree supplies passive names and ascendancy labels when available. IDs that cannot be resolved are flagged. Verify active weapon sets, alternate allocations and conditional modifiers in PoB2.
- The first synced Master at Arms can inherit the Eviscerate goal from the example. For a patch 1.0 Perforate character between levels 30 and 40 using a two-handed sword, the included campaign report combines saved player research with weapon comparisons from that import. It is dated and can become stale. A fresh search replaces it.

## Review and privacy

The app uses PoB2’s existing GGG import. Only authorize inside PoB2. Buildsmith never needs your session cookie, password, PoB2 settings, OAuth token or its own GGG client. The sync process reads the last character response, matching installed tree data and selected builds locally. It can check one XML save within 90 seconds of that response. The class, level, at least four rare item names and 90% of passive IDs must match before it includes the configured PoB2 totals. It stores the character label, source time, equipment, skills, passives and plan on your PC. Keep your library and exports private.

The dedicated **Review with Codex** action sends the imported setup, game, patch, configuration totals when available, warnings and current goal. With web search enabled the review can also use eligible adjacent nodes. It excludes the character name, source path, account IDs, raw export, personal notes, prior messages and unrelated plans. Review answers are advisory. Use normal chat for proposed edits to your plan. Sync never starts a paid request.

## Find player builds

Choose a character and click **Find player builds**. No guide link, export, search query or player name is required. Buildsmith uses the signed-in Codex CLI with live web search. It asks for recent player setups, leveling advice, useful interactions, patch conflicts and requirements. It keeps different games and versions separate. Each run is started by you. There is no background polling.

For a targeted question, leave **Web search** on and type a goal in chat. For example,

> Find players using bleed Perforate until Eviscerate. Compare how they keep Frenzy charges on bosses without adds. Keep my current weapon sets and propose one change for Act 2.

**Research** groups findings by what to try now, what to save for later and mechanics to check. Open a source link to check the original. **Save tip to notes** proposes an attributed note. A new search updates matching links and retains other saved sources. A warning appears when the active character has changed since the last report.

**Review starter changes** shows the included suggestion without a new model call. Select the fields you want and choose **Apply selected**. **History** can restore a previous version. **Duplicate build** gives you a separate copy to experiment with.

## Make a PoE2 loot filter

Choose **Loot filter**. Automatic weapon selection reads your current skills first, followed by gear, rotation and goals. The campaign preset uses your recorded level to prioritize nearby two-handed sword bases. Endgame starts at level 65 by default. Change either selector if your character is progressing differently.

- A **red triangle** marks current or upcoming two-handed sword bases and rare two-handed swords.
- A **pink star** flags unique Sanctuary Swords for a possible Greentusk and level 11 or higher uncut skill gems for Eviscerate.
- **Lavender borders** flag one-handed swords. **Cyan circles** flag amulets to check for attributes.
- **Gold diamonds** highlight crafting materials, including physical weapon crafting options.

The filter keeps all drops visible. It cannot evaluate unidentified modifiers or guarantee an upgrade. Rebuild it after changing your gear, skills or level. This generator is for Path of Exile 2 only.

When the standard Windows game folder is detected, choose **Save to PoE2**. Buildsmith creates a new filter file and refuses to overwrite another file. If you prefer, use **Download .filter** and put the file directly in the folder opened by the in-game folder button. In PoE2, open **Options → Game → Item Filter**, refresh and select the filter. If the game reports a parsing error, retain your previous filter and note the reported line.

## Codex setup and privacy

Use a current signed-in Codex CLI. If needed, follow [OpenAI’s CLI setup instructions](https://developers.openai.com/codex/cli/) and run `codex login` in PowerShell. Check `codex login status` under the same Windows account. Fresh searches use your Codex allowance. The CLI receives the build fields, your request, recent conversation and optional selected source excerpts. Search terms may be sent to search providers. Keep personal or confidential information out of these fields.

**Web search** starts enabled. Turning it off still uses Codex, with saved context only. The optional **Draft & review** mode then makes two calls to the same model. That review is a second pass, not a game simulation. Manually copying labeled source fields, saving tips, reviewing existing reports and generating filters work without a model.

The web runner requires a completed search event from Codex. When the CLI supplies returned URLs, source links are matched to them. If the CLI omits the URL list, the report flags that limitation. Open links to check the supporting facts. A failed or cancelled search preserves the last successful report. If Windows blocks the CLI, open Buildsmith.exe under your usual signed-in account and check that the CLI can start there.

## Data and backups

Buildsmith stores your library in `%LOCALAPPDATA%\Buildsmith\PoE2\builds.json` and keeps the previous write in `builds.json.bak`. Copy the folder while the application is closed to keep all history and chat. To move an older PoE2 plan, use **Export → Buildsmith backup** in the old version and **Import backup** here. A single-build backup contains the plan and source text. A full folder backup preserves the sync link and chat history.

The library limit is 32 MiB with up to 80 sources, 60 revisions and 30 chat exchanges per build. Character XML and decompressed PoB2 exports are capped at 4 MiB. Run `node --test` in the extracted folder for the regression suite. The tests use simulated CLI responses. With a matching character available, `Buildsmith.exe --smoke-tree` checks the native tree and planner preview in an isolated temporary library, with no model request or game write. The desktop build steps are in [desktop/README.md](desktop/README.md).

This product isn't affiliated with or endorsed by Grinding Gear Games in any way.

## Reference links

- [Path of Building Community for PoE2](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/releases)
- [PoB2 character import](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/dev/src/Classes/ImportTab.lua)
- [PoB2 API response handling](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/dev/src/Classes/PoEAPI.lua)
- [GGG character data reference](https://www.pathofexile.com/developer/docs/reference#type-Character)
- [GGG item filter syntax](https://www.pathofexile.com/item-filter/about)
- [NeverSink’s PoE2 installation instructions](https://github.com/NeverSinkDev/NeverSink-Filter-for-PoE2)
- [PoE2DB sword bases](https://poe2db.tw/us/Two_Hand_Swords)
- [PoE2DB Greentusk](https://poe2db.tw/us/Greentusk)

