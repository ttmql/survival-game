/**
 * Comprehensive unit & simulation tests for Desert Biome mechanics:
 * - Terrain proportions (2:3:3:2), >=80x80 regions, desert lava & cactus
 * - Desert mining, masonry recipes, well subworld, altar & lit totem
 * - Scorpion, Camel (tame/heal/stay/saddle/mount/shield/no-deep-water), Creeper
 * - Sandstorm wind vector physics (stationary drift + 0.7*self + wind)
 * - 10x12 Desert Vault, Desert Lord boss fight (60/s cap, 35 melee, charge+stun), reset/revive & Charge Hammer
 */
import assert from "node:assert/strict";
import vm from "node:vm";
import { loadScripts } from "./load-game.mjs";

const noop = () => {};
const context = vm.createContext({
  console,
  performance,
  Math,
  Date,
  setTimeout,
  clearTimeout,
  window: { setTimeout, clearTimeout },
  document: {
    readyState: "loading",
    addEventListener: noop,
    body: { classList: { add: noop, remove: noop, toggle: noop } },
    getElementById: () => null,
    querySelectorAll: () => [],
  },
});

const W = loadScripts(context, [
  "config",
  "buildings",
  "time",
  "world",
  "inventory",
  "player",
  "caves",
  "summoner",
  "save",
  "renderer",
  "renderer-world",
  "renderer-entities",
  "renderer-lighting",
  "game",
  "game-farming",
  "game-map",
  "game-mobs",
  "game-desert",
  "game-skills",
  "game-ui",
  "audio",
  "soundscape",
]);

const { CONFIG, TERRAIN, FEATURE, ITEMS, RECIPES, Buildings, World, Caves, Game, SaveCodec, Renderer } = W;
const S = CONFIG.TILE_SIZE;

function makeGame(seed = 0x1a2b3c4d) {
  const g = Object.create(Game.prototype);
  const world = World.createWorld(seed);
  g.world = world;
  g.seed = seed;
  g.seedText = seed.toString(16).toUpperCase().padStart(8, "0");
  g.weatherSeed = 12345;
  g.sessionMode = "survival";
  g.gameMode = "survival";
  g.started = true;
  g.paused = false;
  g.isDead = false;
  g.sleeping = false;
  g.elapsed = 0;
  g.skillTime = 0;
  g.inventory = new W.Inventory();
  g.placedObjects = new Map();
  g.placedObjectTiles = new Map();
  g.activeRespawnSteles = new Set();
  g.placedObjectSequence = 0;
  g.drops = [];
  g.dropSequence = 0;
  g.mobs = [];
  g.mobSequence = 0;
  g.projectiles = [];
  g.explosionEffects = [];
  g.giftEffects = [];
  g.waterEffects = [];
  g.portalEffects = [];
  g.activeVolleyCasts = [];
  g.instantiatedStructures = new Set();
  g.desertVaults = new Map();
  g.mountedCamelId = null;
  g.hammerCharge = null;
  g.nextCactusDamageAt = 0;
  g.nextAttackAt = 0;
  g.mobSpawnTimer = 0;
  g.animalTarget = 10;
  g.monsterTarget = 8;
  g.clock = new W.GameClock();
  g.clock.day = 1;
  g.clock.time = 12 * 3600;
  g.explored = new Set();
  g.initFarming();
  g.summoner = new W.SummonerBracelet(g);
  g.player = new W.Player(world);
  g.player.isBlockedTile = (tx, ty) => g.isGroundBlockedForCreature(tx, ty);
  g.player.isSupportedTile = (tx, ty) => g.hasWaterSupport(tx, ty);
  g.player.isBlockedArea = (l, t, r, b) =>
    g.groundAreaBlocked(l, t, r, b) ||
    (Boolean(g.mountedCamelId) && Boolean(g.areaTouchesDeepWaterForMount?.(l, t, r, b)));
  g.player.isBlockedByMob = (x, y) => Boolean(g.stepBlockedByPlayerMobCollision?.(x, y));
  g.lastPlayerSafe = { x: g.player.x, y: g.player.y };
  g.keys = new Set();
  g.selectedSlot = { area: "equipment", index: 0 };
  g.skillKeyPreferences = new Map();
  g.skillReadyAtByItem = new Map();
  g.caves = new Caves.CaveTree(g);
  g.renderer = { setWorld() {} };
  g.deathOverlay = { hidden: true };
  g.deathHint = { hidden: false };
  g.respawnButton = { hidden: false };
  g.deathNoRespawn = { hidden: true, textContent: "" };
  g.deathNewGameBtn = { hidden: true };
  g.bagButton = { disabled: false, querySelector: () => null, setAttribute: noop };
  g.setCameraLocked = noop;
  g.updateExplored = noop;
  g.drawMinimap = noop;
  g.drawBigMap = noop;
  g.renderInventory = noop;
  g.syncHeldStats = noop;
  g.hideItemDetails = noop;
  g.syncHud = noop;
  g.showToast = (msg) => {
    g._lastToast = msg;
  };
  g.audio = null;
  g.biomeAt = null;
  return g;
}

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log("  ok  " + name);
  } catch (err) {
    failed += 1;
    console.error("FAIL  " + name);
    console.error(err.stack || err.message);
  }
}

console.log("\nWilds — Desert Biome checks\n");

test("desert splits into ~80% sand and ~20% desert rock with separate tools, drops, map colors & recipes", () => {
  const g = makeGame();
  const regions = g.world.desertRegionsInBounds(-1200, -1200, 1200, 1200).slice(0, 8);
  assert(regions.length >= 2, "expected multiple desert regions");
  // Aggregate across multiple 80x80 desert cores to avoid single-region sandstone cluster variance
  let desertTotal = 0;
  let rockTotal = 0;
  let sandTile = null;
  let rockTile = null;
  for (const region of regions) {
    for (let ty = region.cy - 40; ty < region.cy + 40; ty += 1) {
      for (let tx = region.cx - 40; tx < region.cx + 40; tx += 1) {
        if (g.world.terrainAt(tx, ty) !== TERRAIN.DESERT) continue;
        desertTotal += 1;
        const isRock = g.world.isDesertRockAt(tx, ty);
        if (isRock) {
          rockTotal += 1;
          assert.notEqual(g.world.featureAt(tx, ty), FEATURE.CACTUS, "cactus must not grow on desert rock");
          if (!rockTile && !g.world.isProtectedDesertTile(tx, ty) && g.world.featureAt(tx, ty) === FEATURE.NONE) {
            rockTile = { tx, ty };
          }
        } else if (!sandTile && !g.world.isProtectedDesertTile(tx, ty) && g.world.featureAt(tx, ty) === FEATURE.NONE) {
          sandTile = { tx, ty };
        }
      }
    }
  }
  assert(desertTotal >= 12000, "expected large desert sample, got " + desertTotal);
  const rockPct = (rockTotal / desertTotal) * 100;
  assert(rockPct >= 14 && rockPct <= 26, `expected desert rock share ~20% (14%–26%), got ${rockPct.toFixed(2)}%`);
  assert(sandTile, "expected at least one unprotected desert sand tile");
  assert(rockTile, "expected at least one unprotected desert rock tile");

  // Map colors clearly distinguish desert sand and desert rock
  const sandColor = g.mapColorAt(sandTile.tx, sandTile.ty);
  const rockColor = g.mapColorAt(rockTile.tx, rockTile.ty);
  assert.notEqual(sandColor, rockColor, "mapColorAt must distinguish desert sand and desert rock");
  assert.equal(sandColor, "#d9b562");
  assert.equal(rockColor, "#a87b33");

  // Mining desert sand requires shovel and drops only fine_sand
  g.player.x = (sandTile.tx + 0.5) * S;
  g.player.y = (sandTile.ty + 0.5) * S;
  const sandTarget = g.miningTargetAt(sandTile.tx, sandTile.ty);
  assert.equal(sandTarget?.kind, "desert_sand");
  assert.equal(W._game.MINING_RULES.desert_sand.tool, "shovel");
  g.drops = [];
  g.finishMining(sandTarget, true);
  assert(g.world.isDug(sandTile.tx, sandTile.ty));
  const sandDrops = g.drops.map((d) => d.itemId);
  assert(sandDrops.includes("fine_sand"), "desert sand must drop fine_sand");
  assert(!sandDrops.includes("desert_stone"), "desert sand must not drop desert_stone");

  // Mining desert rock requires pickaxe and drops only desert_stone
  g.player.x = (rockTile.tx + 0.5) * S;
  g.player.y = (rockTile.ty + 0.5) * S;
  const rockTarget = g.miningTargetAt(rockTile.tx, rockTile.ty);
  assert.equal(rockTarget?.kind, "desert_rock");
  assert.equal(W._game.MINING_RULES.desert_rock.tool, "pickaxe");
  g.drops = [];
  g.finishMining(rockTarget, true);
  assert(g.world.isDug(rockTile.tx, rockTile.ty));
  const rockDrops = g.drops.map((d) => d.itemId);
  assert(rockDrops.includes("desert_stone"), "desert rock must drop desert_stone");
  assert(!rockDrops.includes("fine_sand"), "desert rock must not drop fine_sand");

  for (const id of ["desert_wall", "desert_roof", "desert_floor", "desert_door"]) {
    const recipe = RECIPES.find((r) => r.output === id);
    assert(recipe, "missing recipe for " + id);
    assert(recipe.costs.desert_stone > 0, id + " recipe must require desert_stone");
    assert(Object.keys(recipe.costs).length >= 2, id + " recipe must not consist solely of desert_stone");
  }
});

test("cactus is an obstacle that hurts adjacent player and yields cactus on chop", () => {
  const g = makeGame();
  const region = g.world.desertRegionsInBounds(-200, -200, 400, 400)[0];
  let cactusTile = null;
  for (let y = region.cy - 40; y <= region.cy + 40 && !cactusTile; y += 1) {
    for (let x = region.cx - 40; x <= region.cx + 40; x += 1) {
      if (g.world.featureAt(x, y) === FEATURE.CACTUS) {
        cactusTile = { tx: x, ty: y };
        break;
      }
    }
  }
  assert(cactusTile, "expected at least one cactus in desert region");
  assert(g.isGroundBlockedForCreature(cactusTile.tx, cactusTile.ty), "cactus must block movement");

  const startHp = g.player.health;
  g.player.x = (cactusTile.tx + 1 + 0.5) * S;
  g.player.y = (cactusTile.ty + 0.5) * S;
  g.updateDesertSystems(0.1, 2000);
  assert.equal(g.player.health, startHp, "standing at adjacent tile center (not touching edge) should NOT deal damage");

  // Press right against cactus edge -> deals 5 damage
  g.player.x = (cactusTile.tx + 1) * S + 4.5;
  g.player.y = (cactusTile.ty + 0.5) * S;
  g.updateDesertSystems(0.1, 2000);
  assert.equal(g.player.health, startHp - 5, "touching cactus edge should deal 5 damage");

  // Mob touching cactus also takes 5 damage and sets cactusAvoid to walk away
  const sheep = g.spawnMob("sheep", cactusTile.tx + 1, cactusTile.ty);
  sheep.x = (cactusTile.tx + 1) * S + 5.5;
  sheep.y = (cactusTile.ty + 0.5) * S;
  const sheepStartX = sheep.x;
  g.updateDesertSystems(0.1, 3000);
  assert.equal(sheep.health, sheep.maxHealth - 5, "mob touching cactus edge takes 5 damage");
  assert(sheep.cactusAvoid && sheep.cactusAvoid.until > 3000, "mob sets cactusAvoid after being pricked");
  g.updateMobs(0.2, 3050);
  assert(sheep.x > sheepStartX, "mob actively moves away from cactus after prick");

  const chopTarget = g.miningTargetAt(cactusTile.tx, cactusTile.ty);
  assert.equal(chopTarget?.kind, "cactus");
  g.finishMining(chopTarget, true);
  assert.equal(g.world.featureAt(cactusTile.tx, cactusTile.ty), FEATURE.NONE);
  assert(g.drops.some((d) => d.itemId === "cactus"), "chopping cactus drops cactus");

  // Clean single-cactus arena for avoidance, aggro detour, and right-click-only dismount checks
  const arena = makeGame();
  arena.world = {
    depth: 0,
    findSpawn: () => ({ tx: 2, ty: 0 }),
    terrainAt: () => TERRAIN.DESERT,
    waterDepthAt: () => 0,
    featureAt: (tx, ty) => (tx === 0 && ty === 0 ? FEATURE.CACTUS : FEATURE.NONE),
    entranceAt: () => null,
  };
  arena.player = new W.Player(arena.world);
  arena.clock = { day: 1, hours: 22, lighting: { darkness: 0.9 }, phase: { key: "night" } };
  arena.canMonsterAggro = () => true;
  arena.audio = { cue() {}, playAnimalHurt() {}, playMonsterHurt() {}, playPlayerHurt() {}, update() {} };

  // Non-aggro animal & monster must never actively walk into a cactus edge
  const calmSheep = arena.spawnMob("sheep", 1, 0);
  calmSheep.x = 1.5 * S;
  calmSheep.y = 0.5 * S;
  calmSheep.aggro = false;
  for (let i = 0; i < 30; i += 1) {
    arena.moveMob(calmSheep, -1, 0, 0.05);
  }
  assert.equal(arena.findTouchingCactusTile(calmSheep.x, calmSheep.y, 5, -5, 6), null, "calm sheep stops before touching cactus");
  arena.updateDesertSystems(0.05, 4000);
  assert.equal(calmSheep.health, calmSheep.maxHealth, "calm sheep takes 0 cactus damage");

  const calmZombie = arena.spawnMob("zombie", 1, 0);
  calmZombie.x = 1.5 * S;
  calmZombie.y = 0.5 * S;
  calmZombie.aggro = false;
  for (let i = 0; i < 30; i += 1) {
    arena.moveMob(calmZombie, -1, 0, 0.05);
  }
  assert.equal(arena.findTouchingCactusTile(calmZombie.x, calmZombie.y, 5, -5, 6), null, "calm zombie stops before touching cactus");
  arena.updateDesertSystems(0.05, 4100);
  assert.equal(calmZombie.health, calmZombie.maxHealth, "calm zombie takes 0 cactus damage");

  // Aggro zombie chasing player across cactus DOES hit cactus, sets cactusDetour (not cactusAvoid), then detours around it toward player
  arena.mobs = [];
  arena.player.x = -2.5 * S;
  arena.player.y = 0.5 * S;
  const chaser = arena.spawnMob("zombie", 1, 0);
  chaser.x = 1.5 * S;
  chaser.y = 0.5 * S;
  chaser.aggro = true;
  chaser.provoked = true;
  let nowMs = 5000;
  let detoured = false;
  const startDist = Math.hypot(chaser.x - arena.player.x, chaser.y - arena.player.y);
  for (let i = 0; i < 80; i += 1) {
    nowMs += 50;
    arena.updateMobs(0.05, nowMs);
    arena.updateDesertSystems(0.05, nowMs);
    if (chaser.cactusDetour) {
      detoured = true;
      assert.equal(chaser.cactusAvoid, null, "aggro mob uses cactusDetour instead of cactusAvoid");
    }
  }
  assert(detoured, "aggro mob hit cactus while chasing player and entered detour");
  assert(chaser.health <= chaser.maxHealth - 5, "aggro mob took 5 cactus damage on first bump");
  const endDist = Math.hypot(chaser.x - arena.player.x, chaser.y - arena.player.y);
  assert(endDist < startDist - S, `aggro mob detoured around cactus closer to player (${endDist.toFixed(1)} < ${(startDist - S).toFixed(1)})`);
  assert(Math.abs(chaser.y - 0.5 * S) > 2 || chaser.x < 0, "aggro mob moved off the blocked centerline around cactus");
});

