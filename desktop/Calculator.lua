-- PoB2 expects a graphics host. Provide only the headless callbacks it needs.
arg={}
local input = ...
package.path = "./lua/?.lua;./lua/?/init.lua;./?.lua"
package.cpath = "./?.dll"
package.preload["lcurl.safe"] = function() return {} end
local json = require("dkjson")
local request = json.decode(input)
local xml = require("xml")
local root = assert(xml.ParseXML(request.xml))[1]
local function children(node,tag)
    local list={}
    for _,v in ipairs(node) do
        if type(v)=="table" and v.elem==tag then table.insert(list,v) end
    end
    return list
end
local function active(tag,sub)
    local parent=children(root,tag)[1]
    for _,v in ipairs(children(parent,sub)) do
        if v.attrib.id==(parent.attrib["active"..sub] or "1") then return v end
    end
    error("Missing active set")
end
local settings=children(root,"Build")[1].attrib
local groups=children(active("Skills","SkillSet"),"Skill")
local skills, slots={},{}
for i,g in ipairs(groups) do
    local gems={}
    for j,v in ipairs(children(g,"Gem")) do
        local a=v.attrib
        gems[j]={id=j,name=a.nameSpec,enabled=a.enabled~="false",level=tonumber(a.level)}
    end
    if gems[1] and not g.attrib.source then
        table.insert(skills,{id=i,name=gems[1].name,enabled=g.attrib.enabled~="false" and gems[1].enabled,gems=gems})
    end
end
for _,v in ipairs(children(active("Items","ItemSet"),"Slot")) do
    if tonumber(v.attrib.itemId)>0 then table.insert(slots,v.attrib.name) end
end
local change=request.changes
if not change and not request.batch then
    return json.encode({skills=skills,slots=slots,main=tonumber(settings.mainSocketGroup)})
end

local main, callbacks = nil, {}
function SetMainObject(m) main=m end
function SetCallback(k,v) callbacks[k]=v end
function GetCallback(k) return callbacks[k] end
local function noop() end
for key in ("SetWindowTitle ConExecute ConClear ConPrintf ConPrintTable RenderInit SetClearColor SetDrawLayer SetViewport SetBlendMode SetDrawColor DrawImage DrawImageQuad DrawString NewFileSearch GetCloudProvider SetCursorPos ShowCursor IsKeyDown Copy Paste MakeDir RemoveDir SetWorkDir LaunchSubScript AbortSubScript IsSubScriptRunning SpawnProcess OpenURL SetProfiling TakeScreenshot Restart Exit SetForeground SetDPIScaleOverridePercent NewArtHandle"):gmatch("%S+") do
    _G[key]=noop
end
function GetScreenSize() return 1920,1080 end
function GetScreenScale() return 1 end
function GetCursorPos() return 0,0 end
function GetTime() return 0 end
GetAsyncCount, DrawStringWidth, DrawStringCursorIndex = GetTime, GetTime, GetTime
function GetUserPath() return "./__buildsmith_no_settings__" end
function GetWorkDir() return "." end
GetScriptPath, GetRuntimePath = GetWorkDir, GetWorkDir
function StripEscapes(s) return s:gsub("%^%d",""):gsub("%^x%x%x%x%x%x%x","") end
function NewImageHandle()
    return { Load=noop, Unload=noop, IsValid=function() return true end, IsLoading=noop,
        ImageSize=function() return 1,1 end, SetLoadingPriority=noop, LoadArtRectangle=noop, LoadArtArcBand=noop }
end
function PCall(f,...)
    local function result(ok,...)
        if ok then return nil,... end
        return ...
    end
    return result(pcall(f,...))
end
function LoadModule(name,...)
    local file = name:match("%.lua$") and name or name..".lua"
    return assert(loadfile(file))(...)
end
function PLoadModule(name,...) return PCall(LoadModule,name,...) end

-- Ignore first-run, update and persistence operations in the calculation process.
local open = io.open
io.open = function(path,mode)
    if path=="first.run" or (mode and mode:find("[wa+]")) then return nil end
    return open(path,mode)
