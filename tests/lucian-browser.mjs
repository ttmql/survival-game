// Real-browser Dark Lucian & holy gun checks. Run using run-browser-test.ps1 -CheckScript lucian-browser.mjs.
import assert from "node:assert/strict";
import { connectCdp, delay } from "./cdp-helper.mjs";

const port = Number(process.argv[2]), url = process.argv[3];
const { errors, send, evaluate, screenshot: takeShot, pressKey: press, close } = await connectCdp(port);
const screenshot = name => takeShot(name, { prefix: "browser-" });
try {
 await send('Page.enable');await send('Runtime.enable');await send('Page.navigate',{url});
 for(let i=0;i<100;i++){if(await evaluate('!!globalThis.wildsGame'))break;await delay(100);}
 await evaluate(`(()=>{const g=wildsGame;g.beginGameFromStart();g.mobs=[];g.updateSpawner=()=>{};
 g.world={...g.world,terrainAt:()=>Wilds.TERRAIN.GRASS,featureAt:()=>Wilds.FEATURE.NONE,waterDepthAt:()=>0};g.player.world=g.world;g.renderer.setWorld(g.world);g.placedObjects.clear();g.placedObjectTiles.clear();g.invalidateRooms();
 g.player.x=10;g.player.y=10;g.lastPlayerSafe={x:10,y:10};g.clock.setTimeOfDay(22);g.player.health=10000;g.firstNightLucianSpawned=true;
 const m=g.spawnMob('dark_lucian',6,0);m.cullingCooldown=0;g.updateCulling(m,0);return true;})()`);
 await delay(700);await screenshot('dark-lucian-culling');
 assert.equal(await evaluate("wildsGame.mobs.some(m=>m.type==='dark_lucian'&&m.maxHealth===100)"),true);
 assert.equal(await evaluate("wildsGame.projectiles.some(p=>p.type==='culling_bullet'&&p.skill==='culling'&&p.damage===10)"),true);
 await evaluate(`(()=>{
   const g=wildsGame;g.mobs=[];g.projectiles=[];
   g.inventory.equipment[0]={itemId:'lucian_holy_gun',count:1,durability:5};
   g.inventory.equipment[3]={itemId:'lucian_holy_gun',count:1,durability:5};
   g.inventory.backpack[0]={itemId:'enderman_portal',count:1,durability:15};
   g.selectedSlot={area:'equipment',index:3};
   g.renderInventory();
 })()`);
 const hotkeys = () => evaluate(`[...document.querySelectorAll('#hotbar .skill-binding')].map(key => key.textContent)`);
 assert.deepEqual(await hotkeys(), ['1', '1']);
 await press('Tab', 'Tab');
 assert(await evaluate("!wildsGame.skillKeyboard.hidden && !wildsGame.paused"));
 assert.equal(await evaluate("document.querySelectorAll('#skillKeyboard .skill-key-icon').length"),1);
 assert.match(await evaluate("document.querySelector('#skillKeyboard [data-code=KeyW]').textContent"),/向上/);
 const drag = (from, to) => evaluate(`(() => {
   const icon = document.querySelector('#skillKeyboard [data-code="${from}"] .skill-key-icon');
   const key = document.querySelector('#skillKeyboard [data-code="${to}"]');
   const dataTransfer = new DataTransfer();
   icon.dispatchEvent(new DragEvent('dragstart', {dataTransfer, bubbles:true}));
   if (!key.dispatchEvent(new DragEvent('dragover', {dataTransfer, bubbles:true, cancelable:true}))) {
     key.dispatchEvent(new DragEvent('drop', {dataTransfer, bubbles:true, cancelable:true}));
   }
 })()`);
 await drag('Digit1', 'KeyW');
 assert.deepEqual(await hotkeys(), ['1', '1']);
 await drag('Digit1', 'KeyF');
 assert.deepEqual(await hotkeys(), ['F', 'F']);
 await screenshot('skill-keyboard');
 await press('Tab', 'Tab');
 assert(await evaluate("wildsGame.skillKeyboard.hidden && !wildsGame.paused"));
 await press('Digit1', '1');
 assert.equal(await evaluate('wildsGame.selectedSlot.index'), 3);
 const aim = await evaluate(`(() => {const r = wildsGame.canvas.getBoundingClientRect();return {x:r.left+r.width*.75,y:r.top+r.height*.5};})()`);
 await send('Input.dispatchMouseEvent', {type:'mouseMoved', ...aim});
 await press('KeyF', 'f');
 await delay(1200);
 assert.equal(await evaluate("wildsGame.inventory.equipment[0].durability"),4);
 assert.equal(await evaluate("wildsGame.inventory.equipment[3].durability"),5);
 assert(await evaluate("wildsGame.holyGunRemaining(wildsGame.inventory.equipment[0]) === wildsGame.holyGunRemaining(wildsGame.inventory.equipment[3])"));
 assert.equal(await evaluate("wildsGame.projectiles.some(p=>p.type==='culling_bullet'&&p.owner==='player')"),true);
 assert.equal(await evaluate("wildsGame.inventoryButtons.equipment[0].querySelector('.skill-durability').textContent"),'4/5');
 assert.equal(await evaluate("wildsGame.inventoryButtons.equipment[0].querySelector('.skill-cooldown').textContent.includes('s')"),true);
 await screenshot('holy-gun-cooldown');
 assert.equal(await evaluate('wildsGame.canvas.width'),480);assert.equal(await evaluate('wildsGame.canvas.height'),300);
 assert.equal(await evaluate('wildsGame.renderer.projectileCanvas.width'),1440);
 assert.equal(await evaluate("getComputedStyle(wildsGame.renderer.projectileCanvas).pointerEvents"),'none');
 await evaluate(`(()=>{const g=wildsGame;g.holyGunCasts=[];g.projectiles=[];g.mobs=[];g.inventory.equipment[7]={itemId:'wall',count:1};g.selectedSlot={area:'equipment',index:7};g.placeSelectedObject(2,0);return true;})()`);
 const masked=await evaluate(`(()=>{const g=wildsGame,r=g.renderer,p=[{type:'culling_bullet',owner:'player',x:50,y:10,vx:270,vy:0}];
 const render=objects=>r.render(g.player,g.elapsed,{darkness:0,warm:0},[],null,objects,[],p,null);
 render([]);const visible=r.projectileCanvas.getContext('2d').getImageData(280*3,150*3,1,1).data[3];
 render([...g.placedObjects.values()]);const blocked=r.projectileCanvas.getContext('2d').getImageData(280*3,150*3,1,1).data[3];
 return {visible,blocked};})()`);
 assert(masked.visible>0);assert.equal(masked.blocked,0);
 await send('Input.dispatchKeyEvent',{type:'keyDown',code:'KeyA',key:'a'});await delay(150);
 await send('Input.dispatchKeyEvent',{type:'keyUp',code:'KeyA',key:'a'});await delay(60);
 const stoppedX=await evaluate('wildsGame.player.x');await delay(150);assert.equal(await evaluate('wildsGame.player.x'),stoppedX);
 assert.equal(await evaluate('wildsGame.renderer.projectileCanvas.hidden'),true);
 assert.deepEqual(errors,[]);console.log('Lucian browser check passed: skill keyboard, rebinding, shared cooldown, leftmost durability and projectiles.');
}finally{close();}