test("KeyR no longer dismounts; right-click dismounts even while holding creation_scroll", () => {
  const g = makeGame();
  g.world = { depth: 0, findSpawn: () => ({ tx: 0, ty: 0 }), terrainAt: () => TERRAIN.GRASS, waterDepthAt: () => 0, featureAt: () => FEATURE.NONE, entranceAt: () => null };
  g.player = new W.Player(g.world);
  g.audio = { cue() {}, playAnimalHurt() {}, playMonsterHurt() {} };
  const camel = g.spawnMob("camel", 0, 0);
  camel.tamed = true;
  camel.saddled = true;
  assert.equal(g.mountAnimal(camel), true);
  assert.equal(g.mountedCamelId, camel.id);

  // Hold creation_scroll to verify right-click dismounts BEFORE creation_scroll triggers
  g.inventory.setSlot("equipment", 0, { itemId: "creation_scroll", count: 1 });
  g.selectedSlot = { area: "equipment", index: 0 };
  let scrollUsed = false;
  g.useCreationScroll = () => { scrollUsed = true; };
  g.canUseWorldInput = () => true;
  const listeners = new Map();
  g.canvas = { addEventListener(type, fn) { listeners.set(type, fn); } };
  g.bindMiningEvents();
  const contextmenu = listeners.get("contextmenu");
  assert.equal(typeof contextmenu, "function");
  let prevented = false;
  contextmenu({ clientX: 10, clientY: 10, preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(g.mountedCamelId, null, "right-click dismounts mounted animal");
  assert.equal(scrollUsed, false, "right-click dismount takes priority over creation_scroll");

  // Confirm KeyR is removed from FIXED_KEYS and keydown KeyR does not dismount
  assert.equal(g.mountAnimal(camel), true);
  const keyListeners = new Map();
  const origDocAdd = context.document.addEventListener;
  const origWinAdd = context.window.addEventListener;
  context.document.addEventListener = (type, fn) => keyListeners.set("doc:" + type, fn);
  context.window.addEventListener = (type, fn) => keyListeners.set("win:" + type, fn);
  try {
    g.keys = new Set();
    g.activeGamePanel = () => null;
    g.skillBindings = new Map();
    g.newWorldBtn = { addEventListener() {}, blur() {} };
    g.respawnButton = { addEventListener() {} };
    g.deathNewGameBtn = { addEventListener() {} };
    g.bindEvents();
  } finally {
    context.document.addEventListener = origDocAdd;
    context.window.addEventListener = origWinAdd;
  }
  const keydown = keyListeners.get("doc:keydown");
  assert.equal(typeof keydown, "function");
  keydown({ code: "KeyR", repeat: false, target: null, preventDefault() {} });
  assert.equal(g.mountedCamelId, camel.id, "pressing KeyR must NOT dismount");
});

test("desert well has 2-3 wells per desert region and pure-water river chest loot", () => {
  const g = makeGame();
  const regions = g.world.desertRegionsInBounds(-1200, -1200, 1200, 1200).slice(0, 5);
  assert(regions.length >= 2, "expected multiple desert regions");
  const caveDoors = Caves.surfaceDoors(g);
  const wellCounts = [];
  for (const region of regions) {
    assert(Array.isArray(region.wells) && region.wells.length >= 2 && region.wells.length <= 3, "each desert must have 2..3 wells, got " + region.wells?.length);
    for (const w of region.wells) {
      const d = g.world.entranceAt(w.tx, w.ty);
      assert(d && d.kind === "desert_well" && d.to === 1, "desert well entrance missing");
    }
    let wells = 0;
    for (let y = region.cy - 60; y <= region.cy + 60; y += 1) {
      for (let x = region.cx - 60; x <= region.cx + 60; x += 1) {
        if (caveDoors(x, y)?.kind === "desert_well") wells += 1;
      }
    }
    assert(wells === region.wells.length, `expected exactly ${region.wells.length} wells in region ${region.id}, got ${wells}`);
    wellCounts.push(wells);
  }
  assert(wellCounts.every((c) => c === 2 || c === 3), "well counts must all be 2 or 3: " + wellCounts.join(","));
  const region = regions[0];
  assert(Caves.generateDesertWell, "expected generateDesertWell");

  const wellWorld = Caves.generateDesertWell(g.seed, 1);
  assert.equal(wellWorld.kind, "desert_well");
  assert.equal(wellWorld.noMonsters, true, "desert well river must disable monster spawning");
  const spawn = wellWorld.entrance;
  assert.equal(wellWorld.terrainAt(spawn.tx, spawn.ty), TERRAIN.OCEAN);
  assert.equal(wellWorld.waterDepthAt(spawn.tx, spawn.ty), 1, "well river must be pure shallow water");
  assert(wellWorld.wellChest, "desert well must have chest at river end");
  assert.equal(wellWorld.terrainAt(-2, 0), TERRAIN.BEDROCK, "well perimeter must be solid bedrock");
  assert.equal(wellWorld.terrainAt(5, -4), TERRAIN.BEDROCK, "well bank walls must be solid bedrock");

  // Enter the well via CaveTree to verify dismount and chest loot population
  g.player.x = (region.well.tx + 0.5) * S;
  g.player.y = (region.well.ty + 0.5) * S;
  assert.equal(g.caves.enter(), true);
  assert.equal(g.world.kind, "desert_well");
  const chestObj = [...g.placedObjects.values()].find((o) => o.type === "storage_chest");
  assert(chestObj && Array.isArray(chestObj.storage), "well chest must be instantiated");
  const frags = chestObj.storage.filter((s) => s?.itemId === "desert_core_fragment").reduce((a, b) => a + b.count, 0);
  const saddles = chestObj.storage.filter((s) => s?.itemId === "mount_saddle").reduce((a, b) => a + b.count, 0);
  const picks = chestObj.storage.filter((s) => s?.itemId === "iron_pickaxe").reduce((a, b) => a + b.count, 0);
  assert(frags >= 3 && frags <= 5, "expected 3..5 desert_core_fragment, got " + frags);
  assert.equal(saddles, 1, "expected 1 mount_saddle");
  assert.equal(picks, 1, "expected 1 iron_pickaxe");

  g.updateSpawner(2);
  assert.equal(g.mobs.filter((m) => m.monster).length, 0, "well subworld must not spawn monsters");

  // Craft desert core from 10 fragments + 3 snake_heart + 1 desert_key
  g.inventory.addItem("desert_core_fragment", 10);
  g.inventory.addItem("snake_heart", 3);
  g.inventory.addItem("desert_key", 1);
  const coreRecipe = RECIPES.find((r) => r.output === "desert_core");
  assert.equal(coreRecipe.costs.desert_core_fragment, 10);
  assert.equal(coreRecipe.costs.snake_heart, 3);
  assert.equal(coreRecipe.costs.desert_key, 1);
  assert(g.inventory.craft(coreRecipe).ok);
  assert.equal(g.inventory.countItem("desert_core"), 1);
});

test("sandstorm slows wind composition: stationary drifts, moving uses 0.7 * self + wind", () => {
  const g = makeGame();
  const region = g.world.desertRegionsInBounds(-200, -200, 400, 400)[0];
  g.player.x = (region.cx + 14 + 0.5) * S;
  g.player.y = (region.cy + 0.5) * S;
  g.weatherAt = () => "storm";
  assert(g.isSandstormAt(), "open-air desert during storm should trigger sandstorm");
  // Ensure unobstructed open desert tiles around player during vector kinematics test.
  g.player.isBlockedArea = () => false;

  const wind = g.sandstormWindVector();
  assert.equal(W._desert.SANDSTORM_WIND_RAIN, 10, "desert rain wind speed halved to 10");
  assert.equal(W._desert.SANDSTORM_WIND_STORM, 14, "desert storm wind speed halved to 14");
  assert.equal(wind.speed, 14, "storm wind vector uses halved storm speed");
  g.player.sandstormWind = wind;
  g.player.weatherSpeed = g.weatherSpeed();

  // Stationary drift
  const x0 = g.player.x;
  const y0 = g.player.y;
  g.player.update(0.5, 0, 0, false);
  assert(Math.abs((g.player.x - x0) - wind.x * 0.5) < 1e-4, "stationary player must drift with wind.x");
  assert(Math.abs((g.player.y - y0) - wind.y * 0.5) < 1e-4, "stationary player must drift with wind.y");

  // Moving vector composition: 0.7 * baseSpeed + wind
  const x1 = g.player.x;
  const y1 = g.player.y;
  g.player.update(0.5, 1, 0, false);
  const expectedDx = (CONFIG.PLAYER_SPEED * 0.7 + wind.x) * 0.5;
  const expectedDy = wind.y * 0.5;
  assert(Math.abs((g.player.x - x1) - expectedDx) < 1e-3, "moving dx must compose 0.7*self + wind");
  assert(Math.abs((g.player.y - y1) - expectedDy) < 1e-3, "moving dy must include wind");
});

test("scorpion passive until provoked, shoots 5-tile venom_sting slowing player, venom gun slows mobs", () => {
  const g = makeGame();
  const region = g.world.desertRegionsInBounds(-200, -200, 400, 400)[0];
  const baseTx = region.cx + 15;
  const baseTy = region.cy + 5;
  g.groundAreaBlocked = () => false;
  g.player.x = (baseTx + 0.5) * S;
  g.player.y = (baseTy + 0.5) * S;

  const scorp = g.spawnMob("scorpion", baseTx + 4, baseTy);
  g.updateMobs(0.05, performance.now());
  assert.equal(scorp.aggro, false, "scorpion must not initiate attack unprovoked");
  assert.equal(g.projectiles.length, 0);

  // Provoke scorpion
  g.damageMob(scorp, 5, "player");
  assert.equal(scorp.provoked, true);
  g.updateMobs(0.05, performance.now() + 2000);
  assert.equal(scorp.aggro, true);
  assert(g.projectiles.some((p) => p.type === "venom_sting" && p.sourceMobId === scorp.id), "scorpion should fire venom_sting");

  // Advance projectile into player
  for (let i = 0; i < 40 && g.projectiles.length > 0; i++) {
    g.updateProjectiles(0.05);
  }
  assert.equal(g.player.speedFactor, 0.5, "venom_sting should reduce player speed by 50%");

  // Test Scorpion Venom Gun slowing a mob
  const gunRecipe = RECIPES.find((r) => r.output === "scorpion_venom_gun");
  for (const req of ["brass", "scorpion_stinger", "carbide", "platinum", "calcium"]) {
    assert(gunRecipe.costs[req] > 0, "scorpion_venom_gun missing ingredient " + req);
  }
  g.inventory.setSlot("equipment", 0, { itemId: "scorpion_venom_gun", count: 1, durability: 80 });
  const targetMob = g.spawnMob("zombie", baseTx + 3, baseTy);
  g.shootBow(g.getSelectedStack(), { x: targetMob.x, y: targetMob.y });
  const bolt = g.projectiles.find((p) => p.type === "venom_bolt");
  assert(bolt, "expected venom_bolt");
  for (let i = 0; i < 20 && g.projectiles.includes(bolt); i++) {
    g.updateProjectiles(0.05);
  }
  assert.equal(targetMob.slowFactor, 0.5);
  assert(targetMob.slowUntil > performance.now(), "venom_bolt must apply slow to hit monster");
});

test("camel: 200HP, hump 12h satietyLock, cactus juice heal/tame, stay toggle, saddle mount 1.5x, shields rider, blocks deep water", () => {
  const g = makeGame();
  const region = g.world.desertRegionsInBounds(-200, -200, 400, 400)[0];
  const tx = region.cx + 18;
  const ty = region.cy + 10;
  g.weatherAt = () => "clear";
  g.player.x = (tx + 0.5) * S;
  g.player.y = (ty + 0.5) * S;

  // Cactus juice restores 50 HP, +30% speed, returns bottle
  g.player.health = 40;
  g.inventory.setSlot("equipment", 0, { itemId: "cactus_juice", count: 2 });
  g.eatFood("equipment", 0);
  assert.equal(g.player.health, 90);
  assert.equal(g.player.speedBoostFactor, 1.3);
  assert.equal(g.inventory.countItem("glass_bottle"), 1);

  // Camel taming & healing with cactus juice
  const camel = g.spawnMob("camel", tx + 1, ty);
  assert.equal(camel.maxHealth, 200);
  g.handleTamedCamelClick(camel); // held slot 0 has remaining cactus_juice
  assert.equal(camel.tamed, true);

  // Toggle stay vs follow
  g.selectedSlot = { area: "equipment", index: 2 };
  g.handleTamedCamelClick(camel);
  assert.equal(camel.staying, true);
  g.handleTamedCamelClick(camel);
  assert.equal(camel.staying, false);

  // Reset juice speed boost so mount speed isolates clean 1.5x
  g.player.speedBoostFactor = 1;
  g.player.speedBoostRemainingHours = 0;

  // Equip saddle and mount
  g.inventory.setSlot("equipment", 3, { itemId: "mount_saddle", count: 1 });
  g.selectedSlot = { area: "equipment", index: 3 };
  g.handleTamedCamelClick(camel);
  assert.equal(camel.saddled, true);
  assert.equal(g.mountCamel(camel), true);
  assert.equal(g.mountedCamelId, camel.id);
  g.player.isBlockedArea = (l, t, r, b) =>
    g.groundAreaBlocked(l, t, r, b) ||
    (Boolean(g.mountedCamelId) && Boolean(g.areaTouchesDeepWaterForMount?.(l, t, r, b)));
  g.player.isBlockedByMob = (x, y) => Boolean(g.stepBlockedByPlayerMobCollision?.(x, y));
  g.player.update(0.1, 1, 0, false);
  assert(Math.abs(g.player.speed - CONFIG.PLAYER_SPEED * 1.5) < 1e-4, "mounted speed must be 1.5x");

  // Attacks prioritize camel health
  const hpBefore = g.player.health;
  g.damagePlayer(45, { name: "沙匪", type: "zombie" });
  assert.equal(camel.health, 155);
  assert.equal(g.player.health, hpBefore, "player health untouched while camel absorbs");

  // Feeding tamed camel cactus_juice heals it
  g.inventory.setSlot("equipment", 0, { itemId: "cactus_juice", count: 1 });
  g.selectedSlot = { area: "equipment", index: 0 };
  g.handleTamedCamelClick(camel);
  assert.equal(camel.health, 200);

  // Mounted camel cannot enter deep water
  g.world.terrainAt = (qx, qy) => (qx === tx + 2 && qy === ty ? TERRAIN.OCEAN : TERRAIN.DESERT);
  g.world.waterDepthAt = () => 2;
  assert.equal(g.player.canOccupy((tx + 2.5) * S, (ty + 0.5) * S), false, "mounted camel blocked from deep water");

  // Eating camel_hump gives +50 satiety and 12h satietyLock
  g.player.satiety = 30;
  g.clock.day = 3;
  g.clock.time = 8 * 3600;
  g.inventory.setSlot("equipment", 4, { itemId: "camel_hump", count: 1 });
  g.eatFood("equipment", 4);
  assert.equal(g.player.satiety, 80);
  assert.equal(g.player.satietyLockHours, 12);
  g.updateSurvival(2);
  assert.equal(g.player.satiety, 80, "satiety must not drain during satietyLockHours");
});

test("creeper: explodes at 1 tile damaging terrain & player with falloff (100 -> 30), 0 drop on self-explode vs 2 sulfur + 1 coal on kill", () => {
  const g = makeGame();
  const region = g.world.desertRegionsInBounds(-200, -200, 400, 400)[0];
  const cx = region.cx + 25;
  const cy = region.cy + 10;
  g.weatherAt = () => "clear";
  g.clock.day = 1;
  g.clock.time = 22 * 3600;

  // Test non-suicide kill drop
  const cr1 = g.spawnMob("creeper", cx + 3, cy);
  g.player.x = (cx + 0.5) * S;
  g.player.y = (cy + 0.5) * S;
  g.damageMob(cr1, 50, "player");
  g.finishMobDeath(cr1);
  assert.equal(g.drops.filter((d) => d.itemId === "sulfur").reduce((s, d) => s + d.count, 0), 2);
  assert.equal(g.drops.filter((d) => d.itemId === "coal").reduce((s, d) => s + d.count, 0), 1);

  // Test self-explode within 1 tile
  g.drops = [];
  g.player.health = 100;
  g.world.terrainAt = () => TERRAIN.DESERT;
  const cr2 = g.spawnMob("creeper", cx + 1, cy);
  cr2.x = g.player.x + S * 0.5;
  cr2.y = g.player.y;
  g.detonateCreeper(cr2);
  assert.equal(g.player.health, 0, "<= 1 tile creeper blast deals 100 damage");
  g.finishMobDeath(cr2);
  assert.equal(g.drops.filter((d) => d.itemId === "sulfur" || d.itemId === "coal").length, 0, "self-explode drops nothing");
  assert(g.world.isDug(cx, cy), "creeper blast destroys tiles within radius 3");
  assert(g.world.isDug(cx + 3, cy), "creeper blast reaches radius 3");

  // Falloff check at exact 3 tiles (30 damage)
  const g2 = makeGame();
  g2.player.x = (cx + 0.5) * S;
  g2.player.y = (cy + 0.5) * S;
  g2.player.health = 100;
  const cr3 = g2.spawnMob("creeper", cx + 3, cy);
  cr3.x = g2.player.x + 3 * S;
  cr3.y = g2.player.y;
  g2.detonateCreeper(cr3);
  assert.equal(g2.player.health, 70, "3-tile distance should deal 30 explosion damage");
});

test("desert altar uniqueness & totem illumination + 16x11 horizontal desert vault boss battle, reset and revive rules", () => {
  const g = makeGame();
  const region = g.world.desertRegionsInBounds(-200, -200, 400, 400)[0];
  g.ensureDesertStructuresNear(region.cx, region.cy);

  // Only 1 totem per desert region at center + 7x7 chamfered octagonal altar (45 floors) + 4 brazier pillars
  const totems = [...g.placedObjects.values()].filter((o) => o.type === "desert_totem");
  assert.equal(totems.length, 1);
  assert.equal(totems[0].tx, region.altar.tx);
  assert.equal(totems[0].ty, region.altar.ty);
  assert.equal(totems[0].indestructible, true);
  const altarFloors = [...g.placedObjects.values()].filter((o) => o.type === "desert_floor" && o.altarStyle);
  assert.equal(altarFloors.length, 45, "7x7 chamfered octagonal altar has 45 floor tiles");
  const braziers = [...g.placedObjects.values()].filter((o) => o.type === "desert_pillar" && o.altarBrazier);
  assert.equal(braziers.length, 4, "altar has 4 corner brazier pillars");

  // Place desert_core on totem -> activated glow + room static light
  g.inventory.setSlot("equipment", 0, { itemId: "desert_core", count: 1 });
  g.selectedSlot = { area: "equipment", index: 0 };
  g.interactDesertTotem(totems[0]);
  assert.equal(totems[0].activated, true);
  assert.equal(g.getRoomIndex().hasStaticLightAt((totems[0].tx + 0.5) * S, (totems[0].ty + 0.5) * S, null), true);

  // Verify 16x11 horizontal desert vault with west door & east boss throne
  const vault = [...g.desertVaults.values()][0];
  assert(vault && vault.w === 16 && vault.h === 11 && vault.w > vault.h, "vault must be horizontal 16x11");
  assert.equal(vault.doorTx, vault.tx, "horizontal vault door sits on west wall");
  assert(vault.bossTx > vault.tx + vault.w / 2, "boss starts on east side of horizontal vault");
  const door = g.findVaultDoor(vault);
  assert(door && door.open === true && door.indestructible === true);
  const cornerWall = g.placedObjects.get(Buildings.key({ type: "desert_wall", tx: vault.tx, ty: vault.ty }));
  assert(cornerWall && cornerWall.indestructible === true);
  assert.equal(g.miningTargetAt(vault.tx, vault.ty, cornerWall), null);
  g.finishObjectMining({ tx: vault.tx, ty: vault.ty });
  assert(g.placedObjects.get(cornerWall.storageKey), "indestructible vault wall must remain intact");

  // Step inside vault -> seals door & wakes Desert Lord (1500 HP, speed 16.8 = 1.5x of 11.2)
  g.player.x = (vault.tx + 2.5) * S;
  g.player.y = (vault.ty + 2.5) * S;
  g.updateDesertSystems(0.05, performance.now());
  assert.equal(vault.state, "active");
  assert.equal(door.open, false);
  assert.equal(door.locked, true);
  const boss = g.activeDesertBoss();
  assert(boss && boss.maxHealth === 1500 && !boss.bossDormant);
  assert.equal(boss.speed, 16.8, "desert lord move speed must be 1.5x of 11.2");

  // 60 damage/sec cap
  g.damageMob(boss, 150, "player");
  assert.equal(boss.health, 1440, "excess over 60/sec must be zeroed");

  // Boss 35 melee damage & 10s charge (20 dmg + 1.5s stun)
  g.player.health = 100;
  boss.chargeCooldown = 10;
  boss.x = g.player.x + 12;
  boss.y = g.player.y;
  boss.attackAt = 0;
  g.updateDesertBoss(boss, g.player.x - boss.x, g.player.y - boss.y, 12, performance.now(), 0.05);
  assert.equal(g.player.health, 65, "boss melee attack must deal 35 damage");

  boss.chargeCooldown = 0;
  boss.x = g.player.x + 25;
  boss.y = g.player.y;
  g.updateDesertBoss(boss, g.player.x - boss.x, 0, 25, performance.now(), 0.05);
  assert(boss.charging, "boss charge starts when cooldown hits 0");
  for (let i = 0; i < 6 && boss.charging; i += 1) {
    g.updateDesertBoss(boss, g.player.x - boss.x, 0, Math.abs(g.player.x - boss.x), performance.now(), 0.05);
  }
  assert.equal(g.player.health, 45, "boss charge collision deals 20 damage");
  assert.equal(g.player.stunRemaining, 1.5, "boss charge inflicts 1.5s stun");
  g.player.stunRemaining = 0;

  // Respawn OUTSIDE vault resets vault, keeping death drops inside
  g.respawn = { tx: vault.tx - 5, ty: vault.ty - 5, viaDoor: false, node: g.caves.current };
  g.isDead = true;
  g.respawnPlayer();
  assert.equal(vault.state, "idle");
  assert.equal(door.open, true);
  assert.equal(door.locked, false);
  assert.equal(boss.health, 1500);
  assert.equal(boss.bossDormant, true);

  // Re-enter vault, revive INSIDE vault -> battle continues without reset
  g.player.x = (vault.tx + 2.5) * S;
  g.player.y = (vault.ty + 2.5) * S;
  g.updateDesertSystems(0.05, performance.now());
  g.damageMob(boss, 60, "player");
  assert.equal(boss.health, 1440);
  g.respawn = { tx: vault.tx + 2, ty: vault.ty + 2, viaDoor: false, node: g.caves.current };
  g.isDead = true;
  g.respawnPlayer();
  assert.equal(vault.state, "active", "indoor respawn must NOT reset active vault");
  assert.equal(boss.health, 1440);

  // Defeat boss -> unlocks door, remains indestructible, drops Charge Hammer
  for (let s = 1; s <= 28 && !boss.dying; s += 1) {
    boss.recentDamageLog = [];
    g.damageMob(boss, 60, "player");
  }
  assert(boss.dying || boss.health === 0);
  g.finishMobDeath(boss);
  assert.equal(vault.state, "cleared");
  assert.equal(door.open, true);
  assert.equal(door.locked, false);
  g.player.x = (door.tx + 1 + 0.5) * S;
  g.player.y = (door.ty + 0.5) * S;
  assert(g.openPlacedObject(door.tx, door.ty), "cleared vault door must allow player toggle");
  assert.equal(door.open, false);
  assert(g.drops.some((d) => d.itemId === "charge_hammer"), "boss drops charge_hammer");
  assert(g.drops.some((d) => d.itemId === "desert_key"), "boss drops desert_key");

  // Verify Charge Hammer durability 150 + dash + 20 dmg + 2s stun
  assert.equal(ITEMS.charge_hammer.maxDurability, 150, "charge hammer durability must be 150");
  assert.equal(W._desert.HAMMER_CHARGE_STUN, 2, "charge hammer stun constant must be 2s");
  g.inventory.setSlot("equipment", 0, { itemId: "charge_hammer", count: 1, durability: 150 });
  g.selectedSlot = { area: "equipment", index: 0 };
  const dummy = g.spawnMob("zombie", Math.floor(g.player.x / S) + 1, Math.floor(g.player.y / S));
  dummy.x = g.player.x + S * 1.2;
  dummy.y = g.player.y;
  const dummyHpBefore = dummy.health;
  g.player.facing = "right";
  assert.equal(g.castHammerCharge({ area: "equipment", index: 0, item: ITEMS.charge_hammer, stack: g.inventory.getSlot("equipment", 0) }), true);
  for (let i = 0; i < 10 && g.hammerCharge; i += 1) {
    g.updateHammerCharge(0.05);
  }
  assert.equal(dummy.health, dummyHpBefore - 20, "charge hammer deals 20 path damage");
  assert.equal(dummy.stunRemaining, 2, "charge hammer inflicts 2s stun");

  // Save/load round trip preserves desert vault, lit totem & items
  const record = SaveCodec.serializeGame(g, { name: "DesertTest" });
  const gLoaded = makeGame(g.seed);
  SaveCodec.restoreGame(gLoaded, record);
  const loadedTotems = [...gLoaded.placedObjects.values()].filter((o) => o.type === "desert_totem");
  assert.equal(loadedTotems[0]?.activated, true, "totem light persists across save");
  assert.equal(gLoaded.desertVaults.get(vault.id)?.state, "cleared", "vault cleared state persists across save");
});

test("sealed desert vault blocks portals, teleport, flash, charge tunneling and remote interactions", () => {
  const g = makeGame();
  const region = g.world.desertRegionsInBounds(-200, -200, 400, 400)[0];
  g.ensureDesertStructuresNear(region.cx, region.cy);
  const vault = [...g.desertVaults.values()][0];
  g.explored.add(`${vault.tx - 4},${vault.ty + 3}`);
  g.explored.add(`${vault.tx + 4},${vault.ty + 3}`);
  g.player.x = (vault.tx + 2.5) * S;
  g.player.y = (vault.ty + 3.5) * S;
  g.updateDesertSystems(0.05, performance.now());
  assert.equal(vault.state, "active");
  assert.equal(vault.trappedPlayer, true);

  // Pre-existing portal or teleport channel gets cancelled upon entering active vault
  g.portalEffects.push({ id: 99, age: 0, radius: 30, ends: [{ x: g.player.x, y: g.player.y }, { x: (vault.tx - 6) * S, y: (vault.ty + 3) * S }], selected: [] });
  g.summoner.channel = { target: { x: (vault.tx - 6) * S, y: (vault.ty + 3) * S }, itemId: "summoner_bracelet", usesCooldown: false };
  vault.state = "idle";
  g.activateDesertVault(vault);
  assert.equal(g.portalEffects.length, 0, "entering vault must cancel existing portals");
  assert.equal(g.summoner.channel, null, "entering vault must cancel existing teleport channel");

  // Portal (world + map + wall tile) blocked outside vault
  g.inventory.setSlot("equipment", 0, { itemId: "enderman_portal", count: 1, durability: 15 });
  g.inventory.setSlot("equipment", 1, { itemId: "summoner_bracelet", count: 1, durability: 25 });
  g.updateSkillBindings();
  const outX = (vault.tx - 4 + 0.5) * S;
  const outY = (vault.ty + 3 + 0.5) * S;
  const wallX = (vault.tx + 0.5) * S;
  const wallY = (vault.ty + 3 + 0.5) * S;
  const inX = (vault.tx + 4 + 0.5) * S;
  const inY = (vault.ty + 3 + 0.5) * S;
  assert.equal(g.portalPlan(outX, outY, false).valid, false, "world portal outside vault blocked");
  assert.equal(g.portalPlan(outX, outY, true).valid, false, "map portal outside vault blocked");
  assert.equal(g.portalPlan(wallX, wallY, false).valid, false, "portal centered on vault wall blocked");
  assert.equal(g.portalPlan(inX, inY, false).valid, true, "portal inside vault remains valid");

  // Summoner Teleport blocked outside vault
  g.summoner.select("teleport");
  assert.equal(g.summoner.teleportPreview({ x: outX, y: outY }, true).valid, false, "map teleport outside blocked");
  assert.equal(g.summoner.teleportPreview({ x: outX, y: outY }, false).valid, false, "world teleport outside blocked");
  assert.equal(g.summoner.startTeleport(g.summoner.equipped(), { x: outX, y: outY }, false), false);
  assert.equal(g.summoner.teleportPreview({ x: inX, y: inY }, false).valid, true, "teleport inside vault allowed");

  // Summoner Flash hits all four walls and keeps player strictly inside vault
  g.summoner.select("flash");
  const directions = [
    [outX, g.player.y],
    [(vault.tx + vault.w + 5) * S, g.player.y],
    [g.player.x, (vault.ty - 5) * S],
    [g.player.x, (vault.ty + vault.h + 5) * S],
  ];
  for (const [tx, ty] of directions) {
    assert.equal(g.summoner.flash({ x: tx, y: ty }), true);
    assert(
      g.isInsideDesertVault(vault, Math.floor(g.player.x / S), Math.floor(g.player.y / S)),
      `flash toward (${tx},${ty}) must stop against vault wall`
    );
  }

  // Charge Hammer large dt dash must NOT tunnel through vault wall
  g.inventory.setSlot("equipment", 2, { itemId: "charge_hammer", count: 1, durability: 60 });
  g.selectedSlot = { area: "equipment", index: 2 };
  g.pointerInside = true;
  g.getPointerWorldPosition = () => ({ x: outX, y: g.player.y });
  g.castHammerCharge({ area: "equipment", index: 2, item: ITEMS.charge_hammer, stack: g.inventory.getSlot("equipment", 2) });
  for (let i = 0; i < 8 && g.hammerCharge; i++) g.updateHammerCharge(0.12);
  assert(g.isInsideDesertVault(vault, Math.floor(g.player.x / S), Math.floor(g.player.y / S)), "charge hammer cannot tunnel out of vault");

  // Remote camel / chest interaction blocked across wall
  const extCamel = g.spawnMob("camel", vault.tx - 2, vault.ty + 3);
  extCamel.tamed = true;
  extCamel.saddled = true;
  assert.equal(g.mountCamel(extCamel), false, "cannot mount camel outside vault while sealed");
  const extChest = g.addPlacedObject(ITEMS.storage_chest, vault.tx - 1, vault.ty + 3, [{ tx: vault.tx - 1, ty: vault.ty + 3 }]);
  assert.equal(g.openPlacedObject(extChest.tx, extChest.ty), false, "cannot open chest outside vault while sealed");

  // Clear 1500HP boss -> seal lifts
  const boss = g.activeDesertBoss();
  for (let s = 0; s < 28 && !boss.dying; s++) {
    boss.recentDamageLog = [];
    g.damageMob(boss, 60, "player");
  }
  g.finishMobDeath(boss);
  assert.equal(g.getActiveSealedVault(), null);
  assert.equal(g.portalPlan(outX, outY, false).valid, true, "portal outside vault works again once boss defeated");
});

test("boss UI starts hidden, shows 1500/1500 when active, and player held-item rendering works in all 4 directions", () => {
  const g = makeGame();
  g.bossBarEl = { hidden: true };
  g.bossBarFillEl = { style: { width: "0%" } };
  g.bossBarNameEl = { textContent: "" };
  g.bossBarValueEl = { textContent: "" };
  g.bossBannerEl = { hidden: true };
  g.bossBannerTextEl = { textContent: "" };
  g.viewport = { classList: { toggle: (cls, flag) => { g._bossClass = flag; } } };
  g.syncBossUI();
  assert.equal(g.bossBarEl.hidden, true);
  assert.equal(g._bossClass, false);

  const region = g.world.desertRegionsInBounds(-200, -200, 400, 400)[0];
  g.ensureDesertStructuresNear(region.cx, region.cy);
  const vault = [...g.desertVaults.values()][0];
  g.player.x = (vault.tx + 2.5) * S;
  g.player.y = (vault.ty + 3.5) * S;
  g.updateDesertSystems(0.05, performance.now());
  g.syncBossUI();
  assert.equal(g.bossBarEl.hidden, false);
  assert.equal(g.bossBarValueEl.textContent, "1500 / 1500");
  assert.equal(g._bossClass, true);

  // Mock 2D context & verify held-item + desert VFX rendering with no exceptions
  const drawn = [];
  const noop2 = () => {};
  const mockCtx = {
    fillStyle: "", strokeStyle: "", lineWidth: 1, globalAlpha: 1,
    save: noop2, restore: noop2, translate: noop2, scale: noop2, rotate: noop2,
    beginPath: noop2, closePath: noop2, moveTo: noop2, lineTo: noop2,
    arc: noop2, ellipse: noop2, fill: noop2, stroke: noop2,
    fillRect(...args) { drawn.push(args); },
  };
  const r = Object.create(Renderer.prototype);
  r.ctx = mockCtx;
  r.playerScreenX = 240;
  r.playerScreenY = 150;
  r.reduceMotion = false;
  r.frameTime = 1.2;
  for (const itemId of ["charge_hammer", "scorpion_venom_gun", "diamond_sword", "desert_core", "cactus_juice"]) {
    for (const facing of ["up", "down", "left", "right"]) {
      r.heldItem = ITEMS[itemId];
      r.heldAnim = { swingProgress: 0.5, recoilProgress: 0.3, mining: false, eating: itemId === "cactus_juice" };
      r.drawPlayer({ facing, moving: true, walkPhase: 0.25, isDiving: false, isWading: false, stunRemaining: 0 });
    }
  }
  assert(drawn.length > 50, "player & held items rendered across all items and facings");
  r.drawDesertEffects(
    [{ x: 240, y: 150, radius: 60, age: 0.1, duration: 0.45 }],
    { trail: [{ x: 220, y: 150 }, { x: 240, y: 150 }] },
    [{ x: 240, y: 150, charging: true, chargeTrail: [{ x: 230, y: 150 }], dying: false }],
    g.player, 0, 0, 1.2,
    [
      { kind: "hammer_swing", x: 260, y: 150, fromX: 240, fromY: 150, age: 0.1, duration: 0.28 },
      { kind: "venom_splash", x: 255, y: 150, age: 0.1, duration: 0.36 },
      { kind: "boss_cap_shield", x: 240, y: 146, age: 0.1, duration: 0.34 },
      { kind: "boss_defeat", x: 240, y: 150, age: 0.2, duration: 0.72 },
    ]
  );
  // Check desert well, redesigned altar/vault tiles & refined mobs draw without errors
  r.buildingsAt = () => [{ type: "desert_totem", activated: true, id: 99 }];
  r.drawCaveDoor(100, 100, 1, { kind: "desert_well" });
  r.drawFloors([
    { type: "desert_floor", tx: 0, ty: 0, altarStyle: "altar_core", altarDx: 0, altarDy: 0, altarCenterTx: 0, altarCenterTy: 0 },
    { type: "desert_floor", tx: 1, ty: 0, altarStyle: "altar_path", altarDx: 1, altarDy: 0, altarCenterTx: 0, altarCenterTy: 0 },
    { type: "desert_floor", tx: 2, ty: 2, altarStyle: "altar_step", altarDx: 2, altarDy: 2, altarCenterTx: 0, altarCenterTy: 0 },
    { type: "desert_floor", tx: 3, ty: 0, floorStyle: "vault_carpet" },
    { type: "desert_floor", tx: 4, ty: 0, floorStyle: "vault_throne" },
  ], 0, 0);
  r.drawBuilding({ type: "desert_pillar", id: 10, altarBrazier: true, altarCenterTx: 0, altarCenterTy: 0 }, 100, 100, 1.2);
  r.drawBuilding({ type: "desert_totem", id: 99, activated: true }, 120, 100, 1.2);
  r.drawScorpion(100, 100, 1.2, { id: 1, dying: false, aggro: true });
  r.drawCamel(120, 100, 1.2, { id: 2, moving: true, tamed: true, saddled: true, dirX: 1 });
  r.drawCreeper(140, 100, 1.2, { id: 3, moving: true, fuseRemaining: 0.2 });
  r.drawDesertLord(160, 100, 1.2, { id: 4, charging: true, swingUntil: performance.now() + 200 });

  // Verify completely original epic boss soundtrack composition exists and differs from combat
  const bossTrack = W.MUSIC_TRACKS.includes("boss");
  assert.equal(bossTrack, true, "boss track must be registered");
  const audio = Object.create(W.AudioDirector.prototype);
  assert.equal(typeof audio.bossBrassNote, "function");
  assert.equal(typeof audio.bossRiffNote, "function");
  assert.equal(typeof audio.bossChoirNote, "function");
  assert.equal(typeof audio.timpani, "function");
  assert.equal(typeof audio.crash, "function");
});

test("cow_leather renamed to 皮革 and balance speeds updated", () => {
  assert.equal(ITEMS.cow_leather.name, "皮革");
  assert(!ITEMS.cow_leather.description.includes("牛皮革"), "description must not say 牛皮革");
  assert.equal(W._game.MOB_TYPES.camel.speed, 23);
  assert.equal(W._game.MOB_TYPES.creeper.speed, 18.9);
  assert(ITEMS.animal_bone.description.includes("驯服") && ITEMS.animal_bone.description.includes("回血"), "animal_bone description mentions taming and healing dogs");
  assert.equal(ITEMS.bone_meal.worldUse, "fertilize");
  assert.equal(ITEMS.bone_meal.edible, undefined, "bone_meal must not be edible");
});

test("wolf pack spawns 2-3, pack-aggros silently, hunts sheep only in view, and tames into loyal dog", () => {
  const g = makeGame();
  g.world = { depth: 0, findSpawn: () => ({ tx: 0, ty: 0 }), terrainAt: () => TERRAIN.GRASS, waterDepthAt: () => 0, featureAt: () => FEATURE.NONE, entranceAt: () => null };
  g.player = new W.Player(g.world);
  g.player.x = 0; g.player.y = 0;
  g.mobs = [];
  g.packSequence = 0;
  g.clock = { day: 1, hours: 22, lighting: { darkness: 0.9 }, phase: { key: "night" } };
  g.audio = { cue() {}, playAnimalHurt() {}, playMonsterHurt() {}, playPlayerHurt() {}, update() {} };

  const pack = g.spawnPackMobs("wolf", 20, 0, 3);
  assert.equal(pack.length, 3);
  assert.equal(pack[0].maxHealth, 90);
  assert.equal(W._game.MOB_TYPES.wolf.damage, 20);
  assert(pack.every(w => w.packId && w.packId === pack[0].packId));

  // Verify pack-aggro triggers entire pack with NO combat music
  g.damageMob(pack[0], 10, "player");
  assert(pack.every(w => w.provoked && w.aggro), "all packmates aggro when one wolf is attacked");
  g.combatMusicUntil = 0;
  g.updateAudio(1000);
  assert.equal(g.combatMusicUntil, 0, "wolf pack aggro must not play combat music");

  // Verify wild wolf hunts sheep ONLY when both are in view
  pack.forEach(w => { w.provoked = false; w.aggro = false; });
  pack[0].x = 500; pack[0].y = 0;
  const farSheep = g.spawnMob("sheep", 26, 0);
  farSheep.x = 520; farSheep.y = 0;
  g.updateMobs(0.1, 2000);
  assert.equal(farSheep.health, farSheep.maxHealth, "wolf outside view must not attack sheep");

  pack[0].x = 40; pack[0].y = 0;
  farSheep.x = 55; farSheep.y = 0;
  pack[0].attackAt = 0;
  g.updateMobs(0.1, 3000);
  assert.equal(farSheep.health, farSheep.maxHealth - 20, "wolf in view attacks sheep in view");

  // Verify wolf drops animal_bone + cow_leather
  const wDrop = g.spawnMob("wolf", 3, 0);
  g.damageMob(wDrop, 90, "player");
  g.finishMobDeath(wDrop);
  assert(g.drops.some(d => d.itemId === "animal_bone"));
  assert(g.drops.some(d => d.itemId === "cow_leather"));

  // Verify taming wolf with animal_bone (50% chance) into dog
  const wildWolf = g.spawnMob("wolf", 2, 0);
  g.inventory.setSlot("equipment", 0, { itemId: "animal_bone", count: 5 });
  g.selectedSlot = { area: "equipment", index: 0 };
  const origRand = context.Math.random;
  context.Math.random = () => 0.2;
  try {
    assert.equal(g.handleCreatureInteractClick(wildWolf), true);
  } finally {
    context.Math.random = origRand;
  }
  assert.equal(wildWolf.tamed, true);
  assert.equal(wildWolf.name, "狗");
  assert.equal(g.inventory.countItem("animal_bone"), 4);

  // Toggle stay / follow
  g.selectedSlot = { area: "equipment", index: 1 };
  assert.equal(g.handleCreatureInteractClick(wildWolf), true);
  assert.equal(wildWolf.staying, true);

  // Heal dog by 40 with animal_bone
  wildWolf.health = 30;
  g.selectedSlot = { area: "equipment", index: 0 };
  assert.equal(g.handleCreatureInteractClick(wildWolf), true);
  assert.equal(wildWolf.health, 70);

  // Dog stays peaceful toward sheep unless player attacks sheep
  const innocentSheep = g.spawnMob("sheep", 1, 0);
  innocentSheep.x = wildWolf.x + 15; innocentSheep.y = wildWolf.y;
  g.lastPlayerAttackTarget = null; g.lastPlayerAttacker = null;
  wildWolf.attackAt = 0;
  g.updateMobs(0.1, 4000);
  assert.equal(innocentSheep.health, innocentSheep.maxHealth, "dog ignores unattacked sheep");

  // Dog attacks monster even while staying === true
  const foe = g.spawnMob("zombie", 1, 0);
  foe.x = wildWolf.x + 15; foe.y = wildWolf.y;
  foe.aggro = true;
  wildWolf.attackAt = 0;
  g.updateMobs(0.1, 5000);
  assert.equal(foe.health, foe.maxHealth - 20, "dog defends player even when staying");

  // Dog attacks sheep after player attacks sheep
  foe.health = 0; foe.dying = true;
  innocentSheep.x = wildWolf.x + 15; innocentSheep.y = wildWolf.y;
  g.damageMob(innocentSheep, 5, "player");
  wildWolf.attackAt = 0;
  g.updateMobs(0.1, 6000);
  assert(innocentSheep.health < innocentSheep.maxHealth - 5, "dog assists player against attacked sheep");

  // Tamed dog never despawns beyond active radius
  wildWolf.x = 5000; wildWolf.y = 5000;
  g.updateMobs(0.05, 7000);
  assert(g.mobs.includes(wildWolf), "tamed dog must not despawn far away");
});

test("cow taming with saddle, stone plow auto-tilling, and acupressure mat niche & 10 DPS", () => {
  const g = makeGame();
  g.world = { depth: 0, findSpawn: () => ({ tx: 0, ty: 0 }), terrainAt: () => TERRAIN.GRASS, waterDepthAt: () => 0, featureAt: () => FEATURE.NONE, entranceAt: () => null };
  g.player = new W.Player(g.world);
  g.farm = new W.FarmPlots();
  g.mobs = [];
  g.audio = { cue() {}, playAnimalHurt() {}, playMonsterHurt() {} };

  const cow = g.spawnMob("cow", 2, 0);
  g.inventory.setSlot("equipment", 0, { itemId: "mount_saddle", count: 1 });
  g.selectedSlot = { area: "equipment", index: 0 };
  assert.equal(g.handleCreatureInteractClick(cow), true);
  assert.equal(cow.tamed, true);
  assert.equal(cow.saddled, true);
  assert.equal(cow.staying, true);

  // Tamed cow stays put when not mounted
  const cowStartX = cow.x;
  g.updateMobs(0.5, 1000);
  assert.equal(cow.x, cowStartX, "tamed cow does not wander");

  // Equip stone plow and ride across grass -> auto-tills
  g.inventory.setSlot("equipment", 0, { itemId: "stone_plow", count: 1 });
  g.selectedSlot = { area: "equipment", index: 0 };
  assert.equal(g.handleCreatureInteractClick(cow), true);
  assert.equal(cow.plowed, true);
  assert.equal(g.mountAnimal(cow), true);
  g.player.x = 5.5 * S; g.player.y = 2.5 * S;
  assert.equal(g.applyCowPlowAtPlayer(), true);
  assert.equal(g.farm.get("5,2")?.soil, true, "riding plowed cow tills grass into farmland");
  g.dismountCamel(true);

  // Acupressure mat mutually exclusive with floor, compatible with wall/torch/roof
  g.player.x = 0.5 * S; g.player.y = 0.5 * S;
  const matItem = ITEMS.acupressure_mat;
  assert(W.RECIPES.find(r => r.output === "acupressure_mat")?.costs.cactus > 0);
  assert(W.RECIPES.find(r => r.output === "acupressure_mat")?.costs.iron > 0);
  assert.equal(g.placementPlan(matItem, 1, 0).valid, true);
  g.addPlacedObject(matItem, 1, 0, [{ tx: 1, ty: 0 }]);
  assert.equal(g.placementPlan(ITEMS.wood_floor, 1, 0).valid, false, "floor blocked on acupressure mat tile");
  assert.equal(g.placementPlan(ITEMS.desert_floor, 1, 0).valid, false, "desert floor blocked on acupressure mat tile");
  assert.equal(g.placementPlan(ITEMS.torch, 1, 0).valid, true, "torch allowed on acupressure mat tile");
  assert.equal(g.placementPlan(ITEMS.roof, 1, 0).valid, true, "roof allowed on acupressure mat tile");
  assert.equal(g.placementPlan(ITEMS.wall, 1, 0).valid, true, "wall allowed on acupressure mat tile");

  // 10 DPS to player & mobs
  g.player.x = 1.5 * S; g.player.y = 0.5 * S;
  g.player.health = 100;
  const zombie = g.spawnMob("zombie", 1, 0);
  zombie.x = 1.5 * S; zombie.y = 0.5 * S;
  g.updateAcupressureMats(1, 2000);
  assert.equal(g.player.health, 90, "acupressure mat deals 10 DPS to player");
  assert.equal(zombie.health, zombie.maxHealth - 10, "acupressure mat deals 10 DPS to mobs");
});

test("ostrich mount, hyena pack, illusion necklace disguise & creeper weight 6", () => {
  const g = makeGame();
  g.world = { depth: 0, findSpawn: () => ({ tx: 0, ty: 0 }), terrainAt: () => TERRAIN.DESERT, waterDepthAt: () => 0, featureAt: () => FEATURE.NONE, entranceAt: () => null };
  g.player = new W.Player(g.world);
  g.mobs = [];
  g.packSequence = 0;
  g.clock = { day: 1, hours: 22, lighting: { darkness: 0.9 }, phase: { key: "night" } };
  g.audio = { cue() {}, playAnimalHurt() {}, playMonsterHurt() {}, playPlayerHurt() {}, update() {} };

  // Ostrich fast speed, low HP, cactus juice taming + saddle mount
  const ostrich = g.spawnMob("ostrich", 2, 0);
  assert.equal(ostrich.maxHealth, 60);
  assert.equal(ostrich.speed, 72);
  g.inventory.setSlot("equipment", 0, { itemId: "cactus_juice", count: 1 });
  g.selectedSlot = { area: "equipment", index: 0 };
  assert.equal(g.handleCreatureInteractClick(ostrich), true);
  assert.equal(ostrich.tamed, true);
  g.inventory.setSlot("equipment", 0, { itemId: "mount_saddle", count: 1 });
  g.selectedSlot = { area: "equipment", index: 0 };
  assert.equal(g.handleCreatureInteractClick(ostrich), true);
  assert.equal(g.mountAnimal(ostrich), true);
  assert(g.player.mountSpeedFactor > 1.5, "ostrich faster than camel");
  g.dismountCamel(true);

  // Raw ostrich leg smelts into cooked_ostrich_leg
  assert.equal(ITEMS.raw_ostrich_leg.smeltsTo, "cooked_ostrich_leg");

  // Hyena pack spawns 3-5, silent pack-aggro, drops bone & hyena_fang
  const hyenas = g.spawnPackMobs("hyena", 10, 0, 4);
  assert.equal(hyenas.length, 4);
  assert.equal(hyenas[0].maxHealth, 70);
  assert.equal(W._game.MOB_TYPES.hyena.damage, 25);
  g.damageMob(hyenas[0], 10, "player");
  assert(hyenas.every(h => h.provoked && h.aggro));
  g.combatMusicUntil = 0;
  g.updateAudio(1000);
  assert.equal(g.combatMusicUntil, 0, "hyena aggro must not play combat music");
  g.damageMob(hyenas[0], 70, "player");
  g.finishMobDeath(hyenas[0]);
  assert(g.drops.some(d => d.itemId === "hyena_fang"));
  assert(g.drops.some(d => d.itemId === "animal_bone"));

  // Illusion necklace recipe, 1500s durability, disguise prevents aggro except close savage_archer
  const recipe = W.RECIPES.find(r => r.output === "illusion_necklace");
  assert.equal(recipe?.costs.hyena_fang, 5);
  assert.equal(ITEMS.illusion_necklace.maxDurability, 1500);
  g.inventory.accessories[0] = { itemId: "illusion_necklace", count: 1, durability: 1500 };
  g.playerDisguise = "sheep";
  g.player.x = 0; g.player.y = 0;
  g.canMonsterAggro = () => true;

  const zombie = g.spawnMob("zombie", 2, 0);
  zombie.x = 40; zombie.y = 0;
  g.updateMobs(0.1, 2000);
  assert.equal(zombie.aggro, false, "disguised player does not draw zombie aggro");

  const archer = g.spawnMob("savage_archer", 3, 0);
  archer.x = 70; archer.y = 0; // 3.5 tiles <= 4.5
  archer.attackAt = 0;
  g.updateMobs(0.1, 3000);
  assert.equal(archer.aggro, true, "close savage_archer sees through disguise and attacks");
  assert(g.projectiles.length > 0, "close savage_archer fires arrow at disguised player");

  // Save/load preserves packId, plowed, dog name & playerDisguise
  const cow = g.spawnMob("cow", 4, 0);
  cow.tamed = true; cow.saddled = true; cow.plowed = true;
  const dog = g.spawnMob("wolf", 5, 0);
  dog.tamed = true; dog.name = "狗";
  const record = SaveCodec.serializeGame(g, { name: "PackTest" });
  const gLoaded = makeGame(g.seed);
  SaveCodec.restoreGame(gLoaded, record);
  assert.equal(gLoaded.playerDisguise, "sheep");
  assert.equal(gLoaded.mobs.find(m => m.type === "cow")?.plowed, true);
  assert.equal(gLoaded.mobs.find(m => m.type === "wolf" && m.tamed)?.name, "狗");
  assert(gLoaded.mobs.some(m => m.type === "hyena" && m.packId));

  // Verify creeper exact weight 6 in desert rollMonsterType
  g.lucianSpawnNights = new Set([g.lucianNightKey()]);
  const origRand = context.Math.random;
  let creeperCount = 0;
  try {
    const total = 10 + 8 + 5 + 4 + 4 + 6; // 37 without lucian
    for (let i = 0; i < total; i += 1) {
      context.Math.random = () => (i + 0.5) / total;
      if (g.rollMonsterType({ allowEnderman: true, allowCreeper: true }) === "creeper") creeperCount += 1;
    }
  } finally {
    context.Math.random = origRand;
  }
  assert.equal(creeperCount, 6, "creeper weight in desert must be exactly 6");

  // Verify stun stars & new mob renderers run without exceptions
  const noop2 = () => {};
  const mockCtx = {
    fillStyle: "", strokeStyle: "", lineWidth: 1, globalAlpha: 1,
    save: noop2, restore: noop2, translate: noop2, scale: noop2, rotate: noop2,
    beginPath: noop2, closePath: noop2, moveTo: noop2, lineTo: noop2,
    arc: noop2, ellipse: noop2, fill: noop2, stroke: noop2, fillRect: noop2,
  };
  const r = Object.create(Renderer.prototype);
  r.ctx = mockCtx; r.playerScreenX = 240; r.playerScreenY = 150; r.reduceMotion = false; r.frameTime = 1.0;
  r.drawStunStars(100, 100, 1.0);
  r.drawFloors([{ type: "acupressure_mat", tx: 0, ty: 0 }], 0, 0);
  r.drawCow(80, 80, { saddled: true, plowed: true });
  r.drawWolf(100, 80, 1.0, { id: 1, tamed: true, aggro: false });
  r.drawOstrich(120, 80, 1.0, { id: 2, saddled: true });
  r.drawHyena(140, 80, 1.0, { id: 3, aggro: true });
  r.playerDisguise = "ostrich";
  r.drawPlayer({ facing: "left", moving: true, walkPhase: 0.3, isDiving: false, isWading: false, stunRemaining: 1 });
});

test("charge hammer previews expected damage capsule, wall stop and locked targets", () => {
  const g = makeGame();
  g.world = {
    depth: 0,
    findSpawn: () => ({ tx: 0, ty: 0 }),
    terrainAt: () => TERRAIN.GRASS,
    waterDepthAt: () => 0,
    featureAt: () => FEATURE.NONE,
    entranceAt: () => null,
  };
  g.player = new W.Player(g.world);
  g.player.isBlockedTile = (tx, ty) => g.isGroundBlockedForCreature(tx, ty);
  g.player.isBlockedArea = (l, t, r, b) => g.groundAreaBlocked(l, t, r, b);
  g.player.x = 0.5 * S;
  g.player.y = 0.5 * S;
  g.player.facing = "right";
  g.canUseWorldInput = () => true;
  g.pointerInside = true;
  g.isWorldTileVisible = () => true;
  g.getPointerWorldPosition = () => ({ x: 100, y: 0.5 * S });
  g.inventory.setSlot("equipment", 0, { itemId: "charge_hammer", count: 1, durability: 150 });
  g.selectedSlot = { area: "equipment", index: 0 };
  g.skillCooldownRemaining = () => 0;

  // Target in charge corridor vs far target outside corridor
  const inLine = g.spawnMob("zombie", 3, 0);
  inLine.x = 3.5 * S;
  inLine.y = 0.5 * S;
  const farMob = g.spawnMob("zombie", 10, 5);
  farMob.x = 10.5 * S;
  farMob.y = 5.5 * S;

  const plan = g.renderTarget();
  assert.equal(plan?.kind, "hammerCharge");
  assert.equal(plan.radius, W._desert.HAMMER_CHARGE_HIT_RADIUS);
  assert.equal(plan.radius, S * 1.1);
  assert.equal(plan.hitWall, false);
  assert.equal(plan.ready, true);
  assert(plan.endX > plan.startX + 100, "charge extends full dash distance in open ground");
  assert.equal(plan.hitMobs.length, 1, "only mob inside charge capsule is locked");
  assert.equal(plan.hitMobs[0].id, inLine.id, "locked mob matches inLine target");

  // Place a blocking wall at tile (2, 0) -> preview stops cleanly at wall
  g.addPlacedObject(ITEMS.wall, 2, 0, [{ tx: 2, ty: 0 }]);
  const blockedPlan = g.renderTarget();
  assert.equal(blockedPlan.hitWall, true);
  assert(blockedPlan.endX < 2 * S, "charge preview stops before blocking wall");
  assert.equal(blockedPlan.hitMobs.length, 0, "mob behind wall is not locked");

  // Renderer draws preview cleanly without exceptions
  let strokes = 0;
  let fills = 0;
  const noop2 = () => {};
  const mockCtx = {
    fillStyle: "", strokeStyle: "", lineWidth: 1, globalAlpha: 1,
    save: noop2, restore: noop2, translate: noop2, rotate: noop2,
    beginPath: noop2, closePath: noop2, moveTo: noop2, lineTo: noop2,
    arc: noop2, setLineDash: noop2, fillRect: noop2,
    fill() { fills += 1; }, stroke() { strokes += 1; },
  };
  const r = Object.create(Renderer.prototype);
  r.ctx = mockCtx;
  r.reduceMotion = false;
  r.drawHammerChargePreview(plan, 0, 0, 1.2);
  r.drawHammerChargePreview(blockedPlan, 0, 0, 1.2);
  r.drawHammerChargePreview({ ...plan, endX: plan.startX, endY: plan.startY }, 0, 0, 1.2);
  assert(fills > 0 && strokes > 0, "hammer charge preview renders fill and stroke geometry");

  // Full invincibility while hammer charge is active
  const g2 = makeGame();
  g2.world = {
    depth: 0,
    findSpawn: () => ({ tx: 0, ty: 0 }),
    terrainAt: () => TERRAIN.GRASS,
    waterDepthAt: () => 0,
    featureAt: (tx, ty) => (tx === -1 && ty === 0 ? FEATURE.CACTUS : FEATURE.NONE),
    entranceAt: () => null,
  };
  g2.player = new W.Player(g2.world);
  g2.player.isBlockedTile = (tx, ty) => g2.isGroundBlockedForCreature(tx, ty);
  g2.player.isBlockedArea = (l, t, r, b) => g2.groundAreaBlocked(l, t, r, b);
  g2.player.x = 4.5;
  g2.player.y = 0.5 * S;
  g2.player.facing = "right";
  g2.audio = { cue() {}, playAnimalHurt() {}, playMonsterHurt() {}, playPlayerHurt() {} };
  g2.inventory.setSlot("equipment", 0, { itemId: "charge_hammer", count: 1, durability: 150 });
  g2.inventory.accessories[0] = { itemId: "jade_shield", count: 1, durability: 150 };
  g2.selectedSlot = { area: "equipment", index: 0 };
  g2.skillCooldownRemaining = () => 0;
  g2.useEquippedSkill = () => {};
  g2.addPlacedObject(ITEMS.acupressure_mat, 0, 0, [{ tx: 0, ty: 0 }]);

  assert.equal(g2.castHammerCharge({ area: "equipment", index: 0, item: ITEMS.charge_hammer, stack: g2.inventory.getSlot("equipment", 0) }), true);
  assert.equal(g2.player.hammerInvincible, true, "player becomes invincible during charge");

  // Immune to direct mob/boss damage & jade_shield durability is preserved
  g2.damagePlayer(50, { name: "沙漠领主", type: "desert_lord" });
  assert.equal(g2.player.health, 100, "immune to damagePlayer during charge");
  assert.equal(g2.inventory.accessories[0].durability, 150, "jade_shield durability not consumed during charge");

  // Immune to environmental takeDamage, stun, slow & poison
  g2.player.takeDamage(30, { type: "lava" });
  g2.player.applyStun(2);
  g2.player.applySlow(2, 0.5);
  g2.player.applyPoison(20, 2, { name: "test", id: "test" });
  assert.equal(g2.player.health, 100, "immune to takeDamage during charge");
  assert.equal(g2.player.stunRemaining, 0, "immune to stun during charge");
  assert.equal(g2.player.slowRemainingHours, 0, "immune to slow during charge");
  assert.equal(g2.player.poisonDamageRemaining, 0, "immune to poison during charge");

  // Immune to cactus edge and acupressure mat while charging
  g2.updateDesertSystems(0.1, 5000);
  g2.updateAcupressureMats(1, 5000);
  assert.equal(g2.player.health, 100, "immune to cactus and acupressure mat during charge");

  // Enemy venom_sting projectile passes straight through without slowing or damaging (vertical path avoids cactus at -1,0)
  g2.spawnProjectile("venom_sting", "monster", g2.player.x, g2.player.y - 10, g2.player.x, g2.player.y + 20, 12, 200, 100, 999);
  const stillAlive = g2.advanceProjectile(g2.projectiles[0], 0.05);
  assert.equal(stillAlive, true, "enemy projectile passes through charging player");
  assert.equal(g2.player.health, 100);
  assert.equal(g2.player.slowRemainingHours, 0);

  // Golden aura renders cleanly while charging
  r.drawDesertEffects([], g2.hammerCharge, [], g2.player, 0, 0, 1.0, []);

  // Charge completes -> invincibility ends and player can take damage normally again
  for (let i = 0; i < 20 && g2.hammerCharge; i += 1) {
    g2.updateHammerCharge(0.05);
  }
  assert.equal(g2.hammerCharge, null);
  assert.equal(g2.player.hammerInvincible, false, "invincibility clears when charge ends");
  g2.damagePlayer(10, { name: "僵尸", type: "zombie" });
  assert.equal(g2.player.health, 95, "normal damage (with jade_shield 50%) resumes after charge ends");
});

test("minimap and big map render fixtures inside explored tiles and update terrainVersion on mutation", () => {
  const g = makeGame();
  g.world = {
    depth: 0,
    findSpawn: () => ({ tx: 0, ty: 0 }),
    terrainAt: () => TERRAIN.GRASS,
    waterDepthAt: () => 0,
    featureAt: () => FEATURE.NONE,
    entranceAt: () => null,
  };
  g.player = new W.Player(g.world);
  g.explored = new W.ExploredChunks();
  g.explored.addTile(1, 0);
  g.explored.addTile(2, 0);
  g.explored.addTile(3, 0);
  g.explored.addTile(4, 0);
  g.explored.addTile(5, 0);
  g.explored.addTile(6, 0);
  g.explored.addTile(7, 0);
  // Tile (8, 0) stays unexplored (fog of war)

  const v0 = g.mapTerrainVersion || 0;
  const wallObj = g.addPlacedObject(ITEMS.wall, 1, 0, [{ tx: 1, ty: 0 }]);
  g.addPlacedObject(ITEMS.workbench, 2, 0, [{ tx: 2, ty: 0 }]);
  g.addPlacedObject(ITEMS.storage_chest, 3, 0, [{ tx: 3, ty: 0 }]);
  g.addPlacedObject(ITEMS.torch, 4, 0, [{ tx: 4, ty: 0 }]);
  g.addPlacedObject(ITEMS.acupressure_mat, 5, 0, [{ tx: 5, ty: 0 }]);
  g.addPlacedObject(ITEMS.desert_totem, 6, 0, [{ tx: 6, ty: 0 }]);
  g.addPlacedObject(ITEMS.roof, 7, 0, [{ tx: 7, ty: 0 }]);
  g.addPlacedObject(ITEMS.wall, 8, 0, [{ tx: 8, ty: 0 }]); // unexplored
  assert((g.mapTerrainVersion || 0) > v0, "adding fixtures bumps mapTerrainVersion");

  const collectColors = (fn) => {
    const colors = [];
    const ctx = {
      imageSmoothingEnabled: false,
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      fillRect() { colors.push(this.fillStyle); },
      strokeRect() { colors.push(this.strokeStyle); },
    };
    fn(ctx);
    return colors;
  };

  const miniColors = collectColors((ctx) => g.drawMinimapTerrain(ctx, 80, 40, 0, -2, 4));
  const bigColors = collectColors((ctx) => g.drawBigMapTerrain(ctx, 120, 60, 0, -2, 8));
  for (const [label, colors] of [["minimap", miniColors], ["big map", bigColors]]) {
    assert(colors.includes("#b4aea0"), `${label} renders wall`);
    assert(colors.includes("#c47e3e"), `${label} renders workbench`);
    assert(colors.includes("#9c5d27"), `${label} renders storage_chest`);
    assert(colors.includes("#ffba3b"), `${label} renders torch`);
    assert(colors.includes("#3f8f47"), `${label} renders acupressure_mat`);
    assert(colors.includes("#b88424"), `${label} renders desert_totem`);
    assert(colors.includes("rgba(110, 74, 44, 0.34)"), `${label} renders roof`);
  }

  // Verify unexplored tile (8, 0) never renders its wall on either map
  g.detachPlacedObject(wallObj);
  const vAfterRemove = g.mapTerrainVersion || 0;
  assert(vAfterRemove > v0, "detaching fixture bumps mapTerrainVersion");
  const fogMini = collectColors((ctx) => g.drawMinimapTerrain(ctx, 80, 40, 8, -2, 4));
  const fogBig = collectColors((ctx) => g.drawBigMapTerrain(ctx, 80, 40, 8, -2, 8));
  assert(!fogMini.includes("#b4aea0"), "unexplored wall hidden on minimap");
  assert(!fogBig.includes("#b4aea0"), "unexplored wall hidden on big map");

  // Verify farmland (dry, wet, mature wheat) renders on minimap/big map, respects fog, and tracks farm.version
  g.farm = new W.FarmPlots();
  const fv0 = g.farm.version;
  g.explored.addTile(1, 1);
  g.explored.addTile(2, 1);
  g.explored.addTile(3, 1);
  g.farm.set("1,1", { tx: 1, ty: 1, soil: true, wet: false, dryAge: 0 });
  const fvAfterTill = g.farm.version;
  assert(fvAfterTill > fv0, "tilling bumps farm.version");
  g.farm.set("2,1", { tx: 2, ty: 1, soil: true, wet: true, dryAge: 0 });
  const fvAfterWater = g.farm.version;
  assert(fvAfterWater > fvAfterTill, "watering bumps farm.version");
  g.farm.set("3,1", { tx: 3, ty: 1, soil: true, wet: true, dryAge: 0, crop: "wheat", growth: 3 });
  g.farm.set("9,1", { tx: 9, ty: 1, soil: true, wet: false, dryAge: 0 }); // unexplored
  const farmMini = collectColors((ctx) => g.drawMinimapTerrain(ctx, 80, 40, 0, -2, 4));
  const farmBig = collectColors((ctx) => g.drawBigMapTerrain(ctx, 120, 60, 0, -2, 8));
  for (const [label, colors] of [["minimap", farmMini], ["big map", farmBig]]) {
    assert(colors.includes("#7e5a38"), `${label} renders dry farmland`);
    assert(colors.includes("#4b3420"), `${label} renders wet farmland`);
    assert(colors.includes("#e8c654"), `${label} renders mature wheat`);
  }
  const farmFogMini = collectColors((ctx) => g.drawMinimapTerrain(ctx, 80, 40, 9, -2, 4));
  const farmFogBig = collectColors((ctx) => g.drawBigMapTerrain(ctx, 80, 40, 9, -2, 8));
  assert(!farmFogMini.includes("#7e5a38"), "unexplored farmland hidden on minimap");
  assert(!farmFogBig.includes("#7e5a38"), "unexplored farmland hidden on big map");
  const fvBeforeDel = g.farm.version;
  g.farm.delete("1,1");
  assert(g.farm.version > fvBeforeDel, "deleting farmland bumps farm.version");
});

test("animal & monster spawn rules enforce natural ground, enclosures, desert roofs & vault lighting", () => {
  const g = makeGame();
  const flatWorld = {
    depth: 0,
    terrainAt: () => TERRAIN.GRASS,
    waterDepthAt: () => 0,
    featureAt: () => FEATURE.NONE,
    entranceAt: () => null,
    isDug: () => false,
    findSpawn: () => ({ tx: 0, ty: 0 }),
    desertRegionAt: () => null,
    desertRegionsInBounds: () => [],
  };
  g.world = flatWorld;
  g.player = new W.Player(flatWorld);
  g.farm = new W.FarmPlots();
  g.clock.setTimeOfDay(12);
  g.weatherAt = () => "clear";
  g.placedObjects = new Map();
  g.placedObjectTiles = new Map();
  g.desertVaults = new Map();
  g.instantiatedStructures = new Set();

  const place = (id, tx, ty, props = {}) => {
    const item = ITEMS[id];
    const obj = g.addPlacedObject(item, tx, ty, [{ tx, ty }]);
    if (obj) Object.assign(obj, props);
    return obj;
  };
  const buildHouse = (ox, oy, w, h, wallId, doorId, roofId, floorId = null) => {
    let door = null;
    for (let y = oy; y < oy + h; y += 1) {
      for (let x = ox; x < ox + w; x += 1) {
        const edge = x === ox || x === ox + w - 1 || y === oy || y === oy + h - 1;
        if (edge) {
          if (x === ox + Math.floor(w / 2) && y === oy + h - 1) {
            door = place(doorId, x, y, { open: false });
          } else {
            place(wallId, x, y);
          }
        } else {
          if (floorId) place(floorId, x, y);
          if (roofId) place(roofId, x, y);
        }
      }
    }
    return door;
  };

  // 1. Natural grass & desert allow animals; floors, roofs & farmland disallow animals
  assert.equal(g.animalSpawnAllowed(0, 0), true, "natural grass allows animal spawn");
  g.world.terrainAt = () => TERRAIN.DESERT;
  assert.equal(g.animalSpawnAllowed(1, 0), true, "natural desert allows animal spawn");
  g.world.terrainAt = () => TERRAIN.GRASS;

  place("wood_floor", 2, 0);
  place("desert_floor", 3, 0);
  place("acupressure_mat", 4, 0);
  place("roof", 5, 0);
  place("desert_roof", 6, 0);
  g.farm.set("7,0", { tx: 7, ty: 0, soil: true, wet: false, dryAge: 0 });
  for (let tx = 2; tx <= 7; tx += 1) {
    assert.equal(g.animalSpawnAllowed(tx, 0), false, `non-natural tile (${tx},0) forbids animals`);
  }

  // 2. Player wood house (with floor), desert stone house (verifying desert_roof fix) & roofless walled enclosure
  const woodDoor = buildHouse(20, 0, 5, 4, "wall", "wood_door", "roof", "wood_floor");
  const desertDoor = buildHouse(30, 0, 5, 4, "desert_wall", "desert_door", "desert_roof", "desert_floor");
  buildHouse(40, 0, 5, 4, "wall", "wood_door", null, null); // roofless walled enclosure

  // Move player far away so houses are out of view
  g.player.x = 0;
  g.player.y = 0;

  assert.equal(g.animalSpawnAllowed(21, 1), false, "closed wood house forbids animals");
  assert.equal(g.animalSpawnAllowed(31, 1), false, "closed desert stone house forbids animals");
  assert.equal(g.animalSpawnAllowed(41, 1), false, "roofless walled enclosure forbids animals");
  assert.ok(g.getRoomIndex().at(21, 1), "wood house recognized as closed room");
  assert.ok(g.getRoomIndex().at(31, 1), "desert_roof house recognized as closed room");

  // Even when doors open, houses must not spawn animals
  woodDoor.open = true;
  desertDoor.open = true;
  g.invalidateRooms();
  assert.equal(g.animalSpawnAllowed(21, 1), false, "open wood house still forbids animals");
  assert.equal(g.animalSpawnAllowed(31, 1), false, "open desert stone house still forbids animals");

  // Close doors and verify dark enclosed rooms (both wood and desert stone) allow daytime monster spawning
  woodDoor.open = false;
  desertDoor.open = false;
  g.invalidateRooms();
  assert.equal(g.monsterSpawnAllowed(21, 1), true, "dark closed wood house allows monster spawn");
  assert.equal(g.monsterSpawnAllowed(31, 1), true, "dark closed desert stone house allows monster spawn");
  const picked = g.findMobSpawnTile(true);
  assert.ok(picked && g.getRoomIndex().at(picked.tx, picked.ty), "findMobSpawnTile selects dark enclosed room cell");

  // Lighting the desert stone house suppresses monster spawning (noteRoomFixtureChange keeps desert_roof intact)
  const roomsBeforeTorch = g.getRoomIndex();
  const desertTorch = place("torch", 31, 1);
  assert.equal(g.getRoomIndex(), roomsBeforeTorch, "torch inside desert_roof room updates light incrementally");
  assert.equal(g.monsterSpawnAllowed(31, 1), false, "lit desert stone house forbids monster spawn");
  g.detachPlacedObject(desertTorch);
  assert.equal(g.monsterSpawnAllowed(31, 1), true, "dark again after removing torch");

  // Pack spawning must not spill wolves onto floors or inside enclosures
  g.world.terrainAt = () => TERRAIN.GRASS;
  const packNearHouse = g.spawnPackMobs("wolf", 21, 1, 3);
  for (const mob of packNearHouse) {
    const mtx = Math.floor(mob.x / S);
    const mty = Math.floor(mob.y / S);
    assert.equal(g.getRoomIndex().at(mtx, mty), null, "wolf pack member must not spawn inside closed house");
    assert.equal(g.objectsAt(mtx, mty).length, 0, "wolf pack member must not spawn on house walls/floors");
  }
  const packStrictlyInside = g.spawnPackMobs("wolf", 22, 1, 3);
  // House at x=[20..24], y=[0..3]; surround outer 5x5 edge with floors so zero valid outdoor tiles remain
  for (let y = -1; y <= 3; y += 1) {
    for (let x = 20; x <= 24; x += 1) {
      if (!g.placedObjectTiles.has(`${x},${y}`)) place("wood_floor", x, y);
    }
  }
  const packBlockedCompletely = g.spawnPackMobs("wolf", 22, 1, 3);
  assert.equal(packBlockedCompletely.length, 0, "wolf pack spawns nothing when anchor and surrounding tiles are enclosed/floored");
  assert.ok(packStrictlyInside.every((mob) => !g.getRoomIndex().at(Math.floor(mob.x / S), Math.floor(mob.y / S))), "no wolf spawned inside room");
  for (let tx = 2; tx <= 6; tx += 1) {
    if (!g.placedObjectTiles.has(`${tx},1`)) place("wood_floor", tx, 1);
  }
  const packOnFloor = g.spawnPackMobs("wolf", 4, 0, 3);
  for (const mob of packOnFloor) {
    const mtx = Math.floor(mob.x / S);
    const mty = Math.floor(mob.y / S);
    assert.equal(g.objectsAt(mtx, mty).length, 0, "pack member must never spawn on placed floor/roof");
  }

  // 3. Desert vault rules: uninstantiated forbids both animals and monsters; instantiated forbids animals regardless of door;
  //    lit by default 8 torches forbids monsters; stripped of torches & closed out of view allows monsters.
  const vg = makeGame();
  vg.clock.setTimeOfDay(12);
  vg.weatherAt = () => "clear";
  const region = vg.world.desertRegionsInBounds(-200, -200, 400, 400)[0];
  const vault = region?.vaults?.[0];
  assert(vault, "expected desert vault");
  const vx = vault.tx + 4;
  const vy = vault.ty + 4;
  vg.player.x = (vault.tx + 90) * S;
  vg.player.y = (vault.ty + 90) * S;
  assert.equal(vg.animalSpawnAllowed(vx, vy), false, "uninstantiated desert vault forbids animals");
  assert.equal(vg.monsterSpawnAllowed(vx, vy), false, "uninstantiated desert vault forbids monsters");

  // Instantiate vault structures near vault center, then move player out of view
  vg.ensureDesertStructuresNear(vault.tx + 8, vault.ty + 5);
  assert(vg.instantiatedStructures.has(vault.id), "vault should instantiate");
  assert.equal(vg.animalSpawnAllowed(vx, vy), false, "open instantiated vault forbids animals");
  const vaultDoor = vg.findVaultDoor(vault);
  assert(vaultDoor, "vault door must exist");
  vaultDoor.open = false;
  vg.invalidateRooms();
  assert.equal(vg.animalSpawnAllowed(vx, vy), false, "closed instantiated vault forbids animals");
  assert.equal(vg.monsterSpawnAllowed(vx, vy), false, "vault lit by 8 torches forbids ordinary monsters");

  // Remove vault torches to simulate dark sealed vault and verify monster spawning succeeds
  const torches = [...vg.placedObjects.values()].filter((o) => o.type === "torch" && o.vaultId === vault.id);
  assert(torches.length >= 4, "expected vault torches");
  for (const t of torches) vg.detachPlacedObject(t);
  vg.invalidateRooms();
  assert.equal(vg.monsterSpawnAllowed(vx, vy), true, "dark closed vault out of view allows monster spawn");
});

test("mounted cave travel, nearest surface stele respawn, mob collisions, rattlesnake, turtle, forecaster, oxygen pack & animal weights", () => {
  const g = makeGame();
  g.world = {
    seed: 12345,
    depth: 0,
    terrainAt: () => TERRAIN.GRASS,
    waterDepthAt: () => 0,
    featureAt: () => FEATURE.NONE,
    entranceAt: () => null,
    isDug: () => false,
    findSpawn: () => ({ tx: 0, ty: 0 }),
    desertRegionAt: () => null,
    desertRegionsInBounds: () => [],
  };
  g.player = new W.Player(g.world);
  g.player.isBlockedTile = (tx, ty) => g.isGroundBlockedForCreature(tx, ty);
  g.player.isSupportedTile = (tx, ty) => g.hasWaterSupport(tx, ty);
  g.player.isBlockedArea = (l, t, r, b) => g.groundAreaBlocked(l, t, r, b);
  g.mobs = [];
  g.drops = [];
  g.audio = { cue() {}, playAnimalHurt() {}, playMonsterHurt() {}, playPlayerHurt() {}, field: { listen() {}, accessories() {} } };
  g.caves = new W.Caves.CaveTree(g);
  const caveDoor = { tx: 10, ty: 0, to: 1, kind: "cave" };
  g.world.entranceAt = (tx, ty) => (tx === caveDoor.tx && ty === caveDoor.ty ? caveDoor : null);
  g.updateExplored = () => {};
  g.syncHud = () => {};
  g.syncHeldStats = () => {};
  g.renderInventory = () => {};
  g.showToast = () => {};

  // 1. Mount follows player into cave and back to surface with no leftover copy or ID conflict
  const camel = g.spawnMob("camel", 10, 0);
  camel.tamed = true;
  camel.saddled = true;
  g.player.x = 10.5 * S;
  g.player.y = 0.5 * S;
  assert.equal(g.mountAnimal(camel), true);
  assert.equal(g.caves.enter(), true, "mounted player enters cave");
  assert.equal(g.world.depth, 1);
  assert(g.mobs.includes(camel), "mount follows player into cave");
  assert.equal(g.mountedCamelId, camel.id);
  const surfaceNode = g.caves.nodes[0];
  assert(!surfaceNode.state.mobs.includes(camel), "no mount copy left on surface");

  // 2. Cave death without local stele picks the surface stele nearest to the cave entrance
  g.activeRespawnSteles.clear();
  const farStele = { tx: 80, ty: 80, active: true };
  const nearStele = { tx: 14, ty: 2, active: true };
  surfaceNode.state.activeRespawnSteles = new Set([farStele, nearStele]);
  const chosen = g.caves.respawn();
  assert.equal(chosen.tx, nearStele.tx, "cave respawn selects nearest surface stele X");
  assert.equal(chosen.ty, nearStele.ty, "cave respawn selects nearest surface stele Y");
  assert.equal(chosen.node, surfaceNode);

  // Return to surface while mounted
  g.player.x = (g.world.entrance.tx + 0.5) * S;
  g.player.y = (g.world.entrance.ty + 0.5) * S;
  assert.equal(g.caves.enter(), true, "mounted player returns to surface");
  assert.equal(g.world.depth, 0);
  assert(g.mobs.includes(camel), "mount returns to surface with player");
  g.dismountCamel(true);

  // 3. Mob-to-mob collision separation prevents animals & monsters from overlapping
  g.mobs = [];
  const sheep = g.spawnMob("sheep", 2, 0);
  const zombie = g.spawnMob("zombie", 2, 0);
  sheep.x = 40; sheep.y = 40; sheep.lastSafeX = 40; sheep.lastSafeY = 40;
  zombie.x = 40; zombie.y = 40; zombie.lastSafeX = 40; zombie.lastSafeY = 40;
  const minSep = g.mobCollisionRadius(sheep) + g.mobCollisionRadius(zombie);
  g.resolveMobCollisions();
  assert(Math.hypot(sheep.x - zombie.x, sheep.y - zombie.y) >= minSep - 0.1, "overlapping animal and monster must separate");

  // 4. Rattlesnake: 75 HP, 45 DMG, warns stationary <= 7 tiles, leaps & bites <= 3 tiles, drops leather + snake_heart
  g.mobs = [];
  g.player.x = 10.5 * S; g.player.y = 0.5 * S; g.player.health = 100;
  const snake = g.spawnMob("rattlesnake", 5, 0); // 5.5 tiles away
  assert.equal(snake.maxHealth, 75);
  assert.equal(W._game.MOB_TYPES.rattlesnake.damage, 45);
  const sx0 = snake.x;
  g.updateMobs(0.1, 1000);
  assert.equal(snake.rattleWarning, true, "rattlesnake warns within 7 tiles");
  assert.equal(snake.aggro, false, "rattlesnake does not attack beyond 3 tiles");
  assert.equal(snake.x, sx0, "rattlesnake stays stationary while warning");

  // Move player within 3 tiles -> triggers leap & 45 damage on landing
  g.player.x = snake.x + 2.5 * S;
  g.player.y = snake.y;
  g.updateMobs(0.05, 1100);
  assert(snake.jump, "rattlesnake leaps when player approaches within 3 tiles");
  for (let i = 0; i < 10 && snake.jump; i += 1) {
    g.updateMobs(0.05, 1150 + i * 50);
  }
  assert.equal(g.player.health, 55, "rattlesnake leap bite deals 45 damage");
  g.drops = [];
  g.damageMob(snake, 100, "player");
  g.finishMobDeath(snake);
  const snakeDrops = g.drops.map((d) => d.itemId);
  assert(snakeDrops.includes("cow_leather"), "rattlesnake drops leather");
  assert(snakeDrops.includes("snake_heart"), "rattlesnake drops snake_heart");

  // 5. Turtle: 250 HP, shallow spawn, amphibious roaming on land with zero health loss,
  // shell retract 50% DR & immediate flee toward deep ocean even from land, drops shell + head (smelts to cooked)
  g.world.terrainAt = (tx) => (tx >= 20 ? TERRAIN.OCEAN : TERRAIN.GRASS);
  g.world.waterDepthAt = (tx) => (tx >= 23 ? 2 : tx >= 20 ? 1 : 0);
  g.mobs = [];
  g.player.x = 18.5 * S; g.player.y = 0.5 * S;
  const origRand = context.Math.random;
  let shallowSpot = null;
  try {
    let tick = 0;
    context.Math.random = () => {
      const seq = [0, 0.01];
      return seq[(tick++) % seq.length];
    };
    shallowSpot = g.findFactionSpawnTile("ocean", { shallowOnly: true });
  } finally {
    context.Math.random = origRand;
  }
  if (shallowSpot) {
    assert.equal(g.world.waterDepthAt(shallowSpot.tx, shallowSpot.ty), 1, "turtle shallow spawn depth must be 1");
  }
  const turtle = g.spawnMob("turtle", 21, 0);
  assert.equal(turtle.maxHealth, 250);
  assert.equal(turtle.amphibious, true, "turtle is marked amphibious");

  // Turtle walks freely on land (grass/rock/desert) without beached state or health loss
  turtle.x = 15.5 * S;
  turtle.y = 0.5 * S;
  assert.equal(g.mobCanOccupy(turtle.x, turtle.y, turtle), true, "turtle can occupy land tiles");
  for (let i = 0; i < 6; i += 1) {
    g.updateMobOxygen(turtle, 1.0);
  }
  assert.equal(turtle.beached, false, "turtle on land must never become beached");
  assert.equal(turtle.health, 250, "turtle on land must not lose health");
  const roamStartX = turtle.x;
  turtle.nextDecisionAt = performance.now() + 5000;
  turtle.dirX = -1;
  turtle.dirY = 0;
  g.updateMobs(0.5, performance.now());
  assert(turtle.x < roamStartX, "unprovoked turtle can wander onto land");
  assert.equal(turtle.beached, false, "wandering turtle on land stays unbeached");
  assert.equal(turtle.health, 250, "wandering turtle on land keeps full HP");

  // Portal landing onto land leaves turtle unbeached and unharmed
  g.inventory.setSlot("equipment", 0, { itemId: "enderman_portal", count: 1, durability: 15 });
  g.explored.add(g.tileKey(12, 0));
  turtle.x = 21.5 * S;
  turtle.y = 0.5 * S;
  turtle.portalOwner = 77;
  g.swapPortalUnits({ id: 77, ends: [{ x: 21.5 * S, y: 0.5 * S }, { x: 12.5 * S, y: 0.5 * S }], selected: [{ unit: turtle, from: 0, dx: 0, dy: 0, teleported: false, released: false }] });
  assert.equal(turtle.beached, false, "portal to land must not beach turtle");
  assert.equal(turtle.portalLandEscape, false, "amphibious turtle does not need portalLandEscape");
  g.updateMobOxygen(turtle, 2.0);
  assert.equal(turtle.health, 250, "portaled turtle on land takes zero stranding damage");

  // Hit on land: player stands between turtle and ocean (east side), turtle still sprints toward deep ocean (+x)
  turtle.x = 15.5 * S;
  turtle.y = 0.5 * S;
  g.player.x = 16.5 * S;
  g.player.y = 0.5 * S;
  g.damageMob(turtle, 20, "player");
  assert.equal(turtle.health, 230, "first hit takes full 20 damage");
  assert(turtle.shellUntil > performance.now(), "turtle retracts into shell when hit");
  g.damageMob(turtle, 40, "player");
  assert.equal(turtle.health, 210, "retracted turtle reduces incoming damage by 50% (40 -> 20)");
  const fleeLandX0 = turtle.x;
  for (let i = 0; i < 40; i += 1) {
    turtle.shellUntil = performance.now() + 8000;
    g.updateMobs(0.25, performance.now());
  }
  assert(turtle.x > fleeLandX0, "fleeing turtle on land immediately heads toward ocean (+x) even past player");
  assert(g.world.waterDepthAt(Math.floor(turtle.x / S), Math.floor(turtle.y / S)) === 2, "fleeing turtle reaches deep water");

  // Hit from west side in shallow water -> still swims toward deeper ocean (+x)
  turtle.x = 21.5 * S;
  g.player.x = 18.5 * S;
  const tx0 = turtle.x;
  g.updateMobs(0.5, performance.now());
  assert(turtle.x > tx0, "fleeing turtle swims toward deeper water (+x)");
  g.drops = [];
  turtle.shellUntil = 0;
  g.damageMob(turtle, 250, "player");
  g.finishMobDeath(turtle);
  const turtleDrops = g.drops.map((d) => d.itemId);
  assert(turtleDrops.includes("turtle_shell"), "turtle drops turtle_shell");
  assert(turtleDrops.includes("turtle_head"), "turtle drops turtle_head");
  assert(ITEMS.turtle_head.edible?.poisonChance > 0, "raw turtle_head can poison");
  assert.equal(ITEMS.turtle_head.smeltsTo, "cooked_turtle_head");
  assert.equal(ITEMS.cooked_turtle_head.edible?.poisonChance, 0);

  // Realistic revival armor SVG check
  assert(ITEMS.revival_armor.icon.includes('viewBox="0 0 32 32"'), "revival_armor uses 32x32 game-style SVG icon");
  assert.equal(ITEMS.revival_armor.passive, "revive");
  assert.equal(ITEMS.revival_armor.maxDurability, 20);

  // 6. Weather forecaster: blocking fixture, recipe 3 shell + 3 brass + 2 gold, description mentions turtle-shell divination & renders all 3 icons
  const wfRecipe = RECIPES.find((r) => r.output === "weather_forecaster");
  assert.equal(wfRecipe.costs.turtle_shell, 3);
  assert.equal(wfRecipe.costs.brass, 3);
  assert.equal(wfRecipe.costs.gold, 2);
  assert(ITEMS.weather_forecaster.description.includes("龟壳") && ITEMS.weather_forecaster.description.includes("占卜"));
  assert.equal(Buildings.isBlocking({ type: "weather_forecaster" }), true, "weather_forecaster must block movement");
  const mockCtx = {
    fillStyle: "", strokeStyle: "", lineWidth: 1, lineCap: "butt", lineJoin: "miter",
    save() {}, restore() {}, translate() {}, scale() {}, rotate() {},
    fillRect() {}, strokeRect() {}, beginPath() {}, closePath() {},
    moveTo() {}, lineTo() {}, quadraticCurveTo() {}, bezierCurveTo() {}, arc() {}, ellipse() {}, fill() {}, stroke() {}, clip() {},
  };
  const renderer = Object.create(Renderer.prototype);
  renderer.ctx = mockCtx;
  renderer.reduceMotion = false;
  for (const w of ["clear", "rain", "storm"]) {
    renderer.tomorrowWeather = w;
    renderer.drawPlacedWeatherForecaster(20, 20, 1.0, 1);
  }
  renderer.drawRattlesnake(40, 40, 1.0, { id: 1, dirX: 1, moving: true, rattleWarning: false, aggro: false, dying: false });
  renderer.drawRattlesnake(40, 40, 1.2, { id: 2, dirX: -1, moving: false, rattleWarning: true, aggro: false, dying: false });
  renderer.drawRattlesnake(40, 40, 1.4, { id: 0, type: "rattlesnake", dying: false, aggro: false });
  assert(["clear", "rain", "storm"].includes(g.tomorrowWeather()));

  // 7. Oxygen pack: recipe 2 gills + 5 carbide + 3 platinum + 5 sulfur, 600s durability, infinite oxygen in deep water until broken
  const oxRecipe = RECIPES.find((r) => r.output === "oxygen_pack");
  assert.equal(oxRecipe.costs.deep_sea_gills, 2);
  assert.equal(oxRecipe.costs.carbide, 5);
  assert.equal(oxRecipe.costs.platinum, 3);
  assert.equal(oxRecipe.costs.sulfur, 5);
  assert.equal(ITEMS.oxygen_pack.maxDurability, 600);
  g.inventory.accessories = [null, null, null, null, null];
  g.inventory.setSlot("accessories", 0, { itemId: "oxygen_pack", count: 1, durability: 600 });
  g.syncAccessories();
  assert.equal(g.player.infiniteOxygen, true);
  g.world.terrainAt = () => TERRAIN.OCEAN;
  g.world.waterDepthAt = () => 2;
  g.player.x = 25.5 * S; g.player.y = 0.5 * S; g.player.oxygen = 2;
  g.player.updateVitals(5);
  assert.equal(g.player.oxygen, g.player.maxOxygen, "oxygen_pack keeps oxygen full in deep water");
  g.updateAccessories(600);
  assert.equal(g.player.infiniteOxygen, false, "oxygen_pack breaks after 2 game days");
  g.player.updateVitals(2);
  assert.equal(g.player.oxygen, g.player.maxOxygen - 2, "oxygen drains again after oxygen_pack expires");

  // 8. Faction animal spawn weights
  const weights = W._game.FACTION_ANIMAL_WEIGHTS;
  const oceanMap = Object.fromEntries(weights.ocean);
  assert.equal(oceanMap.small_fish, 10);
  assert.equal(oceanMap.shark, 1);
  assert.equal(oceanMap.turtle, 1);
  assert.equal(oceanMap.crab, 1);
  assert.equal(oceanMap.pufferfish, 1);
  assert.equal(oceanMap.swordfish, 1);
  assert.equal(oceanMap.manta_ray, 1);
  assert.equal(oceanMap.glow_jellyfish, 1);
  assert.equal(oceanMap.anglerfish, 1);
  assert.equal(weights.ocean.length, 9);
  const lakeMap = Object.fromEntries(weights.lake);
  assert.equal(lakeMap.small_fish, 10);
  assert.equal(weights.lake.length, 7);
  assert.equal(lakeMap.manta_ray, undefined);
  assert.equal(lakeMap.glow_jellyfish, undefined);
  assert(weights.meadow.every(([, w]) => w === 1), "all meadow animal weights must be 1");
  const desertMap = Object.fromEntries(weights.desert);
  assert.equal(desertMap.scorpion, 1);
  assert.equal(desertMap.camel, 1);
  assert.equal(desertMap.ostrich, 1);
  assert.equal(desertMap.hyena, 1);
  assert.equal(desertMap.rattlesnake, 0.25, "rattlesnake weight must be 1/4 of other desert animals");
});

test("biome vegetation expansion: grass plants, mushroom phantoms, desert plants, sand planting, aloe cure & save round-trip", () => {
  const g = makeGame();
  const baseTerrain = g.world.terrainAt;
  const baseDesertRock = g.world.isDesertRockAt;
  const baseFeature = g.world.featureAt;
  const tileOverrides = new Map();
  let curTerrain = TERRAIN.GRASS;
  let curDesertRock = false;

  g.world.terrainAt = (tx, ty) => tileOverrides.has(`${tx},${ty}`) ? tileOverrides.get(`${tx},${ty}`).t : curTerrain;
  g.world.isDesertRockAt = (tx, ty) => tileOverrides.has(`${tx},${ty}`) ? Boolean(tileOverrides.get(`${tx},${ty}`).dr) : curDesertRock;
  g.world.isProtectedDesertTile = () => false;
  g.world.entranceAt = () => null;
  g.world.waterDepthAt = () => 0;
  const featOverrides = new Map();
  g.world.featureAt = (tx, ty) => {
    const k = `${tx},${ty}`;
    if (typeof g.farmTrees?.get === "function" && g.farmTrees.has(k)) return g.farmTrees.get(k);
    if (featOverrides.has(k)) return featOverrides.get(k);
    return baseFeature(tx, ty);
  };
  g.world.removeFeatureAt = (tx, ty) => {
    const k = `${tx},${ty}`;
    g.farmTrees.delete(k);
    featOverrides.set(k, FEATURE.NONE);
  };
  g.withinRange = () => true;
  g.isPositionLit = () => true;
  g.audio = { cue() {}, playChop() {}, playDig() {}, playPlayerHurt() {}, field: { update() {} }, update(s) { g._lastAudio = s; } };
  g.player.x = 0.5 * S; g.player.y = 0.5 * S;

  // 1. Grass plant mining drops
  const checkDrops = (feat, kind, mustHave) => {
    featOverrides.set("1,0", feat);
    g.drops = [];
    const target = g.miningTargetAt(1, 0);
    assert.equal(target?.kind, kind, "miningTarget kind mismatch for " + kind);
    g.finishMining(target, true);
    for (const [id, count] of mustHave) {
      const found = g.drops.filter(d => d.itemId === id).reduce((s, d) => s + d.count, 0);
      assert.equal(found, count, `${kind} should drop ${count}x ${id}, got ${found}`);
    }
  };
  checkDrops(FEATURE.TREE, "tree", [["wood", 3], ["sapling", 1]]);
  assert.equal(ITEMS.sapling.name, "橡树树苗");
  const origRandom = Math.random;
  Math.random = () => 0.2;
  checkDrops(FEATURE.BIRCH_TREE, "birch_tree", [["wood", 5], ["birch_sapling", 1]]);
  Math.random = () => 0.8;
  checkDrops(FEATURE.BIRCH_TREE, "birch_tree", [["wood", 5], ["birch_sapling", 0]]);
  Math.random = origRandom;
  checkDrops(FEATURE.PINE_TREE, "pine_tree", [["wood", 3], ["pinecone", 1]]);
  checkDrops(FEATURE.APPLE_TREE, "apple_tree", [["wood", 3], ["apple", 1]]);
  assert.equal(W.featureBlocksMovement(FEATURE.WILD_MUSHROOM), false, "wild_mushroom must be passable");
  checkDrops(FEATURE.WILD_MUSHROOM, "wild_mushroom", [["wild_mushroom", 1]]);
  assert.equal(g.miningProfile("wild_mushroom").tool, null, "wild_mushroom is fast hand-picked");

  // 2. Eating & planting grass items (pinecone, apple, birch_sapling)
  g.player.health = 50; g.player.satiety = 50;
  g.inventory.setSlot("equipment", 0, { itemId: "pinecone", count: 2 });
  g.eatFood("equipment", 0);
  assert.equal(g.player.satiety, 55);
  assert.equal(g.player.health, 55);
  g.inventory.setSlot("equipment", 0, { itemId: "apple", count: 2 });
  g.eatFood("equipment", 0);
  assert.equal(g.player.health, 75);

  const plantOnSoil = (tx, ty, itemId, expectedFeat) => {
    tileOverrides.set(`${tx},${ty}`, { t: TERRAIN.GRASS, dr: false });
    featOverrides.set(`${tx},${ty}`, FEATURE.NONE);
    g.farm.set(`${tx},${ty}`, { tx, ty, soil: true, wet: true, dryAge: 0 });
    g.inventory.setSlot("equipment", 1, { itemId, count: 1 });
    g.selectedSlot = { area: "equipment", index: 1 };
    g.useFarmItem(tx, ty);
    assert(g.farm.get(`${tx},${ty}`)?.crop, itemId + " should plant on soil");
    g.advanceFarmDays(3, () => true, "clear");
    assert.equal(g.world.featureAt(tx, ty), expectedFeat, itemId + " should mature into " + expectedFeat);
  };
  plantOnSoil(2, 0, "birch_sapling", FEATURE.BIRCH_TREE);
  plantOnSoil(3, 0, "pinecone", FEATURE.PINE_TREE);
  plantOnSoil(4, 0, "apple", FEATURE.APPLE_TREE);

  // 3. Wild mushroom phantom hallucination & roasted mushroom
  assert.equal(ITEMS.wild_mushroom.smeltsTo, "roasted_mushroom");
  assert(ITEMS.wild_mushroom.description.includes("中毒"), "wild_mushroom description mentions food poisoning");
  assert(!ITEMS.wild_mushroom.description.includes("怪物") && !ITEMS.wild_mushroom.description.includes("幻觉"), "wild_mushroom description must not spoil phantoms");
  assert.equal(ITEMS.roasted_mushroom.edible.mushroomHallucinationHours, undefined);
  g.player.satiety = 40;
  g.inventory.setSlot("equipment", 2, { itemId: "wild_mushroom", count: 1 });
  g.eatFood("equipment", 2);
  assert.equal(g.player.satiety, 50);
  assert.equal(g.player.mushroomHallucinationHours, 1);
  assert(g.hallucinationPhantoms.length >= 4, "eating wild_mushroom spawns phantom chasers");
  assert.equal(g.mobs.length, 0, "phantoms must NOT be added to real mobs");
  const preHp = g.player.health;
  const p0 = g.hallucinationPhantoms[0];
  const startDist = Math.hypot(p0.x - g.player.x, p0.y - g.player.y);
  g.updateMushroomHallucination(0.5);
  assert(Math.hypot(p0.x - g.player.x, p0.y - g.player.y) < startDist, "phantom chases player");
  assert.equal(g.player.health, preHp, "phantom deals no real damage");
  g.updateAudio(1000);
  assert.equal(g._lastAudio?.combat, true, "mushroom hallucination plays combat music");

  // 4. Desert plants: weights, drops, prick damage, aloe harvest damage
  assert.equal(W.World.GRASS_PLANT_WEIGHTS.map(([, w]) => w).join(","), "3,3,3,3,1");
  const dWeights = Object.fromEntries(W.World.DESERT_PLANT_WEIGHTS);
  assert.equal(dWeights[FEATURE.FLOWER_CACTUS], 6);
  assert.equal(dWeights[FEATURE.PRICKLY_PEAR], 2);
  assert.equal(dWeights[FEATURE.DATE_PALM], 2);
  assert.equal(dWeights[FEATURE.DESERT_ALOE], 2);
  assert(dWeights[FEATURE.CACTUS] > 0, "original pillar cactus retained");
  assert.equal(W.isCactusFeature(FEATURE.FLOWER_CACTUS), true);
  assert.equal(W.isCactusFeature(FEATURE.PRICKLY_PEAR), true);
  assert.equal(W.featureBlocksMovement(FEATURE.DESERT_ALOE), true, "desert_aloe must block movement");

  checkDrops(FEATURE.FLOWER_CACTUS, "flower_cactus", [["cactus", 1], ["cactus_fruit", 1]]);
  checkDrops(FEATURE.PRICKLY_PEAR, "prickly_pear", [["cactus", 1]]);
  checkDrops(FEATURE.DATE_PALM, "date_palm", [["wood", 7], ["date_fruit", 1]]);
  g.player.health = 80;
  checkDrops(FEATURE.DESERT_ALOE, "desert_aloe", [["aloe_leaf", 3], ["aloe_seed", 1]]);
  assert.equal(g.player.health, 60, "harvesting desert_aloe deals 20 damage");

  // 5. Sand planting (no soil, no water, blocked on desert rock)
  const plantOnSand = (tx, ty, itemId, expectedFeat) => {
    tileOverrides.set(`${tx},${ty}`, { t: TERRAIN.DESERT, dr: false });
    featOverrides.set(`${tx},${ty}`, FEATURE.NONE);
    g.inventory.setSlot("equipment", 3, { itemId, count: 1 });
    g.selectedSlot = { area: "equipment", index: 3 };
    g.useFarmItem(tx, ty);
    const plot = g.farm.get(`${tx},${ty}`);
    assert(plot?.crop && !plot.soil, itemId + " plants directly on sand without soil");
    g.advanceFarmDays(3, () => false, "storm");
    assert.equal(g.world.featureAt(tx, ty), expectedFeat, itemId + " matures on dry sand even in storm");
  };
  plantOnSand(5, 0, "cactus_fruit", FEATURE.FLOWER_CACTUS);
  plantOnSand(6, 0, "date_fruit", FEATURE.DATE_PALM);
  plantOnSand(7, 0, "aloe_seed", FEATURE.DESERT_ALOE);
  // Desert rock must reject sand planting
  tileOverrides.set("8,0", { t: TERRAIN.DESERT, dr: true });
  featOverrides.set("8,0", FEATURE.NONE);
  g.inventory.setSlot("equipment", 3, { itemId: "aloe_seed", count: 1 });
  g.selectedSlot = { area: "equipment", index: 3 };
  g.useFarmItem(8, 0);
  assert(!g.farm.has("8,0"), "aloe_seed must not plant on desert rock");

  // 6. Aloe leaf clears all debuffs (including manure diet!) while keeping positive buffs
  g.player.satiety = 30;
  g.player.applyPoison(20, 2, ITEMS.raw_mutton);
  g.player.applySlow(2, 0.5);
  g.player.applyHallucination(1);
  g.player.applyMushroomHallucination(1);
  g.player.manureDietHours = 12;
  g.player.applySatietyLock(10);
  g.player.applySpeedBoost(2, 1.3);
  g.inventory.setSlot("equipment", 4, { itemId: "aloe_leaf", count: 1 });
  g.eatFood("equipment", 4);
  assert.equal(g.player.satiety, 35);
  assert.equal(g.player.poisonRemainingHours, 0);
  assert.equal(g.player.slowRemainingHours, 0);
  assert.equal(g.player.hallucinationRemainingHours, 0);
  assert.equal(g.player.mushroomHallucinationHours, 0);
  assert.equal(g.player.manureDietHours, 0);
  assert.equal(g.hallucinationPhantoms.length, 0);
  assert.equal(g.player.satietyLockHours, 10, "aloe keeps satietyLock buff");
  assert.equal(g.player.speedBoostRemainingHours, 2, "aloe keeps speedBoost buff");

  // 7. Save round-trip keeps typed farmTrees and mushroomHallucinationHours
  g.player.applyMushroomHallucination(0.75);
  const snap = SaveCodec.serializeGame(g, { name: "veg" });
  const restored = makeGame(g.seed);
  SaveCodec.restoreGame(restored, snap);
  assert.equal(restored.player.mushroomHallucinationHours, 0.75);
  assert.equal(restored.world.featureAt(2, 0), FEATURE.BIRCH_TREE);
  assert.equal(restored.world.featureAt(6, 0), FEATURE.DATE_PALM);
  assert.equal(restored.world.featureAt(7, 0), FEATURE.DESERT_ALOE);

  // 8. Rendering smoke check for all new plants, tumbleweeds & phantoms
  const mockCtx = {
    fillStyle: "", strokeStyle: "", lineWidth: 1, lineCap: "butt", lineJoin: "miter", globalAlpha: 1,
    save() {}, restore() {}, translate() {}, scale() {}, rotate() {},
    fillRect() {}, strokeRect() {}, beginPath() {}, closePath() {},
    moveTo() {}, lineTo() {}, quadraticCurveTo() {}, bezierCurveTo() {}, arc() {}, ellipse() {}, fill() {}, stroke() {}, clip() {},
  };
  const r = Object.create(Renderer.prototype);
  r.ctx = mockCtx; r.reduceMotion = false; r.world = g.world;
  r.drawBirchTree(0, 0, 10, 10, g.seed);
  r.drawPineTree(0, 0, 10, 10, g.seed);
  r.drawAppleTree(0, 0, 10, 10, g.seed);
  r.drawWildMushroom(0, 0, 10, 10, g.seed);
  r.drawFlowerCactus(0, 0, 10, 10, g.seed);
  r.drawPricklyPear(0, 0, 10, 10, g.seed);
  r.drawDatePalm(0, 0, 10, 10, g.seed);
  r.drawDesertAloe(0, 0, 10, 10, g.seed);
  r.drawWeather("storm", 1.5, 0, { sandstorm: true, wind: { x: 14, y: 2 } });
  r.drawMobs([{ id: -1, type: "zombie", phantom: true, aggro: true, dying: false, x: 20, y: 20, fadeTimer: 0 }], 0, 0, 1.0);
  // Restore world helper refs
  g.world.terrainAt = baseTerrain;
  g.world.isDesertRockAt = baseDesertRock;
});

test("tamed animals take player damage (short-click toggles stance, long-press attacks) & mushroom phantoms show health bars", () => {
  const g = makeGame();
  g.world.terrainAt = () => TERRAIN.GRASS;
  g.world.featureAt = () => FEATURE.NONE;
  g.world.isDesertRockAt = () => false;
  g.world.waterDepthAt = () => 0;
  g.canvas = {
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 480, height: 300 }),
    setPointerCapture() {},
    releasePointerCapture() {},
  };
  g.player.x = 10 * S;
  g.player.y = 10 * S;
  g.player.attackDamage = 25;
  g.inventory.setSlot("equipment", 0, null);
  g.selectedSlot = { area: "equipment", index: 0 };

  const dog = g.spawnMob("wolf", 10, 10);
  dog.tamed = true;
  dog.name = "狗";
  dog.staying = false;
  dog.x = 10 * S + 16;
  dog.y = 10 * S;
  const startDogHp = dog.health;

  // Short click toggles staying without damaging
  g.handlePointerDown({ button: 0, clientX: 256, clientY: 150, pointerId: 1, preventDefault() {} });
  assert.equal(dog.health, startDogHp, "pointerdown on tamed animal must not deal immediate damage");
  assert.equal(dog.staying, false, "stance toggles on release for short click");
  g.handlePointerUp();
  assert.equal(dog.staying, true, "short click toggles staying to true");
  assert.equal(dog.health, startDogHp, "short click must not deal damage");

  // Long press deals damage and does NOT toggle stance on release
  g.nextAttackAt = 0;
  g.handlePointerDown({ button: 0, clientX: 256, clientY: 150, pointerId: 2, preventDefault() {} });
  g.tamedMobPress.startedAt = performance.now() - (W._game.SHORT_CLICK_MS + 50);
  g.updateTamedMobPress(performance.now());
  assert.equal(dog.health, startDogHp - 25, "long press attacks tamed animal");
  g.handlePointerUp();
  assert.equal(dog.staying, true, "releasing after long-press attack must NOT toggle stance");

  // Unmounted tamed animal can be killed by player damage
  g.damageMob(dog, dog.health, "player");
  assert.equal(dog.dying, true, "player damage can kill unmounted tamed animal");

  // Mounted animal is shielded from player's own pointer/projectile/charge hits
  const camel = g.spawnMob("camel", 11, 10);
  camel.tamed = true;
  camel.saddled = true;
  camel.x = 11 * S;
  camel.y = 10 * S;
  g.mountedCamelId = camel.id;
  assert.equal(g.findMobAtPointer(camel.x, camel.y), null, "cannot click own mounted animal");
  const proj = {
    x: g.player.x, y: g.player.y, vx: 280, vy: 0, speed: 280,
    damage: 40, range: 120, traveled: 0, owner: "player", type: "arrow",
  };
  g.advanceProjectile(proj, 0.2);
  assert.equal(camel.health, camel.maxHealth, "player arrow must not hit own mount");

  // Unmounted tamed camel CAN be hit by player arrow
  g.mountedCamelId = null;
  const proj2 = {
    x: g.player.x, y: g.player.y, vx: 280, vy: 0, speed: 280,
    damage: 40, range: 120, traveled: 0, owner: "player", type: "arrow",
  };
  g.advanceProjectile(proj2, 0.2);
  assert.equal(camel.health, camel.maxHealth - 40, "player arrow hits unmounted tamed camel");

  // Charge hammer preview & dash hit unmounted tamed camel
  camel.x = g.player.x + 2.5 * S;
  camel.y = g.player.y;
  g.inventory.setSlot("equipment", 1, { itemId: "charge_hammer", count: 1, durability: 100 });
  g.selectedSlot = { area: "equipment", index: 1 };
  g.pointerInside = true;
  g.pointerClientX = 320;
  g.pointerClientY = 150;
  const preview = g.hammerChargePlan({ x: camel.x, y: camel.y });
  assert(preview.hitMobs.some((m) => m.id === camel.id), "charge hammer preview includes unmounted tamed camel");

  // Mushroom phantom health bars
  g.player.applyMushroomHallucination(1);
  g.ensureMushroomPhantoms();
  const phantom = g.hallucinationPhantoms[0];
  assert(phantom && phantom.maxHealth >= 45 && phantom.health === phantom.maxHealth, "phantom uses monster maxHealth");
  const drawnBarColors = [];
  const mockCtx = {
    fillStyle: "", strokeStyle: "", lineWidth: 1, lineCap: "butt", lineJoin: "miter", globalAlpha: 1,
    save() {}, restore() {}, translate() {}, scale() {}, rotate() {},
    fillRect() { drawnBarColors.push(this.fillStyle); }, strokeRect() {}, beginPath() {}, closePath() {},
    moveTo() {}, lineTo() {}, quadraticCurveTo() {}, bezierCurveTo() {}, arc() {}, ellipse() {}, fill() {}, stroke() {}, clip() {},
  };
  const r = Object.create(Renderer.prototype);
  r.ctx = mockCtx; r.reduceMotion = false; r.world = g.world;
  assert.equal(r.mobHealthBarColor(phantom), "#c96b56", "phantom health bar uses monster color");
  r.drawMobs([{ ...phantom, x: 100, y: 100 }], 0, 0, 1.0);
  assert(drawnBarColors.includes("#c96b56"), "drawMobs renders health bar fill for mushroom phantom");
});

