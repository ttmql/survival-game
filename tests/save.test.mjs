import vm from "node:vm";
import assert from "node:assert/strict";
import { loadScripts } from "./load-game.mjs";

const context = vm.createContext({
  console,
  performance,
  Math,
  Date,
  Uint8Array,
  JSON,
  document: {
    readyState: "loading",
    body: { classList: { toggle() {}, add() {}, remove() {} } },
    addEventListener() {},
  },
});

const W = loadScripts(context, [
  "config",
  "buildings",
  "time",
  "world",
  "inventory",
  "player",
  "summoner",
  "caves",
  "save",
  "game",
]);

function makeGame(worldOptions = {}) {
  const g = Object.create(W.Game.prototype);
  Object.assign(g, {
    sessionMode: "survival",
    gameMode: "survival",
    seedText: "存档测试",
    seed: 0x12345678,
    weatherSeed: 4242,
    clock: new W.GameClock(),
    inventory: new W.Inventory(),
    placedObjects: new Map(),
    placedObjectTiles: new Map(),
    activeRespawnSteles: new Set(),
    explored: new W.ExploredChunks(),
    exploredRadius: 18,
    drops: [],
    mobs: [],
    projectiles: [],
    giftEffects: [],
    waterEffects: [],
    instantiatedStructures: new Set(),
    desertVaults: new Map(),
    mountedCamelId: null,
    keys: new Set(),
    heldSlotIndex: 0,
    placedObjectSequence: 0,
    dropSequence: 0,
    mobSequence: 0,
    skillTime: 0,
    elapsed: 0,
    reviveReady: 0,
    satietyGraceRemaining: 2,
    firstNightLucianSpawned: false,
    firstNightLucianHour: 21,
    lucianSpawnNights: new Set(),
    skillKeyPreferences: new Map(),
    skillReadyAtByItem: new Map(),
    mobSpawnTimer: 0.8,
    isDead: false,
    paused: false,
    sleeping: false,
    renderer: { setWorld() {} },
    audio: null,
    updateModeUI() {},
    renderInventory() {},
    syncHeldStats() {},
    syncHud() {},
    drawMinimap() {},
    cancelMining() {},
    releaseMiningPointer() {},
    clearFoodPress() {},
    hideItemDetails() {},
    closeGamePanels() {},
    closeSleep() {},
    closeDeath() {},
    showToast() {},
  });
  g.world = W.World.createWorld(g.seed, null, worldOptions);
  g.initFarming();
  g.player = new W.Player(g.world);
  g.player.isBlockedTile = (tx, ty) => g.isGroundBlockedForCreature(tx, ty);
  g.player.isSupportedTile = (tx, ty) => g.hasWaterSupport(tx, ty);
  g.player.isBlockedArea = (l, t, r, b) => g.groundAreaBlocked(l, t, r, b);
  g.lastPlayerSafe = { x: g.player.x, y: g.player.y };
  g.summoner = new W.SummonerBracelet(g);
  g.caves = new W.Caves.CaveTree(g);
  g.revealExplored(g.player.tileX, g.player.tileY);
  return g;
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log("  ok  " + name);
}

await test("SaveStore CRUD, newest-first ordering and cascade backup deletion", async () => {
  const store = W.createSaveStore(W.createMemorySaveBackend());
  await store.putSave({
    id: "save_a",
    name: "旧世界",
    sessionMode: "survival",
    gameMode: "survival",
    seed: 1,
    seedText: "SEED_A",
    createdAt: 1000,
    updatedAt: 1000,
    summary: { day: 1, exploredCount: 10 },
    snapshot: { clock: { day: 1, time: 0 } },
  });
  await store.createBackup("save_a", "初始备份");
  await store.putSave({
    id: "save_b",
    name: "新世界",
    sessionMode: "hardcore",
    gameMode: "hardcore",
    seed: 2,
    seedText: "SEED_B",
    createdAt: 2000,
    updatedAt: 3000,
    summary: { day: 3, exploredCount: 99 },
    snapshot: { clock: { day: 3, time: 120 } },
  });

  const list = await store.listSaves();
  assert.equal(list.length, 2);
  assert.equal(list[0].id, "save_b");
  assert.equal(list[1].id, "save_a");
  assert.equal(list[1].summary.backupCount, 1);

  await store.deleteSave("save_a");
  const afterDelete = await store.listSaves();
  assert.equal(afterDelete.length, 1);
  assert.equal(afterDelete[0].id, "save_b");
  assert.equal((await store.listBackups("save_a")).length, 0);
});

