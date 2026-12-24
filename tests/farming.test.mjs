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
    world: { featureAt: () => W.FEATURE.NONE, terrainAt: () => W.TERRAIN.GRASS, findSpawn: () => ({ tx: 0, ty: 0 }), isDug: () => false },
    inventory: new W.Inventory(), placedObjects: new Map(), placedObjectTiles: new Map(), placedObjectSequence: 0,
    mobs: [], mobSequence: 0, projectiles: [], drops: [], selectedSlot: null, respawn: null, clock: new W.GameClock(),
    renderInventory() {}, syncHeldStats() {}, hideItemDetails() {}, showToast() {}, drawMinimap() {},
    spawnDrop(...args) { this.drops.push(args); }, updateSpawner() {},
  });
  g.player = new W.Player(g.world); return g;
}

const g=game();g.world.waterDepthAt=()=>0;g.world.removeFeatureAt=()=>{};g.world.seed=42;g.initFarming();g.withinRange=()=>true;g.isPositionLit=()=>true;g.audio={};
function hold(id){g.inventory.equipment[0]={itemId:id,count:1,durability:15};g.selectedSlot={area:'equipment',index:0};}
hold('wood_hoe');g.useFarmItem(0,0);assert(g.farm.get('0,0').soil);assert.equal(g.inventory.equipment[0].durability,14);
hold('wheat_seed');g.useFarmItem(0,0);assert.equal(g.farm.get('0,0').crop,'wheat');
g.updateFarming(W.CONFIG.REAL_SECONDS_PER_GAME_DAY);assert(!g.farm.has('0,0'));
hold('wood_hoe');g.useFarmItem(0,0);hold('water_bottle');g.useFarmItem(0,0);assert(g.farm.get('0,0').wet);assert.equal(g.inventory.countItem('glass_bottle'),1);
hold('wheat_seed');g.useFarmItem(0,0);g.isPositionLit=()=>false;g.updateFarming(300);assert.equal(g.farm.get('0,0').growth,0);g.isPositionLit=()=>true;g.updateFarming(W.CONFIG.REAL_SECONDS_PER_GAME_DAY*3);assert.equal(g.farm.get('0,0').growth,3);g.harvestCrop(0,0);assert(g.drops.some(d=>d[0]==='wheat'&&d[1]===1));assert(g.drops.some(d=>d[0]==='wheat_seed'&&d[1]===2));
hold('sapling');g.useFarmItem(0,0);g.isPositionLit=()=>false;g.updateFarming(W.CONFIG.REAL_SECONDS_PER_GAME_DAY*3);assert.equal(g.world.featureAt(0,0),W.FEATURE.TREE);
g.farm.set('1,0',{tx:1,ty:0,soil:true,wet:true,crop:'wheat',growth:1.6});
hold('animal_manure');g.useFarmItem(1,0);assert.equal(g.farm.get('1,0').growth,2.6);assert.equal(g.inventory.getSlot('equipment',0),null);
hold('animal_manure');g.useFarmItem(1,0);assert.equal(g.farm.get('1,0').growth,3);
hold('animal_manure');g.useFarmItem(1,0);assert.equal(g.inventory.getSlot('equipment',0).count,1);
g.useFarmItem(2,0);assert.equal(g.inventory.getSlot('equipment',0).count,1);
g.farm.set('2,0',{tx:2,ty:0,soil:true,wet:true,crop:'sapling',growth:2});g.useFarmItem(2,0);assert.equal(g.world.featureAt(2,0),W.FEATURE.TREE);assert(!g.farm.has('2,0'));
const ids=['sapling','wheat_seed','rice_seed','wheat','rice','wood_bowl','bread','raw_rice','cooked_rice'];
assert.equal(new Set(ids.map(id=>W.ITEMS[id].icon)).size,ids.length);
assert.notEqual(W.ITEMS.wood_hoe.icon,W.ITEMS.wood_pickaxe.icon);
assert.notEqual(W.ITEMS.stone_hoe.icon,W.ITEMS.stone_pickaxe.icon);

