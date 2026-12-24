/**
 * Browser-level end-to-end smoke test for Wild at Ease (悠然求生).
 * Usage: node tests/browser-check.mjs <debug-port> <game-url>
 */
import assert from "node:assert/strict";
import { connectCdp, delay } from "./cdp-helper.mjs";

const port = Number(process.argv[2]);
const gameUrl = process.argv[3];

if (!Number.isFinite(port) || !gameUrl) {
  console.error("usage: node tests/browser-check.mjs <debug-port> <game-url>");
  process.exit(2);
}

let passed = 0;
let failed = 0;

function check(name, condition, detail) {
  if (condition) {
    passed += 1;
    console.log("  ok  " + name);
  } else {
    failed += 1;
    console.error("FAIL  " + name + (detail ? " — " + detail : ""));
  }
}

const STATE_EXPRESSION = `(() => {
  const g = window.wildsGame;
  const counts = { ocean: 0, grass: 0, rock: 0, desert: 0 };
  const features = { tree: 0, coal: 0 };
  const names = { 0: "ocean", 1: "grass", 2: "rock", 3: "lava", 4: "bedrock", 5: "desert" };
  for (let y = g.player.tileY - 7; y <= g.player.tileY + 7; y += 1) {
    for (let x = g.player.tileX - 12; x <= g.player.tileX + 12; x += 1) {
      const n = names[g.world.terrainAt(x, y)];
      if (n) counts[n] = (counts[n] || 0) + 1;
      const feature = g.world.featureAt(x, y);
      if (Wilds.isTreeFeature(feature)) features.tree += 1;
      else if (feature === 2) features.coal += 1;
    }
  }
  const summarize = (slots) => slots.map((s) => (s ? { itemId: s.itemId, count: s.count, durability: s.durability } : null));
  return {
    seed: g.seed,
    seedCode: document.getElementById("seedCode").textContent,
    urlSeed: new URL(location.href).searchParams.get("seed"),
    x: g.player.x,
    y: g.player.y,
    tileX: g.player.tileX,
    tileY: g.player.tileY,
    underfoot: g.world.terrainAt(g.player.tileX, g.player.tileY),
    terrainName: document.getElementById("terrainName").textContent,
    stateText: document.getElementById("stateLabel").textContent,
    counts,
    features,
    hotbarSlots: document.querySelectorAll("#hotbar .inv-slot").length,
    accessorySlots: document.querySelectorAll("#accessoryGrid .inv-slot").length,
    backpackSlots: document.querySelectorAll("#backpackGrid .inv-slot").length,
    backpackHidden: document.getElementById("backpackOverlay").hidden,
    bagDisabled: document.getElementById("bagButton").disabled,
    workbenchHidden: document.getElementById("workbenchOverlay").hidden,
    steleHidden: document.getElementById("steleOverlay").hidden,
    detailHidden: document.getElementById("itemDetail").hidden,
    detailName: document.getElementById("itemDetailName").textContent,
    detailType: document.getElementById("itemDetailType").textContent,
    detailDescription: document.getElementById("itemDetailDescription").textContent,
    selectedSlot: g.selectedSlot,
    equipment: summarize(g.inventory.equipment),
    backpack: summarize(g.inventory.backpack),
    health: g.player.health,
    maxHealth: g.player.maxHealth,
    oxygen: g.player.oxygen,
    maxOxygen: g.player.maxOxygen,
    satiety: g.player.satiety,
    healthText: document.getElementById("healthValue").textContent,
    oxygenText: document.getElementById("oxygenValue").textContent,
    satietyText: document.getElementById("satietyValue").textContent,
    clockText: document.getElementById("gameClock").textContent,
    clockDay: g.clock.day,
    clockHours: g.clock.hours,
    clockPhase: document.getElementById("gameClockBox").dataset.phase,
    lighting: g.clock.lighting,
    canvasSize: [g.canvas.width, g.canvas.height],
    playerScreen: [g.renderer.playerScreenX, g.renderer.playerScreenY],
    camera: [g.renderer.cameraX, g.renderer.cameraY],
    minimapSize: [g.minimapCanvas.width, g.minimapCanvas.height],
    exploredCount: g.explored.size,
    mapOpen: g.mapOpen,
    mapHidden: document.getElementById("mapOverlay").hidden,
    mapRespawnText: document.getElementById("mapRespawnCoords").textContent,
    deathHidden: document.getElementById("deathOverlay").hidden,
    deathTitle: document.getElementById("deathTitle").textContent,
    sleeping: g.sleeping,
    placedObjects: Array.from(g.placedObjects.values()).map((o) => ({ type: o.type, tx: o.tx, ty: o.ty, active: Boolean(o.active) })),
    drops: g.drops.map((d) => ({ itemId: d.itemId, count: d.count, tx: d.tx, ty: d.ty, armed: d.armed })),
  };
})()`;

const { errors, send, evaluate, waitForGame, clickSelector, pressKey, close } = await connectCdp(port);

async function tileClientPoint(tx, ty) {
  return evaluate(`(() => {
    const g = window.wildsGame;
    const rect = g.canvas.getBoundingClientRect();
    const internalX = (${tx} + 0.5) * 20 - g.renderer.cameraX;
    const internalY = (${ty} + 0.5) * 20 - g.renderer.cameraY;
    const scale = Math.max(rect.width / 480, rect.height / 300);
    const cropX = (480 * scale - rect.width) / 2;
    const cropY = (300 * scale - rect.height) / 2;
    return { x: rect.left + internalX * scale - cropX, y: rect.top + internalY * scale - cropY };
  })()`);
}