await test("multiple historical backups do not overwrite each other and support selective restore", async () => {
  const store = W.createSaveStore(W.createMemorySaveBackend());
  await store.putSave({
    id: "save_multi",
    name: "多备份实验",
    sessionMode: "survival",
    gameMode: "survival",
    seed: 7,
    seedText: "MULTI",
    createdAt: 1000,
    updatedAt: 1000,
    summary: { day: 1, timeFormatted: "06:00", health: 100, exploredCount: 20 },
    snapshot: { clock: { day: 1, time: 21600 }, player: { health: 100 } },
  });
  const bak1 = await store.createBackup("save_multi", "第一天");

  await store.putSave({
    id: "save_multi",
    name: "多备份实验",
    sessionMode: "survival",
    gameMode: "survival",
    seed: 7,
    seedText: "MULTI",
    updatedAt: 2000,
    summary: { day: 3, timeFormatted: "12:00", health: 45, exploredCount: 60 },
    snapshot: { clock: { day: 3, time: 43200 }, player: { health: 45 } },
  });
  const bak2 = await store.createBackup("save_multi", "第三天");

  await store.putSave({
    id: "save_multi",
    name: "多备份实验",
    sessionMode: "survival",
    gameMode: "survival",
    seed: 7,
    seedText: "MULTI",
    updatedAt: 3000,
    summary: { day: 5, timeFormatted: "18:00", health: 10, exploredCount: 120 },
    snapshot: { clock: { day: 5, time: 64800 }, player: { health: 10 } },
  });
  const bak3 = await store.createBackup("save_multi", "第五天");

  const backups = await store.listBackups("save_multi");
  assert.equal(backups.length, 3);
  assert.deepEqual(Array.from(backups, (b) => b.id), [bak3.id, bak2.id, bak1.id]);

  // Restore to backup #1 without losing newer backups.
  const restored1 = await store.restoreBackup("save_multi", bak1.id);
  assert.equal(restored1.snapshot.clock.day, 1);
  assert.equal(restored1.snapshot.player.health, 100);
  assert.equal(restored1.summary.backupCount, 3);
  assert.equal((await store.listBackups("save_multi")).length, 3);

  // Restore to backup #2 afterwards.
  const restored2 = await store.restoreBackup("save_multi", bak2.id);
  assert.equal(restored2.snapshot.clock.day, 3);
  assert.equal(restored2.snapshot.player.health, 45);

  // Delete single backup updates backupCount accurately.
  await store.deleteBackup("save_multi", bak2.id);
  const current = await store.getSave("save_multi");
  assert.equal(current.summary.backupCount, 2);
  assert.deepEqual(Array.from(await store.listBackups("save_multi"), (b) => b.id), [bak3.id, bak1.id]);
});

