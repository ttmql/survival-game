/* =========================================================
   Game core: lifecycle, camera-locked simulation loop, input,
   world reset, surface mining/building/drops and HUD updates.
   Domain methods attach in game-farming.js, game-map.js,
   game-mobs.js, game-skills.js and game-ui.js.
   ========================================================= */

(function () {
  "use strict";

  const { CONFIG, FEATURE, TERRAIN, TERRAIN_META } = Wilds;

  const MINING_RANGE = 2;
  const PICKUP_RADIUS = CONFIG.TILE_SIZE;
  const DROP_COLLECT_RADIUS = 6;
  const DROP_MAGNET_MIN_SPEED = 115;
  const DROP_MAGNET_EXTRA_SPEED = 110;
  const FREE_CAMERA_SPEED = 260;
  const AUTO_SAVE_INTERVAL = 30;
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
    [FEATURE.COAL, "#151b1c"],
    [FEATURE.SILICA, "#bef6fa"],
    ...Wilds.MINERALS.map(m => [m.feature, m.color]),
  ]);
  const MAP_COLORS = Object.freeze({
    ocean: "#2d6470",
    grass: "#5c7f47",
    rock: "#6c6a5f",
    desert: "#d9b562",
    lava: "#e85d1a",
    bedrock: "#26232d",
    unknown: "#0a130d",
  });

  const CROP_MINING = "crop";
  const MINING_RULES = {
    tree: { feature: FEATURE.TREE, tool: "axe", sound: "playChop", drops: [["wood", 3], ["sapling", 1]] },
    birch_tree: { feature: FEATURE.BIRCH_TREE, tool: "axe", sound: "playChop", drops: [["wood", 5]], bonusDrop: ["birch_sapling", 1, 0.5] },
    pine_tree: { feature: FEATURE.PINE_TREE, tool: "axe", sound: "playChop", drops: [["wood", 3], ["pinecone", 1]] },
    apple_tree: { feature: FEATURE.APPLE_TREE, tool: "axe", sound: "playChop", drops: [["wood", 3], ["apple", 1]] },
    wild_mushroom: { feature: FEATURE.WILD_MUSHROOM, tool: null, fastHand: true, sound: "playDig", drops: [["wild_mushroom", 1]] },
    cactus: { feature: FEATURE.CACTUS, tool: "axe", sound: "playChop", drops: [["cactus", 1]] },
    flower_cactus: { feature: FEATURE.FLOWER_CACTUS, tool: "axe", sound: "playChop", drops: [["cactus", 1], ["cactus_fruit", 1]] },
    prickly_pear: { feature: FEATURE.PRICKLY_PEAR, tool: "axe", sound: "playChop", drops: [["cactus", 1]] },
    date_palm: { feature: FEATURE.DATE_PALM, tool: "axe", sound: "playChop", drops: [["wood", 7], ["date_fruit", 1]] },
    desert_aloe: {
      feature: FEATURE.DESERT_ALOE,
      tool: "shovel",
      sound: "playDig",
      drops: [["aloe_leaf", 3], ["aloe_seed", 1]],
      harvestDamage: 20,
      harvestDamageCause: { type: "desert_aloe", name: "沙漠芦荟" },
    },
    coal: { feature: FEATURE.COAL, tool: "pickaxe", sound: "playMine", drops: [["coal", 1]] },
    silica: { feature: FEATURE.SILICA, tool: "pickaxe", sound: "playMine", drops: [["silica", 1]] },
    medium_seagrass: { feature: FEATURE.MEDIUM_SEAGRASS, tool: "axe", fastHand: true, sound: "playChop", drops: [["medium_seagrass", 1]] },
    large_seagrass: { feature: FEATURE.LARGE_SEAGRASS, tool: "axe", fastHand: true, sound: "playChop", drops: [["large_seagrass", 1]] },
    dirt: { terrain: TERRAIN.GRASS, tool: "shovel", sound: "playDig", drops: [["dirt", 1]], bonusDrop: ["wheat_seed", 1, 0.25] },
    sand: { terrain: TERRAIN.OCEAN, tool: "shovel", sound: "playDig", drops: [["fine_sand", 1]], once: true },
    desert_sand: { terrain: TERRAIN.DESERT, tool: "shovel", sound: "playDig", drops: [["fine_sand", 1]], once: true },
    desert_rock: { terrain: TERRAIN.DESERT, tool: "pickaxe", sound: "playMine", drops: [["desert_stone", 1]], once: true },
    rock: { terrain: TERRAIN.ROCK, tool: "pickaxe", sound: "playMine", drops: [["rock", 1]] },
    desert_cave_rock: { terrain: TERRAIN.ROCK, tool: "pickaxe", sound: "playMine", drops: [["desert_stone", 1]] },
  };
  for (const { id, feature, tier } of Wilds.MINERALS) {
    MINING_RULES[id] = { feature, tier, tool: "pickaxe", sound: "playMine", drops: [[id, 1]] };
  }
  const MINING_BY_FEATURE = new Map(), MINING_BY_TERRAIN = new Map();
  for (const [kind, rule] of Object.entries(MINING_RULES)) {
    if (rule.feature != null) MINING_BY_FEATURE.set(rule.feature, kind);
    else if (rule.terrain != null && !MINING_BY_TERRAIN.has(rule.terrain)) MINING_BY_TERRAIN.set(rule.terrain, kind);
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
    small_fish: Object.freeze({ name: "小鱼", maxHealth: 30, speed: 34, monster: false, aquatic: true, faction: "ocean", pack: Object.freeze([5, 8]), drops: [["raw_fish", 1]] }),
    turtle: Object.freeze({ name: "海龟", maxHealth: 250, speed: 24, monster: false, aquatic: true, amphibious: true, shallowSpawn: true, faction: "ocean", damage: 5, drops: [["turtle_shell", 1], ["turtle_head", 1]] }),
    shark: Object.freeze({ name: "鲨鱼", maxHealth: 120, speed: 44, monster: false, aquatic: true, faction: "ocean", damage: 25, drops: [["deep_sea_gills", 1]] }),
    crab: Object.freeze({ name: "螃蟹", maxHealth: 65, speed: 26, monster: false, aquatic: true, amphibious: true, shoreLandSpawn: true, faction: "ocean", damage: 5, drops: [["crab_claw", 1]] }),
    pufferfish: Object.freeze({ name: "河豚", maxHealth: 60, speed: 22, monster: false, aquatic: true, shallowAndDeep: true, faction: "ocean", damage: 5, drops: [["pufferfish_meat", 1]] }),
    swordfish: Object.freeze({ name: "剑鱼", maxHealth: 95, speed: 56, monster: false, aquatic: true, faction: "ocean", damage: 30, drops: [["rich_fish_fillet", 1], ["swordfish_tail", 1]] }),
    manta_ray: Object.freeze({ name: "魔鬼鱼", maxHealth: 180, speed: 42, monster: false, aquatic: true, shallowAndDeep: true, faction: "ocean", damage: 5, drops: [["manta_wing", 1]] }),
    glow_jellyfish: Object.freeze({ name: "荧光水母", maxHealth: 55, speed: 20, monster: false, aquatic: true, glowNight: true, faction: "ocean", damage: 15, drops: [["jellyfish_gel", 1]] }),
    anglerfish: Object.freeze({ name: "灯笼鱼", maxHealth: 85, speed: 18, monster: false, aquatic: true, glowNight: true, faction: "ocean", damage: 22, drops: [["luminous_sac", 1]] }),
    sheep: Object.freeze({ name: "羊", maxHealth: 80, speed: 22, monster: false, faction: "meadow", drops: [["wool", 1], ["raw_mutton", 1]] }),
    algorithm_chicken: Object.freeze({ name: "算法鸡", maxHealth: 50, speed: 30, monster: false, faction: "meadow", drops: [["algorithm_chicken_leg", 1]] }),
    pig: Object.freeze({ name: "猪", maxHealth: 100, speed: 22, monster: false, faction: "meadow", drops: [["raw_pork", 1]] }),
    cow: Object.freeze({ name: "牛", maxHealth: 100, speed: 22, monster: false, faction: "meadow", drops: [["cow_leather", 1], ["raw_beef", 1]] }),
    wolf: Object.freeze({ name: "狼", maxHealth: 90, speed: 34, monster: false, faction: "meadow", pack: Object.freeze([2, 3]), packAggro: true, noCombatMusic: true, damage: 20, drops: [["animal_bone", 1], ["cow_leather", 1]] }),
    scorpion: Object.freeze({ name: "蝎子", maxHealth: 40, speed: 52, monster: false, biome: "desert", faction: "desert", passiveRanged: true, damage: 12, drops: [["scorpion_stinger", 1]] }),
    camel: Object.freeze({ name: "骆驼", maxHealth: 200, speed: 23, monster: false, biome: "desert", faction: "desert", damage: 5, drops: [["camel_hump", 1]] }),
    ostrich: Object.freeze({ name: "鸵鸟", maxHealth: 60, speed: 72, monster: false, biome: "desert", faction: "desert", damage: 5, drops: [["raw_ostrich_leg", 1]] }),
    hyena: Object.freeze({ name: "齣狗", maxHealth: 70, speed: 44, monster: false, biome: "desert", faction: "desert", pack: Object.freeze([3, 5]), packAggro: true, noCombatMusic: true, damage: 25, drops: [["animal_bone", 1], ["hyena_fang", 1]] }),
    rattlesnake: Object.freeze({ name: "响尾蛇", maxHealth: 75, speed: 34, monster: false, biome: "desert", faction: "desert", damage: 45, drops: [["cow_leather", 1], ["snake_heart", 1]] }),
    spider: Object.freeze({ name: "蜘蛛", maxHealth: 100, speed: 28, monster: true, attack: "melee", damage: 15, drops: [["spider_leg", 1]] }),
    dark_lucian: Object.freeze({ name: "黑化卢锡安", maxHealth: 100, speed: 26, monster: true, attack: "culling", damage: 10, drops: [["lucian_holy_gun", 1]] }),
    enderman: Object.freeze({ name: "末影人", maxHealth: 90, speed: 30, monster: true, attack: "melee", damage: 30, drops: [["enderman_portal_fragment", 1]] }),
    zombie: Object.freeze({ name: "僵尸", maxHealth: 70, speed: 28, monster: true, attack: "melee", damage: 15, drops: [["zombie_elbow", 1]] }),
    savage_archer: Object.freeze({ name: "野人射手", maxHealth: 55, speed: 22, monster: true, attack: "ranged", damage: 25, drops: [["silk", 1]] }),
    nailong: Object.freeze({ name: "奶龙", maxHealth: 70, speed: 26, monster: true, attack: "melee", damage: 20, drops: [["lollipop", 1]] }),
    creeper: Object.freeze({ name: "苦力怕", maxHealth: 45, speed: 18.9, monster: true, biome: "desert", attack: "explode", damage: 0, drops: [["sulfur", 2], ["coal", 1]] }),
    desert_lord: Object.freeze({ name: "沙漠领主", maxHealth: 1500, speed: 16.8, monster: true, boss: true, noNaturalSpawn: true, attack: "boss", damage: 35, drops: [["charge_hammer", 1], ["desert_key", 1]] }),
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
    ShiftLeft: "奔跑", ShiftRight: "奔跑", KeyM: "地图", KeyG: "进出矿洞", KeyY: "视野跟随",
  };

  // Higher overlays come first. Gameplay state and audio don't depend on this list.
  const GAME_PANELS = {
    exitConfirmation: { overlay: "exitConfirmOverlay", layered: true },
    skillKeyboard: { overlay: "skillKeyboard", layered: true },
    illusion: { overlay: "illusionOverlay", layered: true },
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
        game.creativeSearchQuery = "";
        if (game.creativeSearchInput) game.creativeSearchInput.value = "";
        if (game.creativeCategory === "search") game.creativeCategory = "tools";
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
      this.cavePrompt = document.getElementById("cavePrompt");
      this.caveDestination = document.getElementById("caveDestination");
      this.revivalSigil = document.getElementById("revivalSigil");
      this.revivalArc = document.getElementById("revivalArc");
      this.revivalSeconds = document.getElementById("revivalSeconds");
      this.startScreen = document.getElementById("startScreen");
      this.saveNameInput = document.getElementById("saveNameInput");
      this.seedInput = document.getElementById("seedInput");
      this.startGameButton = document.getElementById("startGameBtn");
      this.saveListEl = document.getElementById("saveList");
      this.saveEmptyState = document.getElementById("saveEmptyState");
      this.saveCountBadge = document.getElementById("saveCountBadge");
      this.backupModal = document.getElementById("backupModal");
      this.backupModalSubtitle = document.getElementById("backupModalSubtitle");
      this.backupListEl = document.getElementById("backupList");
      this.backupEmptyEl = document.getElementById("backupEmpty");
      this.deleteSaveModal = document.getElementById("deleteSaveModal");
      this.deleteSaveMessage = document.getElementById("deleteSaveMessage");
      this.lobbyToastEl = document.getElementById("lobbyToast");
      this.minimapCanvas = document.getElementById("minimap");
      this.minimapCtx = this.minimapCanvas.getContext("2d");
      this.minimapCtx.imageSmoothingEnabled = false;
      this.seedCode = document.getElementById("seedCode");
      this.newWorldBtn = document.getElementById("newWorldBtn");
      this.terrainChip = document.getElementById("terrainChip");
      this.terrainName = document.getElementById("terrainName");
      this.coordReadout = document.getElementById("coordReadout");
      this.startHint = document.getElementById("startHint");
      this.cameraLockIndicator = document.getElementById("cameraLockIndicator");
      this.cameraLockLabel = document.getElementById("cameraLockLabel");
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
      this.bossBarEl = document.getElementById("bossBar");
      this.bossBarNameEl = document.getElementById("bossBarName");
      this.bossBarFillEl = document.getElementById("bossBarFill");
      this.bossBarValueEl = document.getElementById("bossBarValue");
      this.bossBannerEl = document.getElementById("bossBanner");
      this.bossBannerTextEl = document.getElementById("bossBannerText");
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
      this.hallucinationNotice = document.getElementById("hallucinationNotice");
      this.sleepOverlay = document.getElementById("sleepOverlay");

      this.hotbar = document.getElementById("hotbar");
      this.bagButton = document.getElementById("bagButton");
      this.backpackOverlay = document.getElementById("backpackOverlay");
      this.backpackGrid = document.getElementById("backpackGrid");
      this.creativeCatalogue = document.getElementById("creativeCatalogue");
      this.creativeItemGrid = document.getElementById("creativeItemGrid");
      this.creativeCategories = document.getElementById("creativeCategories");
      this.creativeSearchBar = document.getElementById("creativeSearchBar");
      this.creativeSearchInput = document.getElementById("creativeSearchInput");
      this.creativeSearchClear = document.getElementById("creativeSearchClear");
      this.creativeSearchCount = document.getElementById("creativeSearchCount");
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
      this._started = false;
      this.rafId = null;
      this.elapsed = 0;
      this.skillTime = 0;
      this.activeVolleyCasts = [];
      this.mapTerrainVersion = 0;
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
      this._paused = false;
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
      this.illusionOverlay = document.getElementById("illusionOverlay");
      this.illusionStatus = document.getElementById("illusionStatus");
      this.illusionChoices = document.getElementById("illusionChoices");
      document.getElementById("closeIllusion")?.addEventListener("click", () => this.closeGamePanel("illusion"));
      document.getElementById("unequipIllusion")?.addEventListener("click", () => this.unequipIllusionNecklace?.());
      this.illusionChoices?.addEventListener("click", event => {
        const choice = event.target.closest("[data-disguise]");
        if (choice) this.selectDisguise?.(choice.dataset.disguise);
      });
      document.getElementById("closeSkillKeyboard").addEventListener("click", () => this.toggleSkillKeyboard());
      document.getElementById("resumeGame").addEventListener("click", () => this.togglePause());

      this.inventory = new Wilds.Inventory();
      this.sessionMode = "survival";
      this.gameMode = "survival";
      this.creativeCategory = "tools";
      this.creativePick = null;
      this.creativeSearchQuery = "";
      // Keep the first held slot empty; the starting scroll belongs in slot two.
      this.inventory.addEquipment("creation_scroll");
      this.inventory.swap({ area: "equipment", index: 0 }, { area: "equipment", index: 1 });
      this.inventoryButtons = { equipment: [], backpack: [], accessories: [] };
      this.accessoryGrid = document.getElementById("accessoryGrid");
      this.accessoryStatus = document.getElementById("accessoryStatus");
      this.recipeDetail = document.getElementById("recipeDetail");
      this.heldSlotIndex = 0;
      this.swapSelection = null;
      this.panelSelection = null;
      Object.defineProperty(this, "selectedSlot", {
        get: () => ({ area: "equipment", index: this.heldSlotIndex }),
        set: value => {
          if (value?.area === "equipment" && Number.isInteger(value.index) && value.index >= 0 && value.index < 8) {
            this.heldSlotIndex = value.index;
          }
        },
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
      this.packSequence = 0;
      this.playerDisguise = null;
      this.lastPlayerAttackTarget = null;
      this.lastPlayerAttacker = null;
      this.projectiles = [];
      this.giftEffects = [];
      this.explosionEffects = [];
      this.hammerCharge = null;
      this.mountedCamelId = null;
      this.instantiatedStructures = new Set();
      this.desertVaults = new Map();
      this.nextCactusDamageAt = 0;
      this.bossBannerTimer = 0;
      this.mobSpawnTimer = 0;
      this.animalTarget = 5;
      this.monsterTarget = 4;
      this.nextAttackAt = 0;
      this.sleeping = false;
      this.sleepRemainingMs = 0;
      this.finishSleep = null;
      this.toastTimer = 0;
      this.foodPress = null;
      this.suppressSlotClickUntil = 0;
      this.combatMusicUntil = 0;
      this.hallucinationPhantoms = [];
      this.phantomSequence = 0;
      this.tamedMobPress = null;
      this.stormLightning = null;
      this.nextLightningIn = 2.0 + Math.random() * 2.5;
      this.audio = new Wilds.AudioDirector();
      this.placedObjects = new Map();
      this.placedObjectTiles = new Map();
      this.activeRespawnSteles = new Set();
      this.placedObjectSequence = 0;
      this.lastPlayerSafe = null;
      this.explored = Wilds.ExploredChunks ? new Wilds.ExploredChunks() : new Set();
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
      this.cameraLocked = true;
      this.freeCamera = null;
      this.hoverTarget = null;
      this.mining = null;
      this.objectClickCandidate = null;

      this.clock = new Wilds.GameClock();
      this.renderer = new Wilds.Renderer(this.canvas);
      this.world = null;
      this.player = null;
      this.seed = null;
      this.seedText = "";
      this.currentSaveId = null;
      this.currentSaveName = "";
      this.currentSaveCreatedAt = 0;
      this.autoSaveElapsed = 0;
      this.lobbySaves = [];
      this.activeBackupSaveId = null;
      this.pendingDeleteSaveId = null;
      this.lobbyToastTimer = null;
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

      // Exposed for debugging and for the project's browser checks.
      globalThis.wildsGame = this;
    }

    startLoop() {
      if (this.rafId != null || !this.running || !this.started || this.paused) return;
      if (typeof requestAnimationFrame !== "function" || typeof this.loop !== "function") return;
      this.rafId = requestAnimationFrame(this.loop);
    }

    stopLoop() {
      if (this.rafId != null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(this.rafId);
      }
      this.rafId = null;
    }

    /* ---------------- Death and respawn ---------------- */

    deathReasonText(cause = this.player?.deathCause) {
      if (cause?.type === "drowning") return "你淹死了";
      if (cause?.type === "starvation") return "你饿死了";
      if (cause?.type === "lava") return "你被岩浆吞没了。";
      if (cause?.type === "cactus" || cause?.monsterType === "cactus") return "你被仙人掌扎死了";
      if (cause?.type === "desert_aloe") return "你挖沙漠芦荟被扎死了";
      if (cause?.type === "acupressure_mat") return "你被指压板酸爽带走了";
      if (cause?.type === "monster" && cause.skill === "culling") return "你被黑化卢锡安的圣枪洗礼打死了。";
      if (cause?.type === "monster" && cause.skill === "explode") return "你被苦力怕炸飞了";
      if (cause?.type === "monster") return "你被【" + (cause.name || "未知怪物") + "】击败了";
      if (cause?.type === "food") return cause.name ? "你吃【" + cause.name + "】食物中毒死了" : "你食物中毒死了";
      return "你死了";
    }

    die() {
      if (this.isCreative()) return;
      if (this.isDead || !this.player) return;

      const armor = this.passiveSlot("revive");
      this.isDead = true;
      this.dismountCamel?.(true);
      this.hammerCharge = null;
      if (this.player) this.player.hammerInvincible = false;
      this.summoner?.onDeath();
      if (this.deathTitle) this.deathTitle.textContent = this.deathReasonText();
      this.player.health = 0;
      this.keys.clear();
      this.combatMusicUntil = 0;
      this.hallucinationPhantoms = [];
      this.phantomSequence = 0;
      this.tamedMobPress = null;
      this.closeSleep();
      this.activeVolleyCasts = [];
      this.clearPortalEffects();
      this.clearFoodPress();
      this.closeGamePanels();
      this.setCameraLocked(true);
      this.releaseMiningPointer();
      this.cancelMining();
      this.pointerInside = false;
      this.pointerTile = null;
      this.hoverTarget = null;
      this.lastSlotClick = null;
      this.hideItemDetails();
      if (armor && !this.reviveHoursLeft()) {
        this.reviveReady = this.clock.day * 24 + this.clock.hours + 24;
        this.wearAccessory(armor, 1);
        this.player.moving = false;
        this.player.speed = 0;
        this.player.revival = { start: performance.now(), duration: 3000, progress: 0 };
        this.audio?.cue?.("reviveStart");
        this.bagButton.disabled = true;
        this.renderInventory();
        return;
      }
      this.audio?.cue?.("death");
      this.selectedSlot = null;
      this.syncHeldStats();

      const tx = this.player.tileX;
      const ty = this.player.tileY;
      for (const area of ["equipment", "backpack", "accessories"]) {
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
      const destination = this.respawn?.node;
      this.deathHint.textContent = destination
        ? "将在" + (destination.depth ? destination.depth + "级矿洞" : "地表") + "的复活点重新醒来。"
        : "将在最近的复活点重新醒来。";
      if (this.deathNoRespawn) {
        this.deathNoRespawn.textContent = "没有复活点 · 游戏结束";
      }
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
      const player = this.player, revival = player.revival;
      const previous = Math.floor(revival.progress * 3);
      revival.progress = Math.min(1, (now - revival.start) / revival.duration);
      if (revival.progress < 1) {
        if (Math.floor(revival.progress * 3) > previous) this.audio?.cue?.("revivePulse");
        return;
      }
      this.audio?.cue?.("revive");
      player.revival = null;
      player.health = player.maxHealth;
      player.oxygen = player.maxOxygen;
      player.deathCause = null;
      this.isDead = false;
      this.keys.clear();
      this.bagButton.disabled = false;
      this.syncHeldStats();
      this.showToast("复活甲生效，已原地复活");
    }

    closeDeath() {
      this.isDead = false;
      this.respawn = null;
      this.deathOverlay.hidden = true;
      this.deathHint.hidden = false;
      this.respawnButton.hidden = false;
      if (this.deathNoRespawn) this.deathNoRespawn.textContent = "没有复活点 · 游戏结束";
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
      if (point.node) this.caves.activate(point.node);
      const spot = this.findRespawnPosition(point.tx, point.ty);
      this.onPlayerRespawn?.(spot, point.node);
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
      this.setCameraLocked(true);
      this.releaseMiningPointer();
      this.cancelMining();
      this.pointerInside = false;
      this.pointerTile = null;
      this.hoverTarget = null;
      this.selectedSlot = { area: "equipment", index: 0 };
      this.swapSelection = null;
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
      if (!this.started || this.isDead) return;
      const now = performance.now();
      if (!this.paused) {
        this.paused = true;
        this.pauseStartedAt = now;
        this.keys.clear();
        this.cancelMining();
        this.clearFoodPress();
        this.player.moving = false;
        this.audio?.pause?.();
      } else {
        const elapsed = now - this.pauseStartedAt;
        for (const drop of this.drops) {
          drop.createdAt += elapsed;
          drop.expiresAt += elapsed;
        }
        for (const mob of this.mobs) {
          for (const key of ["fleeUntil", "attackAt", "nextDecisionAt", "hitFlashUntil", "deathStartedAt"]) {
            if (mob[key] > 0) mob[key] += elapsed;
          }
        }
        for (const key of ["nextAttackAt", "combatMusicUntil", "nextStepSoundAt"]) {
          if (this[key] > 0) this[key] += elapsed;
        }
        if (this.player?.revival) this.player.revival.start += elapsed;
        for (const stele of this.activeRespawnSteles || []) {
          if (stele.activatedAt) stele.activatedAt += elapsed;
        }
        this.paused = false;
        this.lastFrameTime = 0;
        this.audio?.resume?.();
      }
      if (this.pauseOverlay) this.pauseOverlay.hidden = !this.paused;
    }

    bindEvents() {
      document.addEventListener("keydown", (event) => {
        if (!this.started) {
          if (event.code === "Escape") {
            if (this.backupModal && !this.backupModal.hidden) this.closeBackupModal();
            else if (this.deleteSaveModal && !this.deleteSaveModal.hidden) this.closeDeleteSaveModal();
          }
          return;
        }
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
        if (event.target?.matches?.("input,textarea,[contenteditable=true]")) return;
        if (event.code === "Tab" && !this.isDead && !this.sleeping) {
          event.preventDefault();
          if (!event.repeat) this.toggleSkillKeyboard();
          return;
        }
        const panel = this.activeGamePanel();
        if (panel === "skillKeyboard") return;
        if (event.code === "Space") {
          event.preventDefault();
          if (!event.repeat) this.togglePause();
          return;
        }
        if (event.code === "KeyF" && !event.repeat && this.isCreative() && this.canSwitchHeldSlot()) {
          event.preventDefault();
          this.player.fastTravel = !this.player.fastTravel;
          this.updateModeUI();
          return;
        }
        if (event.code === "KeyG") {
          if (!event.repeat && !panel) this.caves?.enter();
          return;
        }
        if (event.code === "KeyY" && !event.repeat && this.canUseWorldInput()) {
          event.preventDefault();
          this.toggleCameraLock();
          return;
        }
        const code = event.code.replace(/^Numpad([0-9])$/, "Digit$1");
        const skill = this.skillBindings.get(code);
        if (skill) {
          event.preventDefault();
          const mapCast = panel === "map" && (skill.item.skill === "portal" ||
            (skill.item.skill === "summoner" && this.summoner?.selection === "teleport"));
          if (!event.repeat && (this.canSwitchHeldSlot() || mapCast)) {
            if (this.skillCooldownRemaining(skill.stack) > 0) this.audio?.cue?.("unavailable");
            if (skill.item.skill === "goldSlash") this.castGoldSlash(skill);
            if (skill.item.skill === "hammerCharge") this.castHammerCharge?.(skill);
            if (["harvest", "waterJet"].includes(skill.item.skill)) this.useMiningSkill(skill);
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
      for (const id of ["exitGame", "exitGameFromPause", "exitGameFromDeath"]) {
        document.getElementById(id).addEventListener("click", () => this.requestExitGame());
      }
      document.getElementById("cancelExitGame").addEventListener("click", () => this.cancelExitGame());
      document.getElementById("confirmExitGame").addEventListener("click", () => this.returnToStart());
      this.switchGameModeButton.addEventListener("click", () => this.toggleSimulationMode());
      this.returnCreativeAfterDeathButton.addEventListener("click", () => this.toggleSimulationMode());
      this.creativeSearchInput?.addEventListener("input", () => {
        this.creativeSearchQuery = this.creativeSearchInput.value;
        if (this.creativeSearchQuery.trim()) {
          this.creativeCategory = "search";
        }
        this.renderCreativeCatalogue();
      });
      this.creativeSearchClear?.addEventListener("click", () => {
        this.creativeSearchQuery = "";
        if (this.creativeSearchInput) this.creativeSearchInput.value = "";
        this.renderCreativeCatalogue();
        this.creativeSearchInput?.focus?.();
      });
      this.startGameButton.addEventListener("click", () => {
        this.beginGameFromStart();
      });

      this.seedInput.addEventListener("keydown", (event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        this.beginGameFromStart();
      });

      this.saveNameInput?.addEventListener("keydown", (event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        this.beginGameFromStart();
      });

      this.saveListEl?.addEventListener("click", (event) => {
        const button = event.target.closest("button[data-action]");
        if (!button || button.disabled) return;
        const card = button.closest("[data-save-id]");
        const saveId = card?.dataset.saveId;
        if (!saveId) return;
        const action = button.dataset.action;
        if (action === "play") this.loadSaveById(saveId);
        else if (action === "backup") this.createBackupForSave(saveId);
        else if (action === "restore") this.openBackupModal(saveId);
        else if (action === "delete") this.openDeleteSaveModal(saveId);
      });

      document.getElementById("closeBackupModal")?.addEventListener("click", () => this.closeBackupModal());
      document.getElementById("backupCreateQuickBtn")?.addEventListener("click", () => {
        if (this.activeBackupSaveId) this.createBackupForSave(this.activeBackupSaveId, true);
      });
      this.backupModal?.addEventListener("click", (event) => {
        if (event.target === this.backupModal) this.closeBackupModal();
      });
      this.backupListEl?.addEventListener("click", (event) => {
        const button = event.target.closest("button[data-backup-action]");
        if (!button || !this.activeBackupSaveId) return;
        const item = button.closest("[data-backup-id]");
        const backupId = item?.dataset.backupId;
        if (!backupId) return;
        if (button.dataset.backupAction === "restore") this.restoreBackupForSave(this.activeBackupSaveId, backupId);
        else if (button.dataset.backupAction === "delete") this.deleteBackupForSave(this.activeBackupSaveId, backupId);
      });

      document.getElementById("cancelDeleteSave")?.addEventListener("click", () => this.closeDeleteSaveModal());
      document.getElementById("confirmDeleteSave")?.addEventListener("click", () => this.confirmDeleteSave());
      this.deleteSaveModal?.addEventListener("click", (event) => {
        if (event.target === this.deleteSaveModal) this.closeDeleteSaveModal();
      });

      window.addEventListener("pagehide", () => {
        if (this.started && this.currentSaveId) {
          this.saveCurrentGame();
        }
      });

      this.refreshSaveLobby();
    }

    showLobbyToast(message, durationMs = 2200) {
      if (!this.lobbyToastEl) return;
      if (this.lobbyToastTimer) {
        clearTimeout(this.lobbyToastTimer);
        this.lobbyToastTimer = null;
      }
      this.lobbyToastEl.textContent = message;
      this.lobbyToastEl.hidden = false;
      this.lobbyToastTimer = setTimeout(() => {
        if (this.lobbyToastEl) this.lobbyToastEl.hidden = true;
        this.lobbyToastTimer = null;
      }, durationMs);
    }

    formatSaveTimestamp(ts) {
      if (!Number.isFinite(ts) || ts <= 0) return "刚刚";
      const d = new Date(ts);
      const pad = (n) => String(n).padStart(2, "0");
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }

    async refreshSaveLobby() {
      if (!Wilds.SaveStore || !this.saveListEl) return;
      try {
        const saves = await Wilds.SaveStore.listSaves();
        this.lobbySaves = saves;
        this.renderSaveLobby(saves);
      } catch {
        this.lobbySaves = [];
        this.renderSaveLobby([]);
      }
    }

    renderSaveLobby(saves = this.lobbySaves || []) {
      if (!this.saveListEl) return;
      const modeNames = { survival: "生存模式", hardcore: "极限生存", creative: "创造模式" };
      if (this.saveCountBadge) this.saveCountBadge.textContent = `${saves.length} 个世界`;
      if (this.saveEmptyState) this.saveEmptyState.hidden = saves.length > 0;
      this.saveListEl.replaceChildren();

      for (const save of saves) {
        const mode = save.sessionMode || save.gameMode || "survival";
        const summary = save.summary || {};
        const backupCount = Number(summary.backupCount) || 0;
        const card = document.createElement("article");
        card.className = "save-card";
        card.dataset.saveId = save.id;
        card.dataset.mode = mode;
        card.setAttribute("role", "listitem");

        const top = document.createElement("div");
        top.className = "save-card-top";
        const titleWrap = document.createElement("div");
        titleWrap.className = "save-card-title-wrap";
        const nameEl = document.createElement("h3");
        nameEl.className = "save-card-name";
        nameEl.textContent = save.name || "荒野世界";
        nameEl.title = save.name || "荒野世界";
        const modeTag = document.createElement("span");
        modeTag.className = "save-mode-tag";
        modeTag.dataset.mode = mode;
        modeTag.textContent = modeNames[mode] || "生存模式";
        titleWrap.append(nameEl, modeTag);
        if (backupCount > 0) {
          const bakTag = document.createElement("span");
          bakTag.className = "save-backup-pill";
          bakTag.textContent = `${backupCount} 份备份`;
          titleWrap.appendChild(bakTag);
        }
        const timeEl = document.createElement("span");
        timeEl.className = "save-updated-time";
        timeEl.textContent = this.formatSaveTimestamp(save.updatedAt);
        top.append(titleWrap, timeEl);

        const meta = document.createElement("div");
        meta.className = "save-card-meta";
        const seedSpan = document.createElement("span");
        seedSpan.className = "save-meta-seed";
        seedSpan.textContent = `种子 ${save.seedText || "随机"}`;
        seedSpan.title = save.seedText || "";
        const daySpan = document.createElement("span");
        daySpan.textContent = `第 ${summary.day || 1} 天 · ${summary.timeFormatted || "06:00"} ${summary.phaseLabel || ""}`.trim();
        const depthSpan = document.createElement("span");
        depthSpan.textContent = summary.depth ? `矿洞 B${summary.depth}` : "地表";
        const expSpan = document.createElement("span");
        expSpan.textContent = `已探索 ${summary.exploredCount || 0} 格`;
        meta.append(seedSpan, daySpan, depthSpan, expSpan);

        const actions = document.createElement("div");
        actions.className = "save-card-actions";
        const playBtn = document.createElement("button");
        playBtn.type = "button";
        playBtn.className = "save-btn save-btn-play";
        playBtn.dataset.action = "play";
        playBtn.textContent = "进入游戏";

        const bakBtn = document.createElement("button");
        bakBtn.type = "button";
        bakBtn.className = "save-btn save-btn-backup";
        bakBtn.dataset.action = "backup";
        bakBtn.textContent = "备份";

        const restoreBtn = document.createElement("button");
        restoreBtn.type = "button";
        restoreBtn.className = "save-btn save-btn-restore";
        restoreBtn.dataset.action = "restore";
        restoreBtn.textContent = backupCount > 0 ? `还原备份 (${backupCount})` : "还原备份";
        restoreBtn.disabled = backupCount <= 0;

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "save-btn save-btn-delete";
        delBtn.dataset.action = "delete";
        delBtn.textContent = "删除";

        actions.append(playBtn, bakBtn, restoreBtn, delBtn);
        card.append(top, meta, actions);
        this.saveListEl.appendChild(card);
      }
    }

    buildSaveRecord() {
      if (!this.player || !this.world || !Wilds.SaveCodec) return null;
      if (!this.currentSaveId) {
        this.currentSaveId = `save_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      }
      if (!this.currentSaveCreatedAt) {
        this.currentSaveCreatedAt = Date.now();
      }
      return Wilds.SaveCodec.serializeGame(this, {
        id: this.currentSaveId,
        name: this.currentSaveName || "荒野世界",
        createdAt: this.currentSaveCreatedAt,
      });
    }

    saveCurrentGame() {
      const record = this.buildSaveRecord();
      if (!record || !Wilds.SaveStore) return Promise.resolve(null);
      this.autoSaveElapsed = 0;
      return Wilds.SaveStore.putSave(record).catch(() => null);
    }

    async loadSaveById(saveId) {
      if (this.started || this._loadingSave || !Wilds.SaveStore || !Wilds.SaveCodec) return false;
      this._loadingSave = true;
      try {
        const record = await Wilds.SaveStore.getSave(saveId);
        if (!record) {
          this.showLobbyToast("未找到该存档");
          await this.refreshSaveLobby();
          return false;
        }
        this.closeBackupModal();
        this.closeDeleteSaveModal();
        const { removedItems } = Wilds.SaveCodec.restoreGame(this, record);
        this.started = true;
        if (this.startScreen) this.startScreen.hidden = true;
        document.body.classList.remove("start-mode");
        document.body.classList.add("game-mode");
        this.startGameButton?.blur();
        this.seedInput?.blur();
        this.saveNameInput?.blur();
        this.lastFrameTime = 0;
        this.keys.clear();
        this.hintHidden = false;
        this.startHint?.classList.remove("is-hidden");
        storeSeedInLocation(this.seedText);
        this.audio.start();
        this.updateAudio(performance.now());
        this.startLoop();
        if (removedItems > 0) {
          this.showToast(`已兼容旧版本，清理了 ${removedItems} 项已移除物品`, 3200);
        } else {
          this.showToast(`已载入存档【${this.currentSaveName}】`, 1500);
        }
        return true;
      } finally {
        this._loadingSave = false;
      }
    }

    async createBackupForSave(saveId, insideModal = false) {
      if (!Wilds.SaveStore) return null;
      const backup = await Wilds.SaveStore.createBackup(saveId);
      await this.refreshSaveLobby();
      if (insideModal || (this.backupModal && !this.backupModal.hidden && this.activeBackupSaveId === saveId)) {
        await this.renderBackupModalList(saveId);
      }
      this.showLobbyToast(`已创建【${backup.label}】`);
      return backup;
    }

    async openBackupModal(saveId) {
      if (!this.backupModal || !Wilds.SaveStore) return;
      this.activeBackupSaveId = saveId;
      const save = (this.lobbySaves || []).find((s) => s.id === saveId);
      if (this.backupModalSubtitle) {
        this.backupModalSubtitle.textContent = save
          ? `存档：${save.name} · 种子 ${save.seedText || "随机"}`
          : "";
      }
      await this.renderBackupModalList(saveId);
      this.backupModal.hidden = false;
    }

    closeBackupModal() {
      if (this.backupModal) this.backupModal.hidden = true;
      this.activeBackupSaveId = null;
    }

    async renderBackupModalList(saveId) {
      if (!this.backupListEl || !Wilds.SaveStore) return;
      const backups = await Wilds.SaveStore.listBackups(saveId);
      if (this.backupEmptyEl) this.backupEmptyEl.hidden = backups.length > 0;
      this.backupListEl.replaceChildren();

      for (const bak of backups) {
        const s = bak.summary || {};
        const row = document.createElement("div");
        row.className = "backup-item";
        row.dataset.backupId = bak.id;
        row.setAttribute("role", "listitem");

        const info = document.createElement("div");
        info.className = "backup-item-info";
        const title = document.createElement("div");
        title.className = "backup-item-title";
        const strong = document.createElement("strong");
        strong.textContent = bak.label || "历史备份";
        const time = document.createElement("span");
        time.className = "backup-item-time";
        time.textContent = this.formatSaveTimestamp(bak.createdAt);
        title.append(strong, time);

        const meta = document.createElement("div");
        meta.className = "backup-item-meta";
        const depthText = s.depth ? `矿洞 B${s.depth}` : "地表";
        meta.textContent = `第 ${s.day || 1} 天 · ${s.timeFormatted || "06:00"} · ${depthText} · 已探索 ${s.exploredCount || 0} 格`;
        info.append(title, meta);

        const actions = document.createElement("div");
        actions.className = "backup-item-actions";
        const restoreBtn = document.createElement("button");
        restoreBtn.type = "button";
        restoreBtn.className = "save-btn save-btn-restore";
        restoreBtn.dataset.backupAction = "restore";
        restoreBtn.textContent = "还原此备份";

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "save-btn save-btn-delete";
        delBtn.dataset.backupAction = "delete";
        delBtn.textContent = "删除";

        actions.append(restoreBtn, delBtn);
        row.append(info, actions);
        this.backupListEl.appendChild(row);
      }
    }

    async restoreBackupForSave(saveId, backupId) {
      if (!Wilds.SaveStore) return null;
      const restored = await Wilds.SaveStore.restoreBackup(saveId, backupId);
      await this.refreshSaveLobby();
      this.closeBackupModal();
      this.showLobbyToast(`已将【${restored.name}】还原至所选备份`);
      return restored;
    }

    async deleteBackupForSave(saveId, backupId) {
      if (!Wilds.SaveStore) return;
      await Wilds.SaveStore.deleteBackup(saveId, backupId);
      await this.refreshSaveLobby();
      await this.renderBackupModalList(saveId);
      this.showLobbyToast("已删除该份历史备份");
    }

    openDeleteSaveModal(saveId) {
      if (!this.deleteSaveModal) return;
      const save = (this.lobbySaves || []).find((s) => s.id === saveId);
      this.pendingDeleteSaveId = saveId;
      if (this.deleteSaveMessage) {
        const bakCount = Number(save?.summary?.backupCount) || 0;
        this.deleteSaveMessage.textContent = bakCount > 0
          ? `确定要永久删除存档【${save?.name || "荒野世界"}】以及它名下的 ${bakCount} 份历史备份吗？此操作无法撤销。`
          : `确定要永久删除存档【${save?.name || "荒野世界"}】吗？此操作无法撤销。`;
      }
      this.deleteSaveModal.hidden = false;
    }

    closeDeleteSaveModal() {
      if (this.deleteSaveModal) this.deleteSaveModal.hidden = true;
      this.pendingDeleteSaveId = null;
    }

    async confirmDeleteSave() {
      const saveId = this.pendingDeleteSaveId;
      this.closeDeleteSaveModal();
      if (!saveId || !Wilds.SaveStore) return;
      await Wilds.SaveStore.deleteSave(saveId);
      await this.refreshSaveLobby();
      this.showLobbyToast("存档已删除");
    }

    beginGameFromStart() {
      if (this.started) return;

      const rawSeed = this.seedInput.value;
      const rawName = (this.saveNameInput?.value || "").trim();
      const selectedMode = document.querySelector('input[name="gameMode"]:checked')?.value;
      this.sessionMode = selectedMode === "creative" ? "creative" : selectedMode === "hardcore" ? "hardcore" : "survival";
      this.gameMode = this.sessionMode;
      this.currentSaveId = `save_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      this.currentSaveName = rawName || `荒野世界 ${(this.lobbySaves?.length || 0) + 1}`;
      this.currentSaveCreatedAt = Date.now();
      this.autoSaveElapsed = 0;

      this.inventory = new Wilds.Inventory();
      this.inventory.creative = this.isCreative();
      if (!this.isCreative()) {
        this.inventory.addEquipment("creation_scroll");
        this.inventory.swap({ area: "equipment", index: 0 }, { area: "equipment", index: 1 });
      }
      this.closeBackupModal();
      this.closeDeleteSaveModal();
      this.started = true;
      this.startScreen.hidden = true;
      document.body.classList.remove("start-mode");
      document.body.classList.add("game-mode");
      this.startGameButton.blur();
      this.seedInput.blur();
      if (this.saveNameInput) {
        this.saveNameInput.blur();
        this.saveNameInput.value = "";
      }
      this.requestedSeed = rawSeed.length > 0 ? rawSeed : null;
      this.lastFrameTime = 0;
      this.keys.clear();
      this.regenerate(false, this.requestedSeed);
      this.audio.start();
      this.updateAudio(performance.now());
      this.saveCurrentGame();
    }

    isCreative() { return this.gameMode === "creative"; }

    isHardcore() { return this.gameMode === "hardcore"; }

    toggleSimulationMode() {
      if (this.sessionMode !== "creative" || this.paused || this.sleeping || this.player?.revival) return;
      if (this.isDead) {
        this.closeDeath();
        this.isDead = false;
        this.player.health = this.player.maxHealth;
        this.bagButton.disabled = false;
      }
      this.audio?.cue?.("confirm");
      this.setGameMode(this.isCreative() ? "survival" : "creative");
    }

    setGameMode(mode) {
      const creative = mode === "creative";
      this.gameMode = creative ? "creative" : mode === "hardcore" ? "hardcore" : "survival";
      this.inventory.creative = creative;
      this.player.creative = creative;
      this.player.fastTravel = false;
      if (creative) {
        this.player.health = this.player.maxHealth;
        this.player.satiety = this.player.maxSatiety;
        this.player.oxygen = this.player.maxOxygen;
        this.player.deathCause = null;
        this.player.clearNegativeEffects();
        for (const mob of this.mobs) { mob.aggro = false; mob.provoked = false; mob.fleeUntil = 0; }
        this.combatMusicUntil = 0;
      this.hallucinationPhantoms = [];
      this.phantomSequence = 0;
      this.tamedMobPress = null;
      }
      this.creativePick = null;
      this.creativeSearchQuery = "";
      if (this.creativeSearchInput) this.creativeSearchInput.value = "";
      if (this.creativeCategory === "search") this.creativeCategory = "tools";
      this.swapSelection = null;
      this.cancelMining();
      this.hideItemDetails();
      this.updateModeUI();
      this.renderInventory();
      this.syncHeldStats();
      this.syncHud(true);
    }

    updateModeUI() {
      const creative = this.isCreative();
      document.body.classList.toggle("creative-mode", creative);
      document.body.classList.toggle("hardcore-mode", this.isHardcore());
      if (this.vitalsPanel) this.vitalsPanel.hidden = creative;
      if (this.creativeCatalogue) this.creativeCatalogue.hidden = !creative;
      if (this.backpackGrid) this.backpackGrid.hidden = creative;
      if (this.sortBackpackButton) this.sortBackpackButton.hidden = creative;
      const title = document.getElementById("backpackTitle");
      if (title) title.textContent = creative ? "全部物品" : "背包";
      const label = this.bagButton?.querySelector("span");
      if (label) label.textContent = creative ? "全部物品" : "背包";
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

    requestExitGame() {
      if (this.started) this.openGamePanel("exitConfirmation");
    }

    cancelExitGame() {
      this.closeGamePanel("exitConfirmation");
    }

    returnToStart() {
      const pendingSave = this.started && this.currentSaveId ? this.buildSaveRecord() : null;
      this.closeSleep();
      this.clearPortalEffects();
      this.clearFoodPress();
      this.releaseMiningPointer();
      this.cancelMining();
      this.closeGamePanels();
      this.closeDeath();
      this.setCameraLocked(true);
      this.started = false;
      this.paused = false;
      this.pauseOverlay.hidden = true;
      this.isDead = false;
      this.keys.clear();
      this.currentSaveId = null;
      this.currentSaveName = "";
      this.currentSaveCreatedAt = 0;
      this.autoSaveElapsed = 0;
      this.mobs = [];
      this.projectiles = [];
      this.drops = [];
      this.giftEffects = [];
      this.waterEffects = [];
      this.explosionEffects = [];
      this.desertVfx = [];
      this.hammerCharge = null;
      this.mountedCamelId = null;
      this.packSequence = 0;
      this.playerDisguise = null;
      this.lastPlayerAttackTarget = null;
      this.lastPlayerAttacker = null;
      this.instantiatedStructures = new Set();
      this.desertVaults = new Map();
      this.nextCactusDamageAt = 0;
      if (this.bossBannerTimer) { window.clearTimeout(this.bossBannerTimer); this.bossBannerTimer = 0; }
      if (this.bossBarEl) this.bossBarEl.hidden = true;
      if (this.bossBannerEl) this.bossBannerEl.hidden = true;
      this.viewport?.classList?.remove("is-boss-fight");
      this._bossUiActive = false;
      this._bossUiLastKey = "";
      this._lastDesertStructWorld = null;
      this.placedObjects.clear();
      this.placedObjectTiles.clear();
      this.explored.clear();
      this.farm?.clear();
      this.farmVisited?.clear();
      this.farmTrees?.clear();
      this.activeRespawnSteles.clear();
      this.caves = null;
      this.waterJet = null;
      this.roomIndex = null;
      this.world = null;
      this.player = null;
      this.renderer.setWorld(null);
      this.summoner = null;
      this.inventory = new Wilds.Inventory();
      this.skillTime = 0;
      this.activeVolleyCasts = [];
      this.lucianSpawnNights = new Set();
      this.selectedSlot = { area: "equipment", index: 0 };
      this.swapSelection = null;
      this.creativePick = null;
      this.sessionMode = "survival";
      this.gameMode = "survival";
      this.lastFrameTime = 0;
      this.elapsed = 0;
      this.seed = null;
      this.seedText = "";
      this.audio?.pause?.();
      this.audio?.ctx?.close()?.catch?.(() => {});
      this.audio = new Wilds.AudioDirector();
      document.body.classList.remove("game-mode", "creative-mode", "hardcore-mode");
      document.body.classList.add("start-mode");
      this.startScreen.hidden = false;
      this.hintHidden = false;
      this.startHint.classList.remove("is-hidden");
      this.hideItemDetails();
      this.renderInventory();
      if (pendingSave && Wilds.SaveStore) {
        Wilds.SaveStore.putSave(pendingSave)
          .then(() => this.refreshSaveLobby())
          .catch(() => this.refreshSaveLobby());
      } else {
        this.refreshSaveLobby();
      }
    }

    surfaceWeatherAt(day = this.clock?.day) {
      if (this.isHardcore?.()) return "storm";
      if (this.weatherSeed == null) return "clear";
      if (day === 1 && this.seedText === "12345678") return "rain";
      const roll = Wilds.World.hash2(day, 0, this.weatherSeed) * 15;
      return roll < 10 ? "clear" : roll < 13 ? "rain" : "storm";
    }

    weatherAt(day = this.clock?.day) {
      if (this.world?.depth) return "clear";
      return this.surfaceWeatherAt(day);
    }

    tomorrowWeather() {
      return this.surfaceWeatherAt((this.clock?.day || 1) + 1);
    }

    inspectWeatherForecaster(object) {
      const next = this.tomorrowWeather();
      const label = { clear: "晴天（烈日当空）", rain: "雨天（云层降雨）", storm: "雷雨天（雷电交加）" }[next] || "晴天";
      this.audio?.cue?.("confirm", object);
      this.showToast(`龟壳占卜结果：明天为【${label}】`, 2600);
      return next;
    }

    weatherSpeed(unit = this.player) {
      if (this.isSandstormAt?.(unit.x, unit.y)) return 1;
      const weather = this.weatherAt();
      if (weather === "clear" || this.closedRoomAtPosition(unit.x, unit.y)) return 1;
      return weather === "storm" ? 0.5 : 0.7;
    }

    sceneLighting() {
      if (this.world.depth) return { darkness: 0.72, warm: 0 };
      const light = this.clock.lighting, weather = this.weatherAt();
      if (weather === "clear") return light;
      return { darkness: Math.max(light.darkness, weather === "storm" ? 0.49 : 0.21), warm: 0 };
    }

    updateStormEffects(dt) {
      if (dt <= 0) return;
      if (this.weatherAt() !== "storm") {
        this.stormLightning = null;
        if (!Number.isFinite(this.nextLightningIn) || this.nextLightningIn < 3) {
          this.nextLightningIn = 3 + Math.random() * 3;
        }
        return;
      }
      if (this.stormLightning) {
        const s = this.stormLightning;
        s.elapsed += dt;
        if (s.thunderPending && s.elapsed >= s.thunderDelay) {
          s.thunderPending = false;
          this.audio?.playThunder?.({ near: s.near, pan: s.pan });
        }
        if (s.elapsed >= s.flashDuration && !s.thunderPending) {
          this.stormLightning = null;
        }
        return;
      }
      this.nextLightningIn = (this.nextLightningIn ?? 4) - dt;
      if (this.nextLightningIn <= 0) {
        const near = Math.random() < 0.55;
        const pan = (Math.random() * 2 - 1) * 0.78;
        this.stormLightning = {
          near,
          pan,
          elapsed: 0,
          flashDuration: near ? 0.36 : 0.26,
          flashStrength: near ? 0.68 : 0.22,
          thunderDelay: near ? 0.16 + Math.random() * 0.16 : 0.48 + Math.random() * 0.48,
          thunderPending: true,
        };
        this.nextLightningIn = 5 + Math.random() * 8;
      }
    }

    lightningIntensity() {
      const s = this.stormLightning;
      if (!s || s.elapsed >= s.flashDuration || s.flashDuration <= 0) return 0;
      const u = Math.max(0, s.elapsed / s.flashDuration);
      let envelope = 0;
      if (u < 0.18) envelope = u / 0.18;
      else if (u < 0.42) envelope = 1 - ((u - 0.18) / 0.24) * 0.82;
      else if (u < 0.58) envelope = 0.18 + ((u - 0.42) / 0.16) * 0.5;
      else envelope = Math.max(0, 0.68 * (1 - (u - 0.58) / 0.42));
      const roomScale = this.closedRoomAtPosition?.(this.player?.x, this.player?.y) ? 0.28 : 1;
      return envelope * s.flashStrength * roomScale;
    }

    updateAudio(now) {
      if (!this.audio || !this.started) return;
      this.audio.field?.update(this);
      const monsterVisible =
        !this.isDead &&
        this.mobs.some((mob) => (mob.monster || (this.isHardcore?.() && !mob.tamed)) && !MOB_TYPES[mob.type]?.noCombatMusic && !mob.dying && mob.aggro);
      const mushroomHallucinating =
        !this.isDead &&
        !this.isCreative?.() &&
        (this.player?.mushroomHallucinationHours > 0);
      if (monsterVisible || mushroomHallucinating) {
        this.combatMusicUntil = now + 4000;
      }
      const bossVisible = Boolean(this.activeDesertBoss?.());
      if (this.player?.moving && this.canUseWorldInput()) {
        const last = this.lastStepPosition;
        if (last && Math.hypot(this.player.x - last.x, this.player.y - last.y) > 0.05 && now >= (this.nextStepSoundAt || 0)) {
          const isDesertRock = !this.world?.depth && this.player.terrain === TERRAIN.DESERT && Boolean(this.world?.isDesertRockAt?.(this.player.tileX, this.player.tileY));
          const medium = this.player.waterDepth ? "water" : (this.player.terrain === TERRAIN.ROCK || isDesertRock) ? "rock" : "grass";
          const openAirRain = !this.player.waterDepth && this.player.terrain !== TERRAIN.DESERT && Boolean(this.isOpenAirRainAt?.(this.player.x, this.player.y));
          this.audio.playFootstep?.(medium, openAirRain);
          if (openAirRain) {
            this.audio?.cue?.(medium === "rock" ? "wetRockStep" : "wetStep");
          }
          if (this.world.depth) this.audio?.cue?.("caveEcho");
          this.nextStepSoundAt = now + 320;
        }
      }
      if (this.player) this.lastStepPosition = { x: this.player.x, y: this.player.y };
      this.audio.update({
        weather: this.weatherAt(),
        phase: this.world?.depth ? "cave" : this.clock.phase.key,
        day: this.clock.day,
        combat: !this.isDead && now < this.combatMusicUntil,
        bossCombat: bossVisible,
      });
    }

    regenerate(initial, forcedSeed) {
      this.paused = false;
      if (this.pauseOverlay) this.pauseOverlay.hidden = true;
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

      this.reviveReady = 0;
      this.weatherSeed = Math.floor(Math.random() * 4294967296);
      this.seed = nextSeed;
      this.seedText = seedText;
      const testMap = this.started && seedText === Wilds.TestMap.seedText ? Wilds.TestMap : null;
      const surfaceWorld = Wilds.World.createWorld(nextSeed, testMap?.layout);
      if (Wilds.LevelState) {
        Wilds.LevelState.apply(this, Wilds.LevelState.create(surfaceWorld));
        this.mobSpawnTimer = 0;
      } else {
        this.world = surfaceWorld;
        this.initFarming();
        this.drops = [];
        this.placedObjects.clear();
        this.placedObjectTiles.clear();
        this.activeRespawnSteles.clear();
        this.explored.clear();
        this.lastExploredTileX = null;
        this.lastExploredTileY = null;
        this.mobs = [];
        this.projectiles = [];
        this.giftEffects = [];
        this.mobSpawnTimer = 0;
      }
      this.mapTerrainVersion = (this.mapTerrainVersion || 0) + 1;
      this.mountedCamelId = null;
      this.packSequence = 0;
      this.playerDisguise = null;
      this.lastPlayerAttackTarget = null;
      this.lastPlayerAttacker = null;
      this.explosionEffects = [];
      this.desertVfx = [];
      this.hammerCharge = null;
      this.instantiatedStructures = new Set();
      this.desertVaults = new Map();
      this.nextCactusDamageAt = 0;
      if (this.bossBannerTimer) { window.clearTimeout(this.bossBannerTimer); this.bossBannerTimer = 0; }
      if (this.bossBarEl) this.bossBarEl.hidden = true;
      if (this.bossBannerEl) this.bossBannerEl.hidden = true;
      this.viewport?.classList?.remove("is-boss-fight");
      this._bossUiActive = false;
      this._bossUiLastKey = "";
      this._lastDesertStructWorld = null;
      this.firstNightLucianSpawned = false;
      this.firstNightLucianHour = 20 + Math.random() * 3;
      this.nextFirstNightLucianAttempt = 0;
      this.lucianSpawnNights = new Set();
      this.skillTime = 0;
      this.activeVolleyCasts = [];
      this.summoner = new Wilds.SummonerBracelet(this);
      this.skillKeyPreferences = new Map();
      this.skillReadyAtByItem = new Map();
      this.portalEffects = [];
      this.portalSequence = 0;
      this.player = new Wilds.Player(this.world);
      this.player.creative = this.isCreative();
      this.player.isBlockedTile = (tx, ty) => this.isGroundBlockedForCreature(tx, ty);
      this.player.isSupportedTile = (tx, ty) => this.hasWaterSupport(tx, ty);
      this.player.isBlockedArea = (l, t, r, b) => this.groundAreaBlocked(l, t, r, b) ||
        (Boolean(this.mountedCamelId) && Boolean(this.areaTouchesDeepWaterForMount?.(l, t, r, b)));
      this.player.isBlockedByMob = (x, y) => Boolean(this.stepBlockedByPlayerMobCollision?.(x, y));
      this.ensureDesertStructuresNear?.(this.player.tileX, this.player.tileY);
      this.lastPlayerSafe = { x: this.player.x, y: this.player.y };
      this.satietyGraceRemaining = CONFIG.SATIETY_GRACE_HOURS;
      this.renderer.setWorld(this.world);
      this.clock.reset();

      this.closeDeath();
      this.closeGamePanels();
      this.closeSleep();
      this.clearFoodPress();
      this.combatMusicUntil = 0;
      this.hallucinationPhantoms = [];
      this.phantomSequence = 0;
      this.tamedMobPress = null;
      this.stormLightning = null;
      this.nextLightningIn = 2.0 + Math.random() * 2.5;
      this.isDead = false;
      this.baseRespawn = null;
      this.lastDeath = null;
      this.revealExplored(this.player.tileX, this.player.tileY);
      this.minimapAccumulator = 0;

      if (testMap) {
        testMap.populate(this.farm, (itemId, tx, ty) => {
          this.addPlacedObject(Wilds.ITEMS[itemId], tx, ty, [{ tx, ty }]);
        });
        this.clock.setTimeOfDay(testMap.startHour);
      }
      this.caves = Wilds.Caves ? new Wilds.Caves.CaveTree(this) : null;
      this.waterJet = null;
      this.invalidateRooms();
      this.setCameraLocked(true);
      this.releaseMiningPointer();
      this.cancelMining();
      this.pointerInside = false;
      this.pointerTile = null;
      this.hoverTarget = null;
      this.selectedSlot = { area: "equipment", index: 0 };
      this.swapSelection = null;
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

    isTileExplored(tx, ty) {
      if (!this.explored) return true;
      return typeof this.explored.hasTile === "function"
        ? this.explored.hasTile(tx, ty)
        : this.explored.has(this.tileKey ? this.tileKey(tx, ty) : `${tx},${ty}`);
    }

    isWorldTileVisible(tx, ty) {
      if (this.cameraLocked !== false) return true;
      return this.isTileExplored(tx, ty);
    }

    getCameraCenter() {
      if (this.cameraLocked === false && this.freeCamera) {
        return { x: this.freeCamera.x, y: this.freeCamera.y };
      }
      return {
        x: this.player.x + (this.player.cameraOffset?.x || 0),
        y: this.player.y + (this.player.cameraOffset?.y || 0),
      };
    }

    updateCameraLockUI() {
      const free = this.cameraLocked === false;
      this.viewport?.classList.toggle("is-free-camera", free);
      this.cameraLockIndicator?.classList.toggle("is-free", free);
      if (this.cameraLockLabel) {
        this.cameraLockLabel.textContent = free ? "自由视野 · 方向键移动视野" : "镜头锁定 · 玩家居中";
      }
    }

    setCameraLocked(locked, notify = false) {
      const nextLocked = Boolean(locked);
      if (!nextLocked) {
        if (this.cameraLocked !== false || !this.freeCamera) {
          if (this.player) {
            const center = this.getCameraCenter();
            this.freeCamera = { x: center.x, y: center.y };
          } else {
            this.freeCamera = null;
          }
        }
        if (this.player) this.player.cameraOffset = null;
        this.cameraLocked = false;
      } else {
        this.cameraLocked = true;
        this.freeCamera = null;
        if (this.player) this.player.cameraOffset = null;
      }
      this.updateCameraLockUI();
      if (this.player && this.started) {
        this.refreshPointerTile();
        this.updatePointerTarget();
      }
      if (notify) {
        this.audio?.cue?.("switchSlot");
        this.showToast(nextLocked ? "已恢复视野跟随" : "已取消视野跟随 · 方向键移动视野，WASD 移动角色", 1500);
      }
    }

    toggleCameraLock() {
      this.setCameraLocked(this.cameraLocked === false, true);
    }

    getFreeCameraMoveVector() {
      if (this.cameraLocked !== false || !this.freeCamera || !this.canUseWorldInput() || !this.keys) {
        return { x: 0, y: 0 };
      }
      let vx = (this.keys.has("ArrowRight") ? 1 : 0) - (this.keys.has("ArrowLeft") ? 1 : 0);
      let vy = (this.keys.has("ArrowDown") ? 1 : 0) - (this.keys.has("ArrowUp") ? 1 : 0);
      const mag = Math.hypot(vx, vy);
      if (mag > 1) {
        vx /= mag;
        vy /= mag;
      }
      return { x: vx, y: vy };
    }

    updateFreeCamera(dt) {
      if (this.cameraLocked !== false || !this.freeCamera || dt <= 0) return;
      const dir = this.getFreeCameraMoveVector();
      if (!dir.x && !dir.y) return;
      this.freeCamera.x += dir.x * FREE_CAMERA_SPEED * dt;
      this.freeCamera.y += dir.y * FREE_CAMERA_SPEED * dt;
    }

    openGamePanel(name) {
      if (this.player?.revival) return false;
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
      this.audio?.cue?.(({ storage: "chestOpen", backpack: "bag", map: "map" })[name] || "confirm");
      this.bagButton.disabled = true;
      return true;
    }

    closeGamePanel(name = this.activeGamePanel()) {
      if (!name || !this[name + "Open"]) return false;
      const panel = GAME_PANELS[name];
      this[name + "Open"] = false;
      this[panel.overlay].hidden = true;
      if (name === "storage") this.audio?.cue?.("chestClose");
      if (name === "backpack") this.audio?.cue?.("bag");
      panel.onClose?.(this);
      this.clearFoodPress();
      this.hideItemDetails();
      this.bagButton.disabled = this.isDead || Boolean(this.activeGamePanel());
      return true;
    }

    closeGamePanels() {
      for (const name of GAME_PANEL_NAMES) this.closeGamePanel(name);
    }

    cycleHeldSlot(direction) {
      const slots = this.inventory.getSlots("equipment");
      if (!slots || slots.length === 0) return false;

      const currentIndex = this.selectedSlot && this.selectedSlot.area === "equipment"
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
      const freeCamera = this.cameraLocked === false;

      const left = keys.has("KeyA") || (!freeCamera && keys.has("ArrowLeft"));
      const right = keys.has("KeyD") || (!freeCamera && keys.has("ArrowRight"));
      const up = keys.has("KeyW") || (!freeCamera && keys.has("ArrowUp"));
      const down = keys.has("KeyS") || (!freeCamera && keys.has("ArrowDown"));
      const invert = !this.isCreative?.() && (this.player?.hallucinationRemainingHours > 0) ? -1 : 1;
      const moveX = (right ? 1 : 0) - (left ? 1 : 0);
      const moveY = (down ? 1 : 0) - (up ? 1 : 0);

      return {
        x: moveX ? moveX * invert : 0,
        y: moveY ? moveY * invert : 0,
        sprint: keys.has("ShiftLeft") || keys.has("ShiftRight"),
      };
    }

    loop(timestamp) {
      this.rafId = null;
      if (!this.running || this.paused || !this.started) return;

      if (this.lastFrameTime === 0) {
        this.lastFrameTime = timestamp;
      }

      const delta = Math.min(0.05, Math.max(0, (timestamp - this.lastFrameTime) / 1000));
      this.lastFrameTime = timestamp;
      this.elapsed += delta;
      this.updateGiftEffects(delta);
      const now = performance.now();

      const wasReviving = Boolean(this.player.revival);
      if (wasReviving) {
        this.updateRevival(now);
      }
      const reviving = Boolean(this.player.revival);
      const skipPlayerControl = wasReviving || reviving;

      if (reviving || (!this.isDead && !this.sleeping)) {
        this.clock.update(delta);
        if (!skipPlayerControl) this.updateAccessories(delta);
        if (this.waterJet && (this.waterJet.life -= delta) <= 0) this.waterJet = null;
        if (!skipPlayerControl && this.isPlayerStunned() && this.isPlayerChannelingSkill()) {
          this.interruptPlayerSkills("stun");
        }
        this.updateStormEffects(delta);
        this.updateFarming(delta);
        this.updateSkills(delta);
        this.updatePortalEffects(delta);
        this.summoner.update(delta);
        this.spawnFirstNightLucian();
        if (!skipPlayerControl) {
          const gameHoursDelta = (delta * Wilds.TIME_SCALE) / 3600;
          this.updateSurvival(gameHoursDelta);

          const input = this.readInput();
          const mountedMob = this.getMountedMob?.() || this.getMountedCamel?.();
          const mountFactor = mountedMob ? (this.mountSpeedFor?.(mountedMob) ?? 1.5) : 1;
          if (this.player.mountSpeedFactor !== mountFactor) {
            this.player.mountSpeedFactor = mountFactor;
          }
          this.player.mountWaterBreathing = mountedMob?.type === "manta_ray";
          const sandstorm = this.isSandstormAt?.();
          this.player.sandstormWind = sandstorm ? this.sandstormWindVector?.() : null;
          if (this.player.canOccupy(this.player.x, this.player.y)) {
            this.lastPlayerSafe = { x: this.player.x, y: this.player.y };
          }
          this.player.weatherSpeed = this.weatherSpeed();
          this.player.seagrassSpeed = this.seagrassSpeedFactor(this.player.x, this.player.y);
          if (this.hammerCharge) {
            this.updateHammerCharge?.(delta);
          } else {
            this.player.update(delta, input.x, input.y, input.sprint);
          }
          this.syncMountedCamel?.();
          this.applyCowPlowAtPlayer?.();
        }
        this.updateDesertSystems?.(delta, now);
        this.updateAcupressureMats?.(delta, now);
        this.updatePortalCamera(delta);
        this.updateFreeCamera(delta);
        if (!skipPlayerControl) {
          this.player.updateVitals(delta);
          if (this.player.terrain === TERRAIN.LAVA && !this.hammerCharge && !this.player.hammerInvincible) {
            this.audio?.cue?.("burn");
            this.player.takeDamage(delta * 50, { type: "lava" });
          }
          this.updateExplored();

          if (this.player.health <= 0) {
            this.die();
          }
        }

        if (!this.isDead && !skipPlayerControl) {
          this.refreshPointerTile();
          this.updatePointerTarget();
          this.updateMining(now);
          this.updateTamedMobPress(now);
          this.collectNearbyDrops(now, delta);
          this.withCollisionTiles(() => {
            this.updateMobs(delta, now);
            this.updateMushroomHallucination?.(delta, now);
            this.capturePortalEntrants();
            this.updateProjectiles(delta);
            this.enforceGroundObstacleInvariant();
          });
          this.syncMountedCamel?.();
          this.clampPlayerToSealedVault?.();
          if (this.player.health <= 0) this.die();
        } else if (skipPlayerControl) {
          this.expireDrops(now);
          this.withCollisionTiles(() => {
            this.updateMobs(delta, now);
            this.capturePortalEntrants();
            this.updateProjectiles(delta);
            this.enforceGroundObstacleInvariant();
          });
          this.clampPlayerToSealedVault?.();
        } else {
          this.expireDrops(now);
        }
      } else {
        if (this.sleeping && this.finishSleep) {
          this.sleepRemainingMs = Math.max(0, (this.sleepRemainingMs ?? 0) - delta * 1000);
          if (this.sleepRemainingMs <= 0) this.finishSleep();
        }
        this.expireDrops(now);
      }

      this.syncBossUI?.();
      const target = this.renderTarget();
      this.updateAudio(now);
      const sandstormNow = Boolean(this.isSandstormAt?.());
      this.renderer.render({
        player: this.player,
        camera: this.getCameraCenter(),
        explored: this.explored,
        time: this.elapsed,
        lighting: this.sceneLighting(),
        drops: this.drops,
        target,
        placedObjects: this.placedObjectTiles,
        mobs: this.mobs,
        phantomMobs: this.hallucinationPhantoms,
        projectiles: this.projectiles,
        roomIndex: this.getRoomIndex(),
        giftEffects: this.giftEffects,
        farm: this.farm,
        waterEffects: this.waterEffects,
        portalEffects: this.portalEffects,
        summoner: this.summoner,
        summonerTarget: this.summoner.worldPreview(),
        weather: this.weatherAt(),
        tomorrowWeather: this.tomorrowWeather(),
        lightning: this.lightningIntensity(),
        waterJet: this.waterJet,
        lantern: this.hasLantern(),
        hardcore: this.isHardcore(),
        sandstorm: sandstormNow,
        wind: sandstormNow ? this.sandstormWindVector?.() : null,
        explosionEffects: this.explosionEffects,
        desertVfx: this.desertVfx,
        hammerCharge: this.hammerCharge,
        mountedCamelId: this.mountedCamelId,
        mountedMob: this.getMountedMob?.() || null,
        playerDisguise: this.playerDisguise || null,
        heldItem: this.selectedSlot?.area === "equipment" ? this.getSelectedStack()?.item || null : null,
        heldAnim: {
          swingProgress: this.lastMeleeSwingAt ? Math.max(0, 1 - (now - this.lastMeleeSwingAt) / 230) : 0,
          recoilProgress: this.lastRangedShotAt ? Math.max(0, 1 - (now - this.lastRangedShotAt) / 170) : 0,
          mining: Boolean(this.mining),
          eating: Boolean(this.foodPress),
        },
      });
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

      if (this.currentSaveId) {
        this.autoSaveElapsed = (this.autoSaveElapsed || 0) + delta;
        if (this.autoSaveElapsed >= AUTO_SAVE_INTERVAL) {
          this.saveCurrentGame();
        }
      }

      this.startLoop();
    }

    /* ---------------- World interaction, mining & drops ---------------- */

    bindMiningEvents() {
      this.canvas.addEventListener("contextmenu", (event) => {
        if (!this.canUseWorldInput()) return;
        if (this.mountedCamelId) {
          event.preventDefault();
          this.dismountCamel?.();
          return;
        }
        const held = this.getHeldEquipment();
        if (held?.item.worldUse === "creationScroll") {
          event.preventDefault();
          this.useCreationScroll();
          return;
        }
        const pointerWorld = this.getPointerWorldPosition(event.clientX, event.clientY);
        const clickedMob = pointerWorld ? this.findMobAtPointer(pointerWorld.x, pointerWorld.y) : null;
        if (clickedMob && (clickedMob.type === "camel" || clickedMob.type === "ostrich" || clickedMob.type === "cow" || clickedMob.type === "manta_ray") && clickedMob.tamed) {
          event.preventDefault();
          if (clickedMob.saddled) this.mountAnimal?.(clickedMob);
          else this.showToast("请先左键给驯服的" + (MOB_TYPES[clickedMob.type]?.name || "坐骑") + "装上【坐骑鞍】");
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
      const cam = this.getCameraCenter();
      return {
        x: cam.x - CONFIG.VIEW_WIDTH / 2 + internalX,
        y: cam.y - CONFIG.VIEW_HEIGHT / 2 + internalY,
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

      const cam = this.getCameraCenter();
      const camX = cam.x - CONFIG.VIEW_WIDTH / 2;
      const camY = cam.y - CONFIG.VIEW_HEIGHT / 2;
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

    giftPlan(x, y) {
      const size = CONFIG.TILE_SIZE;
      const radius = 3 * size;
      if (!Number.isFinite(x) || !Number.isFinite(y) ||
          Math.abs(x - this.player.x) > CONFIG.VIEW_WIDTH / 2 ||
          Math.abs(y - this.player.y) > CONFIG.VIEW_HEIGHT / 2) {
        return { valid: false, x, y, radius };
      }
      for (let ty = Math.floor((y - radius) / size); ty <= Math.floor((y + radius) / size); ty++) {
        for (let tx = Math.floor((x - radius) / size); tx <= Math.floor((x + radius) / size); tx++) {
          const nearX = Math.max(tx * size, Math.min(x, (tx + 1) * size));
          const nearY = Math.max(ty * size, Math.min(y, (ty + 1) * size));
          if (Math.hypot(nearX - x, nearY - y) > radius) continue;
          if (this.world.entranceAt?.(tx, ty) || this.farm?.get(tx + "," + ty)?.crop ||
              this.objectsAt(tx, ty).length || this.world.featureAt(tx, ty) !== FEATURE.NONE) {
            return { valid: false, x, y, radius };
          }
        }
      }
      return { valid: true, x, y, radius };
    }

    throwGift(x, y) {
      const selected = this.getSelectedStack(), plan = this.giftPlan(x, y);
      if (this.paused || this.isDead || !selected || selected.item?.throwable !== "blg") return false;
      if (!plan.valid) { this.showToast("范围内有固定物，或目标不在视野内"); return false; }
      selected.stack.count--;
      if (selected.stack.count <= 0) this.inventory.removeSlot(selected.area, selected.index);
      (this.giftEffects ||= []).push({ x, y, radius: plan.radius, startX: this.player.x, startY: this.player.y, age: 0, airTime: 0.65 });
      this.cancelMining();
      this.renderInventory();
      this.syncHeldStats();
      return true;
    }

    updateGiftEffects(dt) {
      if (!this.giftEffects) return;
      for (const effect of this.giftEffects) {
        const before = effect.age;
        effect.age += dt;
        if (before < effect.airTime && effect.age >= effect.airTime) this.audio?.playGiftLand?.();
      }
      this.giftEffects = this.giftEffects.filter(effect => effect.age < effect.airTime + 5);
    }

    hasWaterSupport(tx, ty) { return this.objectsAt(tx, ty).some(o => Wilds.Buildings.rule(o.type).waterSupport); }

    seagrassKindAt(tx, ty) {
      if (!this.world || this.world.depth) return null;
      const x = Math.floor(tx);
      const y = Math.floor(ty);
      if (this.world.terrainAt(x, y) !== TERRAIN.OCEAN) return null;
      if (this.hasWaterSupport(x, y)) return null;
      for (const o of this.objectsAt(x, y)) {
        if (o.type === "large_seagrass") return "large";
        if (o.type === "medium_seagrass") return "medium";
      }
      const feat = this.world.featureAt(x, y);
      if (feat === FEATURE.LARGE_SEAGRASS) return "large";
      if (feat === FEATURE.MEDIUM_SEAGRASS) return "medium";
      return null;
    }

    seagrassSpeedFactor(x, y) {
      const kind = this.seagrassKindAt(Math.floor(x / CONFIG.TILE_SIZE), Math.floor(y / CONFIG.TILE_SIZE));
      if (kind === "large") return 0.75;
      if (kind === "medium") return 0.85;
      return 1;
    }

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
      const isFloorPlace = Wilds.Buildings.isFloor({ type: item.placeType });
      const isSeagrassPlace = Wilds.Buildings.isSeagrass({ type: item.placeType });
      for (const tile of tiles) {
        if (!this.withinRange(tile.tx, tile.ty, MINING_RANGE)) return { valid: false, tiles };
        if (this.farm?.get(tile.tx + "," + tile.ty)?.crop) return { valid: false, tiles };
        const existing = this.objectsAt(tile.tx, tile.ty);
        if (existing.some(o => blocking ? Wilds.Buildings.isBlocking(o) : isFloorPlace ? Wilds.Buildings.isFloor(o) : isSeagrassPlace ? Wilds.Buildings.isSeagrass(o) : o.type === item.placeType)) return { valid: false, tiles };
        if (isSeagrassPlace && Wilds.isSeagrassFeature?.(this.world.featureAt(tile.tx, tile.ty))) return { valid: false, tiles };
        if (blocking && (tile.tx === this.player.tileX && tile.ty === this.player.tileY)) return { valid: false, tiles };
        if (blocking && this.mobs.some(m => !m.dying && Math.floor(m.x / CONFIG.TILE_SIZE) === tile.tx && Math.floor(m.y / CONFIG.TILE_SIZE) === tile.ty)) return { valid: false, tiles };
        const terrain = this.world.terrainAt(tile.tx, tile.ty);
        if (terrain === TERRAIN.LAVA || this.world.entranceAt?.(tile.tx, tile.ty)) return { valid: false, tiles };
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
      if (this.audio) this.audio.playPlace(held.item, { tx, ty });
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
      this.mapTerrainVersion = (this.mapTerrainVersion || 0) + 1;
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
      const sealedVault = this.getActiveSealedVault?.();
      if (sealedVault && !this.isInsideDesertVault?.(sealedVault, tx, ty) &&
          !(tx === sealedVault.doorTx && ty === sealedVault.doorTy)) {
        this.showToast("密室封印中，无法隔墙操作外部设施");
        return false;
      }

      if (Wilds.Buildings.isDoor(object)) {
        if (object.locked) {
          this.audio?.cue?.("deflect", object);
          this.showToast("密室封印中，击败沙漠领主解锁大门");
          return false;
        }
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
          this.mapTerrainVersion = (this.mapTerrainVersion || 0) + 1;
          const cueName = object.type === "desert_door"
            ? (object.open ? "stoneDoorOpen" : "stoneDoorClose")
            : (object.open ? "doorOpen" : "doorClose");
          this.audio?.cue?.(cueName, object);
        }
      } else {
        const interaction = Wilds.Buildings.rule(object.type).interact;
        if (interaction) this[interaction](object);
      }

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

      if (!this.firstNightLucianSpawned && this.spawnFirstNightLucian(true)) {
        return;
      }

      this.sleeping = true;
      this.audio?.cue?.("sleep");
      this.keys.clear();
      this.cancelMining();
      this.sleepOverlay.hidden = false;
      this.showToast("睡觉中…", 3000);

      this.finishSleep = () => {
        this.finishSleep = null;
        this.sleepRemainingMs = 0;
        const skippedHours = (24 - this.clock.hours + 6) % 24;
        this.advanceSleepingFarm(skippedHours);
        for (const mob of this.mobs || []) {
          if (mob.preyHuntCooldownHours > 0) {
            mob.preyHuntCooldownHours = Math.max(0, mob.preyHuntCooldownHours - skippedHours);
          }
        }
        this.updateAccessories(skippedHours * CONFIG.REAL_SECONDS_PER_GAME_DAY / 24, true);
        this.player.manureDietHours = Math.max(0, (this.player.manureDietHours || 0) - skippedHours);
        this.player.hallucinationRemainingHours = Math.max(0, (this.player.hallucinationRemainingHours || 0) - skippedHours);
        this.player.mushroomHallucinationHours = Math.max(0, (this.player.mushroomHallucinationHours || 0) - skippedHours);
        if (this.player.mushroomHallucinationHours <= 0) this.hallucinationPhantoms = [];
        this.player.satietyLockHours = Math.max(0, (this.player.satietyLockHours || 0) - skippedHours);
        this.player.speedBoostRemainingHours = Math.max(0, (this.player.speedBoostRemainingHours || 0) - skippedHours);
        if (this.player.speedBoostRemainingHours <= 0) this.player.speedBoostFactor = 1;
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
      this.sleepRemainingMs = 3000;
    }

    closeSleep() {
      this.finishSleep = null;
      this.sleepRemainingMs = 0;
      this.sleeping = false;
      if (this.sleepOverlay) this.sleepOverlay.hidden = true;
    }

    miningTargetAt(tx, ty, object, areaTool = null) {
      if (!this.world || !this.canUseWorldInput()) return null;
      if (!areaTool && !this.withinRange(tx, ty, MINING_RANGE)) return null;
      if (this.world.entranceAt?.(tx, ty)) return null;
      const targetObj = object === undefined ? this.placedObjectAt(tx, ty) : object;
      if (targetObj) return null;

      if (this.farm?.get(this.tileKey(tx, ty))?.crop) return { tx, ty, kind: CROP_MINING };
      const featureKind = MINING_BY_FEATURE.get(this.world.featureAt(tx, ty));
      if (featureKind) {
        const tier = MINING_RULES[featureKind].tier;
        if (tier && !this.isCreative()) {
          const tool = areaTool || this.getHeldEquipment()?.item;
          if (tool?.toolType !== "pickaxe" || (tool.tier ?? (tool.id === "stone_pickaxe" ? 2 : 1)) < tier) {
            return areaTool ? null : { tx, ty, kind: featureKind, locked: true };
          }
        }
        return { tx, ty, kind: featureKind };
      }

      if (this.world.isDug(tx, ty)) return null;
      if (this.world.kind === "desert_well") return null;

      const terrain = this.world.terrainAt(tx, ty);
      let kind = this.world.depth && terrain === TERRAIN.OCEAN ? "rock" : MINING_BY_TERRAIN.get(terrain);
      if (!this.world.depth && terrain === TERRAIN.DESERT) {
        kind = this.world.isDesertRockAt?.(tx, ty) ? "desert_rock" : "desert_sand";
      }
      if (this.world.depth && this.world.theme === "desert" && (terrain === TERRAIN.OCEAN || terrain === TERRAIN.ROCK)) {
        kind = "desert_cave_rock";
      }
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
      if (MINING_RULES[kind]?.fastHand) return { duration: BASE_MINING_DURATION_MS * 0.7, tool: null };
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

      if ((this.mining || this.groundClickCandidate) &&
          ((this.mining || this.groundClickCandidate).tx !== tile.tx ||
           (this.mining || this.groundClickCandidate).ty !== tile.ty)) {
        this.cancelMining();
      }

      this.updatePointerTarget();
    }

    handlePointerDown(event) {
      if (!this.canUseWorldInput() || this.player.portalFrozen || event.button !== 0) return;

      this.pointerClientX = event.clientX;
      this.pointerClientY = event.clientY;
      const tile = this.getPointerTileAt(event.clientX, event.clientY);
      if (!tile || !this.isWorldTileVisible(tile.tx, tile.ty)) return;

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
        if ((clickedMob.type === "camel" || clickedMob.type === "ostrich" || clickedMob.type === "cow" || clickedMob.type === "wolf" || clickedMob.type === "manta_ray") &&
            this.handleCreatureInteractClick?.(clickedMob, { itemOnly: true })) {
          return;
        }
        if (clickedMob.tamed) {
          this.tamedMobPress = {
            mobId: clickedMob.id,
            startedAt: now,
            threshold: SHORT_CLICK_MS,
            attacked: false,
            tx: tile.tx,
            ty: tile.ty,
            point: pointerWorld,
          };
          this.captureMiningPointer(event.pointerId);
          return;
        }
        this.attackMob(clickedMob, tile.tx, tile.ty, pointerWorld, now);
        return;
      }

      // A placed object opens on a short click and is mined on a long press.
      if (object) {
        event.preventDefault();
        if (object.indestructible) {
          const heldStack = this.getSelectedStack();
          const heldAction = worldActionFor(heldStack?.item);
          if (!Wilds.Buildings.isBlocking(object) && !fixedFeature) {
            if (heldAction === "bow" && pointerWorld) {
              this.shootBow(heldStack, pointerWorld);
              return;
            }
            if (heldAction === "gift" && pointerWorld) {
              this.throwGift(pointerWorld.x, pointerWorld.y);
              return;
            }
            if (heldStack?.item?.placeType && !Wilds.Buildings.isDoor(object)) {
              const plan = this.placementPlan(heldStack.item, tile.tx, tile.ty);
              if (plan?.valid) {
                this.hideItemDetails();
                this.placeSelectedObject(tile.tx, tile.ty, plan);
                return;
              }
            }
          }
          if (!this.withinRange(tile.tx, tile.ty, MINING_RANGE)) {
            this.showToast("距离太远，靠近一点");
            return;
          }
          if (Wilds.Buildings.isDoor(object) || Wilds.Buildings.rule(object.type).interact) {
            this.openPlacedObject(tile.tx, tile.ty);
          } else {
            this.audio?.cue?.("deflect", object);
            this.showToast("此处古代建筑坚不可摧");
          }
          return;
        }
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

    getActivePlayerChannelSkill() {
      if (this.activeVolleyCasts?.length) return "culling";
      if (this.summoner?.channel) return "teleport";
      if (this.hammerCharge) return "hammerCharge";
      const exchangeAt = Wilds.PORTAL_TIMING?.EXCHANGE ?? 2;
      if (this.portalEffects?.some(cast => !cast.swapped && cast.age < exchangeAt)) return "portal";
      return null;
    }

    isPlayerChannelingSkill() {
      return Boolean(this.getActivePlayerChannelSkill());
    }

    isPlayerStunned() {
      return Boolean(this.player && (this.player.stunRemaining || 0) > 0);
    }

    canUseWeaponAction(actionKind = "weapon", options = {}) {
      if (this.isPlayerStunned() && !options.allowWhileStunned) {
        return { ok: false, reason: "stunned" };
      }
      const active = this.getActivePlayerChannelSkill();
      if (active && !(options.allowSameChannel && active === actionKind)) {
        return { ok: false, reason: "channeling", active };
      }
      return { ok: true };
    }

    notifyWeaponBlocked(check) {
      if (!check || check.ok) return;
      const now = performance.now();
      if (now < (this.nextWeaponBlockToastAt || 0)) return;
      this.nextWeaponBlockToastAt = now + 600;
      this.audio?.cue?.("unavailable");
      this.showToast?.(check.reason === "stunned" ? "眩晕中，无法使用武器" : "技能释放中，无法使用其他武器", 1200);
    }

    interruptPlayerSkills(reason = "stun") {
      let interrupted = false;
      if (this.activeVolleyCasts?.length) {
        this.activeVolleyCasts = [];
        interrupted = true;
      }
      if (this.summoner?.channel) {
        this.summoner.finishTeleport(false, reason !== "silent");
        interrupted = true;
      }
      if (this.portalEffects?.length) {
        const prepareAt = Wilds.PORTAL_TIMING?.PREPARE ?? 1.5;
        const kept = [];
        for (const cast of this.portalEffects) {
          if (!cast.captured && !cast.swapped && cast.age < prepareAt) {
            this.releasePortalUnits?.(cast);
            interrupted = true;
          } else {
            kept.push(cast);
          }
        }
        this.portalEffects = kept;
      }
      if (this.hammerCharge && !this.player?.hammerInvincible) {
        this.hammerCharge = null;
        interrupted = true;
      }
      if (interrupted) {
        this.cancelMining?.();
        this.clearFoodPress?.();
        if (reason === "stun") {
          this.audio?.cue?.("unavailable");
        }
      }
      return interrupted;
    }

    applyPlayerStun(seconds, options = {}) {
      if (!this.player || this.isDead || this.isCreative?.() || this.player.portalFrozen || this.player.hammerInvincible) {
        return { stunned: false, interrupted: false };
      }
      const sec = Math.max(0, Number(seconds) || 0);
      if (sec <= 0) return { stunned: false, interrupted: false };
      this.player.applyStun?.(sec);
      const stunned = (this.player.stunRemaining || 0) > 0;
      if (!stunned) return { stunned: false, interrupted: false };
      const interrupted = this.interruptPlayerSkills("stun");
      if (interrupted && !options.silentToast) {
        this.showToast?.("技能被眩晕打断！", 1500);
      }
      return { stunned: true, interrupted };
    }

    attackMob(clickedMob, tx, ty, pointerWorld, now = performance.now()) {
      if (!clickedMob || clickedMob.dying) return false;
      const weaponCheck = this.canUseWeaponAction?.("weapon");
      if (weaponCheck && !weaponCheck.ok) {
        this.notifyWeaponBlocked?.(weaponCheck);
        return false;
      }
      const held = this.getHeldEquipment();
      const fixedFeature = Wilds.featureBlocksMovement(this.world.featureAt(tx, ty));
      if (worldActionFor(held?.item) === "bow" && !fixedFeature) {
        const aim = (Number.isFinite(clickedMob.x) && Number.isFinite(clickedMob.y))
          ? { x: clickedMob.x, y: clickedMob.y }
          : pointerWorld;
        this.performHeldClick(tx, ty, aim);
        return true;
      }
      if (now < this.nextAttackAt) return false;
      this.nextAttackAt = now + 360;
      this.lastMeleeSwingAt = now;
      if (held?.item.id === "charge_hammer") {
        this.audio?.cue?.("hammerSwing", this.player);
        if (!clickedMob.portalFrozen) this.audio?.cue?.("hammerImpact", clickedMob);
        this.spawnDesertVfx?.("hammer_swing", clickedMob.x, clickedMob.y, {
          fromX: this.player.x,
          fromY: this.player.y,
        });
      } else {
        if (held?.item.toolType === "sword") {
          this.audio?.cue?.("swing");
          this.spawnDesertVfx?.("sword_arc", clickedMob.x, clickedMob.y, {
            fromX: this.player.x,
            fromY: this.player.y,
            itemId: held.item.id,
          });
        }
        if (!clickedMob.portalFrozen) this.audio?.cue?.("strike", clickedMob);
      }
      this.damageMob(clickedMob, this.player.attackDamage);
      if (clickedMob.type === "pufferfish" && !clickedMob.portalFrozen) {
        clickedMob.puffed = true;
        clickedMob.puffedUntil = now + 4000;
        this.audio?.cue?.("cactusPrick", this.player);
        this.spawnDesertVfx?.("cactus_prick", this.player.x, this.player.y);
        this.damagePlayer(5, { name: "河豚尖刺", type: "pufferfish", skill: "thorns" });
      }
      if (held && held.item.attackBonus > 0) {
        this.consumeToolDurability({ area: held.area, index: held.index, itemId: held.stack.itemId });
      }
      this.hideItemDetails();
      return true;
    }

    updateTamedMobPress(now = performance.now()) {
      const press = this.tamedMobPress;
      if (!press) return;
      if (!this.canUseWorldInput()) {
        this.tamedMobPress = null;
        return;
      }
      const mob = this.mobs?.find((m) => m.id === press.mobId && !m.dying && m.health > 0);
      if (!mob) {
        this.tamedMobPress = null;
        return;
      }
      if (now - press.startedAt >= press.threshold) {
        const weaponCheck = this.canUseWeaponAction?.("weapon");
        if (weaponCheck && !weaponCheck.ok) {
          this.notifyWeaponBlocked?.(weaponCheck);
          this.tamedMobPress = null;
          return;
        }
        press.attacked = true;
        this.attackMob(
          mob,
          Math.floor(mob.x / CONFIG.TILE_SIZE),
          Math.floor(mob.y / CONFIG.TILE_SIZE),
          { x: mob.x, y: mob.y },
          now
        );
      }
    }

    startMiningPress(target) {
      if (target.locked) this.audio?.cue?.("deflect", target);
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
      const weaponCheck = this.canUseWeaponAction?.("weapon");
      if (weaponCheck && !weaponCheck.ok) {
        this.notifyWeaponBlocked?.(weaponCheck);
        return false;
      }
      const now = performance.now();
      if (now < this.nextAttackAt) return;
      this.nextAttackAt = now + 360;
      this.lastRangedShotAt = now;
      const count = held.item.volleySize ?? 1;
      const projectileType = held.item.projectileType || "arrow";
      const dx = target.x - this.player.x, dy = target.y - this.player.y;
      const length = Math.hypot(dx, dy);
      if (!length) return;
      this.audio?.cue?.(projectileType === "venom_bolt" ? "venomShot" : count > 1 ? "volley" : "bow");
      if (projectileType === "venom_bolt") {
        this.spawnDesertVfx?.("venom_muzzle", this.player.x + (dx / length) * 10, this.player.y + (dy / length) * 10, {
          angle: Math.atan2(dy, dx),
        });
      }
      for (let i = 0; i < count; i++) {
        const offset = (i - (count - 1) / 2) * CONFIG.TILE_SIZE * 0.25;
        const ox = -dy / length * offset, oy = dx / length * offset;
        this.spawnProjectile(projectileType, "player", this.player.x + ox, this.player.y + oy,
          target.x + ox, target.y + oy, held.item.attackDamage || 40, 280, 12 * CONFIG.TILE_SIZE);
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
      const groundClick = this.groundClickCandidate;
      const tamedPress = this.tamedMobPress;
      const wasObjectPress = Boolean(
        this.mining &&
        this.mining.kind === "placed" &&
        this.mining.progress < 1
      );

      this.cancelMining();
      if (tamedPress && !tamedPress.attacked && !this.paused && !this.isDead) {
        const mob = this.mobs?.find((m) => m.id === tamedPress.mobId && !m.dying && m.health > 0);
        if (mob) {
          const now = performance.now();
          if (now - tamedPress.startedAt < tamedPress.threshold) {
            this.handleCreatureInteractClick?.(mob);
          } else {
            this.attackMob(
              mob,
              Math.floor(mob.x / CONFIG.TILE_SIZE),
              Math.floor(mob.y / CONFIG.TILE_SIZE),
              { x: mob.x, y: mob.y },
              now
            );
          }
        }
      }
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
        this.performHeldClick(groundClick.tx, groundClick.ty, groundClick.point);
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
      this.tamedMobPress = null;
    }

    refreshPointerTile() {
      if (!this.pointerInside || !this.canUseWorldInput()) return;
      const tile = this.getPointerTileAt(this.pointerClientX, this.pointerClientY);
      this.pointerTile = tile;

      if (!tile) {
        this.cancelMining();
        return;
      }

      if ((this.mining || this.groundClickCandidate) &&
          ((this.mining || this.groundClickCandidate).tx !== tile.tx ||
           (this.mining || this.groundClickCandidate).ty !== tile.ty)) {
        this.cancelMining();
      }
    }

    updatePointerTarget() {
      if (!this.pointerInside || !this.pointerTile || !this.canUseWorldInput() ||
          !this.isWorldTileVisible(this.pointerTile.tx, this.pointerTile.ty)) {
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

      if (target.locked || press.locked) { press.progress = 0; return; }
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
      this.mapTerrainVersion = (this.mapTerrainVersion || 0) + 1;
    }

    finishObjectMining(mining) {
      const object = this.placedObjectAt(mining.tx, mining.ty);
      if (!object || object.indestructible) return;
      if (Wilds.Buildings.isBlocking(object)) {
        const torches = new Set((object.tiles || [object]).flatMap(tile => this.objectsAt(tile.tx, tile.ty).filter(o => o.type === "torch")));
        for (const torch of torches) {
          this.detachPlacedObject(torch);
          this.spawnDrop(torch.itemId, 1, torch.tx, torch.ty);
        }
      }
      this.audio?.field?.fixture(object, object, "Break");
      this.detachPlacedObject(object);
      if (object.type === "storage_chest" && object.storage) {
        for (const stack of object.storage) {
          if (stack) this.spawnDrop(stack.itemId, stack.count, mining.tx, mining.ty, stack.durability, stack.skillReadyAt);
        }
      }
      if (object.type !== "monster_cage") this.spawnDrop(object.itemId, 1, mining.tx, mining.ty);
      this.drawMinimap();
      if (this.mapOpen) this.drawBigMap();
    }

    consumeToolDurability(tool, amount = 1) {
      if (!tool || this.isCreative()) return;

      const stack = this.inventory.getSlot(tool.area, tool.index);
      if (!stack || stack.itemId !== tool.itemId) return;

      const item = this.inventory.itemDefinition(stack.itemId);
      if (!item || item.kind !== "equipment" || item.unbreakable) return;

      const maximum = item.maxDurability || 1;
      const current = Number.isFinite(stack.durability) ? stack.durability : maximum;
      const next = Math.max(0, current - amount);

      const warning = Math.max(1, Math.floor(maximum * 0.1));
      if (next > 0 && current > warning && next <= warning) this.audio?.cue?.("crack");
      if (next <= 0) {
        this.audio?.cue?.("broken");
        this.inventory.removeSlot(tool.area, tool.index);
        if (tool.area === "equipment") {
          for (const area of ["backpack", "equipment"]) {
            const slots = this.inventory.getSlots(area);
            const replacement = slots.findIndex(s => s?.itemId === tool.itemId && (s.durability ?? maximum) > 0);
            if (replacement < 0) continue;
            this.inventory.setSlot("equipment", tool.index, slots[replacement]);
            this.audio?.cue?.("replace");
            this.inventory.removeSlot(area, replacement);
            break;
          }
        }
      } else {
        stack.durability = next;
      }

      this.renderInventory();
      this.syncHeldStats();
    }

    finishMining(target, silent = false) {
      const { kind, tx, ty } = target;
      if (kind === CROP_MINING) {
        this.harvestCrop(tx, ty);
        return;
      }
      const rule = MINING_RULES[kind];
      if (!rule || (rule.once && this.world.isDug(tx, ty))) return;
      if (rule.feature != null) {
        this.world.removeFeatureAt(tx, ty);
        this.mapTerrainVersion = (this.mapTerrainVersion || 0) + 1;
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
      if (!silent) this.audio?.[rule.sound]?.(target);
      if (["diamond", "malachite", "platinum", "calcium"].includes(kind)) this.audio?.cue?.("rare", target);
      if (rule.harvestDamage > 0 && !this.isCreative?.() && !this.isDead && this.player) {
        this.player.takeDamage(rule.harvestDamage, rule.harvestDamageCause || { type: kind });
        this.audio?.cue?.("cactusPrick", this.player);
        this.audio?.playPlayerHurt?.();
        this.spawnDesertVfx?.("cactus_prick", this.player.x, this.player.y + 4);
        this.showToast("挖掘沙漠芦荟被尖刺划伤！生命 -" + rule.harvestDamage, 1800);
        if (this.player.health <= 0) this.die();
      }
    }

    spawnHallucinationPhantom() {
      const types = ["zombie", "spider", "enderman", "savage_archer", "nailong", "creeper"];
      const type = types[Math.floor(Math.random() * types.length)];
      const angle = Math.random() * Math.PI * 2;
      const dist = (6.5 + Math.random() * 4) * CONFIG.TILE_SIZE;
      const px = this.player.x + Math.cos(angle) * dist;
      const py = this.player.y + Math.sin(angle) * dist;
      const id = -(++this.phantomSequence || 1);
      return {
        id,
        type,
        phantom: true,
        monster: false,
        aquatic: false,
        aggro: true,
        dying: false,
        moving: true,
        x: px,
        y: py,
        dirX: -Math.cos(angle),
        dirY: -Math.sin(angle),
        speed: 55 + Math.random() * 17,
        maxHealth: MOB_TYPES[type]?.maxHealth || 100,
        health: MOB_TYPES[type]?.maxHealth || 100,
        fadeTimer: 0,
        flickerPhase: Math.random() * Math.PI * 2,
      };
    }

    ensureMushroomPhantoms() {
      if (!this.player || this.isDead || this.isCreative?.()) {
        this.hallucinationPhantoms = [];
        return;
      }
      if (!Array.isArray(this.hallucinationPhantoms)) this.hallucinationPhantoms = [];
      if (!Number.isFinite(this.phantomSequence)) this.phantomSequence = 0;
      const targetCount = 5;
      while (this.hallucinationPhantoms.length < targetCount) {
        this.hallucinationPhantoms.push(this.spawnHallucinationPhantom());
      }
    }

    updateMushroomHallucination(dt) {
      if (!this.player || this.isDead || this.isCreative?.() || !(this.player.mushroomHallucinationHours > 0)) {
        if (this.hallucinationPhantoms?.length) this.hallucinationPhantoms = [];
        return;
      }
      this.ensureMushroomPhantoms();
      const next = [];
      for (const phantom of this.hallucinationPhantoms) {
        if (phantom.fadeTimer > 0) {
          phantom.fadeTimer -= dt;
          if (phantom.fadeTimer > 0) next.push(phantom);
          continue;
        }
        const dx = this.player.x - phantom.x;
        const dy = this.player.y - phantom.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 14) {
          phantom.fadeTimer = 0.35;
          next.push(phantom);
          continue;
        }
        if (dist > 14 * CONFIG.TILE_SIZE) continue;
        const inv = 1 / Math.max(1e-4, dist);
        phantom.dirX = dx * inv;
        phantom.dirY = dy * inv;
        phantom.x += phantom.dirX * phantom.speed * dt;
        phantom.y += phantom.dirY * phantom.speed * dt;
        next.push(phantom);
      }
      this.hallucinationPhantoms = next;
      this.ensureMushroomPhantoms();
    }

    dropDistance(drop) {
      const centerX = Number.isFinite(drop.x) ? drop.x : (drop.tx + 0.5) * CONFIG.TILE_SIZE;
      const centerY = Number.isFinite(drop.y) ? drop.y : (drop.ty + 0.5) * CONFIG.TILE_SIZE;
      return Math.hypot(this.player.x - centerX, this.player.y - centerY);
    }

    spawnDrop(itemId, count, tx, ty, durability, skillReadyAt, options = null) {
      if (this.world?.terrainAt?.(tx, ty) === TERRAIN.LAVA) {
        this.audio?.cue?.("melt", { tx, ty });
        return;
      }
      const now = performance.now();
      const x = (tx + 0.5) * CONFIG.TILE_SIZE;
      const y = (ty + 0.5) * CONFIG.TILE_SIZE;
      const distance = Math.hypot(this.player.x - x, this.player.y - y);

      this.drops.push({
        id: ++this.dropSequence,
        itemId,
        count,
        durability: Number.isFinite(durability) ? durability : undefined,
        skillReadyAt,
        tx,
        ty,
        x,
        y,
        attracting: false,
        pullProgress: 0,
        createdAt: now,
        expiresAt: now + CONFIG.DROP_LIFETIME_MS,
        // Deliberately thrown items wait for the player to leave range before magnetizing back.
        armed: options?.requireExit ? distance > PICKUP_RADIUS + 1e-6 : true,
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

    collectNearbyDrops(now, dt = 0) {
      if (!this.drops.length || !this.player || this.player.portalFrozen) return;

      const time = Number.isFinite(now) ? now : performance.now();
      const playerRoom = this.closedRoomAtPosition?.(this.player.x, this.player.y) || null;
      let changed = false;

      for (let i = this.drops.length - 1; i >= 0; i -= 1) {
        const drop = this.drops[i];

        if (time >= drop.expiresAt) {
          this.drops.splice(i, 1);
          continue;
        }

        if (!Number.isFinite(drop.x)) drop.x = (drop.tx + 0.5) * CONFIG.TILE_SIZE;
        if (!Number.isFinite(drop.y)) drop.y = (drop.ty + 0.5) * CONFIG.TILE_SIZE;

        const dx = this.player.x - drop.x;
        const dy = this.player.y - drop.y;
        const distance = Math.hypot(dx, dy);

        if (!drop.armed) {
          if (distance > PICKUP_RADIUS + 1e-6) {
            drop.armed = true;
          }
          drop.attracting = false;
          drop.pullProgress = 0;
          continue;
        }

        if (distance > PICKUP_RADIUS + 1e-6) {
          drop.attracting = false;
          drop.pullProgress = 0;
          continue;
        }

        if ((this.closedRoomAtPosition?.(drop.x, drop.y) || null) !== playerRoom) {
          drop.attracting = false;
          drop.pullProgress = 0;
          continue;
        }

        if (this.inventory?.canAccept && !this.inventory.canAccept(drop.itemId, drop.count)) {
          drop.attracting = false;
          drop.pullProgress = 0;
          continue;
        }

        if (dt > 0 && distance > DROP_COLLECT_RADIUS) {
          const ratio = Math.max(0, Math.min(1, 1 - distance / PICKUP_RADIUS));
          const step = (DROP_MAGNET_MIN_SPEED + ratio * DROP_MAGNET_EXTRA_SPEED) * dt;
          if (step < distance - DROP_COLLECT_RADIUS) {
            drop.x += (dx / distance) * step;
            drop.y += (dy / distance) * step;
            drop.tx = Math.floor(drop.x / CONFIG.TILE_SIZE);
            drop.ty = Math.floor(drop.y / CONFIG.TILE_SIZE);
            drop.attracting = true;
            drop.pullProgress = Math.max(0, Math.min(1, 1 - (distance - step) / PICKUP_RADIUS));
            continue;
          }
          drop.x = this.player.x;
          drop.y = this.player.y;
        }

        const item = this.inventory.itemDefinition(drop.itemId);
        let accepted = 0;
        if (item && item.kind === "equipment" && this.inventory.maxStackFor(drop.itemId) === 1) {
          accepted = this.inventory.addEquipment(drop.itemId, drop.durability, drop.skillReadyAt) ? 1 : 0;
        } else {
          accepted = this.inventory.addItem(drop.itemId, drop.count);
        }
        if (accepted <= 0) {
          drop.attracting = false;
          drop.pullProgress = 0;
          continue;
        }
        this.audio?.cue?.(drop.itemId === "ancient_gem" ? "relic" : "pickup");
        this.showToast("拾取了【" + Wilds.ITEMS[drop.itemId].name + "】", 1300);

        drop.count -= accepted;
        changed = true;

        if (drop.count <= 0) {
          this.drops.splice(i, 1);
        } else {
          drop.attracting = false;
          drop.pullProgress = 0;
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
      if (selected?.item?.skill === "portal" && this.pointerInside && !this.player.portalFrozen) {
        const point = this.getPointerWorldPosition(this.pointerClientX, this.pointerClientY);
        if (point && this.isWorldTileVisible(Math.floor(point.x / CONFIG.TILE_SIZE), Math.floor(point.y / CONFIG.TILE_SIZE))) {
          return { ...this.portalPlan(point.x, point.y), kind: "portal" };
        }
      }
      if (!this.mining && selected?.item?.skill === "hammerCharge" && !this.player.portalFrozen && !this.hammerCharge) {
        let point = null;
        if (this.pointerInside) {
          const candidate = this.getPointerWorldPosition(this.pointerClientX, this.pointerClientY);
          if (candidate && this.isWorldTileVisible(Math.floor(candidate.x / CONFIG.TILE_SIZE), Math.floor(candidate.y / CONFIG.TILE_SIZE))) {
            point = candidate;
          }
        }
        return this.hammerChargePlan?.(point, selected.stack) || null;
      }
      if (!this.mining && selected?.item?.throwable === "blg" && this.pointerInside) {
        const point = this.getPointerWorldPosition(this.pointerClientX, this.pointerClientY);
        if (point && this.isWorldTileVisible(Math.floor(point.x / CONFIG.TILE_SIZE), Math.floor(point.y / CONFIG.TILE_SIZE))) {
          return { ...this.giftPlan(point.x, point.y), kind: "gift" };
        }
      }
      if (!this.mining && this.pointerInside && this.pointerTile && selected?.item?.placeType) {
        const { tx, ty } = this.pointerTile;
        if (!this.isWorldTileVisible(tx, ty)) return null;
        const { valid, tiles } = this.placementPlan(selected.item, tx, ty);
        return {
          tx, ty, kind: "placement", valid,
          object: { tx, ty, type: selected.item.placeType, itemId: selected.item.id, id: 0, tiles, open: false },
        };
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
      const afterSecondDawn = day > 2 || (day === 2 && hours >= 6);

      if (afterSecondDawn && !(player.satietyLockHours > 0)) {
        const fullyFed = player.satiety >= player.maxSatiety - 0.0001;
        if (fullyFed && this.satietyGraceRemaining > 0) {
          this.satietyGraceRemaining = Math.max(0, this.satietyGraceRemaining - gameHoursDelta);
        } else {
          player.satiety = Math.max(0, player.satiety - gameHoursDelta * (CONFIG.SATIETY_DRAIN_PER_GAME_DAY / 24));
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

    syncWorldPrompt(door) {
      if (!this.cavePrompt) return;
      const revival = this.player.revival;
      const showDoor = Boolean(door && this.canUseWorldInput());
      if (this.cavePrompt.hidden === showDoor) this.cavePrompt.hidden = !showDoor;
      if (showDoor && door !== this.promptDoor) {
        if (door.kind === "desert_well") {
          this.caveDestination.textContent = "进入沙漠水井暗河";
        } else if (this.world.kind === "desert_well" && door.to === 0) {
          this.caveDestination.textContent = "返回地表沙漠";
        } else {
          const prefix = (door.theme || this.world.theme) === "desert" && door.to > 0 ? "沙漠" : "";
          const destination = prefix + ["地表", "一级矿洞", "二级矿洞", "三级矿洞"][door.to];
          this.caveDestination.textContent = (door.to > (this.world.depth || 0) ? "进入" : "返回") + destination;
        }
        this.promptDoor = door;
      }
      if (this.revivalSigil.hidden === Boolean(revival)) this.revivalSigil.hidden = !revival;
      if (revival) {
        const remaining = 1 - revival.progress;
        const seconds = String(Math.ceil(remaining * revival.duration / 1000));
        if (this.revivalSeconds.textContent !== seconds) this.revivalSeconds.textContent = seconds;
        this.revivalArc.style.strokeDashoffset = String(revival.progress * 100);
      }
    }

    syncHud(force) {
      const tileX = this.player.tileX;
      const tileY = this.player.tileY;
      const terrain = this.world.terrainAt(tileX, tileY);

      if (force || tileX !== this.lastTileX || tileY !== this.lastTileY) {
        this.coordReadout.textContent = (this.world.depth ? this.world.depth + "级矿洞 · " : "") + "X " + formatCoordinate(tileX) + " · Y " + formatCoordinate(tileY);
        this.lastTileX = tileX;
        this.lastTileY = tileY;
      }

      const door = this.world.entranceAt?.(tileX, tileY);
      this.syncWorldPrompt(door);
      const isDesertRock = !this.world.depth && terrain === TERRAIN.DESERT && Boolean(this.world.isDesertRockAt?.(tileX, tileY));
      const terrainTag = isDesertRock ? "desert_rock" : terrain;
      if (force || terrainTag !== this.lastTerrain || door !== this.lastDoor) {
        this.lastDoor = door;
        const meta = TERRAIN_META[terrain];
        this.terrainChip.dataset.terrain = meta.key;
        this.terrainName.textContent = isDesertRock ? "沙漠岩石" : meta.name;
        this.lastTerrain = terrainTag;
      }

      this.syncVitals(force);
      this.syncClock(force);
    }

    syncClock(force) {
      const clock = this.clock;
      const timeText = clock.formatTime();
      const dayText = "第 " + clock.day + " 天" + (this.world?.depth ? "" : " · " + ({ clear: "晴", rain: "雨", storm: "雷雨" })[this.weatherAt()]);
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
      const infiniteOxygen = !this.isCreative() && Boolean(player.infiniteOxygen);
      const oxygen = infiniteOxygen ? player.maxOxygen : Math.max(0, Math.min(player.maxOxygen, player.oxygen));
      const satiety = Math.max(0, Math.min(player.maxSatiety, player.satiety));
      const healthPercent = (health / player.maxHealth) * 100;
      const oxygenPercent = (oxygen / player.maxOxygen) * 100;
      const satietyPercent = (satiety / player.maxSatiety) * 100;

      this.healthFill.style.width = healthPercent.toFixed(2) + "%";
      this.oxygenFill.style.width = oxygenPercent.toFixed(2) + "%";
      this.satietyFill.style.width = satietyPercent.toFixed(2) + "%";
      this.healthTrack.setAttribute("aria-valuenow", String(Math.round(health)));
      this.oxygenTrack.setAttribute("aria-valuenow", infiniteOxygen ? String(player.maxOxygen) : oxygen.toFixed(1));
      this.satietyTrack.setAttribute("aria-valuenow", String(Math.round(satiety)));

      const healthText = Math.round(health) + " / " + player.maxHealth;
      const oxygenText = infiniteOxygen ? "∞" : oxygen.toFixed(1) + " / " + player.maxOxygen;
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

      if (this.foodRestriction) {
        this.foodRestriction.hidden = this.isCreative() || !(player.manureDietHours > 0);
        this.foodRestriction.textContent = "异食：仅可食粪便（剩余" + Math.ceil(player.manureDietHours || 0) + "小时）";
      }

      const invertHallucinating = !this.isCreative() && player.hallucinationRemainingHours > 0;
      const mushroomHallucinating = !this.isCreative() && player.mushroomHallucinationHours > 0;
      const hallucinating = invertHallucinating || mushroomHallucinating;
      if (this.hallucinationNotice) {
        this.hallucinationNotice.hidden = !hallucinating;
        if (hallucinating) {
          const parts = [];
          if (invertHallucinating) {
            parts.push("操作颠倒（" + Math.max(1, Math.ceil(player.hallucinationRemainingHours * 60)) + "分钟）");
          }
          if (mushroomHallucinating) {
            parts.push("蘑菇幻影追杀（" + Math.max(1, Math.ceil(player.mushroomHallucinationHours * 60)) + "分钟）");
          }
          this.hallucinationNotice.textContent = "幻觉：" + parts.join(" · ");
        }
      }
      this.viewport?.classList.toggle("is-hallucinating", hallucinating);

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

  Object.defineProperties(Game.prototype, {
    paused: {
      configurable: true,
      get() { return Boolean(this._paused); },
      set(value) {
        const next = Boolean(value);
        this._paused = next;
        if (next) {
          this.stopLoop?.();
        } else if (this.started && this.running) {
          this.lastFrameTime = 0;
          this.startLoop?.();
        }
      },
    },
    started: {
      configurable: true,
      get() { return Boolean(this._started); },
      set(value) {
        const next = Boolean(value);
        this._started = next;
        if (next && !this.paused && this.running) {
          this.startLoop?.();
        } else if (!next) {
          this.stopLoop?.();
        }
      },
    },
  });

  globalThis.Wilds = Object.assign(globalThis.Wilds || {}, {
    Game,
    _game: {
      MINING_RANGE,
      PICKUP_RADIUS,
      CAGE_LIVE_LIMIT,
      BASE_MINING_DURATION_MS,
      HAND_MINING_MULTIPLIER,
      ITEM_DETAIL_TIMEOUT_MS,
      MOB_DEATH_ANIMATION_MS,
      SOLID_FEATURE,
      CULLING_SHOTS,
      CULLING_SECONDS,
      MINIMAP_SCALE,
      MAP_SCALE,
      ORE_COLORS,
      MAP_COLORS,
      CROP_MINING,
      MINING_RULES,
      MINING_BY_FEATURE,
      MINING_BY_TERRAIN,
      HARVEST_TOOLS,
      CREATIVE_ITEM_GROUPS,
      creativeCategoryFor,
      worldActionFor,
      FARM_WORLD_ACTIONS,
      SINGLE_TILE_FOOTPRINT,
      SHORT_CLICK_MS,
      MOB_TYPES,
      MOVEMENT_CODES,
      PREVENT_SCROLL_CODES,
      SKILL_KEY_ROWS,
      SKILL_KEY_LABELS,
      FIXED_KEYS,
      GAME_PANELS,
      GAME_PANEL_NAMES,
      skillKeyLabel,
      visitNewColumns,
      formatCoordinate,
      getFastestMiningSpeed: () => fastestMiningSpeed,
    },
  });

  let booted = false;
  function boot() {
    if (globalThis.WILDS_NO_BOOT || booted) return;
    booted = true;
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

  if (document.readyState === "complete") {
    boot();
  } else {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  }
})();
