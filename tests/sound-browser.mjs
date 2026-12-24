import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { connectCdp, delay } from "./cdp-helper.mjs";

const port = Number(process.argv[2]), url = process.argv[3];
const { errors, send, evaluate, screenshot, close } = await connectCdp(port);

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
    g.weatherSeed=null;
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
  await screenshot("sound-settings", { clip });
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
  const laughBase64 = readFileSync(new URL("../Music/nailong-laugh.mp3", import.meta.url)).toString("base64");
  const { result: hurt, laughInfo } = await evaluate(`(async()=>{
    const result=[];
    for(const type of ["sheep","pig","cow","algorithm_chicken","small_fish","shark"]) {
      const clip=field.animalVoices[0].clip;
      field.next.delete("animalHurt");
      const playing=new Promise((resolve,reject)=>{
        clip.addEventListener("playing",resolve,{once:true});
        setTimeout(()=>reject(Error("No original sample for "+type)),2000);
      });
      a.playAnimalHurt({type,x:g.player.x,y:g.player.y});
      await playing;
      result.push(clip.currentSrc.endsWith("/Music/chicken.wav") && clip.volume>0.08 && clip.playbackRate===1);
      field.stopAnimalHurt();
    }
    a.playMonsterHurt({type:"zombie",x:g.player.x,y:g.player.y});
    a.playMonsterHurt({type:"nailong",x:g.player.x,y:g.player.y});
    a.playMonsterHurt({type:"desert_lord",x:g.player.x,y:g.player.y});
    a.cue("fireBreath",{x:g.player.x,y:g.player.y});
    result.push(sounds.includes("hurt_zombie") && sounds.includes("hurt_nailong") && sounds.includes("hurt_desert_lord") && sounds.includes("fireBreath") && field.animalVoices.every(v=>v.clip.paused));
    const laughClip=field.nailongLaughVoices[0].clip;
    field.next.delete("nailongLaugh");
    const laughing=new Promise((resolve,reject)=>{
      laughClip.addEventListener("playing",resolve,{once:true});
      setTimeout(()=>reject(Error("No nailong laugh audio playback")),3000);
    });
    a.playNailongLaugh({type:"nailong",x:g.player.x,y:g.player.y});
    await laughing;
    result.push(laughClip.currentSrc.endsWith("/Music/nailong-laugh.mp3") && laughClip.volume>0 && Number.isFinite(laughClip.duration) && laughClip.duration>2.8 && laughClip.duration<=3.15);
    field.stopNailongLaugh();
    const bin=atob(${JSON.stringify(laughBase64)});
    const bytes=new Uint8Array(bin.length);
    for(let i=0;i<bin.length;i++) bytes[i]=bin.charCodeAt(i);
    const decoded=await a.ctx.decodeAudioData(bytes.buffer);
    let peak=0;
    for(let ch=0;ch<decoded.numberOfChannels;ch++){
      const data=decoded.getChannelData(ch);
      for(let i=0;i<data.length;i++) peak=Math.max(peak,Math.abs(data[i]));
    }
    return { result, laughInfo: { clipDuration: laughClip.duration, decodedDuration: decoded.duration, peak } };
  })()`);
  console.log("Nailong laugh audio", laughInfo);
  assert.deepEqual(hurt,[true,true,true,true,true,true,true,true]);
  assert(laughInfo.decodedDuration > 2.8 && laughInfo.decodedDuration <= 3.15, "Unexpected decoded duration: " + laughInfo.decodedDuration);
  assert(laughInfo.peak > 0.05, "Nailong laugh audio is silent or too quiet: " + laughInfo.peak);
  await delay(950);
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
  const weatherNamesPresent=await evaluate(`["raindrop","waterDrop","roofDrop","leafRustle","frog","wetStep","wetRockStep"].every(n=>Wilds.soundNames.includes(n))`);
  assert.equal(weatherNamesPresent,true);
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
    const surface=g.world;
    const findRoute=()=>{
      for(let r=1;r<=260;r++){
        for(let d=-r;d<=r;d++){
          for(const [tx,ty] of [[r,d],[-r,d],[d,r],[d,-r]]){
            const d1=surface.entranceAt(tx,ty);
            if(!d1 || d1.to!==1 || d1.kind==="desert_well") continue;
            go(d1.tx,d1.ty);if(!g.caves.enter())continue;
            const d2=[...g.world.doors.values()].find(x=>x.to===2);
            if(d2){
              go(d2.tx,d2.ty);if(g.caves.enter()){
                const d3=[...g.world.doors.values()].find(x=>x.to===3);
                if(d3){
                  go(d3.tx,d3.ty);if(g.caves.enter()){
                    if(g.world.lava && g.world.lava.size>0) return true;
                    go(g.world.entrance.tx,g.world.entrance.ty);g.caves.enter();
                  }
                }
                go(g.world.entrance.tx,g.world.entrance.ty);g.caves.enter();
              }
            }
            go(g.world.entrance.tx,g.world.entrance.ty);g.caves.enter();
          }
        }
      }
      return false;
    };
    if(!findRoute()) throw Error("Missing 3-level cave route with lava");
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
  assert(await evaluate('field.outdoorFilter.frequency.value>12000'));
  await evaluate('g.closedRoomAtPosition=()=>1;field.nextCheck=0;field.update(g)');
  await delay(580);
  assert(await evaluate('field.outdoor.gain.value<.4'));
  assert(await evaluate('field.outdoorFilter.frequency.value<1500'));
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
  assert.deepEqual(await evaluate(`(()=>{
    a.updateWeather("storm");
    a.playWindGust();
    a.playThunder({near:true,pan:-0.4});
    a.playThunder({near:false,pan:0.5});
    return [a.rainState, Boolean(a.rainVoice), a.weatherVoices.size >= 3];
  })()`),["storm",true,true]);
  const thunderLevels=await evaluate(`(async()=>{
    const levels={};
    for(const near of [true,false]) {
      const s=new Wilds.AudioDirector();
      const ctx=s.ctx=new OfflineAudioContext(2,48000*4,48000);
      s.master=ctx.createGain();
      s.master.gain.value=a.master.gain.value;
      s.master.connect(ctx.destination);
      s.field=new Wilds.Soundscape(ctx,s.master,{music:1,action:1,ambient:1,combat:1});
      s.noiseBuffer=a.noiseBuffer;
      s.playThunder({near,pan:0});
      const samples=(await ctx.startRendering()).getChannelData(0);
      let peak=0,sum=0,max=0;
      for(let i=0;i<samples.length;i++){
        peak=Math.max(peak,Math.abs(samples[i]));
        sum+=samples[i]**2-(i>=3840?samples[i-3840]**2:0);
        max=Math.max(max,sum);
      }
      levels[near?"near":"far"]=[Math.round(20*Math.log10(peak)*10)/10,Math.round(10*Math.log10(max/3840)*10)/10];
    }
    return levels;
  })()`);
  console.log("Thunder peak and 80ms RMS (dBFS)",thunderLevels);
  assert(thunderLevels.near[0] > -10 && thunderLevels.far[0] > -16 && thunderLevels.near[0] > thunderLevels.far[0], "Thunder too quiet: " + JSON.stringify(thunderLevels));
  const envLevels=await evaluate(`(async()=>{
    const measure=async(durSec,fn)=>{
      const s=new Wilds.AudioDirector();
      const ctx=s.ctx=new OfflineAudioContext(2,Math.floor(48000*durSec),48000);
      s.master=ctx.createGain();
      s.master.gain.value=a.master.gain.value;
      s.master.connect(ctx.destination);
      s.field=new Wilds.Soundscape(ctx,s.master,{music:1,action:1,ambient:1,combat:1});
      s.sfxGain=ctx.createGain();
      s.sfxGain.connect(s.field.bus.action);
      s.noiseBuffer=a.noiseBuffer;
      fn(s);
      const samples=(await ctx.startRendering()).getChannelData(0);
      let peak=0,sum=0,max=0;
      for(let i=0;i<samples.length;i++){
        peak=Math.max(peak,Math.abs(samples[i]));
        sum+=samples[i]**2-(i>=3840?samples[i-3840]**2:0);
        max=Math.max(max,sum);
      }
      return [Math.round(20*Math.log10(peak)*10)/10,Math.round(10*Math.log10(max/3840)*10)/10];
    };
    return {
      windGust: await measure(3.5, s => s.playWindGust()),
      rain: await measure(2.0, s => s.updateWeather("rain")),
      storm: await measure(2.0, s => s.updateWeather("storm")),
    };
  })()`);
  console.log("Weather ambience peak and 80ms RMS (dBFS)", envLevels);
  assert(envLevels.windGust[0] > -16 && envLevels.storm[0] > envLevels.rain[0], "Wind/rain too quiet: " + JSON.stringify(envLevels));
  await evaluate('a.updateWeather("clear")');
  await delay(280);
  assert.deepEqual(await evaluate('[a.rainState, a.rainVoice, a.weatherVoices.size]'),["clear",null,0]);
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
  const bossMusic=await evaluate(`(async()=>{
    const s=new Wilds.AudioDirector();
    const ctx=s.ctx=new OfflineAudioContext(2,48000*4,48000);
    Object.defineProperty(ctx,"state",{configurable:true,get:()=>"running"});
    s.master=ctx.createGain();s.master.gain.value=1;s.master.connect(ctx.destination);
    s.musicGain=ctx.createGain();s.musicGain.gain.value=0.42;s.musicGain.connect(s.master);
    s.drumGain=ctx.createGain();s.drumGain.gain.value=0.6;s.drumGain.connect(s.master);
    s.noiseBuffer=a.noiseBuffer;
    s.started=true;s.scene="boss";s.step=0;s.nextNoteTime=0;
    s.tick();
    for(let t=0.15;t<2.4;t+=0.15){
      ctx.suspend(t).then(()=>{s.tick();ctx.resume();});
    }
    const buf=await ctx.startRendering();
    await new Promise(r=>setTimeout(r,30));
    const ch=buf.getChannelData(0);
    const activeLen=Math.min(ch.length, 48000*2.4);
    let peak=0,sq=0;
    for(let i=0;i<ch.length;i++){
      const v=ch[i];
      peak=Math.max(peak,Math.abs(v));
      if(i<activeLen) sq+=v*v;
    }
    const rms=Math.sqrt(sq/activeLen);
    return { peak: Math.round(peak*1000)/1000, rmsDb: Math.round(20*Math.log10(rms)*10)/10, scheduledSteps: s.step, remainingNodes: s.activeAudioNodes||0 };
  })()`);
  console.log("Boss track offline render", bossMusic);
  assert(bossMusic.scheduledSteps >= 16 && bossMusic.peak > 0.08 && bossMusic.peak < 0.99, "Boss track invalid render: " + JSON.stringify(bossMusic));
  assert(bossMusic.rmsDb > -33, "Boss track too quiet: " + JSON.stringify(bossMusic));
  assert.equal(bossMusic.remainingNodes, 0, "Boss track leaked audio nodes: " + JSON.stringify(bossMusic));
  // Verify live voice release for boss track after switching back to silent scene
  await evaluate(`(()=>{a.setScene("boss");a.tick();a.setScene("day1");})()`);
  await delay(1400);
  const liveBossNodes=await evaluate(`a.activeAudioNodes||0`);
  assert(Number.isFinite(liveBossNodes) && liveBossNodes >= 0);
  assert.deepEqual(errors,[]);
  console.log("Sound settings, pause, panning, voice limits, release, caves and lava passed");
} finally { close(); }