await test("full save round-trip preserves animals, monsters, inventory, fixtures, farm and multi-level caves", async () => {
  const g = makeGame();
  g.setGameMode("hardcore");
  g.sessionMode = "hardcore";
  g.currentSaveId = "save_rt";
  g.currentSaveName = "极境求生";
  g.currentSaveCreatedAt = 1000;
  g.clock.day = 4;
  g.clock.setTimeOfDay(19.5);
  g.elapsed = 123.4;

  // Player position, vitals & status effects.
  const px = g.player.tileX;
  const py = g.player.tileY;
  g.player.x = (px + 1.5) * W.CONFIG.TILE_SIZE;
  g.player.y = (py - 0.5) * W.CONFIG.TILE_SIZE;
  g.lastPlayerSafe = { x: g.player.x, y: g.player.y };
  g.player.facing = "left";
  g.player.health = 63;
  g.player.oxygen = 7.5;
  g.player.satiety = 82;
  g.player.applyPoison(12, 1.5, W.ITEMS.raw_pork);
  g.player.applyHallucination(0.8);

  // Inventory & skill config.
  g.inventory.setSlot("equipment", 0, { itemId: "diamond_sword", count: 1, durability: 500, skillReadyAt: 4 });
  g.inventory.setSlot("equipment", 1, { itemId: "summoner_bracelet", count: 1, durability: 20 });
  g.inventory.setSlot("backpack", 3, { itemId: "cooked_beef", count: 14 });
  g.inventory.setSlot("accessories", 0, { itemId: "lantern", count: 1, durability: 777 });
  g.skillKeyPreferences.set("summoner_bracelet", "KeyQ");
  g.skillReadyAtByItem.set("summoner_bracelet", 25);
  g.heldSlotIndex = 1;
  g.summoner.selection = "teleport";
  g.summoner.time = 12.5;
  g.summoner.barrierUntil = 17;

  // Surface edits, fixtures, stele & farming.
  g.world.markDug(px + 2, py);
  g.world.removeFeatureAt(px + 3, py);
  const chest = g.addPlacedObject(W.ITEMS.storage_chest, px + 1, py + 1, [{ tx: px + 1, ty: py + 1 }]);
  chest.storage[0] = { itemId: "gold", count: 9 };
  const furnace = g.addPlacedObject(W.ITEMS.furnace, px - 1, py + 1, [{ tx: px - 1, ty: py + 1 }]);
  furnace.fuel = 4;
  const stele = g.addPlacedObject(W.ITEMS.respawn_stele, px, py + 2, [{ tx: px, ty: py + 2 }]);
  g.activateRespawnStele(stele);
  g.farm.set(`${px + 2},${py + 2}`, { tx: px + 2, ty: py + 2, soil: true, wet: true, dryAge: 0, crop: "wheat", growth: 2.25 });

  // Surface drops & mobs (animals + monsters) with distinct stats.
  g.spawnDrop("iron", 3, px + 4, py);
  const pig = g.spawnMob("pig", px + 5, py + 1);
  pig.health = 65;
  pig.manureHoursRemaining = 4.2;
  const cow = g.spawnMob("cow", px - 4, py + 2);
  cow.health = 88;
  const nailong = g.spawnMob("nailong", px + 6, py - 2);
  nailong.health = 42;
  nailong.aggro = true;
  nailong.laughCooldown = 2.75;
  const zombie = g.spawnMob("zombie", px - 5, py - 3);
  zombie.health = 51;
  zombie.approachingPlayer = true;

  // Enter level 1 cave via debug door at (2,1), add cave mob and quenched state, save inside cave.
  const door = { tx: px + 2, ty: py + 1, to: 1 };
  const prevEntranceAt = g.world.entranceAt;
  g.world.entranceAt = (x, y) => (x === door.tx && y === door.ty ? door : prevEntranceAt(x, y));
  g.player.x = (door.tx + 0.5) * W.CONFIG.TILE_SIZE;
  g.player.y = (door.ty + 0.5) * W.CONFIG.TILE_SIZE;
  assert.equal(g.caves.enter(), true);
  assert.equal(g.world.depth, 1);

  const caveSpider = g.spawnMob("spider", g.player.tileX + 3, g.player.tileY);
  caveSpider.health = 47;
  caveSpider.provoked = true;
  g.world.markDug(g.player.tileX + 1, g.player.tileY);
  g.caves.recordDeath({ tx: door.tx, ty: door.ty });

  // Serialize to pure JSON and restore into a fresh Game instance.
  const rawRecord = JSON.parse(JSON.stringify(W.SaveCodec.serializeGame(g)));
  const g2 = makeGame();
  const outcome = W.SaveCodec.restoreGame(g2, rawRecord);
  assert.equal(outcome.removedItems, 0);
  assert.equal(outcome.removedMobs, 0);

  // Check active cave depth and cave entities.
  assert.equal(g2.world.depth, 1);
  assert.equal(g2.gameMode, "hardcore");
  assert.equal(g2.seedText, "存档测试");
  assert.equal(g2.clock.day, 4);
  assert.equal(Math.round(g2.clock.hours * 10) / 10, 19.5);
  assert.equal(g2.player.health, 63);
  assert.equal(g2.player.oxygen, 7.5);
  assert.equal(g2.player.satiety, 82);
  assert.ok(g2.player.poisonRemainingHours > 1.4);
  assert.ok(g2.player.hallucinationRemainingHours > 0.7);
  assert.equal(g2.inventory.equipment[0].itemId, "diamond_sword");
  assert.equal(g2.inventory.equipment[0].durability, 500);
  assert.equal(g2.inventory.backpack[3].count, 14);
  assert.equal(g2.inventory.accessories[0].durability, 777);
  assert.equal(g2.skillKeyPreferences.get("summoner_bracelet"), "KeyQ");
  assert.equal(g2.heldSlotIndex, 1);
  assert.equal(g2.summoner.selection, "teleport");
  assert.equal(g2.summoner.barrierUntil, 17);
  assert.equal(g2.world.isDug(g2.player.tileX + 1, g2.player.tileY), true);
  assert.equal(g2.mobs.length, 1);
  assert.equal(g2.mobs[0].type, "spider");
  assert.equal(g2.mobs[0].health, 47);
  assert.equal(g2.mobs[0].provoked, true);

  // Ascend back to surface via cave exit door and confirm exact surface animals & monsters remain intact!
  assert.equal(g2.caves.enter(), true);
  assert.equal(g2.world.depth || 0, 0);
  assert.equal(g2.world.isDug(px + 2, py), true);
  assert.equal(g2.world.featureAt(px + 3, py), W.FEATURE.NONE);
  assert.equal(g2.placedObjectAt(px + 1, py + 1).storage[0].itemId, "gold");
  assert.equal(g2.placedObjectAt(px - 1, py + 1).fuel, 4);
  assert.equal(g2.activeRespawnSteles.size, 1);
  assert.equal(g2.farm.get(`${px + 2},${py + 2}`).crop, "wheat");
  assert.equal(g2.farm.get(`${px + 2},${py + 2}`).growth, 2.25);
  assert.equal(g2.drops.length, 1);
  assert.equal(g2.drops[0].itemId, "iron");
  assert.equal(g2.drops[0].count, 3);

  const byType = new Map(g2.mobs.map((m) => [m.type, m]));
  assert.deepEqual([...byType.keys()].sort(), ["cow", "nailong", "pig", "zombie"]);
  assert.equal(byType.get("pig").health, 65);
  assert.equal(byType.get("pig").manureHoursRemaining, 4.2);
  assert.equal(byType.get("cow").health, 88);
  assert.equal(byType.get("nailong").health, 42);
  assert.equal(byType.get("nailong").aggro, true);
  assert.equal(byType.get("nailong").laughCooldown, 2.75);
  assert.equal(byType.get("zombie").health, 51);
  assert.equal(byType.get("zombie").approachingPlayer, true);
  assert.equal(byType.get("nailong").x, nailong.x);
  assert.equal(byType.get("cow").y, cow.y);
});

