import assert from 'node:assert/strict';
import { connectCdp, delay } from './cdp-helper.mjs';

const port = Number(process.argv[2]), url = process.argv[3];
const { errors, send, evaluate, clickSelector: click, pressKey: key, screenshot: takeShot, close } = await connectCdp(port);
const shot = name => takeShot(name, { prefix: 'browser-' });
async function assertLivePanel(panel) {
 const before = await evaluate('({time:wildsGame.clock.time, cooldownClock:wildsGame.holyGunTime, audio:wildsGame.audioUpdates})');
 await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
 const after = await evaluate('({panel:wildsGame.activeGamePanel(), paused:wildsGame.paused, time:wildsGame.clock.time, cooldownClock:wildsGame.holyGunTime, audio:wildsGame.audioUpdates, audioState:wildsGame.audio.ctx?.state})');
 assert.equal(after.panel, panel);
 assert.equal(after.paused, false);
 assert.equal(after.audioState, 'running');
 assert(after.time > before.time && after.cooldownClock > before.cooldownClock && after.audio > before.audio, `${panel} must keep simulation and audio running`);
}
try{
 const pageUrl = new URL(url);
 pageUrl.searchParams.delete('mute');
 await send('Page.enable');await send('Runtime.enable');await send('Page.navigate',{url:pageUrl.href});
 for(let i=0;i<100;i++){if(await evaluate('!!globalThis.wildsGame'))break;await delay(100);}
 await shot('mode-start');await click('input[name="gameMode"][value="creative"]');
 await evaluate('document.getElementById("seedInput").value="123456"');await click('#startGameBtn');
 const initial=await evaluate(`(()=>{const g=wildsGame;g.weatherSeed=undefined;g.updateSpawner=()=>{};g.spawnFirstNightLucian=()=>false;return{creative:g.isCreative(),seed:g.seedText,empty:g.inventory.equipment.every(s=>s===null),backpack:g.inventory.backpack.every(s=>s===null),fixtures:g.placedObjects.size,debug:!!g.world.isDebugMap,vitals:document.getElementById('vitalsPanel').hidden};})()`);
 assert.deepEqual(initial,{creative:true,seed:'123456',empty:true,backpack:true,fixtures:0,debug:false,vitals:true});
 await evaluate(`(() => {
  const g = wildsGame, update = g.audio.update;
  g.audioUpdates = 0;
  g.audio.update = state => { g.audioUpdates++; update.call(g.audio, state); };
 })()`);
 await evaluate(`(()=>{const g=wildsGame;g.world.terrainAt=()=>Wilds.TERRAIN.GRASS;g.world.featureAt=()=>Wilds.FEATURE.NONE;g.world.waterDepthAt=()=>0;g.player.x=10;g.player.y=10;g.lastPlayerSafe={x:10,y:10};})()`);
 await click('#bagButton');assert.equal(await evaluate('document.getElementById("backpackTitle").textContent'),'全部物品');
 await assertLivePanel('backpack');
 assert(await evaluate('document.getElementById("backpackGrid").hidden'));
 await click('#creativeItemGrid [data-item="wood_axe"]');await click('#hotbar [data-index="3"]');
 assert.equal(await evaluate('wildsGame.inventory.equipment[3].count'),1);
 assert((await evaluate("document.querySelectorAll('#hotbar .inv-slot')[3].textContent")).includes('∞'));
 await click('#creativeCategories [data-category="materials"]');await click('#creativeItemGrid [data-item="wood"]');await click('#hotbar [data-index="4"]');
 assert.equal(await evaluate('wildsGame.inventory.equipment[4].count'),64);await shot('creative-catalogue');
 // Search mode verification
 const pxBeforeSearch = await evaluate('wildsGame.player.x');
 await click('#creativeCategories [data-category="search"]');
 assert.equal(await evaluate('wildsGame.creativeCategory'), 'search');
 const totalItems = await evaluate('Object.keys(Wilds.ITEMS).length');
 assert.equal(await evaluate('document.querySelectorAll("#creativeItemGrid .creative-item").length'), totalItems);
 await evaluate(`(() => { const inp = document.getElementById("creativeSearchInput"); inp.value = "灯笼"; inp.dispatchEvent(new Event("input", { bubbles: true })); })()`);
 assert(await evaluate('document.querySelectorAll("#creativeItemGrid [data-item=floor_lantern]").length === 1'));
 assert(await evaluate('document.getElementById("creativeSearchCount").textContent.includes("找到")'));
 await click('#creativeItemGrid [data-item="floor_lantern"]');
 await click('#hotbar [data-index="7"]');
 assert.equal(await evaluate('wildsGame.inventory.equipment[7].itemId'), 'floor_lantern');
 await evaluate(`(() => { const inp = document.getElementById("creativeSearchInput"); inp.value = "河豚"; inp.dispatchEvent(new Event("input", { bubbles: true })); })()`);
 assert(await evaluate('document.querySelectorAll("#creativeItemGrid [data-item=pufferfish_meat]").length === 1 && document.querySelectorAll("#creativeItemGrid [data-item=cooked_pufferfish_meat]").length === 1'));
 await evaluate(`(() => { const inp = document.getElementById("creativeSearchInput"); inp.value = "不存在的xyz"; inp.dispatchEvent(new Event("input", { bubbles: true })); })()`);
 assert.equal(await evaluate('document.querySelectorAll("#creativeItemGrid .creative-item").length'), 0);
 assert(await evaluate('document.querySelectorAll("#creativeItemGrid .creative-empty-state").length === 1'));
 // Typing movement letters while focused on search input must not move player or trigger shortcuts
 await evaluate('document.getElementById("creativeSearchInput").focus()');
 await key('KeyD','d');
 await key('Space',' ');
 assert.equal(await evaluate('wildsGame.player.x'), pxBeforeSearch);
 assert.equal(await evaluate('wildsGame.paused'), false);
 await click('#creativeSearchClear');
 assert.equal(await evaluate('document.getElementById("creativeSearchInput").value'), '');
 assert.equal(await evaluate('document.querySelectorAll("#creativeItemGrid .creative-item").length'), totalItems);
 await click('#creativeCategories [data-category="equipment"]');
 assert.equal(await evaluate('wildsGame.creativeCategory'), 'equipment');
 assert.equal(await evaluate('wildsGame.creativeSearchQuery'), '');
 await click('#creativeItemGrid [data-item="summoner_bracelet"]');
 await click('#hotbar [data-index="5"]');await click('#hotbar [data-index="6"]');
 await key('Escape','Escape');assert(await evaluate('!wildsGame.backpackOpen && wildsGame.backpackOverlay.hidden'));
 await click('#hotbar [data-index="5"]');
 await assertLivePanel('summoner');
 assert.equal(await evaluate("document.querySelectorAll('#summonerSpells button').length"), 9);
 assert.equal(await evaluate("document.querySelector('[data-spell=flash]').getAttribute('aria-pressed')"), 'true');
 await click('[data-spell=teleport]');
 assert.deepEqual(await evaluate("[...document.querySelectorAll('#hotbar .skill-name')].map(label => label.textContent)"), ['传送', '传送']);
 await shot('summoner-bracelet');
 await key('Escape', 'Escape');
 await click('#hotbar [data-index="3"]');
 assert.equal(await evaluate('wildsGame.getHeldEquipment().item.id'), 'wood_axe');
 await key('KeyM', 'm');
 const teleportAim = await evaluate(`(() => {
  const g = wildsGame, rect = g.worldMapCanvas.getBoundingClientRect();
  return {x:rect.left + (g.player.tileX + 3.5 - g.mapCamX) * 8 * rect.width / g.worldMapCanvas.width,
    y:rect.top + (g.player.tileY + .5 - g.mapCamY) * 8 * rect.height / g.worldMapCanvas.height};
 })()`);
 await send('Input.dispatchMouseEvent', {type:'mouseMoved', ...teleportAim});
 assert(await evaluate('wildsGame.summoner.teleportPreview(wildsGame.mapPortalTarget, true)?.valid'));
 assert.match(await evaluate('wildsGame.mapActionHint.textContent'), /6 手环传送 150格/);
 await key('Digit6', '6');
 assert(await evaluate('wildsGame.summoner.channel && !wildsGame.mapOpen'));
 await evaluate('wildsGame.summoner.update(5)');
 assert.equal(await evaluate('wildsGame.player.tileX'), 3);
 assert.equal(await evaluate('wildsGame.inventory.equipment[5].durability'), 25);
 await click('#hotbar [data-index="6"]');await click('[data-spell=ghost]');await key('Escape', 'Escape');
 await key('KeyF','f');assert(await evaluate('wildsGame.player.fastTravel'));
 await send('Input.dispatchKeyEvent',{type:'keyDown',code:'KeyD',key:'d'});
 await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
 const speed=await evaluate('wildsGame.player.speed');assert.equal(speed,await evaluate('Wilds.CONFIG.PLAYER_SPEED*5'));
 await send('Input.dispatchKeyEvent',{type:'keyUp',code:'KeyD',key:'d'});await key('KeyF','f');assert(!await evaluate('wildsGame.player.fastTravel'));
 await click('#switchGameMode');
 assert.deepEqual(await evaluate('({mode:wildsGame.gameMode,creative:wildsGame.player.creative,vitals:document.getElementById("vitalsPanel").hidden})'),{mode:'survival',creative:false,vitals:false});
 await key('Digit6', '6');
 await click('#hotbar [data-index="6"]');
 assert(await evaluate('wildsGame.summonerOpen && [...wildsGame.summonerSpells.children].every(button => button.disabled)'));
 assert.deepEqual(await evaluate('[wildsGame.inventory.equipment[5].durability, wildsGame.inventory.equipment[6].durability]'), [24, 25]);
 assert.equal(await evaluate('wildsGame.summoner.selection'), 'ghost');
 await key('Escape', 'Escape');
 for (const [open, panel] of [
  ['openBackpack()', 'backpack'], ['openWorkbench()', 'workbench'],
  ['openStorage({storage:new Array(32).fill(null)})', 'storage'], ['openFurnace({fuel:0})', 'furnace'], ['openStele()', 'stele'],
 ]) {
  await evaluate(`wildsGame.${open}`);
  await assertLivePanel(panel);
  await key('Escape', 'Escape');
  assert(await evaluate(`!wildsGame.${panel}Open && wildsGame.${panel}Overlay.hidden`));
 }
 await evaluate('wildsGame.worldBeforeN = wildsGame.world; true');
 await key('KeyN', 'n');
 assert(await evaluate('wildsGame.world === wildsGame.worldBeforeN'));
 await key('KeyM', 'm');
 await assertLivePanel('map');
 const xOnMap = await evaluate('wildsGame.player.x');
 await send('Input.dispatchKeyEvent',{type:'keyDown',code:'KeyD',key:'d'});
 await assertLivePanel('map');
 await send('Input.dispatchKeyEvent',{type:'keyUp',code:'KeyD',key:'d'});
 assert.equal(await evaluate('wildsGame.player.x'), xOnMap);
 await key('Tab', 'Tab');
 await assertLivePanel('skillKeyboard');
 assert.equal(await evaluate("document.querySelector('#skillKeyboard [data-code=Escape] span').textContent"), '退出');
 assert.equal(await evaluate("document.querySelector('#skillKeyboard [data-code=Tab] span').textContent"), '按键切换');
 assert(await evaluate("!document.querySelector('#skillKeyboard [data-code=KeyN]').classList.contains('is-fixed')"));
 assert(await evaluate("document.querySelector('#skillKeyboard [data-code=KeyF]').classList.contains('is-fixed')"));
 await key('Escape', 'Escape');
 assert(await evaluate('wildsGame.skillKeyboard.hidden && !wildsGame.paused'));
 await assertLivePanel('map');
 await key('KeyM', 'm');
 assert(await evaluate('!wildsGame.mapOpen && wildsGame.mapOverlay.hidden'));
 await evaluate('wildsGame.inventory.setSlot("backpack",0,{itemId:"rock",count:7});wildsGame.player.takeDamage(10)');assert.equal(await evaluate('wildsGame.player.health'),90);
 await click('#switchGameMode');assert.equal(await evaluate('wildsGame.inventory.backpack[0].count'),7);assert.equal(await evaluate('wildsGame.player.health'),100);
 await click('#switchGameMode');assert.equal(await evaluate('wildsGame.inventory.backpack[0].count'),7);
 await key('KeyM', 'm');
 await evaluate('wildsGame.player.takeDamage(100);wildsGame.die()');
 assert(await evaluate('wildsGame.isDead && wildsGame.mapOverlay.hidden && !wildsGame.activeGamePanel()'));
 await click('#returnCreativeAfterDeath');assert(await evaluate('!wildsGame.isDead && wildsGame.isCreative()'));await shot('creative-game');
 const melee=await evaluate(`(()=>{const g=wildsGame;g.weatherSeed=undefined;g.clock.setTimeOfDay(22);g.player.x=10;g.player.y=10;g.lastPlayerSafe={x:10,y:10};g.mobs=[];
   g.inventory.equipment.fill(null);g.selectedSlot={area:'equipment',index:0};g.syncHeldStats();g.renderInventory();g.nextAttackAt=0;
   g.testEnderman=g.spawnMob('enderman',2,0);g.testEnderman.speed=0;
   const r=g.canvas.getBoundingClientRect(),s=Math.max(r.width/480,r.height/300);
   return{x:r.left+280*s-(480*s-r.width)/2,y:r.top+124*s-(300*s-r.height)/2};})()`);
 await send('Input.dispatchMouseEvent',{type:'mouseMoved',...melee});await delay(100);
 assert(!await evaluate('wildsGame.testEnderman.provoked'));
 await send('Input.dispatchMouseEvent',{type:'mousePressed',...melee,button:'left',clickCount:1});
 await send('Input.dispatchMouseEvent',{type:'mouseReleased',...melee,button:'left',clickCount:1});
 assert.deepEqual(await evaluate('({health:wildsGame.testEnderman.health,aggro:wildsGame.testEnderman.aggro,provoked:wildsGame.testEnderman.provoked})'),{health:85,aggro:false,provoked:false});
 const pickup=await evaluate(`(()=>{const g=wildsGame;g.inventory.backpack.fill(null);g.drops=[];
   for(let n=0;n<8;n++)g.inventory.setSlot('equipment',n,{itemId:'wood',count:64});
   g.spawnDrop('rock',3,g.player.tileX,g.player.tileY);g.drops[0].armed=true;g.collectNearbyDrops(performance.now());
   return {drops:g.drops.length,item:g.inventory.backpack[0].itemId,count:g.inventory.backpack[0].count,hidden:document.getElementById('backpackGrid').hidden};})()`);
 assert.deepEqual(pickup,{drops:0,item:'rock',count:3,hidden:true});
 await click('#switchGameMode');await click('#bagButton');
 assert.equal(await evaluate('document.querySelector("#backpackGrid .inv-slot").dataset.item'),'rock');
 assert(!await evaluate('document.getElementById("backpackGrid").hidden'));
 await click('#closeBackpack');await click('#switchGameMode');assert.equal(await evaluate('wildsGame.inventory.backpack[0].count'),3);
 await click('#exitGame');
 await assertLivePanel('exitConfirmation');
 await shot('exit-confirm');await click('#cancelExitGame');assert(await evaluate('wildsGame.started && !wildsGame.paused'));
 await click('#exitGame');await click('#confirmExitGame');
 assert.deepEqual(await evaluate('({started:wildsGame.started,world:wildsGame.world,player:wildsGame.player,objects:wildsGame.placedObjects.size,equipment:wildsGame.inventory.equipment.some(Boolean),backpack:wildsGame.inventory.backpack.some(Boolean),start:document.getElementById("startScreen").hidden})'),{started:false,world:null,player:null,objects:0,equipment:false,backpack:false,start:false});
 await click('input[name="gameMode"][value="survival"]');await click('#startGameBtn');
 assert.deepEqual(await evaluate('({mode:wildsGame.gameMode,first:wildsGame.inventory.equipment[0],second:wildsGame.inventory.equipment[1].itemId,backpack:wildsGame.inventory.backpack.some(Boolean),toggle:document.getElementById("switchGameMode").hidden})'),{mode:'survival',first:null,second:'creation_scroll',backpack:false,toggle:true});
 await key('Space',' ');await click('#exitGameFromPause');await click('#cancelExitGame');assert(await evaluate('wildsGame.paused'));
 await click('#exitGameFromPause');await click('#confirmExitGame');assert(!await evaluate('wildsGame.started'));
 await click('input[name="gameMode"][value="hardcore"]');
 await evaluate('document.getElementById("seedInput").value="123456"');
 await click('#startGameBtn');
 await delay(200);
 await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
 const hcStart = await evaluate(`(() => {
   const g = wildsGame;
   const normalPrev = g.renderer.hardcore;
   g.renderer.hardcore = false;
   const normalAnimalColor = g.renderer.mobHealthBarColor({ monster: false });
   const normalMonsterColor = g.renderer.mobHealthBarColor({ monster: true });
   g.renderer.hardcore = normalPrev;
   return {
     mode: g.gameMode,
     weather: g.weatherAt(),
     dayText: document.getElementById("dayCount").textContent,
     toggleHidden: document.getElementById("switchGameMode").hidden,
     hasHardcoreBody: document.body.classList.contains("hardcore-mode"),
     rendererHardcore: g.renderer.hardcore,
     hcAnimalColor: g.renderer.mobHealthBarColor({ monster: false }),
     hcMonsterColor: g.renderer.mobHealthBarColor({ monster: true }),
     normalAnimalColor,
     normalMonsterColor,
   };
 })()`);
 assert.deepEqual(hcStart, {
   mode: 'hardcore',
   weather: 'storm',
   dayText: '第 1 天 · 雷雨',
   toggleHidden: true,
   hasHardcoreBody: true,
   rendererHardcore: true,
   hcAnimalColor: '#c96b56',
   hcMonsterColor: '#c96b56',
   normalAnimalColor: '#8ac56d',
   normalMonsterColor: '#c96b56',
 });

 const hcCombat = await evaluate(`(() => {
   const g = wildsGame;
   g.updateSpawner = () => {};
   g.spawnFirstNightLucian = () => false;
   g.mobs = [];
   g.world = { ...g.world, terrainAt: (tx) => tx <= 1 ? Wilds.TERRAIN.GRASS : Wilds.TERRAIN.OCEAN, waterDepthAt: (tx) => tx <= 1 ? 0 : tx === 2 ? 1 : 2, featureAt: () => Wilds.FEATURE.NONE };
   g.player.world = g.world;
   g.player.x = 10; g.player.y = 10;
   g.lastPlayerSafe = { x: 10, y: 10 };
   g.clock.setTimeOfDay(12);
   g.combatMusicUntil = 0;

   const sheep = g.spawnMob("sheep", 1, 0);
   sheep.x = 12; sheep.y = 10; sheep.attackAt = 0;
   g.updateMobs(0.05, performance.now());
   g.updateAudio(performance.now());
   g.renderer.drawMobs([sheep], sheep.x - 100, sheep.y - 100, 0);
   const sheepBarPixel = Array.from(g.renderer.ctx.getImageData(100, 83, 1, 1).data);
   const afterSheep = { health: g.player.health, sheepAggro: sheep.aggro, scene: g.audio.scene, sheepBarPixel };

   const fish = g.spawnMob("small_fish", 3, 0);
   for (let i = 0; i < 60; i++) g.updateMobs(0.05, performance.now() + 2000 + i * 50);
   const afterFish = { fishAggro: fish.aggro, fishLanded: fish.beached, fishHealth: fish.health, fishMax: fish.maxHealth, playerHealth: g.player.health };

   g.mobs = [];
   g.combatMusicUntil = 0;
   const farSheep = g.spawnMob("sheep", -20, 0);
   const farBeyond25Sheep = g.spawnMob("sheep", -40, 0);
   const farZombie = g.spawnMob("zombie", -20, 1);
   const farBeyond25Zombie = g.spawnMob("zombie", -40, 1);
   const farLucian = g.spawnMob("dark_lucian", -20, -1);
   const approachBaseNow = performance.now() + 10000;
   for (let i = 0; i < 10; i++) g.updateMobs(0.1, approachBaseNow + i * 100);
   g.updateAudio(approachBaseNow + 1000);
   const approachCheck = {
     sheep: { approaching: farSheep.approachingPlayer, aggro: farSheep.aggro, movedCloser: farSheep.x > -390 },
     farSheep: { approaching: farBeyond25Sheep.approachingPlayer, aggro: farBeyond25Sheep.aggro, movedCloser: farBeyond25Sheep.x > -790 },
     zombie: { approaching: farZombie.approachingPlayer, aggro: farZombie.aggro, movedCloser: farZombie.x > -390 },
     farZombie: { approaching: farBeyond25Zombie.approachingPlayer, aggro: farBeyond25Zombie.aggro, movedCloser: farBeyond25Zombie.x > -790 },
     lucian: { approaching: farLucian.approachingPlayer, aggro: farLucian.aggro, movedCloser: farLucian.x > -390 },
     combatMusicUntil: g.combatMusicUntil,
     scene: g.audio.scene,
   };

   g.mobs = [];
   g.clock.setTimeOfDay(22);
   g.placedObjects.clear();
   g.placedObjectTiles.clear();
   g.hasLantern = () => false;
   g.mobSpawnTimer = 0;
   Wilds.Game.prototype.updateSpawner.call(g, 0.1);
   const spawnTimerAfter = g.mobSpawnTimer;
   for (let i = 0; i < 240; i++) {
     g.mobSpawnTimer = 0;
     Wilds.Game.prototype.updateSpawner.call(g, 0.1);
   }
   const densityCounts = {
     animalTarget: g.animalTarget,
     landAnimals: g.mobs.filter(m => !m.monster && !m.aquatic).length,
     naturalMonsters: g.mobs.filter(m => m.monster && !m.fromCage).length,
     oceanAnimals: g.mobs.filter(m => m.aquatic).length,
     spawnTimerAfter,
   };

   const savedWorld = g.world;
   g.world = { ...g.world, depth: 1, terrainAt: () => Wilds.TERRAIN.ROCK, waterDepthAt: () => 0, featureAt: () => Wilds.FEATURE.NONE };
   g.player.world = g.world;
   g.mobs = [];
   for (let i = 0; i < 200; i++) {
     g.mobSpawnTimer = 0;
     Wilds.Game.prototype.updateSpawner.call(g, 0.1);
   }
   const caveSpawnCount = g.mobs.filter(m => m.monster && !m.fromCage).length;
   for (const m of [...g.mobs]) g.beginMobDeath(m, "player");
   const caveQuietAfterKills = g.world.quietUntil ?? null;
   const caveKillsRecorded = g.world.kills ?? null;
   g.mobs = [];
   g.world.quietUntil = 99999;
   for (let i = 0; i < 200; i++) {
     g.mobSpawnTimer = 0;
     Wilds.Game.prototype.updateSpawner.call(g, 0.1);
   }
   const caveRespawnCount = g.mobs.filter(m => m.monster && !m.fromCage).length;
   g.world = savedWorld;
   g.player.world = savedWorld;
   g.mobs = [];

   g.player.health = 0;
   g.die();
   const noRespawnDeath = {
     isDead: g.isDead,
     respawnHidden: g.respawnButton.hidden,
     noRespawnHidden: g.deathNoRespawn.hidden,
     newGameHidden: g.deathNewGameBtn.hidden,
     noRespawnText: g.deathNoRespawn.textContent,
   };

   g.closeDeath();
   g.player.health = 100;
   g.addPlacedObject(Wilds.ITEMS.respawn_stele, 0, 1, [{ tx: 0, ty: 1 }]);
   g.activateRespawnStele(g.placedObjectAt(0, 1));
   g.player.health = 0;
   g.die();
   const withRespawnDeath = {
     isDead: g.isDead,
     respawnHidden: g.respawnButton.hidden,
     noRespawnHidden: g.deathNoRespawn.hidden,
     newGameHidden: g.deathNewGameBtn.hidden,
   };
   g.respawnPlayer();
   const afterRespawn = {
     isDead: g.isDead,
     health: g.player.health,
     mode: g.gameMode,
   };

   const caveLavaMatches = [1, 2, 3].every(depth => {
     const normal = Wilds.Caves.generate(7, depth, false);
     const withFlag = Wilds.Caves.generate(7, depth, false, { hardcore: true });
     return normal.lava.size === withFlag.lava.size && (depth !== 1 || withFlag.lava.size === 0);
   });
   return {
     afterSheep,
     afterFish,
     approachCheck,
     densityCounts,
     caveChecks: { caveSpawnCount, caveQuietAfterKills, caveKillsRecorded, caveRespawnCount, caveLavaMatches },
     noRespawnDeath,
     withRespawnDeath,
     afterRespawn,
   };
 })()`);
 assert.deepEqual(hcCombat.afterSheep, { health: 95, sheepAggro: true, scene: "combat", sheepBarPixel: [201, 107, 86, 255] });
 assert.equal(hcCombat.afterFish.fishAggro, true);
 assert.equal(hcCombat.afterFish.fishLanded, true);
 assert.ok(hcCombat.afterFish.fishHealth < hcCombat.afterFish.fishMax);
 assert.ok(hcCombat.afterFish.playerHealth <= 90);
 assert.deepEqual(hcCombat.approachCheck, {
   sheep: { approaching: true, aggro: false, movedCloser: true },
   farSheep: { approaching: true, aggro: false, movedCloser: true },
   zombie: { approaching: true, aggro: false, movedCloser: true },
   farZombie: { approaching: true, aggro: false, movedCloser: true },
   lucian: { approaching: true, aggro: false, movedCloser: true },
   combatMusicUntil: 0,
   scene: "day1",
 });
 assert.equal(hcCombat.densityCounts.animalTarget, 5);
 assert.equal(hcCombat.densityCounts.landAnimals, 15);
 assert.equal(hcCombat.densityCounts.naturalMonsters, 12);
 assert.equal(hcCombat.densityCounts.oceanAnimals, 25);
 assert.equal(hcCombat.densityCounts.spawnTimerAfter, 0.4);
 assert.deepEqual(hcCombat.caveChecks, {
   caveSpawnCount: 15,
   caveQuietAfterKills: null,
   caveKillsRecorded: null,
   caveRespawnCount: 15,
   caveLavaMatches: true,
 });
 assert.deepEqual(hcCombat.noRespawnDeath, {
   isDead: true,
   respawnHidden: true,
   noRespawnHidden: false,
   newGameHidden: false,
   noRespawnText: "没有复活点 · 游戏结束",
 });
 assert.deepEqual(hcCombat.withRespawnDeath, {
   isDead: true,
   respawnHidden: false,
   noRespawnHidden: true,
   newGameHidden: true,
 });
 assert.deepEqual(hcCombat.afterRespawn, {
   isDead: false,
   health: 100,
   mode: "hardcore",
 });

 assert.deepEqual(errors,[]);console.log('Mode browser checks passed: start modes, hardcore rules, seed, catalogue/hotbar, flight, simulation, death recovery, exit cancellation and clean restart.');
}finally{close();}