test("cactus sprinting collision always damages, desert aloe blocks movement, and player-mob collisions prevent overlap", () => {
  // 1. High-speed / large-dt cactus contact from all 4 directions clamps flush and always deals 5 damage
  for (const cactusFeat of [FEATURE.CACTUS, FEATURE.FLOWER_CACTUS, FEATURE.PRICKLY_PEAR]) {
    for (const [startTx, startTy, ax, ay] of [
      [-1, 0, 1, 0],
      [1, 0, -1, 0],
      [0, -1, 0, 1],
      [0, 1, 0, -1],
    ]) {
      const g = makeGame();
      g.world = {
        depth: 0,
        findSpawn: () => ({ tx: startTx, ty: startTy }),
        terrainAt: () => TERRAIN.DESERT,
        waterDepthAt: () => 0,
        featureAt: (tx, ty) => (tx === 0 && ty === 0 ? cactusFeat : FEATURE.NONE),
        entranceAt: () => null,
      };
      g.player = new W.Player(g.world);
      g.player.isBlockedTile = (tx, ty) => g.isGroundBlockedForCreature(tx, ty);
      g.player.isBlockedArea = (l, t, r, b) => g.groundAreaBlocked(l, t, r, b);
      g.player.isBlockedByMob = (x, y) => Boolean(g.stepBlockedByPlayerMobCollision?.(x, y));
      g.audio = { cue() {}, playPlayerHurt() {}, playAnimalHurt() {}, playMonsterHurt() {} };
      g.player.x = (startTx + 0.5) * S;
      g.player.y = (startTy + 0.5) * S;
      g.player.health = 100;

      // Standing at adjacent tile center must NOT deal damage
      g.nextCactusDamageAt = 0;
      g.updateDesertSystems(0.05, 1000);
      assert.equal(g.player.health, 100, `adjacent tile center (${startTx},${startTy}) must not prick`);

      // Sprint with a large step (dt=0.05, speed=122 => 6.1px step > 2px) straight into the cactus
      for (let step = 0; step < 6; step += 1) {
        g.player.update(0.05, ax, ay, true);
      }
      g.nextCactusDamageAt = 0;
      g.updateDesertSystems(0.05, 2000);
      assert.equal(g.player.health, 95, `sprinting into cactus(${cactusFeat}) from (${startTx},${startTy}) must deal 5 damage`);
    }
  }

  // 2. Desert aloe blocks both player and creatures while still mineable
  const aloeGame = makeGame();
  aloeGame.world = {
    depth: 0,
    findSpawn: () => ({ tx: 1, ty: 0 }),
    terrainAt: () => TERRAIN.DESERT,
    waterDepthAt: () => 0,
    featureAt: (tx, ty) => (tx === 0 && ty === 0 ? FEATURE.DESERT_ALOE : FEATURE.NONE),
    removeFeatureAt: () => {},
    entranceAt: () => null,
  };
  aloeGame.player = new W.Player(aloeGame.world);
  aloeGame.player.isBlockedTile = (tx, ty) => aloeGame.isGroundBlockedForCreature(tx, ty);
  aloeGame.player.isBlockedArea = (l, t, r, b) => aloeGame.groundAreaBlocked(l, t, r, b);
  aloeGame.player.isBlockedByMob = (x, y) => Boolean(aloeGame.stepBlockedByPlayerMobCollision?.(x, y));
  aloeGame.audio = { cue() {}, playDig() {}, playPlayerHurt() {} };
  assert.equal(W.featureBlocksMovement(FEATURE.DESERT_ALOE), true, "desert_aloe blocks movement");
  assert.equal(aloeGame.isGroundBlockedForCreature(0, 0), true, "creatures blocked by desert_aloe");
  assert.equal(aloeGame.player.canOccupy(0.5 * S, 0.5 * S), false, "player blocked by desert_aloe");
  aloeGame.withinRange = () => true;
  aloeGame.drops = [];
  aloeGame.player.health = 100;
  const aloeTarget = aloeGame.miningTargetAt(0, 0);
  assert.equal(aloeTarget?.kind, "desert_aloe");
  aloeGame.finishMining(aloeTarget, true);
  assert.equal(aloeGame.player.health, 80, "mining blocking desert_aloe still deals 20 damage");

  // 3. Player <-> Animal/Monster bidirectional collision & separation (even with a single mob)
  const colGame = makeGame();
  colGame.world = {
    depth: 0,
    findSpawn: () => ({ tx: 5, ty: 5 }),
    terrainAt: () => TERRAIN.GRASS,
    waterDepthAt: () => 0,
    featureAt: () => FEATURE.NONE,
    entranceAt: () => null,
  };
  colGame.player = new W.Player(colGame.world);
  colGame.player.isBlockedTile = (tx, ty) => colGame.isGroundBlockedForCreature(tx, ty);
  colGame.player.isBlockedArea = (l, t, r, b) => colGame.groundAreaBlocked(l, t, r, b);
  colGame.player.isBlockedByMob = (x, y) => Boolean(colGame.stepBlockedByPlayerMobCollision?.(x, y));
  colGame.mobs = [];
  colGame.player.x = 100;
  colGame.player.y = 100;

  const zombie = colGame.spawnMob("zombie", 6, 5);
  zombie.x = 130;
  zombie.y = 100;
  zombie.lastSafeX = 130;
  zombie.lastSafeY = 100;
  const minDistZ = colGame.playerCollisionRadius() + colGame.mobCollisionRadius(zombie);

  // Player walking into zombie stops at collision radius
  for (let i = 0; i < 20; i += 1) {
    colGame.player.update(0.05, 1, 0, true);
  }
  assert(Math.hypot(zombie.x - colGame.player.x, zombie.y - colGame.player.y) >= minDistZ - 0.1,
    "player cannot walk through zombie");

  // Zombie walking into player stops at collision radius
  colGame.player.x = 100;
  zombie.x = 125;
  for (let i = 0; i < 25; i += 1) {
    colGame.moveMob(zombie, -1, 0, 0.05);
  }
  assert(Math.hypot(zombie.x - colGame.player.x, zombie.y - colGame.player.y) >= minDistZ - 0.1,
    "zombie cannot walk into player");

  // Overlapping single mob separates cleanly via resolveMobCollisions()
  colGame.player.x = 100;
  colGame.player.y = 100;
  zombie.x = 100;
  zombie.y = 100;
  colGame.resolveMobCollisions();
  assert(Math.hypot(zombie.x - colGame.player.x, zombie.y - colGame.player.y) >= minDistZ - 0.1,
    "single overlapping zombie must separate from player");

  // Riding own mount does NOT collide; dismounting separates immediately
  colGame.mobs = [];
  const camel = colGame.spawnMob("camel", 5, 5);
  camel.tamed = true;
  camel.saddled = true;
  camel.x = colGame.player.x;
  camel.y = colGame.player.y;
  colGame.mountedCamelId = camel.id;
  const minDistC = colGame.playerCollisionRadius() + colGame.mobCollisionRadius(camel);
  const startRideX = colGame.player.x;
  colGame.player.update(0.05, 1, 0, false);
  assert(colGame.player.x > startRideX, "mounted player moves freely with own mount");
  colGame.dismountCamel(true);
  assert.equal(colGame.mountedCamelId, null);
  assert(Math.hypot(camel.x - colGame.player.x, camel.y - colGame.player.y) >= colGame.playerCollisionRadius() + colGame.mobCollisionRadius(camel) - 0.1,
    "dismounting immediately separates player and mount");
  assert(minDistC > colGame.playerCollisionRadius() + colGame.mobCollisionRadius(camel) - 0.01);

  // Mushroom phantom hallucination does NOT block player movement
  colGame.mobs = [];
  colGame.player.x = 100;
  colGame.player.y = 100;
  colGame.hallucinationPhantoms = [{ id: -1, type: "zombie", phantom: true, x: 103, y: 100, dying: false }];
  colGame.player.update(0.05, 1, 0, false);
  assert(colGame.player.x > 100, "mushroom phantoms must not physically block player");
});