await test("Scheme A freezes explored chunk versions on v1 while unexplored chunks use newer worldGenVersion", async () => {
  const g = makeGame({ genVersion: 1 });
  const cx = Math.floor(g.player.tileX / W.CONFIG.CHUNK_SIZE);
  const cy = Math.floor(g.player.tileY / W.CONFIG.CHUNK_SIZE);
  assert.equal(g.world.getChunkGenVersion(cx, cy), 1);

  // Explore a neighbouring offset chunk (+3, 0).
  g.revealExplored((cx + 3) * W.CONFIG.CHUNK_SIZE + 2, cy * W.CONFIG.CHUNK_SIZE + 2);
  assert.equal(g.world.getChunkGenVersion(cx + 3, cy), 1);

  const saved = JSON.parse(JSON.stringify(W.SaveCodec.serializeGame(g)));
  const gFuture = makeGame({ genVersion: 1 });
  W.SaveCodec.restoreGame(gFuture, saved, { currentGenVersion: 2 });

  // Explored chunks stay frozen at v1, while far unexplored chunk takes v2!
  assert.equal(gFuture.world.genVersion, 2);
  assert.equal(gFuture.world.getChunkGenVersion(cx, cy), 1);
  assert.equal(gFuture.world.getChunkGenVersion(cx + 3, cy), 1);
  assert.equal(gFuture.world.getChunkGenVersion(cx + 30, cy + 30), 2);
});

await test("saves desert biome state, desert_well subworld, mounted camel and desert buffs across restore", async () => {
  const g = makeGame();
  const region = g.world.desertRegionsInBounds(-900, -900, 900, 900)[0];
  g.player.applySatietyLock(10.5);
  g.player.applySpeedBoost(0.75, 1.3);
  g.mountedCamelId = 42;
  g.mobs.push({
    id: 42,
    type: "camel",
    name: "骆驼",
    monster: false,
    aquatic: false,
    tamed: true,
    staying: false,
    saddled: true,
    x: g.player.x,
    y: g.player.y,
    health: 175,
    maxHealth: 200,
    speed: 46,
    oxygen: 10,
    maxOxygen: 10,
  });

  // Also test a desert_well child node
  const wellWorld = W.Caves.generateDesertWell(g.seed, 1);
  const wellNode = {
    depth: 1,
    seed: g.seed,
    kind: "desert_well",
    theme: "desert_well",
    parent: g.caves?.current || null,
    children: new Map(),
    hour: 1,
    left: performance.now(),
    skillTime: 0,
    state: W.LevelState.create(wellWorld),
  };
  g.caves = new W.Caves.CaveTree(g);
  g.caves.nodes = [
    {
      depth: 0,
      seed: g.seed,
      kind: null,
      theme: null,
      parent: null,
      children: new Map([[`${region.well.tx},${region.well.ty}`, wellNode]]),
      hour: 0,
      left: performance.now(),
      skillTime: 0,
      state: null,
    },
    wellNode,
  ];
  wellNode.parent = g.caves.nodes[0];
  g.caves.current = g.caves.nodes[0];

  const saved = JSON.parse(JSON.stringify(W.SaveCodec.serializeGame(g)));
  const g2 = makeGame();
  W.SaveCodec.restoreGame(g2, saved);

  assert.equal(g2.player.satietyLockHours, 10.5);
  assert.equal(g2.player.speedBoostRemainingHours, 0.75);
  assert.equal(g2.player.speedBoostFactor, 1.3);
  assert.equal(g2.mountedCamelId, 42);
  const camel = g2.mobs.find((m) => m.id === 42);
  assert(camel && camel.tamed && camel.saddled && camel.health === 175);
  assert.equal(g2.caves.nodes[1].kind, "desert_well");
  assert.equal(g2.caves.nodes[1].state.world.kind, "desert_well");
  assert.equal(g2.caves.nodes[1].state.world.noMonsters, true);
});

