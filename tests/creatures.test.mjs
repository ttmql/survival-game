// Integration checks exercise the real Game methods without starting the DOM UI.
import vm from "node:vm";
import assert from "node:assert/strict";
import { loadScripts } from "./load-game.mjs";

const context = vm.createContext({ console, performance, Math: Object.create(Math), document: { readyState: "loading", addEventListener() {} } });
const W = loadScripts(context, ["config", "buildings", "time", "inventory", "player", "game"]);
const Game = W.Game;
let passed = 0;
function test(name, fn) { fn(); passed++; console.log(`  ok  ${name}`); }
function game() {
  const g = Object.create(Game.prototype);
  Object.assign(g, {
    player: new W.Player({ findSpawn: () => ({ tx: 0, ty: 0 }), terrainAt: () => W.TERRAIN.GRASS }),
    inventory: new W.Inventory(), mobs: [], mobSequence: 0, selectedSlot: null,
    clock: { hours: 22, day: 2 }, drops: [], isDead: false, audio: null,
    mobCanOccupy: () => true, updateSpawner() {}, renderInventory() {}, syncHeldStats() {}, hideItemDetails() {},
    showToast() {}, spawnDrop(...drop) { this.drops.push(drop); },
  });
  return g;
}
test("pig and spider have 100 health and share animal/monster damage behavior", () => {
  const g = game();
  const pig = g.spawnMob("pig", 3, 0), spider = g.spawnMob("spider", 4, 0);
  let animalSound = 0, monsterSound = 0;
  g.audio = { playAnimalHurt() { animalSound++; }, playMonsterHurt() { monsterSound++; } };
  assert.equal(pig.health, 100); assert.equal(spider.health, 100);
  g.damageMob(pig, 5); g.damageMob(spider, 5);
  assert.equal(animalSound, 1); assert.equal(monsterSound, 1);
  assert.ok(pig.fleeUntil > performance.now()); assert.equal(spider.aggro, true);
});
test("pig produces manure on its game clock and never while dying", () => {
  const g = game(), pig = g.spawnMob("pig", 3, 0);
  assert.ok(pig.manureHoursRemaining >= 12 && pig.manureHoursRemaining <= 24);
  pig.manureHoursRemaining = 0.001;
  g.updateMobs(0.05, performance.now());
  assert.equal(g.drops[0][0], "animal_manure"); assert.equal(g.drops.length, 1);
  pig.dying = true; pig.deathStartedAt = performance.now(); pig.manureHoursRemaining = 0;
  g.updateMobs(0.05, performance.now()); assert.equal(g.drops.length, 1);
});
test("kills drop pork/spider legs but sun deaths do not", () => {
  const g = game();
  for (const [type, expected] of [["pig", "raw_pork"], ["spider", "spider_leg"]]) {
    const mob = g.spawnMob(type, 3, 0); g.finishMobDeath(mob);
    assert.equal(g.drops.at(-1)[0], expected);
  }
  const mob = g.spawnMob("spider", 3, 0); mob.deathSource = "sun";
  g.finishMobDeath(mob); assert.equal(g.drops.length, 2);
});
test("spider lands one tile from the player, animates, and respects cooldown", () => {
  const g = game(), spider = g.spawnMob("spider", 4, 0);
  assert.equal(g.trySpiderJump(spider), true);
  g.updateSpiderJump(spider, 0.2); assert.ok(spider.jump);
  g.updateSpiderJump(spider, 0.2); assert.equal(spider.jump, null);
  assert.equal(Math.hypot(spider.x - g.player.x, spider.y - g.player.y), W.CONFIG.TILE_SIZE);
  spider.x = 90; assert.equal(g.trySpiderJump(spider), false);
});
test("spider cannot jump across blockers or continue through newly placed blockers", () => {
  const g = game(), spider = g.spawnMob("spider", 4, 0);
  g.mobCanOccupy = x => x < 45 || x > 65;
  assert.equal(g.trySpiderJump(spider), false);
  g.mobCanOccupy = () => true; assert.equal(g.trySpiderJump(spider), true);
  g.mobCanOccupy = x => x > 65;
  g.updateSpiderJump(spider, 0.4);
  assert.equal(spider.x, 90); assert.equal(spider.jump, null);
  spider.jumpCooldown = 0; spider.x = 150;
  assert.equal(g.trySpiderJump(spider), false);
});
test("raw pork probability, slow duration, cooked food and two-hour grace", () => {
  for (const [random, slowed] of [[0.69, true], [0.7, false]]) {
    context.Math.random = () => random;
    const g = game(); g.player.satiety = 70; g.inventory.addItem("raw_pork", 1);
    g.eatFood("equipment", 0);
    assert.equal(g.player.satiety, 100); assert.equal(g.satietyGraceRemaining, 2);
    assert.equal(g.player.speedFactor, slowed ? 0.5 : 1);
    if (slowed) { g.player.updateEffects(2); assert.equal(g.player.speedFactor, 1); }
  }
  const g = game(); g.player.satiety = 20; g.inventory.addItem("cooked_pork", 1);
  g.eatFood("equipment", 0); assert.equal(g.player.satiety, 80);
});
test("spider leg removes 30 health and triggers death at zero", () => {
  const g = game(); let deaths = 0; g.die = () => deaths++;
  g.inventory.addItem("spider_leg", 2); g.eatFood("equipment", 0);
  assert.equal(g.player.health, 70);
  g.player.health = 20; g.eatFood("equipment", 0);
  assert.equal(g.player.health, 0); assert.equal(deaths, 1);
});
test("furnace cooks pork from either inventory area and consumes fuel", () => {
  for (const area of ["equipment", "backpack"]) {
    const g = game(); g.furnaceObject = { fuel: 1 }; g.furnaceFeedback = {};
    g.renderFurnace = () => {};
    g.inventory.setSlot(area, 0, { itemId: "raw_pork", count: 1 });
    g.useFurnaceSlot(area, 0);
    assert.equal(g.inventory.countItem("raw_pork"), 0);
    assert.equal(g.inventory.countItem("cooked_pork"), 1); assert.equal(g.furnaceObject.fuel, 0);
  }
});
test("enderman stays neutral until its real silhouette is hovered, including the head", () => {
  const g = game(), mob = g.spawnMob("enderman", 4, 0);
  g.wanderMob = () => {}; g.canMonsterAggro = () => true;
  assert.equal(mob.health, 90);
  g.updateMobs(0, 0); assert.equal(mob.aggro, false); assert.equal(g.player.health, 100);
  g.pointerInside = true;
  g.getPointerWorldPosition = () => ({ x: mob.x, y: mob.y - 12 });
  g.storageOpen = true; g.updateMobs(0, 0); assert.equal(mob.provoked, false);
  g.storageOpen = false;
  // Empty space between the legs or above the head is not the model.
  g.getPointerWorldPosition = () => ({ x: mob.x, y: mob.y + 3 });
  g.updateMobs(0, 0); assert.equal(mob.provoked, false);
  g.getPointerWorldPosition = () => ({ x: mob.x, y: mob.y - 26 });
  g.updateMobs(0, 0);
  assert(mob.provoked); assert(mob.aggro); assert.equal(g.player.health, 70);
  assert.equal(mob.x, g.player.x); assert.equal(mob.y, g.player.y - 20);
});