test("only growing crops and dry soil need farm updates", () => {
  const g = game();
  g.initFarming();
  const ripe = { tx: 0, ty: 0, soil: true, wet: true, crop: "wheat", growth: 3 };
  const dry = { tx: 1, ty: 0, soil: true, wet: false, dryAge: 0.9, crop: "wheat", growth: 3 };
  const growing = { tx: 2, ty: 0, crop: "rice", growth: 2.9 };
  g.farm.set("0,0", ripe).set("1,0", dry).set("2,0", growing);
  const checked = [];
  g.advanceFarmDays(0.1, (x, y) => { checked.push([x, y]); return true; });
  assert.deepEqual(checked, [[50, 10]]);
  assert.equal(g.farm.get("0,0"), ripe);
  assert.equal(g.farm.has("1,0"), false);
  assert.equal(growing.growth, 3);
  g.advanceFarmDays(0.1, () => assert.fail("mature crops need no light query"));
});

test("wild rice scans just newly visible columns and never replaces harvested rice", () => {
  const g = game();
  g.initFarming();
  g.world.waterDepthAt = () => 1;
  let evaluated = 0;
  g.isWildRiceCandidate = (tx, ty) => { evaluated++; return tx === -13 && ty === 0; };
  g.discoverWildRice();
  assert.equal(evaluated, 27 * 19);
  assert.equal(g.farm.get("-13,0").growth, 3);
  g.harvestCrop(-13, 0);
  g.discoverWildRice();
  assert.equal(evaluated, 27 * 19);
  g.player.x += W.CONFIG.TILE_SIZE;
  g.discoverWildRice();
  assert.equal(evaluated, 28 * 19);
  g.player.x -= W.CONFIG.TILE_SIZE;
  g.discoverWildRice();
  assert.equal(evaluated, 29 * 19);
  assert.equal(g.farm.has("-13,0"), false);
});

test("incremental exploration reveals the same circle during movement and teleport", () => {
  const g = game();
  const expected = new Set();
  g.explored = new Set();
  for (const [x, y, radius] of [[0, 0, 15], [-1, 0, 15], [-2, -1, 15], [50, -40, 15], [50, -40, 18]]) {
    g.exploredRadius = radius;
    g.player.x = (x + 0.5) * W.CONFIG.TILE_SIZE;
    g.player.y = (y + 0.5) * W.CONFIG.TILE_SIZE;
    g.updateExplored();
    for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy <= radius * radius) expected.add(`${x + dx},${y + dy}`);
    }
    assert.deepEqual(g.explored, expected);
  }
});

test("dug grass tiles can still be tilled by both ordinary hoes and gold hoe skill", () => {
  const g = game();
  const dug = new Set(["0,0", "1,0", "2,0"]);
  g.world.isDug = (tx, ty) => dug.has(`${tx},${ty}`);
  g.world.waterDepthAt = () => 0;
  g.initFarming();
  g.withinRange = () => true;
  g.audio = { playDig() {}, cue() {} };

  g.inventory.equipment[0] = { itemId: "wood_hoe", count: 1, durability: 20 };
  g.selectedSlot = { area: "equipment", index: 0 };
  g.useFarmItem(0, 0);
  assert.equal(g.farm.get("0,0")?.soil, true, "ordinary hoe tills dug grass tile");
  assert.equal(g.inventory.equipment[0].durability, 19);

  g.inventory.equipment[1] = { itemId: "gold_hoe", count: 1, durability: 30 };
  g.skillReadyAtByItem = new Map();
  g.pointerInside = true;
  g.pointerClientX = 100;
  g.pointerClientY = 100;
  g.getPointerWorldPosition = () => ({ x: 1.5 * W.CONFIG.TILE_SIZE, y: 0.5 * W.CONFIG.TILE_SIZE });
  g.useMiningSkill({ area: "equipment", index: 1, item: W.ITEMS.gold_hoe, stack: g.inventory.equipment[1] });
  assert.equal(g.farm.get("1,0")?.soil, true, "gold hoe skill tills dug grass tile 1,0");
  assert.equal(g.farm.get("2,0")?.soil, true, "gold hoe skill tills dug grass tile 2,0");
  assert.equal(g.inventory.equipment[1].durability, 25);
});

console.log('Farming checks passed, including fertilizer progress, instant tree maturity, no consumption on invalid targets and distinct item art.');