end
io.popen, os.execute, os.remove, os.rename = noop, noop, noop, noop
print=noop
dofile("Launch.lua")
main.CheckForUpdate=noop
main:OnInit()
assert(not main.promptMsg,main.promptMsg)
main:OnFrame()
assert(not main.promptMsg,main.promptMsg)
local build = main.main.modes.BUILD
local function stats()
    local out=build.calcsTab.mainOutput
    local result={}
    for key in ("CombinedDPS TotalDPS BleedDPS Speed AverageDamage Life Mana ManaUnreserved Spirit SpiritUnreserved EnergyShield Armour Evasion TotalEHP FireResist ColdResist LightningResist ChaosResist Str Dex Int MovementSpeedMod ReqStr ReqDex ReqInt ManaCost HitChance"):gmatch("%S+") do
        local v=out[key]
        if type(v)=="number" and v==v and math.abs(v)<1e15 then result[key]=v end
    end
    return result
end
local function calculate(change)
    -- Reparse the immutable source for each trial. No changed XML or item state crosses trials.
    root=assert(xml.ParseXML(request.xml))[1]
    settings=children(root,"Build")[1].attrib
    groups=children(active("Skills","SkillSet"),"Skill")
    settings.mainSocketGroup=tostring(change.main)
    local function load()
        wipeGlobalCache()
        main.main:SetMode("BUILD",false,"Comparison",assert(xml.ComposeXML(root)))
        main:OnFrame()
        assert(not main.promptMsg,main.promptMsg)
        assert(build.mainSocketGroup==change.main and build.characterLevel==tonumber(settings.level))
    end
    load()
    local function selectedSkill()
        local skill=build.calcsTab.mainEnv.player.mainSkill
        if not skill.socketGroup then return nil end
        return skill.activeEffect.grantedEffect.name
    end
    local name=selectedSkill()
    if not name then return json.encode({error="skill"}) end
    local before=stats()
    local tree=children(root,"Tree")[1]
    local spec=children(tree,"Spec")[tonumber(tree.attrib.activeSpec) or 1]
    if change.plan then
        local keep={}
        for id in spec.attrib.nodes:gmatch("%d+") do
            if not change.remove[id] then table.insert(keep,id) end
        end
        for _,id in ipairs(change.add) do table.insert(keep,id) end
        spec.attrib.nodes=table.concat(keep,",")
    end
    local skill=change.skill
    if skill then
        local gem=children(groups[skill.group],"Gem")[skill.gem].attrib
        gem.level=tostring(skill.level)
        gem.enabled=tostring(skill.enabled)
    end
    -- Research can request a gem or an isolated item modifier.
    -- Only names resolved in the installed gem data and server-built modifiers are used.
    local support,addition=change.support,change.active
    if support or addition then
        local group=groups[change.main]
        local found
        for _,g in pairs(build.data.gems) do
            local effect=g.grantedEffect
            if g.name==(support or addition).name and g.gameId and effect and
                ((support and effect.support) or (addition and not effect.support and not effect.fromItem and not effect.fromTree)) then
                if found then return json.encode({error="gem"}) end
                found=g
            end
        end
        if not found then return json.encode({error="gem"}) end
        local gem={elem="Gem",attrib={nameSpec=found.name,gemId=found.gameId,variantId=found.variantId,
            level=addition and tostring(addition.level) or "1",quality="0",count="1",enabled="true",enableGlobal1="true",enableGlobal2="true"}}
        if addition then
            local extra={elem="Skill",attrib={enabled="true",mainActiveSkill="1",mainActiveSkillCalcs="1",set1="true",set2="true",set3="true"},gem}
            table.insert(active("Skills","SkillSet"),extra)
        elseif support.replace then
            children(group,"Gem")[support.replace].attrib=gem.attrib
        else
            table.insert(group,gem)
        end
    end
    if change.mod then
        local itemId
        for _,v in ipairs(children(active("Items","ItemSet"),"Slot")) do
            if v.attrib.name==change.mod.slot then itemId=v.attrib.itemId end
        end
        local target
        for _,v in ipairs(children(children(root,"Items")[1],"Item")) do
            if v.attrib.id==itemId then target=v end
        end
        assert(target and type(target[1])=="string")
        target[1]=target[1]:gsub("%s+$","").."\n"..change.mod.line.."\n"
    end
    if change.plan or skill or support or change.mod or addition then load() end
    if support then
        local linked=false
        for _,effect in ipairs(build.calcsTab.mainEnv.player.mainSkill.effectList) do
            if effect.gemData and effect.gemData.name==support.name then linked=true end
        end
        if not linked then return json.encode({error="gem"}) end
    end
    if change.plan then
        for _,id in ipairs(change.add) do assert(build.spec.allocNodes[id],"invalid plan") end
        for id in pairs(change.remove) do assert(not build.spec.allocNodes[tonumber(id)],"invalid plan") end
    end
    if skill then
        local gem=build.skillsTab.socketGroupList[skill.group].gemList[skill.gem]
        if gem.level~=skill.level or gem.enabled~=skill.enabled then return json.encode({error="gem"}) end
    end
    local requiredLevel, partial, mismatch = 0,false,false
    if skill and skill.enabled then requiredLevel=build.skillsTab.socketGroupList[skill.group].gemList[skill.gem].reqLevel or 0 end
    local gear=change.gear
    if gear then
        local items=build.itemsTab
        local item=new("Item"):Item(gear.text)
        if not item.base or not items:IsItemValidForSlot(item,gear.slot) or not items.slots[gear.slot]:IsShown() then return json.encode({error="item"}) end
        items:AddItem(item,true)
        requiredLevel=math.max(requiredLevel,item.requirements.level or 0)
        for _,lines in ipairs({item.explicitModLines,item.implicitModLines,item.enchantModLines}) do
            for _,line in ipairs(lines) do
                if line.extra then partial=true end
            end
        end
        for _,key in ipairs({"Armour","Evasion Rating","Energy Shield"}) do
            local stated=tonumber(gear.text:match("\n"..key..": (%d+)"))
            local parsed=item.armourData and item.armourData[key:gsub(" Rating",""):gsub(" ","")]
            if stated and stated~=parsed then mismatch=true end
        end
        local slot=items.slots[gear.slot]
        slot:SetSelItemId(item.id)
        wipeGlobalCache()
        build.calcsTab:BuildOutput(true)
        assert(slot.selItemId==item.id,"invalid slot")
    end
    if selectedSkill()~=name then return json.encode({error="skill"}) end
    local result={before=before,after=stats(),skill=name,partial=partial,mismatch=mismatch,requiredLevel=requiredLevel}
    if addition then
        -- Keep the original main skill comparison separate from the new skill's own cost.
        local index=#groups+1
        local gem=build.skillsTab.socketGroupList[index].gemList[1]
        if gem.nameSpec~=addition.name or gem.level~=addition.level then return json.encode({error="gem"}) end
        result.requiredLevel=gem.reqLevel or 0
        build.mainSocketGroup=index
        wipeGlobalCache()
        build.calcsTab:BuildOutput(true)
        if selectedSkill()~=addition.name then return json.encode({error="skill"}) end
        result.activeCost=stats().ManaCost
    end
    if change.costs then
        local costs,granted={},{}
        -- Granted skills can cost mana even though their gems cannot be edited.
        for id,group in ipairs(groups) do
            if group.attrib.source and group.attrib.enabled~="false" and #change.costs<32 then
                table.insert(change.costs,id)
            end
        end
        for _,id in ipairs(change.costs) do
            local group=groups[id]
            local gem=group and children(group,"Gem")[1]
            if gem then
                build.mainSocketGroup=id
                wipeGlobalCache()
                build.calcsTab:BuildOutput(true)
                local cost=selectedSkill()==gem.attrib.nameSpec and stats().ManaCost
                if cost and group.attrib.source then
                    table.insert(granted,{name=gem.attrib.nameSpec,mana=cost})
                elseif cost then
                    costs[tostring(id)]=cost
                end
            end
        end
        result.costs=costs
        if #granted>0 then result.granted=granted end
    end
    return json.encode(result)
end
if not request.batch then return calculate(change) end
assert(#request.batch<=8)
local results={}
for i,trial in ipairs(request.batch) do
    local ok,encoded=pcall(calculate,trial)
    results[i]=ok and json.decode(encoded) or {error="trial"}
end
return json.encode(results)
