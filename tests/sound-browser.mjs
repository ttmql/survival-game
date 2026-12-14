import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
const port=Number(process.argv[2]),url=process.argv[3],delay=ms=>new Promise(r=>setTimeout(r,ms));
let targets;
for(let i=0;i<60;i++){try{targets=await(await fetch(`http://127.0.0.1:${port}/json/list`)).json();break;}catch{await delay(200);}}
assert(targets?.some(t=>t.type==='page'),'Browser debugging endpoint did not start');
const ws=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let seq=0;const pending=new Map(),errors=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);
 if(pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(m.error):p.resolve(m.result);}});
function send(method,params={}){return new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});}
async function evaluate(expression){const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;}

async function waitAudio(state) {
  for(let i=0;i<50;i++) {
    if(await evaluate("a.ctx.state")===state) return;
    await delay(100);
  }
  assert.equal(await evaluate("a.ctx.state"),state);
}

try {
  const page=new URL(url);
  page.searchParams.delete("mute");
  await send("Runtime.enable");
  await send("Page.navigate",{url:page.href});
  for(let i=0;i<80 && !await evaluate("!!globalThis.wildsGame");i++) await delay(100);
  assert.deepEqual(errors,[]);
  await evaluate(`(()=>{
    const g=globalThis.g=wildsGame;
    g.seedInput.value="A";
    g.beginGameFromStart();
    g.updateSpawner=()=>{};
    g.mobs=[];
    globalThis.a=g.audio;
    globalThis.field=a.field;
    globalThis.sounds=[];
    const play=field.play.bind(field);
    field.play=(name,point)=>{sounds.push(name);return play(name,point)};
  })()`);
  await waitAudio("running");
  await evaluate('g.togglePause()');
  await waitAudio("suspended");
  const clip=await evaluate(`(()=>{
    const {left,top,width,height}=document.querySelector(".pause-card").getBoundingClientRect();
    return {x:left-28,y:top-28,width:width+56,height:height+56,scale:1};
  })()`);
  const shot=await send("Page.captureScreenshot",{format:"png",clip});
  await writeFile(new URL("../screenshots/sound-settings.png",import.meta.url),Buffer.from(shot.data,"base64"));
  assert.deepEqual(await evaluate(`(()=>{
    document.querySelectorAll("[data-volume]").forEach((s,i)=>{
      s.value=i*25; s.dispatchEvent(new Event("input"));s.focus();
    });
    document.dispatchEvent(new KeyboardEvent("keydown",{code:"Space"}));
    return Object.values(Wilds.soundSettings.readVolumes());
  })()`),[0,.25,.5,.75]);
  await waitAudio("running");
  await delay(300);
  assert.deepEqual(await evaluate("Object.values(field.bus).map(g=>Math.round(g.gain.value*100))"),[0,25,50,75]);
  const hurt=await evaluate(`(async()=>{
    const result=[];
    for(const type of ["sheep","pig","algorithm_chicken","small_fish","shark"]) {
      const clip=field.animalVoices[0].clip;
      field.next.delete("animalHurt");
      const playing=new Promise((resolve,reject)=>{
        clip.addEventListener("playing",resolve,{once:true});
        setTimeout(()=>reject(Error("No original sample for "+type)),2000);
      });
      a.playAnimalHurt({type,x:g.player.x,y:g.player.y});
      await playing;
      result.push(clip.currentSrc.endsWith("/Music/chicken.wav") && clip.volume>0 && clip.playbackRate===1);
      field.stopAnimalHurt();
    }
    a.playMonsterHurt({type:"zombie",x:g.player.x,y:g.player.y});
    result.push(sounds.includes("hurt_zombie") && field.animalVoices.every(v=>v.clip.paused));
    return result;
  })()`);
  assert.deepEqual(hurt,[true,true,true,true,true,true]);
  await delay(450);
  // Compare at the same listener position and full sliders, before music and master gain.
  const mix=await evaluate(`(async()=>{
    const levels={};
    const events={
      tree:s=>s.playChop({kind:"tree"}),goldAxe:s=>s.cue("gold_axe"),
      coal:s=>s.playMine({kind:"coal"}),metal:s=>s.playMine({kind:"iron"}),
      rock:s=>s.playMine({kind:"rock"}),dig:s=>s.playDig(),axe:s=>s.playChop(),
      pickup:s=>s.cue("pickup"),hit:s=>s.playPlayerHurt(),
      craft:s=>s.playCraftSuccess(),fail:s=>s.playCraftFail(),
      fill:s=>s.playFillWater(),gift:s=>s.playGiftLand(),stele:s=>s.playRespawnStele(),
      portal:s=>s.playPortalOpen(),swap:s=>s.playPortalSwap(),spell:s=>s.playSummonerSkill("heal")
    };
    for(const [name,trigger] of Object.entries(events)) {
      const s=new Wilds.AudioDirector();
      const ctx=s.ctx=new OfflineAudioContext(2,48000*2,48000);
      s.field=new Wilds.Soundscape(ctx,ctx.destination,{music:1,action:1,ambient:1,combat:1});
      s.sfxGain=ctx.createGain();
      s.sfxGain.gain.value=a.sfxGain.gain.value;
      s.sfxGain.connect(s.field.bus.action);
      s.combatGain=s.field.bus.combat;
      s.noiseBuffer=a.noiseBuffer;
      trigger(s);
      const samples=(await ctx.startRendering()).getChannelData(0);
      let peak=0,sum=0,max=0;
      for(let i=0;i<samples.length;i++){
        peak=Math.max(peak,Math.abs(samples[i]));
        sum+=samples[i]**2-(i>=3840?samples[i-3840]**2:0);
        max=Math.max(max,sum);
      }
      levels[name]=[Math.round(20*Math.log10(peak)*10)/10,Math.round(10*Math.log10(max/3840)*10)/10];
    }
    return levels;
  })()`);
  console.log("Peak and 80ms RMS (dBFS)",mix);
  for(const [name,[peak,rms]] of Object.entries(mix)) {
    assert(Number.isFinite(rms) && peak < -14 && rms < -26, name+" is silent or too loud");
  }
  const gathering=["tree","goldAxe","coal","metal","rock","dig","axe"].map(id=>mix[id][1]);
  assert(Math.max(...gathering)-Math.min(...gathering)<4, "uneven gathering levels");
  const levels=await evaluate(`(()=>{
    const peaks=[];
    for(const name of Wilds.soundNames) {
      const b=field.buffer(name);
      if(b!==field.buffer(name)) throw Error('uncached '+name);
      const peak=b.getChannelData(0).reduce((max,v)=>Math.max(max,Math.abs(v)),0);
      if(!(peak>.006 && peak<.193)) throw Error(name+" peak "+peak);
      peaks.push(peak);
    }
    return [peaks.length,Math.min(...peaks),Math.max(...peaks)];
  })()`);
  console.log("Cached cues, min and max sample peaks",levels);
  assert(levels[0]>=80);
  assert.deepEqual(await evaluate(`(()=>{
    const p=g.player;
    const first=field.play("pickup",{x:p.x+100,y:p.y});
    for(let i=0;i<500;i++) field.play("pickup");
    const count=field.voices.size;
    const far=field.play("volley",{x:p.x-500,y:p.y});
    for(const name of Wilds.soundNames) field.play(name);
    return [first.panner.pan.value>0,first.gain.gain.value<1,count,!!far,field.voices.size<=24];
  })()`),[true,true,1,false,true]);
  await delay(2500);
  assert.equal(await evaluate("field.voices.size"),0);
  await evaluate(`(()=>{
    sounds.length=0;
    globalThis.go=(tx,ty)=>{g.player.x=(tx+.5)*20;g.player.y=(ty+.5)*20;};
    for(const [tx,ty] of [[118,-3],[-127,52],[-19,-145]]) {
      go(tx,ty);if(!g.caves.enter())throw Error("Missing door");
    }
    const source=g.world.lava.values().next().value;
    g.setGameMode("creative");
    g.player.x=source.x;g.player.y=source.y;
    field.nextCheck=0;field.update(g);
  })()`);
  await delay(300);
  assert.equal(await evaluate('field.loops.has("lava")'),true);
  assert.equal(await evaluate('sounds.includes("burn")'),true);
  await evaluate(`(()=>{
    for(let i=0;i<3;i++) {
      const {tx,ty}=g.world.entrance;
      go(tx,ty);if(!g.caves.enter())throw Error("Missing return");
    }
  })()`);
  await delay(350);
  assert.deepEqual(await evaluate('sounds.filter(s=>["descend","deeper","ascend","surface"].includes(s))'),
    ["descend","deeper","deeper","ascend","ascend","surface"]);
  assert.equal(await evaluate('field.loops.size'),0);
  await evaluate(`(()=>{
    g.regenerate(false,"12345678");g.setGameMode("survival");
    g.inventory=new Wilds.Inventory();
    sounds.length=0;
    const original=g.closedRoomAtPosition;
    globalThis.restore=()=>g.closedRoomAtPosition=original;
    g.closedRoomAtPosition=()=>null;
    g.updateAudio(performance.now());
  })()`);
  await delay(380);
  assert.equal(await evaluate('a.rainState'),"rain");
  assert.equal(await evaluate('field.outdoor.gain.value'),1);
  await evaluate('g.closedRoomAtPosition=()=>1;field.nextCheck=0;field.update(g)');
  await delay(580);
  assert(await evaluate('field.outdoor.gain.value<.4'));
  const events=await evaluate(`(()=>{
    restore();
    go(2,1);g.caves.enter();
    for(const depth of [2,3]) {
      const d=[...g.world.doors.values()].find(d=>d.to===depth);
      go(d.tx,d.ty);g.caves.enter();
    }
    const room=g.world.dungeon;
    go(...room.tile(0,2));
    g.updateCage(3);
    g.updateCage(3);
    g.openStorage(room.chest);g.closeStorage();
    g.openStorage(room.chest);g.closeStorage();
    g.finishObjectMining(room.cage);
    g.mobs=[];
    const lava=g.world.lava.values().next().value;
    g.spawnDrop("wood",1,Math.floor(lava.x/20),Math.floor(lava.y/20));
    return sounds;
  })()`);
  for(const s of ["dungeon","treasure","cageBreak","melt"])
    assert.equal(events.filter(n=>n===s).length,1,s);
  assert.equal(events.filter(n=>n==="cageSpawn").length,2);
  await delay(250);
  assert.equal(await evaluate('a.rainVoice'),null);
  const revival=await evaluate(`(()=>{
    sounds.length=0;
    ["life_necklace","jade_shield","revival_armor","lantern"].forEach((id,i)=>{
      g.inventory.setSlot("accessories",i,{itemId:id,count:1,durability:Wilds.ITEMS[id].maxDurability});
    });
    g.syncAccessories();g.damagePlayer(20);
    g.player.health=0;g.die();
    const t=g.player.revival.start;
    for(const offset of [990,1000,1100,2000,2999,3000])g.updateRevival(t+offset);
    return sounds;
  })()`);
  for(const s of ["necklace","shield","light","reviveStart","revive"])
    assert.equal(revival.filter(n=>n===s).length,1,s);
  assert.equal(revival.filter(n=>n==="revivePulse").length,2);
  assert(!revival.includes("death"));
  console.log("Indoor rain, dungeon, loot, cage, accessories and resurrection passed");
  assert.deepEqual(errors,[]);
  console.log("Sound settings, pause, panning, voice limits, release, caves and lava passed");
} finally { ws.close(); }
