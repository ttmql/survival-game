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
 await click('#creativeCategories [data-category="equipment"]');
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
 await send('Input.dispatchKeyEvent',{type:'keyDown',code:'KeyD',key:'d'});await delay(180);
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
 const hcStart = await evaluate(`(() => {
   const g = wildsGame;
   return {
     mode: g.gameMode,
     weather: g.weatherAt(),
     dayText: document.getElementById("dayCount").textContent,
     toggleHidden: document.getElementById("switchGameMode").hidden,
     hasHardcoreBody: document.body.classList.contains("hardcore-mode"),
   };
 })()`);
 assert.deepEqual(hcStart, { mode: 'hardcore', weather: 'storm', dayText: '第 1 天 · 雷雨', toggleHidden: true, hasHardcoreBody: true });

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
   const afterSheep = { health: g.player.health, sheepAggro: sheep.aggro, scene: g.audio.scene };

   const fish = g.spawnMob("small_fish", 3, 0);
   for (let i = 0; i < 60; i++) g.updateMobs(0.05, performance.now() + 2000 + i * 50);
   const afterFish = { fishAggro: fish.aggro, fishLanded: fish.beached, fishHealth: fish.health, fishMax: fish.maxHealth, playerHealth: g.player.health };

   g.addPlacedObject(Wilds.ITEMS.respawn_stele, 0, 1, [{ tx: 0, ty: 1 }]);
   g.activateRespawnStele(g.placedObjectAt(0, 1));
   g.player.health = 0;
   g.die();
   const deathState = {
     isDead: g.isDead,
     respawnHidden: g.respawnButton.hidden,
     noRespawnHidden: g.deathNoRespawn.hidden,
     newGameHidden: g.deathNewGameBtn.hidden,
     noRespawnText: g.deathNoRespawn.textContent,
   };

   const cave = Wilds.Caves.generate(7, 1, false, { hardcore: true });
   const seen = new Set(["0,0"]), q = [[0, 0]];
   let floor = 0, lava = 0;
   for (const [x, y] of q) {
     const t = cave.terrainAt(x, y);
     if (t === Wilds.TERRAIN.BEDROCK) continue;
     floor++;
     if (t === Wilds.TERRAIN.LAVA) lava++;
     for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
       const k = (x + dx) + "," + (y + dy);
       if (!seen.has(k)) { seen.add(k); q.push([x + dx, y + dy]); }
     }
   }
   return { afterSheep, afterFish, deathState, caveRatio: lava / floor };
 })()`);
 assert.deepEqual(hcCombat.afterSheep, { health: 95, sheepAggro: true, scene: "combat" });
 assert.equal(hcCombat.afterFish.fishAggro, true);
 assert.equal(hcCombat.afterFish.fishLanded, true);
 assert.ok(hcCombat.afterFish.fishHealth < hcCombat.afterFish.fishMax);
 assert.ok(hcCombat.afterFish.playerHealth <= 90);
 assert.equal(hcCombat.deathState.isDead, true);
 assert.equal(hcCombat.deathState.respawnHidden, true);
 assert.equal(hcCombat.deathState.noRespawnHidden, false);
 assert.equal(hcCombat.deathState.newGameHidden, false);
 assert.ok(hcCombat.deathState.noRespawnText.includes("极限生存"));
 assert.ok(Math.abs(hcCombat.caveRatio - 0.7) <= 0.02, `caveRatio=${hcCombat.caveRatio}`);

 assert.deepEqual(errors,[]);console.log('Mode browser checks passed: start modes, hardcore rules, seed, catalogue/hotbar, flight, simulation, death recovery, exit cancellation and clean restart.');
}finally{close();}