test("revival countdown keeps world clock, mobs and desert boss advancing while player stays locked in place", () => {
  const g = makeGame();
  const region = g.world.desertRegionsInBounds(-200, -200, 400, 400)[0];
  g.ensureDesertStructuresNear(region.cx, region.cy);
  const vault = [...g.desertVaults.values()][0];

  g.running = true;
  g.lastFrameTime = 0;
  g.minimapAccumulator = 0;
  g.keys = new Set(["KeyD"]);
  g.reviveReady = 0;
  g.bagButton = { disabled: false };
  g.deathOverlay = { hidden: true };
  g.deathTitle = { textContent: "" };
  g.startHint = { classList: { add: noop } };
  g.renderer = { render: noop };
  g.startLoop = noop;
  g.syncHud = noop;
  g.drawMinimap = noop;
  g.drawBigMap = noop;
  g.renderInventory = noop;
  g.updateAudio = noop;
  g.updatePortalCamera = noop;
  g.updateFreeCamera = noop;
  g.renderTarget = () => null;
  g.activeGamePanel = () => null;
  g.sceneLighting = () => ({});
  g.tomorrowWeather = () => "clear";
  g.lightningIntensity = () => 0;
  g.hasLantern = () => false;
  g.setCameraLocked = noop;
  g.releaseMiningPointer = noop;
  g.cancelMining = noop;
  g.closeGamePanels = noop;
  g.closeSleep = noop;
  g.clearPortalEffects = noop;
  g.clearFoodPress = noop;
  g.hideItemDetails = noop;
  g.syncHeldStats = noop;
  g.showToast = noop;
  g.syncBossUI = noop;
  g.updateSpawner = noop;
  g.mobCanOccupy = (x, y, mob) => {
    if (mob?.type === "desert_lord") return g.isInsideDesertVault(vault, Math.floor(x / S), Math.floor(y / S));
    return true;
  };
  g.player.isBlockedArea = () => false;

  // Equip revival armor and enter active desert vault
  g.inventory.setSlot("accessories", 0, {
    itemId: "revival_armor",
    count: 1,
    durability: ITEMS.revival_armor.maxDurability,
  });
  g.player.x = (vault.tx + 2.5) * S;
  g.player.y = (vault.ty + 3.5) * S;
  g.updateDesertSystems(0.05, 1000);
  assert.equal(vault.state, "active");
  const boss = g.findVaultBoss(vault);
  assert(boss && !boss.bossDormant, "vault boss should be active");
  boss.wanderUntil = 999999;
  boss.dirX = 1;
  boss.dirY = 0;

  // Place a roaming animal and a roaming monster outside vault
  const sheep = g.spawnMob("sheep", vault.tx - 6, vault.ty + 3);
  sheep.wanderUntil = 999999;
  sheep.dirX = 1;
  sheep.dirY = 0;
  const zombie = g.spawnMob("zombie", vault.tx - 6, vault.ty + 5);
  zombie.wanderUntil = 999999;
  zombie.dirX = 0;
  zombie.dirY = 1;

  const origNow = context.performance.now;
  let fakeNow = 1000;
  context.performance.now = () => fakeNow;
  try {
    const px = g.player.x;
    const py = g.player.y;
    const startHours = g.clock.hours;
    const bossX0 = boss.x, bossY0 = boss.y;
    const sheepX0 = sheep.x, sheepY0 = sheep.y;
    const zombieX0 = zombie.x, zombieY0 = zombie.y;

    // Trigger revival armor countdown
    g.player.health = 0;
    g.die();
    assert(g.player.revival, "revival armor should start countdown");
    assert.equal(g.isDead, true);
    assert.equal(g.deathOverlay.hidden, true);
    assert.equal(g.canUseWorldInput(), false);

    // Advance ~1.5s within countdown
    for (let i = 1; i <= 30; i += 1) {
      fakeNow = 1000 + i * 50;
      g.loop(fakeNow);
    }

    assert(g.player.revival && g.player.revival.progress > 0 && g.player.revival.progress < 1, "still reviving mid-countdown");
    assert(g.clock.hours > startHours, "world clock must advance during revival countdown");
    assert(Math.hypot(sheep.x - sheepX0, sheep.y - sheepY0) > 1, "animal must move during revival countdown");
    assert(Math.hypot(zombie.x - zombieX0, zombie.y - zombieY0) > 1, "monster must move during revival countdown");
    assert(Math.hypot(boss.x - bossX0, boss.y - bossY0) > 1, "desert lord must patrol/move during revival countdown");
    assert.equal(vault.state, "active", "revival countdown must not reset active vault");
    assert.equal(g.activeDesertBoss(), boss, "activeDesertBoss stays visible during revival countdown");
    assert.equal(g.player.x, px, "reviving player X stays locked in place");
    assert.equal(g.player.y, py, "reviving player Y stays locked in place");
    assert.equal(g.player.health, 0, "reviving player stays at 0 HP during countdown");

    // Advance past 3s to finish revival
    for (let i = 31; i <= 62; i += 1) {
      fakeNow = 1000 + i * 50;
      g.loop(fakeNow);
    }

    assert.equal(g.player.revival, null, "revival countdown completes");
    assert.equal(g.isDead, false, "player is alive after revival");
    assert.equal(g.player.health, g.player.maxHealth, "player revives with full health");
    assert.equal(g.player.x, px, "player revives at exact death X");
    assert.equal(g.player.y, py, "player revives at exact death Y");
  } finally {
    context.performance.now = origNow;
  }
});