test("only player damage provokes enderman, with immediate blink and no retaliation after lethal damage", () => {
  const g = game(), mob = g.spawnMob("enderman", 4, 0);
  g.canMonsterAggro = () => true;
  g.damageMob(mob, 10, "monster"); assert.equal(mob.provoked, false); assert.equal(g.player.health, 100);
  g.damageMob(mob, 10); assert(mob.provoked); assert.equal(g.player.health, 70); assert.equal(mob.health, 70);
  const dying = g.spawnMob("enderman", 5, 0);
  g.damageMob(dying, 90); assert(dying.dying); assert.equal(g.player.health, 70);
});

test("enderman blinks behind all four facings and updates collision safe position", () => {
  for (const [facing, x, y] of [["down", 10, -10], ["up", 10, 30], ["left", 30, 10], ["right", -10, 10]]) {
    const g = game(), mob = g.spawnMob("enderman", 4, 0);
    g.canMonsterAggro = () => true; g.player.facing = facing; g.provokeEnderman(mob, 0);
    assert.equal(mob.x, x); assert.equal(mob.y, y);
    assert.equal(mob.lastSafeX, x); assert.equal(mob.lastSafeY, y);
    assert.equal(mob.blinkCooldown, 8); assert.equal(mob.attackAt, 1000);
  }
});

