# Buildsmith for Windows

Buildsmith is a Windows companion for Path of Exile 2. Import a character from Path of Building 2 (PoB2), choose a goal and plan your next upgrades. You can save a loot filter and an in-game build planner without running a Codex search.

## Start here

Close older copies and run **Buildsmith-Setup-x64.msi** from [GitHub Releases](https://github.com/Potaetoe/Buildsmith/releases/latest) or a local build. Open **Buildsmith** from Start. The unsigned x64 installer includes Node.js and the WebView2 SDK components. It requires the [WebView2 Evergreen Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). See [desktop setup](desktop/README.md) for local builds.

Use the numbered steps in any order. Opening a step does not use Codex or write game files.

1. **Character** — Check the selected character and source date. To add another character, choose **Import from PoB2**, pick a save, review its details and select **Import and continue**. **Try sample** uses the included level 22 example.
2. **Goal** — Choose a preset or describe your target. Add your skill rotation for packs and bosses, then choose **Save and continue**.
3. **Review** — Read the local Quick check and any saved results. Optionally use **Improve my build**, **What changed?** or **What am I missing?** to start a live Codex search. Each live check uses your Codex allowance.
4. **Passives** — Click a connected node to add it and right-click to refund. Choose **Save plan** to keep your selection in Buildsmith. Your PoB2 save stays intact.
5. **Export** — Select **Preview .build** to check the planner or review the loot filter highlights. Choose **Save to PoE2** or download the file. Select the saved build in the game’s Build Planner and refresh **Options → Game → Item Filter** to select your filter.

**Manual builds and samples** can use the local check, research, gear comparison and loot filter. The interactive tree and planner need the passive and skill IDs of an imported character. You can go directly to Export with an unchanged character.

### If your character is missing

Choose **Import from PoB2 → Open PoB2** if available. In PoB2, open **Import/Export Build**, authorize with Path of Exile if prompted and choose your league and character. Import **Passive Tree and Jewels**, then **Items and Skills**. Save with **Ctrl+S**, return to Buildsmith and choose **Rescan**. You can also open **File or code** for a one-time snapshot.

### Local tools and preferences

**Library** switches builds, imports backups and opens the archive. **Tools** holds comparisons, sources, edit history and build management. The gear icon opens **Settings**.

- **Quick check** reads saved values on this PC. Verify old totals in the game. Use **Log a test** to track a change or **Did this help?** to rate a tip.
- **Tools → Compare gear** compares English item text against a saved slot. Choose a priority and review both gains and losses. These are item values. They cannot predict total damage or whether the item is safe to equip.
- **Settings** controls PoB2 sync and on-demand Codex access. These start on. Turn off live checks for local planning. Sharing results of linked trials, applying compatible passives and saving game files automatically each start off. Custom trials, measurements and private trial notes remain local.
- Each build has its own quick check focus, gear priority, filter focus and stage. For an Eviscerate goal you can switch off the level 41 planner milestone.
- **Restore last save** previews the previous library for all builds. Restoring leaves game files alone and pauses sync until you save Settings or restart. A single previous save is for recovery. Keep separate backups for longer history.

## Compare your whole build

Save your character in PoB2 with **Ctrl+S**. Open **Tools → Compare build**, choose a skill and select one or more changes. **Calculate** runs the installed Windows PoB2 engine on a copy. You can also paste an item in **Compare gear** and choose **Test in my build**.

- Replace one equipped item with complete English clipboard text. Check unmatched modifiers and weapon compatibility in PoB2.
- Change the level of one saved gem or turn it on or off. To add other gems, edit a copy in PoB2 first.
- Test the saved passive plan against the imported tree at your current level. Select new attribute or variant choices in PoB2 before comparing. Check that you have the points.
- The result uses the selected skill and saved combat settings. Check boss conditions, requirements and weapon sets in PoB2. The figures do not simulate your rotation. Changes to your notes or manual text fields are not used in place of the saved XML.

This feature uses no AI, account, network or game input. If a recent game import has no matching local XML, choose **Import from PoB2** and import the saved PoB2 file directly. Buildsmith checks for a matching save before each comparison. Repeating the last calculation can reuse an in-memory result.

## Choose your next step

**Review** reopens saved answers for free. **Passives** shows the plan. **Tools → Compare build** can test changes on a copy. A historical report is read-only. A matched link proves the page appeared in the search record. Verify the claim on that page.

- In a current result, open **Compare rotations**. Confirm the inferred steps, select a measured gem change and edit either sequence. Each listed use counts once. Unknown costs produce partial totals. Add repeated uses explicitly. **Track charges or Rage** uses your own observed gains and spending to show the minimum starting amount and net change. The calculation excludes time, expiry, caps, recovery and triggered damage. These temporary edits stay on the current screen.
- For a gear target choose **Test a replacement** and paste the full English item. The comparison checks that the slot, skill and baseline match. Check lost stats even when the new item reaches the target.
- **Saved for later** checks minimum Strength, Dexterity, Intelligence and free Spirit when specified. The last saved PoB2 totals can differ from the game. A missing total keeps the reminder pending.

## Guided checks and saved evidence

Open **Review** to see the latest result or choose a question. Reopening a result uses no Codex allowance. Expand **Run another check** to start a new request.

| Check | Target web actions | Stop threshold |
| --- | ---: | ---: |
| What changed? | 4 | 6 |
| What am I missing? | 5 | 12 |
| Improve my build | 4 | 10 |

The live counter measures completed Codex web events, including page opens and finds. One event can include multiple queries. Buildsmith stops the CLI on the first observed excess and keeps your prior report. Work may already be in flight. This is not a billing cap. No automatic retry runs. The separate Explore game news and Find player builds tools do not use these limits.

For 24 hours, up to six source summaries from observed links can help another guided check on the same character, patch, plan, goal and rotation. The count shows notes passed to Codex. It cannot show which notes the model used. These summaries are model interpretations. The new search still needs live evidence. Older findings stay in discovery history for context and duplicate checks.

## How Buildsmith finds a new technique

**What am I missing?** compares your routine with saved player techniques. It highlights up to three skills with fewer prior findings and asks for different approaches to damage, defence and resource use within the existing five-action target. One search request can return two backup ideas alongside three primary ideas. Buildsmith filters repeats, checks requirements and prefers current options with matching player links. PoB2 still sees at most three distinct options. If the player labels both packs and bosses in the saved rotation, an explicit timing change and test for one encounter are compared with that routine. Ambiguous proposals are checked against both. A shorter answer is possible when evidence is weak.

Six detailed reports are retained per category. As technique reports expire, up to sixteen older reports can leave brief reminders to avoid repeating a known change. These reminders cannot serve as fresh evidence. Expired reports from earlier versions cannot be recovered automatically.

## How research checks suggestions

With a matching PoB2 save, each of the three guided checks measures the selected skill and current stats first. Codex receives the baseline, gem groups, equipped slot names and the usual gameplay context. Your XML file and local path stay on the PC. Live research uses your Codex allowance. Local calculations add no web searches.

**What am I missing?** and **Improve my build** ask Codex for up to three distinct options in one request each. Buildsmith checks the sources and runs supported options separately on a copy. **What changed?** stays focused on relevant patch effects. It can return no change. Expand **See PoB2 numbers** for a full comparison.

**Settings → Rank improvements** changes the order of saved comparisons locally, without starting another search. Balanced puts negative resistance gaps first, then sorts by the larger percentage gain in effective hit pool or main skill DPS. Defence first favors effective hit pool after resistance gaps. Damage first favors main skill DPS. Future ideas, unconfirmed sources, warnings and measured trade-offs can stay unranked. A hypothetical extra modifier may require a different item. Check real costs, sockets and available points before spending.

New active gems can be checked for mana cost. Timing and boss effects stay unranked. Gem changes, support links and isolated gear modifiers can be tested alongside a separate passive comparison. The passive comparison starts from the saved plan so you can see the effect of just the new picks. If the plan cannot be tested, those picks stay out of the plan.

An extra modifier assumes the rest of the equipment stays the same. Use **Compare gear** and **Test in my build** for an actual replacement. Confirm sockets, support availability, point budget and requirements. PoB2 cannot establish patch history, availability of specific gear, or performance of a rotation in combat. Current stats alone do not verify a tip. If the calculator or matching save is missing, live research can still run and shows the limitation.

## What can I try next?

- **What changed?** compares changes to the game with your imported skills, equipment, passives and goal. Look for the short answer and supporting links. When available, **Last PoB2 refresh** shows fields changed by a local import separately from patch effects. “No impact confirmed” applies only to the evidence found.
- **What am I missing?** looks for something other players do differently. Compare the proposed interaction, PoE2 rule, prerequisites, tradeoff and repeatable test with your setup. Verify requirements in PoB2 and the game. Future options cannot add passive points through this check.
- **Compare with my build** shows what would change, the requirements and how to test the idea.

Each check starts a live Codex request with gameplay details, the saved rotation, goal, available plan changes and relevant findings. **Review** shows the latest decision. Expand the evidence, test or previous findings for details. You can stop a search while it runs.

Keep your rotation up to date. Describe packs and bosses on separate lines in the order you use skills. Buildsmith reads the saved routine, without watching gameplay. When a technique repeats your routine, setup or prior discoveries, the search looks for alternatives. Buildsmith skips duplicates within the same request. A technique check can find no new interaction.

### Saved for later

When a player guide demonstrates a technique suited to your goal but you lack a required skill, item or level, **What am I missing?** can save it automatically. Open **Review → Saved for later** to see the missing requirements, original sources and **Stop tracking**. This list survives other searches and restarts. For an immediate suggestion that requires a new gem or item, choose **Save for later** to track that addition in your setup. Removing a reminder keeps the research history.

Buildsmith checks the imported level, equipped gems and named gear locally on refresh. For manual builds it checks your edited fields. **Ready to recheck** means those milestones match. The next **What am I missing?** search asks Codex to verify the interaction, patch, attributes, resources and other constraints using fresh evidence. An eligible technique can then move to the current recommendation. No background Codex calls or automatic plan edits occur. The model receives up to twelve tracked summaries per check with eligible entries first.

Buildsmith keeps up to six dated summaries per search type per build, including useful findings from earlier setups. It favors stronger findings when space runs out. Each check can reuse up to seven summaries and public links as leads. Setup changes flag older results for verification. Earlier reports cannot apply changes. A weaker result alone does not retract a finding. Existing libraries pick up available reports on the next successful check.

## Install and update

The installer puts Buildsmith in `%LOCALAPPDATA%\Programs\Buildsmith` for the current Windows account. It reuses your existing Buildsmith library, including one created with the ZIP version. Remove the old extracted application folder at your convenience after you verify your builds. Preserve any files you saved there yourself.

Buildsmith checks public GitHub releases at startup and every six hours while open. These requests send no build or account details. Offline checks never block startup. Choose **Check for updates** in the library to see your version and retry. If a newer stable release is available, choose **Download update**. Buildsmith checks the installer size and GitHub's SHA-256 digest before offering **Close & install**. Save your edits first. Open Buildsmith again from Start after Windows Installer finishes.

The checksum detects an incomplete or altered download. The installer does not carry a publisher signature. Updates trust the GitHub repository and its release process. Windows may identify the publisher as unknown. Uninstall from **Settings > Apps > Installed apps**. The installer leaves your library and exported game files in place.

## Review this character

**Library → Check Codex** checks the CLI installation, account status and capabilities without a model call. **Improve my build** starts one live Codex request. It asks for current player examples, ranked upgrades, a practical test and up to three adjacent ordinary passive choices. The report shows the sources and search count. A failed search preserves the previous report.

Buildsmith checks the suggested IDs against the installed PoB2 tree. With automatic application enabled or after **Apply to plan**, compatible additions are merged into your saved plan without refunding points or changing your imported character. The summary explains what was added, skipped or left unchanged. Unsaved tree edits and conflicting plans are protected. **Apply to plan** can reuse eligible suggestions from a previous live review without a new search. **Undo plan changes** restores the previous allocation while that review still matches the plan. Earlier exports remain on disk.

Choose **Find player builds** for advice without changing your passive plan. A dated campaign guide is distinguished from a live CLI result.

The signed-in Windows account needs access to its normal Codex state directory and network. If a restricted launch reports access denied, open Buildsmith from Start in your signed-in session. Do not copy access tokens or account files. If the CLI is missing, use the setup link below.

## Compare passive allocations

Guided reviews suggest ordinary passives only. Ascendancy points have their own budget. You can refund and reassign as many as your imported PoB2 tree shows spent. Buildsmith cannot infer completed trials or unspent points from level. After earning more, allocate them in PoB2 and refresh the import. Free selections and implicit starts do not increase the budget.

If an older suggestion spent extra Ascendancy points, use **Undo plan changes** when available. Otherwise open **Passives**, check the imported allocation and choose **Replace saved plan**. The old plan is kept in History. A conflicting plan cannot be exported until you resolve it.

Open **Passives** on an imported PoE2 character. Buildsmith reads the graph, node details and supported artwork from the installed PoB2 tree version. It keeps implicit start nodes, quest bonuses and unmapped IDs separate from spent points. The panel lists the changes and lets you locate them. Hover for modifiers, scroll to zoom, drag to pan or search by name or numeric ID. Gold marks retained nodes, green marks additions and red marks refunds.

Use **Compare** to switch between your current character, a saved plan, suggestions and available earlier imports. In your plan, click an adjacent node to add it and right-click to refund. The app checks connectivity and exclusive choices. It does not spend points, automatically find paths, calculate DPS or verify every in-game requirement. Verify weapon sets, available points, jewel exceptions and variant selections in PoB2. A change involving a selectable attribute is a written recommendation until you choose it in game.

**Save plan** keeps your target in Buildsmith. Automatic file saving is optional. Select **Apply to plan** to accept an earlier Codex review or **Save suggestion** to use an included campaign suggestion. As you reimport, points you have taken disappear from the outstanding additions. Newly allocated points are retained when possible. Conflicts are flagged for comparison. Sync pauses while the tree is open to keep the displayed snapshot stable. Switch back to Character to refresh. The full desktop library retains tree plans and their history. Individual JSON plan backups cover editable fields and sources only.

## Game files

With automatic file saving enabled, saving a plan or applying or undoing compatible changes can write both files. A background sync never generates files. Buildsmith uses the Windows Documents location and checks local OneDrive locations as a fallback.

| File | Destination under Documents | How to use it |
| --- | --- | --- |
| `.build` | `My Games\Path of Exile 2\BuildPlanner` | Select the named build inside the PoE2 planner. |
| `.filter` | `My Games\Path of Exile 2` | Refresh and select it in **Options > Game > Item Filter**. |

Buildsmith creates the planner subfolder inside an existing game folder as needed. It reuses identical files and preserves older or edited files. Expand the save result for paths, names and warnings. If the folder is unavailable, launch PoE2 once and reopen Buildsmith. You can retry or download the files separately. No game settings are changed.

**Preview .build** on Export uses the saved target, or the character if there is no target. On **Passives** it previews the selected comparison. Review the passive count, skill links, equipment hints and warnings. For an Eviscerate goal, the level 41 milestone is enabled by default. Changing it creates a separate version. Set planner and filter defaults in Settings. Granted skills and unsupported mappings are reported. The planner cannot represent a third weapon set.

**Compare .build** loads the passives from another planner file at your selected target level. Your character's skills, equipment and weapon sets stay separate. Review differences before saving. Incomplete imports are rejected.

The export uses [GGG’s experimental version 1 format](https://www.pathofexile.com/developer/docs/game). A successful round trip checks structure and ID mapping. The game client makes the final compatibility check.

## How sync works

On Character, Review, Sources and History with sync enabled, Buildsmith checks PoB2 locally at startup, on focus and about every four seconds. It pauses while a dialog or Codex request is active. It does not poll GGG. To update from the game, reimport the character in PoB2. Buildsmith uses the newest single-character response that PoB2 writes to its installation directory. Other PoB2 requests can replace this temporary file. A list alone has insufficient data for a gear review. Import one character at a time and let it appear in the library before switching. If unavailable, save with **Ctrl+S** and choose the XML under **Import from PoB2**.

- Standard folders are `%APPDATA%\Path of Building Community (PoE2)` and `Documents\Path of Building (PoE2)\Builds`, including OneDrive Documents. For portable installations set `BUILDSMITH_POB2_HOME` to the trusted PoB2 install directory and `BUILDSMITH_POB2_DIR` to the saved builds directory before launching. The Open PoB2 button starts the installed executable in the installation directory.
- Selecting a listed XML save links that file. Save over the same file in PoB2 to sync it. **File or code** imports a one-time snapshot. A planned XML can differ from the game character. Imported PoB2 configuration totals reflect the saved conditions. A local comparison runs the engine separately.
- A GGG character is matched by a local key derived from its ID. Separate XML files have their own keys. Only linked, unchanged setups refresh automatically. If you changed class, level, equipment, skills or passives, **Refresh** shows the incoming fields before replacing them. A refresh preserves goals, rotation and notes. Missing fields clear outdated equipment and skills. Use **History** to restore the earlier plan. Archived characters stay archived.
- The matching installed PoB2 tree supplies passive names and ascendancy labels when available. IDs that cannot be resolved are flagged. Verify active weapon sets, alternate allocations and conditional modifiers in PoB2.
- A new automatic import starts with a blank goal. During a manual import, you can choose to carry over the current goal. For a patch 1.0 Perforate character between levels 30 and 40 using a two-handed sword, the included campaign report combines saved player research with weapon comparisons from that import. It is dated and can become stale. A fresh search replaces it.

## Review and privacy

The app uses PoB2’s existing GGG import. Only authorize inside PoB2. Buildsmith never needs your session cookie, password, PoB2 settings, OAuth token or its own GGG client. The sync process reads the last character response, matching installed tree data and selected builds locally. It can check one XML save within 90 seconds of that response. The class, level, at least four rare item names and 90% of passive IDs must match before it includes the configured PoB2 totals. It stores the character label, source time, equipment, skills, passives and plan on your PC. Keep your library and exports private.

**Improve my build** sends the imported setup, game, patch, configuration totals when available, warnings, current goal and eligible adjacent nodes. It excludes the character name, source path, account IDs, raw export, personal notes, prior messages and unrelated plans. Sync never starts a paid request.

## Explore game news

Choose **Review → More searches → Explore game news** for a live search based on your imported setup, saved plan and goal. Codex checks league changes, hotfixes and corrections and independently searches guides, Reddit, videos and community databases. The counter shows completed searches and recognizable topics from CLI events. A search can take up to ten minutes. Stop it to keep your last report.

Start with the ideas. Compare the requirements, tradeoffs and test against your character. Expand supporting sources to distinguish releases and announcements from player demonstrations, discoveries and theories. AI experiments are proposals. A matching URL confirms that a link appeared in the search record. Check the page itself for the claim and staff attribution.

**Save idea to notes** includes citations. **Create experimental copy** keeps the current snapshot, plan and report in a separate build disconnected from sync. For compatible passive suggestions, **Apply to plan** validates the saved choices against the matching PoB2 tree. **Undo plan changes** restores the previous plan. These actions regenerate game files only when automatic saving is enabled. You still choose equipment and skills yourself.

Open **Patch checklist and corrections** to compare a fresh search with the [GGG forum sorted by newest](https://pathofexile2.com/community/patch-notes/new). Use a JavaScript-enabled browser to read the originals. The December 19, 2026 checklist covers all 20 Conquerors of Wraeclast patch threads visible from the launch notes through 1.0.0c Hotfix 5. It includes short topic labels and links to both sides of checked corrections. Codex interpretations are labeled separately.

**Observed** means Codex returned a dated release summary and its search record contained the link. **Cached** means the result came from an earlier same-league report. **Unconfirmed** and **Missing** identify gaps. Even a full match cannot establish every edit, announcement or staff reply. Check **Research coverage and gaps** before relying on an interaction.

Patch checks and general news searches compare the [Waypost index](https://waypost.gg/poe-2/patch-notes) with the previous successful check. Buildsmith stores fingerprints of versioned summaries locally. New links and revisions give Codex a starting point for searches of Reddit, Maxroll, Mobalytics, community forums and other sources. Waypost receives no character fields, account data or cookies. **What changed?** sends changed leads and the last relevant check date when available. **What am I missing?** skips the patch inventory and looks for up to three distinct interactions. Only **Explore game news** sends previous coverage and the full index. If the index is unavailable, the dated checklist and Codex search still work.

Community reports can identify useful techniques and possible patch effects. They cannot confirm an official change. Edits on Waypost may be editorial, and some GGG amendments may never appear there. Buildsmith checks on demand. It does not scrape the forum through WebView2 or start background model requests.

## Find player builds

Select a character and open **Review → More searches → Find player builds**. No guide link, export, search query or player name is required. Buildsmith uses the signed-in Codex CLI with live web search. It asks for recent player setups, leveling advice, useful interactions, patch conflicts and requirements. It keeps different games and versions separate. Each run is started by you. There is no background polling.

**Review** groups findings by what to try now, what to save for later and mechanics to check. Open a source link to check the original. **Save tip to notes** proposes an attributed note. A new search updates matching links and retains other saved sources. A warning appears when the active character has changed since the last report.

**Review starter changes** shows the included suggestion without a new model call. Select the fields you want and choose **Apply selected**. **History** can restore a previous version. **Duplicate build** gives you a separate copy to experiment with.

## Make a PoE2 loot filter

Opening **Export** or changing either selector gives a preview. Save explicitly to write the file. Automatic weapon selection reads your current skills first, followed by gear, rotation and goals. The campaign preset uses your recorded level to prioritize nearby two-handed sword bases. Endgame starts at level 65 by default. Change either selector if your character is progressing differently.

- A **red triangle** marks current or upcoming two-handed sword bases and rare two-handed swords.
- A **pink star** flags unique Sanctuary Swords for a possible Greentusk and level 11 or higher uncut skill gems for Eviscerate.
- **Lavender borders** flag one-handed swords. **Cyan circles** flag amulets to check for attributes.
- **Gold diamonds** highlight crafting materials, including physical weapon crafting options.

The filter keeps all drops visible. It cannot evaluate unidentified modifiers or guarantee an upgrade. Rebuild it after changing your gear, skills or level. This generator is for Path of Exile 2 only.

Use **Download .filter** for a manual copy. If PoE2 reports a parsing error, retain your previous filter and note the reported line.

## Codex setup and privacy

Use a current signed-in Codex CLI. If needed, follow [OpenAI’s CLI setup instructions](https://developers.openai.com/codex/cli/) and run `codex login` in PowerShell. Check `codex login status` under the same Windows account. Fresh searches use your Codex allowance. Buildsmith supplies a fixed task and relevant build data such as skills, gear, goals and passives. Previous conversations are excluded. Search terms may be sent to search providers. Keep personal or confidential information out of these fields.

Each guided check starts a fresh, ephemeral Codex CLI session with web search and its own response schema. One session can perform multiple searches. A duplicate does not start a second request. The search count measures completed search events, not cost. Manually copying labeled source fields, saving tips, reviewing existing reports and generating filters work without a model.

The web runner requires a completed search event from Codex. When the CLI supplies returned URLs, source links are matched to them. If the CLI omits the URL list, the report flags that limitation. Open links to check the supporting facts. A failed or cancelled search preserves the last successful report. If Windows blocks the CLI, open Buildsmith.exe under your usual signed-in account and check that the CLI can start there.

## Interface conventions

All sections use one navigation order, shared headings, action styles, keyboard focus, spacing and status colors. Define theme values once in `public/style.css` and reuse them in the tree canvas. Keep the same name for an action in every view. Cover additions in `test/design.test.mjs`.

Lay out panels by available space. The library opens in a dialog. The step labels stack on narrow windows. Controls wrap, short windows scroll and the tree resizes with its panel and display scale. Test narrow, wide, tall and short windows at multiple scale factors. See [Fluent design tokens](https://fluent2.microsoft.design/design-tokens), [Windows responsive design](https://learn.microsoft.com/en-us/windows/apps/design/layout/responsive-design) and [consistent navigation](https://www.w3.org/WAI/WCAG22/Understanding/consistent-navigation).

## Data and backups

Buildsmith stores your library in `%LOCALAPPDATA%\Buildsmith\PoE2\builds.json` and keeps the previous write in `builds.json.bak`. Copy the folder while the application is closed to keep all history. To move an older PoE2 plan, use **Tools → Manage build → Back up build → Buildsmith backup (.json)** and then **Library → Import backup**. A single-build backup contains editable fields and source text. Copy the whole library to retain tree plans and history. A full folder backup preserves the sync link and any legacy conversation history.

The library limit is 32 MiB with up to 80 sources, 60 revisions and 60 recent activity entries per build. Character XML and decompressed PoB2 exports are capped at 4 MiB. The [developer instructions](https://github.com/Potaetoe/Buildsmith/blob/main/desktop/README.md) cover the automated tests, packaging and release process.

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