async function clickTile(tx, ty) {
  const point = await tileClientPoint(tx, ty);
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point, button: "none", buttons: 0 });
  await send("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", buttons: 1, clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", buttons: 0, clickCount: 1 });
  await delay(140);
}

async function holdTile(tx, ty, ms) {
  const point = await tileClientPoint(tx, ty);
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point, button: "none", buttons: 0 });
  await send("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", buttons: 1, clickCount: 1 });
  await delay(ms);
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", buttons: 0, clickCount: 1 });
  await delay(180);
}

async function findPlaceTile(requireGrass = false) {
  return evaluate(`(() => {
    const g = window.wildsGame;
    const candidates = [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2], [1, 1], [-1, 1], [1, -1], [-1, -1]];
    for (const [dx, dy] of candidates) {
      const tx = g.player.tileX + dx;
      const ty = g.player.tileY + dy;
      const terrain = g.world.terrainAt(tx, ty);
      const validTerrain = ${requireGrass ? "terrain === 1 && !g.world.isDug(tx, ty)" : "(terrain === 1 || terrain === 2)"};
      if (validTerrain && g.world.featureAt(tx, ty) === 0 && !g.placedObjectAt(tx, ty)) return { tx, ty };
    }
    return null;
  })()`);
}

try {
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Log.enable");
  await send("Page.bringToFront");
  await send("Page.navigate", { url: gameUrl });

  await waitForGame(120, 100);
  await delay(300);

  // 1. 开屏页、种子与全屏进入游戏
  const startState = await evaluate(`(() => {
    const screen = document.getElementById("startScreen");
    const seed = document.getElementById("seedInput");
    const rect = screen.getBoundingClientRect();
    return {
      hidden: screen.hidden,
      fullscreen: Math.abs(rect.width - window.innerWidth) < 2 && Math.abs(rect.height - window.innerHeight) < 2,
      pageHidden: getComputedStyle(document.querySelector(".page")).visibility === "hidden",
      seedValue: seed.value,
      maxLength: seed.maxLength,
    };
  })()`);
  check("start screen opens fullscreen with URL seed", !startState.hidden && startState.fullscreen && startState.pageHidden && startState.seedValue === "1A2B3C4D" && startState.maxLength === -1, JSON.stringify(startState));

  await clickSelector("#startGameBtn");
  await delay(500);
  const entered = await evaluate(`(() => {
    const card = document.querySelector(".game-card").getBoundingClientRect();
    return {
      startHidden: document.getElementById("startScreen").hidden,
      gameMode: document.body.classList.contains("game-mode"),
      fillsViewport: Math.abs(card.width - window.innerWidth) < 2 && Math.abs(card.height - window.innerHeight) < 2,
      sidebarHidden: getComputedStyle(document.querySelector(".sidebar")).display === "none",
    };
  })()`);
  check("starting game hides start screen and fills viewport", entered.startHidden && entered.gameMode && entered.fillsViewport && entered.sidebarHidden, JSON.stringify(entered));

  // 2. 初始世界、HUD 与镜头中心锁定
  const initial = await evaluate(STATE_EXPRESSION);
  check("URL seed, sidebar seedCode and query stay in sync", initial.seed === 0x1a2b3c4d && initial.seedCode.replace(/\s+/g, "") === "1A2B3C4D" && initial.urlSeed === "1A2B3C4D");
  check("player spawns on grass with land state", initial.underfoot === 1 && initial.terrainName === "草地" && initial.stateText === "陆地");
  check("opening view has ocean, grass, rock, trees and coal", initial.counts.ocean > 20 && initial.counts.grass > 20 && initial.counts.rock > 20 && initial.features.tree > 0 && initial.features.coal > 0);
  check("inventory layout has 8 equipment, 5 accessories and 32 hidden backpack slots", initial.hotbarSlots === 8 && initial.accessorySlots === 5 && initial.backpackSlots === 32 && initial.backpackHidden);
  check("creation scroll starts in slot 2 while slot 1 is empty and held", initial.equipment[0] === null && initial.equipment[1]?.itemId === "creation_scroll" && initial.selectedSlot?.index === 0);
  check("vitals start full (100/10/100)", initial.healthText === "100 / 100" && initial.oxygenText === "10.0 / 10" && initial.satietyText === "100 / 100");
  check("clock opens on day 1 dawn with warm lighting", initial.clockDay === 1 && initial.clockPhase === "dawn" && /^06:0\d$/.test(initial.clockText) && initial.lighting.warm > 0.03);
  check("canvas is 480x300 with player centred at (240, 150)", initial.canvasSize[0] === 480 && initial.canvasSize[1] === 300 && initial.x - initial.camera[0] === 240 && initial.y - initial.camera[1] === 150);
  check("minimap is 132x88 with explored area", initial.minimapSize[0] === 132 && initial.minimapSize[1] === 88 && initial.exploredCount > 0);

  // 3. 滚轮切格、移动中心锁与空格暂停
  const wheelResult = await evaluate(`(() => {
    const g = window.wildsGame;
    g.selectedSlot = { area: "equipment", index: 0 };
    g.renderSelection();
    document.dispatchEvent(new WheelEvent("wheel", { deltaY: 100, bubbles: true, cancelable: true }));
    const afterDown = g.selectedSlot?.index;
    document.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, bubbles: true, cancelable: true }));
    const afterUp = g.selectedSlot?.index;
    return { afterDown, afterUp };
  })()`);
  check("mouse wheel cycles equipment slots", wheelResult.afterDown === 1 && wheelResult.afterUp === 0, JSON.stringify(wheelResult));

  await evaluate("wildsGame.mobs = []; wildsGame.updateSpawner = () => {}; true");
  const moveChoice = await evaluate(`(() => {
    const g = window.wildsGame;
    const dirs = [["KeyD", "d", 1, 0], ["KeyA", "a", -1, 0], ["KeyS", "s", 0, 1], ["KeyW", "w", 0, -1]];
    for (const [code, key, dx, dy] of dirs) {
      const tx = g.player.tileX + dx;
      const ty = g.player.tileY + dy;
      if (g.player.canOccupy((tx + 0.5) * 20, (ty + 0.5) * 20)) return { code, key };
    }
    return { code: "KeyD", key: "d" };
  })()`);
  await send("Input.dispatchKeyEvent", { type: "keyDown", code: moveChoice.code, key: moveChoice.key });
  let moved = await evaluate(STATE_EXPRESSION);
  let moveDist = Math.hypot(moved.x - initial.x, moved.y - initial.y);
  try {
    for (let i = 0; i < 25 && moveDist <= 4; i += 1) {
      await delay(80);
      moved = await evaluate(STATE_EXPRESSION);
      moveDist = Math.hypot(moved.x - initial.x, moved.y - initial.y);
    }
  } finally {
    await send("Input.dispatchKeyEvent", { type: "keyUp", code: moveChoice.code, key: moveChoice.key });
  }
  await delay(100);
  moved = await evaluate(STATE_EXPRESSION);
  moveDist = Math.hypot(moved.x - initial.x, moved.y - initial.y);
  check("keyboard movement shifts player while keeping camera centered", moveDist > 4 && Math.abs((moved.x - moved.camera[0]) - 240) < 1 && Math.abs((moved.y - moved.camera[1]) - 150) < 1, JSON.stringify({ moveChoice, moveDist, from: [initial.x, initial.y], to: [moved.x, moved.y], cam: moved.camera }));

  await pressKey("Space", " ");
  await delay(80);
  const frozen = await evaluate("({ paused: wildsGame.paused, time: wildsGame.clock.time, elapsed: wildsGame.elapsed })");
  await delay(220);
  const afterPause = await evaluate("({ paused: wildsGame.paused, time: wildsGame.clock.time, elapsed: wildsGame.elapsed })");
  await pressKey("Space", " ");
  let resumed = await evaluate("({ paused: wildsGame.paused, elapsed: wildsGame.elapsed })");
  for (let i = 0; i < 15 && (resumed.paused || resumed.elapsed <= frozen.elapsed); i += 1) {
    await delay(80);
    resumed = await evaluate("({ paused: wildsGame.paused, elapsed: wildsGame.elapsed })");
  }
  check("space pauses and freezes simulation then resumes", frozen.paused && afterPause.time === frozen.time && afterPause.elapsed === frozen.elapsed && !resumed.paused && resumed.elapsed > frozen.elapsed, JSON.stringify({ frozen, afterPause, resumed }));

  // 4. 背包开关、挖掘邻格草地、拾取与详情浮层
  await clickSelector("#bagButton");
  await delay(100);
  const bagOpen = await evaluate(STATE_EXPRESSION);
  await clickSelector("#closeBackpack");
  await delay(100);
  const bagClosed = await evaluate(STATE_EXPRESSION);
  check("backpack button opens and exit closes inventory", !bagOpen.backpackHidden && bagOpen.bagDisabled && bagClosed.backpackHidden && !bagClosed.bagDisabled);

  const digTile = await findPlaceTile(true);
  assert(digTile, "expected nearby diggable grass tile");
  await evaluate(`(() => {
    const g = window.wildsGame;
    g.inventory.equipment.fill(null);
    g.inventory.backpack.fill(null);
    g.drops = [];
    g.inventory.setSlot("equipment", 0, { itemId: "wood_shovel", count: 1, durability: Wilds.ITEMS.wood_shovel.maxDurability });
    g.selectedSlot = { area: "equipment", index: 0 };
    g.syncHeldStats();
    g.renderInventory();
    return true;
  })()`);
  await holdTile(digTile.tx, digTile.ty, 950);
  const mined = await evaluate(`({
    dug: wildsGame.world.isDug(${digTile.tx}, ${digTile.ty}),
    terrain: wildsGame.world.terrainAt(${digTile.tx}, ${digTile.ty}),
    drops: wildsGame.drops.map((d) => ({ itemId: d.itemId, tx: d.tx, ty: d.ty })),
    inBag: wildsGame.inventory.equipment.some((s) => s?.itemId === "dirt"),
    durability: wildsGame.inventory.equipment[0]?.durability,
    maxDurability: Wilds.ITEMS.wood_shovel.maxDurability,
  })`);
  check("mining adjacent grass marks dug tile, drops dirt and consumes 1 shovel durability", mined.dug && mined.terrain === 1 && (mined.drops.some((d) => d.itemId === "dirt") || mined.inBag) && mined.durability === mined.maxDurability - 1, JSON.stringify(mined));

  await evaluate(`(() => {
    const g = window.wildsGame;
    g.drops = [];
    for (let i = 1; i < g.inventory.equipment.length; i += 1) g.inventory.equipment[i] = null;
    g.inventory.backpack.fill(null);
    g.renderInventory();
    g.player.x = (${digTile.tx + 2} + 0.5) * 20;
    g.player.y = (${digTile.ty} + 0.5) * 20;
    g.lastPlayerSafe = { x: g.player.x, y: g.player.y };
    g.spawnDrop("dirt", 1, ${digTile.tx}, ${digTile.ty});
    return true;
  })()`);
  await delay(150);
  const farDrop = await evaluate(`({ count: wildsGame.drops.length, attracting: wildsGame.drops[0]?.attracting, inBag: wildsGame.inventory.equipment.some((s) => s?.itemId === "dirt") })`);
  assert(farDrop.count === 1 && !farDrop.attracting && !farDrop.inBag, JSON.stringify(farDrop));

  await evaluate(`wildsGame.player.x = (${digTile.tx + 1} + 0.5) * 20; wildsGame.player.y = (${digTile.ty} + 0.5) * 20; wildsGame.lastPlayerSafe = { x: wildsGame.player.x, y: wildsGame.player.y }; true`);
  let picked = await evaluate(STATE_EXPRESSION);
  let dirtIdx = picked.equipment.findIndex((s) => s?.itemId === "dirt");
  for (let i = 0; i < 15 && dirtIdx < 0; i += 1) {
    await delay(80);
    picked = await evaluate(STATE_EXPRESSION);
    dirtIdx = picked.equipment.findIndex((s) => s?.itemId === "dirt");
  }
  check("walking over drop collects dirt into equipment bar", dirtIdx >= 0, JSON.stringify(picked.equipment));

  if (dirtIdx >= 0) {
    await evaluate(`wildsGame.selectedSlot = null; wildsGame.syncHeldStats(); document.querySelectorAll('#hotbar .inv-slot')[${dirtIdx}].click(); true`);
    await delay(80);
    const detailState = await evaluate(STATE_EXPRESSION);
    check("clicking equipment item reveals item details", !detailState.detailHidden && detailState.detailName === "土块" && detailState.detailType === "材料" && detailState.detailDescription.includes("土块"));
  } else {
    check("clicking equipment item reveals item details", false, "dirt not collected");
  }

  // 5. 工具台合成、三档耐久颜色、石碑、复活石碑、世界大地图、睡眠与复活
  const benchTile = await findPlaceTile();
  assert(benchTile, "expected tile for workbench");
  await evaluate(`(() => {
    const g = window.wildsGame;
    g.inventory.equipment.fill(null);
    g.inventory.backpack.fill(null);
    g.inventory.addItem("workbench", 1);
    g.inventory.addItem("wood", 8);
    g.renderInventory();
    document.querySelectorAll("#hotbar .inv-slot")[0].click();
    return true;
  })()`);
  await clickTile(benchTile.tx, benchTile.ty);
  await clickTile(benchTile.tx, benchTile.ty);
  const benchOpened = await evaluate(STATE_EXPRESSION);
  check("placing and clicking workbench opens crafting overlay", !benchOpened.workbenchHidden);

  const craftInfo = await evaluate(`(() => {
    const g = window.wildsGame;
    document.querySelector('.recipe-card[data-recipe="recipe_wood_axe"]').click();
    document.querySelector('#recipeDetail .craft-button[data-recipe="recipe_wood_axe"]').click();
    const idx = g.inventory.equipment.findIndex((s) => s?.itemId === "wood_axe");
    const axe = g.inventory.getSlot("equipment", idx);
    const barClass = (dur) => {
      axe.durability = dur;
      g.renderInventory();
      return document.querySelectorAll("#hotbar .inv-slot")[idx].querySelector(".durability-fill")?.className || "";
    };
    const fullClass = document.querySelectorAll("#hotbar .inv-slot")[idx].querySelector(".durability-fill")?.className || "";
    return {
      woodLeft: g.inventory.countItem("wood"),
      maxDur: axe.durability,
      fullClass,
      good: barClass(25),
      warn: barClass(15),
      bad: barClass(5),
    };
  })()`);
  check("crafting wood axe consumes 5 wood, grants 30 durability and updates green/warn/bad bars", craftInfo.woodLeft === 3 && craftInfo.maxDur === 30 && craftInfo.fullClass.includes("is-good") && craftInfo.good.includes("is-good") && craftInfo.warn.includes("is-warn") && craftInfo.bad.includes("is-bad"), JSON.stringify(craftInfo));
  await clickSelector("#closeWorkbench");

  const steleTile = await findPlaceTile();
  assert(steleTile, "expected tile for stele");
  await evaluate(`(() => {
    const g = window.wildsGame;
    g.inventory.equipment.fill(null);
    g.inventory.addItem("stele", 1);
    g.renderInventory();
    document.querySelectorAll("#hotbar .inv-slot")[0].click();
    return true;
  })()`);
  await clickTile(steleTile.tx, steleTile.ty);
  await clickTile(steleTile.tx, steleTile.ty);
  const steleRead = await evaluate("({ hidden: document.getElementById('steleOverlay').hidden, title: document.getElementById('steleTitle').textContent, text: document.getElementById('steleText').textContent })");
  check("placing and clicking stele displays inscription", !steleRead.hidden && steleRead.title === "夸赞斌神的石碑" && steleRead.text.includes("他是在替这个宇宙维护正确性。"));
  await clickSelector("#closeStele");

  const respawnTile = await findPlaceTile();
  assert(respawnTile, "expected tile for respawn stele");
  await evaluate(`(() => {
    const g = window.wildsGame;
    g.inventory.equipment.fill(null);
    g.inventory.addItem("respawn_stele", 1);
    g.renderInventory();
    document.querySelectorAll("#hotbar .inv-slot")[0].click();
    return true;
  })()`);
  await clickTile(respawnTile.tx, respawnTile.ty);
  await clickTile(respawnTile.tx, respawnTile.ty);
  const respawnState = await evaluate(STATE_EXPRESSION);
  check("respawn stele activates on click", respawnState.placedObjects.some((o) => o.type === "respawn_stele" && o.active));

  await pressKey("KeyM", "m");
  await delay(140);
  const mapOpened = await evaluate(STATE_EXPRESSION);
  const mapDrag = await evaluate(`(() => {
    const rect = wildsGame.worldMapCanvas.getBoundingClientRect();
    return { x: rect.left + rect.width * 0.5, y: rect.top + rect.height * 0.5, camBefore: wildsGame.mapCamX };
  })()`);
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: mapDrag.x, y: mapDrag.y, button: "left", buttons: 1, clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: mapDrag.x + 80, y: mapDrag.y + 40, button: "left", buttons: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: mapDrag.x + 80, y: mapDrag.y + 40, button: "left", buttons: 0, clickCount: 1 });
  await delay(100);
  const mapCamAfter = await evaluate("wildsGame.mapCamX");
  await pressKey("KeyM", "m");
  await delay(100);
  const mapClosed = await evaluate(STATE_EXPRESSION);
  check("M key toggles world map with respawn coords and drag panning", mapOpened.mapOpen && !mapOpened.mapHidden && !mapOpened.mapRespawnText.includes("—") && Math.abs(mapCamAfter - mapDrag.camBefore) > 1 && !mapClosed.mapOpen && mapClosed.mapHidden);

  const bedTile = await findPlaceTile();
  assert(bedTile, "expected tile for bed");
  await evaluate(`(() => {
    const g = window.wildsGame;
    g.inventory.equipment.fill(null);
    g.inventory.addItem("comfortable_bed", 1);
    g.renderInventory();
    document.querySelectorAll("#hotbar .inv-slot")[0].click();
    g.clock.day = 1;
    g.clock.setTimeOfDay(22);
    return true;
  })()`);
  await clickTile(bedTile.tx, bedTile.ty);
  await clickTile(bedTile.tx, bedTile.ty);
  const sleeping = await evaluate("wildsGame.sleeping");
  let woke = await evaluate("({ sleeping: wildsGame.sleeping, day: wildsGame.clock.day, hours: wildsGame.clock.hours, remain: wildsGame.sleepRemainingMs })");
  for (let i = 0; i < 200 && woke.sleeping; i += 1) {
    await delay(150);
    woke = await evaluate("({ sleeping: wildsGame.sleeping, day: wildsGame.clock.day, hours: wildsGame.clock.hours, remain: wildsGame.sleepRemainingMs })");
  }
  check("using bed at night sleeps 3s and advances to day 2 06:00", sleeping === true && !woke.sleeping && woke.day === 2 && woke.hours >= 6 && woke.hours < 6.1, JSON.stringify({ sleeping, woke }));

  await evaluate(`(() => {
    const g = window.wildsGame;
    g.player.x = (${respawnTile.tx + 3} + 0.5) * 20;
    g.player.y = (${respawnTile.ty} + 0.5) * 20;
    g.player.health = 0;
    return true;
  })()`);
  let dead = await evaluate(STATE_EXPRESSION);
  for (let i = 0; i < 15 && dead.deathHidden; i += 1) {
    await delay(100);
    dead = await evaluate(STATE_EXPRESSION);
  }
  await clickSelector("#respawnButton");
  await delay(180);
  const revived = await evaluate(STATE_EXPRESSION);
  check("zero health shows death screen and revive restores vitals beside stele", !dead.deathHidden && dead.deathTitle === "你死了" && revived.deathHidden && revived.health === 100 && revived.oxygen === 10 && Math.abs(revived.tileX - respawnTile.tx) <= 1 && Math.abs(revived.tileY - respawnTile.ty) <= 1, JSON.stringify({ deadHidden: dead.deathHidden, deathTitle: dead.deathTitle, revivedHidden: revived.deathHidden, health: revived.health, oxygen: revived.oxygen, tile: [revived.tileX, revived.tileY], respawnTile }));

  // 6. 无种子随机生成 & 超长中英文文本种子
  const randomUrl = new URL(gameUrl);
  randomUrl.searchParams.delete("seed");
  await send("Page.navigate", { url: randomUrl.href });
  await waitForGame(120, 100);
  await delay(250);
  const emptyInput = await evaluate("document.getElementById('seedInput').value");
  await clickSelector("#startGameBtn");
  await delay(450);
  const randomState = await evaluate(STATE_EXPRESSION);
  check("empty seed generates and persists a random seed", emptyInput === "" && randomState.seedCode.length > 0 && Number.isFinite(randomState.seed) && randomState.urlSeed === randomState.seedCode);

  const longSeed = "中文World123_" + "超长种子ABC".repeat(18);
  const longUrl = new URL(gameUrl);
  longUrl.searchParams.set("seed", longSeed);
  await send("Page.navigate", { url: longUrl.href });
  await waitForGame(120, 100);
  await delay(250);
  const longInput = await evaluate("document.getElementById('seedInput').value");
  await clickSelector("#startGameBtn");
  await delay(450);
  const longStarted = await evaluate(STATE_EXPRESSION);
  check("long Chinese/English/numeric seed is preserved end-to-end", longInput === longSeed && longStarted.seedCode === longSeed && longStarted.urlSeed === longSeed && Number.isFinite(longStarted.seed));

  // 7. 存档大厅：退出自动保存、多份历史备份、选择性还原（含动物与怪物不变）与删除
  async function waitUntil(expr, attempts = 60, intervalMs = 80) {
    for (let i = 0; i < attempts; i += 1) {
      const value = await evaluate(expr);
      if (value) return value;
      await delay(intervalMs);
    }
    return evaluate(expr);
  }

  await clickSelector("#exitGame");
  await waitUntil("!document.getElementById('exitConfirmOverlay').hidden");
  await clickSelector("#confirmExitGame");
  const atLobbyStart = await waitUntil("!wildsGame.started && !document.getElementById('startScreen').hidden");
  assert(atLobbyStart, "expected return to save lobby");

  await clickSelector('input[name="gameMode"][value="survival"]');
  await evaluate('document.getElementById("saveNameInput").value = "测试档案Alpha"; document.getElementById("seedInput").value = "SAVE-E2E-2026"; true');
  await clickSelector("#startGameBtn");
  const createdSaveId = await waitUntil("wildsGame.started && wildsGame.currentSaveId ? wildsGame.currentSaveId : null");
  assert(createdSaveId, "expected createdSaveId when starting new save");

  const setupInfo = await evaluate(`(() => {
    const g = window.wildsGame;
    g.updateSpawner = () => {};
    g.mobSpawnTimer = 999;
    g.weatherSeed = undefined;
    g.mobs = [];
    g.drops = [];
    g.inventory.equipment.fill(null);
    g.inventory.backpack.fill(null);
    g.inventory.setSlot("equipment", 0, { itemId: "cooked_beef", count: 4 });
    g.selectedSlot = { area: "equipment", index: 0 };
    g.syncHeldStats();
    g.renderInventory();
    g.player.health = 83;
    g.player.satiety = 60;
    g.player.oxygen = 10;
    g.clock.day = 3;
    g.clock.setTimeOfDay(22);
    const spots = [];
    for (let r = 3; r <= 12 && spots.length < 2; r += 1) {
      for (let dy = -r; dy <= r && spots.length < 2; dy += 1) {
        for (let dx = -r; dx <= r && spots.length < 2; dx += 1) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const tx = g.player.tileX + dx;
          const ty = g.player.tileY + dy;
          if (g.world.waterDepthAt(tx, ty) === 0 && !g.isGroundBlockedForCreature(tx, ty)) {
            spots.push({ tx, ty });
          }
        }
      }
    }
    const cow = g.spawnMob("cow", spots[0].tx, spots[0].ty);
    cow.health = 77;
    cow.speed = 0;
    const nailong = g.spawnMob("nailong", spots[1].tx, spots[1].ty);
    nailong.health = 45;
    nailong.speed = 0;
    nailong.fireBreathCooldown = 60;
    nailong.laughCooldown = 60;
    return { spotsCount: spots.length, cowHealth: cow.health, nailongHealth: nailong.health };
  })()`);
  assert(setupInfo.spotsCount === 2, "expected 2 clear land tiles for cow & nailong");

  await clickSelector("#exitGame");
  await waitUntil("!document.getElementById('exitConfirmOverlay').hidden");
  await clickSelector("#confirmExitGame");
  const savedCard1 = await waitUntil(`(() => {
    if (wildsGame.started || document.getElementById('startScreen').hidden) return null;
    const card = document.querySelector('.save-card[data-save-id=${JSON.stringify(createdSaveId)}]');
    if (!card || !card.textContent.includes('第 3 天')) return null;
    return {
      name: card.querySelector('.save-card-name')?.textContent,
      text: card.textContent,
      restoreDisabled: card.querySelector('[data-action="restore"]')?.disabled,
    };
  })()`);
  check("exit autosaves named world into lobby with day/seed and disabled restore button", Boolean(savedCard1 && savedCard1.name === "测试档案Alpha" && savedCard1.text.includes("SAVE-E2E-2026") && savedCard1.text.includes("第 3 天") && savedCard1.restoreDisabled === true), JSON.stringify(savedCard1));

  await clickSelector(`.save-card[data-save-id=${JSON.stringify(createdSaveId)}] [data-action="backup"]`);
  const afterBackup1 = await waitUntil(`(() => {
    const card = document.querySelector('.save-card[data-save-id=${JSON.stringify(createdSaveId)}]');
    const pill = card?.querySelector('.save-backup-pill')?.textContent;
    const restoreBtn = card?.querySelector('[data-action="restore"]');
    if (pill !== '1 份备份' || restoreBtn?.disabled) return null;
    return { pill, disabled: restoreBtn.disabled };
  })()`);
  assert(afterBackup1?.pill === "1 份备份", "expected 1 backup pill");

  await clickSelector(`.save-card[data-save-id=${JSON.stringify(createdSaveId)}] [data-action="play"]`);
  const reloaded1 = await waitUntil(`(() => {
    const g = window.wildsGame;
    if (!g.started || document.getElementById('startScreen').hidden === false || g.currentSaveId !== ${JSON.stringify(createdSaveId)}) return null;
    const cow = g.mobs.find((m) => m.type === 'cow');
    const nailong = g.mobs.find((m) => m.type === 'nailong');
    return {
      health: g.player.health,
      day: g.clock.day,
      slot0: g.inventory.equipment[0],
      cow: cow ? { health: cow.health, type: cow.type } : null,
      nailong: nailong ? { health: nailong.health, type: nailong.type } : null,
      mobCount: g.mobs.length,
    };
  })()`);
  check("re-entering save preserves player inventory, vitals and exact cow/nailong mobs", Boolean(reloaded1 && reloaded1.health === 83 && reloaded1.day === 3 && reloaded1.slot0?.itemId === "cooked_beef" && reloaded1.slot0?.count === 4 && reloaded1.cow?.health === 77 && reloaded1.nailong?.health === 45 && reloaded1.mobCount === 2), JSON.stringify(reloaded1));

  // 修改进度后退出并创建第 2 份备份，再从备份弹窗还原第 1 份备份
  await evaluate(`(() => {
    const g = window.wildsGame;
    g.updateSpawner = () => {};
    g.mobSpawnTimer = 999;
    g.player.health = 42;
    g.player.satiety = 60;
    g.clock.day = 5;
    g.inventory.setSlot("equipment", 0, { itemId: "lollipop", count: 2 });
    g.renderInventory();
    const cow = g.mobs.find((m) => m.type === "cow");
    if (cow) cow.health = 21;
    g.mobs = g.mobs.filter((m) => m.type !== "nailong");
    return true;
  })()`);
  await clickSelector("#exitGame");
  await waitUntil("!document.getElementById('exitConfirmOverlay').hidden");
  await clickSelector("#confirmExitGame");
  const savedCard2 = await waitUntil(`(() => {
    if (wildsGame.started || document.getElementById('startScreen').hidden) return null;
    const card = document.querySelector('.save-card[data-save-id=${JSON.stringify(createdSaveId)}]');
    if (!card || !card.textContent.includes('第 5 天')) return null;
    return { text: card.textContent };
  })()`);
  assert(savedCard2, "expected card updated to day 5 after second exit");

  await clickSelector(`.save-card[data-save-id=${JSON.stringify(createdSaveId)}] [data-action="backup"]`);
  const afterBackup2 = await waitUntil(`(() => {
    const card = document.querySelector('.save-card[data-save-id=${JSON.stringify(createdSaveId)}]');
    const pill = card?.querySelector('.save-backup-pill')?.textContent;
    return pill === '2 份备份' ? pill : null;
  })()`);
  assert(afterBackup2 === "2 份备份", "expected 2 backups pill");

  await clickSelector(`.save-card[data-save-id=${JSON.stringify(createdSaveId)}] [data-action="restore"]`);
  const modalState = await waitUntil(`(() => {
    const modal = document.getElementById('backupModal');
    const items = [...document.querySelectorAll('#backupList .backup-item')];
    if (!modal || modal.hidden || items.length !== 2) return null;
    return items.map((el) => ({
      backupId: el.dataset.backupId,
      title: el.querySelector('.backup-item-title strong')?.textContent,
      meta: el.querySelector('.backup-item-meta')?.textContent,
    }));
  })()`);
  const firstBackupItem = modalState?.find((b) => b.title === "备份 #1");
  check("backup modal retains multiple historical backups for selective restore", Boolean(modalState?.length === 2 && firstBackupItem && firstBackupItem.meta.includes("第 3 天")), JSON.stringify(modalState));

  await clickSelector(`#backupList .backup-item[data-backup-id=${JSON.stringify(firstBackupItem.backupId)}] [data-backup-action="restore"]`);
  const restoredCard = await waitUntil(`(() => {
    if (!document.getElementById('backupModal').hidden) return null;
    const card = document.querySelector('.save-card[data-save-id=${JSON.stringify(createdSaveId)}]');
    if (!card || !card.textContent.includes('第 3 天')) return null;
    return {
      pill: card.querySelector('.save-backup-pill')?.textContent,
      text: card.textContent,
    };
  })()`);
  assert(restoredCard?.pill === "2 份备份", "expected backups retained after selective restore");

  await clickSelector(`.save-card[data-save-id=${JSON.stringify(createdSaveId)}] [data-action="play"]`);
  const restoredGame = await waitUntil(`(() => {
    const g = window.wildsGame;
    if (!g.started || g.currentSaveId !== ${JSON.stringify(createdSaveId)}) return null;
    const cow = g.mobs.find((m) => m.type === 'cow');
    const nailong = g.mobs.find((m) => m.type === 'nailong');
    return {
      health: g.player.health,
      day: g.clock.day,
      slot0: g.inventory.equipment[0],
      cowHealth: cow?.health,
      nailongHealth: nailong?.health,
    };
  })()`);
  check("restoring backup #1 rolls back player state and restores removed nailong and cow HP", Boolean(restoredGame && restoredGame.health === 83 && restoredGame.day === 3 && restoredGame.slot0?.itemId === "cooked_beef" && restoredGame.slot0?.count === 4 && restoredGame.cowHealth === 77 && restoredGame.nailongHealth === 45), JSON.stringify(restoredGame));

  await clickSelector("#exitGame");
  await waitUntil("!document.getElementById('exitConfirmOverlay').hidden");
  await clickSelector("#confirmExitGame");
  await waitUntil(`!wildsGame.started && !!document.querySelector('.save-card[data-save-id=${JSON.stringify(createdSaveId)}]')`);

  await clickSelector(`.save-card[data-save-id=${JSON.stringify(createdSaveId)}] [data-action="delete"]`);
  const deletePrompt = await waitUntil(`(() => {
    const modal = document.getElementById('deleteSaveModal');
    if (!modal || modal.hidden) return null;
    return document.getElementById('deleteSaveMessage')?.textContent || '';
  })()`);
  await clickSelector("#confirmDeleteSave");
  const deletedResult = await waitUntil(`(async () => {
    if (!document.getElementById('deleteSaveModal').hidden) return null;
    if (document.querySelector('.save-card[data-save-id=${JSON.stringify(createdSaveId)}]')) return null;
    const leftBackups = await Wilds.SaveStore.listBackups(${JSON.stringify(createdSaveId)});
    return { removedFromDom: true, leftBackupsCount: leftBackups.length };
  })()`);
  check("deleting save confirms backup count, removes card and cascades backup deletion", Boolean(deletePrompt?.includes("2 份历史备份") && deletedResult?.removedFromDom && deletedResult?.leftBackupsCount === 0), JSON.stringify({ deletePrompt, deletedResult }));

  const scrollLobbyCheck = await waitUntil(`(async () => {
    const ids = [];
    for (let i = 1; i <= 6; i++) {
      const id = 'scroll-check-' + i;
      ids.push(id);
      await Wilds.SaveStore.putSave({
        id,
        name: '滚动测试存档 ' + i,
        mode: i % 3 === 0 ? 'creative' : i % 2 === 0 ? 'hardcore' : 'survival',
        seedText: '12345678',
        updatedAt: Date.now() - i * 1000,
        summary: { day: i, timeText: '12:00', phaseLabel: '白天', depth: 0, exploredCount: 100 * i, backupCount: 0 },
        snapshot: { clock: { day: i, time: 43200 }, player: { health: 100 } },
      });
    }
    await wildsGame.refreshSaveLobby();
    const list = document.getElementById('saveList');
    if (!list) return null;
    const cards = [...list.querySelectorAll('.save-card')];
    const buttonsIntact = cards.every((card) => {
      const cr = card.getBoundingClientRect();
      const acts = card.querySelector('.save-card-actions');
      return acts && acts.getBoundingClientRect().bottom <= cr.bottom + 1;
    });
    const overflows = list.scrollHeight > list.clientHeight;
    list.scrollTop = list.scrollHeight;
    const scrolledDown = list.scrollTop > 0;
    for (const id of ids) await Wilds.SaveStore.deleteSave(id);
    await wildsGame.refreshSaveLobby();
    return { count: cards.length, buttonsIntact, overflows, scrolledDown };
  })()`);
  check("save lobby scrolls with mouse wheel when multiple saves overflow without clipping card buttons", Boolean(scrollLobbyCheck && scrollLobbyCheck.count >= 6 && scrollLobbyCheck.buttonsIntact && scrollLobbyCheck.overflows && scrollLobbyCheck.scrolledDown), JSON.stringify(scrollLobbyCheck));

  await clickSelector("#startGameBtn");
  const bossUiCheck = await waitUntil(`(() => {
    const g = window.wildsGame;
    if (!g.started) return null;
    const banner = document.getElementById('bossBanner');
    const bar = document.getElementById('bossBar');
    const fill = document.getElementById('bossBarFill');
    const vp = document.getElementById('viewport');
    const bannerDisplay = getComputedStyle(banner).display;
    const barDisplay = getComputedStyle(bar).display;
    bar.hidden = false;
    const barRect = bar.getBoundingClientRect();
    const vpRect = vp.getBoundingClientRect();
    const fillBg = getComputedStyle(fill).backgroundImage;
    bar.hidden = true;
    return {
      bannerHidden: banner.hidden,
      bannerDisplay,
      barDisplay,
      barWidth: Math.round(barRect.width),
      vpWidth: Math.round(vpRect.width),
      fillBg,
    };
  })()`);
  check(
    "boss banner/bar stay hidden on start and boss bar spans full viewport width in red when shown",
    Boolean(
      bossUiCheck &&
      bossUiCheck.bannerHidden &&
      bossUiCheck.bannerDisplay === "none" &&
      bossUiCheck.barDisplay === "none" &&
      bossUiCheck.barWidth >= bossUiCheck.vpWidth - 4 &&
      /rgb\(230,\s*34,\s*41\)|#e62229/i.test(bossUiCheck.fillBg)
    ),
    JSON.stringify(bossUiCheck)
  );

  check("no uncaught JavaScript or console errors", errors.length === 0, errors.join(" | "));
  console.log(`\n  ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exitCode = 1;
} finally {
  close();
}