test("enderman repeats its skill at eight simulation seconds and keeps normal melee between blinks", () => {
  const g = game(), mob = g.spawnMob("enderman", 4, 0);
  g.canMonsterAggro = () => true; g.moveMob = () => {}; g.player.health = 1000;
  g.provokeEnderman(mob, 0); assert.equal(g.player.health, 970);
  g.player.facing = "right";
  g.updateMobs(1, 1000); assert.equal(g.player.health, 940); assert.equal(mob.blinkCooldown, 7);
  mob.attackAt = Infinity;
  g.updateMobs(6.99, 7990); assert.equal(mob.x, 10); assert.equal(g.player.health, 940);
  g.updateMobs(0.02, 8010); assert.equal(mob.x, -10); assert.equal(mob.y, 10);
  assert.equal(g.player.health, 910); assert.equal(mob.blinkCooldown, 8);
});

test("enderman teleports past intervening walls and searches beyond occupied adjacent cells", () => {
  const g = game(), mob = g.spawnMob("enderman", 4, 0);
  g.canMonsterAggro = () => true; mob.aggro = true;
  g.mobCanOccupy = x => x < 45 || x > 65;
  assert(g.tryEndermanBlink(mob, 0)); assert.equal(mob.x, 10); assert.equal(mob.y, -10);
  mob.x = 90; mob.y = 10; mob.blinkCooldown = 0; g.player.health = 100; g.mobCanOccupy = () => true;
  for (const [tx, ty] of [[0,-1],[-1,0],[1,0],[-1,-1],[1,-1],[0,1],[-1,1],[1,1]]) g.spawnMob("pig", tx, ty);
  assert(g.tryEndermanBlink(mob, 1000)); assert.equal(Math.hypot(mob.x - 10, mob.y - 10), 40);
  assert.equal(g.player.health, 100, "A distant landing must not inflict ranged melee damage");
  mob.blinkCooldown = 0; g.mobs = [mob]; g.canMonsterAggro = () => false;
  assert.equal(g.tryEndermanBlink(mob, 0), false); assert.equal(mob.blinkCooldown, 0);
});

test("enderman searches for the nearest landing beyond multiple blocked rings", () => {
  const g = game(), mob = g.spawnMob("enderman", 8, 0);
  g.canMonsterAggro = () => true; mob.aggro = true;
  g.mobCanOccupy = (x, y) => Math.hypot(x - 10, y - 10) >= 59;
  assert(g.tryEndermanBlink(mob, 0)); assert.equal(Math.hypot(mob.x - 10, mob.y - 10), 60);
  assert.equal(g.player.health, 100); assert.equal(mob.blinkCooldown, 8);
});

test("blocked rear landing falls back to a neighbouring cell and only successful blinks make sound", () => {
  const g = game(), mob = g.spawnMob("enderman", 4, 0);
  let sounds = 0;
  g.audio = { playEndermanBlink() { sounds++; }, playPlayerHurt() {} };
  g.canMonsterAggro = () => true; g.mobCanOccupy = (x, y) => y >= 0;
  g.provokeEnderman(mob, 0);
  assert.equal(Math.abs(mob.x - 10), 20); assert.equal(mob.y, 10); assert.equal(g.player.health, 70); assert.equal(sounds, 1);
  assert.equal(g.tryEndermanBlink(mob, 1), false); assert.equal(sounds, 1);
  mob.blinkCooldown = 0; g.mobCanOccupy = () => false;
  assert.equal(g.tryEndermanBlink(mob, 1000), false); assert.equal(sounds, 1);
});

