/* =========================================================
   Game bootstrap: input, camera-locked loop, HUD, inventory,
   surface-resource mining and world reset.
   ========================================================= */

(function () {
  "use strict";

  const { CONFIG, FEATURE, TERRAIN, TERRAIN_META } = Wilds;

  const MINING_RANGE = 2;
  const PICKUP_RADIUS = CONFIG.TILE_SIZE * 0.8;
  const CAGE_LIVE_LIMIT = 10;
  const BASE_MINING_DURATION_MS = 650;
  const HAND_MINING_MULTIPLIER = 4;
  const ITEM_DETAIL_TIMEOUT_MS = 7000;
  const MOB_DEATH_ANIMATION_MS = 800;
  const SOLID_FEATURE = Symbol("solid ground feature");
  const CULLING_SHOTS = 200;
  const CULLING_SECONDS = 7;
  const MINIMAP_SCALE = 4;
  const MAP_SCALE = 8;
  const ORE_COLORS = new Map([
    [FEATURE.COAL,"#151b1c"],[FEATURE.SILICA,"#bef6fa"],
    ...Wilds.MINERALS.map(m=>[m.feature,m.color])
  ]);
  const MAP_COLORS = Object.freeze({
    ocean: "#2d6470",
    grass: "#5c7f47",
    rock: "#6c6a5f",
    unknown: "#0a130d",
  });

  const CROP_MINING = "crop";
  const MINING_RULES = {
    tree: { feature: FEATURE.TREE, tool: "axe", sound: "playChop", drops: [["wood", 3], ["sapling", 1]] },
    coal: { feature: FEATURE.COAL, tool: "pickaxe", sound: "playMine", drops: [["coal", 1]] },
    silica: { feature: FEATURE.SILICA, tool: "pickaxe", sound: "playMine", drops: [["silica", 1]] },
    dirt: { terrain: TERRAIN.GRASS, tool: "shovel", sound: "playDig", drops: [["dirt", 1]], bonusDrop: ["wheat_seed", 1, 0.25] },
    sand: { terrain: TERRAIN.OCEAN, tool: "shovel", sound: "playDig", drops: [["fine_sand", 1]], once: true },
    rock: { terrain: TERRAIN.ROCK, tool: "pickaxe", sound: "playMine", drops: [["rock", 1]] },
  };
  for(const {id,feature,tier} of Wilds.MINERALS) {
    MINING_RULES[id]={feature,tier,tool:"pickaxe",sound:"playMine",drops:[[id,1]]};
  }
  const MINING_BY_FEATURE = new Map(), MINING_BY_TERRAIN = new Map();
  for (const [kind, rule] of Object.entries(MINING_RULES)) {
    if (rule.feature != null) MINING_BY_FEATURE.set(rule.feature, kind);
    else MINING_BY_TERRAIN.set(rule.terrain, kind);
  }

  const HARVEST_TOOLS = new Set(["axe", "pickaxe", "shovel", "hoe"]);
  const creativeCategoryFor = item => {
    if (item.placeType) return "fixtures";
    if (item.maxDurability > 0 && !item.unbreakable) return HARVEST_TOOLS.has(item.toolType) ? "tools" : "equipment";
    return "materials";
  };
  const CREATIVE_ITEM_GROUPS = { tools: [], equipment: [], materials: [], fixtures: [] };
  let fastestMiningSpeed = 1;
  for (const item of Object.values(Wilds.ITEMS)) {
    CREATIVE_ITEM_GROUPS[creativeCategoryFor(item)].push(item);
    fastestMiningSpeed = Math.max(fastestMiningSpeed, Number(item.speedMultiplier) || 1);
  }

  const worldActionFor = item => {
    if (!item) return null;
    if (item.worldUse) return item.worldUse;
    if (item.weaponType === "bow") return "bow";
    if (item.toolType === "hoe") return "till";
    if (item.plant) return "plant";
    if (item.throwable === "blg") return "gift";
    return item.placeType ? "place" : null;
  };
  const FARM_WORLD_ACTIONS = new Set(["till", "plant", "fertilize", "waterSoil"]);
  const SINGLE_TILE_FOOTPRINT = [[0, 0]];
  const SHORT_CLICK_MS = 280;

  const MOB_TYPES = Object.freeze({
    small_fish:Object.freeze({name:"小鱼",maxHealth:30,speed:34,monster:false,aquatic:true,drops:[["raw_fish",1]]}),
    shark:Object.freeze({name:"鲨鱼",maxHealth:120,speed:44,monster:false,aquatic:true,damage:25,drops:[["deep_sea_gills",1]]}),
    sheep: Object.freeze({ name: "羊", maxHealth: 80, speed: 22, monster: false, drops: [["wool", 1], ["raw_mutton", 1]] }),
    algorithm_chicken: Object.freeze({ name: "算法鸡", maxHealth: 50, speed: 30, monster: false, drops: [["algorithm_chicken_leg", 1]] }),
    pig: Object.freeze({ name: "猪", maxHealth: 100, speed: 22, monster: false, drops: [["raw_pork", 1]] }),
    spider: Object.freeze({ name: "蜘蛛", maxHealth: 100, speed: 28, monster: true, attack: "melee", damage: 15, drops: [["spider_leg", 1]] }),
    dark_lucian: Object.freeze({name:"黑化卢锡安",maxHealth:100,speed:26,monster:true,attack:"culling",damage:10,drops:[["lucian_holy_gun",1]]}),
    enderman: Object.freeze({ name: "末影人", maxHealth: 90, speed: 30, monster: true, attack: "melee", damage: 30, drops: [["enderman_portal_fragment", 1]] }),
    zombie: Object.freeze({ name: "僵尸", maxHealth: 70, speed: 28, monster: true, attack: "melee", damage: 15, drops: [["zombie_elbow", 1]] }),
    savage_archer: Object.freeze({ name: "野人射手", maxHealth: 55, speed: 22, monster: true, attack: "ranged", damage: 25, drops: [["silk", 1]] }),
  });

  const MOVEMENT_CODES = new Set([
    "KeyW",
    "KeyA",
    "KeyS",
    "KeyD",
    "ArrowUp",
    "ArrowDown",
    "ArrowLeft",
    "ArrowRight",
    "ShiftLeft",
    "ShiftRight",
  ]);

  const PREVENT_SCROLL_CODES = new Set([
    "ArrowUp",
    "ArrowDown",
    "ArrowLeft",
    "ArrowRight",
    "Space",
  ]);

  const SKILL_KEY_ROWS = [
    ["Escape", ..."1234567890".split("").map(key => "Digit" + key)],
    ["Tab", ..."QWERTYUIOP".split("").map(key => "Key" + key)],
    [..."ASDFGHJKL".split("").map(key => "Key" + key)],
    ["ShiftLeft", ..."ZXCVBNM".split("").map(key => "Key" + key), "ShiftRight"],
    ["Space", "ArrowLeft", "ArrowUp", "ArrowDown", "ArrowRight"],
  ];
  const SKILL_KEY_LABELS = {
    Escape: "Esc", Tab: "Tab", ShiftLeft: "Shift", ShiftRight: "Shift", Space: "空格",
    ArrowLeft: "←", ArrowUp: "↑", ArrowDown: "↓", ArrowRight: "→",
  };
  const FIXED_KEYS = {
    Escape: "退出", Tab: "按键切换", Space: "暂停",
    KeyW: "向上", KeyA: "向左", KeyS: "向下", KeyD: "向右",
    ArrowUp: "向上", ArrowLeft: "向左", ArrowDown: "向下", ArrowRight: "向右",
    ShiftLeft: "奔跑", ShiftRight: "奔跑", KeyM: "地图", KeyG: "进出矿洞",
  };

  // Higher overlays come first. Gameplay state and audio don't depend on this list.
  const GAME_PANELS = {
    exitConfirmation: { overlay: "exitConfirmOverlay", layered: true },
    skillKeyboard: { overlay: "skillKeyboard", layered: true },
    summoner: { overlay: "summonerOverlay" },
    map: {
      overlay: "mapOverlay",
      onClose(game) {
        game.mapPortalTarget = null;
        game.mapDragging = false;
        game.worldMapCanvas.classList.remove("is-dragging");
      },
    },
    backpack: {
      overlay: "backpackOverlay",
      onClose(game) {
        game.swapSelection = null;
        game.creativePick = null;
        game.bagButton.setAttribute("aria-expanded", "false");
        game.selectedSlot = null;
        game.renderInventory();
        game.syncHeldStats();
      },
    },
    workbench: {
      overlay: "workbenchOverlay",
      onClose(game) { game.workbenchFeedback.textContent = ""; },
    },
    storage: {
      overlay: "storageOverlay",
      onClose(game) { game.panelSelection = null; game.storageObject = null; },
    },
    furnace: {
      overlay: "furnaceOverlay",
      onClose(game) { game.panelSelection = null; game.furnaceObject = null; },
    },
    stele: { overlay: "steleOverlay" },
  };
  const GAME_PANEL_NAMES = Object.keys(GAME_PANELS);

  function skillKeyLabel(code) {
    return SKILL_KEY_LABELS[code] || code.replace(/^(Key|Digit)/, "");
  }

  function visitNewColumns(left, right, oldLeft, oldRight, visit) {
    for (let x = left; x <= Math.min(right, oldLeft - 1); x++) visit(x);
    for (let x = Math.max(left, oldRight + 1); x <= right; x++) visit(x);
  }

  class FarmPlots extends Map {
    activeKeys = new Set();
    orderedActiveKeys = null;
    drawOrder = new Map();
    nextDrawOrder = 0;

    set(key, plot) {
      if (!this.has(key)) this.drawOrder.set(key, this.nextDrawOrder++);
      const active = Boolean((plot.soil && !plot.wet) ||
        (plot.crop && (plot.growth < 3 || plot.crop === "sapling")));
      if (active && !this.activeKeys.has(key)) {
        this.activeKeys.add(key);
        this.orderedActiveKeys = null;
      } else if (!active && this.activeKeys.delete(key)) this.orderedActiveKeys = null;
      return super.set(key, plot);
    }

    delete(key) {
      if (this.activeKeys.delete(key)) this.orderedActiveKeys = null;
      this.drawOrder.delete(key);
      return super.delete(key);
    }

    clear() {
      super.clear();
      this.activeKeys.clear();
      this.orderedActiveKeys = null;
      this.drawOrder.clear();
      this.nextDrawOrder = 0;
    }

    growingOrDryingKeys() {
      // Preserve planting order when a maturing tree changes light for later plots.
      return this.orderedActiveKeys ??= [...this.activeKeys]
        .sort((a, b) => this.drawOrder.get(a) - this.drawOrder.get(b));
    }

    plotsInTiles(left, top, right, bottom) {
      const visible = [];
      for (let y = top; y <= bottom; y++) {
        for (let x = left; x <= right; x++) {
          const key = x + "," + y;
          const plot = this.get(key);
          if (plot) visible.push([this.drawOrder.get(key), plot]);
        }
      }
      return visible.sort((a, b) => a[0] - b[0]).map(entry => entry[1]);
    }
  }

  function randomUint32() {
    if (globalThis.crypto && typeof globalThis.crypto.getRandomValues === "function") {
      const buffer = new Uint32Array(1);
      globalThis.crypto.getRandomValues(buffer);
      return buffer[0];
    }

    return (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
  }

  function randomSeedText() {
    return (randomUint32() >>> 0).toString(16).toUpperCase().padStart(8, "0");
  }

  function seedNumberFromText(text) {
    // Keep the original short hexadecimal seeds compatible, then support
    // any Chinese/English/numeric text seed by hashing it deterministically.
    if (/^[0-9a-fA-F]{1,8}$/.test(text)) {
      return parseInt(text, 16) >>> 0;
    }

    let hash = 0x811c9dc5;
    for (const character of text) {
      const code = character.codePointAt(0);
      hash ^= code;
      hash = Math.imul(hash, 0x01000193);
    }
    return hash >>> 0;
  }

  function formatCoordinate(value) {
    const sign = value < 0 ? "−" : "+";
    return sign + String(Math.abs(value)).padStart(4, "0");
  }

  function seedFromLocation() {
    try {
      const raw = new URLSearchParams(window.location.search).get("seed");
      if (raw && raw.length > 0) return raw;
    } catch (error) {
      // A restrictive file:// environment can reject URL parsing.
    }

    return null;
  }

  function storeSeedInLocation(seedText) {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("seed", seedText);
      window.history.replaceState(null, "", url);
    } catch (error) {
      // The seed still lives in memory if history is unavailable.
    }
  }

  class Game {
    constructor() {
      this.canvas = document.getElementById("game");
      this.viewport = document.getElementById("viewport");
      this.cavePrompt=document.getElementById("cavePrompt");
      this.caveDestination=document.getElementById("caveDestination");
      this.revivalSigil=document.getElementById("revivalSigil");
      this.revivalArc=document.getElementById("revivalArc");
      this.revivalSeconds=document.getElementById("revivalSeconds");
      this.startScreen = document.getElementById("startScreen");
      this.seedInput = document.getElementById("seedInput");
      this.startGameButton = document.getElementById("startGameBtn");
      this.minimapCanvas = document.getElementById("minimap");
      this.minimapCtx = this.minimapCanvas.getContext("2d");
      this.minimapCtx.imageSmoothingEnabled = false;
      this.seedCode = document.getElementById("seedCode");
      this.newWorldBtn = document.getElementById("newWorldBtn");
      this.terrainChip = document.getElementById("terrainChip");
      this.terrainName = document.getElementById("terrainName");
      this.coordReadout = document.getElementById("coordReadout");
      this.startHint = document.getElementById("startHint");
      this.sceneFlash = document.getElementById("sceneFlash");

      this.mapOverlay = document.getElementById("mapOverlay");
      this.closeMapButton = document.getElementById("closeMap");
      this.worldMapCanvas = document.getElementById("worldMap");
      this.worldMapCtx = this.worldMapCanvas.getContext("2d");
      this.worldMapCtx.imageSmoothingEnabled = false;
      this.mapRespawnCoords = document.getElementById("mapRespawnCoords");
      this.mapExploredCount = document.getElementById("mapExploredCount");
      this.creativeFlightHint = document.getElementById("creativeFlightHint");
      this.switchGameModeButton = document.getElementById("switchGameMode");
      this.exitConfirmOverlay = document.getElementById("exitConfirmOverlay");
      this.returnCreativeAfterDeathButton = document.getElementById("returnCreativeAfterDeath");
      this.mapActionHint = document.getElementById("mapActionHint");
      this.deathOverlay = document.getElementById("deathOverlay");
      this.respawnButton = document.getElementById("respawnButton");
      this.deathNewGameBtn = document.getElementById("deathNewGameBtn");
      this.deathHint = document.getElementById("deathHint");
      this.deathTitle = document.getElementById("deathTitle");
      this.deathNoRespawn = document.getElementById("deathNoRespawn");

      this.gameClockBox = document.getElementById("gameClockBox");
      this.gameClock = document.getElementById("gameClock");
      this.dayCount = document.getElementById("dayCount");
      this.phaseLabel = document.getElementById("phaseLabel");

      this.vitalsPanel = document.getElementById("vitalsPanel");
      this.statePill = document.getElementById("statePill");
      this.stateLabel = document.getElementById("stateLabel");
      this.healthValue = document.getElementById("healthValue");
      this.oxygenValue = document.getElementById("oxygenValue");
      this.satietyValue = document.getElementById("satietyValue");
      this.healthFill = document.getElementById("healthFill");
      this.oxygenFill = document.getElementById("oxygenFill");
      this.satietyFill = document.getElementById("satietyFill");
      this.healthTrack = document.getElementById("healthTrack");
      this.oxygenTrack = document.getElementById("oxygenTrack");
      this.satietyTrack = document.getElementById("satietyTrack");
      this.gameToast = document.getElementById("gameToast");
      this.foodRestriction = document.getElementById("foodRestriction");
      this.sleepOverlay = document.getElementById("sleepOverlay");

      this.hotbar = document.getElementById("hotbar");
      this.bagButton = document.getElementById("bagButton");
      this.backpackOverlay = document.getElementById("backpackOverlay");
      this.backpackGrid = document.getElementById("backpackGrid");
      this.creativeCatalogue = document.getElementById("creativeCatalogue");
      this.creativeItemGrid = document.getElementById("creativeItemGrid");
      this.creativeCategories = document.getElementById("creativeCategories");
      this.closeBackpackButton = document.getElementById("closeBackpack");
      this.sortBackpackButton = document.getElementById("sortBackpack");
      this.workbenchOverlay = document.getElementById("workbenchOverlay");
      this.closeWorkbenchButton = document.getElementById("closeWorkbench");
      this.recipeList = document.getElementById("recipeList");
      this.workbenchFeedback = document.getElementById("workbenchFeedback");
      this.steleOverlay = document.getElementById("steleOverlay");
      this.storageOverlay = document.getElementById("storageOverlay");
      this.chestGrid = document.getElementById("chestGrid");
      this.chestEquipmentGrid = document.getElementById("chestEquipmentGrid");
      this.chestBackpackGrid = document.getElementById("chestBackpackGrid");
      this.closeStorageButton = document.getElementById("closeStorage");
      this.furnaceOverlay = document.getElementById("furnaceOverlay");
      this.furnaceBackpackGrid = document.getElementById("furnaceBackpackGrid");
      this.furnaceEquipmentGrid = document.getElementById("furnaceEquipmentGrid");
      this.furnaceFuel = document.getElementById("furnaceFuel");
      this.furnaceFeedback = document.getElementById("furnaceFeedback");
      this.closeFurnaceButton = document.getElementById("closeFurnace");
      this.closeSteleButton = document.getElementById("closeStele");
      this.steleTitle = document.getElementById("steleTitle");
      this.steleText = document.getElementById("steleText");
      this.itemDetail = document.getElementById("itemDetail");
      this.itemDetailName = document.getElementById("itemDetailName");
      this.itemDetailType = document.getElementById("itemDetailType");
      this.itemDetailDescription = document.getElementById("itemDetailDescription");
      this.itemDetailCount = document.getElementById("itemDetailCount");
      this.itemDetailMax = document.getElementById("itemDetailMax");
      this.itemDetailDurabilityRow = document.getElementById("itemDetailDurabilityRow");
      this.itemDetailDurability = document.getElementById("itemDetailDurability");
      this.itemDetailDurabilityMax = document.getElementById("itemDetailDurabilityMax");

      this.keys = new Set();
      this.started = false;
      this.elapsed = 0;
      this.lastFrameTime = 0;
      this.lastTileX = null;
      this.lastTileY = null;
      this.lastTerrain = null;
      this.lastHealthText = null;
      this.lastOxygenText = null;
      this.lastSatietyText = null;
      this.lastDiving = null;
      this.lastClockText = null;
      this.lastClockDay = null;
      this.lastClockPhase = null;
      this.hintHidden = false;
      this.satietyGraceRemaining = CONFIG.SATIETY_GRACE_HOURS;
      this.running = true;
      this.paused = false;
      this.pauseOverlay = document.getElementById("pauseOverlay");
      this.skillKeyboard = document.getElementById("skillKeyboard");
      this.skillKeyboardGrid = document.getElementById("skillKeyboardGrid");
      this.summonerOverlay = document.getElementById("summonerOverlay");
      this.summonerStatus = document.getElementById("summonerStatus");
      this.summonerSpells = document.getElementById("summonerSpells");
      document.getElementById("closeSummoner").addEventListener("click", () => this.closeGamePanel("summoner"));
      this.summonerSpells.addEventListener("click", event => {
        const spell = event.target.closest("[data-spell]");
        if (spell && this.summoner?.select(spell.dataset.spell)) this.renderInventory();
      });
      document.getElementById("closeSkillKeyboard").addEventListener("click", () => this.toggleSkillKeyboard());
      document.getElementById("resumeGame").addEventListener("click",()=>this.togglePause());

      this.inventory = new Wilds.Inventory();
      this.sessionMode = "survival";
      this.gameMode = "survival";
      this.creativeCategory = "tools";
      this.creativePick = null;
      // Keep the first held slot empty; the starting scroll belongs in slot two.
      this.inventory.addEquipment("creation_scroll");
      this.inventory.swap({ area: "equipment", index: 0 }, { area: "equipment", index: 1 });
      this.inventoryButtons = { equipment: [], backpack: [], accessories: [] };
      this.accessoryGrid=document.getElementById("accessoryGrid");
      this.accessoryStatus=document.getElementById("accessoryStatus");
      this.recipeDetail=document.getElementById("recipeDetail");
      this.heldSlotIndex = 0;
      this.swapSelection = null;
      this.panelSelection = null;
      Object.defineProperty(this,"selectedSlot",{
        get:()=>({area:"equipment",index:this.heldSlotIndex}),
        set:value=>{if(value?.area==="equipment" && Number.isInteger(value.index) && value.index>=0 && value.index<8)this.heldSlotIndex=value.index;},
      });
      this.lastSlotClick = null;
      this.backpackOpen = false;
      this.workbenchOpen = false;
      this.steleOpen = false;
      this.storageOpen = false;
      this.furnaceOpen = false;
      this.storageObject = null;
      this.furnaceObject = null;
      this.itemDetailTimer = 0;

      this.drops = [];
      this.dropSequence = 0;
      this.mobs = [];
      this.mobSequence = 0;
      this.projectiles = [];
      this.giftEffects = [];
      this.mobSpawnTimer = 0;
      this.animalTarget = 3;
      this.monsterTarget = 3;
      this.nextAttackAt = 0;
      this.sleeping = false;
      this.sleepTimer = 0;
      this.sleepTimeout = 0;
      this.toastTimer = 0;
      this.foodPress = null;
      this.suppressSlotClickUntil = 0;
      this.combatMusicUntil = 0;
      this.audio = new Wilds.AudioDirector();
      this.placedObjects = new Map();
      this.placedObjectTiles = new Map();
      this.activeRespawnSteles = new Set();
      this.placedObjectSequence = 0;
      this.lastPlayerSafe = null;
      this.explored = new Set();
      this.exploredRadius = 18;
      this.lastExploredTileX = null;
      this.lastExploredTileY = null;
      this.baseRespawn = null;
      // The destination selected for the current death.
      this.respawn = null;
      this.lastDeath = null;
      this.mapOpen = false;
      this.mapPortalTarget = null;
      this.isDead = false;
      this.mapCamX = 0;
      this.mapCamY = 0;
      this.mapDragging = false;
      this.mapDragLastX = 0;
      this.mapDragLastY = 0;
      this.minimapAccumulator = 0;
      this.pointerTile = null;
      this.pointerClientX = 0;
      this.pointerClientY = 0;
      this.pointerInside = false;
      this.pointerId = null;
      this.hoverTarget = null;
      this.mining = null;
      this.objectClickCandidate = null;

      this.clock = new Wilds.GameClock();
      this.renderer = new Wilds.Renderer(this.canvas);
      this.world = null;
      this.player = null;
      this.seed = null;
      this.seedText = "";
      this.requestedSeed = seedFromLocation();
      this.seedInput.value = this.requestedSeed || "";

      this.buildInventory();
      this.buildRecipes();
      this.bindEvents();
      this.bindInventoryEvents();
      this.bindMiningEvents();
      this.bindMapEvents();
      this.bindStartScreen();
      this.regenerate(true, this.requestedSeed);

      this.loop = this.loop.bind(this);
      requestAnimationFrame(this.loop);

      // Exposed for debugging and for the project's browser checks.
      globalThis.wildsGame = this;
    }

    /* ---------------- Death and respawn ---------------- */

    deathReasonText(cause = this.player?.deathCause) {
      if (cause?.type === "drowning") return "你淹死了";
      if (cause?.type === "starvation") return "你饿死了";
      if (cause?.type === "lava") return "你被岩浆吞没了。";
      if (cause?.type === "monster" && cause.skill === "culling") return "你被黑化卢锡安的圣枪洗礼打死了。";
      if (cause?.type === "monster") return "你被【" + (cause.name || "未知怪物") + "】击败了";
      if (cause?.type === "food") return cause.name ? "你吃【" + cause.name + "】食物中毒死了" : "你食物中毒死了";
      return "你死了";
    }

    die() {
      if (this.isCreative()) return;
      if (this.isDead || !this.player) return;

      const armor=this.passiveSlot("revive");
      this.isDead = true;
      this.summoner?.onDeath();
      if (this.deathTitle) this.deathTitle.textContent = this.deathReasonText();
      this.player.health = 0;
      this.keys.clear();
      this.combatMusicUntil = 0;
      this.closeSleep();
      this.holyGunCasts=[];
      this.clearPortalEffects();
      this.clearFoodPress();
      this.closeGamePanels();
      this.releaseMiningPointer();
      this.cancelMining();
      this.pointerInside = false;
      this.pointerTile = null;
      this.hoverTarget = null;
      this.lastSlotClick = null;
      this.hideItemDetails();
      if(armor && !this.reviveHoursLeft()) {
        this.reviveReady=this.clock.day*24+this.clock.hours+24;
        this.wearAccessory(armor,1);
        this.player.moving=false;
        this.player.speed=0;
        this.player.revival={start:performance.now(),duration:3000,progress:0};
        this.audio?.cue?.("reviveStart");
        this.bagButton.disabled=true;
        this.renderInventory();
        return;
      }
      this.audio?.cue?.("death");
      this.selectedSlot = null;
      this.syncHeldStats();

      const tx = this.player.tileX;
      const ty = this.player.tileY;
      for (const area of ["equipment", "backpack","accessories"]) {
        const slots = this.inventory.getSlots(area) || [];
        for (let i = 0; i < slots.length; i += 1) {
          const stack = slots[i];
          if (!stack) continue;
          this.spawnDrop(stack.itemId, stack.count, tx, ty, stack.durability, stack.skillReadyAt);
          slots[i] = null;
        }
      }
      this.renderInventory();
      this.lastDeath = { tx, ty };
      this.caves?.recordDeath(this.lastDeath);
      this.respawn = this.caves ? this.caves.respawn() : this.nearestRespawnStele(this.player.x, this.player.y);
      const canRespawn = Boolean(this.respawn);
      this.deathHint.hidden = !canRespawn;
      const destination=this.respawn?.node;
      this.deathHint.textContent=destination
        ? "将在"+(destination.depth ? destination.depth+"级矿洞" : "地表")+"的复活点重新醒来。"
        : "将在最近的复活点重新醒来。";
      this.respawnButton.hidden = !canRespawn;
      this.deathNoRespawn.hidden = canRespawn;
      this.deathNewGameBtn.hidden = canRespawn;
      this.deathOverlay.hidden = false;
      this.bagButton.disabled = true;
      this.player.moving = false;
      this.player.speed = 0;
      this.syncHud(true);
      this.drawMinimap();
    }

    updateRevival(now) {
      const player=this.player, revival=player.revival;
      const previous = Math.floor(revival.progress*3);
      revival.progress=Math.min(1,(now-revival.start)/revival.duration);
      if(revival.progress<1) {
        if (Math.floor(revival.progress*3)>previous) this.audio?.cue?.("revivePulse");
        return;
      }
      this.audio?.cue?.("revive");
      player.revival=null;
      player.health=player.maxHealth;
      player.oxygen=player.maxOxygen;
      player.deathCause=null;
      this.isDead=false;
      this.keys.clear();
      this.bagButton.disabled=false;
      this.syncHeldStats();
      this.showToast("复活甲生效，已原地复活");
    }

    closeDeath() {
      this.isDead = false;
      this.respawn = null;
      this.deathOverlay.hidden = true;
      this.deathHint.hidden = false;
      this.respawnButton.hidden = false;
      this.deathNoRespawn.hidden = true;
      this.deathNewGameBtn.hidden = true;
      this.bagButton.disabled = Boolean(this.activeGamePanel());
    }

    findRespawnPosition(tx, ty) {
      const offsets = [
        [1, 0], [-1, 0], [0, 1], [0, -1],
        [1, 1], [1, -1], [-1, 1], [-1, -1],
      ];
      for (const [dx, dy] of offsets) {
        const x = tx + dx;
        const y = ty + dy;
        const terrain = this.world.terrainAt(x, y);
        if (terrain === TERRAIN.LAVA || (terrain === TERRAIN.OCEAN && !this.hasWaterSupport(x, y))) continue;
        if (this.isGroundBlockedForCreature(x, y)) continue;
        return { tx: x, ty: y };
      }
      return { tx, ty };
    }

    nearestRespawnStele(x, y) {
      let nearest = null;
      let nearestDistanceSquared = Infinity;
      for (const stele of this.activeRespawnSteles) {
        const dx = (stele.tx + 0.5) * CONFIG.TILE_SIZE - x;
        const dy = (stele.ty + 0.5) * CONFIG.TILE_SIZE - y;
        const distanceSquared = dx * dx + dy * dy;
        if (distanceSquared < nearestDistanceSquared) {
          nearest = stele;
          nearestDistanceSquared = distanceSquared;
        }
      }
      return nearest;
    }

    respawnPlayer() {
      if (!this.isDead || !this.respawn) return;
      const point = this.respawn;
      if(point.node) this.caves.activate(point.node);
      const spot = this.findRespawnPosition(point.tx, point.ty);
      const tx = spot.tx;
      const ty = spot.ty;

      this.isDead = false;
      this.respawn = null;
      this.deathOverlay.hidden = true;
      this.player.x = (tx + 0.5) * CONFIG.TILE_SIZE;
      this.player.y = (ty + 0.5) * CONFIG.TILE_SIZE;
      this.lastPlayerSafe = { x: this.player.x, y: this.player.y };
      this.player.facing = "down";
      this.player.moving = false;
      this.player.speed = 0;
      this.player.health = this.player.maxHealth;
      this.player.oxygen = this.player.maxOxygen;
      this.player.satiety = this.player.maxSatiety;
      this.satietyGraceRemaining = CONFIG.SATIETY_GRACE_HOURS;
      this.player.clearNegativeEffects();
      this.player.deathCause = null;
      this.player.isDiving = this.player.waterDepth === 2;
      this.player.isWading = this.player.waterDepth === 1;
      this.player.attackDamage = this.player.baseAttackDamage;
      this.keys.clear();
      this.releaseMiningPointer();
      this.cancelMining();
      this.pointerInside = false;
      this.pointerTile = null;
      this.hoverTarget = null;
      this.selectedSlot = {area:"equipment",index:0};
      this.swapSelection=null;
      this.lastSlotClick = null;
      this.hideItemDetails();
      this.syncHeldStats();
      this.bagButton.disabled = false;
      this.lastTileX = null;
      this.lastTileY = null;
      this.lastTerrain = null;
      this.lastHealthText = null;
      this.lastOxygenText = null;
      this.lastSatietyText = null;
      this.lastDiving = null;
      this.audio?.field?.listen(this);
      this.audio?.cue?.("rebirth");
      this.revealExplored(tx, ty);
      this.updateExplored();
      this.syncHud(true);
      this.drawMinimap();
    }


    togglePause() {
      if(!this.started || this.isDead)return;
      const now=performance.now();
      if(!this.paused) {
        if(this.sleeping && this.sleepTimeout){this.sleepRemainingMs=Math.max(0,this.sleepFinishAt-now);window.clearTimeout(this.sleepTimeout);this.sleepTimeout=0;}
        this.paused=true;this.pauseStartedAt=now;
        this.keys.clear();this.cancelMining();this.clearFoodPress();this.player.moving=false;
        this.audio?.ctx?.suspend?.();
      } else {
        const elapsed=now-this.pauseStartedAt;
        for(const drop of this.drops){drop.createdAt+=elapsed;drop.expiresAt+=elapsed;}
        for(const mob of this.mobs)for(const key of ["fleeUntil","attackAt","nextDecisionAt","hitFlashUntil","deathStartedAt"])if(mob[key]>0)mob[key]+=elapsed;
        for(const key of ["nextAttackAt","combatMusicUntil","nextStepSoundAt"])if(this[key]>0)this[key]+=elapsed;
        if(this.sleeping && this.finishSleep){this.sleepFinishAt=now+this.sleepRemainingMs;this.sleepTimeout=window.setTimeout(this.finishSleep,this.sleepRemainingMs);}
        this.paused=false;this.lastFrameTime=0;this.audio?.resume?.();
      }
      if(this.pauseOverlay)this.pauseOverlay.hidden=!this.paused;
    }

    bindEvents() {
      document.addEventListener("keydown", (event) => {
        if (!this.started) return;
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        if (event.code === "Escape") {
          if (!event.repeat && this.closeGamePanel()) event.preventDefault();
          return;
        }
        if (this.exitConfirmationOpen) return;
        if (this.paused && event.code === "Space") {
          event.preventDefault();
          if (!event.repeat) this.togglePause();
          return;
        }
        if (this.paused) return;
        if(event.target?.matches?.("input,textarea,[contenteditable=true]"))return;
        if (event.code === "Tab" && !this.isDead && !this.sleeping) {
          event.preventDefault();
          if (!event.repeat) this.toggleSkillKeyboard();
          return;
        }
        const panel = this.activeGamePanel();
        if (panel === "skillKeyboard") return;
        if(event.code === "Space") {event.preventDefault();if(!event.repeat)this.togglePause();return;}
        if(event.code === "KeyF" && !event.repeat && this.isCreative() && this.canSwitchHeldSlot()) {
          event.preventDefault(); this.player.fastTravel = !this.player.fastTravel; this.updateModeUI(); return;
        }
        if(event.code==="KeyG") {
          if(!event.repeat && !panel) this.caves?.enter();
          return;
        }
        const code = event.code.replace(/^Numpad([0-9])$/, "Digit$1");
        const skill = this.skillBindings.get(code);
        if (skill) {
          event.preventDefault();
          const mapCast = panel === "map" && (skill.item.skill === "portal" ||
            skill.item.skill === "summoner" && this.summoner?.selection === "teleport");
          if (!event.repeat && (this.canSwitchHeldSlot() || mapCast)) {
            if (this.holyGunRemaining(skill.stack)>0) this.audio?.cue?.("unavailable");
          if (skill.item.skill==="goldSlash") this.castGoldSlash(skill);
            if (["harvest","waterJet"].includes(skill.item.skill)) this.useMiningSkill(skill);
            if (skill.item.skill === "portal") this.startPortal(mapCast, skill);
            if (skill.item.skill === "culling") this.startHolyGun(skill);
            if (skill.item.skill === "summoner") this.summoner.start(skill, mapCast);
          }
          return;
        }

        if (this.canUseWorldInput() && MOVEMENT_CODES.has(event.code)) {
          this.keys.add(event.code);
          if (PREVENT_SCROLL_CODES.has(event.code)) {
            event.preventDefault();
          }
        }

        if (event.code === "KeyM" && !event.repeat) {
          event.preventDefault();
          this.toggleMap();
        }
      });

      document.addEventListener("keyup", (event) => {
        this.keys.delete(event.code);
      });

      document.addEventListener("wheel", (event) => {
        if (!this.canSwitchHeldSlot()) return;
        event.preventDefault();
        this.cycleHeldSlot(event.deltaY > 0 ? 1 : -1);
      }, { passive: false });

      window.addEventListener("blur", () => {
        this.keys.clear();
        this.lastFrameTime = 0;
        this.releaseMiningPointer();
        this.cancelMining();
      });

      document.addEventListener("visibilitychange", () => {
        if (document.hidden) {
          this.keys.clear();
          this.lastFrameTime = 0;
          this.releaseMiningPointer();
          this.cancelMining();
        }
      });

      this.newWorldBtn.addEventListener("click", () => {
        this.regenerate(false);
        this.newWorldBtn.blur();
      });

      this.respawnButton.addEventListener("click", () => {
        this.respawnPlayer();
      });
      this.deathNewGameBtn.addEventListener("click", () => {
        window.location.reload();
      });
    }

    bindStartScreen() {
      for (const slider of document.querySelectorAll("[data-volume]")) {
        const id = slider.dataset.volume;
        const output = slider.nextElementSibling;
        slider.value = Math.round(this.audio.volumes[id] * 100);
        output.textContent = slider.value + "%";
        slider.addEventListener("input", () => {
          output.textContent = slider.value + "%";
          this.audio.setVolume(id, Number(slider.value) / 100);
        });
      }
      for (const id of ["exitGame","exitGameFromPause","exitGameFromDeath"])
        document.getElementById(id).addEventListener("click", () => this.requestExitGame());
      document.getElementById("cancelExitGame").addEventListener("click", () => this.cancelExitGame());
      document.getElementById("confirmExitGame").addEventListener("click", () => this.returnToStart());
      this.switchGameModeButton.addEventListener("click", () => this.toggleSimulationMode());
      this.returnCreativeAfterDeathButton.addEventListener("click", () => this.toggleSimulationMode());
      this.startGameButton.addEventListener("click", () => {
        this.beginGameFromStart();
      });

      this.seedInput.addEventListener("keydown", (event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        this.beginGameFromStart();
      });
    }

    beginGameFromStart() {
      if (this.started) return;

      const rawSeed = this.seedInput.value;
      this.sessionMode = document.querySelector('input[name="gameMode"]:checked')?.value === "creative" ? "creative" : "survival";
      this.gameMode = this.sessionMode;
      this.inventory = new Wilds.Inventory();
      this.inventory.creative = this.isCreative();
      if (!this.isCreative()) {
        this.inventory.addEquipment("creation_scroll");
        this.inventory.swap({ area: "equipment", index: 0 }, { area: "equipment", index: 1 });
      }
      this.started = true;
      this.startScreen.hidden = true;
      document.body.classList.remove("start-mode");
      document.body.classList.add("game-mode");
      this.startGameButton.blur();
      this.seedInput.blur();
      this.requestedSeed = rawSeed.length > 0 ? rawSeed : null;
      this.lastFrameTime = 0;
      this.keys.clear();
      this.regenerate(false, this.requestedSeed);
      this.audio.start();
      this.updateAudio(performance.now());
    }

    isCreative() { return this.gameMode === "creative"; }

    toggleSimulationMode() {
      if (this.sessionMode !== "creative" || this.paused || this.sleeping || this.player?.revival) return;
      if (this.isDead) { this.closeDeath(); this.isDead = false; this.player.health = this.player.maxHealth; this.bagButton.disabled = false; }
      this.audio?.cue?.("confirm");
      this.setGameMode(this.isCreative() ? "survival" : "creative");
    }

    setGameMode(mode) {
      const creative = mode === "creative";
      this.gameMode = creative ? "creative" : "survival";
      this.inventory.creative = creative;
      this.player.creative = creative; this.player.fastTravel = false;
      if (creative) {
        this.player.health = this.player.maxHealth; this.player.satiety = this.player.maxSatiety; this.player.oxygen = this.player.maxOxygen;
        this.player.deathCause = null;
        this.player.clearNegativeEffects();
        for (const mob of this.mobs) { mob.aggro = false; mob.provoked = false; mob.fleeUntil = 0; }
        this.combatMusicUntil = 0;
      }
      this.creativePick = null; this.swapSelection = null;
      this.cancelMining(); this.hideItemDetails(); this.updateModeUI(); this.renderInventory(); this.syncHeldStats(); this.syncHud(true);
    }

    updateModeUI() {
      const creative = this.isCreative();
      document.body.classList.toggle("creative-mode", creative);
      if (this.vitalsPanel) this.vitalsPanel.hidden = creative;
      if (this.creativeCatalogue) this.creativeCatalogue.hidden = !creative;
      if (this.backpackGrid) this.backpackGrid.hidden = creative;
      if (this.sortBackpackButton) this.sortBackpackButton.hidden = creative;
      const title = document.getElementById("backpackTitle"); if (title) title.textContent = creative ? "全部物品" : "背包";
      const label = this.bagButton?.querySelector("span"); if (label) label.textContent = creative ? "全部物品" : "背包";
      this.bagButton?.setAttribute("aria-label", creative ? "打开全部物品" : "打开背包");
      if (this.switchGameModeButton) {
        this.switchGameModeButton.hidden = this.sessionMode !== "creative";
        this.switchGameModeButton.textContent = creative ? "切换模拟生存" : "切换创造模式";
      }
      if (this.returnCreativeAfterDeathButton) this.returnCreativeAfterDeathButton.hidden = this.sessionMode !== "creative";
      if (this.creativeFlightHint) {
        this.creativeFlightHint.hidden = !creative;
        this.creativeFlightHint.textContent = this.player?.fastTravel ? "疾行 ×5 · 按 F 恢复" : "按 F 快速疾行";
      }
      if (creative) this.renderCreativeCatalogue();
    }

    creativeItemCategory(item) {
      return creativeCategoryFor(item);
    }

    renderCreativeCatalogue() {
      if (!this.creativeItemGrid || !this.creativeCategories) return;
      const picked = this.inventory.itemDefinition(this.creativePick);
      document.getElementById("creativeSelectionHint").textContent = picked
        ? "已选择「" + picked.name + "」，点击装备栏放入。" : "选择物品，再点击下方装备栏放入。";
      this.creativeCategories.replaceChildren();
      for (const [id, name] of [["tools","工具"],["equipment","装备"],["materials","耗材"],["fixtures","杂物"]]) {
        const button = document.createElement("button"); button.type = "button"; button.className = "exit-button";
        button.textContent = name; button.dataset.category = id; button.setAttribute("aria-pressed", String(this.creativeCategory === id));
        button.addEventListener("click", () => {this.creativeCategory = id; this.renderCreativeCatalogue();});
        this.creativeCategories.appendChild(button);
      }
      this.creativeItemGrid.replaceChildren();
      for (const item of CREATIVE_ITEM_GROUPS[this.creativeCategory] || []) {
        const button = document.createElement("button"); button.type = "button"; button.className = "inv-slot creative-item";
        button.classList.toggle("is-selected", this.creativePick === item.id); button.dataset.item = item.id; button.setAttribute("aria-label", item.name);
        button.setAttribute("aria-pressed", String(this.creativePick === item.id));
        button.innerHTML = Wilds.itemIcon(item); const name = document.createElement("span"); name.className = "creative-item-name"; name.textContent = item.name; button.appendChild(name);
        const stack = {itemId:item.id,count:this.inventory.maxStackFor(item.id),durability:item.maxDurability};
        button.addEventListener("pointerenter", () => this.showItemDetails(stack, true));
        button.addEventListener("pointerleave", () => this.hideItemDetails());
        button.addEventListener("click", () => {
          this.creativePick = item.id;
          this.renderCreativeCatalogue();
        });
        this.creativeItemGrid.appendChild(button);
      }
    }

    requestExitGame() {
      if (this.started) this.openGamePanel("exitConfirmation");
    }

    cancelExitGame() {
      this.closeGamePanel("exitConfirmation");
    }

    returnToStart() {
      this.closeSleep(); this.clearPortalEffects(); this.clearFoodPress(); this.releaseMiningPointer(); this.cancelMining();
      this.closeGamePanels();
      this.closeDeath();
      this.started = false; this.paused = false; this.pauseOverlay.hidden = true; this.isDead = false;
      this.keys.clear(); this.mobs = []; this.projectiles = []; this.drops = []; this.giftEffects = []; this.waterEffects = [];
      this.placedObjects.clear(); this.placedObjectTiles.clear(); this.explored.clear(); this.farm?.clear(); this.farmVisited?.clear(); this.farmTrees?.clear();
      this.activeRespawnSteles.clear();
      this.caves=null; this.waterJet=null; this.roomIndex = null; this.world = null; this.player = null; this.renderer.setWorld(null);
      this.summoner = null;
      this.inventory = new Wilds.Inventory(); this.holyGunCasts = []; this.lucianSpawnNights = new Set();
      this.selectedSlot = {area:"equipment",index:0}; this.swapSelection = null; this.creativePick = null; this.gameMode = "survival";
      this.lastFrameTime = 0; this.elapsed = 0; this.seed = null; this.seedText = "";
      if (this.audio?.timer) window.clearInterval(this.audio.timer);
      this.audio?.ctx?.close()?.catch?.(() => {}); this.audio = new Wilds.AudioDirector();
      document.body.classList.remove("game-mode", "creative-mode"); document.body.classList.add("start-mode");
      this.startScreen.hidden = false; this.hintHidden = false; this.startHint.classList.remove("is-hidden"); this.hideItemDetails(); this.renderInventory();
    }

    weatherAt(day=this.clock?.day) {
      if(this.world?.depth || this.weatherSeed==null) return "clear";
      if(day===1 && this.seedText==="12345678") return "rain";
      const roll=Wilds.World.hash2(day,0,this.weatherSeed)*15;
      return roll<10?"clear":roll<13?"rain":"storm";
    }

    weatherSpeed(unit=this.player) {
      const weather=this.weatherAt();
      if(weather==="clear" || this.closedRoomAtPosition(unit.x,unit.y)) return 1;
      return weather==="storm" ? 0.5 : 0.7;
    }

    sceneLighting() {
      if(this.world.depth) return {darkness:.72,warm:0};
      const light=this.clock.lighting,weather=this.weatherAt();
      if(weather==="clear") return light;
      return {darkness:Math.max(light.darkness,weather==="storm"?.49:.21),warm:0};
    }

    updateAudio(now) {
      if (!this.audio || !this.started) return;
      this.audio.field?.update(this);
      const monsterVisible =
        !this.isDead &&
        this.mobs.some((mob) => mob.monster && !mob.dying && mob.aggro);
      if (monsterVisible) {
        this.combatMusicUntil = now + 4000;
      }
      if (this.player?.moving && this.canUseWorldInput()) {
        const last = this.lastStepPosition;
        if (last && Math.hypot(this.player.x-last.x,this.player.y-last.y)>0.05 && now >= (this.nextStepSoundAt || 0)) {
          const medium = this.player.waterDepth ? "water" : this.player.terrain === TERRAIN.ROCK ? "rock" : "grass";
          this.audio.playFootstep?.(medium);
          if (this.world.depth) this.audio?.cue?.("caveEcho");
          this.nextStepSoundAt=now+320;
        }
      }
      if (this.player) this.lastStepPosition={x:this.player.x,y:this.player.y};
      this.audio.update({
        weather:this.weatherAt(),
        phase: this.world?.depth ? "cave" : this.clock.phase.key,
        day: this.clock.day,
        combat: !this.isDead && now < this.combatMusicUntil,
      });
    }

    regenerate(initial, forcedSeed) {
      this.paused=false;if(this.pauseOverlay)this.pauseOverlay.hidden=true;
      const previousSeed = this.seed;
      const hasForcedSeed =
        (typeof forcedSeed === "string" && forcedSeed.length > 0) ||
        Number.isFinite(forcedSeed);
      let seedText;

      if (typeof forcedSeed === "string" && forcedSeed.length > 0) {
        seedText = forcedSeed;
      } else if (Number.isFinite(forcedSeed)) {
        seedText = (forcedSeed >>> 0).toString(16).toUpperCase().padStart(8, "0");
      } else {
        seedText = randomSeedText();
      }

      let nextSeed = seedNumberFromText(seedText);
      // A new random world should not repeat the current seed.
      let attempts = 0;
      while (!initial && !hasForcedSeed && nextSeed === previousSeed && attempts < 8) {
        seedText = randomSeedText();
        nextSeed = seedNumberFromText(seedText);
        attempts += 1;
      }

      this.reviveReady=0;
      this.weatherSeed=Math.floor(Math.random()*4294967296);
      this.seed = nextSeed;
      this.seedText = seedText;
      const testMap = this.started && seedText === Wilds.TestMap.seedText ? Wilds.TestMap : null;
      this.world = Wilds.World.createWorld(nextSeed, testMap?.layout);
      this.initFarming();
      this.firstNightLucianSpawned=false;
      this.firstNightLucianHour=20+Math.random()*3;
      this.nextFirstNightLucianAttempt=0;
      this.lucianSpawnNights=new Set();
      this.holyGunTime=0;this.holyGunCasts=[];
      this.summoner = new Wilds.SummonerBracelet(this);
      this.skillKeyPreferences = new Map();
      this.skillReadyAtByItem = new Map();
      this.portalEffects = []; this.portalSequence = 0;
      this.player = new Wilds.Player(this.world);
      this.player.creative = this.isCreative();
      this.player.isBlockedTile = (tx, ty) => this.isGroundBlockedForCreature(tx, ty);
      this.player.isSupportedTile = (tx, ty) => this.hasWaterSupport(tx, ty);
      this.player.isBlockedArea = (l, t, r, b) => this.groundAreaBlocked(l, t, r, b);
      this.lastPlayerSafe = { x: this.player.x, y: this.player.y };
      this.satietyGraceRemaining = CONFIG.SATIETY_GRACE_HOURS;
      this.renderer.setWorld(this.world);
      this.clock.reset();

      this.closeDeath();
      this.closeGamePanels();
      this.closeSleep();
      this.clearFoodPress();
      this.combatMusicUntil = 0;
      this.isDead = false;
      this.baseRespawn = null;
      this.lastDeath = null;
      this.explored.clear();
      this.lastExploredTileX = null;
      this.lastExploredTileY = null;
      this.revealExplored(this.player.tileX, this.player.tileY);
      this.minimapAccumulator = 0;

      this.drops = [];
      this.placedObjects.clear();
      this.placedObjectTiles.clear();
      this.activeRespawnSteles.clear();
      if (testMap) {
        testMap.populate(this.farm, (itemId, tx, ty) => {
          this.addPlacedObject(Wilds.ITEMS[itemId], tx, ty, [{ tx, ty }]);
        });
        this.clock.setTimeOfDay(testMap.startHour);
      }
      this.caves = Wilds.Caves ? new Wilds.Caves.CaveTree(this) : null;
      this.waterJet=null;
      this.invalidateRooms();
      this.mobs = [];
      this.projectiles = [];
      this.giftEffects = [];
      this.releaseMiningPointer();
      this.cancelMining();
      this.pointerInside = false;
      this.pointerTile = null;
      this.hoverTarget = null;
      this.selectedSlot = {area:"equipment",index:0};
      this.swapSelection=null;
      this.hideItemDetails();
      this.renderInventory();
      this.syncHeldStats();

      this.lastTileX = null;
      this.lastTileY = null;
      this.lastTerrain = null;
      this.lastClockText = null;
      this.lastClockDay = null;
      this.lastClockPhase = null;
      this.seedCode.textContent = this.seedText;
      storeSeedInLocation(this.seedText);

      this.updateModeUI();
      this.syncHud(true);
      this.drawMinimap();

      if (!initial) {
        this.flashWorld();
      }
    }

    flashWorld() {
      this.sceneFlash.classList.remove("is-flashing");
      // Force a reflow so the animation can restart immediately.
      void this.sceneFlash.offsetWidth;
      this.sceneFlash.classList.add("is-flashing");
    }

    canSwitchHeldSlot() {
      return this.started && this.canUseWorldInput();
    }

    activeGamePanel() {
      return GAME_PANEL_NAMES.find(name => this[name + "Open"]);
    }

    canUseWorldInput() {
      return !this.paused && !this.isDead && !this.sleeping && !this.activeGamePanel();
    }

    openGamePanel(name) {
      if(this.player?.revival) return false;
      const panel = GAME_PANELS[name];
      if (this[name + "Open"]) return false;
      if (!panel.layered) this.closeGamePanels();

      this.keys.clear();
      this.releaseMiningPointer();
      this.cancelMining();
      this.clearFoodPress();
      this.pointerInside = false;
      this.pointerTile = null;
      this.hoverTarget = null;
      this.hideItemDetails();
      this[name + "Open"] = true;
      this[panel.overlay].hidden = false;
      this.audio?.cue?.(({storage:"chestOpen", backpack:"bag", map:"map"})[name] || "confirm");
      this.bagButton.disabled = true;
      return true;
    }

    closeGamePanel(name = this.activeGamePanel()) {
      if (!name || !this[name + "Open"]) return false;
      const panel = GAME_PANELS[name];
      this[name + "Open"] = false;
      this[panel.overlay].hidden = true;
      if (name==="storage") this.audio?.cue?.("chestClose");
      if (name==="backpack") this.audio?.cue?.("bag");
      panel.onClose?.(this);
      this.clearFoodPress();
      this.hideItemDetails();
      this.bagButton.disabled = this.isDead || Boolean(this.activeGamePanel());
      return true;
    }

    closeGamePanels() {
      for (const name of GAME_PANEL_NAMES) this.closeGamePanel(name);
    }

    getEquippedSkills() {
      const skills = [];
      const seen = new Set();
      this.inventory.equipment.forEach((stack, index) => {
        const item = this.inventory.itemDefinition(stack?.itemId);
        if (!item?.skill || seen.has(item.id)) return;
        seen.add(item.id);
        skills.push({ area: "equipment", index, item, stack });
      });
      return skills;
    }

    fixedKeyAction(code) {
      if (code === "KeyF" && this.sessionMode === "creative") {
        return this.isCreative() ? "快速疾行" : "创造模式疾行";
      }
      return FIXED_KEYS[code];
    }

    updateSkillBindings() {
      const skills = this.getEquippedSkills();
      const bindings = new Map();
      const unassigned = [];
      for (const skill of skills) {
        const preferred = this.skillKeyPreferences?.get(skill.item.id);
        if (preferred && !this.fixedKeyAction(preferred) && !bindings.has(preferred)) {
          bindings.set(preferred, skill);
        } else {
          unassigned.push(skill);
        }
      }
      for (const skill of unassigned) {
        let code = "Digit" + (skill.index + 1);
        if (bindings.has(code)) {
          code = SKILL_KEY_ROWS[0].slice(1, 9).find(key => !bindings.has(key));
        }
        bindings.set(code, skill);
      }
      this.skillBindings = bindings;
    }

    toggleSkillKeyboard() {
      if (this.closeGamePanel("skillKeyboard")) return;
      this.openGamePanel("skillKeyboard");
      this.renderSkillKeyboard();
      document.getElementById("closeSkillKeyboard").focus();
    }

    renderSkillKeyboard() {
      this.skillKeyboardGrid.replaceChildren();
      for (const row of SKILL_KEY_ROWS) {
        const keys = document.createElement("div");
        keys.className = "skill-key-row";
        for (const code of row) {
          const key = document.createElement("div");
          key.className = "skill-key";
          key.dataset.code = code;
          const label = document.createElement("kbd");
          label.textContent = skillKeyLabel(code);
          key.appendChild(label);

          const action = this.fixedKeyAction(code);
          const skill = this.skillBindings.get(code);
          if (action) {
            key.classList.add("is-fixed");
            const caption = document.createElement("span");
            caption.textContent = action;
            key.appendChild(caption);
          } else {
            if (skill) {
              const icon = document.createElement("div");
              icon.className = "skill-key-icon";
              icon.draggable = true;
              icon.title = skill.item.name;
              icon.setAttribute("aria-label", skill.item.name);
              icon.innerHTML = Wilds.itemIcon(skill.item);
              icon.addEventListener("dragstart", event => {
                event.dataTransfer.setData("text/plain", code);
                event.dataTransfer.effectAllowed = "move";
              });
              key.appendChild(icon);
            }
            key.addEventListener("dragover", event => {
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
            });
            key.addEventListener("drop", event => {
              event.preventDefault();
              this.moveSkillBinding(event.dataTransfer.getData("text/plain"), code);
            });
          }
          keys.appendChild(key);
        }
        this.skillKeyboardGrid.appendChild(keys);
      }
    }

    moveSkillBinding(from, to) {
      const skill = this.skillBindings.get(from);
      if (!skill || from === to || this.fixedKeyAction(to) || !SKILL_KEY_ROWS.some(row => row.includes(to))) return;
      const other = this.skillBindings.get(to);
      for (const [itemId, code] of this.skillKeyPreferences) {
        if (code === to || other && code === from) this.skillKeyPreferences.delete(itemId);
      }
      this.audio?.cue?.("confirm");
      this.skillKeyPreferences.set(skill.item.id, to);
      if (other) this.skillKeyPreferences.set(other.item.id, from);
      this.renderInventory();
      this.renderSkillKeyboard();
    }

    cycleHeldSlot(direction) {
      const slots = this.inventory.getSlots("equipment");
      if (!slots || slots.length === 0) return false;

      let currentIndex = this.selectedSlot && this.selectedSlot.area === "equipment"
        ? this.selectedSlot.index
        : -1;
      for (let step = 1; step <= slots.length; step += 1) {
        const index = ((currentIndex + direction * step) % slots.length + slots.length) % slots.length;
        this.audio?.cue?.("switchSlot");
        this.selectedSlot = { area: "equipment", index };
        this.lastSlotClick = null;
        this.cancelMining();
        this.hideItemDetails();
        this.renderSelection();
        this.syncHeldStats();
        return true;
      }
      return false;
    }

    readInput() {
      if (this.summoner?.channel) return { x: 0, y: 0, sprint: false };
      const keys = this.keys;

      const left = keys.has("KeyA") || keys.has("ArrowLeft");
      const right = keys.has("KeyD") || keys.has("ArrowRight");
      const up = keys.has("KeyW") || keys.has("ArrowUp");
      const down = keys.has("KeyS") || keys.has("ArrowDown");

      return {
        x: (right ? 1 : 0) - (left ? 1 : 0),
        y: (down ? 1 : 0) - (up ? 1 : 0),
        sprint: keys.has("ShiftLeft") || keys.has("ShiftRight"),
      };
    }

    /* ---------------- Exploration and maps ---------------- */

    tileKey(tx, ty) {
      return tx + "," + ty;
    }

    revealExplored(tx, ty) {
      const radius = this.exploredRadius;
      const radiusSq = radius * radius;
      const oldX = this.lastExploredTileX;
      const oldY = this.lastExploredTileY;
      const hasPrevious = oldX != null && this.lastExploredRadius === radius && this.explored.size > 0;
      for (let dy = -radius; dy <= radius; dy += 1) {
        const y = ty + dy;
        const span = Math.floor(Math.sqrt(radiusSq - dy * dy));
        const oldDy = y - oldY;
        const oldSpan = hasPrevious && Math.abs(oldDy) <= radius
          ? Math.floor(Math.sqrt(radiusSq - oldDy * oldDy)) : null;
        visitNewColumns(tx - span, tx + span, oldSpan === null ? Infinity : oldX - oldSpan,
          oldSpan === null ? Infinity : oldX + oldSpan,
          x => this.explored.add(this.tileKey(x, y)));
      }
      this.lastExploredTileX = tx;
      this.lastExploredTileY = ty;
      this.lastExploredRadius = radius;
    }

    updateExplored() {
      if (!this.player) return;
      const tx = this.player.tileX;
      const ty = this.player.tileY;
      if (tx === this.lastExploredTileX && ty === this.lastExploredTileY &&
          this.lastExploredRadius === this.exploredRadius && this.explored.size > 0) return;
      this.revealExplored(tx, ty);
    }

    drawMapFeature(ctx,tx,ty,x,y,size,feature=this.world.featureAt(tx,ty)) {
      const color=ORE_COLORS.get(feature);
      if(color) {
        const inset=Math.max(1,Math.floor(size/4));
        ctx.fillStyle=color;
        ctx.fillRect(x+inset,y+inset,size-2*inset,size-2*inset);
        return;
      }
      const door=this.world.entranceAt?.(tx,ty);
      if(!door) return;
      ctx.save();
      ctx.fillStyle="#15101c";
      ctx.fillRect(x-2,y-2,size+4,size+4);
      ctx.font="bold 9px monospace";
      ctx.fillStyle="#ffe191";
      ctx.textAlign="center";
      ctx.fillText(String(door.to),x+size/2,y+size/2+3);
      ctx.restore();
    }

    mapColorAt(tx, ty) {
      const terrain = this.world.terrainAt(tx, ty);
      if (terrain === TERRAIN.LAVA) return "#ff6122";
      if (terrain === TERRAIN.BEDROCK) return "#252430";
      if (terrain === TERRAIN.OCEAN) return MAP_COLORS.ocean;
      if (terrain === TERRAIN.GRASS) return MAP_COLORS.grass;
      if (terrain === TERRAIN.ROCK) return MAP_COLORS.rock;
      return MAP_COLORS.unknown;
    }

    drawMapArrow(ctx, x, y, angle, color, size) {
      ctx.save();
      ctx.translate(Math.round(x), Math.round(y));
      ctx.rotate(angle);
      ctx.fillStyle = "rgba(7, 14, 9, 0.8)";
      ctx.beginPath();
      ctx.moveTo(size + 2, 0);
      ctx.lineTo(-size, -size + 1);
      ctx.lineTo(-size, size - 1);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(size, 0);
      ctx.lineTo(-size + 1, -size + 1);
      ctx.lineTo(-size + 1, size - 1);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    drawMinimap() {
      if (!this.player || !this.world) return;

      const ctx = this.minimapCtx;
      const width = this.minimapCanvas.width;
      const height = this.minimapCanvas.height;
      const scale = MINIMAP_SCALE;
      const cols = Math.floor(width / scale);
      const rows = Math.floor(height / scale);
      const originX = this.player.tileX - Math.floor(cols / 2);
      const originY = this.player.tileY - Math.floor(rows / 2);
      const centerX = width / 2;
      const centerY = height / 2;

      ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = MAP_COLORS.unknown;
      ctx.fillRect(0, 0, width, height);

      for (let row = 0; row < rows; row += 1) {
        const ty = originY + row;
        for (let col = 0; col < cols; col += 1) {
          const tx = originX + col;
          if (!this.explored.has(this.tileKey(tx, ty))) continue;

          ctx.fillStyle = this.mapColorAt(tx, ty);
          const x = col * scale;
          const y = row * scale;
          ctx.fillRect(x, y, scale, scale);

          const feature = this.world.featureAt(tx, ty);
          this.drawMapFeature(ctx,tx,ty,x,y,scale,feature);
          if (feature === FEATURE.TREE) {
            ctx.fillStyle = "#2f5731";
            ctx.fillRect(x + 1, y + 1, 2, 2);

          }
        }
      }

      // Show all nearby steles, with just one direction arrow for the nearest.
      const respawn = this.isDead ? (this.respawn?.node ? null : this.respawn) : this.nearestRespawnStele(this.player.x, this.player.y);
      for (const stele of this.activeRespawnSteles) {
        const dx = stele.tx - this.player.tileX;
        const dy = stele.ty - this.player.tileY;
        const mapX = centerX + dx * scale;
        const mapY = centerY + dy * scale;

        if (mapX > 6 && mapX < width - 6 && mapY > 6 && mapY < height - 6) {
          ctx.fillStyle = "rgba(17, 20, 14, 0.88)";
          ctx.fillRect(Math.round(mapX) - 3, Math.round(mapY) - 3, 6, 6);
          ctx.fillStyle = "#e8bb62";
          ctx.fillRect(Math.round(mapX) - 2, Math.round(mapY) - 2, 4, 4);
          ctx.fillStyle = "#fff0ae";
          ctx.fillRect(Math.round(mapX), Math.round(mapY) - 3, 1, 1);
        } else if (stele === respawn) {
          const angle = Math.atan2(dy, dx);
          const cos = Math.cos(angle);
          const sin = Math.sin(angle);
          const halfW = width / 2 - 7;
          const halfH = height / 2 - 7;
          const factor = Math.min(
            Math.abs(cos) > 0.0001 ? halfW / Math.abs(cos) : Infinity,
            Math.abs(sin) > 0.0001 ? halfH / Math.abs(sin) : Infinity
          );
          this.drawMapArrow(
            ctx,
            centerX + cos * factor,
            centerY + sin * factor,
            angle,
            "#e8bb62",
            3
          );
        }
      }

      // Last death marker.
      if (this.lastDeath) {
        const deathDx = this.lastDeath.tx - this.player.tileX;
        const deathDy = this.lastDeath.ty - this.player.tileY;
        const deathX = centerX + deathDx * scale;
        const deathY = centerY + deathDy * scale;
        if (deathX > 6 && deathX < width - 6 && deathY > 6 && deathY < height - 6) {
          ctx.strokeStyle = "#d56a55";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(deathX - 2.5, deathY - 2.5);
          ctx.lineTo(deathX + 2.5, deathY + 2.5);
          ctx.moveTo(deathX + 2.5, deathY - 2.5);
          ctx.lineTo(deathX - 2.5, deathY + 2.5);
          ctx.stroke();
        } else {
          const angle = Math.atan2(deathDy, deathDx);
          this.drawMapArrow(
            ctx,
            centerX + Math.cos(angle) * (width / 2 - 7),
            centerY + Math.sin(angle) * (height / 2 - 7),
            angle,
            "#d56a55",
            3
          );
        }
      }

      // Player marker.
      ctx.fillStyle = "rgba(14, 18, 13, 0.9)";
      ctx.beginPath();
      ctx.moveTo(centerX, centerY - 4);
      ctx.lineTo(centerX - 3, centerY + 3);
      ctx.lineTo(centerX + 3, centerY + 3);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#f3ecd3";
      ctx.beginPath();
      ctx.moveTo(centerX, centerY - 3);
      ctx.lineTo(centerX - 2, centerY + 2);
      ctx.lineTo(centerX + 2, centerY + 2);
      ctx.closePath();
      ctx.fill();

      this.minimapCanvas.setAttribute(
        "aria-label",
        "附近小地图" +
        (respawn ? "，最近复活点在 " + formatCoordinate(respawn.tx) + "，" + formatCoordinate(respawn.ty) : "，尚未设置复活点") +
        (this.lastDeath ? (this.lastDeath.viaDoor ? "，通往死亡点的洞口在 " : "，上次死亡点在 ") + formatCoordinate(this.lastDeath.tx) + "，" + formatCoordinate(this.lastDeath.ty) : "")
      );
    }

    openMap() {
      if (!this.world || this.isDead || this.sleeping || !this.openGamePanel("map")) return;
      this.mapPortalTarget = null;
      this.mapCamX = this.player.tileX - this.worldMapCanvas.width / (2 * MAP_SCALE);
      this.mapCamY = this.player.tileY - this.worldMapCanvas.height / (2 * MAP_SCALE);
      this.drawBigMap();
    }

    closeMap() {
      this.closeGamePanel("map");
    }

    toggleMap() {
      if (this.isDead) return;
      if (this.mapOpen) this.closeMap();
      else this.openMap();
    }

    drawBigMap() {
      if (!this.world) return;

      const ctx = this.worldMapCtx;
      const width = this.worldMapCanvas.width;
      const height = this.worldMapCanvas.height;
      const scale = MAP_SCALE;

      ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = MAP_COLORS.unknown;
      ctx.fillRect(0, 0, width, height);

      const firstX = Math.floor(this.mapCamX);
      const firstY = Math.floor(this.mapCamY);
      const cols = Math.ceil(width / scale) + 1;
      const rows = Math.ceil(height / scale) + 1;

      for (let row = 0; row < rows; row += 1) {
        const ty = firstY + row;
        for (let col = 0; col < cols; col += 1) {
          const tx = firstX + col;
          if (!this.explored.has(this.tileKey(tx, ty))) continue;

          ctx.fillStyle = this.mapColorAt(tx, ty);
          ctx.fillRect(
            Math.round((tx - this.mapCamX) * scale),
            Math.round((ty - this.mapCamY) * scale),
            scale,
            scale
          );
          this.drawMapFeature(ctx,tx,ty,Math.round((tx-this.mapCamX)*scale),Math.round((ty-this.mapCamY)*scale),scale);
        }
      }

      this.drawMapPortalPreview();
      const playerX = (this.player.x / CONFIG.TILE_SIZE - this.mapCamX) * scale;
      const playerY = (this.player.y / CONFIG.TILE_SIZE - this.mapCamY) * scale;
      if (playerX >= -10 && playerX <= width + 10 && playerY >= -10 && playerY <= height + 10) {
        ctx.fillStyle = "rgba(11, 17, 12, 0.9)";
        ctx.beginPath();
        ctx.arc(playerX, playerY, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#f3ecd3";
        ctx.beginPath();
        ctx.arc(playerX, playerY, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#283128";
        ctx.beginPath();
        ctx.arc(playerX, playerY, 1.2, 0, Math.PI * 2);
        ctx.fill();
      }

      const respawn = this.nearestRespawnStele(this.player.x, this.player.y);
      for (const stele of this.activeRespawnSteles) {
        const respawnX = (stele.tx + 0.5 - this.mapCamX) * scale;
        const respawnY = (stele.ty + 0.5 - this.mapCamY) * scale;
        if (respawnX > 12 && respawnX < width - 12 && respawnY > 12 && respawnY < height - 12) {
          ctx.save();
          ctx.translate(respawnX, respawnY);
          ctx.rotate(Math.PI / 4);
          ctx.fillStyle = "rgba(13, 18, 12, 0.9)";
          ctx.fillRect(-6, -6, 12, 12);
          ctx.fillStyle = "#e8bb62";
          ctx.fillRect(-4, -4, 8, 8);
          ctx.fillStyle = "#fff0ae";
          ctx.fillRect(-2, -2, 4, 4);
          ctx.restore();
        } else if (stele === respawn) {
          const angle = Math.atan2(respawnY - height / 2, respawnX - width / 2);
          this.drawMapArrow(
            ctx,
            width / 2 + Math.cos(angle) * (width / 2 - 24),
            height / 2 + Math.sin(angle) * (height / 2 - 24),
            angle,
            "#e8bb62",
            10
          );
        }
      }

      if (this.lastDeath) {
        const deathX = (this.lastDeath.tx + 0.5 - this.mapCamX) * scale;
        const deathY = (this.lastDeath.ty + 0.5 - this.mapCamY) * scale;
        if (deathX > 12 && deathX < width - 12 && deathY > 12 && deathY < height - 12) {
          ctx.strokeStyle = "#d56a55";
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(deathX - 5, deathY - 5);
          ctx.lineTo(deathX + 5, deathY + 5);
          ctx.moveTo(deathX + 5, deathY - 5);
          ctx.lineTo(deathX - 5, deathY + 5);
          ctx.stroke();
        } else {
          const angle = Math.atan2(deathY - height / 2, deathX - width / 2);
          this.drawMapArrow(
            ctx,
            width / 2 + Math.cos(angle) * (width / 2 - 28),
            height / 2 + Math.sin(angle) * (height / 2 - 28),
            angle,
            "#d56a55",
            10
          );
        }
      }

      this.mapRespawnCoords.textContent = respawn
        ? "最近复活点（共 " + this.activeRespawnSteles.size + " 处）：" +
          formatCoordinate(respawn.tx) + " · " + formatCoordinate(respawn.ty)
        : "复活点：尚未设置";
      this.mapExploredCount.textContent =
        (this.lastDeath
          ? (this.lastDeath.viaDoor ? "通往死亡点的洞口：" : "上次死亡点：") + formatCoordinate(this.lastDeath.tx) + " · " + formatCoordinate(this.lastDeath.ty) + " · "
          : "") +
        "已探索 " + this.explored.size + " 格";
    }

    updateMapPortalTarget(clientX, clientY) {
      if (!this.mapOpen) return;
      const rect = this.worldMapCanvas.getBoundingClientRect();
      const x = (clientX - rect.left) * this.worldMapCanvas.width / Math.max(1, rect.width);
      const y = (clientY - rect.top) * this.worldMapCanvas.height / Math.max(1, rect.height);
      if (x < 0 || y < 0 || x >= this.worldMapCanvas.width || y >= this.worldMapCanvas.height) return;
      this.mapPortalTarget = { x: (this.mapCamX + x / MAP_SCALE) * CONFIG.TILE_SIZE,
        y: (this.mapCamY + y / MAP_SCALE) * CONFIG.TILE_SIZE };
    }

    drawMapPortalPreview() {
      const portal = this.getEquippedSkills().find(skill => skill.item.skill === "portal");
      const key = portal && this.skillBindingLabel(portal.item.id);
      const bracelet = this.summoner?.selection === "teleport" && this.summoner.equipped();
      const braceletKey = bracelet && this.skillBindingLabel(bracelet.item.id);
      const hints = [];
      if (key) hints.push(`${key} 虫洞 ${CONFIG.MAP_PORTAL_RANGE}格`);
      if (braceletKey) hints.push(`${braceletKey} 手环传送 ${Wilds.SUMMONER_SPELLS.teleport.range}格`);
      if (this.mapActionHint) this.mapActionHint.textContent = hints.length
        ? `拖动地图 · 鼠标选点 · ${hints.join(" · ")} · 仅限已探索区域` : "按住拖动地图";
      const preview = braceletKey && this.summoner.teleportPreview(this.mapPortalTarget, true);
      if (preview) {
        const x = (preview.x / CONFIG.TILE_SIZE - this.mapCamX) * MAP_SCALE;
        const y = (preview.y / CONFIG.TILE_SIZE - this.mapCamY) * MAP_SCALE;
        this.renderer.drawSummonerTarget(this.worldMapCtx, x, y, preview.valid, 8);
      }
      if (!portal || !this.mapPortalTarget) return;
      const target = this.portalPlan(this.mapPortalTarget.x, this.mapPortalTarget.y, true);
      const ctx = this.worldMapCtx, previous = this.renderer.ctx;
      const valid = target.valid && this.holyGunRemaining(portal.stack) <= 0;
      ctx.save();
      try {
        this.renderer.ctx = ctx;
        for (const end of [target.origin, target]) {
          const x = (end.x / CONFIG.TILE_SIZE - this.mapCamX) * MAP_SCALE;
          const y = (end.y / CONFIG.TILE_SIZE - this.mapCamY) * MAP_SCALE;
          const radius = target.radius / CONFIG.TILE_SIZE * MAP_SCALE;
          ctx.globalAlpha = 0.4;
          this.renderer.drawPortalDisc(x, y, radius, this.elapsed, false);
          ctx.globalAlpha = 1; ctx.lineWidth = 2; ctx.setLineDash([4, 3]);
          ctx.strokeStyle = valid ? "#7df7a1" : "#ff646f";
          ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.stroke();
        }
      } finally { this.renderer.ctx = previous; ctx.restore(); }
    }

    bindMapEvents() {
      this.closeMapButton.addEventListener("click", () => {
        this.closeMap();
      });

      this.worldMapCanvas.addEventListener("pointerdown", (event) => {
        if (!this.mapOpen || event.button !== 0) return;
        event.preventDefault();
        this.updateMapPortalTarget(event.clientX, event.clientY);
        this.drawBigMap();
        this.mapDragging = true;
        this.mapDragLastX = event.clientX;
        this.mapDragLastY = event.clientY;
        this.worldMapCanvas.classList.add("is-dragging");
        try {
          this.worldMapCanvas.setPointerCapture(event.pointerId);
        } catch (error) {
          // Pointer capture is optional.
        }
      });

      this.worldMapCanvas.addEventListener("pointermove", (event) => {
        if (!this.mapOpen) return;
        if (!this.mapDragging) {
          this.updateMapPortalTarget(event.clientX, event.clientY);
          if (this.getEquippedSkills().some(gear => gear.item.skill === "portal") ||
              this.summoner?.selection === "teleport" && this.summoner.equipped()) this.drawBigMap();
          return;
        }
        event.preventDefault();
        const rect = this.worldMapCanvas.getBoundingClientRect();
        const dx = (event.clientX - this.mapDragLastX) * (this.worldMapCanvas.width / Math.max(1, rect.width));
        const dy = (event.clientY - this.mapDragLastY) * (this.worldMapCanvas.height / Math.max(1, rect.height));
        this.mapDragLastX = event.clientX;
        this.mapDragLastY = event.clientY;
        this.mapCamX -= dx / MAP_SCALE;
        this.mapCamY -= dy / MAP_SCALE;
        this.updateMapPortalTarget(event.clientX, event.clientY);
        this.drawBigMap();
      });

      const endDrag = () => {
        if (!this.mapDragging) return;
        this.mapDragging = false;
        this.worldMapCanvas.classList.remove("is-dragging");
      };

      this.worldMapCanvas.addEventListener("pointerup", endDrag);
      this.worldMapCanvas.addEventListener("pointercancel", endDrag);
      this.worldMapCanvas.addEventListener("pointerleave", () => {
        endDrag();
        this.mapPortalTarget = null;
        if (this.mapOpen) this.drawBigMap();
      });
    }

    loop(timestamp) {
      if (!this.running) return;
      if(this.paused){requestAnimationFrame(this.loop);return;}
      if (!this.started) {
        requestAnimationFrame(this.loop);
        return;
      }

      if (this.lastFrameTime === 0) {
        this.lastFrameTime = timestamp;
      }

      const delta = Math.min(0.05, Math.max(0, (timestamp - this.lastFrameTime) / 1000));
      this.lastFrameTime = timestamp;
      this.elapsed += delta;
      this.updateGiftEffects(delta);
      const now = performance.now();

      if(this.player.revival) {
        this.updateRevival(now);
      } else if (!this.isDead && !this.sleeping) {
        this.clock.update(delta);
        this.updateAccessories(delta);
        if(this.waterJet && (this.waterJet.life-=delta)<=0) this.waterJet=null;
        this.updateFarming(delta);
        this.updateHolyGun(delta);
        this.updatePortalEffects(delta);
        this.summoner.update(delta);
        this.spawnFirstNightLucian();
        const gameHoursDelta = (delta * Wilds.TIME_SCALE) / 3600;
        this.updateSurvival(gameHoursDelta);

        const input = this.readInput();
        if (this.player.canOccupy(this.player.x, this.player.y)) {
          this.lastPlayerSafe = { x: this.player.x, y: this.player.y };
        }
        this.player.weatherSpeed=this.weatherSpeed();
        this.player.update(delta, input.x, input.y, input.sprint);
        this.updatePortalCamera(delta);
        this.player.updateVitals(delta);
        if(this.world.depth && this.player.terrain===TERRAIN.LAVA) {
          this.audio?.cue?.("burn");
          this.player.takeDamage(delta*50,{type:"lava"});
        }
        this.updateExplored();

        if (this.player.health <= 0) {
          this.die();
        }

        if (!this.isDead) {
          this.refreshPointerTile();
          this.updatePointerTarget();
          this.updateMining(now);
          this.collectNearbyDrops(now);
          this.withCollisionTiles(() => {
            this.updateMobs(delta, now);
            this.capturePortalEntrants();
            this.updateProjectiles(delta);
            this.enforceGroundObstacleInvariant();
          });
          if (this.player.health <= 0) this.die();
        } else {
          this.expireDrops(now);
        }
      } else {
        this.expireDrops(now);
      }

      const target = this.renderTarget();
      this.updateAudio(now);
      this.renderer.weather=this.weatherAt();
      this.renderer.waterJet=this.waterJet;
      this.renderer.lantern=this.hasLantern();
      this.renderer.render(
        this.player,
        this.elapsed,
        this.sceneLighting(),
        this.drops,
        target,
        this.placedObjectTiles,
        this.mobs,
        this.projectiles,
        this.getRoomIndex(),
        this.giftEffects, this.farm, this.waterEffects, this.portalEffects,
        this.summoner, this.summoner.worldPreview()
      );
      this.syncHud(false);

      this.minimapAccumulator += delta;
      if (this.minimapAccumulator >= 0.1) {
        this.minimapAccumulator = 0;
        this.drawMinimap();
        if (this.activeGamePanel() === "map") this.drawBigMap();
      }

      if (this.player.moving && !this.hintHidden) {
        this.hintHidden = true;
        this.startHint.classList.add("is-hidden");
      }

      requestAnimationFrame(this.loop);
    }

    /* ---------------- Inventory rendering ---------------- */

    buildInventory() {
      for (let i = 0; i < Wilds.INVENTORY_LAYOUT.equipment; i += 1) {
        const button = this.createInventorySlot("equipment", i);
        this.inventoryButtons.equipment.push(button);
        this.hotbar.appendChild(button);
      }

      for(let i=0;i<Wilds.INVENTORY_LAYOUT.accessories;i++) {
        const button=this.createInventorySlot("accessories",i);
        this.inventoryButtons.accessories.push(button);
        this.accessoryGrid.appendChild(button);
      }
      for (let i = 0; i < Wilds.INVENTORY_LAYOUT.backpack; i += 1) {
        const button = this.createInventorySlot("backpack", i);
        this.inventoryButtons.backpack.push(button);
        this.backpackGrid.appendChild(button);
      }

      this.renderInventory();
    }

    createInventorySlot(area, index) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "inv-slot is-empty";
      button.dataset.area = area;
      button.dataset.index = String(index);
      button.addEventListener("pointerenter",()=>{this.showItemDetails(this.inventory.getSlot(area,index),true,{area,index});window.clearTimeout(this.itemDetailTimer);this.itemDetailTimer=0;});
      button.addEventListener("pointerleave",()=>this.hideItemDetails());
      button.setAttribute("aria-label", "空槽位");
      return button;
    }

    bindInventoryEvents() {
      const handleClick = (event) => {
        if (performance.now() < this.suppressSlotClickUntil) return;
        const button = event.target.closest(".inv-slot");
        if (!button) return;
        this.handleSlotClick(button.dataset.area, Number(button.dataset.index));
      };

      const handleDoubleClick = (event) => {
        const button = event.target.closest(".inv-slot");
        if (!button) return;
        event.preventDefault();
        this.handleSlotDoubleClick(button.dataset.area, Number(button.dataset.index));
      };

      this.hotbar.addEventListener("click", handleClick);
      this.backpackGrid.addEventListener("click", handleClick);
      this.accessoryGrid.addEventListener("click",handleClick);
      this.hotbar.addEventListener("dblclick", handleDoubleClick);
      this.backpackGrid.addEventListener("dblclick", handleDoubleClick);

      const handleContextMenu = (event) => {
        const button = event.target.closest(".inv-slot");
        if (!button) return;
        event.preventDefault();
        const area = button.dataset.area;
        const index = Number(button.dataset.index);
        const stack = this.inventory.getSlot(area, index);
        if (
          this.inventory.itemDefinition(stack?.itemId)?.worldUse === "creationScroll" &&
          this.selectedSlot &&
          this.selectedSlot.area === area &&
          this.selectedSlot.index === index
        ) {
          this.useCreationScroll();
          return;
        }
        this.dropInventoryStack(area, index);
      };

      this.hotbar.addEventListener("contextmenu", handleContextMenu);
      this.backpackGrid.addEventListener("contextmenu", handleContextMenu);

      const startFoodPress = (event) => {
        if (event.button !== 0) return;
        const button = event.target.closest(".inv-slot");
        if (!button) return;
        const area = button.dataset.area;
        const index = Number(button.dataset.index);
        const stack = this.inventory.getSlot(area, index);
        if (!stack) return;
        const item = this.inventory.itemDefinition(stack.itemId);
        if (!item || !item.edible) return;

        this.clearFoodPress();
        this.foodPress = {
          area,
          index,
          pointerId: event.pointerId,
          timer: window.setTimeout(() => {
            this.foodPress = null;
            this.eatFood(area, index);
          }, 620)
        };
      };

      const endFoodPress = () => {
        this.clearFoodPress();
      };

      for (const grid of [this.hotbar, this.backpackGrid]) {
        grid.addEventListener("pointerdown", startFoodPress);
        grid.addEventListener("pointerup", endFoodPress);
        grid.addEventListener("pointercancel", endFoodPress);
        grid.addEventListener("pointerleave", endFoodPress);
      }

      this.bagButton.addEventListener("click", () => {
        this.openBackpack();
      });

      this.sortBackpackButton.addEventListener("click",()=>this.sortBackpack());
      this.closeBackpackButton.addEventListener("click", () => {
        this.closeBackpack();
      });

      this.closeWorkbenchButton.addEventListener("click", () => {
        this.closeWorkbench();
      });

      this.closeSteleButton.addEventListener("click", () => {
        this.closeStele();
      });

      this.closeStorageButton.addEventListener("click", () => {
        this.closeStorage();
      });

      this.closeFurnaceButton.addEventListener("click", () => {
        this.closeFurnace();
      });

      this.recipeDetail.addEventListener("click", (event) => {
        const button = event.target.closest(".craft-button");
        if (button) {
          if (button.disabled) return;
          this.craftRecipe(button.dataset.recipe);
          return;
        }

      });
      this.recipeList.addEventListener("click",event=>{
        const card = event.target.closest(".recipe-card");
        if (card) {
          this.showRecipeDetails(card.dataset.recipe);
        }
      });
    }

    renderInventory() {
      this.syncAccessories();
      this.updateSkillBindings();
      for (const area of ["equipment", "backpack","accessories"]) {
        const buttons = this.inventoryButtons[area] || [];
        for (let i = 0; i < buttons.length; i += 1) {
          this.renderInventorySlot(buttons[i], area, i);
        }
      }

      if (this.workbenchOpen) {
        this.renderRecipes();
      }
      if (this.summonerOpen) this.renderSummonerPanel();
    }

    renderSelection() {
      for (const area of ["equipment", "backpack","accessories"]) {
        const buttons = this.inventoryButtons[area] || [];
        for (let i = 0; i < buttons.length; i += 1) {
          const selected = Boolean(
            this.selectedSlot &&
            this.selectedSlot.area === area &&
            this.selectedSlot.index === i
          );
          buttons[i].classList.toggle("is-selected", selected || (this.swapSelection?.area===area && this.swapSelection.index===i));
        }
      }
    }

    renderInventorySlot(button, area, index) {
      const stack = this.inventory.getSlot(area, index);
      const selected = Boolean(
        this.selectedSlot &&
        this.selectedSlot.area === area &&
        this.selectedSlot.index === index
      );
      const areaLabel = area === "equipment" ? "装备栏" : area==="accessories"?"首饰栏":"背包";

      button.classList.toggle("is-selected", selected || (this.swapSelection?.area === area && this.swapSelection.index === index));
      button.classList.toggle("is-empty", !stack);
      button.dataset.item = stack ? stack.itemId : "";

      if (!stack) {
        button.innerHTML = "";
        button.setAttribute("aria-label", areaLabel + "第 " + (index + 1) + " 格，空");
        return;
      }

      const item = this.inventory.itemDefinition(stack.itemId);
      if (!item) {
        button.innerHTML = "";
        button.dataset.item = "";
        button.classList.add("is-empty");
        button.setAttribute("aria-label", areaLabel + "第 " + (index + 1) + " 格，未知物品");
        return;
      }

      let html = Wilds.itemIcon(item);
      const skillKey = area === "equipment" && item.skill ? this.skillBindingLabel(item.id) : null;
      if (skillKey) {
        const remaining = Math.ceil(this.holyGunRemaining(stack));
        if (item.skill === "summoner") {
          html += `<span class="skill-name">${this.summoner.spell.name}</span>`;
          const state = this.summoner.channel ? "引导" : remaining ? `${remaining}s` : "就绪";
          html += `<span class="skill-cooldown">${state}</span>`;
        } else if (remaining) html += `<span class="skill-cooldown">${remaining}s</span>`;
        html += `<span class="skill-durability">${this.isCreative() ? "∞" : (stack.durability ?? item.maxDurability) + "/" + item.maxDurability}</span>`;
        html += `<span class="skill-binding">${skillKey}</span>`;
      }
      if (this.isCreative() && item.maxDurability > 0) {
        if (!skillKey) html += '<span class="item-count">∞</span>';
      } else if (item.kind === "equipment" && item.maxDurability > 0) {
        const maximum = item.maxDurability;
        const current = Math.max(0, Math.min(maximum, Number.isFinite(stack.durability) ? stack.durability : maximum));
        const percent = maximum > 0 ? (current / maximum) * 100 : 0;
        const colorClass = percent > 70 ? "is-good" : percent >= 30 ? "is-warn" : "is-bad";

        html +=
          '<span class="durability-bar" aria-hidden="true">' +
          '<i class="durability-fill ' + colorClass + '" style="width:' + percent.toFixed(1) + '%"></i>' +
          "</span>";
      } else if (stack.count > 1) {
        html += '<span class="item-count">' + stack.count + "</span>";
      }

      button.innerHTML = html;

      let aria = areaLabel + "第 " + (index + 1) + " 格，" + item.name;
      if (item.kind === "equipment") {
        const maximum = item.maxDurability || 1;
        const current = Math.round(Number.isFinite(stack.durability) ? stack.durability : maximum);
        aria += this.isCreative() ? "，无限耐久" : "，耐久 " + current + " / " + maximum;
      } else {
        aria += "，数量 " + stack.count;
      }
      if (skillKey) aria += "，技能键 " + skillKey;
      if (skillKey && item.skill === "summoner") aria += "，当前技能 " + this.summoner.spell.name + "，点击选择技能";
      aria += "，双击查看说明";
      button.setAttribute("aria-label", aria);
    }

    getHeldEquipment() {
      if (!this.selectedSlot || this.selectedSlot.area !== "equipment") return null;
      const stack = this.inventory.getSlot("equipment", this.selectedSlot.index);
      if (!stack) return null;
      const item = this.inventory.itemDefinition(stack.itemId);
      if (!item || item.kind !== "equipment") return null;
      return { ...this.selectedSlot, stack, item };
    }

    skillBindingLabel(itemId) {
      for (const [code, skill] of this.skillBindings || []) {
        if (skill.item.id === itemId) return skillKeyLabel(code);
      }
      return null;
    }

    syncHeldStats() {
      if (!this.player) return;
      const held = this.getHeldEquipment();
      const bonus = held && Number.isFinite(held.item.attackBonus) ? held.item.attackBonus : 0;
      this.player.attackDamage = this.player.baseAttackDamage + bonus;
    }

    handleSlotClick(area, index) {
      if(this.paused || this.isDead)return;
      if (area==="equipment" && this.selectedSlot?.index!==index) this.audio?.cue?.("switchSlot");
      if (area === "equipment" && this.canUseWorldInput() &&
          this.inventory.getSlot(area, index)?.itemId === "summoner_bracelet") {
        this.selectedSlot = { area, index };
        this.openGamePanel("summoner");
        this.renderInventory();
        this.syncHeldStats();
        return;
      }
      if (this.isCreative()) {
        if (area !== "equipment") return;
        if (this.creativePick) {
          const item = this.inventory.itemDefinition(this.creativePick);
          if (item) this.inventory.setSlot(area,index,{itemId:item.id,count:this.inventory.maxStackFor(item.id),
            ...(item.maxDurability > 0 ? {durability:item.maxDurability} : {})});
        }
        this.selectedSlot = {area,index}; this.swapSelection = null;
        this.renderInventory(); this.syncHeldStats(); this.hideItemDetails(); return;
      }
      const slots=this.inventory.getSlots(area);
      if(!slots || index<0 || index>=slots.length)return;
      this.cancelMining();this.hideItemDetails();this.lastSlotClick=null;
      const to={area,index},from=this.swapSelection;
      if(from && (from.area==="accessories" || area==="accessories")) {
        if((from.area!==area || from.index!==index) && !this.inventory.swap(from,to))
          this.showToast("首饰栏仅接受被动装备，同款限一件");
        this.swapSelection=null;
      } else if(area==="equipment") {
        if(from?.area==="backpack") {this.inventory.swap(from,to);this.swapSelection=null;}
        else this.swapSelection=this.backpackOpen?to:null;
        this.selectedSlot=to;
      } else {
        if(from && (from.area!==area || from.index!==index)) {this.inventory.swap(from,to);this.swapSelection=null;}
        else this.swapSelection=from?null:to;
      }
      this.renderInventory();this.syncHeldStats();
      const stack=this.inventory.getSlot(area,index);
      if(stack)this.showItemDetails(stack,true,to);
    }

    renderSummonerPanel() {
      const bracelet = this.summoner.equipped();
      const cooldown = Math.ceil(this.summoner.remaining(bracelet));
      const locked = !bracelet || cooldown > 0 || Boolean(this.summoner.channel);
      const key = bracelet && this.skillBindingLabel(bracelet.item.id);
      this.summonerStatus.textContent = this.summoner.channel ? "引导中，结束后可更改技能"
        : cooldown ? `冷却剩余 ${cooldown} 秒 · 技能选择已锁定`
        : key ? `按 ${key} 施放 · 按 Tab 更改键位` : "将手环放入装备栏即可使用";
      if (!this.summonerSpells.childElementCount) {
        for (const [id, spell] of Object.entries(Wilds.SUMMONER_SPELLS)) {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "summoner-spell";
          button.dataset.spell = id;
          button.style.setProperty("--spell-color", spell.color);
          const title = document.createElement("strong");
          title.textContent = spell.name;
          const description = document.createElement("span");
          description.textContent = spell.description;
          button.append(title, description);
          this.summonerSpells.appendChild(button);
        }
      }
      for (const button of this.summonerSpells.children) {
        button.setAttribute("aria-pressed", String(button.dataset.spell === this.summoner.selection));
        button.disabled = locked;
      }
    }

    sortBackpack() {
      this.audio?.cue?.("sort");
      this.inventory.sortBackpack();this.swapSelection=null;
      this.hideItemDetails();this.renderInventory();this.syncHeldStats();
    }

    handleSlotDoubleClick(area, index) {
      this.lastSlotClick = null;
      this.showItemDetails(this.inventory.getSlot(area, index), false, { area, index });
    }

    positionItemDetail(anchor) {
      if (!anchor || !this.itemDetail) return;
      const viewport = this.viewport.getBoundingClientRect();
      const target = anchor.area === "equipment"
        ? this.hotbar.getBoundingClientRect()
        : document.querySelector(".backpack-panel")?.getBoundingClientRect();
      if (!target || target.width === 0) return;

      const center = target.left + target.width / 2 - viewport.left;
      const halfWidth = Math.min(150, (viewport.width - 28) / 2);
      const left = Math.max(halfWidth + 14, Math.min(viewport.width - halfWidth - 14, center));
      const bottom = Math.max(8, viewport.bottom - target.top + 8);
      this.itemDetail.style.left = left + "px";
      this.itemDetail.style.transform = "translateX(-50%)";
      this.itemDetail.style.bottom = bottom + "px";
      this.itemDetail.style.top = "auto";

      // If the inventory panel is too tall or starts too near the top,
      // keep the description visible instead of pushing it off-screen.
      if (viewport.height - bottom - this.itemDetail.offsetHeight < 6) {
        this.itemDetail.style.bottom = "auto";
        this.itemDetail.style.top = "8px";
      }
    }

    resetItemDetailPosition() {
      if (!this.itemDetail) return;
      this.itemDetail.style.left = "";
      this.itemDetail.style.transform = "";
      this.itemDetail.style.bottom = "";
      this.itemDetail.style.top = "";
    }

    showItemDetails(stack, preserveSelection = false, anchor = null) {
      if (!stack) {
        this.hideItemDetails();
        return;
      }

      const item = this.inventory.itemDefinition(stack.itemId);
      if (!item) return;

      this.itemDetailName.textContent = item.name;
      this.itemDetailType.textContent = Wilds.itemTypeLabel(item);
      this.itemDetailDescription.textContent = item.description;
      this.itemDetailCount.textContent = String(stack.count);
      this.itemDetailMax.textContent = String(this.inventory.maxStackFor(stack.itemId));

      if (item.kind === "equipment" && (item.unbreakable || this.isCreative())) {
        this.itemDetailDurability.textContent = "∞";
        this.itemDetailDurabilityMax.textContent = "∞";
        this.itemDetailDurabilityRow.hidden = false;
      } else if (item.kind === "equipment") {
        const maximum = item.maxDurability || 1;
        const current = Math.round(Number.isFinite(stack.durability) ? stack.durability : maximum);
        this.itemDetailDurability.textContent = String(current);
        this.itemDetailDurabilityMax.textContent = String(maximum);
        this.itemDetailDurabilityRow.hidden = false;
      } else {
        this.itemDetailDurabilityRow.hidden = true;
      }

      this.itemDetail.hidden = false;
      if (anchor) {
        this.positionItemDetail(anchor);
      } else {
        this.resetItemDetailPosition();
      }

      if (!preserveSelection) {
        // Inspecting an item from the workbench is not the start of a swap.
        this.selectedSlot = null;
        this.renderInventory();
        this.syncHeldStats();
      }

      if (this.itemDetailTimer) {
        window.clearTimeout(this.itemDetailTimer);
      }
      this.itemDetailTimer = window.setTimeout(() => {
        this.itemDetail.hidden = true;
        this.itemDetailTimer = 0;
      }, ITEM_DETAIL_TIMEOUT_MS);
    }

    clearFoodPress() {
      if (!this.foodPress) return;
      window.clearTimeout(this.foodPress.timer);
      this.foodPress = null;
    }

    eatFood(area, index) {
      if (this.isCreative()) return;
      const stack = this.inventory.getSlot(area, index);
      if (!stack) return;
      const item = this.inventory.itemDefinition(stack.itemId);
      if (!item || !item.edible) return;

      if (this.player.manureDietHours > 0 && item.id !== "animal_manure") {
        this.showToast("异食状态：现在只能食用动物粪便"); return;
      }
      this.audio?.cue?.("eat");
      const edible = item.edible;
      if (edible.manureDietHours) this.player.manureDietHours = edible.manureDietHours;
      stack.count -= 1;
      if (stack.count <= 0) {
        this.inventory.removeSlot(area, index);
        if (
          this.selectedSlot &&
          this.selectedSlot.area === area &&
          this.selectedSlot.index === index
        ) {
          this.selectedSlot = null;
        }
      }

      if(edible.returnItem && !this.inventory.addItem(edible.returnItem,1))this.spawnDrop(edible.returnItem,1,this.player.tileX,this.player.tileY);
      const previousSatiety = this.player.satiety;
      this.player.satiety = Math.min(this.player.maxSatiety, this.player.satiety + (edible.satiety || 0));
      if (previousSatiety < this.player.maxSatiety && this.player.satiety >= this.player.maxSatiety) {
        this.satietyGraceRemaining = CONFIG.SATIETY_GRACE_HOURS;
      }
      let poisoned = false;
      let slowed = false;

      if (edible.poisonChance && Math.random() < edible.poisonChance) {
        if (edible.poisonDamage) {
          this.player.applyPoison(edible.poisonDamage, edible.poisonHours || 1, item);
          poisoned = true;
        }
        if (edible.slowFactor) {
          this.player.applySlow(edible.slowHours || 1, edible.slowFactor);
          slowed = true;
        }
      }

      if (edible.manureDietHours) {
        this.showToast("异食状态：未来一天只能食用动物粪便");
      } else if (slowed) {
        this.showToast(edible.indigestion ? "消化不良：移动速度降低50%，持续2小时" : "食物中毒：速度大幅降低");
      } else if (poisoned) {
        this.showToast("食物中毒了");
      } else if (edible.healthDamage) {
        this.showToast("食用" + item.name + "：生命 -" + edible.healthDamage);
      } else if (edible.kills) {
        this.showToast("真的可以吃吗…");
      } else {
        this.showToast("饱食度 +" + edible.satiety);
      }

      if (edible.healthDamage) {
        this.player.takeDamage(edible.healthDamage, { type: "food", name: item.name, itemId: item.id });
        if (this.audio) this.audio.playPlayerHurt();
      }
      if (edible.kills) this.player.takeDamage(this.player.health, { type: "food", name: item.name, itemId: item.id });
      if (this.player.health <= 0) this.die();

      this.suppressSlotClickUntil = performance.now() + 500;
      this.renderInventory();
      this.syncHeldStats();
      this.hideItemDetails();
    }

    showToast(text, duration = 2200) {
      if (!this.gameToast) return;
      this.gameToast.textContent = text;
      this.gameToast.hidden = false;
      if (this.toastTimer) window.clearTimeout(this.toastTimer);
      this.toastTimer = window.setTimeout(() => {
        this.gameToast.hidden = true;
        this.toastTimer = 0;
      }, duration);
    }

    hideItemDetails() {
      if (!this.itemDetail) return;
      this.itemDetail.hidden = true;
      if (this.itemDetailTimer) {
        window.clearTimeout(this.itemDetailTimer);
        this.itemDetailTimer = 0;
      }
    }

    /* ---------------- Workbench crafting ---------------- */

    buildRecipes() {
      if (!this.recipeList) return;
      this.renderRecipes();
    }

    renderRecipes() {
      if(!this.recipeList) return;
      const visible=Wilds.RECIPES.filter(recipe=>Object.keys(recipe.costs).some(id=>this.inventory.countItem(id)>0));
      const scroll=this.recipeList.scrollTop;
      this.recipeList.replaceChildren();
      this.recipeDetail.replaceChildren();
      if(!visible.length) {
        this.recipeList.innerHTML='<p class="recipe-empty">没有持有相关材料的配方</p>';
        this.recipeDetail.textContent="收集材料后，可在这里查看配方。";
        return;
      }
      for(const recipe of visible) {
        const item=Wilds.ITEMS[recipe.output], available=this.inventory.hasMaterials(recipe.costs);
        const card=document.createElement("button");
        card.type="button";
        card.className="recipe-card "+(available?"is-available":"is-unavailable");
        card.dataset.recipe=recipe.id;
        card.innerHTML=Wilds.itemIcon(item)+'<span class="recipe-name">'+item.name+'</span>';
        this.recipeList.appendChild(card);
      }
      const selected=visible.find(r=>r.id===this.selectedRecipe) || visible.find(r=>this.inventory.hasMaterials(r.costs)) || visible[0];
      this.showRecipeDetails(selected.id);
      this.recipeList.scrollTop=scroll;
    }

    showRecipeDetails(recipeId) {
      const recipe=Wilds.RECIPES.find(r=>r.id===recipeId);
      if(!recipe) return;
      this.selectedRecipe=recipeId;
      for(const card of this.recipeList.querySelectorAll(".recipe-card"))
        card.setAttribute("aria-pressed",String(card.dataset.recipe===recipeId));
      const item=Wilds.ITEMS[recipe.output];
      const rows=Object.entries(recipe.costs).map(([id,need])=>{
        const have=this.inventory.countItem(id), ingredient=Wilds.ITEMS[id];
        return '<div class="ingredient">'+Wilds.itemIcon(ingredient)+'<span>'+ingredient.name+
          '</span><b class="'+(have<need?"missing":"")+'">'+have+' / '+need+'</b></div>';
      });
      this.recipeDetail.innerHTML='<div class="craft-title">'+Wilds.itemIcon(item)+'<h3>'+item.name+
        (recipe.count>1?" × "+recipe.count:"")+'</h3></div><p>'+item.description+
        '</p><h4>合成材料 · 持有 / 需要</h4>'+rows.join("")+
        '<button type="button" class="craft-button" data-recipe="'+recipe.id+'">制作</button>';
      const button=this.recipeDetail.querySelector("button");
      button.disabled=!this.inventory.hasMaterials(recipe.costs);
      if(button.disabled) button.textContent="材料不足";
      this.recipeDetail.scrollTop=0;
    }

    craftRecipe(recipeId) {
      const recipe = Wilds.RECIPES.find((entry) => entry.id === recipeId);
      if (!recipe) return;
      const result = this.inventory.craft(recipe);
      const output = this.inventory.itemDefinition(recipe.output);

      if (result.ok) {
        if (this.audio) this.audio.playCraftSuccess();
        this.workbenchFeedback.textContent = "制作成功：" + (output ? output.name : recipe.output);
        this.renderInventory();
        this.syncHeldStats();
        this.hideItemDetails();
        return;
      }

      if (this.audio) this.audio.playCraftFail();
      if (result.reason === "space") {
        this.workbenchFeedback.textContent = "背包空间不足";
      } else {
        this.workbenchFeedback.textContent = "材料不足";
      }
      this.renderRecipes();
    }

    openWorkbench() {
      if (!this.openGamePanel("workbench")) return;
      this.workbenchFeedback.textContent = "";
      this.renderRecipes();
    }

    closeWorkbench() {
      this.closeGamePanel("workbench");
    }

    openStorage(object) {
      if (!this.openGamePanel("storage")) return;
      this.panelSelection = null;
      this.storageObject = object;
      if (object === this.world?.dungeon?.chest) this.audio?.field?.firstChest(object);
      this.renderStorage();
    }

    closeStorage() {
      this.closeGamePanel("storage");
    }

    createItemButton(stack, label, onClick, selection = null) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "inv-slot";
      button.setAttribute("aria-label", label);
      if (selection) {
        button.dataset.selectionKey = selection;
        button.classList.toggle("is-selected", this.panelSelection === selection);
        button.setAttribute("aria-pressed", String(this.panelSelection === selection));
      }
      if (!stack) return button;
      const item = this.inventory.itemDefinition(stack.itemId);
      if (!item) return button;
      button.innerHTML = item.icon;
      button.title = item.name + "：" + item.description;
      button.addEventListener("pointerenter",()=>{this.showItemDetails(stack,true);window.clearTimeout(this.itemDetailTimer);this.itemDetailTimer=0;});
      button.addEventListener("pointerleave",()=>this.hideItemDetails());
      button.setAttribute("aria-label", item.name + " × " + stack.count);
      if (stack.count > 1) {
        const count = document.createElement("span");
        count.className = "slot-count";
        count.textContent = String(stack.count);
        button.appendChild(count);
      }
      button.addEventListener("click", () => {
        if (selection) {
          this.panelSelection = selection;
          for (const grid of [this.chestGrid, this.chestEquipmentGrid, this.chestBackpackGrid, this.furnaceEquipmentGrid, this.furnaceBackpackGrid]) {
            if (!grid) continue;
            for (const slot of grid.children) {
              const active = slot.dataset.selectionKey === selection;
              slot.classList.toggle("is-selected", active);slot.setAttribute("aria-pressed", String(active));
            }
          }
        }
        onClick();
      });
      return button;
    }

    canAddToArray(array, itemId, amount) {
      const max = this.inventory.maxStackFor(itemId);
      let room = 0;
      for (const stack of array) {
        if (!stack) room += max;
        else if (stack.itemId === itemId) room += Math.max(0, max - stack.count);
        if (room >= amount) return true;
      }
      return room >= amount;
    }

    addToArray(array, stack) {
      if (!this.canAddToArray(array, stack.itemId, stack.count)) return false;
      const max = this.inventory.maxStackFor(stack.itemId);
      let remaining = stack.count;
      for (const target of array) {
        if (target && target.itemId === stack.itemId && target.count < max) {
          const added = Math.min(max - target.count, remaining);
          target.count += added;
          remaining -= added;
        }
        if (remaining <= 0) break;
      }
      for (let i = 0; i < array.length && remaining > 0; i += 1) {
        if (!array[i]) {
          const added = Math.min(max, remaining);
          array[i] = {
            itemId: stack.itemId,
            count: added,
            ...(stack.durability !== undefined ? { durability: stack.durability } : {}),
            ...(stack.skillReadyAt ? {skillReadyAt:stack.skillReadyAt} : {}),
          };
          remaining -= added;
        }
      }
      return remaining === 0;
    }

    renderStorage() {
      if (!this.storageObject || !this.storageObject.storage) return;
      this.chestGrid.replaceChildren();
      for (let i = 0; i < 32; i += 1) {
        const stack = this.storageObject.storage[i];
        this.chestGrid.appendChild(this.createItemButton(stack, "储物箱格子 " + (i + 1), () => {
          if (!stack) return;
          if (!this.canAddToBackpack(stack.itemId, stack.count)) {
            this.showToast("背包空间不足");
            return;
          }
          if(this.inventory.maxStackFor(stack.itemId)===1) this.inventory.addEquipment(stack.itemId,stack.durability,stack.skillReadyAt);
          else this.addToBackpack(stack.itemId, stack.count);
          this.storageObject.storage[i] = null;
          this.audio?.cue?.(stack.itemId==="ancient_gem" ? "relic" : "pickup");
          this.renderStorage();
          this.renderInventory();
        }, "storage:chest:" + i));
      }

      for(const [area,grid,label] of [["equipment",this.chestEquipmentGrid,"装备栏"],["backpack",this.chestBackpackGrid,"背包"]]) {
        grid.replaceChildren();
        const slots=this.inventory.getSlots(area);
        for(let i=0;i<slots.length;i++) {
          grid.appendChild(this.createItemButton(slots[i],label+"格子 "+(i+1),()=>this.storeInventorySlot(area,i),"storage:"+area+":"+i));
        }
      }
    }

    storeInventorySlot(area,index) {
      if(this.paused || !this.storageOpen || !this.storageObject?.storage)return false;
      const stack=this.inventory.getSlot(area,index);
      if(!stack)return false;
      if(!this.addToArray(this.storageObject.storage,stack)) {
        this.showToast("储物箱空间不足");return false;
      }
      this.inventory.removeSlot(area,index);
      this.swapSelection=null;
      this.hideItemDetails();this.renderStorage();this.renderInventory();this.syncHeldStats();
      return true;
    }

    openFurnace(object) {
      if (!this.openGamePanel("furnace")) return;
      this.panelSelection = null;
      this.furnaceObject = object;
      this.renderFurnace();
    }

    closeFurnace() {
      this.closeGamePanel("furnace");
    }

    renderFurnace() {
      if (!this.furnaceObject) return;
      this.furnaceFuel.textContent = String(this.furnaceObject.fuel || 0);
      this.furnaceBackpackGrid.replaceChildren();
      this.furnaceEquipmentGrid.replaceChildren();

      const renderArea = (area, grid) => {
        const slots = this.inventory.getSlots(area);
        for (let i = 0; i < slots.length; i += 1) {
          const stack = slots[i];
          const button = this.createItemButton(
            stack,
            "熔炼炉" + (area === "equipment" ? "装备栏" : "背包") + "格子 " + (i + 1),
            () => this.useFurnaceSlot(area, i), "furnace:" + area + ":" + i
          );
          grid.appendChild(button);
        }
      };

      renderArea("equipment", this.furnaceEquipmentGrid);
      renderArea("backpack", this.furnaceBackpackGrid);
    }

    useFurnaceSlot(area, index) {
      if (!this.furnaceObject) return;
      const stack = this.inventory.getSlot(area, index);
      if (!stack) return;
      const input = this.inventory.itemDefinition(stack.itemId);

      if (input?.furnaceFuel > 0) {
        stack.count -= 1;
        if (stack.count <= 0) this.inventory.removeSlot(area, index);
        this.furnaceObject.fuel = (this.furnaceObject.fuel || 0) + input.furnaceFuel;
        this.furnaceFeedback.textContent = input.name + " +" + input.furnaceFuel;
        this.renderFurnace();
        this.renderInventory();
        return;
      }

      if (!this.furnaceObject.fuel) {
        this.furnaceFeedback.textContent = "需要小煤块";
        return;
      }

      const output = input?.smeltsTo ?? "strange_waste";
      if (!this.canAddToBackpack(output, 1)) {
        this.furnaceFeedback.textContent = "背包空间不足";
        return;
      }

      stack.count -= 1;
      if (stack.count <= 0) this.inventory.removeSlot(area, index);
      this.furnaceObject.fuel -= 1;
      this.audio?.cue?.("furnace", this.furnaceObject);
      this.addToBackpack(output, 1);
      const item = this.inventory.itemDefinition(output);
      this.furnaceFeedback.textContent = "熔炼完成：" + item.name;
      this.audio?.playCraftSuccess();
      this.renderFurnace();
      this.renderInventory();
    }

    openStele() {
      if (!this.openGamePanel("stele")) return;
      this.steleTitle.textContent = "夸赞斌神的石碑";
      this.steleText.textContent = Wilds.STELE_TEXT;
    }

    closeStele() {
      this.closeGamePanel("stele");
    }

    tileInFront(distance) {
      const deltas = {
        up: [0, -1],
        down: [0, 1],
        left: [-1, 0],
        right: [1, 0],
      };
      const [dx, dy] = deltas[this.player.facing] || deltas.down;
      return {
        tx: this.player.tileX + dx * distance,
        ty: this.player.tileY + dy * distance,
      };
    }

    dropInventoryStack(area, index) {
      const stack = this.inventory.getSlot(area, index);
      if (!stack) return;

      if(stack.itemId==="lucian_holy_gun" && this.holyGunRemaining(stack)>0){this.showToast("圣枪冷却中，无法丢弃");return;}

      const dropTile = this.tileInFront(2);
      this.audio?.cue?.("drop");
      this.inventory.removeSlot(area, index);

      if (
        this.selectedSlot &&
        this.selectedSlot.area === area &&
        this.selectedSlot.index === index
      ) {
        this.selectedSlot = null;
      }

      this.spawnDrop(stack.itemId, stack.count, dropTile.tx, dropTile.ty, stack.durability, stack.skillReadyAt);
      this.renderInventory();
      this.syncHeldStats();
      this.hideItemDetails();
    }

    openBackpack() {
      if (!this.openGamePanel("backpack")) return;
      this.swapSelection = null;
      this.renderInventory();
      this.bagButton.setAttribute("aria-expanded", "true");
    }

    closeBackpack() {
      this.closeGamePanel("backpack");
    }

    /* ---------------- Mouse mining ---------------- */

    bindMiningEvents() {
      this.canvas.addEventListener("contextmenu", (event) => {
        if (!this.canUseWorldInput()) return;
        const held = this.getHeldEquipment();
        if (held?.item.worldUse === "creationScroll") {
          event.preventDefault();
          this.useCreationScroll();
        }
      });

      this.canvas.addEventListener("pointermove", (event) => {
        this.handlePointerMove(event);
      });

      this.canvas.addEventListener("pointerdown", (event) => {
        this.handlePointerDown(event);
      });

      this.canvas.addEventListener("pointerup", (event) => {
        this.handlePointerUp(event);
      });

      this.canvas.addEventListener("pointercancel", () => {
        this.releaseMiningPointer();
        this.cancelMining();
      });

      this.canvas.addEventListener("pointerleave", () => {
        if (this.mining) {
          this.releaseMiningPointer();
          this.cancelMining();
        }
        this.pointerInside = false;
        this.pointerTile = null;
        this.hoverTarget = null;
      });
    }

    getPointerWorldPosition(clientX, clientY) {
      const rect = this.canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return null;
      const scale = Math.max(rect.width / CONFIG.VIEW_WIDTH, rect.height / CONFIG.VIEW_HEIGHT);
      const cropX = (CONFIG.VIEW_WIDTH * scale - rect.width) / 2;
      const cropY = (CONFIG.VIEW_HEIGHT * scale - rect.height) / 2;
      const internalX = ((clientX - rect.left) + cropX) / scale;
      const internalY = ((clientY - rect.top) + cropY) / scale;
      return {
        x: this.player.x + (this.player.cameraOffset?.x || 0) - CONFIG.VIEW_WIDTH / 2 + internalX,
        y: this.player.y + (this.player.cameraOffset?.y || 0) - CONFIG.VIEW_HEIGHT / 2 + internalY,
      };
    }

    getPointerTileAt(clientX, clientY) {
      const rect = this.canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return null;

      // The canvas is displayed with object-fit: cover. Convert from the
      // visible cropped area back to 480×300 logical coordinates.
      const scale = Math.max(rect.width / CONFIG.VIEW_WIDTH, rect.height / CONFIG.VIEW_HEIGHT);
      const contentWidth = CONFIG.VIEW_WIDTH * scale;
      const contentHeight = CONFIG.VIEW_HEIGHT * scale;
      const cropX = (contentWidth - rect.width) / 2;
      const cropY = (contentHeight - rect.height) / 2;
      const internalX = ((clientX - rect.left) + cropX) / scale;
      const internalY = ((clientY - rect.top) + cropY) / scale;

      if (internalX < 0 || internalY < 0 || internalX >= CONFIG.VIEW_WIDTH || internalY >= CONFIG.VIEW_HEIGHT) {
        return null;
      }

      const camX = this.player.x + (this.player.cameraOffset?.x || 0) - CONFIG.VIEW_WIDTH / 2;
      const camY = this.player.y + (this.player.cameraOffset?.y || 0) - CONFIG.VIEW_HEIGHT / 2;
      const worldX = camX + internalX;
      const worldY = camY + internalY;

      return {
        tx: Math.floor(worldX / CONFIG.TILE_SIZE),
        ty: Math.floor(worldY / CONFIG.TILE_SIZE),
      };
    }

    withinRange(tx, ty, range) {
      return (
        Math.max(
          Math.abs(tx - this.player.tileX),
          Math.abs(ty - this.player.tileY)
        ) <= range
      );
    }

    /**
     * Core unified collision: a tile is blocked for creatures if it holds a
     * blocking surface feature (any FEATURE not in PASSABLE_FEATURES) or a
     * placed object (including every tile of a multi-tile footprint).
     */
    // Occupancy is a set per tile. Blocking objects reserve one slot even
    // when open; every nonblocking type has its own independent slot.
    objectsAt(tx, ty) {
      const key = tx + "," + ty;
      const indexed = this.placedObjectTiles.get(key);
      const anchor = this.placedObjects.get(key);
      const candidates = [];
      if (!indexed && !anchor) return candidates;
      const isCurrent = object => this.placedObjects.get(object.storageKey || Wilds.Buildings.key(object)) === object ||
        this.placedObjects.get(this.tileKey(object.tx, object.ty)) === object;
      if (indexed instanceof Set) {
        for (const object of indexed) if (isCurrent(object)) candidates.push(object);
      } else if (indexed && isCurrent(indexed)) candidates.push(indexed);
      if (anchor && !(indexed instanceof Set ? indexed.has(anchor) : indexed === anchor) && isCurrent(anchor)) candidates.push(anchor);
      return candidates;
    }

    isGroundBlockedForCreature(tx, ty) {
      return Wilds.featureBlocksMovement(this.world.featureAt(tx, ty)) ||
        this.objectsAt(tx, ty).some(o => Wilds.Buildings.isBlocking(o) && !(Wilds.Buildings.isDoor(o) && o.open));
    }

    // Combat runs after terrain and fixture edits. Share its tile geometry only
    // during that synchronous step, so later edits are visible immediately.
    withCollisionTiles(run) {
      if (this.collisionTiles) return run();
      const tiles = this.frameCollisionTiles ??= new Map();
      this.collisionTiles = tiles;
      try { return run(); }
      finally {
        this.collisionTiles = null;
        tiles.clear();
      }
    }

    readGroundObstacles(tx, ty) {
      if (Wilds.featureBlocksMovement(this.world.featureAt(tx, ty))) return SOLID_FEATURE;
      let shapes = null;
      for (const object of this.objectsAt(tx, ty)) {
        if (!Wilds.Buildings.isBlocking(object)) continue;
        const rectangles = Wilds.Buildings.rectangles(object, (x, y) => this.objectsAt(x, y));
        if (shapes) shapes.push(...rectangles);
        else shapes = rectangles;
      }
      return shapes;
    }

    groundObstaclesAt(tx, ty) {
      const tiles = this.collisionTiles;
      if (!tiles) return this.readGroundObstacles(tx, ty);
      const key = this.tileKey(tx, ty);
      let shapes = tiles.get(key);
      if (shapes === undefined) {
        shapes = this.readGroundObstacles(tx, ty);
        tiles.set(key, shapes);
      }
      return shapes;
    }

    // Exact shared ground footprint, used for feet, mobs, leaps and arrows.
    groundAreaBlocked(left, top, right, bottom) {
      const T = CONFIG.TILE_SIZE;
      const leftTile = Math.floor(left / T), rightTile = Math.floor(right / T);
      const bottomTile = Math.floor(bottom / T);
      for (let ty = Math.floor(top / T); ty <= bottomTile; ty++) {
        for (let tx = leftTile; tx <= rightTile; tx++) {
          const shapes = this.groundObstaclesAt(tx, ty);
          if (shapes === SOLID_FEATURE) return true;
          if (!shapes) continue;
          for (const [x, y, w, h] of shapes) {
            if (right > x && left < x + w && bottom > y && top < y + h) return true;
          }
        }
      }
      return false;
    }

    placedObjectAt(tx, ty) {
      let best = null, bestPriority = Infinity;
      for (const object of this.objectsAt(tx, ty)) {
        const priority = Wilds.Buildings.priority(object);
        if (priority >= bestPriority) continue;
        best = object;
        bestPriority = priority;
        if (priority === 0) break;
      }
      return best;
    }

    getSelectedStack() {
      if (!this.selectedSlot) return null;
      const stack = this.inventory.getSlot(this.selectedSlot.area, this.selectedSlot.index);
      if (!stack) return null;
      return { ...this.selectedSlot, stack, item: this.inventory.itemDefinition(stack.itemId) };
    }

    /**
     * Place a selected placeable item. `footprint` (default [[0,0]]) lets a
     * future multi-tile object claim several tiles; every tile is registered
     * in both `placedObjects` (anchor) and `placedObjectTiles` (occupancy).
     */
    giftPlan(x,y) {
      const radius=3*CONFIG.TILE_SIZE;
      if(!Number.isFinite(x)||!Number.isFinite(y)||Math.abs(x-this.player.x)>CONFIG.VIEW_WIDTH/2||Math.abs(y-this.player.y)>CONFIG.VIEW_HEIGHT/2)return {valid:false,x,y,radius};
      for(let ty=Math.floor((y-radius)/20);ty<=Math.floor((y+radius)/20);ty++)for(let tx=Math.floor((x-radius)/20);tx<=Math.floor((x+radius)/20);tx++) {
        const nearX=Math.max(tx*20,Math.min(x,(tx+1)*20)),nearY=Math.max(ty*20,Math.min(y,(ty+1)*20));
        if(Math.hypot(nearX-x,nearY-y)>radius)continue;
        if(this.world.entranceAt?.(tx,ty) || this.farm?.get(tx+","+ty)?.crop || this.objectsAt(tx,ty).length || this.world.featureAt(tx,ty)!==FEATURE.NONE)return {valid:false,x,y,radius};
      }
      return {valid:true,x,y,radius};
    }

    throwGift(x,y) {
      const selected=this.getSelectedStack(),plan=this.giftPlan(x,y);
      if(this.paused || this.isDead || !selected || selected.item?.throwable!=="blg")return false;
      if(!plan.valid){this.showToast("范围内有固定物，或目标不在视野内");return false;}
      selected.stack.count--;if(selected.stack.count<=0)this.inventory.removeSlot(selected.area,selected.index);
      (this.giftEffects ||= []).push({x,y,radius:plan.radius,startX:this.player.x,startY:this.player.y,age:0,airTime:0.65});
      this.cancelMining();this.renderInventory();this.syncHeldStats();return true;
    }

    updateGiftEffects(dt) {
      if(!this.giftEffects)return;
      for(const effect of this.giftEffects) {
        const before=effect.age;effect.age+=dt;
        if(before<effect.airTime && effect.age>=effect.airTime)this.audio?.playGiftLand?.();
      }
      this.giftEffects=this.giftEffects.filter(effect=>effect.age<effect.airTime+5);
    }

    // Farming time is measured in game days; pause freezes all progression.
    initFarming() {
      this.farm = new FarmPlots();
      this.farmVisited = new Set();
      this.lastRiceScan = null;
      this.waterEffects = [];
      this.world={...this.world};
      const base=this.world.featureAt,remove=this.world.removeFeatureAt,trees=new Set();
      this.farmTrees=trees;
      this.world.featureAt=(x,y)=>trees.has(x+","+y)?FEATURE.TREE:base(x,y);
      this.world.removeFeatureAt=(x,y)=>{trees.delete(x+","+y);remove(x,y);};
    }

    useFarmItem(tx, ty, held = this.getSelectedStack()) {
      const action = worldActionFor(held?.item);
      if (!FARM_WORLD_ACTIONS.has(action)) return false;
      const item = held.item, key = this.tileKey(tx, ty);
      if(!this.withinRange(tx,ty,MINING_RANGE))return true;
      const soil=this.farm.get(key);
      if (action === "fertilize") {
        if(!soil?.crop || soil.growth>=3)return true;
        soil.growth=Math.min(3,soil.growth+1);
        if(--held.stack.count<=0)this.inventory.removeSlot(held.area,held.index);
        if (soil.growth >= 3) this.finishFarmGrowth(key, soil);
        this.audio?.cue?.("fertilize",{tx,ty});
      } else if (action === "waterSoil") {
        const result=this.inventory.craft({output:"glass_bottle",count:1,costs:{[item.id]:1}});
        if(!result.ok){this.showToast("背包空间不足");return true;}
        for(let y=ty-1;y<=ty+1;y++)for(let x=tx-1;x<=tx+1;x++) {
          if(this.world.quench?.(x,y)) this.audio?.cue?.("steam",{tx:x,ty:y});
          const key = this.tileKey(x, y);
          const plot = this.farm.get(key);
          if (plot?.soil && !plot.wet) {
            plot.wet = true;
            this.farm.set(key, plot);
          }
        }
        this.waterEffects.push({tx,ty,age:0});this.audio?.playPourWater?.();
      } else if (action === "till") {
        if(this.world.entranceAt?.(tx,ty) || this.world.terrainAt(tx,ty)!==TERRAIN.GRASS || this.world.isDug(tx,ty) || this.world.featureAt(tx,ty)!==FEATURE.NONE || this.objectsAt(tx,ty).length || soil)return true;
        this.farm.set(key,{tx,ty,soil:true,wet:false,dryAge:0});
        this.consumeToolDurability({area:held.area,index:held.index,itemId:item.id});this.audio?.playDig?.();
      } else {
        const water=item.plant==="rice";
        if(soil?.crop || this.objectsAt(tx,ty).length || this.world.featureAt(tx,ty)!==FEATURE.NONE || (water ? this.world.waterDepthAt(tx,ty)!==1 : !soil?.soil))return true;
        const f=soil||{tx,ty};f.crop=item.plant;f.growth=0;this.farm.set(key,f);
        if(--held.stack.count<=0)this.inventory.removeSlot(held.area,held.index);
        this.audio?.cue?.("plant",{tx,ty});
      }
      this.cancelMining();this.hideItemDetails();this.renderInventory();this.syncHeldStats();return true;
    }

    updateFarming(dt) {
      if (!this.farm) return;
      if(!this.world?.depth) this.discoverWildRice();
      this.advanceFarmDays(dt/CONFIG.REAL_SECONDS_PER_GAME_DAY);
      if (!this.waterEffects.length) return;
      for(const e of this.waterEffects){e.age+=dt;if(e.age>=1.2&&!e.drained){e.drained=true;this.audio?.playWaterDrain?.();}}
      this.waterEffects=this.waterEffects.filter(e=>e.age<1.8);
    }

    discoverWildRice() {
      const tx = this.player.tileX, ty = this.player.tileY;
      const previous = this.lastRiceScan;
      if (previous?.tx === tx && previous.ty === ty) return;
      for (let y = ty - 9; y <= ty + 9; y++) {
        const overlaps = previous && Math.abs(y - previous.ty) <= 9;
        visitNewColumns(tx - 13, tx + 13, overlaps ? previous.tx - 13 : Infinity,
          overlaps ? previous.tx + 13 : Infinity, x => {
            if (!this.isWildRiceCandidate(x, y)) return;
            const key = this.tileKey(x, y);
            if (this.farmVisited.has(key)) return;
            this.farmVisited.add(key);
            if (!this.farm.has(key) && this.world.waterDepthAt(x, y) === 1 && !this.objectsAt(x, y).length) {
              this.farm.set(key, { tx: x, ty: y, crop: "rice", growth: 3 });
            }
          });
      }
      this.lastRiceScan = { tx, ty };
    }

    isWildRiceCandidate(x,y) {
      if(x%3!==0 || y%3!==0)return false;
      const roll=(Math.imul(x,73856093)^Math.imul(y,19349663)^this.world.seed)>>>0;
      // Keep old locations, plus half as many additional isolated locations.
      return roll%13===0 || roll%26===7;
    }

    advanceFarmDays(days, lit, weather=this.weatherAt()) {
      if (!this.farm) return;
      if (!lit) {
        const ambient = this.clock.lighting.darkness < 0.35;
        const portalLights = this.portalEffects?.length ? Wilds.portalLightSources(this.portalEffects) : null;
        lit = (x, y) => this.isPositionLit(x, y, ambient, portalLights);
      }
      for (const key of this.farm.growingOrDryingKeys?.() || this.farm.keys()) {
        const plot = this.farm.get(key);
        if (plot.soil && !plot.wet) {
          plot.dryAge += days;
          if (plot.dryAge >= 1 - 1e-9) {
            this.farm.delete(key);
            continue;
          }
        }
        if (weather==="storm" || !plot.crop || plot.growth >= 3 && plot.crop !== "sapling") continue;
        if (plot.crop === "sapling" || lit((plot.tx + 0.5) * CONFIG.TILE_SIZE, (plot.ty + 0.5) * CONFIG.TILE_SIZE)) {
          plot.growth = Math.min(3, plot.growth + days);
          if (plot.growth >= 3) this.finishFarmGrowth(key, plot);
        }
      }
    }

    advanceSleepingFarm(hours) {
      const original=this.clock.time;
      // Sample illumination along the skipped interval, rather than using dawn's light.
      for(let passed=0;passed<hours;) {
        const step=Math.min(0.25,hours-passed);
        this.clock.time=(original+(passed+step/2)*3600)%86400;
        this.advanceFarmDays(step/24,(x,y)=>this.clock.hours>=6 && this.clock.hours<18 ? this.isPositionLit(x,y) : this.isPositionLitBySource(x,y),this.weatherAt((this.awayDay??this.clock.day)+Math.floor((original+(passed+step/2)*3600)/86400)));passed+=step;
      }
      this.clock.time=original;
    }

    finishFarmGrowth(key, plot) {
      if (plot.crop === "sapling") {
        this.farm.delete(key);
        this.farmTrees.add(key);
        this.invalidateRooms();
      } else this.farm.set(key, plot);
    }

    harvestCrop(tx,ty) {
      const key = this.tileKey(tx, ty);
      const f = this.farm.get(key);if(!f?.crop)return;
      const id=f.crop==="sapling"?"sapling":f.crop+"_seed";
      this.spawnDrop(id,f.growth>=3?2:1,tx,ty);
      if(f.growth>=3&&f.crop!=="sapling")this.spawnDrop(f.crop,1,tx,ty);
      delete f.crop;delete f.growth;
      if (f.soil) this.farm.set(key, f);
      else this.farm.delete(key);
      this.audio?.cue?.("harvest",{tx,ty});
    }

    fillWaterBottle(tx, ty, itemId = "glass_bottle") {
      if (!this.withinRange(tx,ty,MINING_RANGE) || this.world.terrainAt(tx,ty) !== TERRAIN.OCEAN) return false;
      const result = this.inventory.craft({output:"water_bottle",count:1,costs:{[itemId]:1}});
      if (!result.ok) { this.showToast("背包空间不足或没有玻璃瓶"); return false; }
      this.renderInventory(); this.syncHeldStats(); this.hideItemDetails(); this.audio?.playFillWater?.();
      this.showToast("获得装水玻璃瓶"); return true;
    }

    hasWaterSupport(tx, ty) { return this.objectsAt(tx, ty).some(o => Wilds.Buildings.rule(o.type).waterSupport); }

    placementPlan(item, tx, ty) {
      const footprint = Array.isArray(item.footprint) && item.footprint.length
        ? item.footprint
        : SINGLE_TILE_FOOTPRINT;
      const tiles = footprint.map(([offsetX, offsetY]) => ({
        tx: tx + offsetX,
        ty: ty + offsetY,
      }));

      const fixture = Wilds.Buildings.rule(item.placeType);
      const blocking = Wilds.Buildings.isBlocking({ type: item.placeType });
      for (const tile of tiles) {
        if (!this.withinRange(tile.tx, tile.ty, MINING_RANGE)) return { valid: false, tiles };
        if(this.farm?.get(tile.tx+","+tile.ty)?.crop)return {valid:false,tiles};
        const existing = this.objectsAt(tile.tx, tile.ty);
        if (existing.some(o => blocking ? Wilds.Buildings.isBlocking(o) : o.type === item.placeType)) return { valid: false, tiles };
        if (blocking && (tile.tx === this.player.tileX && tile.ty === this.player.tileY)) return { valid: false, tiles };
        if (blocking && this.mobs.some(m => !m.dying && Math.floor(m.x / CONFIG.TILE_SIZE) === tile.tx && Math.floor(m.y / CONFIG.TILE_SIZE) === tile.ty)) return { valid: false, tiles };
        const terrain = this.world.terrainAt(tile.tx, tile.ty);
        if(terrain===TERRAIN.LAVA || this.world.entranceAt?.(tile.tx,tile.ty)) return {valid:false,tiles};
        const water = terrain === TERRAIN.OCEAN;
        const allowedTerrain = fixture.placement === "water" ? water : !water ||
          (fixture.placement !== "land" && existing.some(o => Wilds.Buildings.rule(o.type).waterSupport));
        if (!allowedTerrain) return { valid: false, tiles };
        if (Wilds.featureBlocksMovement(this.world.featureAt(tile.tx, tile.ty))) return { valid: false, tiles };
      }

      return { valid: true, tiles };
    }

    placeSelectedObject(tx, ty, plan) {
      const held = this.getSelectedStack();
      if (!held || !held.item || !held.item.placeType) return false;
      const { valid, tiles } = plan ?? this.placementPlan(held.item, tx, ty);
      if (!valid) return false;

      this.addPlacedObject(held.item, tx, ty, tiles);
      held.stack.count -= 1;
      if (held.stack.count <= 0) {
        this.inventory.removeSlot(held.area, held.index);
        if (
          this.selectedSlot &&
          this.selectedSlot.area === held.area &&
          this.selectedSlot.index === held.index
        ) {
          this.selectedSlot = null;
        }
      }

      this.renderInventory();
      this.syncHeldStats();
      this.hideItemDetails();
      if (this.audio) this.audio.playPlace(held.item,{tx,ty});
      return true;
    }

    addPlacedObject(item, tx, ty, tiles) {
      const fixture = Wilds.Buildings.rule(item.placeType);
      const object = {
        id: ++this.placedObjectSequence,
        type: item.placeType,
        itemId: item.id,
        tx,
        ty,
        tiles,
        open: false,
        storage: fixture.storageSlots ? new Array(fixture.storageSlots).fill(null) : null,
        fuel: fixture.usesFuel ? 0 : null,
      };
      object.storageKey = Wilds.Buildings.key(object);
      this.placedObjects.set(object.storageKey, object);
      for (const tile of tiles) {
        const k = tile.tx + "," + tile.ty;
        const previous = this.placedObjectTiles.get(k);
        const occupants = previous instanceof Set ? previous : new Set(previous ? [previous] : []);
        occupants.add(object);
        this.placedObjectTiles.set(k, occupants);
      }

      this.noteRoomFixtureChange(object, true);
      return object;
    }

    // Open/interact with a placed object based on its type. Called on a
    // short click; a long press instead mines the object (see updateMining).
    openPlacedObject(tx, ty) {
      if (!this.withinRange(tx, ty, MINING_RANGE)) {
        this.showToast("距离太远，靠近一点");
        return false;
      }
      const object = this.placedObjectAt(tx, ty);
      if (!object) return false;

      if (Wilds.Buildings.isDoor(object)) {
        const previous = object.open;
        object.open = !previous;
        // Do not close or swing a panel through a creature's footprint.
        const p = this.player;
        if (this.groundAreaBlocked(p.x - 4, p.y + 1, p.x + 4, p.y + 8) ||
            this.mobs.some(m => !m.dying && this.groundAreaBlocked(m.x - 5, m.y - 5, m.x + 5, m.y + 6))) {
          object.open = previous;
          this.showToast("门口有生物，无法开合");
        }
        if (object.open !== previous) {
          this.invalidateRooms();
          this.audio?.cue?.(object.open ? "doorOpen" : "doorClose", object);
        }
      } else {
        const interaction = Wilds.Buildings.rule(object.type).interact;
        if (interaction) this[interaction](object);
      }

      // Torches are decorative/light-producing; clicking them simply
      // consumes the click so it does not become a mining action.
      return true;
    }

    activateRespawnStele(object) {
      object.active = true;
      object.activatedAt = performance.now();
      this.activeRespawnSteles.add(object);
      if (this.audio) this.audio.playRespawnStele();
      this.drawMinimap();
      if (this.mapOpen) this.drawBigMap();
    }

    trySleep() {
      if (this.sleeping) return;
      if (this.clock.phase.key !== "night") {
        this.showToast("现在无法睡觉");
        return;
      }

      if(!this.firstNightLucianSpawned && this.spawnFirstNightLucian(true)) {
        return;
      }

      this.sleeping = true;
      this.audio?.cue?.("sleep");
      this.keys.clear();
      this.cancelMining();
      this.sleepOverlay.hidden = false;
      this.showToast("睡觉中…", 3000);

      this.finishSleep = () => {
        this.sleepTimeout = 0;
        const skippedHours = (24 - this.clock.hours + 6) % 24;
        this.advanceSleepingFarm(skippedHours);
        this.updateAccessories(skippedHours*CONFIG.REAL_SECONDS_PER_GAME_DAY/24,true);
        this.player.manureDietHours = Math.max(0,(this.player.manureDietHours||0)-skippedHours);
        if (this.clock.hours >= 20) {
          this.clock.day += 1;
        }
        this.clock.time = 6 * 3600;
        this.audio?.cue?.("wake");
        this.sleeping = false;
        this.sleepOverlay.hidden = true;
        this.keys.clear();
        this.lastTileX = null;
        this.lastClockText = null;
        this.lastClockDay = null;
        this.lastClockPhase = null;
        this.syncHud(true);
        this.showToast("天亮了");
      };
      this.sleepFinishAt=performance.now()+3000;
      this.sleepTimeout=window.setTimeout(this.finishSleep,3000);
    }

    closeSleep() {
      this.finishSleep=null;
      if (this.sleepTimeout) {
        window.clearTimeout(this.sleepTimeout);
        this.sleepTimeout = 0;
      }
      this.sleeping = false;
      if (this.sleepOverlay) this.sleepOverlay.hidden = true;
    }

    applyDaylightDamage(dt) {
      if (dt <= 0 || this.world?.depth || this.weatherAt()==="storm") return;
      const now = performance.now();
      for (const mob of this.mobs) {
        if (!mob.monster || mob.dying || mob.portalFrozen || this.closedRoomAtPosition(mob.x, mob.y)) continue;
        mob.health = Math.max(0, mob.health - 10 * dt * this.mobDamageMultiplier(mob));
        mob.hitFlashUntil = now + 120;
        if (mob.health <= 0) {
          this.beginMobDeath(mob, "sun");
        }
      }
    }

    miningTargetAt(tx, ty, object, areaTool=null) {
      if (!this.world || !this.canUseWorldInput()) return null;
      if (!areaTool && !this.withinRange(tx, ty, MINING_RANGE)) return null;
      if(this.world.entranceAt?.(tx,ty)) return null;
      if (object === undefined ? this.placedObjectAt(tx, ty) : object) return null;

      if (this.farm?.get(this.tileKey(tx, ty))?.crop) return { tx, ty, kind: CROP_MINING };
      const featureKind = MINING_BY_FEATURE.get(this.world.featureAt(tx, ty));
      if (featureKind) {
        const tier=MINING_RULES[featureKind].tier;
        if(tier && !this.isCreative()) {
          const tool=areaTool || this.getHeldEquipment()?.item;
          if(tool?.toolType!=="pickaxe" || (tool.tier ?? (tool.id==="stone_pickaxe"?2:1))<tier)
            return areaTool ? null : {tx,ty,kind:featureKind,locked:true};
        }
        return { tx, ty, kind: featureKind };
      }

      if (this.world.isDug(tx, ty)) return null;

      const terrain=this.world.terrainAt(tx,ty);
      const kind = this.world.depth && terrain===TERRAIN.OCEAN ? "rock" : MINING_BY_TERRAIN.get(terrain);
      return kind ? { tx, ty, kind } : null;
    }

    /**
     * Which tile the held selection wants to target, and how fast it mines.
     * The matching tool (axe/shovel/pickaxe) sets normal speed; otherwise a
     * 4× "bare hand / wrong tool" penalty applies.
     */
    miningProfile(kind, objectType = null) {
      if (this.isCreative()) {
        return { duration: BASE_MINING_DURATION_MS / fastestMiningSpeed, tool: null };
      }
      if (kind === CROP_MINING) return { duration: BASE_MINING_DURATION_MS, tool: null };
      const requiredTool = kind === "placed"
        ? Wilds.Buildings.miningTool(objectType)
        : MINING_RULES[kind]?.tool;
      const held = this.getHeldEquipment();

      if (held && requiredTool && held.item.toolType === requiredTool) {
        const multiplier = Math.max(0.1, Number(held.item.speedMultiplier) || 1);
        return {
          duration: BASE_MINING_DURATION_MS / multiplier,
          tool: {
            area: held.area,
            index: held.index,
            itemId: held.stack.itemId,
          },
        };
      }

      return {
        duration: BASE_MINING_DURATION_MS * HAND_MINING_MULTIPLIER,
        tool: null,
      };
    }

    handlePointerMove(event) {
      if (!this.canUseWorldInput()) return;

      this.pointerClientX = event.clientX;
      this.pointerClientY = event.clientY;
      const tile = this.getPointerTileAt(event.clientX, event.clientY);
      if (!tile) return;

      this.pointerInside = true;
      this.pointerTile = tile;

      if ((this.mining || this.groundClickCandidate) && ((this.mining || this.groundClickCandidate).tx !== tile.tx || (this.mining || this.groundClickCandidate).ty !== tile.ty)) {
        this.cancelMining();
      }

      this.updatePointerTarget();
    }

    handlePointerDown(event) {
      if (!this.canUseWorldInput() || this.player.portalFrozen || event.button !== 0) return;

      this.pointerClientX = event.clientX;
      this.pointerClientY = event.clientY;
      const tile = this.getPointerTileAt(event.clientX, event.clientY);
      if (!tile) return;

      this.pointerInside = true;
      this.pointerTile = tile;

      const now = performance.now();
      const pointerWorld = this.getPointerWorldPosition(event.clientX, event.clientY);
      const object = this.placedObjectAt(tile.tx, tile.ty);
      const fixedFeature = Wilds.featureBlocksMovement(this.world.featureAt(tile.tx, tile.ty));
      const clickedMob = pointerWorld ? this.findMobAtPointer(pointerWorld.x, pointerWorld.y) : null;
      // Passable layers under a creature must not intercept its attack click.
      if (clickedMob && (!object || !Wilds.Buildings.isBlocking(object))) {
        event.preventDefault();
        this.cancelMining();
        const held = this.getHeldEquipment();
        if (worldActionFor(held?.item) === "bow" && !fixedFeature) {
          this.performHeldClick(tile.tx, tile.ty, pointerWorld);
          return;
        }
        if (now < this.nextAttackAt) return;
        this.nextAttackAt = now + 360;
        if (held?.item.toolType==="sword") this.audio?.cue?.("swing");
        if (!clickedMob.portalFrozen) this.audio?.cue?.("strike",clickedMob);
        this.damageMob(clickedMob, this.player.attackDamage);
        if (held && held.item.attackBonus > 0) {
          this.consumeToolDurability({ area: held.area, index: held.index, itemId: held.stack.itemId });
        }
        this.hideItemDetails();
        return;
      }

      // A placed object opens on a short click and is mined on a long press.
      if (object) {
        event.preventDefault();
        if (!this.withinRange(tile.tx, tile.ty, MINING_RANGE)) {
          this.hoverTarget = null;
          this.showToast("距离太远，靠近一点");
          return;
        }
        this.objectClickCandidate = tile;
        this.startMiningPress({
          ...tile,
          kind: "placed",
          objectType: object.type,
          itemId: object.itemId,
        });
        this.captureMiningPointer(event.pointerId);
        return;
      }

      // A short click uses the held item; holding always digs the target.
      const action = worldActionFor(this.getSelectedStack()?.item);
      if (!fixedFeature && action) {
        this.groundClickCandidate = { ...tile, point: pointerWorld, startedAt: now };
      }

      const target = this.miningTargetAt(tile.tx, tile.ty, object);
      if (!target && !this.groundClickCandidate) return;
      event.preventDefault();
      if (target) this.startMiningPress(target);
      this.captureMiningPointer(event.pointerId);
    }

    startMiningPress(target) {
      if (target.locked) this.audio?.cue?.("deflect",target);
      this.hideItemDetails();
      this.hoverTarget = target;
      const profile = this.miningProfile(target.kind, target.objectType);
      this.mining = {
        ...target,
        ...profile,
        start: performance.now(),
        progress: 0,
      };
    }

    captureMiningPointer(pointerId) {
      try {
        this.canvas.setPointerCapture(pointerId);
        this.pointerId = pointerId;
      } catch {
        this.pointerId = null;
      }
    }

    performHeldClick(tx, ty, pointerWorld) {
      const held = this.getSelectedStack();
      const action = worldActionFor(held?.item);
      if (FARM_WORLD_ACTIONS.has(action)) {
        this.useFarmItem(tx, ty, held);
      } else if (action === "fillWater") {
        this.fillWaterBottle(tx, ty, held.item.id);
      } else if (action === "gift" && pointerWorld) {
        this.throwGift(pointerWorld.x, pointerWorld.y);
      } else if (action === "place") {
        if (!this.withinRange(tx, ty, MINING_RANGE)) {
          this.showToast("距离太远，靠近一点");
          return;
        }
        this.hideItemDetails();
        this.placeSelectedObject(tx, ty);
      } else if (held?.area === "equipment" && held.item?.kind === "equipment") {
        if (action === "creationScroll") this.useCreationScroll();
        if (action === "bow" && pointerWorld) this.shootBow(held, pointerWorld);
      }
    }

    shootBow(held, target) {
      const now = performance.now();
      if (now < this.nextAttackAt) return;
      this.nextAttackAt = now + 360;
      const count=held.item.volleySize ?? 1;
      const dx=target.x-this.player.x, dy=target.y-this.player.y;
      const length=Math.hypot(dx,dy);
      if(!length) return;
      this.audio?.cue?.(count>1 ? "volley" : "bow");
      for(let i=0;i<count;i++) {
        const offset=(i-(count-1)/2)*CONFIG.TILE_SIZE*.25;
        const ox=-dy/length*offset, oy=dx/length*offset;
        this.spawnProjectile("arrow","player",this.player.x+ox,this.player.y+oy,
          target.x+ox,target.y+oy,held.item.attackDamage || 40,280,12*CONFIG.TILE_SIZE);
      }
      this.consumeToolDurability({ area: held.area, index: held.index, itemId: held.stack.itemId });
      this.hideItemDetails();
    }

    handlePointerUp() {
      this.releaseMiningPointer();
      if (!this.canUseWorldInput()) {
        this.cancelMining();
        return;
      }
      const candidate = this.objectClickCandidate;
      const groundClick=this.groundClickCandidate;
      const wasObjectPress = Boolean(
        this.mining &&
        this.mining.kind === "placed" &&
        this.mining.progress < 1
      );

      this.cancelMining();
      if (candidate && wasObjectPress) {
        const { tx, ty } = candidate;
        const object = this.placedObjectAt(tx, ty);
        const interactive = object && (Wilds.Buildings.isDoor(object) || Wilds.Buildings.rule(object.type).interact);
        const item = this.getSelectedStack()?.item;
        // Decorative layers remain stackable on a short click. Holding always mines.
        const plan = !interactive && item?.placeType ? this.placementPlan(item, tx, ty) : null;
        if (plan?.valid) this.placeSelectedObject(tx, ty, plan);
        else this.openPlacedObject(tx, ty);
      }
      if (groundClick && performance.now() - groundClick.startedAt < SHORT_CLICK_MS && !this.paused && !this.isDead) {
        this.performHeldClick(groundClick.tx,groundClick.ty,groundClick.point);
      }
      this.refreshPointerTile();
      this.updatePointerTarget();
    }

    releaseMiningPointer() {
      if (this.pointerId === null) return;
      try {
        this.canvas.releasePointerCapture(this.pointerId);
      } catch (error) {
        // The pointer may already have been released by the browser.
      }
      this.pointerId = null;
    }

    cancelMining() {
      this.mining = null;
      this.objectClickCandidate = null;
      this.groundClickCandidate = null;
    }

    refreshPointerTile() {
      if (!this.pointerInside || !this.canUseWorldInput()) return;

      const tile = this.getPointerTileAt(this.pointerClientX, this.pointerClientY);
      this.pointerTile = tile;

      if (!tile) {
        this.cancelMining();
        return;
      }

      if ((this.mining || this.groundClickCandidate) && ((this.mining || this.groundClickCandidate).tx !== tile.tx || (this.mining || this.groundClickCandidate).ty !== tile.ty)) {
        this.cancelMining();
      }
    }

    updatePointerTarget() {
      if (!this.pointerInside || !this.pointerTile || !this.canUseWorldInput()) {
        this.hoverTarget = null;
        return;
      }

      this.hoverTarget = this.miningTargetAt(this.pointerTile.tx, this.pointerTile.ty);
    }

    updateMining(now) {
      const press = this.mining;
      if (!press) return;
      if (!this.canUseWorldInput()) {
        this.cancelMining();
        return;
      }

      const { tx, ty, kind } = press;
      const placed = kind === "placed";
      const target = placed ? this.placedObjectAt(tx, ty) : this.miningTargetAt(tx, ty);
      const matches = target && (placed ? target.itemId === press.itemId && this.withinRange(tx, ty, MINING_RANGE) : target.kind === kind);
      if (!matches) {
        this.cancelMining();
        return;
      }

      if(target.locked || press.locked) {press.progress=0;return;}
      press.progress = Math.min(1, (now - press.start) / press.duration);
      if (press.progress < 1) return;

      if (placed) this.finishObjectMining(press);
      else this.finishMining(target);
      this.consumeToolDurability(press.tool);
      this.cancelMining();
      this.updatePointerTarget();
    }

    detachPlacedObject(object) {
      this.placedObjects.delete(object.storageKey || Wilds.Buildings.key(object));
      if (object.type === "respawn_stele") this.activeRespawnSteles.delete(object);
      for (const tile of object.tiles || [{ tx: object.tx, ty: object.ty }]) {
        const key = tile.tx + "," + tile.ty;
        const occupants = this.placedObjectTiles.get(key);
        if (occupants instanceof Set) {
          occupants.delete(object);
          if (!occupants.size) this.placedObjectTiles.delete(key);
        } else if (occupants === object) this.placedObjectTiles.delete(key);
      }
      this.noteRoomFixtureChange(object, false);
    }

    finishObjectMining(mining) {
      const object = this.placedObjectAt(mining.tx, mining.ty);
      if (!object) return;
      if (Wilds.Buildings.isBlocking(object)) {
        const torches = new Set((object.tiles || [object]).flatMap(tile => this.objectsAt(tile.tx, tile.ty).filter(o => o.type === "torch")));
        for (const torch of torches) {
          this.detachPlacedObject(torch);
          this.spawnDrop(torch.itemId, 1, torch.tx, torch.ty);
        }
      }
      this.audio?.field?.fixture(object,object,"Break");
      this.detachPlacedObject(object);
      if (object.type === "storage_chest" && object.storage) {
        for (const stack of object.storage) {
          if (stack) this.spawnDrop(stack.itemId, stack.count, mining.tx, mining.ty, stack.durability, stack.skillReadyAt);
        }
      }
      if(object.type!=="monster_cage") this.spawnDrop(object.itemId, 1, mining.tx, mining.ty);
      this.drawMinimap();
      if (this.mapOpen) this.drawBigMap();
    }

    passiveSlot(effect) {
      if(this.isCreative()) return null;
      return this.inventory?.accessories?.find(s=>s && Wilds.ITEMS[s.itemId]?.passive===effect);
    }

    hasLantern() { return !!this.passiveSlot("light"); }

    reviveHoursLeft() {
      return this.reviveReady ? Math.max(0,this.reviveReady-this.clock.day*24-this.clock.hours) : 0;
    }

    syncAccessories() {
      if(!this.player || !this.inventory?.accessories) return;
      const necklace=this.passiveSlot("health");
      this.audio?.field?.accessories(this);
      this.player.maxHealth=CONFIG.HEALTH_MAX+(necklace?Wilds.ITEMS[necklace.itemId].healthBonus:0);
      this.player.health=Math.min(this.player.health,this.player.maxHealth);
      this.refreshAccessoryStatus();
    }

    refreshAccessoryStatus() {
      if(!this.accessoryStatus) return;
      const hours=this.reviveHoursLeft();
      const message=hours>0 ? "复活甲冷却 · "+Math.ceil(hours*60)+" 游戏分钟" : "仅佩戴时生效 · 同款限一件";
      if(this.accessoryStatus.textContent!==message) this.accessoryStatus.textContent=message;
    }

    wearAccessory(stack,amount) {
      const slots=this.inventory.accessories, index=slots.indexOf(stack);
      const life=stack.durability??Wilds.ITEMS[stack.itemId].maxDurability;
      stack.durability=Math.max(0,life-amount);
      if(stack.durability<1e-7) {
        this.audio?.cue?.("broken");
        slots[index]=null;
        this.syncAccessories();
      }
      if(this.backpackOpen && Math.ceil(life)!==Math.ceil(stack.durability))
        this.renderInventorySlot(this.inventoryButtons.accessories[index],"accessories",index);
    }

    updateAccessories(dt,sleep=false) {
      if(!this.inventory?.accessories || this.isCreative()) return;
      for(const stack of this.inventory.accessories) {
        if(!stack) continue;
        const effect=Wilds.ITEMS[stack.itemId].passive;
        if(effect==="health" || (effect==="light" && !sleep)) this.wearAccessory(stack,dt);
      }
      if(this.backpackOpen) this.refreshAccessoryStatus();
    }

    castGoldSlash(gear) {
      if(this.player.portalFrozen || this.holyGunRemaining(gear.stack)>0) return false;
      const {tileX,tileY,facing}=this.player;
      const [dx,dy]=({up:[0,-1],down:[0,1],left:[-1,0],right:[1,0]})[facing];
      const size=CONFIG.TILE_SIZE;
      const targets=this.mobs.filter(m=>{
        if(m.dying || m.portalFrozen) return false;
        const x=Math.floor(m.x/size)-tileX, y=Math.floor(m.y/size)-tileY;
        const forward=x*dx+y*dy;
        return forward>=1 && forward<=5 && Math.abs(x*dy-y*dx)<=1;
      });
      this.world.goldSlash={x:(tileX+.5)*size,y:(tileY+.5)*size,dx,dy,start:this.elapsed};
      this.audio?.cue?.("slash");
      this.useEquippedSkill(gear,8,5);
      for(const mob of targets) this.damageMob(mob,50);
      return true;
    }

    useMiningSkill(gear) {
      if(this.player.portalFrozen || !this.pointerInside || this.holyGunRemaining(gear.stack)>0) return;
      const point=this.getPointerWorldPosition(this.pointerClientX,this.pointerClientY);
      if(!point) return;
      if(gear.item.skill==="waterJet") {
        if(this.sprayWater(point)) this.useEquippedSkill(gear,3);
        return;
      }
      const S=CONFIG.TILE_SIZE, cx=Math.floor(point.x/S),cy=Math.floor(point.y/S);
      if(!this.withinRange(cx,cy,MINING_RANGE)) return;
      const type=gear.item.toolType, radius=type==="shovel"?2:1;
      let worked=false;
      for(let tx=cx-radius;tx<=cx+radius;tx++) for(let ty=cy-radius;ty<=cy+radius;ty++) {
        const t=this.miningTargetAt(tx,ty,undefined,gear.item);
        if(!t) continue;
        if(type==="hoe") {
          const key=this.tileKey(tx,ty);
          if(t.kind!=="dirt" || this.farm.has(key)) continue;
          this.farm.set(key,{tx,ty,soil:true,wet:false,dryAge:0});
        } else {
          if(MINING_RULES[t.kind]?.tool!==type) continue;
          this.finishMining(t,true);
        }
        worked=true;
      }
      if(worked) {
        this.audio?.cue?.("gold_"+type,{tx:cx,ty:cy});
        this.useEquippedSkill(gear,10,5);
      }
    }

    sprayWater(point) {
      const {x,y}=this.player, S=CONFIG.TILE_SIZE;
      const distance=Math.hypot(point.x-x,point.y-y);
      if(!distance) return false;
      const dx=(point.x-x)/distance,dy=(point.y-y)/distance;
      const cells=new Set();
      let length=0;
      // Sweep a transverse slice one logical pixel at a time, stopping at walls.
      for(let i=0;i<=12*S;i++) {
        const slice=[];
        for(let j=-4;j<=4;j++) {
          const offset=j*S/24;
          const tx=Math.floor((x+i*dx-offset*dy)/S),ty=Math.floor((y+i*dy+offset*dx)/S);
          const k=this.tileKey(tx,ty);
          if(!cells.has(k)) slice.push({tx,ty,k});
        }
        if(slice.some(t=>this.isGroundBlockedForCreature(t.tx,t.ty))) break;
        length=i;
        for(const {tx,ty,k} of slice) {
          if(cells.has(k)) continue;
          cells.add(k);
          if(this.world.quench?.(tx,ty)) this.audio?.cue?.("steam",{tx,ty});
          const plot=this.farm.get(k);
          if(plot?.soil && !plot.wet) {plot.wet=true;this.farm.set(k,plot);}
        }
      }
      for(const mob of this.mobs) {
        if(mob.dying || mob.portalFrozen || !cells.has(this.tileKey(Math.floor(mob.x/S),Math.floor(mob.y/S)))) continue;
        this.audio?.cue?.("splash",mob);
        mob.summonerIgnite=null;
        if(mob.type==="enderman") {
          mob.health=1;
          mob.waterDeathRemaining??=1.5;
        } else this.damageMob(mob,10);
      }
      this.waterJet={x,y,endX:x+dx*length,endY:y+dy*length,life:.32};
      this.audio?.cue?.("jet");
      return true;
    }

    consumeToolDurability(tool, amount=1) {
      if (!tool || this.isCreative()) return;

      const stack = this.inventory.getSlot(tool.area, tool.index);
      if (!stack || stack.itemId !== tool.itemId) return;

      const item = this.inventory.itemDefinition(stack.itemId);
      if (!item || item.kind !== "equipment" || item.unbreakable) return;

      const maximum = item.maxDurability || 1;
      const current = Number.isFinite(stack.durability) ? stack.durability : maximum;
      const next = Math.max(0, current - amount);

      const warning = Math.max(1, Math.floor(maximum*.1));
      if (next>0 && current>warning && next<=warning) this.audio?.cue?.("crack");
      if (next <= 0) {
        this.audio?.cue?.("broken");
        this.inventory.removeSlot(tool.area, tool.index);
        if(tool.area==="equipment") {
          for(const area of ["backpack","equipment"]) {
            const slots=this.inventory.getSlots(area);
            const replacement=slots.findIndex(s=>s?.itemId===tool.itemId && (s.durability??maximum)>0);
            if(replacement<0)continue;
            this.inventory.setSlot("equipment",tool.index,slots[replacement]);
            this.audio?.cue?.("replace");
            this.inventory.removeSlot(area,replacement);
            break;
          }
        }
      } else {
        stack.durability = next;
      }

      this.renderInventory();
      this.syncHeldStats();
    }

    finishMining(target,silent=false) {
      const { kind, tx, ty } = target;
      if (kind === CROP_MINING) {
        this.harvestCrop(tx, ty);
        return;
      }
      const rule = MINING_RULES[kind];
      if (!rule || (rule.once && this.world.isDug(tx, ty))) return;
      if (rule.feature != null) {
        this.world.removeFeatureAt(tx, ty);
        if (Wilds.featureBlocksMovement(rule.feature)) this.invalidateRooms();
      } else {
        this.world.markDug(tx, ty);
        if (rule.terrain === TERRAIN.GRASS) this.farm?.delete(this.tileKey(tx, ty));
      }
      for (const [id, count] of rule.drops) this.spawnDrop(id, count, tx, ty);
      if (rule.bonusDrop) {
        const [id, count, chance] = rule.bonusDrop;
        if (Math.random() < chance) this.spawnDrop(id, count, tx, ty);
      }
      if(!silent) this.audio?.[rule.sound]?.(target);
      if (["diamond","malachite","platinum","calcium"].includes(kind)) this.audio?.cue?.("rare",target);
    }

    dropDistance(drop) {
      const centerX = (drop.tx + 0.5) * CONFIG.TILE_SIZE;
      const centerY = (drop.ty + 0.5) * CONFIG.TILE_SIZE;
      return Math.hypot(this.player.x - centerX, this.player.y - centerY);
    }

    spawnDrop(itemId, count, tx, ty, durability, skillReadyAt) {
      if(this.world?.terrainAt?.(tx,ty)===TERRAIN.LAVA) {
        this.audio?.cue?.("melt",{tx,ty});
        return;
      }
      const now = performance.now();
      const distance = this.dropDistance({ tx, ty });

      this.drops.push({
        id: ++this.dropSequence,
        itemId,
        count,
        durability: Number.isFinite(durability) ? durability : undefined,
        skillReadyAt,
        tx,
        ty,
        createdAt: now,
        expiresAt: now + CONFIG.DROP_LIFETIME_MS,
        // A drop created on top of the player must be stepped away from
        // before it can be picked back up.
        armed: distance > PICKUP_RADIUS,
      });
    }

    expireDrops(now) {
      if (!this.drops.length) return;
      const time = Number.isFinite(now) ? now : performance.now();
      for (let i = this.drops.length - 1; i >= 0; i -= 1) {
        if (time >= this.drops[i].expiresAt) {
          this.drops.splice(i, 1);
        }
      }
    }

    collectNearbyDrops(now) {
      if (!this.drops.length || !this.player) return;

      const time = Number.isFinite(now) ? now : performance.now();
      let changed = false;

      for (let i = this.drops.length - 1; i >= 0; i -= 1) {
        const drop = this.drops[i];

        if (time >= drop.expiresAt) {
          this.drops.splice(i, 1);
          continue;
        }

        const distance = this.dropDistance(drop);

        if (!drop.armed) {
          if (distance > PICKUP_RADIUS) {
            drop.armed = true;
          }
          continue;
        }

        if (distance > PICKUP_RADIUS) continue;

        const item = this.inventory.itemDefinition(drop.itemId);
        let accepted = 0;
        if (item && item.kind === "equipment" && this.inventory.maxStackFor(drop.itemId)===1) {
          accepted = this.inventory.addEquipment(drop.itemId, drop.durability, drop.skillReadyAt) ? 1 : 0;
        } else {
          accepted = this.inventory.addItem(drop.itemId, drop.count);
        }
        if (accepted <= 0) continue;
        this.audio?.cue?.(drop.itemId==="ancient_gem" ? "relic" : "pickup");
        this.showToast("拾取了【"+Wilds.ITEMS[drop.itemId].name+"】",1300);

        drop.count -= accepted;
        changed = true;

        if (drop.count <= 0) {
          this.drops.splice(i, 1);
        }
      }

      if (changed) {
        this.renderInventory();
        this.syncHeldStats();
      }
    }

    renderTarget() {
      if (!this.canUseWorldInput()) return null;
      const selected = this.getSelectedStack();
      if (selected?.item.skill === "portal" && this.pointerInside && !this.player.portalFrozen) {
        const point = this.getPointerWorldPosition(this.pointerClientX, this.pointerClientY);
        if (point) return { ...this.portalPlan(point.x, point.y), kind: "portal" };
      }
      if (!this.mining && selected?.item?.throwable === "blg" && this.pointerInside) {
        const point=this.getPointerWorldPosition(this.pointerClientX,this.pointerClientY);
        if(point)return {...this.giftPlan(point.x,point.y),kind:"gift"};
      }
      if (!this.mining && this.pointerInside && this.pointerTile && selected?.item?.placeType) {
        const { tx, ty } = this.pointerTile;
        const { valid, tiles } = this.placementPlan(selected.item, tx, ty);
        return { tx, ty, kind: "placement", valid, object: {
          tx, ty, type: selected.item.placeType, itemId: selected.item.id, id: 0, tiles, open: false,
        } };
      }
      if (!this.hoverTarget && !this.mining) return null;

      const target = this.mining || this.hoverTarget;
      if (!target) return null;

      return {
        tx: target.tx,
        ty: target.ty,
        kind: target.kind,
        progress: this.mining ? this.mining.progress : 0,
        active: Boolean(this.mining),
      };
    }

    /* ---------------- HUD ---------------- */

    updateSurvival(gameHoursDelta) {
      if (this.isCreative() || !this.player || this.isDead || gameHoursDelta <= 0) return;

      const player = this.player;
      const day = this.clock.day;
      const hours = this.clock.hours;
      const afterSecondDawn =
        day > 2 || (day === 2 && hours >= 6);

      if (afterSecondDawn) {
        const fullyFed = player.satiety >= player.maxSatiety - 0.0001;
        if (fullyFed && this.satietyGraceRemaining > 0) {
          this.satietyGraceRemaining = Math.max(
            0,
            this.satietyGraceRemaining - gameHoursDelta
          );
        } else {
          player.satiety = Math.max(
            0,
            player.satiety - gameHoursDelta * (CONFIG.SATIETY_DRAIN_PER_GAME_DAY / 24)
          );
        }
      }

      player.updateEffects(gameHoursDelta);

      if (
        player.satiety >= player.maxSatiety - 0.0001 &&
        player.health > 0 &&
        player.health < player.maxHealth
      ) {
        player.health = Math.min(
          player.maxHealth,
          player.health + gameHoursDelta * CONFIG.SATIETY_REGEN_HEALTH_PER_GAME_HOUR
        );
      }
    }

    /* ---------------- Mobs, spawning, combat and projectiles ---------------- */

    spawnMob(type, tx, ty) {
      const definition = MOB_TYPES[type];
      if (!definition) return null;
      const mob = {
        id: ++this.mobSequence,
        type,
        name: definition.name,
        monster: definition.monster,
        aquatic: Boolean(definition.aquatic),
        provoked: false,
        maxHealth: definition.maxHealth,
        health: definition.maxHealth,
        speed: definition.speed,
        x: (tx + 0.5) * CONFIG.TILE_SIZE,
        y: (ty + 0.5) * CONFIG.TILE_SIZE,
        lastSafeX: (tx + 0.5) * CONFIG.TILE_SIZE,
        lastSafeY: (ty + 0.5) * CONFIG.TILE_SIZE,
        dirX: Math.random() * 2 - 1,
        dirY: Math.random() * 2 - 1,
        nextDecisionAt: 0,
        fleeUntil: 0,
        attackAt: 0,
        aggro: false,
        // Pig timers use game hours; spiders use simulation time for their leap.
        manureHoursRemaining: type === "pig" ? 12 + Math.random() * 12 : null,
        jumpCooldown: 0,
        jump: null,
        blinkCooldown: 0,
        blinkRetry: 0,
        blinkFlash: 0,
        oxygen: CONFIG.OXYGEN_MAX,
        maxOxygen: CONFIG.OXYGEN_MAX,
        deepWaterEscape: false,
        portalLandEscape: false,
        beached: false,
        portalFrozen: false,
        portalOwner: null,
        waterDeathRemaining: null,
        hitFlashUntil: 0,
        dying: false,
        deathStartedAt: 0,
        deathDuration: MOB_DEATH_ANIMATION_MS,
      };
      this.mobs.push(mob);
      return mob;
    }

    invalidateRooms() { this.roomTopologyDirty = true; }

    noteRoomFixtureChange(object, added) {
      const count = this.placedObjects.size;
      if (this.roomTopologyDirty || !this.roomIndex || this.roomObjectCount !== count + (added ? -1 : 1) ||
          object.type === "roof" || Wilds.Buildings.isBlocking(object)) {
        this.invalidateRooms();
        return;
      }
      this.roomIndex.updateLightFixture(object, added);
      this.roomObjectCount = count;
    }

    getRoomIndex() {
      const count = this.placedObjects?.size || 0;
      if (!this.roomIndex || this.roomTopologyDirty || this.roomObjectCount !== count) {
        const objects = this.placedObjects ? [...this.placedObjects.values()] : [];
        this.roomIndex = new Wilds.Buildings.RoomIndex(objects, (tx, ty) => this.isGroundBlockedForCreature(tx, ty));
        this.roomObjectCount = count;
        this.roomTopologyDirty = false;
      }
      return this.roomIndex;
    }

    closedRoomAtPosition(x, y) {
      return this.getRoomIndex().at(Math.floor(x / CONFIG.TILE_SIZE), Math.floor(y / CONFIG.TILE_SIZE));
    }

    canMonsterAggro(mob) {
      if (this.isCreative()) return false;
      return Boolean(this.closedRoomAtPosition(mob.x, mob.y)) === Boolean(this.closedRoomAtPosition(this.player.x, this.player.y));
    }

    isRoomInView(room) {
      const { x, y } = this.player;
      const halfWidth = (CONFIG.VIEW_WIDTH + CONFIG.TILE_SIZE) / 2;
      const halfHeight = (CONFIG.VIEW_HEIGHT + CONFIG.TILE_SIZE) / 2;
      const bounds = room.bounds;
      if (bounds && (bounds.left > x + halfWidth || bounds.right < x - halfWidth ||
          bounds.top > y + halfHeight || bounds.bottom < y - halfHeight)) return false;
      return (room.surfaceCells || room.cells).some(tile =>
        Math.abs((tile.tx + 0.5) * CONFIG.TILE_SIZE - x) <= halfWidth &&
        Math.abs((tile.ty + 0.5) * CONFIG.TILE_SIZE - y) <= halfHeight);
    }

    monsterSpawnAllowed(tx, ty, knownUnlit = false) {
      if(this.world?.depth && (this.world.terrainAt(tx,ty)!==TERRAIN.ROCK ||
          this.isMobInView({x:(tx+.5)*CONFIG.TILE_SIZE,y:(ty+.5)*CONFIG.TILE_SIZE}))) return false;
      const x = (tx + 0.5) * CONFIG.TILE_SIZE, y = (ty + 0.5) * CONFIG.TILE_SIZE;
      const rooms = this.getRoomIndex();
      const room = rooms.at(tx, ty);
      const hour = this.clock.hours;
      if (room ? this.isRoomInView(room) : !this.world?.depth && this.weatherAt()!=="storm" && !(hour >= 20 || hour < 6)) return false;
      return knownUnlit || !this.isPositionLitBySource(x, y, rooms, room);
    }

    isPositionLit(x, y, ambient = this.clock.lighting.darkness < 0.35, portalLights) {
      const rooms = this.getRoomIndex();
      const room = rooms.at(Math.floor(x / CONFIG.TILE_SIZE), Math.floor(y / CONFIG.TILE_SIZE));
      return (!this.world?.depth && !room && ambient) || this.isPositionLitBySource(x, y, rooms, room, portalLights);
    }

    isPositionLitBySource(x, y, rooms = this.getRoomIndex(),
      room = rooms.at(Math.floor(x / CONFIG.TILE_SIZE), Math.floor(y / CONFIG.TILE_SIZE)), portalLights) {
      if (this.portalEffects?.length) {
        const lights = portalLights ?? Wilds.portalLightSources(this.portalEffects);
        if (lights.some(light => Math.hypot(x - light.x, y - light.y) < light.radius &&
          rooms.at(Math.floor(light.x / CONFIG.TILE_SIZE), Math.floor(light.y / CONFIG.TILE_SIZE)) === room)) return true;
      }
      const S=CONFIG.TILE_SIZE;
      if(!this.awayFarm && this.hasLantern() && Math.hypot(x-this.player.x,y-this.player.y)<6*S &&
         rooms.at(this.player.tileX,this.player.tileY)===room) return true;
      if(this.world?.lava && !room) {
        for(const l of this.world.lava.values()) if((x-l.x)**2+(y-l.y)**2<l.radius**2) return true;
      }
      return rooms.hasStaticLightAt(x, y, room);
    }

    findMobSpawnTile(monster) {
      if(!monster && this.world?.depth) return null;
      const px = this.player.tileX;
      const py = this.player.tileY;
      if (monster) {
        // Sample the same ordered pool without copying every room's floor tiles.
        let cellCount = 0;
        const ranges = [];
        for (const room of this.getRoomIndex().closedRooms) {
          if (!room.cells.length || this.isRoomInView(room)) continue;
          cellCount += room.cells.length;
          ranges.push({ cells: room.cells, end: cellCount });
        }
        for (let attempt = 0; attempt < Math.min(80, cellCount * 2); attempt++) {
          const offset = Math.floor(Math.random() * cellCount);
          let left = 0, right = ranges.length - 1;
          while (left < right) {
            const middle = Math.floor((left + right) / 2);
            if (offset < ranges[middle].end) right = middle;
            else left = middle + 1;
          }
          const { cells, end } = ranges[left];
          const tile = cells[offset + cells.length - end];
          const x = (tile.tx + 0.5) * CONFIG.TILE_SIZE, y = (tile.ty + 0.5) * CONFIG.TILE_SIZE;
          if (!this.isWithinMobRange(x, y)) continue;
          if (this.monsterSpawnAllowed(tile.tx, tile.ty) && this.mobCanOccupy(x, y) &&
              !this.mobs.some(m => !m.dying && Math.hypot(m.x - x, m.y - y) < CONFIG.TILE_SIZE)) return tile;
        }
      }
      for (let attempt = 0; attempt < 40; attempt += 1) {
        const angle = Math.random() * Math.PI * 2;
        const distance = 13 + Math.random() * (CONFIG.MOB_ACTIVE_RADIUS - 13);
        const tx = px + Math.round(Math.cos(angle) * distance);
        const ty = py + Math.round(Math.sin(angle) * distance);
        if (!this.isWithinMobRange((tx + 0.5) * CONFIG.TILE_SIZE, (ty + 0.5) * CONFIG.TILE_SIZE)) continue;
        if (Math.abs(tx - px) <= 12 && Math.abs(ty - py) <= 7.5) continue;
        if (monster && !this.monsterSpawnAllowed(tx, ty)) continue;
        if (this.world.terrainAt(tx, ty) === TERRAIN.OCEAN && (this.world.waterDepthAt?.(tx,ty)===1 || !this.hasWaterSupport(tx, ty))) continue;
        if (this.isGroundBlockedForCreature(tx, ty)) continue;
        if (!this.mobCanOccupy((tx + 0.5) * CONFIG.TILE_SIZE, (ty + 0.5) * CONFIG.TILE_SIZE)) continue;
        const steps = Math.max(2, Math.ceil(distance * 2));
        let blocked = false;
        for (let i = 1; i < steps; i += 1) {
          const t = i / steps;
          const pathX = Math.floor(px + 0.5 + (tx - px) * t);
          const pathY = Math.floor(py + 0.5 + (ty - py) * t);
          if (this.world.terrainAt(pathX, pathY) === TERRAIN.OCEAN && !this.hasWaterSupport(pathX, pathY)) {
            blocked = true;
            break;
          }
        }
        if (!blocked) return { tx, ty };
      }
      return null;
    }

    spawnAquaticPopulation() {
      for (const [type,limit] of [["small_fish",6],["shark",2]]) {
        if(this.mobs.filter(m=>m.type===type&&!m.dying).length>=limit || Math.random()>0.55) continue;
        for(let attempt=0;attempt<40;attempt++) {
          const angle=Math.random()*Math.PI*2, radius=13+Math.random()*(CONFIG.MOB_ACTIVE_RADIUS-13);
          const tx=this.player.tileX+Math.round(Math.cos(angle)*radius),ty=this.player.tileY+Math.round(Math.sin(angle)*radius);
          if (!this.isWithinMobRange((tx + 0.5) * CONFIG.TILE_SIZE, (ty + 0.5) * CONFIG.TILE_SIZE)) continue;
          if(Math.abs((tx+0.5)*20-this.player.x)<=CONFIG.VIEW_WIDTH/2 && Math.abs((ty+0.5)*20-this.player.y)<=CONFIG.VIEW_HEIGHT/2)continue;
          if(this.mobCanOccupy((tx+0.5)*20,(ty+0.5)*20,{aquatic:true})) {this.spawnMob(type,tx,ty);break;}
        }
      }
    }

    updateCage(dt) {
      const room=this.world?.dungeon;
      if(!room?.inside.has(this.tileKey(this.player.tileX,this.player.tileY))) return;
      this.audio?.field?.firstDungeon(room);
      const cage=room.cage;
      if(!cage || this.placedObjects.get(cage.storageKey)!==cage) return;
      // Count the whole map, including monsters that have wandered out of the room.
      // Death and distance cleanup release slots without a separate counter.
      let alive=0;
      for(const mob of this.mobs) {
        if(mob.fromCage===cage.id && !mob.dying && mob.health>0) alive++;
        if(alive>=CAGE_LIVE_LIMIT) return;
      }
      room.timer-=dt;
      if(room.timer>1e-8) return;
      const cells=[];
      for(let i=-3;i<=3;i++) for(let j=2;j<=6;j++) {
        const [a,b]=room.tile(i,j);
        const px=(a+.5)*CONFIG.TILE_SIZE,py=(b+.5)*CONFIG.TILE_SIZE;
        if(this.mobCanOccupy(px,py) && Math.hypot(px-this.player.x,py-this.player.y)>15 &&
          !this.mobs.some(m=>!m.dying && Math.hypot(px-m.x,py-m.y)<15)) cells.push([a,b]);
      }
      room.timer=3;
      if(!cells.length) return;
      const mob=this.spawnNaturalMonster(this.rollMonsterType(),...cells[Math.floor(Math.random()*cells.length)]);
      if(mob) {
        mob.fromCage=cage.id;
        this.audio?.cue?.("cageSpawn", cage);
      }
    }

    updateSpawner(dt) {
      this.updateCage(dt);
      if(this.world?.depth && this.world.quietUntil>this.clock.day*24+this.clock.hours) return;
      this.mobSpawnTimer -= dt;
      if (this.mobSpawnTimer > 0) return;
      this.mobSpawnTimer = 0.8;
      if(!this.world?.depth) this.spawnAquaticPopulation();

      const visibleAnimals = this.mobs.filter((mob) =>
        !mob.monster && !mob.aquatic && this.isMobInView(mob)
      ).length;
      const visibleMonsters = this.mobs.filter((mob) =>
        mob.monster && !mob.fromCage && this.isMobInView(mob)
      ).length;
      const totalAnimals = this.mobs.filter((mob) => !mob.monster && !mob.aquatic).length;
      const totalMonsters = this.mobs.filter((mob) => mob.monster && !mob.fromCage).length;

      if (
        !this.world?.depth && visibleAnimals < this.animalTarget &&
        totalAnimals < this.animalTarget * 2 &&
        Math.random() < 0.85
      ) {
        const spot = this.findMobSpawnTile(false);
        if (spot) {
          const types = ["sheep", "algorithm_chicken", "pig"];
          this.spawnMob(types[Math.floor(Math.random() * types.length)], spot.tx, spot.ty);
        }
      }

      if (
        visibleMonsters < this.monsterTarget &&
        totalMonsters < (this.world?.depth ? 2 : this.monsterTarget * 2) &&
        Math.random() < 0.8
      ) {
        const spot = this.findMobSpawnTile(true);
        if (spot) {
          this.spawnNaturalMonster(this.rollMonsterType(), spot.tx, spot.ty);
        }
      }
    }

    rollMonsterType() {
      const night=this.lucianNightKey();
      const available=!this.lucianSpawnNights?.has(night) && !(night===1 && !this.firstNightLucianSpawned);
      const roll=Math.random()*(available?28:27);
      return roll<10?"zombie":roll<18?"savage_archer":roll<23?"spider":roll<27?"enderman":"dark_lucian";
    }

    lucianNightKey() {
      // Midnight belongs to the same night; the next allowance starts at dawn.
      return this.clock.day-(this.clock.hours<6?1:0);
    }

    spawnNaturalMonster(type,tx,ty) {
      const night=this.lucianNightKey();
      if(type==="dark_lucian" && this.lucianSpawnNights?.has(night))return null;
      const mob=this.spawnMob(type,tx,ty);
      if(mob && type==="dark_lucian")(this.lucianSpawnNights ||= new Set()).add(night);
      return mob;
    }

    isWithinMobRange(x, y) {
      return Math.hypot(x - this.player.x, y - this.player.y) <= CONFIG.MOB_ACTIVE_RADIUS * CONFIG.TILE_SIZE;
    }

    isMobInView(mob) {
      return (
        Math.abs(mob.x - this.player.x) <= CONFIG.VIEW_WIDTH / 2 &&
        Math.abs(mob.y - this.player.y) <= CONFIG.VIEW_HEIGHT / 2
      );
    }

    findNearestUnblockedPosition(x, y, canOccupy) {
      const centerX = Math.floor(x / CONFIG.TILE_SIZE);
      const centerY = Math.floor(y / CONFIG.TILE_SIZE);
      for (let radius = 0; radius <= 16; radius += 1) {
        for (let dy = -radius; dy <= radius; dy += 1) {
          for (let dx = -radius; dx <= radius; dx += 1) {
            if (radius > 0 && Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
            const candidateX = (centerX + dx + 0.5) * CONFIG.TILE_SIZE;
            const candidateY = (centerY + dy + 0.5) * CONFIG.TILE_SIZE;
            if (canOccupy(candidateX, candidateY)) {
              return { x: candidateX, y: candidateY };
            }
          }
        }
      }
      return { x, y };
    }

    creaturePathClear(x1, y1, x2, y2, canOccupy) {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const distance = Math.hypot(dx, dy);
      const steps = Math.max(1, Math.ceil(distance / 1));
      for (let step = 0; step <= steps; step += 1) {
        const t = step / steps;
        if (!canOccupy(x1 + dx * t, y1 + dy * t)) return false;
      }
      return true;
    }

    // Walking and jumping must end on a legal tile with a clear path from
    // the last safe position. Intentional teleports validate their landing
    // and replace that safe position atomically before this check.
    enforceGroundObstacleInvariant() {
      const player = this.player;
      const playerLastSafe = this.lastPlayerSafe;
      let playerCurrentValid = player.canOccupy(player.x, player.y);
      const playerMoved = playerLastSafe && (player.x !== playerLastSafe.x || player.y !== playerLastSafe.y);
      if (!player.portalFrozen && (!playerCurrentValid || (playerMoved && !this.creaturePathClear(
        playerLastSafe.x, playerLastSafe.y, player.x, player.y, (x, y) => player.canOccupy(x, y)
      )))) {
        const safe = playerLastSafe && player.canOccupy(playerLastSafe.x, playerLastSafe.y)
          ? playerLastSafe
          : this.findNearestUnblockedPosition(
            player.x,
            player.y,
            (x, y) => player.canOccupy(x, y)
          );
        player.x = safe.x;
        player.y = safe.y;
        playerCurrentValid = player.canOccupy(safe.x, safe.y);
      }
      if (playerCurrentValid && (!playerLastSafe || player.x !== playerLastSafe.x || player.y !== playerLastSafe.y)) {
        this.lastPlayerSafe = { x: player.x, y: player.y };
      }

      for (const mob of this.mobs) {
        if (mob.portalFrozen) continue;
        let currentValid = this.mobCanOccupy(mob.x, mob.y, mob);
        const moved = mob.x !== mob.lastSafeX || mob.y !== mob.lastSafeY;
        if (currentValid && !moved) continue;
        const lastSafeValid = moved && Number.isFinite(mob.lastSafeX) && Number.isFinite(mob.lastSafeY) &&
          this.mobCanOccupy(mob.lastSafeX, mob.lastSafeY, mob);
        const pathClear = !lastSafeValid || (currentValid && this.creaturePathClear(
          mob.lastSafeX, mob.lastSafeY, mob.x, mob.y, (x, y) => this.mobCanOccupy(x, y, mob)
        ));
        if (!currentValid || !pathClear) {
          const safe = lastSafeValid
            ? { x: mob.lastSafeX, y: mob.lastSafeY }
            : this.findNearestUnblockedPosition(
              mob.x,
              mob.y,
              (x, y) => this.mobCanOccupy(x, y, mob)
            );
          mob.x = safe.x;
          mob.y = safe.y;
          currentValid = lastSafeValid || this.mobCanOccupy(safe.x, safe.y, mob);
        }
        if (currentValid) {
          mob.lastSafeX = mob.x;
          mob.lastSafeY = mob.y;
        }
      }
    }

    /**
     * Creature collision footprint. Land creatures cannot occupy ocean or
     * any blocked tile; this small box (not just the centre point) prevents
     * half-body overlap into trees/objects.
     */
    mobCanOccupy(x, y, mob = null) {
      if (this.groundAreaBlocked(x - 5, y - 5, x + 5, y + 6)) return false;
      // Once exposed, water is traversable during the fatal countdown. Normal
      // endermen still avoid it, but collision repair must not eject an arrival.
      const waterExposedEnderman = mob?.type === "enderman" && mob.waterDeathRemaining != null;
      const halfWidth = 5;
      const minTileX = Math.floor((x - halfWidth) / CONFIG.TILE_SIZE);
      const maxTileX = Math.floor((x + halfWidth) / CONFIG.TILE_SIZE);
      const minTileY = Math.floor((y - 5) / CONFIG.TILE_SIZE);
      const maxTileY = Math.floor((y + 6) / CONFIG.TILE_SIZE);
      for (let ty = minTileY; ty <= maxTileY; ty += 1) {
        for (let tx = minTileX; tx <= maxTileX; tx += 1) {
          if(this.world.depth && this.world.terrainAt(tx,ty)===TERRAIN.LAVA &&
            (!mob || Math.floor(mob.x/CONFIG.TILE_SIZE)!==tx || Math.floor(mob.y/CONFIG.TILE_SIZE)!==ty)) return false;
          const water=this.world.terrainAt(tx,ty)===TERRAIN.OCEAN;
          // Endermen fear both shallow and deep water, including supported water tiles.
          if (mob?.type === "enderman" && water && !waterExposedEnderman) return false;
          const depth=water?(this.world.waterDepthAt?.(tx,ty)??2):0;
          if(mob?.aquatic ? !mob.portalLandEscape && (depth!==2 || this.hasWaterSupport(tx,ty)) : depth===2 && !this.hasWaterSupport(tx,ty) && !mob?.deepWaterEscape && !waterExposedEnderman)return false;
        }
      }
      return true;
    }

    // Move a mob toward (dx,dy), sliding along an obstacle axis if the full
    // diagonal is blocked. Always routes through the collision system.
    moveMob(mob, dx, dy, dt) {
      dt*=this.weatherSpeed(mob);
      if (mob.portalFrozen || mob.beached) return false;
      const length = Math.hypot(dx, dy) || 1;
      const stepX = (dx / length) * mob.speed * dt;
      const stepY = (dy / length) * mob.speed * dt;
      const nextX = mob.x + stepX;
      const nextY = mob.y + stepY;

      if (this.creaturePathClear(mob.x, mob.y, nextX, nextY, (x, y) => this.mobCanOccupy(x, y, mob))) {
        mob.x = nextX;
        mob.y = nextY;
        mob.lastSafeX = nextX;
        mob.lastSafeY = nextY;
        return true;
      }

      // Slide around obstacles instead of freezing against them.
      if (this.creaturePathClear(mob.x, mob.y, nextX, mob.y, (x, y) => this.mobCanOccupy(x, y, mob))) {
        mob.x = nextX;
        mob.lastSafeX = nextX;
        mob.lastSafeY = mob.y;
        return true;
      }
      if (this.creaturePathClear(mob.x, mob.y, mob.x, nextY, (x, y) => this.mobCanOccupy(x, y, mob))) {
        mob.y = nextY;
        mob.lastSafeX = mob.x;
        mob.lastSafeY = nextY;
        return true;
      }

      mob.dirX = -mob.dirX;
      mob.dirY = -mob.dirY;
      return false;
    }

    // A leap follows a ground path: both the full route and each frame use
    // the same footprint collision checks as walking. No jumping over fixtures.
    trySpiderJump(mob) {
      const dx = this.player.x - mob.x;
      const dy = this.player.y - mob.y;
      const distance = Math.hypot(dx, dy);
      if (mob.jump || mob.jumpCooldown > 0 || distance <= CONFIG.TILE_SIZE * 1.15 || distance > CONFIG.TILE_SIZE * 5) return false;
      const travel = distance - CONFIG.TILE_SIZE;
      const x = mob.x + dx / distance * travel;
      const y = mob.y + dy / distance * travel;
      if (!this.creaturePathClear(mob.x, mob.y, x, y, (px, py) => this.mobCanOccupy(px, py))) return false;
      mob.jump = { startX: mob.x, startY: mob.y, x, y, elapsed: 0, duration: 0.4 };
      this.audio?.cue?.("jump",mob);
      mob.jumpCooldown = 3;
      return true;
    }

    updateSpiderJump(mob, dt) {
      const jump = mob.jump;
      jump.elapsed = Math.min(jump.duration, jump.elapsed + dt*this.weatherSpeed(mob));
      const t = jump.elapsed / jump.duration;
      const x = jump.startX + (jump.x - jump.startX) * t;
      const y = jump.startY + (jump.y - jump.startY) * t;
      if (!this.creaturePathClear(mob.x, mob.y, x, y, (px, py) => this.mobCanOccupy(px, py))) {
        mob.jump = null;
        return;
      }
      mob.x = x;
      mob.y = y;
      mob.lastSafeX = x;
      mob.lastSafeY = y;
      if (t >= 1) {
        mob.jump = null;
        this.audio?.cue?.("land",mob);
      }
    }

    /* ---------------- Paired portals and involuntary immersion ---------------- */

    portalPlan(worldX, worldY, fromMap = false) {
      const tx = Math.floor(worldX / CONFIG.TILE_SIZE), ty = Math.floor(worldY / CONFIG.TILE_SIZE);
      const x = (tx + 0.5) * CONFIG.TILE_SIZE, y = (ty + 0.5) * CONFIG.TILE_SIZE;
      const tiles = [];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) tiles.push({ tx: tx + dx, ty: ty + dy });
      const cameraX = this.player.x + (this.player.cameraOffset?.x || 0), cameraY = this.player.y + (this.player.cameraOffset?.y || 0);
      const visible = Number.isFinite(worldX) && Number.isFinite(worldY) && Math.abs(x - cameraX) <= CONFIG.VIEW_WIDTH / 2 && Math.abs(y - cameraY) <= CONFIG.VIEW_HEIGHT / 2;
      const mapAllowed = Number.isFinite(worldX) && Number.isFinite(worldY) &&
        Math.hypot(x - this.player.x, y - this.player.y) <= CONFIG.MAP_PORTAL_RANGE * CONFIG.TILE_SIZE &&
        Boolean(this.explored?.has(this.tileKey(tx, ty)));
      return { tx, ty, x, y, tiles, origin: { x: this.player.x, y: this.player.y }, radius: CONFIG.TILE_SIZE * 1.5,
        valid: (fromMap ? mapAllowed : visible) && tiles.some(tile => !this.isGroundBlockedForCreature(tile.tx, tile.ty)) };
    }

    startPortal(fromMap = false, equipped = this.getEquippedSkills().find(skill => skill.item.skill === "portal")) {
      if (!equipped || this.isDead || this.paused || this.sleeping || this.player.portalFrozen ||
        (fromMap ? this.activeGamePanel() !== "map" : !this.canUseWorldInput() || !this.pointerInside)) return false;
      if (this.holyGunRemaining(equipped.stack) > 0) { this.showToast("传送法阵冷却中"); return false; }
      const point = fromMap ? this.mapPortalTarget : this.getPointerWorldPosition(this.pointerClientX, this.pointerClientY);
      if (!point) return false;
      const target = this.portalPlan(point.x, point.y, fromMap);
      if (!target.valid) { this.showToast("此处无法生成虫洞"); return false; }
      if (fromMap) this.closeMap();
      const cast = { id: (this.portalSequence = (this.portalSequence || 0) + 1), age: 0, radius: target.radius,
        ends: [{ x: this.player.x, y: this.player.y }, { x: target.x, y: target.y }], selected: [], captured: false, swapped: false, released: false };
      (this.portalEffects ||= []).push(cast);
      this.useEquippedSkill(equipped, 8);
      this.audio?.playPortalOpen?.();
      return true;
    }

    capturePortalUnits(cast) {
      if (cast.swapped) return;
      cast.captured = true;
      const selected = new Set(cast.selected.map(entry => entry.unit));
      // First-outline entrants share the cast's fixed exchange/release deadlines.
      for (const unit of [this.player, ...this.mobs]) {
        if (unit.health <= 0 || unit.dying || unit.portalFrozen || selected.has(unit)) continue;
        const distances = cast.ends.map(end => Math.hypot(unit.x - end.x, unit.y - end.y));
        let from = distances[0] <= distances[1] ? 0 : 1;
        if (distances[from] > cast.radius) continue;
        const origin = cast.ends[from];
        cast.selected.push({ unit, from, dx: unit.x - origin.x, dy: unit.y - origin.y, teleported: false, released: false });
        cast.released = false;
        unit.portalFrozen = true; unit.portalOwner = cast.id; unit.moving = false;
        if (unit === this.player) { this.cancelMining(); this.clearFoodPress(); }
        else unit.jump = null;
      }
    }

    portalGroundClear(unit, x, y) {
      return unit === this.player ? !this.groundAreaBlocked(x - 4, y + 1, x + 4, y + 8) :
        !this.groundAreaBlocked(x - 5, y - 5, x + 5, y + 6);
    }

    portalLanding(unit, desired, end, reserved) {
      const free = (x, y) => this.portalGroundClear(unit, x, y) &&
        !reserved.some(other => Math.hypot(other.x - x, other.y - y) < 10);
      // Preserve even very close original formations; only fixtures may displace an exact offset.
      if (this.portalGroundClear(unit, desired.x, desired.y)) return desired;
      const cx = Math.floor(end.x / CONFIG.TILE_SIZE), cy = Math.floor(end.y / CONFIG.TILE_SIZE);
      // The destination's nine cells and their immediate neighbours come first.
      // If construction changed during preparation, search further without walking through walls.
      for (let radius = 2; radius <= 16; radius++) {
        const candidates = [];
        for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
          if (radius > 2 && Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
          const x = (cx + dx + 0.5) * CONFIG.TILE_SIZE, y = (cy + dy + 0.5) * CONFIG.TILE_SIZE;
          candidates.push({ x, y, distance: Math.hypot(x - desired.x, y - desired.y) });
        }
        candidates.sort((a, b) => a.distance - b.distance);
        const candidate = candidates.find(p => free(p.x, p.y));
        if (candidate) return candidate;
      }
      return null;
    }

    swapPortalUnits(cast, entries = cast.selected.filter(entry => !entry.teleported)) {
      cast.swapped = true;
      this.audio?.playPortalSwap?.();
      for (const entry of entries) entry.teleported = true;
      const reserved = [];
      // Resolve both directions from the same snapshot before moving anybody.
      const moves = entries.filter(({ unit }) => unit.health > 0 && !unit.dying && unit.portalOwner === cast.id).map(entry => {
        const end = cast.ends[1 - entry.from];
        const landing = this.portalLanding(entry.unit, { x: end.x + entry.dx, y: end.y + entry.dy }, end, reserved);
        if (landing) reserved.push(landing);
        return { ...entry, landing };
      });
      for (const { unit, landing } of moves) {
        if (!landing) continue;
        const oldX = unit.x, oldY = unit.y;
        unit.x = landing.x; unit.y = landing.y;
        if (unit === this.player) {
          const cameraX = oldX + (unit.cameraOffset?.x || 0) - unit.x;
          const cameraY = oldY + (unit.cameraOffset?.y || 0) - unit.y;
          const duration = Math.min(Wilds.PORTAL_TIMING.CAMERA_RETURN_MAX, Math.max(Wilds.PORTAL_TIMING.CAMERA_RETURN,
            Math.hypot(cameraX, cameraY) / CONFIG.VIEW_WIDTH * Wilds.PORTAL_TIMING.CAMERA_RETURN));
          unit.cameraOffset = { x: cameraX, y: cameraY, startX: cameraX, startY: cameraY, age: 0, duration, returning: true };
          this.lastPlayerSafe = { ...landing };
          this.lastStepPosition = { ...landing };
          unit.isDiving = unit.waterDepth === 2; unit.isWading = unit.waterDepth === 1;
          this.updateExplored();
        } else {
          unit.lastSafeX = unit.x; unit.lastSafeY = unit.y;
          const tx = Math.floor(unit.x / CONFIG.TILE_SIZE), ty = Math.floor(unit.y / CONFIG.TILE_SIZE);
          const water = this.world.terrainAt(tx, ty) === TERRAIN.OCEAN;
          const deep = water && (this.world.waterDepthAt?.(tx, ty) ?? 2) === 2 && !this.hasWaterSupport(tx, ty);
          unit.deepWaterEscape = !unit.aquatic && deep;
          unit.portalLandEscape = Boolean(unit.aquatic && !deep);
          unit.beached = Boolean(unit.aquatic && !water);
          if (unit.beached) { unit.moving = false; unit.aggro = false; }
        }
      }
    }

    releasePortalUnits(cast, entries = cast.selected) {
      for (const entry of entries) {
        const { unit } = entry;
        entry.released = true;
        if (unit.portalOwner !== cast.id) continue;
        unit.portalFrozen = false; unit.portalOwner = null;
        // Arrival hazards begin only after the invulnerable outline has ended.
        if (unit !== this.player && !unit.dying && unit.health > 0) this.updateMobOxygen(unit, 0);
      }
      cast.released = cast.age >= Wilds.PORTAL_TIMING.RELEASE && cast.selected.every(entry => entry.released);
    }

    capturePortalEntrants() {
      for (const cast of this.portalEffects || []) {
        if (cast.age >= Wilds.PORTAL_TIMING.PREPARE && cast.age < Wilds.PORTAL_TIMING.EXCHANGE) this.capturePortalUnits(cast);
      }
    }

    updatePortalEffects(dt) {
      for (const cast of this.portalEffects || []) {
        cast.age += dt;
        if (!cast.captured && cast.age >= Wilds.PORTAL_TIMING.PREPARE - 1e-9) this.capturePortalUnits(cast);
        else if (cast.age >= Wilds.PORTAL_TIMING.PREPARE && cast.age < Wilds.PORTAL_TIMING.EXCHANGE) this.capturePortalUnits(cast);
        if (!cast.swapped && cast.age >= Wilds.PORTAL_TIMING.EXCHANGE - 1e-9) this.swapPortalUnits(cast);
        if (!cast.released && cast.age >= Wilds.PORTAL_TIMING.RELEASE - 1e-9) this.releasePortalUnits(cast);
      }
      this.portalEffects = (this.portalEffects || []).filter(cast => cast.age < Wilds.PORTAL_TIMING.END - 1e-9);
    }

    updatePortalCamera(dt) {
      const offset = this.player.cameraOffset;
      if (!offset?.returning) return;
      offset.age += dt;
      const t = Math.min(1, offset.age / (offset.duration || Wilds.PORTAL_TIMING.CAMERA_RETURN)), factor = 1 - t * t * (3 - 2 * t);
      offset.x = offset.startX * factor; offset.y = offset.startY * factor;
      if (t >= 1) this.player.cameraOffset = null;
    }

    clearPortalEffects() {
      for (const cast of this.portalEffects || []) this.releasePortalUnits(cast);
      this.portalEffects = [];
      if (this.player) { this.player.portalFrozen = false; this.player.portalOwner = null; this.player.cameraOffset = null; }
    }

    updateMobOxygen(mob, dt) {
      if (mob.portalFrozen || mob.dying || !this.world?.terrainAt) return;
      const tx = Math.floor(mob.x / CONFIG.TILE_SIZE), ty = Math.floor(mob.y / CONFIG.TILE_SIZE);
      const water = this.world.terrainAt(tx, ty) === TERRAIN.OCEAN;
      if (mob.type === "enderman") {
        if (mob.waterDeathRemaining != null) {
          mob.waterDeathRemaining = Math.max(0, mob.waterDeathRemaining - dt);
          if (mob.waterDeathRemaining <= 1e-9) this.beginMobDeath(mob, "water");
          return;
        }
        if (water) {
          mob.health = 1;
          mob.waterDeathRemaining = 1.5;
          return;
        }
      }
      if (mob.deepWaterEscape && this.mobCanOccupy(mob.x, mob.y, { ...mob, deepWaterEscape: false })) mob.deepWaterEscape = false;
      if (mob.portalLandEscape && this.mobCanOccupy(mob.x, mob.y, { ...mob, portalLandEscape: false })) mob.portalLandEscape = false;
      if (mob.aquatic) {
        mob.beached = !water;
        if (mob.beached) {
          mob.moving = false; mob.aggro = false;
          mob.health = Math.max(0, mob.health - dt * 10 * this.mobDamageMultiplier(mob));
          if (mob.health <= 0) this.beginMobDeath(mob, "stranding");
        }
        return; // Aquatic creatures breathe in water and suffocate only on land.
      }
      const deep = water && (this.world.waterDepthAt?.(tx, ty) ?? 2) === 2 && !this.hasWaterSupport(tx, ty);
      mob.oxygen ??= CONFIG.OXYGEN_MAX;
      mob.inDeepWater = deep;
      if (deep) {
        if (mob.oxygen > 0) mob.oxygen = Math.max(0, mob.oxygen - dt * CONFIG.OXYGEN_DRAIN_PER_SECOND);
        else {
          mob.health = Math.max(0, mob.health - dt * CONFIG.DROWN_DAMAGE_PER_SECOND * this.mobDamageMultiplier(mob));
          if (mob.health <= 0) this.beginMobDeath(mob, "drowning");
        }
      } else mob.oxygen = Math.min(CONFIG.OXYGEN_MAX, mob.oxygen + dt * CONFIG.OXYGEN_REGEN_PER_SECOND);
    }

    endermanHovered(mob, point) {
      return !this.isCreative() && this.endermanHitTest(mob, point);
    }

    endermanHitTest(mob, point) {
      if (!point || !this.isMobInView(mob)) return false;
      const x = point.x - Math.round(mob.x), y = point.y - Math.round(mob.y);
      if (!Wilds.ENDERMAN_PARTS.some(([left, top, width, height]) =>
        x >= left && x < left + width && y >= top && y < top + height)) return false;
      // An opaque roof or a tall foreground fixture hides the real model.
      if (this.renderer) {
        const tileX = Math.floor(mob.x / CONFIG.TILE_SIZE), tileY = Math.floor(mob.y / CONFIG.TILE_SIZE);
        const objects = Wilds.Buildings.fixturesInTiles(this.placedObjectTiles, tileX - 2, tileY - 2, tileX + 2, tileY + 2);
        if (this.renderer.mobOccluders(mob, [...objects, ...(this.renderer.naturalFixtures || [])]).some(object => {
          const b = this.renderer.fixtureBounds(object);
          return point.x >= b.left && point.x < b.right && point.y >= b.top && point.y < b.bottom;
        })) return false;
        if (objects.some(object => object.type === "roof" &&
          !this.renderer.transparentRoofTiles?.has(`${object.tx},${object.ty}`) && (() => {
            const b = this.renderer.fixtureBounds(object);
            return point.x >= b.left && point.x < b.right && point.y >= b.top && point.y < b.bottom;
          })())) return false;
      }
      return true;
    }

    provokeEnderman(mob, now = performance.now()) {
      if (this.isCreative()) return;
      if (mob.dying || mob.health <= 0) return;
      mob.provoked = true;
      mob.aggro = !this.isDead && this.isMobInView(mob) && this.canMonsterAggro(mob);
      if (mob.aggro) this.tryEndermanBlink(mob, now);
    }

    endermanBlinkLanding(mob) {
      const tileSize = CONFIG.TILE_SIZE, player = this.player;
      const canLand = (x, y) => Math.hypot(x - player.x, y - player.y) >= 12 &&
        this.mobCanOccupy(x, y, mob) && this.canMonsterAggro({ x, y }) &&
        !this.mobs.some(other => other !== mob && !other.dying && Math.hypot(other.x - x, other.y - y) < 12);
      const [forwardX, forwardY] = ({ up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] })[this.player.facing] || [0, 1];
      const behind = { x: player.x - forwardX * tileSize, y: player.y - forwardY * tileSize };
      if (canLand(behind.x, behind.y)) return behind;

      // Search outward for the nearest legal cell, irrespective of intervening walls.
      // The mob's current legal position provides a finite upper bound and a fallback.
      let best = canLand(mob.x, mob.y) ? { x: mob.x, y: mob.y } : null;
      let bestDistance = best ? Math.hypot(best.x - player.x, best.y - player.y) : Infinity;
      const maxRadius = Math.ceil(Math.hypot(mob.x - player.x, mob.y - player.y) / tileSize) + 1;
      const offset = Math.max(Math.abs(player.x - (player.tileX + 0.5) * tileSize), Math.abs(player.y - (player.tileY + 0.5) * tileSize));
      for (let radius = 1; radius <= maxRadius; radius++) {
        for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx += Math.abs(dy) === radius ? 1 : 2 * radius) {
          const x = (player.tileX + dx + 0.5) * tileSize, y = (player.tileY + dy + 0.5) * tileSize;
          const distance = Math.hypot(x - player.x, y - player.y);
          if (distance < bestDistance && canLand(x, y)) { best = { x, y }; bestDistance = distance; }
        }
        // No cell outside this square can be closer than its nearest outer edge.
        if (bestDistance <= (radius + 0.5) * tileSize - offset) break;
      }
      return best;
    }

    tryEndermanBlink(mob, now) {
      if (!mob.aggro || mob.portalFrozen || this.isDead || mob.blinkCooldown > 0 || mob.blinkRetry > 0 || !this.canMonsterAggro(mob)) return false;
      if (this.world?.terrainAt?.(this.player.tileX, this.player.tileY) === TERRAIN.OCEAN) return false;
      const landing = this.endermanBlinkLanding(mob);
      if (landing) {
        mob.blinkFromX = mob.x; mob.blinkFromY = mob.y; mob.blinkFlash = 0.4;
        mob.x = mob.lastSafeX = landing.x; mob.y = mob.lastSafeY = landing.y;
        mob.blinkCooldown = 8;
        mob.attackAt = now + 1000;
        this.audio?.playEndermanBlink?.(mob);
        // Teleportation ignores the route; the follow-up melee still needs range and a clear hit.
        if (Math.hypot(mob.x - this.player.x, mob.y - this.player.y) <= 1.5 * CONFIG.TILE_SIZE &&
          this.creaturePathClear(mob.x, mob.y, this.player.x, this.player.y, (x, y) => this.mobCanOccupy(x, y, mob))) this.damagePlayer(30, mob);
        return true;
      }
      // Only a world with no legal landing at all needs a delayed retry.
      mob.blinkRetry = 0.25;
      return false;
    }

    updateMobs(dt, now) {
      const player = this.player;
      const playerX = player.x;
      const playerY = player.y;
      const daylight = this.clock.hours >= 6 && this.clock.hours < 18;

      // Cleanup precedes damage/death animation so distant units cannot linger.
      for (let i = this.mobs.length - 1; i >= 0; i--) {
        if (!this.isWithinMobRange(this.mobs[i].x, this.mobs[i].y)) this.mobs.splice(i, 1);
      }
      if (daylight) {
        this.applyDaylightDamage(dt);
      }
      const gazeEnabled = this.pointerInside && this.canUseWorldInput();
      const gaze = gazeEnabled ? this.getPointerWorldPosition(this.pointerClientX, this.pointerClientY) : null;

      for (let i = this.mobs.length - 1; i >= 0; i -= 1) {
        const mob = this.mobs[i];
        if (mob.dying) {
          if (now - mob.deathStartedAt >= mob.deathDuration) {
            this.finishMobDeath(mob);
          }
          continue;
        }
        if(!mob.portalFrozen && this.world?.depth && this.world.terrainAt(Math.floor(mob.x/CONFIG.TILE_SIZE),Math.floor(mob.y/CONFIG.TILE_SIZE))===TERRAIN.LAVA) {
          this.audio?.cue?.("scorch",mob);
          mob.health=Math.max(0,mob.health-dt*50);
          if(!mob.health) {this.beginMobDeath(mob,"lava");continue;}
        }
        const dx = playerX - mob.x;
        const dy = playerY - mob.y;
        const distance = Math.hypot(dx, dy);

        // Living pigs produce one dropping every 12–24 game hours (~1–2/day).
        if (mob.type === "pig") {
          mob.manureHoursRemaining -= dt * Wilds.TIME_SCALE / 3600;
          while (mob.manureHoursRemaining <= 0) {
            this.spawnDrop("animal_manure", 1, Math.floor(mob.x / CONFIG.TILE_SIZE), Math.floor(mob.y / CONFIG.TILE_SIZE));
            mob.manureHoursRemaining += 12 + Math.random() * 12;
          }
        }
        mob.jumpCooldown = Math.max(0, mob.jumpCooldown - dt);
        mob.cullingCooldown=Math.max(0,(mob.cullingCooldown||0)-dt);
        mob.blinkCooldown = Math.max(0, (mob.blinkCooldown || 0) - dt);
        mob.blinkRetry = Math.max(0, (mob.blinkRetry || 0) - dt);
        mob.blinkFlash = Math.max(0, (mob.blinkFlash || 0) - dt);
        this.updateMobOxygen(mob, dt);
        if (mob.dying || mob.portalFrozen || mob.beached) continue;
        const inView = this.isMobInView(mob);

        if (mob.aquatic) {
          mob.aggro = mob.type === "shark" && mob.provoked && inView && this.canMonsterAggro(mob);
          if(mob.aggro) {
            if(distance>CONFIG.TILE_SIZE*1.15)this.moveMob(mob,dx,dy,dt);
            else if(now>=mob.attackAt){mob.attackAt=now+1000;this.damagePlayer(25,mob);}
          } else if(now<mob.fleeUntil)this.moveMob(mob,-dx,-dy,dt);
          else this.wanderMob(mob,now,dt);
        } else if (mob.monster) {
          if (mob.type === "enderman" && !mob.provoked && this.endermanHovered(mob, gaze)) mob.provoked = true;
          mob.aggro = !this.isDead && inView && this.canMonsterAggro(mob) && (mob.type !== "enderman" || mob.provoked);

          if (mob.type === "spider" && mob.jump) {
            this.updateSpiderJump(mob, dt);
            continue;
          }
          if (mob.aggro) {
            const tileDistance = distance / CONFIG.TILE_SIZE;
            if (mob.type === "enderman" && this.tryEndermanBlink(mob, now)) {
              continue;
            } else if (mob.type === "spider" && this.trySpiderJump(mob)) {
              this.updateSpiderJump(mob, dt);
            } else if (mob.type === "dark_lucian") {
              const firing=Boolean(mob.culling) || mob.cullingCooldown<=0;
              this.updateCulling(mob,dt);
              if(firing && tileDistance>1.15)this.moveMob(mob,dx,dy,dt);
            } else if (MOB_TYPES[mob.type]?.attack === "melee") {
              if (tileDistance > 1.15 || (mob.type === "enderman" &&
                this.world?.terrainAt?.(player.tileX, player.tileY) === TERRAIN.OCEAN)) {
                this.moveMob(mob, dx, dy, dt);
              } else if (now >= mob.attackAt && (mob.type !== "enderman" ||
                this.creaturePathClear(mob.x, mob.y, playerX, playerY, (x, y) => this.mobCanOccupy(x, y, mob)))) {
                mob.attackAt = now + 1000;
                this.damagePlayer(MOB_TYPES[mob.type]?.damage || 15, mob);
              }
            } else if (MOB_TYPES[mob.type]?.attack === "ranged") {
              if (tileDistance > 5.5) {
                this.moveMob(mob, dx, dy, dt);
              } else if (tileDistance > 1.4 && now >= mob.attackAt) {
                mob.attackAt = now + 1600;
              this.audio?.cue?.("bow",mob);
                this.spawnProjectile("enemy_arrow", "monster", mob.x, mob.y, playerX, playerY, MOB_TYPES[mob.type]?.damage || 25, 220, 7 * CONFIG.TILE_SIZE, mob.id);
              }
            }
          } else {
            if(mob.culling)this.updateCulling(mob,dt);
            if(mob.firstNightHunter && this.canMonsterAggro(mob) && !mob.culling && mob.cullingCooldown<=0)this.moveMob(mob,dx,dy,dt);
            else if(mob.type!=="dark_lucian")this.wanderMob(mob, now, dt);
          }
        } else {
          if (now < mob.fleeUntil) {
            this.moveMob(mob, -dx, -dy, dt);
          } else {
            this.wanderMob(mob, now, dt);
          }
        }
      }

      this.updateSpawner(dt);
    }

    updateCulling(mob,dt) {
      if(!mob.culling && mob.cullingCooldown<=0) {
        // Stratified random timing keeps continuous rain without synchronized rows.
        const times=this.cullingTimes();
        this.audio?.cue?.("burst",mob);
        mob.culling={age:0,index:0,times};mob.cullingCooldown=20;
      }
      const cast=mob.culling;if(!cast)return;
      cast.age+=dt;
      while(cast.index<cast.times.length && cast.times[cast.index]<=cast.age+1e-9) {
        cast.index++;
        // Follow the player's current direction; each bullet keeps its own trajectory.
        this.fireCullingShot("monster", mob, this.player, mob.id);
      }
      if(cast.index>=cast.times.length)mob.culling=null;
    }

    cullingTimes() {
      const last = CULLING_SHOTS - 1;
      return Array.from({ length: CULLING_SHOTS }, (_, i) =>
        i === 0 ? 0 : i === last ? CULLING_SECONDS : (i + (Math.random() - 0.5) * 0.8) * CULLING_SECONDS / last);
    }

    fireCullingShot(owner, source, target, sourceMobId = null) {
      const dx = target.x - source.x, dy = target.y - source.y;
      const length = Math.hypot(dx, dy) || 1;
      const ux = dx / length, uy = dy / length;
      const offset = (Math.random() - 0.5) * CONFIG.TILE_SIZE * 0.5;
      const x = source.x - uy * offset, y = source.y + ux * offset;
      const projectile = this.spawnProjectile("culling_bullet", owner, x, y, x + ux * 100, y + uy * 100,
        10, (170 + Math.random() * 20) * 1.5, 12 * CONFIG.TILE_SIZE, sourceMobId);
      if (owner === "monster") projectile.skill = "culling";
    }

    holyGunRemaining(stack, time = this.holyGunTime || 0) {
      if (!stack || this.isCreative()) return 0;
      const shared = this.skillReadyAtByItem?.get(stack.itemId);
      const deadline = shared && this.inventory.equipment.includes(stack)
        ? Math.max(shared, stack.skillReadyAt || 0) : stack.skillReadyAt || 0;
      return Math.max(0, deadline - time);
    }

    useEquippedSkill(equipped, cooldown, cost=1) {
      this.cancelMining();
      if (this.isCreative()) return;
      if (cooldown !== null) this.setSkillCooldown(equipped.item.id, cooldown);
      this.consumeToolDurability({ area: equipped.area, index: equipped.index, itemId: equipped.item.id },cost);
    }

    setSkillCooldown(itemId, cooldown) {
      const readyAt = (this.holyGunTime || 0) + cooldown;
      (this.skillReadyAtByItem ||= new Map()).set(itemId, readyAt);
      for (const stack of this.inventory.equipment) {
        if (stack?.itemId === itemId) stack.skillReadyAt = readyAt;
      }
    }

    startHolyGun(equipped = this.getEquippedSkills().find(skill => skill.item.skill === "culling")) {
      if (!equipped || this.player.portalFrozen || !this.canUseWorldInput()) return false;
      if(this.holyGunRemaining(equipped.stack)>0){this.showToast("圣枪洗礼冷却中");return false;}
      if(!this.pointerInside){this.showToast("将鼠标移到游戏画面内瞄准");return false;}
      (this.holyGunCasts ||= []).push({age:0,index:0,times:this.cullingTimes()});
      this.useEquippedSkill(equipped, 20);
      this.updateHolyGun(0);return true;
    }

    updateHolyGun(dt) {
      const previousTime = this.holyGunTime || 0;
      this.holyGunTime = previousTime + dt;
      if (dt) {
        let changed=false;
        for (const stack of this.inventory.equipment) {
          if (!stack) continue;
          const before=this.holyGunRemaining(stack,previousTime), after=this.holyGunRemaining(stack);
          if (before>0 && !after) this.audio?.cue?.("ready");
          if (Math.ceil(before)!==Math.ceil(after)) changed=true;
        }
        if (changed) this.renderInventory();
      }
      if(!this.holyGunCasts?.length)return;
      const target=this.getPointerWorldPosition(this.pointerClientX,this.pointerClientY);
      for(const cast of this.holyGunCasts) {
        cast.age+=dt;
        if(!target)continue;
        while(cast.index<cast.times.length && cast.times[cast.index]<=cast.age+1e-9) {
          cast.index++;
          this.fireCullingShot("player", this.player, target);
        }
      }
      this.holyGunCasts=this.holyGunCasts.filter(cast => cast.index < cast.times.length);
    }

    spawnFirstNightLucian(force=false) {
      if(this.world?.depth) return false;
      if (this.isCreative()) return false;
      const firstNight=(this.clock.day===1 && this.clock.hours>=20)||(this.clock.day===2 && this.clock.hours<6);
      if(this.firstNightLucianSpawned || !firstNight || (!force && this.clock.day===1 && this.clock.hours<this.firstNightLucianHour))return false;
      if(!force && (this.elapsed||0)<(this.nextFirstNightLucianAttempt||0))return false;
      this.nextFirstNightLucianAttempt=(this.elapsed||0)+.5;
      // Reserve one encounter, but never bypass visibility, light or geometry.
      for(const radius of [13,14,15,16])for(let n=0;n<64;n++) {
        const angle=n*Math.PI/32,tx=this.player.tileX+Math.round(Math.cos(angle)*radius),ty=this.player.tileY+Math.round(Math.sin(angle)*radius);
        const x=(tx+.5)*CONFIG.TILE_SIZE,y=(ty+.5)*CONFIG.TILE_SIZE;
        if(this.isMobInView({x,y}) || this.isPositionLitBySource(x,y) || !this.monsterSpawnAllowed(tx,ty,true))continue;
        if(Math.hypot(x-this.player.x,y-this.player.y)<CONFIG.TILE_SIZE*1.2 || this.world.waterDepthAt(tx,ty)!==0 || !this.mobCanOccupy(x,y))continue;
        if(this.mobs.some(m=>!m.dying&&Math.hypot(m.x-x,m.y-y)<CONFIG.TILE_SIZE))continue;
        if(!this.canMonsterAggro({x,y}) || !this.creaturePathClear(this.player.x,this.player.y,x,y,(px,py)=>this.mobCanOccupy(px,py)))continue;
        const mob=this.spawnNaturalMonster("dark_lucian",tx,ty);if(!mob)continue;
        this.firstNightLucianSpawned=true;mob.firstNightHunter=true;mob.cullingCooldown=0;
        return true;
      }
      return false;
    }

    wanderMob(mob, now, dt) {
      if (now >= mob.nextDecisionAt) {
        mob.nextDecisionAt = now + 900 + Math.random() * 1800;
        const angle = Math.random() * Math.PI * 2;
        mob.dirX = Math.cos(angle);
        mob.dirY = Math.sin(angle);
      }
      if (Math.abs(mob.dirX) + Math.abs(mob.dirY) > 0.05) {
        this.moveMob(mob, mob.dirX, mob.dirY, dt);
      }
    }

    beginMobDeath(mob, source = "player") {
      if (!mob || mob.dying || mob.portalFrozen) return;
      mob.dying = true;
      this.audio?.cue?.(mob.monster ? "monsterDeath" : "animalDeath",mob);
      if(this.world?.depth && mob.monster && !mob.fromCage && ["player","smite","ignite"].includes(source)) {
        this.world.kills=(this.world.kills||0)+1;
        if(this.world.kills===2) {
          this.world.kills=0;
          this.world.quietUntil=this.clock.day*24+this.clock.hours+6;
        }
      }
      mob.deathSource = source;
      mob.health = 0;
      mob.deathStartedAt = performance.now();
      mob.aggro = false;
      mob.jump = null;
      mob.moving = false;
      mob.fleeUntil = 0;
    }

    finishMobDeath(mob) {
      const definition = MOB_TYPES[mob.type];
      const tx = Math.floor(mob.x / CONFIG.TILE_SIZE);
      const ty = Math.floor(mob.y / CONFIG.TILE_SIZE);
      if (definition && mob.deathSource !== "sun") {
        const copies = mob.deathSource === "smite" ? 2 : 1;
        for (let copy = 0; copy < copies; copy++) {
          for (const [itemId, count] of definition.drops) {
            this.spawnDrop(itemId, count, tx, ty);
          }
        }
      }
      const index = this.mobs.indexOf(mob);
      if (index >= 0) this.mobs.splice(index, 1);
    }

    mobDamageMultiplier(mob) {
      return this.summoner?.damageMultiplier(mob) ?? 1;
    }

    damageMob(mob, amount, source = "player") {
      if (!mob || mob.dying || mob.portalFrozen) return;
      mob.health = Math.max(0, mob.health - amount * this.mobDamageMultiplier(mob));
      mob.hitFlashUntil = performance.now() + 160;
      if (this.audio) {
        if (mob.monster) this.audio.playMonsterHurt(mob);
        else this.audio.playAnimalHurt(mob);
      }
      if (this.isCreative()) { mob.provoked = false; mob.aggro = false; mob.fleeUntil = 0; }
      else if(mob.type === "shark") {mob.provoked=true;mob.aggro=this.canMonsterAggro(mob);}
      else if (mob.type === "enderman") {
        // Friendly fire can hurt this mob, but only the player provokes it.
        if (source === "player" || source === "smite") this.provokeEnderman(mob);
      } else if (mob.monster) {
        mob.aggro = this.canMonsterAggro(mob);
      } else {
        const dx = mob.x - this.player.x;
        const dy = mob.y - this.player.y;
        mob.dirX = dx;
        mob.dirY = dy;
        if(mob.health>0 && !(mob.fleeUntil>performance.now())) this.audio?.cue?.("flee",mob);
        mob.fleeUntil = performance.now() + 2600;
      }
      if (mob.health <= 0) {
        this.beginMobDeath(mob, source);
      }
    }

    damagePlayer(amount, attacker = null) {
      if (this.isDead || this.player.portalFrozen) return;
      const interrupted = this.summoner?.finishTeleport(false);
      if (this.isCreative() || this.player.summonerShielded) return;
      const shield=this.passiveSlot("shield");
      if(shield && amount>0 && this.player.health>0) {
        amount*=.5;
        this.audio?.cue?.("shield");
        this.wearAccessory(shield,1);
      }
      this.player.takeDamage(amount, { type: attacker ? "monster" : "unknown", name: attacker?.name, monsterType: attacker?.type, skill:attacker?.skill });
      if (this.audio) this.audio.playPlayerHurt();
      if (!interrupted) this.showToast("受到 " + amount + " 点伤害");
    }

    /**
     * Spawn a projectile with a velocity and range. `sourceMobId` lets a
     * monster arrow ignore the archer that fired it while still hitting any
     * other creature.
     */
    spawnProjectile(type, owner, x, y, targetX, targetY, damage, speed, range, sourceMobId = null) {
      const dx = targetX - x;
      const dy = targetY - y;
      const length = Math.hypot(dx, dy) || 1;
      const vx = (dx / length) * speed, vy = (dy / length) * speed;
      const projectile = {
        id: ++this.mobSequence,
        type,
        owner,
        sourceMobId,
        sourceName: (sourceMobId == null ? null : this.mobs.find(mob => mob.id === sourceMobId)?.name) ||
          (owner === "monster" ? "未知怪物" : null),
        x,
        y,
        vx,
        vy,
        speed: Math.hypot(vx, vy),
        damage,
        range,
        traveled: 0,
      };
      this.projectiles.push(projectile);
      if(type==="culling_bullet") {
        const distance=Math.hypot(x-this.player.x,y-this.player.y);
        const volume=Math.max(0,1-distance/(CONFIG.TILE_SIZE*18));
        this.audio?.playHolyGunShot?.(volume,projectile);
      }
      return projectile;
    }

    isProjectileBlocked(tx, ty) {
      return this.isGroundBlockedForCreature(tx, ty);
    }

    projectilePathBlocked(x1, y1, x2, y2, projectile) {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy)));
      // Empty sweeps can skip the one-pixel samples. Keep sampling near a
      // blocker, and avoid scanning a large rectangle for a long diagonal.
      const extent = CONFIG.TILE_SIZE * 2;
      if (steps > 1 && Math.abs(dx) <= extent && Math.abs(dy) <= extent && !this.groundAreaBlocked(
        Math.min(x1, x1 + dx) - 0.5, Math.min(y1, y1 + dy) - 0.5,
        Math.max(x1, x1 + dx) + 0.5, Math.max(y1, y1 + dy) + 0.5
      )) return false;
      for (let step = 0; step <= steps; step += 1) {
        const t = step / steps;
        const x = x1 + dx * t, y = y1 + dy * t;
        if (this.groundAreaBlocked(x - 0.5, y - 0.5, x + 0.5, y + 0.5)) {
          if (projectile) this.audio?.field?.impact(this,projectile,x,y);
          return true;
        }
      }
      return false;
    }

    segmentHitsCircle(x1, y1, dx, dy, lengthSquared, cx, cy, radius) {
      const t = lengthSquared > 0
        ? Math.max(0, Math.min(1, ((cx - x1) * dx + (cy - y1) * dy) / lengthSquared))
        : 0;
      const closestX = x1 + dx * t;
      const closestY = y1 + dy * t;
      return Math.hypot(closestX - cx, closestY - cy) <= radius;
    }

    /**
     * Advance all projectiles. Uses swept sampling of the whole segment so a
     * very fast projectile cannot skip over a blocking tile in one frame.
     */
    updateProjectiles(dt) {
      const projectiles = this.projectiles;
      if (!projectiles.length) return;
      this.withCollisionTiles(() => {
        // Resolve newest shots first as before, while preserving the draw
        // order of surviving shots without shifting the array on each hit.
        let write = projectiles.length;
        for (let i = projectiles.length - 1; i >= 0; i--) {
          const projectile = projectiles[i];
          if (this.advanceProjectile(projectile, dt)) projectiles[--write] = projectile;
        }
        if (write) {
          projectiles.copyWithin(0, write);
          projectiles.length -= write;
        }
      });
    }

    advanceProjectile(projectile, dt) {
      const { x, y, vx, vy, damage, range } = projectile;
      const speed = projectile.speed ?? Math.hypot(vx, vy);
      const travelTime = speed > 0 ? Math.min(dt, Math.max(0, range - projectile.traveled) / speed) : dt;
      const stepX = vx * travelTime, stepY = vy * travelTime;
      const nextX = x + stepX, nextY = y + stepY;
      projectile.traveled += Math.hypot(stepX, stepY);
      if (this.projectilePathBlocked(x, y, nextX, nextY,projectile)) return false;

      const dx = nextX - x, dy = nextY - y;
      const lengthSquared = dx * dx + dy * dy;
      const left = Math.min(x, nextX) - 11, right = Math.max(x, nextX) + 11;
      const top = Math.min(y, nextY) - 11, bottom = Math.max(y, nextY) + 11;
      const fromPlayer = projectile.owner === "player";
      for (const mob of this.mobs) {
        if (mob.dying || mob.health <= 0 || mob.portalFrozen || (!fromPlayer && mob.id === projectile.sourceMobId)) continue;
        if (mob.x < left || mob.x > right || mob.y < top || mob.y > bottom) continue;
        if (this.segmentHitsCircle(x, y, dx, dy, lengthSquared, mob.x, mob.y, 11)) {
          this.damageMob(mob, damage, fromPlayer ? "player" : "monster");
          return false;
        }
      }
      const player = this.player;
      if (!fromPlayer && !this.isCreative() && !this.isDead && !player.portalFrozen && player.health > 0 &&
          player.x >= left && player.x <= right && player.y >= top && player.y <= bottom &&
          this.segmentHitsCircle(x, y, dx, dy, lengthSquared, player.x, player.y, 10)) {
        this.damagePlayer(damage, { name: projectile.sourceName || "未知怪物", skill: projectile.skill });
        return false;
      }
      projectile.x = nextX;
      projectile.y = nextY;
      return projectile.traveled < range;
    }

    selectCreationScroll() {
      const slots = this.inventory.getSlots("equipment");
      const index = slots.findIndex((stack) => stack && stack.itemId === "creation_scroll");
      if (index < 0) return;
      this.selectedSlot = { area: "equipment", index };
      this.renderSelection();
      this.syncHeldStats();
    }

    canAddToBackpack(itemId, amount) {
      const max = this.inventory.maxStackFor(itemId);
      let room = 0;
      for (const area of ["equipment", "backpack"]) {
        for (const stack of this.inventory.getSlots(area)) {
          if (!stack) room += max;
          else if (stack.itemId === itemId) room += Math.max(0, max - stack.count);
          if (room >= amount) return true;
        }
      }
      return room >= amount;
    }

    addToBackpack(itemId, amount) {
      return this.inventory.addItem(itemId, amount) >= amount;
    }

    // The creation scroll converts 3 wood into a workbench. It is the only
    // way to get a workbench at game start; equipment priority puts it in a
    // free equipment slot first.
    useCreationScroll() {
      if (this.inventory.countItem("wood") < 3) {
        this.showToast("需要三个木材");
        return;
      }
      if (!this.canAddToBackpack("workbench", 1)) {
        this.showToast("背包空间不足");
        return;
      }
      this.inventory.removeItem("wood", 3);
      this.addToBackpack("workbench", 1);
      this.showToast("获得工具箱");
      this.renderInventory();
      this.syncHeldStats();
    }

    findMobAtPointer(worldX, worldY) {
      return this.mobs.find((mob) =>
        !mob.dying &&
        (mob.type === "enderman" ? this.endermanHitTest(mob, { x: worldX, y: worldY }) :
          Math.hypot(mob.x - worldX, mob.y - worldY) < 14) &&
        Math.hypot(mob.x - this.player.x, mob.y - this.player.y) <= 2.6 * CONFIG.TILE_SIZE
      ) || null;
    }

    syncWorldPrompt(door) {
      if(!this.cavePrompt) return;
      const revival=this.player.revival;
      const showDoor=Boolean(door && this.canUseWorldInput());
      if(this.cavePrompt.hidden===showDoor) this.cavePrompt.hidden=!showDoor;
      if(showDoor && door!==this.promptDoor) {
        const destination=["地表","一级矿洞","二级矿洞","三级矿洞"][door.to];
        this.caveDestination.textContent=(door.to>(this.world.depth||0)?"进入":"返回")+destination;
        this.promptDoor=door;
      }
      if(this.revivalSigil.hidden===Boolean(revival)) this.revivalSigil.hidden=!revival;
      if(revival) {
        const remaining=1-revival.progress;
        const seconds=String(Math.ceil(remaining*revival.duration/1000));
        if(this.revivalSeconds.textContent!==seconds) this.revivalSeconds.textContent=seconds;
        this.revivalArc.style.strokeDashoffset=String(revival.progress*100);
      }
    }

    syncHud(force) {
      const tileX = this.player.tileX;
      const tileY = this.player.tileY;
      const terrain = this.world.terrainAt(tileX, tileY);

      if (force || tileX !== this.lastTileX || tileY !== this.lastTileY) {
        this.coordReadout.textContent = (this.world.depth ? this.world.depth+"级矿洞 · ":"") + "X " + formatCoordinate(tileX) + " · Y " + formatCoordinate(tileY);
        this.lastTileX = tileX;
        this.lastTileY = tileY;
      }

      const door=this.world.entranceAt?.(tileX,tileY);
      this.syncWorldPrompt(door);
      if (force || terrain !== this.lastTerrain || door!==this.lastDoor) {
        this.lastDoor=door;
        const meta = TERRAIN_META[terrain];
        this.terrainChip.dataset.terrain = meta.key;
        this.terrainName.textContent = meta.name;
        this.lastTerrain = terrain;
      }

      this.syncVitals(force);
      this.syncClock(force);
    }

    syncClock(force) {
      const clock = this.clock;
      const timeText = clock.formatTime();
      const dayText = "第 " + clock.day + " 天" + (this.world?.depth ? "" : " · "+({clear:"晴",rain:"雨",storm:"雷雨"})[this.weatherAt()]);
      const phase = clock.phase;

      if (force || timeText !== this.lastClockText) {
        this.gameClock.textContent = timeText;
        this.lastClockText = timeText;
      }

      if (force || dayText !== this.lastClockDay) {
        this.dayCount.textContent = dayText;
        this.lastClockDay = dayText;
      }

      if (force || phase.key !== this.lastClockPhase) {
        this.phaseLabel.textContent = phase.label;
        this.gameClockBox.dataset.phase = phase.key;
        this.lastClockPhase = phase.key;
      }

      this.gameClockBox.setAttribute(
        "aria-label",
        "游戏时间：" + dayText + " " + timeText + "，" + phase.label
      );
    }

    syncVitals(force) {
      const player = this.player;
      this.vitalsPanel.hidden = this.isCreative();
      const health = Math.max(0, Math.min(player.maxHealth, player.health));
      const oxygen = Math.max(0, Math.min(player.maxOxygen, player.oxygen));
      const satiety = Math.max(0, Math.min(player.maxSatiety, player.satiety));
      const healthPercent = (health / player.maxHealth) * 100;
      const oxygenPercent = (oxygen / player.maxOxygen) * 100;
      const satietyPercent = (satiety / player.maxSatiety) * 100;

      this.healthFill.style.width = healthPercent.toFixed(2) + "%";
      this.oxygenFill.style.width = oxygenPercent.toFixed(2) + "%";
      this.satietyFill.style.width = satietyPercent.toFixed(2) + "%";
      this.healthTrack.setAttribute("aria-valuenow", String(Math.round(health)));
      this.oxygenTrack.setAttribute("aria-valuenow", oxygen.toFixed(1));
      this.satietyTrack.setAttribute("aria-valuenow", String(Math.round(satiety)));

      const healthText = Math.round(health) + " / " + player.maxHealth;
      const oxygenText = oxygen.toFixed(1) + " / " + player.maxOxygen;
      const satietyText = Math.round(satiety) + " / " + player.maxSatiety;

      if (force || healthText !== this.lastHealthText) {
        this.healthValue.textContent = healthText;
        this.lastHealthText = healthText;
      }

      if (force || oxygenText !== this.lastOxygenText) {
        this.oxygenValue.textContent = oxygenText;
        this.lastOxygenText = oxygenText;
      }

      if (force || satietyText !== this.lastSatietyText) {
        this.satietyValue.textContent = satietyText;
        this.lastSatietyText = satietyText;
      }

      if(this.foodRestriction) {
        this.foodRestriction.hidden=this.isCreative() || !(player.manureDietHours>0);
        this.foodRestriction.textContent="异食：仅可食粪便（剩余"+Math.ceil(player.manureDietHours||0)+"小时）";
      }
      const diving = Boolean(player.isDiving);

      if (force || diving !== this.lastDiving || player.isWading !== this.lastWading) {
        this.viewport.classList.toggle("is-diving", diving);
        this.statePill.dataset.state = diving ? "diving" : "land";
        this.stateLabel.textContent = diving ? "深水潜行" : player.isWading ? "浅水涉水" : "陆地";
        this.lastWading = player.isWading;
        this.lastDiving = diving;
      }

      const lowOxygen = diving && oxygen > 0 && oxygen <= 3;
      const drowning = diving && oxygen <= 0;

      this.vitalsPanel.classList.toggle("is-low-oxygen", lowOxygen);
      this.vitalsPanel.classList.toggle("is-drowning", drowning);
    }
  }

  function boot() {
    const canvas = document.getElementById("game");
    if (!canvas || typeof canvas.getContext !== "function" || !canvas.getContext("2d")) {
      const message = document.createElement("p");
      message.textContent = "这个浏览器无法创建 Canvas 2D 画面。";
      message.style.cssText = "padding:16px;color:#ece8d9;font-size:14px;";
      document.body.appendChild(message);
      return;
    }

    new Game();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
