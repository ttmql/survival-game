import assert from "node:assert/strict";
import {writeFile} from "node:fs/promises";

// Browser scenario uses the same local test session as the other gameplay checks.
const port=process.argv[2],url=process.argv[3];
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const tabs=await (await fetch("http://127.0.0.1:"+port+"/json/list")).json();
const ws=new WebSocket(tabs.find(t=>t.type==="page").webSocketDebuggerUrl);
await new Promise(r=>ws.onopen=r);
let id=0;
const requests=new Map(),errors=[];
ws.onmessage=e=>{
  const m=JSON.parse(e.data);
  if(m.method==="Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description);
  requests.get(m.id)?.(m.result);
  requests.delete(m.id);
};
function send(method,params={}) {
  return new Promise(r=>{requests.set(++id,r);ws.send(JSON.stringify({id,method,params}));});
}
async function run(expression) {
  const result=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
  if(result.exceptionDetails) throw Error(result.exceptionDetails.exception.description);
  return result.result.value;
}
async function preview(name) {
  const clip=await run(`(()=>{
    const box=document.getElementById("viewport").getBoundingClientRect();
    return {x:box.left+box.width/2-250,y:box.top+box.height/2-170,width:500,height:340,scale:1};
  })()`);
  const shot=await send("Page.captureScreenshot",{format:"png",clip});
  await writeFile(new URL("../screenshots/"+name+".png",import.meta.url),Buffer.from(shot.data,"base64"));
}
try {
  await send("Runtime.enable");
  await send("Page.navigate",{url});
  for(let i=0;i<70 && !await run("!!globalThis.wildsGame");i++) await delay(100);
  assert.deepEqual(errors,[]);
  await run(`(()=>{
    const g=wildsGame;
    g.seedInput.value="A"; g.beginGameFromStart();
    g.mobs=[];
    g.setGameMode("creative");
    globalThis.jump=()=>document.dispatchEvent(new KeyboardEvent("keydown",{code:"KeyG"}));
    globalThis.move=d=>{g.player.x=(d.tx+.5)*20;g.player.y=(d.ty+.5)*20};
    globalThis.surface=g.world;
    globalThis.entry=surface.entranceAt(118,-3);
    if(g.player.tileX!==77 || g.player.tileY!==15) throw Error("Unexpected spawn");
    for(const [tx,ty,to] of [[118,-3,1],[-127,52,2],[-19,-145,3]]) {
      const door=g.world.entranceAt(tx,ty);
      if(door?.to!==to) throw Error("Unexpected exit at "+tx+","+ty);
      move(door);
      jump();
    }
  })()`);
  await delay(400);
  assert.deepEqual(errors,[]);
  assert.equal(await run("wildsGame.world.depth"),3);
  assert.equal(await run("document.querySelector('#caveDestination').textContent"),"返回二级矿洞");
  await preview("cave-prompt");
  assert.equal(await run("wildsGame.fixedKeyAction('KeyG')"),"进出矿洞");
  const result=await run(`(()=>{
    const g=wildsGame,w=g.world;
    g.setGameMode("survival");
    const S=Wilds.CONFIG.TILE_SIZE;
    const press=code=>document.dispatchEvent(new KeyboardEvent("keydown",{code}));
    const slot=(index,itemId)=>g.inventory.setSlot("equipment",index,{itemId,count:1,durability:Wilds.ITEMS[itemId].maxDurability});
    slot(0,"water_gun");slot(1,"gold_pickaxe");slot(2,"lantern");g.inventory.swap({area:"equipment",index:2},{area:"accessories",index:0});
    g.renderInventory();
    g.pointerInside=true;
    const box=g.canvas.getBoundingClientRect();
    let hit=false;
    for(const l of w.lava.values()) {
      const x=Math.floor(l.x/S),y=Math.floor(l.y/S);
      const dir=[1,-1].find(dx=>w.terrainAt(x-dx,y)===Wilds.TERRAIN.ROCK);
      if(!dir) continue;
      move({tx:x-dir,ty:y});
      g.pointerClientX=box.left+box.width/2+dir*60;
      g.pointerClientY=box.top+box.height/2;
      press("Digit1");
      hit=w.featureAt(x,y)===Wilds.FEATURE.OBSIDIAN;
      break;
    }
    press("Digit2");
    const stats=[hit,g.inventory.equipment[0].durability,g.holyGunRemaining(g.inventory.equipment[1]),g.hasLantern()];
    move(wildsGame.world.entrance);
    g.setGameMode("creative");
    return stats;
  })()`);
  assert.deepEqual(result,[true,99,10,true]);
  await delay(150);
  await run("jump();move(wildsGame.world.entrance);jump();move(wildsGame.world.entrance);jump()");
  assert.equal(await run("wildsGame.world===surface && wildsGame.player.tileX===entry.tx && wildsGame.player.tileY===entry.ty"),true);
  await run(`(()=>{
    const g=wildsGame;
    g.setGameMode("survival");
    g.activeRespawnSteles.add({tx:entry.tx,ty:entry.ty});
    jump();
    g.player.health=0;g.die();g.respawnPlayer();
  })()`);
  await delay(300);
  assert.equal(await run("wildsGame.world===surface && !wildsGame.isDead"),true);
  assert.deepEqual(errors,[]);
  assert.deepEqual(await run("[wildsGame.lastDeath.tx,wildsGame.lastDeath.ty,wildsGame.lastDeath.viaDoor]"),[118,-3,true]);
  await run("move(entry);jump();wildsGame.drawMinimap()");
  assert.equal(await run("!wildsGame.lastDeath.viaDoor && wildsGame.lastDeath.tx===wildsGame.world.entrance.tx && wildsGame.lastDeath.ty===wildsGame.world.entrance.ty"),true);
  // The dungeon rewards use the same art in inline SVG slots and canvas drops.
  const rewardClip=await run(`(async()=>{
    const g=wildsGame;
    g.regenerate(false,"A");
    g.setGameMode("survival");
    g.clock.setTimeOfDay(12);
    g.weatherSeed=undefined;
    move({tx:53,ty:58});
    g.inventory=new Wilds.Inventory();
    const items=["ancient_gem","revival_armor"];
    items.forEach((itemId,i)=>{
      const durability=Wilds.ITEMS[itemId].maxDurability;
      g.inventory.setSlot("equipment",i+3,{itemId,count:1,durability});
      g.spawnDrop(itemId,1,g.player.tileX+(i?1:-1),g.player.tileY+4,durability);
    });
    g.renderInventory();
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    await Promise.all(items.map(id=>g.renderer.farmIconImages.get(id).decode()));
    const bar=g.hotbar.getBoundingClientRect();
    return {x:innerWidth/2-220,y:bar.bottom-260,width:440,height:272,scale:1};
  })()`);
  await delay(600);
  const rewards=await send("Page.captureScreenshot",{format:"png",clip:rewardClip});
  await writeFile(new URL("../screenshots/dungeon-rewards.png",import.meta.url),Buffer.from(rewards.data,"base64"));
  const dungeon=await run(`(()=>{
    const g=wildsGame;
    g.regenerate(false,"12345678");
    const weather=g.weatherAt();
    move({tx:2,ty:1});
    jump();
    const route=[];
    for(const depth of [2,3]){
      const d=[...g.world.doors.values()].find(d=>d.to===depth);
      route.push([d.tx,d.ty]);move(d);jump();
    }
    const {x,y,cage,loot}=g.world.dungeon;
    const chest=g.placedObjectAt(x+3,y+6);
    g.updateCage(3);
    if(g.mobs.length)throw Error("cage triggered outside room");
    move({tx:x,ty:y+2});
    for(let i=0;i<12;i++)g.updateCage(3);
    const count=g.mobs.filter(m=>m.fromCage).length;
    g.finishObjectMining(cage);
    const lava=[...g.world.lava.values()][0];
    g.spawnDrop("wood",1,Math.floor(lava.x/20),Math.floor(lava.y/20));
    return {weather,route,x,y,count,drops:g.drops.length,loot:chest.storage.filter(Boolean)};
  })()`);
  console.log(dungeon);
  assert.equal(dungeon.weather,"rain");
  assert.equal(dungeon.count,10);
  assert.equal(dungeon.drops,0);
  assert.equal(dungeon.loot[0].itemId,"ancient_gem");
  assert.equal(dungeon.loot[1].itemId,"summoner_bracelet");
  assert.ok(dungeon.loot.length>=4 && dungeon.loot.length<=7);
  await delay(250);
  assert.deepEqual(errors,[]);
  const pendingJewelry=run(`(async()=>{
    const g=wildsGame;
    g.regenerate(false,"A");
    g.setGameMode("survival");
    g.inventory=new Wilds.Inventory();
    const inv=g.inventory;
    const slot=(i,id)=>inv.setSlot("backpack",i,{itemId:id,count:1,durability:Wilds.ITEMS[id].maxDurability});
    slot(0,"life_necklace");slot(1,"jade_shield");slot(2,"revival_armor");slot(3,"life_necklace");
    g.openBackpack();
    for(let i=0;i<4;i++){
      g.inventoryButtons.backpack[i].click();
      g.inventoryButtons.accessories[i].click();
    }
    const stats=[g.player.maxHealth,inv.accessories.length,inv.accessories.filter(Boolean).length,inv.backpack[3]?.itemId];
    g.closeBackpack();
    g.player.health=100;
    g.damagePlayer(20,{name:"test"});
    stats.push(g.player.health,inv.accessories[1].durability);
    const start=performance.now(), px=g.player.x, py=g.player.y;
    g.player.health=0;g.die();
    if(!g.isDead || !g.deathOverlay.hidden || g.canUseWorldInput()) throw Error("unexpected revival controls");
    await new Promise(resolve=>setTimeout(resolve,1500));
    if(!g.player.revival?.progress || g.player.health || inv.accessories[2]?.durability!==19)
      throw Error("missing revival countdown");
    while(g.player.revival && performance.now()-start<5000)
      await new Promise(resolve=>requestAnimationFrame(resolve));
    if(performance.now()-start<3000 || g.player.x!==px || g.player.y!==py)
      throw Error("incorrect revival timing or position");
    stats.push(g.player.health,inv.accessories[2].durability,g.isDead);
    inv.addItem("calcium",2);inv.addItem("rock",1);
    g.openWorkbench();
    document.querySelector('[data-recipe="recipe_marble_floor"]').click();
    stats.push(g.recipeDetail.querySelector("h3").textContent);
    g.recipeDetail.querySelector("button").click();
    stats.push(inv.countItem("marble_floor"));
    g.closeWorkbench();
    g.player.health=0;g.die();
    stats.push(g.isDead,inv.accessories.filter(Boolean).length,g.player.maxHealth);
    return stats;
  })()`);
  await delay(1150);
  assert.equal(await run("!document.querySelector('#revivalSigil').hidden"),true);
  await preview("revival-sigil");
  const jewelry=await pendingJewelry;
  assert.deepEqual(jewelry,[130,5,3,"life_necklace",90,49,130,19,false,"白色大理石砖",1,true,0,100]);
  assert.deepEqual(errors,[]);
  const peaks=await run(`(async()=>{
    const peaks=[];
    for(const scene of ["day1","day2","cave1","cave2"]) {
      const ctx=new OfflineAudioContext(2,48000*48,48000);
      const a=Object.create(Wilds.AudioDirector.prototype);
      a.ctx={state:"running",currentTime:0};a.scene=scene;a.nextNoteTime=0;a.step=0;
      a.musicGain=ctx.createGain();a.musicGain.gain.value=.24;
      a.musicGain.connect(ctx.destination);
      a.drumGain=ctx.createGain();a.drumGain.gain.value=.8;a.drumGain.connect(ctx.destination);
      a.noiseBuffer=ctx.createBuffer(1,16800,48000);
      const noise=a.noiseBuffer.getChannelData(0);
      for(let i=0;i<noise.length;i++) noise[i]=Math.random()*2-1;
      let score;
      a.scheduleStep=track=>{score=track;};
      a.tick();
      a.ctx=ctx;
      const duration=30/score.tempo;
      for(let i=0;i<score.length;i++) Wilds.AudioDirector.prototype.scheduleStep.call(a,score,i,i*duration,duration);
      const output=await ctx.startRendering();
      let peak=0,energy=0;
      const channel=output.getChannelData(0).subarray(0,Math.floor(score.length*duration*48000));
      for(const sample of channel) {
        peak=Math.max(peak,Math.abs(sample));
        energy+=sample*sample;
      }
      peaks.push({scene,peak,rmsDb:10*Math.log10(energy/channel.length)});
    }
    return peaks;
  })()`);
  console.log("Offline cave audio peaks",peaks);
  assert.ok(peaks.every(p=>p.peak>.01 && p.peak<1));
  console.log("Cave browser travel, rendering and respawn passed");
} finally {ws.close();}