test("desert lord triggers dedicated hurt_desert_lord cue registered in soundscape", () => {
  assert(W.soundNames.includes("hurt_desert_lord"), "hurt_desert_lord must be registered in soundNames");
  const g = makeGame();
  const region = g.world.desertRegionsInBounds(-200, -200, 400, 400)[0];
  g.ensureDesertStructuresNear(region.cx, region.cy);
  const vault = [...g.desertVaults.values()][0];
  const boss = g.findVaultBoss(vault);
  assert(boss, "vault boss exists");

  const cues = [];
  g.audio = {
    playMonsterHurt(mob) { cues.push("hurt_" + mob.type); },
    playAnimalHurt() { cues.push("animal"); },
    cue(name) { cues.push(name); },
  };
  g.damageMob(boss, 20, "player");
  assert(cues.includes("hurt_desert_lord"), "damaging desert_lord must trigger hurt_desert_lord cue");

  // Confirm AudioDirector.playMonsterHurt delegates to cue("hurt_desert_lord", mob)
  const directorCues = [];
  const a = Object.create(W.AudioDirector.prototype);
  a.monsterHurtCount = 0;
  a.cue = (name) => directorCues.push(name);
  a.playMonsterHurt(boss);
  assert.deepEqual(directorCues, ["hurt_desert_lord"]);
  assert.equal(a.monsterHurtCount, 1);
});