test("neutral enderman does not switch combat music, while a provoked one does", () => {
  const g = game(), mob = g.spawnMob("enderman", 4, 0), scenes = [];
  g.wanderMob = () => {}; g.canMonsterAggro = () => true;
  g.started = true; g.clock.phase = { key: "night" }; g.audio = { playPlayerHurt() {}, update(scene) { scenes.push(scene); } };
  g.updateMobs(0, 0); g.updateAudio(1000); assert.equal(scenes.at(-1).combat, false);
  g.provokeEnderman(mob, 1000); g.updateAudio(1000); assert.equal(scenes.at(-1).combat, true);
});
test("hidden enderman silhouettes do not provoke and lethal melee names the killer", () => {
  const g = game(), mob = g.spawnMob("enderman", 4, 0);
  g.placedObjects = new Map();
  g.placedObjectTiles = new Map();
  g.placedObjectSequence = 0;
  g.addPlacedObject(W.ITEMS.wall, 4, 1, [{ tx: 4, ty: 1 }]);
  g.addPlacedObject(W.ITEMS.wall, 100, 1, [{ tx: 100, ty: 1 }]);
  g.renderer = {
    mobOccluders: (_, candidates) => {
      assert.equal(candidates.length, 1);
      assert.equal(candidates[0].tx, 4);
      return candidates;
    },
    fixtureBounds: () => ({ left: 80, right: 100, top: -30, bottom: 30 }),
  };
  assert.equal(g.endermanHovered(mob, { x: 90, y: -16 }), false);
  g.renderer = null; g.canMonsterAggro = () => true;
  g.player.health = 30; g.provokeEnderman(mob, 0);
  assert.equal(g.player.health, 0); assert.equal(g.deathReasonText(), "你被【末影人】击败了");
});
test("cow drops leather and non-toxic raw beef that smelts into cooked beef", () => {
  const g = game();
  const cow = g.spawnMob("cow", 3, 0);
  assert.equal(cow.maxHealth, 100);
  assert.equal(cow.health, 100);
  assert.equal(cow.monster, false);
  let animalSound = 0;
  g.audio = { playAnimalHurt() { animalSound++; }, playCraftSuccess() {} };
  g.damageMob(cow, 100);
  assert.equal(animalSound, 1);
  assert.equal(cow.dying, true);
  g.finishMobDeath(cow);
  assert.deepEqual(g.drops.map(d => [d[0], d[1]]), [["cow_leather", 1], ["raw_beef", 1]]);

  const originalRandom = context.Math.random;
  context.Math.random = () => 0;
  try {
    g.player.satiety = 40;
    g.inventory.addItem("raw_beef", 1);
    g.eatFood("equipment", 0);
    assert.equal(g.player.satiety, 60);
    assert.equal(g.player.poisonDamageRemaining, 0);
    assert.equal(g.player.slowRemainingHours, 0);
  } finally {
    context.Math.random = originalRandom;
  }

  g.furnaceObject = { fuel: 1 };
  g.furnaceFeedback = {};
  g.renderFurnace = () => {};
  g.inventory.setSlot("equipment", 0, { itemId: "raw_beef", count: 1 });
  g.useFurnaceSlot("equipment", 0);
  assert.equal(g.inventory.countItem("raw_beef"), 0);
  assert.equal(g.inventory.countItem("cooked_beef"), 1);

  g.player.satiety = 30;
  g.eatFood("equipment", 0);
  assert.equal(g.player.satiety, 80);

  for (const id of ["cow_leather", "raw_beef", "cooked_beef", "lollipop"]) {
    assert(typeof W.ITEMS[id].description === "string" && W.ITEMS[id].description.length > 0, id);
  }
});
test("nailong deals 20 melee damage, drops lollipop, and lollipop heals with 1-hour inverted controls", () => {
  const g = game();
  g.keys = new Set();
  const nailong = g.spawnMob("nailong", 3, 0);
  assert.equal(nailong.maxHealth, 70);
  assert.equal(nailong.health, 70);
  assert.equal(nailong.monster, true);
  let monsterSound = 0;
  g.audio = { playMonsterHurt() { monsterSound++; }, playPlayerHurt() {} };
  g.canMonsterAggro = () => true;
  g.isMobInView = () => true;
  g.closedRoomAtPosition = () => null;
  nailong.x = g.player.x + 10; nailong.y = g.player.y; nailong.attackAt = 0;
  nailong.fireBreathCooldown = 6;
  g.updateMobs(0.05, 1000);
  assert.equal(g.player.health, 80);

  g.damageMob(nailong, 70);
  assert.equal(monsterSound, 1);
  assert.equal(nailong.dying, true);
  g.finishMobDeath(nailong);
  assert.deepEqual(g.drops.map(d => [d[0], d[1]]), [["lollipop", 1]]);

  const sunNailong = g.spawnMob("nailong", 4, 0);
  sunNailong.deathSource = "sun";
  g.finishMobDeath(sunNailong);
  assert.equal(g.drops.length, 1);

  g.player.health = 70;
  g.player.satiety = 50;
  g.inventory.addItem("lollipop", 1);
  g.eatFood("equipment", 0);
  assert.equal(g.player.satiety, 70);
  assert.equal(g.player.health, 90);
  assert.equal(g.player.hallucinationRemainingHours, 1);

  const readAxis = (codes) => {
    g.keys = new Set(codes);
    const input = g.readInput();
    return [input.x, input.y, input.sprint];
  };
  assert.deepEqual(readAxis(["KeyW", "KeyA"]), [1, 1, false]);
  assert.deepEqual(readAxis(["KeyS", "KeyD"]), [-1, -1, false]);
  assert.deepEqual(readAxis(["KeyW"]), [0, 1, false]);
  assert.deepEqual(readAxis(["KeyS"]), [0, -1, false]);
  assert.deepEqual(readAxis(["KeyA"]), [1, 0, false]);
  assert.deepEqual(readAxis(["KeyD"]), [-1, 0, false]);

  g.player.updateEffects(0.5);
  assert.equal(g.player.hallucinationRemainingHours, 0.5);
  assert.deepEqual(readAxis(["KeyS", "KeyD"]), [-1, -1, false]);

  g.player.updateEffects(0.5);
  assert.equal(g.player.hallucinationRemainingHours, 0);
  assert.deepEqual(readAxis(["KeyW", "KeyA"]), [-1, -1, false]);
  assert.deepEqual(readAxis(["KeyS", "KeyD"]), [1, 1, false]);

  g.player.health = 20;
  g.damagePlayer(20, nailong);
  assert.equal(g.player.health, 0);
  assert.equal(g.deathReasonText(), "你被【奶龙】击败了");
});
test("nailong laughs periodically when aggroed, tries 7-tile spreading avoidable fire within 10 tiles every 6s", () => {
  const g = game();
  let blockedWall = false;
  g.placedObjects = new Map();
  g.placedObjectTiles = new Map();
  g.world = {
    findSpawn: () => ({ tx: 0, ty: 0 }),
    terrainAt: () => W.TERRAIN.GRASS,
    featureAt: (tx, ty) => (blockedWall && tx === 3 && ty === 0 ? W.FEATURE.TREE : W.FEATURE.NONE),
  };
  g.player.world = g.world;
  g.wanderMob = () => {};
  g.canMonsterAggro = () => true;
  g.closedRoomAtPosition = () => null;

  let laughs = 0;
  const cues = [];
  g.audio = {
    playNailongLaugh() { laughs++; },
    playAnimalHurt() {},
    playMonsterHurt() {},
    playPlayerHurt() {},
    cue(name) { cues.push(name); },
  };

  let inView = false;
  g.isMobInView = () => inView;
  const nailong = g.spawnMob("nailong", 5, 0); // x=110, y=10 -> player x=10, y=10 (5 tiles left)
  const cow = g.spawnMob("cow", 3, 0);         // x=70, y=10 (on path, 2 tiles from nailong)
  const zombie = g.spawnMob("zombie", 4, 0);   // x=90, y=10 (on path, 1 tile from nailong, >23px from player after 0.9s)
  const farCow = g.spawnMob("cow", -5, 0);     // x=-90, y=10 (10 tiles left of nailong, out of 7-tile reach)

  g.updateMobs(0.1, 1000);
  assert.equal(nailong.aggro, false);
  assert.equal(laughs, 0);
  assert.equal(nailong.laughTimer, 0);
  assert.equal(nailong.fireBreath, null);

  // Flame expands progressively from the mouth instead of hitting the full 7 tiles instantly.
  inView = true;
  g.updateMobs(0.1, 2000);
  assert.equal(nailong.aggro, true);
  assert.equal(laughs, 1);
  assert.equal(nailong.laughTimer, 3);
  assert.ok(nailong.fireBreath);
  assert.ok(nailong.fireBreath.length > 0 && nailong.fireBreath.length < 40,
    `initial flame spread must be partial, got ${nailong.fireBreath.length}`);
  assert(cues.includes("fireBreath"));
  assert.equal(zombie.health, 55);
  assert.equal(cow.health, 100);
  assert.equal(g.player.health, 100);

  // Reaching 0.6s extends to full 7 tiles (140px), hitting remaining targets once for 15.
  for (let s = 1; s <= 5; s++) g.updateMobs(0.1, 2000 + s * 100);
  assert.equal(nailong.fireBreath.length, 140);
  assert.equal(cow.health, 85);
  assert.equal(zombie.health, 55);
  assert.equal(g.player.health, 85);
  assert.equal(farCow.health, 100);
  assert.equal(nailong.health, 70);

  // Remaining 0.4s finishes the 1s duration without double-hitting, leaving 6s cooldown active.
  for (let s = 6; s <= 9; s++) g.updateMobs(0.1, 2000 + s * 100);
  assert.equal(cow.health, 85);
  assert.equal(zombie.health, 55);
  assert.equal(g.player.health, 85);
  assert.equal(nailong.fireBreath, null);
  assert.ok(nailong.fireBreathCooldown > 4.9);
  assert.ok(Math.abs(nailong.laughTimer - 2.1) < 1e-6);

  // Laugh animation timer ticks down to 0 and resets to 3 when laugh triggers again.
  nailong.laughTimer = 0.05;
  nailong.laughCooldown = 5;
  g.updateMobs(0.1, 2950);
  assert.equal(nailong.laughTimer, 0);
  nailong.laughCooldown = 0.05;
  g.updateMobs(0.1, 3050);
  assert.equal(laughs, 2);
  assert.equal(nailong.laughTimer, 3);

  // Sidestepping perpendicular to the locked flame cone lets the player dodge with 0 damage.
  zombie.attackAt = 99999;
  nailong.fireBreath = null;
  nailong.fireBreathCooldown = 0;
  nailong.x = (5 + 0.5) * W.CONFIG.TILE_SIZE; nailong.y = 10; nailong.lastSafeX = nailong.x;
  g.player.x = 10; g.player.y = 10;
  g.player.health = 100;
  g.updateMobs(0.1, 4000);
  assert.ok(nailong.fireBreath);
  assert.equal(g.player.health, 100);
  g.player.y += 28;
  for (let s = 1; s <= 9; s++) g.updateMobs(0.1, 4000 + s * 100);
  assert.equal(nailong.fireBreath, null);
  assert.equal(g.player.health, 100);

  // Lateral cone spread hits off-axis targets far away (6 tiles) while missing same offset near mouth (1 tile).
  const wideCow = g.spawnMob("cow", -1, 0);     // x=-10 (6 tiles left), shifted +16px laterally
  wideCow.y = 10 + 16; wideCow.lastSafeY = wideCow.y;
  const nearSideCow = g.spawnMob("cow", 4, 0);  // x=90 (1 tile left), shifted +16px laterally
  nearSideCow.y = 10 + 16; nearSideCow.lastSafeY = nearSideCow.y;
  nailong.fireBreath = null;
  nailong.fireBreathCooldown = 0;
  g.player.x = 10; g.player.y = 10;
  g.updateMobs(0.6, 5000);
  assert.equal(wideCow.health, 85);
  assert.equal(nearSideCow.health, 100);

  // After 6s cooldown completes, flame triggers again; a solid tree blocks it and shields units behind.
  nailong.fireBreath = null;
  nailong.fireBreathCooldown = 6;
  g.updateMobs(5.9, 11000);
  assert.equal(nailong.fireBreath, null);
  blockedWall = true;
  zombie.attackAt = 99999;
  zombie.x = (2 + 0.5) * W.CONFIG.TILE_SIZE; zombie.y = 10; zombie.lastSafeX = zombie.x;
  zombie.health = 55;
  nailong.x = (5 + 0.5) * W.CONFIG.TILE_SIZE; nailong.y = 10;
  nailong.lastSafeX = nailong.x; nailong.lastSafeY = nailong.y;
  g.player.x = 10; g.player.y = 10;
  g.player.health = 85;
  g.updateMobs(0.6, 11600); // >6s cooldown elapsed; 0.6s into new breath would reach full length if unblocked
  assert.ok(nailong.fireBreath);
  assert.ok(nailong.fireBreath.length < 60, `tree at tx=3 must clip flame length, got ${nailong.fireBreath.length}`);
  assert.equal(zombie.health, 55);
  assert.equal(g.player.health, 85);

  // Within 10 tiles: nailong attempts fire breath (max flame reach remains 7 tiles); beyond 10 tiles: moves closer.
  blockedWall = false;
  nailong.fireBreath = null;
  nailong.fireBreathCooldown = 0;
  nailong.x = (10 + 0.5) * W.CONFIG.TILE_SIZE; nailong.y = 10; // x=210 (10 tiles from player at x=10)
  nailong.lastSafeX = nailong.x;
  g.player.health = 100;
  g.updateMobs(0.6, 20000);
  assert.ok(nailong.fireBreath, "nailong at 10 tiles should attempt fire breath");
  assert.equal(nailong.fireBreath.length, 140);
  assert.equal(g.player.health, 100);

  nailong.fireBreath = null;
  nailong.fireBreathCooldown = 0;
  nailong.x = (11 + 0.5) * W.CONFIG.TILE_SIZE; nailong.y = 10; // x=230 (11 tiles from player at x=10)
  nailong.lastSafeX = nailong.x;
  const beforeX = nailong.x;
  g.updateMobs(0.1, 21000);
  assert.equal(nailong.fireBreath, null);
  assert.ok(nailong.x < beforeX);
});
console.log(`\n${passed} creature integration checks passed`);