await test("migrateSnapshot safely cleans deleted items and mobs and salvages items from deleted containers", async () => {
  const g = makeGame();
  g.inventory.setSlot("equipment", 0, { itemId: "old_skill_item", count: 1 });
  g.inventory.setSlot("equipment", 1, { itemId: "deleted_axe_v0", count: 1, durability: 10 });
  g.inventory.setSlot("backpack", 0, { itemId: "deleted_snack", count: 5 });
  g.inventory.accessories[0] = { itemId: "deleted_ring", count: 1, durability: 3 };
  g.skillKeyPreferences.set("old_skill_item", "Digit3");
  g.skillKeyPreferences.set("deleted_axe_v0", "Digit4");
  g.spawnDrop("deleted_gem", 2, 1, 1);
  g.farm.set("2,2", { tx: 2, ty: 2, soil: true, wet: false, crop: "deleted_crop", growth: 1 });
  g.spawnMob("cow", 3, 3);

  const record = W.SaveCodec.serializeGame(g);
  record.snapshot.nodes[0].state.placedObjects.push({
    id: 999,
    type: "storage_chest",
    itemId: "deleted_chest_v0",
    tx: 4,
    ty: 4,
    tiles: [{ tx: 4, ty: 4 }],
    storageKey: "4,4",
    open: false,
    storage: [
      { itemId: "wood", count: 5 },
      { itemId: "deleted_trinket", count: 1 },
      null,
    ],
  });
  record.snapshot.nodes[0].state.mobs.push({
    id: 888,
    type: "removed_dragon",
    x: 90,
    y: 90,
    health: 200,
    maxHealth: 200,
  });

  const { snapshot, removedItems, removedMobs } = W.SaveCodec.migrateSnapshot(record.snapshot, {
    itemMigrations: { old_skill_item: "stone_sword" },
  });

  assert.equal(snapshot.inventory.equipment[0].itemId, "stone_sword");
  assert.equal(snapshot.inventory.equipment[1], null);
  assert.equal(snapshot.inventory.backpack[0], null);
  assert.equal(snapshot.inventory.accessories[0], null);
  assert.deepEqual(JSON.parse(JSON.stringify(snapshot.skillKeyPreferences)), [["stone_sword", "Digit3"]]);
  assert.equal(snapshot.nodes[0].state.placedObjects.length, 0);
  // Deleted drop skipped + valid wood from deleted chest salvaged into drops!
  assert.deepEqual(Array.from(snapshot.nodes[0].state.drops, (d) => ({ itemId: d.itemId, count: d.count })), [
    { itemId: "wood", count: 5 },
  ]);
  // Farm soil kept even though deleted crop was cleared.
  assert.equal(snapshot.nodes[0].state.farm[0][1].soil, true);
  assert.equal(snapshot.nodes[0].state.farm[0][1].crop, undefined);
  assert.equal(removedItems, 7);
  assert.equal(removedMobs, 1);
  assert.deepEqual(Array.from(snapshot.nodes[0].state.mobs, (m) => m.type), ["cow"]);

  // Full restore must succeed without error.
  const target = makeGame();
  const res = W.SaveCodec.restoreGame(target, { ...record, snapshot });
  assert.equal(res.removedItems, 0);
  assert.equal(target.inventory.equipment[0].itemId, "stone_sword");
  assert.equal(target.drops.length, 1);
  assert.equal(target.drops[0].itemId, "wood");
  assert.equal(target.mobs.length, 1);
  assert.equal(target.mobs[0].type, "cow");
});

console.log(`${passed} save system checks passed`);