test("redesigned boss theme uses 16th-note grid with rich multi-instrument layers and schedules cleanly", () => {
  const a = Object.create(W.AudioDirector.prototype);
  const called = [];
  const seenInstruments = new Set();
  const drumSteps = [];
  a.ctx = { state: "running", currentTime: 0 };
  a.started = true;
  a.scene = "boss";
  a.step = 0;
  a.nextNoteTime = 0;
  a.drums = (kind, step) => { drumSteps.push({ kind, step }); };
  a.instrumentNote = (_freq, _when, _dur, timbre, _vol, _pan, role) => {
    seenInstruments.add(timbre.instrument);
    called.push({ instrument: timbre.instrument, role });
  };
  a.setScene("boss");
  a.tick();
  assert(a.step > 0, "boss track schedules steps");
  assert(called.length >= 10, "boss track schedules dense multi-layer events");
  assert(drumSteps.length > 0 && drumSteps.every((d) => d.kind === "boss_epic"), "boss track uses boss_epic drums");
  // Drive full 16-bar loop to verify every instrument & step stays valid
  while (a.step !== 0 || called.length < 100) {
    a.ctx.currentTime += 0.25;
    a.tick();
    if (drumSteps.length >= 256) break;
  }
  assert.equal(drumSteps.length >= 256, true, "boss track spans full 256-step (16-bar x 16th) score");
  for (const inst of ["boss_brass", "boss_strings", "boss_riff", "boss_choir", "boss_bell"]) {
    assert(seenInstruments.has(inst), `boss track should feature instrument ${inst}`);
  }
});

test("stun interrupts every monster's channeling or wind-up skill including lucian culling and creeper fuse", () => {
  const g = makeGame();
  g.player.x = 100;
  g.player.y = 100;
  g.player.isBlockedArea = () => false;
  g.mobCanOccupy = () => true;
  g.isMobInView = () => true;
  g.canMonsterAggro = () => true;

  // 1. Dark Lucian culling (7s channel) interrupted by hammer charge stun
  const lucian = g.spawnMob("dark_lucian", 5, 5);
  lucian.x = 128;
  lucian.y = 100;
  lucian.cullingCooldown = 0;
  g.updateCulling(lucian, 0);
  assert(lucian.culling, "lucian culling channel started");
  const projBefore = g.projectiles.length;
  g.inventory.setSlot("equipment", 0, { itemId: "charge_hammer", count: 1, durability: 150 });
  g.selectedSlot = { area: "equipment", index: 0 };
  g.player.facing = "right";
  assert.equal(g.castHammerCharge({ area: "equipment", index: 0, item: ITEMS.charge_hammer, stack: g.inventory.getSlot("equipment", 0) }), true);
  for (let i = 0; i < 10 && g.hammerCharge; i += 1) g.updateHammerCharge(0.05);
  assert(lucian.stunRemaining > 0, "lucian stunned by charge hammer");
  assert.equal(lucian.culling, null, "lucian culling must be interrupted by stun");
  for (let i = 0; i < 10; i += 1) g.updateMobs(0.05, 2000 + i * 50);
  assert.equal(g.projectiles.length, projBefore, "stunned lucian must not fire additional culling bullets");

  // 2. Creeper fuseRemaining (0.55s wind-up) interrupted by applyMobStun
  const creeper = g.spawnMob("creeper", 6, 5);
  creeper.x = 115;
  creeper.y = 100;
  creeper.fuseRemaining = 0.25;
  let detonated = false;
  g.detonateCreeper = () => { detonated = true; };
  assert.equal(g.applyMobStun(creeper, 2), true);
  assert.equal(creeper.fuseRemaining, null, "creeper fuse wind-up must be interrupted by stun");
  for (let i = 0; i < 15; i += 1) g.updateMobs(0.05, 3000 + i * 50);
  assert.equal(detonated, false, "stunned creeper must not detonate");

  // 3. Nailong fireBreath, Desert Lord charging & chargeTrail, Spider & Rattlesnake jump
  const nailong = g.spawnMob("nailong", 7, 5);
  nailong.fireBreath = { dx: 1, dy: 0, elapsed: 0.1, duration: 1, hitIds: new Set() };
  g.applyMobStun(nailong, 1.5);
  assert.equal(nailong.fireBreath, null, "nailong fireBreath must be interrupted by stun");

  const boss = g.spawnMob("desert_lord", 8, 5);
  boss.bossDormant = false;
  boss.charging = { dx: 1, dy: 0, elapsed: 0.1, duration: 0.8, hitPlayer: false };
  boss.chargeTrail = [{ x: boss.x, y: boss.y }];
  g.applyMobStun(boss, 1.5);
  assert.equal(boss.charging, null, "desert lord charge must be interrupted by stun");
  assert.equal(boss.chargeTrail, null, "desert lord chargeTrail must be cleared by stun");

  const spider = g.spawnMob("spider", 9, 5);
  spider.jump = { startX: 0, startY: 0, x: 20, y: 0, elapsed: 0.1, duration: 0.4 };
  g.applyMobStun(spider, 1.5);
  assert.equal(spider.jump, null, "spider jump must be interrupted by stun");

  const snake = g.spawnMob("rattlesnake", 10, 5);
  snake.jump = { startX: 0, startY: 0, x: 20, y: 0, elapsed: 0.1, duration: 0.26, onLandDamage: 45 };
  g.applyMobStun(snake, 1.5);
  assert.equal(snake.jump, null, "rattlesnake leap must be interrupted by stun");
});

test("stun interrupts player channeling and wind-up skills while charge hammer stays stun-immune", () => {
  const g = makeGame();
  g.pointerInside = true;
  g.getPointerWorldPosition = () => ({ x: g.player.x + 80, y: g.player.y });
  g.player.isBlockedArea = () => false;
  g.explored.add(g.tileKey(g.player.tileX + 5, g.player.tileY));
  g.renderInventory = noop;
  g.showToast = noop;

  // 1. Holy gun culling (7s channel) interrupted by boss charge stun / applyPlayerStun
  g.inventory.setSlot("equipment", 0, { itemId: "lucian_holy_gun", count: 1, durability: 5 });
  g.selectedSlot = { area: "equipment", index: 0 };
  assert.equal(g.startHolyGun(), true);
  assert(g.activeVolleyCasts.length === 1);
  const bulletsAtStart = g.projectiles.length;
  const res1 = g.applyPlayerStun(1.5);
  assert.equal(res1.stunned, true);
  assert.equal(res1.interrupted, true);
  assert.equal(g.activeVolleyCasts.length, 0, "holy gun channel must be cleared on stun");
  for (let i = 0; i < 20; i += 1) g.updateSkills(0.05);
  assert.equal(g.projectiles.length, bulletsAtStart, "no extra culling bullets fire after stun interrupt");
  g.player.stunRemaining = 0;

  // 2. Summoner teleport 5s channel interrupted directly by stun (independent of damage)
  g.inventory.setSlot("equipment", 1, { itemId: "summoner_bracelet", count: 1, durability: 25 });
  g.updateSkillBindings();
  g.summoner.select("teleport");
  const target = { x: (g.player.tileX + 5 + 0.5) * S, y: (g.player.tileY + 0.5) * S };
  assert.equal(g.summoner.startTeleport(g.summoner.equipped(), target, false), true);
  assert(g.summoner.channel, "teleport channel started");
  const hpBefore = g.player.health;
  const res2 = g.applyPlayerStun(1.5);
  assert.equal(g.player.health, hpBefore, "stun interrupt alone does not deal damage");
  assert.equal(res2.stunned, true);
  assert.equal(res2.interrupted, true);
  assert.equal(g.summoner.channel, null, "stun must interrupt teleport channel independent of damage");
  g.player.stunRemaining = 0;

  // 3. Enderman portal prepare window (< PREPARE 1.5s) cancelled by stun
  g.inventory.setSlot("equipment", 2, { itemId: "enderman_portal", count: 1, durability: 15 });
  g.updateSkillBindings();
  assert.equal(g.startPortal(false), true);
  assert.equal(g.portalEffects.length, 1);
  const res3 = g.applyPlayerStun(1.5);
  assert.equal(res3.stunned, true);
  assert.equal(res3.interrupted, true);
  assert.equal(g.portalEffects.length, 0, "preparing portal cast must be cancelled by stun");
  g.player.stunRemaining = 0;

  // 4. Charge hammer remains immune to stun while charging
  g.inventory.setSlot("equipment", 3, { itemId: "charge_hammer", count: 1, durability: 150 });
  g.updateSkillBindings();
  g.selectedSlot = { area: "equipment", index: 3 };
  assert.equal(g.castHammerCharge({ area: "equipment", index: 3, item: ITEMS.charge_hammer, stack: g.inventory.getSlot("equipment", 3) }), true);
  const res4 = g.applyPlayerStun(1.5);
  assert.equal(res4.stunned, false);
  assert.equal(res4.interrupted, false);
  assert(g.hammerCharge, "invincible charge hammer is not interrupted by stun");
  assert.equal(g.player.stunRemaining, 0);
});

test("player cannot use any other weapons during channeling or wind-up, and cleanse breaks stun", () => {
  const g = makeGame();
  g.pointerInside = true;
  g.getPointerWorldPosition = () => ({ x: g.player.x + 60, y: g.player.y });
  g.player.isBlockedArea = () => false;
  g.renderInventory = noop;
  g.showToast = noop;
  g.nextAttackAt = 0;
  g.explored.add(g.tileKey(g.player.tileX + 3, g.player.tileY));

  const target = g.spawnMob("zombie", g.player.tileX + 1, g.player.tileY);
  target.x = g.player.x + S;
  target.y = g.player.y;
  const startHp = target.health;

  g.inventory.setSlot("equipment", 0, { itemId: "lucian_holy_gun", count: 1, durability: 5 });
  g.inventory.setSlot("equipment", 1, { itemId: "iron_sword", count: 1, durability: ITEMS.iron_sword.maxDurability });
  g.inventory.setSlot("equipment", 2, { itemId: "gold_sword", count: 1, durability: ITEMS.gold_sword.maxDurability });
  g.inventory.setSlot("equipment", 3, { itemId: "yuanrong_crossbow", count: 1, durability: ITEMS.yuanrong_crossbow.maxDurability });
  g.inventory.setSlot("equipment", 4, { itemId: "scorpion_venom_gun", count: 1, durability: ITEMS.scorpion_venom_gun.maxDurability });
  g.inventory.setSlot("equipment", 5, { itemId: "water_gun", count: 1, durability: ITEMS.water_gun.maxDurability });
  g.inventory.setSlot("equipment", 6, { itemId: "charge_hammer", count: 1, durability: 150 });
  g.inventory.setSlot("equipment", 7, { itemId: "summoner_bracelet", count: 1, durability: 25 });
  g.updateSkillBindings();

  const gearAt = (idx) => {
    const stack = g.inventory.getSlot("equipment", idx);
    return { area: "equipment", index: idx, item: ITEMS[stack.itemId], stack };
  };
  const assertAllOtherWeaponsBlocked = (label) => {
    g.selectedSlot = { area: "equipment", index: 1 };
    assert.equal(g.attackMob(target, target.tileX ?? g.player.tileX + 1, g.player.tileY, { x: target.x, y: target.y }), false, `${label}: iron_sword melee blocked`);
    assert.equal(g.castGoldSlash(gearAt(2)), false, `${label}: goldSlash blocked`);
    assert.equal(g.shootBow(gearAt(3), { x: target.x, y: target.y }), false, `${label}: crossbow blocked`);
    assert.equal(g.shootBow(gearAt(4), { x: target.x, y: target.y }), false, `${label}: venom gun blocked`);
    assert.equal(g.useMiningSkill(gearAt(5)), false, `${label}: waterJet blocked`);
    assert.equal(g.castHammerCharge(gearAt(6)), false, `${label}: charge_hammer blocked`);
    g.summoner.selection = "smite";
    assert.equal(g.summoner.start(gearAt(7)), false, `${label}: summoner smite blocked`);
    g.summoner.selection = "flash";
    assert.equal(g.summoner.start(gearAt(7)), false, `${label}: summoner flash blocked`);
    assert.equal(target.health, startHp, `${label}: target took no damage from blocked weapons`);
    assert.equal(g.inventory.getSlot("equipment", 1).durability, ITEMS.iron_sword.maxDurability, `${label}: melee durability untouched`);
    assert.equal(g.inventory.getSlot("equipment", 3).durability, ITEMS.yuanrong_crossbow.maxDurability, `${label}: crossbow durability untouched`);
    assert.equal(g.inventory.getSlot("equipment", 4).durability, ITEMS.scorpion_venom_gun.maxDurability, `${label}: venom gun durability untouched`);
  };

  // Scenario A: during holy gun 7s culling channel
  assert.equal(g.startHolyGun(gearAt(0)), true);
  assertAllOtherWeaponsBlocked("culling");
  // Let culling finish naturally -> weapons work again
  for (let i = 0; i < 145; i += 1) g.updateSkills(0.05);
  assert.equal(g.activeVolleyCasts.length, 0);
  g.selectedSlot = { area: "equipment", index: 1 };
  assert.equal(g.attackMob(target, g.player.tileX + 1, g.player.tileY, { x: target.x, y: target.y }), true, "melee works again after culling finishes");
  target.health = startHp;
  g.inventory.getSlot("equipment", 1).durability = ITEMS.iron_sword.maxDurability;
  g.nextAttackAt = 0;

  // Scenario B: during summoner teleport 5s channel
  g.summoner.select("teleport");
  assert.equal(g.summoner.startTeleport(gearAt(7), { x: (g.player.tileX + 3 + 0.5) * S, y: (g.player.tileY + 0.5) * S }, false), true);
  assertAllOtherWeaponsBlocked("teleport");
  assert.equal(g.startHolyGun(gearAt(0)), false, "teleport: holy gun blocked");
  g.summoner.finishTeleport(false, false);

  // Scenario C: during portal prepare/exchange window
  g.skillReadyAtByItem?.clear?.();
  g.inventory.setSlot("equipment", 0, { itemId: "enderman_portal", count: 1, durability: 15 });
  g.updateSkillBindings();
  assert.equal(g.startPortal(false, gearAt(0)), true);
  assertAllOtherWeaponsBlocked("portal");
  g.portalEffects = [];

  // Scenario D: during hammer charge
  assert.equal(g.castHammerCharge(gearAt(6)), true);
  assertAllOtherWeaponsBlocked("hammerCharge");
  g.hammerCharge = null;
  g.player.hammerInvincible = false;

  // Scenario E: while stunned, all weapons are blocked, except summoner cleanse clears stun
  g.skillReadyAtByItem?.clear?.();
  g.inventory.getSlot("equipment", 7).skillReadyAt = 0;
  g.applyPlayerStun(2);
  assertAllOtherWeaponsBlocked("stunned");
  g.summoner.selection = "cleanse";
  assert.equal(g.summoner.start(gearAt(7)), true, "cleanse allowed while stunned");
  assert.equal(g.player.stunRemaining, 0, "cleanse removes stun");
  g.selectedSlot = { area: "equipment", index: 1 };
  g.nextAttackAt = 0;
  assert.equal(g.attackMob(target, g.player.tileX + 1, g.player.tileY, { x: target.x, y: target.y }), true, "melee works immediately after cleanse");
});

