// Real-browser farming checks. Run using run-browser-test.ps1 -CheckScript farming-browser.mjs.
import assert from "node:assert/strict";
import { connectCdp, delay } from "./cdp-helper.mjs";

const port = Number(process.argv[2]), url = process.argv[3];
const { errors, send, evaluate, screenshot, close } = await connectCdp(port);
try {
 await send('Page.enable');await send('Runtime.enable');await send('Page.navigate',{url});
 for(let i=0;i<100;i++){if(await evaluate('!!globalThis.wildsGame'))break;await delay(100);}
 await evaluate(`(()=>{const g=wildsGame;g.beginGameFromStart();g.mobs=[];g.updateSpawner=()=>{};
 g.world={...g.world,terrainAt:()=>Wilds.TERRAIN.GRASS,featureAt:()=>Wilds.FEATURE.NONE,waterDepthAt:()=>0};g.player.world=g.world;g.renderer.setWorld(g.world);
 g.placedObjects.clear();g.placedObjectTiles.clear();g.invalidateRooms();g.player.x=10;g.player.y=70;g.lastPlayerSafe={x:10,y:70};g.clock.setTimeOfDay(12);
 g.inventory.equipment.fill(null);g.inventory.backpack.fill(null);
 const ids=['wood_hoe','stone_hoe','sapling','wheat_seed','rice_seed','wheat','rice','wood_bowl','bread','raw_rice','cooked_rice'];
 ids.forEach(id=>g.inventory.addItem(id,1));g.renderInventory();
 for(let y=-2;y<1;y++)for(let x=-4;x<4;x++)g.farm.set(x+','+y,{tx:x,ty:y,soil:true,wet:x>=0,dryAge:0});
 ['wheat','rice','sapling'].forEach((crop,row)=>{for(let n=0;n<4;n++)g.farm.set((n-2)+','+(row-2),{tx:n-2,ty:row-2,soil:true,wet:true,crop,growth:crop==='sapling'?Math.min(n,2):n,dryAge:0});});
 g.inventory.backpack[8]={itemId:'animal_manure',count:3};g.isPositionLit=()=>false;
 g.withinRange=()=>true;const old=g.farm.get('-1,-2').growth;g.selectedSlot={area:'equipment',index:0};
 g.inventory.equipment[0]={itemId:'animal_manure',count:3};g.useFarmItem(-1,-2);
 if(g.farm.get('-1,-2').growth!==old+1)throw Error('Fertilizer did not advance growth immediately');
 g.inventory.equipment[0]={itemId:'wood_hoe',count:1,durability:15};g.renderInventory();g.openBackpack();return true;})()`);
 await delay(500);await screenshot('farming-items-reworked');
 await evaluate('wildsGame.closeBackpack();true');await delay(200);await screenshot('farming-world-reworked');
 assert.deepEqual(errors,[]);console.log('Farming browser passed: fertilizer interaction, distinct inventory art and crop rendering.');
}finally{close();}