// ---- Ocean ecosystem expansion tests ----
function makeOceanTestGame({ terrainAt, waterDepthAt } = {}) {
  const g = makeGame();
  g.world = {
    depth: 0,
    findSpawn: () => ({ tx: 10, ty: 10 }),
    terrainAt: terrainAt || (() => TERRAIN.OCEAN),
    waterDepthAt: waterDepthAt || (() => 2),
    featureAt: () => FEATURE.NONE,
    entranceAt: () => null,
    isDesertRockAt: () => false,
    isProtectedDesertTile: () => false,
  };
  g.player = new W.Player(g.world);
  g.player.isBlockedTile = (tx, ty) => g.isGroundBlockedForCreature(tx, ty);
  g.player.isBlockedArea = (l, t, r, b) =>
    g.groundAreaBlocked(l, t, r, b) ||
    (Boolean(g.mountedCamelId) && Boolean(g.areaTouchesDeepWaterForMount?.(l, t, r, b)));
  g.player.isBlockedByMob = (x, y) => Boolean(g.stepBlockedByPlayerMobCollision?.(x, y));
  g.player.x = 10.5 * S;
  g.player.y = 10.5 * S;
  g.player.health = 100;
  g.player.satiety = 20;
  g.mobs = [];
  g.drops = [];
  g.projectiles = [];
  g.audio = { cue() {}, playPlayerHurt() {}, playAnimalHurt() {}, playMonsterHurt() {}, playEat() {}, playDig() {} };
  g.showToast = noop;
  g.renderInventory = noop;
  g.syncHeldStats = noop;
  g.hideItemDetails = noop;
  g.spawnDesertVfx = noop;
  g.clock = { hours: 12, day: 1, lighting: { darkness: 0 } };
  g.setGameMode("survival");
  return g;
}

test("ocean expansion 1: pufferfish puffs near player, reflects 5 melee dmg only, drops toxic/cooked meat", () => {
  const g = makeOceanTestGame();
  const fish = g.spawnMob("pufferfish", 12, 10);
  fish.x = 12.5 * S;
  fish.y = 10.5 * S;
  fish.puffed = false;

  // Player within 3 tiles triggers puff without aggression
  g.updateMobs(0.05, 1000);
  assert.equal(fish.puffed, true, "pufferfish puffs when player is within 3 tiles");
  assert.equal(fish.aggro, false, "pufferfish must not aggressively chase player");

  // Melee attack reflects 5 damage onto player
  g.nextAttackAt = 0;
  g.player.health = 100;
  g.player.attackDamage = 10;
  g.inventory.setSlot("equipment", 0, { itemId: "iron_sword", count: 1, durability: ITEMS.iron_sword.maxDurability });
  g.selectedSlot = { area: "equipment", index: 0 };
  assert.equal(g.attackMob(fish, 12, 10, { x: fish.x, y: fish.y }, 2000), true);
  assert.equal(g.player.health, 95, "melee hit on pufferfish reflects 5 dmg to player");
  assert.equal(fish.health, 50);

  // Ranged bow hit does NOT reflect thorns damage
  g.inventory.setSlot("equipment", 1, { itemId: "wood_bow", count: 1, durability: ITEMS.wood_bow.maxDurability });
  g.selectedSlot = { area: "equipment", index: 1 };
  g.shootBow({ area: "equipment", index: 1, item: ITEMS.wood_bow, stack: g.inventory.getSlot("equipment", 1) }, { x: fish.x, y: fish.y });
  const proj = g.projectiles.at(-1);
  assert(proj, "bow spawns projectile");
  for (let i = 0; i < 15 && g.projectiles.length; i += 1) g.advanceProjectile(proj, 0.05);
  assert.equal(g.player.health, 95, "ranged hit must not trigger pufferfish thorns damage");

  // Death drops pufferfish_meat
  g.drops = [];
  g.damageMob(fish, 200, "player");
  g.finishMobDeath(fish);
  assert(g.drops.some((d) => d.itemId === "pufferfish_meat"), "pufferfish drops pufferfish_meat");

  // Raw meat: 100% poison dealing 50 damage; cooked meat: +30 satiety +50 HP, 0% poison
  assert.equal(ITEMS.pufferfish_meat.smeltsTo, "cooked_pufferfish_meat");
  assert.equal(ITEMS.pufferfish_meat.edible.poisonChance, 1);
  assert.equal(ITEMS.pufferfish_meat.edible.poisonDamage, 50);
  g.inventory.setSlot("backpack", 0, { itemId: "pufferfish_meat", count: 1 });
  g.player.health = 100;
  g.eatFood("backpack", 0);
  assert.equal(g.player.poisonDamageRemaining, 50, "eating raw pufferfish_meat poisons player for 50 damage");

  g.player.clearDebuffs();
  g.player.health = 30;
  g.player.satiety = 20;
  g.inventory.setSlot("backpack", 1, { itemId: "cooked_pufferfish_meat", count: 1 });
  g.eatFood("backpack", 1);
  assert.equal(g.player.poisonDamageRemaining, 0, "cooked_pufferfish_meat never poisons");
  assert.equal(g.player.health, 80, "cooked_pufferfish_meat restores 50 HP");
  assert.equal(g.player.satiety, 50, "cooked_pufferfish_meat restores 30 satiety");
});

test("ocean expansion 2: swordfish speed/windup/interrupt/dash/flee and drops including swordfish_tail weapon", () => {
  assert.equal(W._game.MOB_TYPES.swordfish.speed, 56);
  const g = makeOceanTestGame();
  const sf = g.spawnMob("swordfish", 14, 10);
  sf.x = 14.5 * S;
  sf.y = 10.5 * S;

  // Hit enters windup; stun interrupts it
  g.damageMob(sf, 10, "player");
  assert.equal(sf.swordDash?.phase, "windup", "hit starts swordfish windup");
  g.applyMobStun(sf, 1.5);
  assert.equal(sf.swordDash, null, "stun interrupts swordfish windup");

  // Trigger a fresh dash, let windup complete, dash into player for 30 dmg then flee
  sf.swordDashCooldown = 0;
  sf.stunRemaining = 0;
  sf.x = 13.5 * S;
  sf.y = 10.5 * S;
  g.damageMob(sf, 10, "player");
  assert.equal(sf.swordDash?.phase, "windup");
  g.player.health = 100;
  let now = 5000;
  for (let i = 0; i < 10; i += 1) {
    now += 50;
    g.updateMobs(0.05, now);
  }
  assert.equal(sf.swordDash?.phase, "dash", "swordfish enters dash after windup");
  for (let i = 0; i < 12 && sf.swordDash; i += 1) {
    now += 50;
    g.updateMobs(0.05, now);
  }
  assert.equal(g.player.health, 70, "swordfish dash hits player for 30 damage");
  assert(sf.fleeUntil > now, "swordfish flees after dashing");

  // Drops & swordfish_tail stats (base attack 5 + attackBonus 25 = 30, durability 50)
  g.drops = [];
  g.damageMob(sf, 200, "player");
  g.finishMobDeath(sf);
  const dropped = g.drops.map((d) => d.itemId);
  assert(dropped.includes("rich_fish_fillet"), "drops rich_fish_fillet");
  assert(dropped.includes("swordfish_tail"), "drops swordfish_tail");
  assert.equal(ITEMS.rich_fish_fillet.edible.poisonChance, 0);
  assert.equal(ITEMS.cooked_rich_fish_fillet.edible.poisonChance, 0);
  assert.equal(ITEMS.swordfish_tail.maxDurability, 50);
  assert.equal(ITEMS.swordfish_tail.attackBonus, 25);
  assert.equal(g.player.attackDamage + ITEMS.swordfish_tail.attackBonus, 30, "swordfish_tail gives 30 total attack");
});

test("ocean expansion 3: five-color schooling small_fish flee pack-wide and interact with 3 predators", () => {
  const g = makeOceanTestGame();
  // Spawn a school of small_fish
  const pack = g.spawnPackMobs("small_fish", 12, 10, 6);
  assert.equal(pack.length, 6, "spawnPackMobs creates full small_fish school");
  const packIds = new Set(pack.map((m) => m.packId));
  assert.equal(packIds.size, 1, "school shares one packId");
  for (const fish of pack) {
    assert(fish.colorVariant >= 0 && fish.colorVariant <= 4, `colorVariant in 0..4, got ${fish.colorVariant}`);
    g.drops = [];
    g.damageMob(fish, 100, "player");
    g.finishMobDeath(fish);
    assert(g.drops.some((d) => d.itemId === "raw_fish"), "all fish color variants drop raw_fish");
  }

  // Attacking one fish makes entire school flee
  g.mobs = [];
  const school = g.spawnPackMobs("small_fish", 15, 10, 5);
  const now0 = performance.now();
  g.damageMob(school[0], 5, "player");
  for (const ally of school) {
    assert(ally.fleeUntil > now0, "entire school flees when one member is damaged");
  }

  // Each of shark / swordfish / anglerfish scares nearby small_fish and actively hunts/bites them
  for (const predType of ["shark", "swordfish", "anglerfish"]) {
    g.mobs = [];
    g.player.x = 12 * S;
    g.player.y = 13 * S;
    const prey = g.spawnMob("small_fish", 10, 10);
    prey.x = 10.5 * S;
    prey.y = 10.5 * S;
    const pred = g.spawnMob(predType, 12, 10);
    pred.x = 12.0 * S;
    pred.y = 10.5 * S;
    pred.attackAt = 0;
    const preyX0 = prey.x;
    const predX0 = pred.x;
    g.updateMobs(0.1, 10000);
    assert(prey.x < preyX0, `small_fish flees away from ${predType}`);
    assert(pred.x < predX0, `${predType} chases nearby small_fish`);

    // Move right next to prey and verify bite damages prey & scares its pack
    prey.x = pred.x - 10;
    prey.y = pred.y;
    const ally = g.spawnMob("small_fish", 12, 12);
    ally.packId = prey.packId = `test-pack-${predType}`;
    pred.attackAt = 0;
    const hp0 = prey.health;
    g.updateMobs(0.05, 12000);
    assert(prey.health < hp0, `${predType} bites small_fish`);
    assert(ally.fleeUntil > 12000, "school flees when predator bites one fish");
  }
});

test("ocean expansion 4: manta_ray tame/heal/saddle/mount 2.2x speed, blocked from land, dungeon has mount_saddle", () => {
  // Terrain: x < 10 is GRASS land, x >= 10 is OCEAN
  const g = makeOceanTestGame({
    terrainAt: (tx) => (tx < 10 ? TERRAIN.GRASS : TERRAIN.OCEAN),
    waterDepthAt: (tx) => (tx < 10 ? 0 : 2),
  });
  g.player.x = 12.5 * S;
  g.player.y = 10.5 * S;
  const manta = g.spawnMob("manta_ray", 12, 10);
  manta.x = 12.5 * S;
  manta.y = 10.5 * S;
  manta.health = 100;

  // Tame with raw_fish
  g.inventory.setSlot("equipment", 0, { itemId: "raw_fish", count: 3 });
  g.selectedSlot = { area: "equipment", index: 0 };
  assert.equal(g.feedMantaRay(manta, g.getSelectedStack()), true);
  assert.equal(manta.tamed, true, "raw_fish tames manta_ray");
  assert.equal(manta.health, manta.maxHealth, "taming restores manta_ray to full HP");

  // Heal damaged tamed manta_ray by 60
  manta.health = 80;
  assert.equal(g.feedMantaRay(manta, g.getSelectedStack()), true);
  assert.equal(manta.health, 140, "raw_fish heals tamed manta_ray by 60 HP");

  // Saddle & mount
  g.inventory.setSlot("equipment", 1, { itemId: "mount_saddle", count: 1 });
  g.selectedSlot = { area: "equipment", index: 1 };
  assert.equal(g.saddleCamel(manta, g.getSelectedStack()), true);
  assert.equal(manta.saddled, true, "mount_saddle equips on tamed manta_ray");
  assert.equal(g.mountAnimal(manta), true);
  assert.equal(g.mountSpeedFor(manta), 2.2, "manta_ray mount speed factor is 2.2x");

  // Riding west into land (x < 10) must be blocked
  g.player.x = 10.5 * S;
  g.player.y = 10.5 * S;
  for (let i = 0; i < 20; i += 1) {
    g.player.update(0.05, -1, 0, false);
  }
  assert(Math.floor(g.player.x / S) >= 10, "mounted manta_ray must never exit water onto land");

  // Dungeon chest loot includes mount_saddle
  let foundDungeon = false;
  for (let seed = 1; seed <= 50 && !foundDungeon; seed += 1) {
    const cave = Caves.generate(seed, 3, true);
    if (cave.dungeon) {
      assert(cave.dungeon.loot.some((entry) => entry.itemId === "mount_saddle"), "dungeon chest loot includes mount_saddle");
      foundDungeon = true;
    }
  }
  assert(foundDungeon, "found a debug depth-3 dungeon to verify mount_saddle loot");
});

test("ocean expansion 5: glow_jellyfish slow+glow, anglerfish glow+drop, floor_lantern recipe/blocking/lighting", () => {
  const g = makeOceanTestGame();
  const jelly = g.spawnMob("glow_jellyfish", 10, 10);
  jelly.x = 10.5 * S;
  jelly.y = 10.5 * S;
  const angler = g.spawnMob("anglerfish", 12, 10);
  angler.x = 12.5 * S;
  angler.y = 10.5 * S;
  assert.equal(W._game.MOB_TYPES.anglerfish.speed, 18);

  // Jellyfish provoked attacks & slows player by 50%
  g.damageMob(jelly, 5, "player");
  assert.equal(jelly.provoked, true);
  jelly.attackAt = 0;
  g.player.x = jelly.x + 8;
  g.player.y = jelly.y;
  g.player.health = 100;
  g.updateMobs(0.05, 5000);
  assert(g.player.health < 100, "provoked jellyfish attacks player");
  assert.equal(g.player.speedFactor, 0.5, "jellyfish attack slows player to 50%");

  // Anglerfish provoked & drops luminous_sac
  g.damageMob(angler, 5, "player");
  assert.equal(angler.provoked, true);
  g.drops = [];
  g.damageMob(angler, 200, "player");
  g.finishMobDeath(angler);
  assert(g.drops.some((d) => d.itemId === "luminous_sac"), "anglerfish drops luminous_sac");

  // Nighttime lighting emits jelly & angler glow colors in Renderer.render
  const noopCtx = {
    fillStyle: "", strokeStyle: "", globalAlpha: 1, lineWidth: 1, lineCap: "butt", lineJoin: "miter",
    font: "", textAlign: "left", textBaseline: "top",
    save() {}, restore() {}, translate() {}, scale() {}, rotate() {},
    fillRect() {}, strokeRect() {}, clearRect() {}, beginPath() {}, closePath() {},
    moveTo() {}, lineTo() {}, quadraticCurveTo() {}, bezierCurveTo() {},
    arc() {}, ellipse() {}, fill() {}, stroke() {}, clip() {}, setLineDash() {},
    createRadialGradient: () => ({ addColorStop() {} }),
    createLinearGradient: () => ({ addColorStop() {} }),
    drawImage() {}, fillText() {},
  };
  const liveAngler = g.spawnMob("anglerfish", 12, 10);
  const r = Object.create(Renderer.prototype);
  r.ctx = noopCtx;
  r.world = g.world;
  r.reduceMotion = false;
  r.typeScratch = new Uint8Array(0);
  r.featureScratch = new Uint8Array(0);
  r.dugScratch = new Uint8Array(0);
  r.exploredScratch = new Uint8Array(0);
  r.portalLights = [];
  r.buildingTiles = new Map();
  r.placedObjects = new Map();
  r.visibleRoomLighting = [];
  r.outdoorSources = [];
  r.fixturesNearView = () => [];
  r.prepareBuildings = () => [];
  try {
    r.render({
      world: g.world, player: g.player, mobs: [jelly, liveAngler], drops: [], projectiles: [],
      lighting: { darkness: 0.9 }, time: 1000, roomIndex: null,
      placedObjects: new Map(), buildingTiles: new Map(),
    });
  } catch {
    // Only verifying portalLights collected before any optional DOM/canvas draws
  }
  const glowColors = new Set(r.portalLights.map((l) => l.glowColor).filter(Boolean));
  assert(glowColors.has("jelly"), "glow_jellyfish emits jelly glow at night");
  assert(glowColors.has("angler"), "anglerfish emits angler glow at night");

  // floor_lantern recipe, blocking, RoomIndex lighting indoors & outdoors
  const flRecipe = RECIPES.find((rec) => rec.output === "floor_lantern");
  assert(flRecipe, "floor_lantern recipe exists");
  assert.equal(flRecipe.costs.luminous_sac, 1);
  assert.equal(flRecipe.costs.wood, 3);
  assert.equal(flRecipe.costs.iron, 2);
  assert.equal(Buildings.isBlocking({ type: "floor_lantern" }), true, "floor_lantern is blocking fixture");
  assert.equal(ITEMS.lantern.passive, "light", "original accessory lantern preserved");

  const outdoorLamp = { id: 1, type: "floor_lantern", tx: 5, ty: 5 };
  const ri = new Buildings.RoomIndex([outdoorLamp], () => false);
  assert.equal(ri.hasStaticLightAt(5.5 * S, 5.5 * S, null), true, "floor_lantern lights outdoors");
  // Indoor enclosed room check via direct room map entry
  const fakeRoom = { id: 99, roofed: true, lightTiles: new Set() };
  ri.byTile.set(ri.byTile.keys ? 0 : 0, fakeRoom);
  ri.at = (tx, ty) => (tx === 10 && ty === 10 ? fakeRoom : null);
  const indoorLamp = { id: 2, type: "floor_lantern", tx: 10, ty: 10 };
  ri.updateLightFixture(indoorLamp, true);
  assert.equal(ri.hasStaticLightAt(10.5 * S, 10.5 * S, fakeRoom), true, "floor_lantern lights indoors to stop mob spawning");
});

test("ocean expansion 6: crab amphibious shore wandering, 2.3x deep-sea flee, drops & cooking", () => {
  // x < 10 is GRASS shore, x >= 10 is OCEAN (10..11 shallow, >= 12 deep)
  const g = makeOceanTestGame({
    terrainAt: (tx) => (tx < 10 ? TERRAIN.GRASS : TERRAIN.OCEAN),
    waterDepthAt: (tx) => (tx < 10 ? 0 : tx < 12 ? 1 : 2),
  });
  g.player.x = 2 * S;
  g.player.y = 10.5 * S;
  const crab = g.spawnMob("crab", 11, 10);
  crab.x = 11.5 * S;
  crab.y = 10.5 * S;

  // Amphibious: stays alive on land without losing oxygen
  crab.oxygen = 1;
  g.updateMobOxygen(crab, 5);
  assert.equal(crab.oxygen, crab.maxOxygen ?? crab.oxygen, "crab does not suffocate in water or land");

  // Unprovoked crab in water crawls toward shore land (west, -x)
  const xInWater = crab.x;
  g.updateMobs(0.5, 1000);
  assert(crab.x < xInWater, "unprovoked crab in water crawls toward shore land");

  // Unprovoked crab too far inland (>4 tiles from ocean) heads back toward shore (+x)
  crab.x = 2.5 * S;
  crab.y = 10.5 * S;
  const xFarInland = crab.x;
  g.updateMobs(0.5, 1600);
  assert(crab.x > xFarInland, "crab >4 tiles inland turns back toward coast");

  // Hit crab -> flees at 2.3x speed toward deep sea (+x), non-aggressive
  crab.x = 8.5 * S;
  crab.y = 10.5 * S;
  g.player.x = 12.5 * S; // Player even on ocean side; crab still runs to deep sea
  g.damageMob(crab, 10, "player");
  assert.equal(crab.aggro, false, "crab never aggros player");
  const fleeX0 = crab.x;
  g.updateMobs(0.5, 2200);
  const crabMoved = crab.x - fleeX0;
  assert(crabMoved > W._game.MOB_TYPES.crab.speed * 0.5 * 1.8, `crab flees rapidly toward deep sea, moved ${crabMoved.toFixed(1)}`);

  // Drop & smelting
  g.drops = [];
  g.damageMob(crab, 200, "player");
  g.finishMobDeath(crab);
  assert(g.drops.some((d) => d.itemId === "crab_claw"), "crab drops crab_claw");
  assert.equal(ITEMS.crab_claw.smeltsTo, "cooked_crab_claw");
  assert.equal(ITEMS.cooked_crab_claw.edible.poisonChance, 0);
});

test("ocean expansion 7: ocean cap 30, water-body spawn tables (pond/lake/river/ocean) & save round-trip", () => {
  const { FACTION_ANIMAL_CAPS, FACTION_SPAWN_TABLES, POND_FISH_CAP } = W._game;
  assert.equal(FACTION_ANIMAL_CAPS.ocean, 30);
  assert.equal(POND_FISH_CAP, 2);
  assert.equal(FACTION_ANIMAL_CAPS.meadow, 15);
  assert.equal(FACTION_ANIMAL_CAPS.desert, 15);

  const expectedDensity = (table) => {
    const totals = {};
    for (const row of table) {
      totals[row.type] = (totals[row.type] || 0) + row.spawnWeight * row.count;
    }
    return totals;
  };
  const close = (a, b, label) => assert(Math.abs(a - b) < 1e-9, `${label}: expected ${b}, got ${a}`);

  const oceanD = expectedDensity(FACTION_SPAWN_TABLES.ocean);
  close(oceanD.small_fish, 10, "ocean/river small_fish average density");
  for (const t of ["shark", "turtle", "crab", "pufferfish", "swordfish", "manta_ray", "glow_jellyfish", "anglerfish"]) {
    close(oceanD[t], 1, `ocean/river ${t} average density`);
  }
  const lakeD = expectedDensity(FACTION_SPAWN_TABLES.lake);
  close(lakeD.small_fish, 10, "lake small_fish average density");
  for (const t of ["shark", "turtle", "crab", "pufferfish", "swordfish", "anglerfish"]) {
    close(lakeD[t], 1, `lake ${t} average density`);
  }
  assert.equal(lakeD.manta_ray, undefined, "lake must not spawn manta_ray");
  assert.equal(lakeD.glow_jellyfish, undefined, "lake must not spawn glow_jellyfish");

  const fish5 = FACTION_SPAWN_TABLES.ocean.find((r) => r.type === "small_fish" && r.count === 5);
  const fish8 = FACTION_SPAWN_TABLES.ocean.find((r) => r.type === "small_fish" && r.count === 8);
  close(fish8.spawnWeight / fish5.spawnWeight, 5 / 8, "small_fish 8-pack vs 5-pack spawn probability ratio");

  const meadowD = expectedDensity(FACTION_SPAWN_TABLES.meadow);
  for (const t of ["sheep", "pig", "cow", "algorithm_chicken", "wolf"]) {
    close(meadowD[t], 1, `meadow ${t} average density`);
  }
  const desertD = expectedDensity(FACTION_SPAWN_TABLES.desert);
  for (const t of ["scorpion", "camel", "ostrich", "hyena"]) {
    close(desertD[t], 1, `desert ${t} average density`);
  }
  close(desertD.rattlesnake, 0.25, "desert rattlesnake average density");

  // Pure ocean map fills exact cap of 30
  const g = makeOceanTestGame();
  g.clock = { hours: 12, day: 1, lighting: { darkness: 0 } };
  for (let i = 0; i < 360; i += 1) {
    g.mobSpawnTimer = 0;
    g.updateSpawner(0.1);
  }
  assert.equal(g.mobs.filter((m) => m.aquatic).length, 30, "pure ocean fills exact cap of 30");

  // Pond-only map: only small_fish, max 2 per distinct pond
  const makeBodyGame = (bodyFn, pondIdFn = () => null, depthFn = () => 2) => {
    const bg = makeOceanTestGame();
    bg.world = {
      ...bg.world,
      terrainAt: (tx, ty) => (bodyFn(tx, ty) === "none" ? TERRAIN.ROCK : TERRAIN.OCEAN),
      waterBodyAt: bodyFn,
      pondIdAt: pondIdFn,
      waterDepthAt: (tx, ty) => (bodyFn(tx, ty) === "none" ? 0 : depthFn(tx, ty)),
    };
    bg.player.x = 0;
    bg.player.y = 0;
    bg.mobs = [];
    bg.clock = { hours: 12, day: 1, lighting: { darkness: 0 } };
    return bg;
  };
  const pondGame = makeBodyGame(
    (tx, ty) => (tx >= 16 && tx <= 20 && ty >= -2 && ty <= 2 ? "pond" : tx >= -22 && tx <= -18 && ty >= -2 && ty <= 2 ? "pond" : "none"),
    (tx, ty) => (tx >= 16 && tx <= 20 && ty >= -2 && ty <= 2 ? "p1" : tx >= -22 && tx <= -18 && ty >= -2 && ty <= 2 ? "p2" : null),
    () => 1
  );
  for (let i = 0; i < 300; i += 1) {
    pondGame.mobSpawnTimer = 0;
    pondGame.updateSpawner(0.1);
  }
  const pondAquatic = pondGame.mobs.filter((m) => m.aquatic);
  assert(pondAquatic.every((m) => m.type === "small_fish"), "ponds spawn ONLY small_fish");
  assert.equal(pondGame.countPondFish("p1"), 2, "pond p1 capped at 2 fish");
  assert.equal(pondGame.countPondFish("p2"), 2, "pond p2 independently capped at 2 fish");
  assert.equal(pondAquatic.length, 4, "two ponds hold 4 fish total despite ocean cap 30");

  // Lake map: spawns only the 7 allowed types (never manta_ray or glow_jellyfish)
  const lakeGame = makeBodyGame(() => "lake", () => null, () => 2);
  for (let i = 0; i < 400; i += 1) {
    lakeGame.mobs = [];
    lakeGame.mobSpawnTimer = 0;
    lakeGame.updateSpawner(0.1);
    for (const m of lakeGame.mobs) {
      assert(m.type !== "manta_ray" && m.type !== "glow_jellyfish", `lake must never spawn ${m.type}`);
    }
  }

  // Save/load round-trip keeps colorVariant, tamed, saddled, and floor_lantern
  const fish = g.spawnMob("small_fish", 10, 10);
  fish.colorVariant = 3;
  const manta = g.spawnMob("manta_ray", 11, 10);
  manta.tamed = true;
  manta.saddled = true;
  g.placedObjects.set("floor_lantern:5,5", { id: 901, type: "floor_lantern", tx: 5, ty: 5, storageKey: "floor_lantern:5,5", tiles: [{ tx: 5, ty: 5 }] });
  const record = SaveCodec.serializeGame(g);
  const snapshot = record?.snapshot;
  assert(snapshot, "save snapshot produced");
  const nodeState = snapshot.nodes[snapshot.currentNodeIndex].state;
  const snapMobs = nodeState.mobs || [];
  const savedFish = snapMobs.find((m) => m.id === fish.id);
  const savedManta = snapMobs.find((m) => m.id === manta.id);
  const savedLantern = (nodeState.placedObjects || []).find((o) => o.type === "floor_lantern");
  assert.equal(savedFish?.colorVariant, 3, "save preserves small_fish colorVariant");
  assert.equal(savedManta?.tamed, true, "save preserves manta_ray tamed");
  assert.equal(savedManta?.saddled, true, "save preserves manta_ray saddled");
  assert(savedLantern && savedLantern.tx === 5 && savedLantern.ty === 5, "save preserves placed floor_lantern");
});

test("ocean expansion 8: predator view-only hunt, 1-2 fish daily quota/cooldown, sleep/save sync & new manta_ray draw", () => {
  const g = makeOceanTestGame();
  const realPerGameHour = CONFIG.REAL_SECONDS_PER_GAME_DAY / 24;

  // 1) Out-of-view shark/swordfish/anglerfish never attack or chase small_fish
  for (const predType of ["shark", "swordfish", "anglerfish"]) {
    g.mobs = [];
    g.player.x = 0;
    g.player.y = 0;
    const pred = g.spawnMob(predType, 18, 0);
    pred.x = 18.5 * S; // 370px > VIEW_WIDTH/2 (240px)
    pred.y = 0.5 * S;
    pred.attackAt = 0;
    const fish = g.spawnMob("small_fish", 18, 0);
    g.mobs = [pred, fish]; // isolate single fish from schooling mates spawning randomly near view edge
    fish.x = 18.5 * S + 8;
    fish.y = 0.5 * S;
    const hp0 = fish.health;
    assert.equal(g.isMobInView(pred), false, `${predType} starts outside player view`);
    assert.equal(g.findPreySmallFish(pred), null, `${predType} ignores prey when out of view`);
    g.updateMobs(0.1, 10000);
    assert.equal(fish.health, hp0, `out-of-view ${predType} must not bite small_fish`);

    // 2) Even when predator IS inside view, out-of-view small_fish is ignored
    g.player.x = 10 * S;
    g.player.y = 0.5 * S;
    pred.x = 21 * S; // 220px <= 240px (in view)
    pred.y = 0.5 * S;
    fish.x = 23 * S; // 260px > 240px (outside view)
    fish.y = 0.5 * S;
    assert.equal(g.isMobInView(pred), true, `${predType} is in view`);
    assert.equal(g.isMobInView(fish), false, "small_fish is out of view");
    assert.equal(g.findPreySmallFish(pred), null, `${predType} must not target out-of-view small_fish`);
    g.updateMobs(0.1, 11000);
    assert.equal(fish.health, hp0, `${predType} must not bite out-of-view small_fish`);
  }

  // 3) Spawned predator quota is in {1, 2} and both values occur
  const seenQuotas = new Set();
  for (let i = 0; i < 40; i += 1) {
    const p = g.spawnMob("shark", 10, 10);
    assert(p.preyHuntQuota === 1 || p.preyHuntQuota === 2, `preyHuntQuota must be 1 or 2, got ${p.preyHuntQuota}`);
    seenQuotas.add(p.preyHuntQuota);
  }
  assert(seenQuotas.has(1) && seenQuotas.has(2), "predator quota randomly selects both 1 and 2");

  // 4) quota = 1: attacks/kills at most 1 small_fish then enters 24h cooldown and ignores 2nd fish
  g.mobs = [];
  g.player.x = 10.5 * S;
  g.player.y = 14 * S;
  const shark1 = g.spawnMob("shark", 10, 10);
  shark1.x = 10.5 * S;
  shark1.y = 10.5 * S;
  shark1.preyHuntQuota = 1;
  shark1.preyAttackedIds = [];
  shark1.preyHuntCooldownHours = 0;
  shark1.attackAt = 0;
  const f1 = g.spawnMob("small_fish", 10, 10);
  f1.x = 10.5 * S + 8; f1.y = 10.5 * S;
  const f2 = g.spawnMob("small_fish", 10, 10);
  f2.x = 10.5 * S - 8; f2.y = 10.5 * S;
  g.updateMobs(0.05, 20000);
  assert.equal(shark1.preyAttackedIds.length, 1, "quota=1 shark attacks first fish");
  assert.equal(g.findPreySmallFish(shark1)?.id, shark1.preyAttackedIds[0], "quota=1 shark can only finish the already-attacked fish");
  const target1 = f1.health < f1.maxHealth ? f1 : f2;
  const untouched1 = target1 === f1 ? f2 : f1;
  shark1.attackAt = 0;
  target1.x = shark1.x + 8; target1.y = shark1.y;
  g.updateMobs(0.05, 22000);
  assert(target1.dying || target1.health <= 0, "quota=1 shark finishes first fish");
  assert(Math.abs(shark1.preyHuntCooldownHours - 24) < 0.05, "shark enters 24 game-hour cooldown after quota=1 kill");
  untouched1.x = shark1.x + 6; untouched1.y = shark1.y;
  shark1.attackAt = 0;
  assert.equal(g.findPreySmallFish(shark1), null, "cooldown blocks attacking 2nd fish");
  g.updateMobs(0.05, 24000);
  assert.equal(untouched1.health, untouched1.maxHealth, "2nd fish stays unharmed during 24h cooldown");

  // 5) quota = 2: attacks/kills 2 small_fish then ignores 3rd fish
  g.mobs = [];
  const shark2 = g.spawnMob("anglerfish", 10, 10);
  shark2.x = 10.5 * S; shark2.y = 10.5 * S;
  shark2.preyHuntQuota = 2;
  shark2.preyAttackedIds = [];
  shark2.preyHuntCooldownHours = 0;
  shark2.attackAt = 0;
  const a1 = g.spawnMob("small_fish", 10, 10); a1.x = shark2.x + 8; a1.y = shark2.y;
  const a2 = g.spawnMob("small_fish", 10, 10); a2.x = shark2.x + 9; a2.y = shark2.y;
  const a3 = g.spawnMob("small_fish", 10, 10); a3.x = shark2.x + 10; a3.y = shark2.y;
  g.updateMobs(0.05, 30000); // bites a1 (18 dmg -> 12 hp)
  a1.health = 1; shark2.attackAt = 0; a1.x = shark2.x + 8; a1.y = shark2.y;
  g.updateMobs(0.05, 32000); // kills a1, still 1/2 quota -> no cooldown yet
  assert.equal(shark2.preyHuntCooldownHours, 0, "quota=2 does not enter cooldown after 1st kill");
  a2.health = 10; shark2.attackAt = 0; a2.x = shark2.x + 8; a2.y = shark2.y;
  g.updateMobs(0.05, 34000); // kills a2 (2/2 quota) -> enters 24h cooldown
  assert(Math.abs(shark2.preyHuntCooldownHours - 24) < 0.05, "quota=2 enters 24h cooldown after 2nd kill");
  a3.x = shark2.x + 6; a3.y = shark2.y; shark2.attackAt = 0;
  g.updateMobs(0.05, 36000);
  assert.equal(a3.health, a3.maxHealth, "3rd fish remains unharmed after quota=2 cooldown starts");

  // 6) Cooldown stays active after 23 game hours, resumes after 24 (via updateMobs & sleep)
  const savedSpeed = shark2.speed;
  const savedPreySpeed = a3.speed;
  shark2.speed = 0;
  a3.speed = 0;
  g.updateMobs(realPerGameHour * 23, 38000);
  assert(shark2.preyHuntCooldownHours > 0.5 && shark2.preyHuntCooldownHours < 1.5, "23h elapsed leaves ~1h cooldown");
  assert.equal(g.findPreySmallFish(shark2), null, "still cannot hunt at 23h elapsed");
  g.updateMobs(realPerGameHour * 1.1, 40000);
  assert.equal(shark2.preyHuntCooldownHours, 0, "cooldown reaches 0 after 24 game hours");
  shark2.speed = savedSpeed;
  a3.speed = savedPreySpeed;
  a3.x = shark2.x + 8; a3.y = shark2.y;
  assert.equal(g.findPreySmallFish(shark2)?.id, a3.id, "predator resumes hunting after 1 full game day");

  // Sleep advancement also decrements predator cooldown
  shark2.preyHuntCooldownHours = 12;
  g.clock = { day: 1, time: 22 * 3600, hours: 22, phase: { key: "night" } };
  g.firstNightLucianSpawned = true;
  g.keys = new Set();
  g.cancelMining = noop;
  g.sleepOverlay = { hidden: true };
  g.advanceSleepingFarm = noop;
  g.updateAccessories = noop;
  g.closeSleep = noop;
  g.drawMinimap = noop;
  g.syncHud = noop;
  g.trySleep();
  assert(typeof g.finishSleep === "function", "sleep schedules finishSleep");
  g.finishSleep();
  assert.equal(shark2.preyHuntCooldownHours, 4, "8h sleep (22:00 -> 06:00) subtracts 8h from predator cooldown");

  // 7) Save/restore preserves predator hunt cooldown, quota, and attacked IDs
  shark2.preyHuntQuota = 2;
  shark2.preyHuntCooldownHours = 15.5;
  shark2.preyAttackedIds = [77, 88];
  const rec = SaveCodec.serializeGame(g);
  const savedState = rec.snapshot.nodes[rec.snapshot.currentNodeIndex].state;
  const savedPred = savedState.mobs.find((m) => m.id === shark2.id);
  assert.equal(savedPred?.preyHuntCooldownHours, 15.5, "save stores preyHuntCooldownHours");
  assert.equal(savedPred?.preyHuntQuota, 2, "save stores preyHuntQuota");
  assert.deepEqual(savedPred?.preyAttackedIds, [77, 88], "save stores preyAttackedIds");

  // 8) Upgraded drawMantaRay executes cleanly for wild, saddled, and dying states
  const mockCtx = {
    fillStyle: "", strokeStyle: "", lineWidth: 1, lineCap: "butt", lineJoin: "miter",
    save() {}, restore() {}, translate() {}, scale() {}, rotate() {},
    fillRect() {}, strokeRect() {}, beginPath() {}, closePath() {},
    moveTo() {}, lineTo() {}, quadraticCurveTo() {}, bezierCurveTo() {},
    arc() {}, ellipse() {}, fill() {}, stroke() {}, clip() {},
  };
  const renderer = Object.create(Renderer.prototype);
  renderer.ctx = mockCtx;
  renderer.mountedCamelId = null;
  renderer.drawMantaRay(40, 40, 1.2, { id: 1, dirX: 1, saddled: false, dying: false });
  renderer.drawMantaRay(40, 40, 1.8, { id: 2, dirX: -1, saddled: true, dying: false });
  renderer.drawMantaRay(40, 40, 2.4, { id: 3, dirX: 1, saddled: true, dying: true });
});

test("ocean expansion 9: manta_ray ride prevents oxygen drain, supports 4-dir facing, and creative search filters/ranks items", () => {
  // 1) Riding manta_ray in deep ocean prevents oxygen drain and regenerates partial oxygen
  const g = makeOceanTestGame();
  const manta = g.spawnMob("manta_ray", 10, 10);
  manta.tamed = true;
  manta.saddled = true;
  manta.x = g.player.x;
  manta.y = g.player.y;
  g.player.infiniteOxygen = false;
  g.player.oxygen = 4;
  assert.equal(g.mountAnimal(manta), true);
  assert.equal(g.player.mountWaterBreathing, true, "mounting manta_ray enables mountWaterBreathing");

  g.player.updateVitals(3);
  assert.equal(g.player.isDiving, true, "player is still in deep ocean tile");
  assert(g.player.oxygen > 4, "partial oxygen recovers while riding manta_ray");
  g.player.updateVitals(10);
  assert.equal(g.player.oxygen, g.player.maxOxygen, "oxygen reaches and stays at max while riding manta_ray");
  assert.equal(g.player.infiniteOxygen, false, "mountWaterBreathing does not overwrite oxygen_pack infiniteOxygen");

  // Save/restore keeps mountWaterBreathing via syncMountedCamel
  const snap = SaveCodec.serializeGame(g).snapshot;
  g.dismountCamel(true);
  assert.equal(g.player.mountWaterBreathing, false, "dismounting disables mountWaterBreathing");
  g.player.updateVitals(2);
  assert.equal(g.player.oxygen, g.player.maxOxygen - 2, "oxygen drains normally after dismounting");
  g.mountedCamelId = snap.mountedCamelId;
  g.syncMountedCamel();
  assert.equal(g.player.mountWaterBreathing, true, "syncMountedCamel restores mountWaterBreathing on load");

  // 2) 4-directional facing sync & drawMantaRay rotation/flip transforms
  const dirs = [
    [1, 0, "right", 1, 0],
    [-1, 0, "left", -1, 0],
    [0, -1, "up", 0, -1],
    [0, 1, "down", 0, 1],
  ];
  for (const [ax, ay, expectedFacing, exDx, exDy] of dirs) {
    g.player.update(0.05, ax, ay, false);
    g.syncMountedCamel();
    assert.equal(g.player.facing, expectedFacing);
    assert.equal(manta.facing, expectedFacing);
    assert.equal(manta.dirX, exDx);
    assert.equal(manta.dirY, exDy);
  }

  const transforms = [];
  const recCtx = {
    fillStyle: "", strokeStyle: "", lineWidth: 1, lineCap: "butt", lineJoin: "miter",
    save() {}, restore() {}, translate() {},
    scale(sx, sy) { transforms.push(["scale", sx, sy]); },
    rotate(rad) { transforms.push(["rotate", Number(rad.toFixed(4))]); },
    fillRect() {}, strokeRect() {}, beginPath() {}, closePath() {},
    moveTo() {}, lineTo() {}, quadraticCurveTo() {}, bezierCurveTo() {},
    arc() {}, ellipse() {}, fill() {}, stroke() {}, clip() {},
  };
  const r = Object.create(Renderer.prototype);
  r.ctx = recCtx;
  r.mountedCamelId = manta.id;
  for (const f of ["right", "left", "up", "down"]) {
    transforms.length = 0;
    r.mountedFacing = f;
    r.drawMantaRay(40, 40, 0.5, manta);
    if (f === "right") assert.equal(transforms.length, 0, "right orientation uses no flip/rotation");
    if (f === "left") assert.deepEqual(transforms[0], ["scale", -1, 1], "left orientation flips horizontally");
    if (f === "up") assert.deepEqual(transforms[0], ["rotate", Number((-Math.PI / 2).toFixed(4))], "up orientation rotates -90deg");
    if (f === "down") assert.deepEqual(transforms[0], ["rotate", Number((Math.PI / 2).toFixed(4))], "down orientation rotates +90deg");
  }

  // 3) Creative search mode: multi-keyword, description, ID, relevance ranking, empty/no-match
  const allItems = g.searchCreativeItems("");
  assert.equal(allItems.length, Object.keys(ITEMS).length, "empty search returns all items");

  const lanternRes = g.searchCreativeItems("荧光灯笼");
  assert.equal(lanternRes[0]?.id, "floor_lantern", "exact name match ranks first");

  const multiRes = g.searchCreativeItems("魔鬼鱼 烤");
  assert(multiRes.some((i) => i.id === "cooked_manta_wing"), "multi-keyword AND search finds cooked_manta_wing");

  const idRes = g.searchCreativeItems("swordfish_tail");
  assert.equal(idRes[0]?.id, "swordfish_tail", "ID search finds swordfish_tail");

  const descRes = g.searchCreativeItems("占卜");
  assert(descRes.some((i) => i.id === "weather_forecaster"), "description keyword finds weather_forecaster");

  const noneRes = g.searchCreativeItems("不存在的物品xyz999");
  assert.equal(noneRes.length, 0, "non-matching search returns empty array");
});

test("v3 seagrass: harvest, shallow/deep placement, driftwood stacking, swim slowdown, rendering & save round-trip", () => {
  const g = makeGame();
  const features = new Map();
  g.world = {
    depth: 0,
    seed: 0x1a2b3c4d,
    terrainAt: (tx) => (tx <= 0 ? TERRAIN.GRASS : TERRAIN.OCEAN),
    waterDepthAt: (tx) => (tx <= 0 ? 0 : tx <= 2 ? 1 : 2),
    waterBodyAt: (tx) => (tx <= 0 ? "none" : tx <= 2 ? "river" : "ocean"),
    featureAt: (tx, ty) => features.get(`${tx},${ty}`) ?? FEATURE.NONE,
    removeFeatureAt: (tx, ty) => { features.delete(`${tx},${ty}`); },
    entranceAt: () => null,
    isDug: () => false,
    findSpawn: () => ({ tx: 0, ty: 0 }),
    desertRegionAt: () => null,
    desertRegionsInBounds: () => [],
  };
  g.player = new W.Player(g.world);
  g.player.isSupportedTile = (tx, ty) => g.hasWaterSupport(tx, ty);
  g.player.isBlockedTile = (tx, ty) => g.isGroundBlockedForCreature(tx, ty);
  g.player.isBlockedArea = (l, t, r, b) => g.groundAreaBlocked(l, t, r, b);
  g.player.x = 0.5 * S;
  g.player.y = 0.5 * S;
  g.drops = [];
  g.placedObjects = new Map();
  g.placedObjectTiles = new Map();
  g.farm = new W.FarmPlots();
  g.withinRange = () => true;

  // 1) Harvest natural medium & large seagrass
  features.set("2,0", FEATURE.MEDIUM_SEAGRASS);
  features.set("4,0", FEATURE.LARGE_SEAGRASS);
  const medTarget = g.miningTargetAt(2, 0);
  assert.equal(medTarget?.kind, "medium_seagrass");
  assert.equal(g.miningProfile(medTarget.kind).tool, null, "medium seagrass is fastHand (bare hand)");
  g.finishMining(medTarget, true);
  assert.equal(features.has("2,0"), false, "medium seagrass feature removed");
  assert.equal(g.drops.filter((d) => d.itemId === "medium_seagrass").reduce((s, d) => s + d.count, 0), 1, "drops medium_seagrass");

  const lgTarget = g.miningTargetAt(4, 0);
  assert.equal(lgTarget?.kind, "large_seagrass");
  assert.equal(g.miningProfile(lgTarget.kind).tool, null, "large seagrass is fastHand (bare hand)");
  assert(g.miningProfile(lgTarget.kind).duration < g.miningProfile("dirt").duration, "fastHand is faster than wrong tool");
  g.finishMining(lgTarget, true);
  assert.equal(features.has("4,0"), false, "large seagrass feature removed");
  assert.equal(g.drops.filter((d) => d.itemId === "large_seagrass").reduce((s, d) => s + d.count, 0), 1, "drops large_seagrass");

  // 2) Placement validation: shallow & deep water allowed; land, natural seagrass, stacked seagrass & wild rice blocked
  assert.equal(g.placementPlan(ITEMS.medium_seagrass, 0, 0).valid, false, "cannot place seagrass on land");
  assert.equal(g.placementPlan(ITEMS.large_seagrass, 0, 0).valid, false, "cannot place large seagrass on land");
  assert.equal(g.placementPlan(ITEMS.medium_seagrass, 1, 0).valid, true, "medium seagrass allowed in shallow water");
  assert.equal(g.placementPlan(ITEMS.large_seagrass, 1, 0).valid, true, "large seagrass allowed in shallow water");
  assert.equal(g.placementPlan(ITEMS.medium_seagrass, 3, 0).valid, true, "medium seagrass allowed in deep water");
  assert.equal(g.placementPlan(ITEMS.large_seagrass, 3, 0).valid, true, "large seagrass allowed in deep water");

  features.set("1,1", FEATURE.MEDIUM_SEAGRASS);
  assert.equal(g.placementPlan(ITEMS.large_seagrass, 1, 1).valid, false, "cannot place over natural seagrass");
  g.farm.set("2,1", { tx: 2, ty: 1, soil: false, wet: true, dryAge: 0, crop: "rice", growth: 1 });
  assert.equal(g.placementPlan(ITEMS.medium_seagrass, 2, 1).valid, false, "cannot place seagrass over wild rice");

  // 3) Bidirectional coexistence with driftwood + mining priority (driftwood priority 3 before seagrass priority 4)
  assert.equal(g.placementPlan(ITEMS.driftwood, 1, 1).valid, true, "driftwood can sit over natural seagrass");
  const put = (id, tx, ty) => {
    g.inventory.setSlot("equipment", 0, { itemId: id, count: 1 });
    g.selectedSlot = { area: "equipment", index: 0 };
    assert.equal(g.placeSelectedObject(tx, ty), true, `place ${id} at ${tx},${ty}`);
  };
  put("medium_seagrass", 1, 0);
  assert.equal(g.placementPlan(ITEMS.large_seagrass, 1, 0).valid, false, "cannot stack two placed seagrasses");
  assert.equal(g.placementPlan(ITEMS.driftwood, 1, 0).valid, true, "driftwood can sit above placed seagrass");
  put("driftwood", 1, 0);

  put("driftwood", 3, 0);
  assert.equal(g.placementPlan(ITEMS.large_seagrass, 3, 0).valid, true, "seagrass can be placed beneath driftwood");
  put("large_seagrass", 3, 0);

  assert.equal(g.placedObjectAt(1, 0)?.type, "driftwood", "driftwood targeted before medium_seagrass");
  assert.equal(g.placedObjectAt(3, 0)?.type, "driftwood", "driftwood targeted before large_seagrass");
  g.finishObjectMining({ tx: 3, ty: 0 });
  assert.equal(g.placedObjectAt(3, 0)?.type, "large_seagrass", "large_seagrass revealed after removing driftwood");

  // 4) Swim slowdown for player & mobs (0.85 medium, 0.75 large, 1.0 when covered by driftwood)
  put("medium_seagrass", 5, 0);
  put("large_seagrass", 6, 0);
  assert.equal(g.seagrassSpeedFactor(1.5 * S, 0.5 * S), 1, "driftwood over medium seagrass cancels slowdown");
  assert.equal(g.seagrassSpeedFactor(5.5 * S, 0.5 * S), 0.85, "medium seagrass slows swimmers to 0.85x");
  assert.equal(g.seagrassSpeedFactor(6.5 * S, 0.5 * S), 0.75, "large seagrass slows swimmers to 0.75x");
  assert.equal(g.seagrassSpeedFactor(0.5 * S, 0.5 * S), 1, "land has no seagrass slowdown");

  // Verify actual player displacement in water with vs without large seagrass
  g.player.x = 7.2 * S; g.player.y = 0.5 * S;
  g.player.seagrassSpeed = g.seagrassSpeedFactor(g.player.x, g.player.y);
  g.player.update(0.05, 1, 0, false);
  const dxClear = g.player.x - 7.2 * S;

  g.player.x = 6.2 * S; g.player.y = 0.5 * S;
  g.player.seagrassSpeed = g.seagrassSpeedFactor(g.player.x, g.player.y);
  g.player.update(0.05, 1, 0, false);
  const dxLarge = g.player.x - 6.2 * S;
  assert(Math.abs(dxLarge / dxClear - 0.75) < 0.02, `player swim slowdown ratio expected ~0.75, got ${(dxLarge / dxClear).toFixed(3)}`);

  // Verify actual mob displacement (park player safely on land first to avoid player-mob collision)
  g.player.x = 0.5 * S; g.player.y = 0.5 * S;
  const fishClear = g.spawnMob("small_fish", 7, 0);
  fishClear.x = 7.2 * S; fishClear.y = 0.5 * S;
  g.moveMob(fishClear, 1, 0, 0.05);
  const mClear = fishClear.x - 7.2 * S;

  const fishSlow = g.spawnMob("small_fish", 6, 0);
  fishSlow.x = 6.2 * S; fishSlow.y = 0.5 * S;
  g.moveMob(fishSlow, 1, 0, 0.05);
  const mSlow = fishSlow.x - 6.2 * S;
  assert(Math.abs(mSlow / mClear - 0.75) < 0.02, `mob swim slowdown ratio expected ~0.75, got ${(mSlow / mClear).toFixed(3)}`);

  // 5) Renderer smoke test for drawSeagrass, drawSeagrassFixtures & drawFixedObject
  let ops = 0;
  const mockCtx = {
    fillStyle: "", strokeStyle: "", lineWidth: 1, lineCap: "butt", lineJoin: "miter", globalAlpha: 1,
    save() {}, restore() {}, translate() {}, scale() {}, rotate() {},
    fillRect() { ops += 1; }, strokeRect() { ops += 1; },
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {},
    quadraticCurveTo() {}, bezierCurveTo() {}, arc() {}, ellipse() {},
    fill() { ops += 1; }, stroke() { ops += 1; },
  };
  const r = Object.create(Renderer.prototype);
  r.ctx = mockCtx;
  r.buildingsAt = () => [];
  r.drawSeagrass(20, 20, false, 1.2, 5, 0);
  r.drawSeagrass(40, 20, true, 1.2, 6, 0);
  assert(ops > 0, "drawSeagrass emitted draw calls");
  const prevOps = ops;
  r.drawSeagrassFixtures([...g.placedObjects.values()], 0, 0, 1.5);
  assert(ops > prevOps, "drawSeagrassFixtures rendered placed seagrass");
  const prevOps2 = ops;
  r.drawFixedObject({ type: "medium_seagrass", tx: 5, ty: 0 }, 0, 0, 1.5);
  r.drawFixedObject({ type: "large_seagrass", tx: 6, ty: 0 }, 0, 0, 1.5);
  assert(ops > prevOps2, "drawFixedObject rendered both seagrass types");

  // 6) SaveCodec round-trip preserves placed seagrass & driftwood coexistence
  const record = SaveCodec.serializeGame(g, { id: "seagrass-test", name: "Seagrass" });
  const restored = makeGame();
  restored.world = g.world;
  SaveCodec.restoreGame(restored, record);
  const stackAt10 = restored.objectsAt(1, 0).map((o) => o.type).sort();
  assert.equal(stackAt10.join(","), "driftwood,medium_seagrass", "coexisting driftwood + medium_seagrass persisted");
  assert(restored.objectsAt(6, 0).some((o) => o.type === "large_seagrass"), "large_seagrass persisted");
});

console.log(`\nDesert suite: ${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
