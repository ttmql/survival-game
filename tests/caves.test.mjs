import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import vm from "node:vm";
import {loadScripts} from "./load-game.mjs";
const ctx=vm.createContext({console,Math,performance,document:{readyState:"loading",addEventListener(){}}});
const W=loadScripts(ctx,["config","world","buildings","time","player","inventory","caves","game"]);
const Game=W.Game;
const {TERRAIN:T,FEATURE:F,ITEMS}=W;
const neighbours=[[0,1],[0,-1],[1,0],[-1,0]];
for(let depth=1;depth<=3;depth++) {
  const counts=[0,0,0,0];
  let barriers=0;
  for(let seed=1;seed<=100;seed++) {
    const w=W.Caves.generate(seed,depth);
    assert.ok(w.length>=72 && w.length<=240);
    assert.equal(w.entrance.to,depth-1);
    counts[w.doors.size-1]++;
    const seen=new Set(["0,0"]), queue=[[0,0]];
    let rock=0,ores=0,water=0;
    for(const [x,y] of queue) {
      const terrain=w.terrainAt(x,y),f=w.featureAt(x,y);
      if(terrain===T.ROCK && !w.entranceAt(x,y)) rock++;
      if(terrain===T.OCEAN) water++;
      if(f!==F.NONE) {
        ores++;
        assert.equal(W.featureBlocksMovement(f),false);
        assert.ok(neighbours.some(([dx,dy])=>w.featureAt(x+dx,y+dy)===f));
        if(f!==F.COAL) assert.ok(W.MINERALS.find(m=>m.feature===f).weights[depth-1]>0);
      }
      for(const [dx,dy] of neighbours) {
        const a=x+dx,b=y+dy,k=a+","+b;
        if(seen.has(k)||w.terrainAt(a,b)===T.BEDROCK) continue;
        seen.add(k); queue.push([a,b]);
      }
    }
    assert.ok(water);
    for(const {tx,ty} of w.doors.values()) {
      assert.ok([1,-1].some(d=>w.terrainAt(tx+d,ty)===T.BEDROCK));
      assert.ok([1,-1].some(d=>w.terrainAt(tx,ty+d)===T.BEDROCK));
    }
    for(const l of w.lava.values()) for(let dx=-1;dx<=1;dx++) for(let dy=-1;dy<=1;dy++)
      assert.notEqual(w.terrainAt(Math.floor(l.x/20)+dx,Math.floor(l.y/20)+dy),T.OCEAN);
    assert.ok(depth===3?w.oreBase>=rock:w.oreBase===rock);
    const target=Math.round(w.oreBase*[0,.028,.042,.0504][depth]);
    assert.ok(ores===target || ores===target-1);
    const dry=new Set(["0,0"]), path=[[0,0]];
    for(const [x,y] of path) for(const [dx,dy] of neighbours) {
      const a=x+dx,b=y+dy,k=a+","+b;
      if(dry.has(k)||w.terrainAt(a,b)!==T.ROCK) continue;
      dry.add(k);path.push([a,b]);
    }
    if(!dry.has(w.farEnd.join(","))) barriers++;
    for(const k of w.doors.keys()) assert.ok(dry.has(k));
    if(depth===1) assert.equal(w.lava.size,0);
    else {
      const l=[...w.lava.values()][0], x=Math.floor(l.x/20),y=Math.floor(l.y/20);
      assert.ok(w.quench(x,y));
      assert.equal(w.featureAt(x,y),F.OBSIDIAN);
      assert.equal(w.terrainAt(x,y),T.ROCK);
      assert.equal(w.quench(x,y),false);
    }
  }
  assert.ok(depth===3?barriers===100:!barriers);
  if(depth===3) assert.equal(counts[0],100);
  console.log("Caves",depth,"child counts",counts,"barriers",barriers);
}

const g=Object.create(Game.prototype);
Object.assign(g,{inventory:new W.Inventory(),gameMode:"survival",selectedSlot:{area:"equipment",index:0},
  world:{depth:2,featureAt:()=>F.IRON,terrainAt:()=>T.ROCK,isDug:()=>false,removeFeatureAt(){},markDug(){}},
  player:{tileX:0,tileY:0,x:10,y:10},placedObjects:new Map(),placedObjectTiles:new Map(),mobs:[],
  clock:new W.GameClock(),renderInventory(){},syncHeldStats(){},cancelMining(){},pointerInside:true,
  getPointerWorldPosition:()=>({x:50,y:10}),drops:[],dropSequence:0,holyGunTime:0});
g.initFarming();
const equip=(itemId,index=0)=>g.inventory.equipment[index]={itemId,count:1,durability:ITEMS[itemId].maxDurability};
for(const [feature,min] of [[F.IRON,2],[F.SULFUR,2],[F.GOLD,3],[F.OBSIDIAN,6]]) {
  g.world.featureAt=()=>feature;
  for(const [i,metal] of ["wood","stone","iron","gold","platinum","diamond"].entries()) {
    equip(metal+"_pickaxe");
    assert.equal(!g.miningTargetAt(1,0).locked,i+1>=min);
  }
}
g.world.featureAt=()=>F.NONE;
g.world.terrainAt=()=>T.OCEAN;
assert.equal(g.miningTargetAt(1,0).kind,"rock");
g.world.terrainAt=()=>T.ROCK;
const gold=equip("gold_pickaxe");
g.useMiningSkill(g.getEquippedSkills()[0]);
assert.equal(g.drops.length,9);
assert.equal(gold.durability,ITEMS.gold_pickaxe.maxDurability-5);
assert.equal(g.holyGunRemaining(gold),10);
g.useMiningSkill(g.getEquippedSkills()[0]);
assert.equal(g.drops.length,9);
const lamp=equip("lantern",1);
assert.equal(g.hasLantern(),false);
g.inventory.swap({area:"equipment",index:1},{area:"accessories",index:0});
g.updateAccessories(300);
assert.equal(lamp.durability,600);
assert.equal(g.isPositionLit(90,10),true);
g.updateAccessories(600);
assert.equal(g.hasLantern(),false);
assert.equal(g.isPositionLit(90,10),false);
g.farm.set("1,0",{tx:1,ty:0,soil:true,wet:false});
g.mobs=[{x:50,y:10,health:100},{x:110,y:10,health:100}];
g.damageMob=(m,d)=>m.health-=d;
g.world.featureAt=x=>x===4?F.BEDROCK:F.NONE;
const cooled=[];
g.world.quench=(x,y)=>cooled.push(x);
g.sprayWater({x:200,y:10});
assert.ok(g.farm.get("1,0").wet);
assert.deepEqual(cooled,[0,1,2,3]);
assert.deepEqual(g.mobs.map(m=>m.health),[90,100]);
console.log("Mining, tiers, gold cooldown, lantern, water jet and blocking passed");

const tree=new W.Caves.CaveTree(g);
const makeNode=(parent,tag)=>{
  const node={parent,depth:parent.depth+1,children:new Map(),state:{activeRespawnSteles:new Set([{tag}])}};
  parent.children.set(tag,node);tree.nodes.push(node);return node;
};
const surface=tree.current;
surface.state={activeRespawnSteles:new Set([{tag:"surface"}])};
const a=makeNode(surface,"a"),b=makeNode(a,"b"),c=makeNode(b,"c");
const d=makeNode(surface,"d"),e=makeNode(d,"e"),f=makeNode(e,"f");
g.activeRespawnSteles=new Set();
tree.current=c;
assert.equal(tree.respawn().tag,"b");
b.state.activeRespawnSteles.clear();
assert.equal(tree.respawn().tag,"a");
a.state.activeRespawnSteles.clear();
assert.equal(tree.respawn().tag,"surface");
surface.state.activeRespawnSteles.clear();
tree.current=a;
assert.equal(tree.respawn().tag,"c");
tree.current=b;
assert.equal(tree.respawn().tag,"c");
tree.current=c;
for(const [tag,node] of [["d",d],["e",e],["f",f]]) {
  assert.equal(tree.respawn().tag,tag);
  node.state.activeRespawnSteles.clear();
}
assert.equal(tree.respawn(),null);
console.log("Ancestor, descendant, unrelated map and game-over priorities passed");

g.world.featureAt=()=>F.NONE;
g.world.terrainAt=()=>T.ROCK;
g.clock.setTimeOfDay(12);
assert.equal(g.monsterSpawnAllowed(0,0),false);
assert.equal(g.monsterSpawnAllowed(20,0),true);
g.world.lava=new Map([["18,0",{x:370,y:10,radius:80}]]);
assert.equal(g.monsterSpawnAllowed(20,0),false);
assert.equal(g.findMobSpawnTile(false),null);
g.mobs=Array.from({length:2},()=>({monster:true,x:410,y:10,health:100}));
g.applyDaylightDamage(1);
assert.equal(g.mobs[0].health,100);
g.monsterTarget=g.animalTarget=3;
g.mobSpawnTimer=0;
g.findMobSpawnTile=()=>{throw Error("overpopulation")};
for(let i=0;i<20;i++) g.updateSpawner(1);
console.log("Cave darkness, light exclusions, daylight immunity and monster cap passed");

{
  const cage={id:7,storageKey:"cage"};
  const room={cage,inside:new Set(["0,0"]),timer:3,tile:(x,y)=>[x,y]};
  const dungeon=Object.assign(Object.create(Game.prototype),{
    world:{depth:3,dungeon:room}, mobs:[], mobSequence:0, clock:new W.GameClock(),
    player:{tileX:0,tileY:0,x:10,y:10}, placedObjects:new Map([["cage",cage]]),
    mobCanOccupy:()=>true, rollMonsterType:()=>"zombie"
  });
  const live=()=>dungeon.mobs.filter(m=>m.fromCage===cage.id && !m.dying && m.health>0);
  dungeon.spawnMob("zombie",15,0);
  dungeon.spawnMob("spider",14,0).fromCage=8;
  for(let i=0;i<14;i++) dungeon.updateCage(3);
  assert.equal(live().length,10);
  live()[0].x=410;
  dungeon.updateCage(3);
  assert.equal(live().length,10,"leaving the room still occupies a slot");
  dungeon.beginMobDeath(live()[0]);
  dungeon.updateCage(2);
  assert.equal(live().length,9);
  dungeon.player.tileX=20;
  dungeon.updateCage(20);
  assert.equal(live().length,9);
  dungeon.player.tileX=0;
  dungeon.updateCage(1);
  assert.equal(live().length,10,"dying monster releases its slot");
  for(let i=0;i<25;i++) {
    dungeon.mobs.splice(dungeon.mobs.indexOf(live()[0]),1);
    dungeon.updateCage(3);
    assert.equal(live().length,10,"removed monsters can be replaced indefinitely");
  }
  dungeon.placedObjects.clear();
  dungeon.beginMobDeath(live()[0]);
  dungeon.updateCage(3);
  assert.equal(live().length,9,"destroyed cage cannot refill");
  console.log("Dungeon cage live cap, unlimited refills and room checks passed");
}

g.mobs.forEach(m=>g.beginMobDeath(m));
assert.equal(g.world.quietUntil,g.clock.day*24+18);
g.mobs=[];
g.clock.setTimeOfDay(17.99);
g.updateSpawner(1);
g.clock.setTimeOfDay(18);
g.mobSpawnTimer=0;
g.findMobSpawnTile=()=>null;
g.updateSpawner(1);
assert.ok(g.mobSpawnTimer>0);
vm.runInContext(readFileSync(new URL("../js/audio.js",import.meta.url),"utf8"),ctx);
const audio=Object.assign(Object.create(W.AudioDirector.prototype),{
  started:true,resume(){},ctx:{currentTime:1,state:"running"},instrumentNote(){},nextNoteTime:1
});
audio.update({phase:"cave"});
assert.equal(audio.scene,"cave1");
for(const [next,steps] of [["cave2",128],["cave1",96]]) {
  for(let i=0;i<steps;i++){audio.ctx.currentTime=audio.nextNoteTime;audio.tick();}
  assert.equal(audio.scene,next);
}
audio.update({phase:"cave",combat:true});
assert.equal(audio.scene,"combat");
audio.update({phase:"cave"});
assert.equal(audio.scene,"cave1");
console.log("Six-hour suppression and cave music transitions passed");

g.world.depth=0;
g.world.lava.clear();
g.clock.setTimeOfDay(12);
g.seedText="weather";
g.weatherSeed=1;
for(const [weather,speed] of [["clear",1],["rain",.7],["storm",.5]]) {
  for(let i=0;i<500 && g.weatherAt()!==weather;i++) g.weatherSeed++;
  assert.equal(g.weatherAt(),weather);
  assert.equal(g.weatherSpeed(),speed);
  assert.equal(g.monsterSpawnAllowed(20,0),weather==="storm");
  const plot={tx:0,ty:0,soil:true,wet:true,crop:"wheat",growth:0};
  g.farm.set("0,0",plot);
  g.advanceFarmDays(.5,()=>true);
  assert.equal(plot.growth,weather==="storm"?0:.5);
  g.mobs=[{monster:true,x:410,y:10,health:100}];
  g.applyDaylightDamage(1);
  assert.equal(g.mobs[0].health,weather==="storm"?100:90);
}
console.log("Surface weather, movement factors, crops and daytime monsters passed");

{
  const e=Object.assign(Object.create(Game.prototype),{
    inventory:new W.Inventory(),
    gameMode:"survival",
    world:{depth:0,featureAt:()=>F.NONE,terrainAt:()=>T.GRASS,isDug:()=>false},
    player:{tileX:-2,tileY:5,x:-30,y:110},
    placedObjects:new Map(),
    placedObjectTiles:new Map(),
    placedObjectSequence:0,
    mobs:[],
    drops:[],
    dropSequence:0,
    mobSequence:0,
    mobSpawnTimer:0,
    animalTarget:0,
    monsterTarget:6,
    firstNightLucianSpawned:true,
    clock:new W.GameClock(),
    showToast(){},
    isCreative:()=>false,
    isMobInView:()=>false,
    isPositionLitBySource:()=>false,
    isWithinMobRange:()=>true,
    hasWaterSupport:()=>false,
  });
  e.clock.setTimeOfDay(22);

  for (const w of ["rain", "storm"]) {
    e.weatherAt=()=>w;
    assert.equal(e.isOpenAirRainAt(210, 10), true);
    assert.equal(e.spawnNaturalMonster("enderman", 10, 0), null);
    for (let i=0; i<30; i++) {
      ctx.Math.random=()=> (i+0.5)/30;
      assert.notEqual(e.rollMonsterType({allowEnderman:false}), "enderman");
    }
    e.mobs=[];
    e.findMobSpawnTile=()=>({tx:10,ty:0});
    for (let i=0; i<20; i++) {
      ctx.Math.random=()=> ((i*0.97)%1);
      e.mobSpawnTimer=0;
      e.updateSpawner(1);
    }
    assert.equal(e.mobs.some(m=>m.type==="enderman"), false);
  }
  ctx.Math.random=Math.random;

  e.weatherAt=()=>"clear";
  assert.equal(e.isOpenAirRainAt(210, 10), false);
  assert.ok(e.spawnNaturalMonster("enderman", 10, 0));

  e.weatherAt=()=>"rain";
  e.world.depth=1;
  assert.equal(e.isOpenAirRainAt(210, 10), false);
  assert.ok(e.spawnNaturalMonster("enderman", 10, 0));
  e.world.depth=0;

  for (let y=0; y<=4; y++) for (let x=0; x<=4; x++) {
    if (x===0 || y===0 || x===4 || y===4) {
      e.addPlacedObject(x===2 && y===4 ? ITEMS.wood_door : ITEMS.wall, x, y, [{tx:x,ty:y}]);
    } else {
      e.addPlacedObject(ITEMS.wood_floor, x, y, [{tx:x,ty:y}]);
      e.addPlacedObject(ITEMS.roof, x, y, [{tx:x,ty:y}]);
    }
  }
  for (const w of ["rain", "storm"]) {
    e.weatherAt=()=>w;
    assert.equal(e.isOpenAirRainAt(50, 50), false);
    const sheltered=e.spawnNaturalMonster("enderman", 2, 2);
    assert.ok(sheltered);
    e.updateMobOxygen(sheltered, 3);
    assert.equal(sheltered.health, sheltered.maxHealth);
    assert.equal(sheltered.waterDeathRemaining, null);
    assert.equal(sheltered.dying, false);
  }

  e.player.tileX=2; e.player.tileY=5; e.player.x=50; e.player.y=110;
  assert.equal(e.openPlacedObject(2, 4), true);
  e.weatherAt=()=>"rain";
  const exposed=e.mobs.find(m=>m.type==="enderman" && Math.floor(m.x/20)===2 && Math.floor(m.y/20)===2);
  e.updateMobOxygen(exposed, 0);
  assert.equal(exposed.health, 1);
  assert.equal(exposed.waterDeathRemaining, 1.5);
  assert.equal(exposed.dying, false);
  e.updateMobOxygen(exposed, 1.5);
  assert.equal(exposed.dying, true);
  assert.equal(exposed.deathSource, "rain");
  e.drops=[];
  e.finishMobDeath(exposed);
  assert.equal(e.drops.length, 0);

  e.weatherAt=()=>"storm";
  const stormed=e.spawnMob("enderman", 12, 0);
  e.updateMobOxygen(stormed, 0);
  assert.equal(stormed.health, 1);
  assert.equal(stormed.waterDeathRemaining, 1.5);
  e.updateMobOxygen(stormed, 1.5);
  assert.equal(stormed.dying, true);
  assert.equal(stormed.deathSource, "rain");
  e.finishMobDeath(stormed);
  assert.equal(e.drops.length, 0);

  const playerKilled=e.spawnMob("enderman", 14, 0);
  e.updateMobOxygen(playerKilled, 0);
  e.damageMob(playerKilled, 10, "player");
  assert.equal(playerKilled.dying, true);
  assert.equal(playerKilled.deathSource, "player");
  e.finishMobDeath(playerKilled);
  assert.equal(e.drops.some(d=>d.itemId==="enderman_portal_fragment"), true);
  console.log("Enderman rain/storm open-air spawn block and shelter checks passed");
}

for(const [metal,life,damage] of [["iron",240,30],["gold",60,60],["platinum",480,40],["diamond",720,40]]) {
  const id=metal+"_sword";
  assert.equal(ITEMS[id].maxDurability,life);
  assert.equal(ITEMS[id].attackBonus+5,damage);
  assert.ok(Object.values(W.RECIPES.find(r=>r.output===id).costs).every(n=>n<=4));
}
const sword=equip("gold_sword"),spare=equip("gold_sword",1);
g.selectedSlot={area:"equipment",index:2};
for(const [facing,dx,dy] of [["up",0,-1],["down",0,1],["left",-1,0],["right",1,0]]) {
  g.player.facing=facing;
  g.mobs=[];
  for(let i=-1;i<=6;i++) for(let j=-2;j<=2;j++) {
    g.mobs.push({x:(dx*i-dy*j+.5)*20,y:(dy*i+dx*j+.5)*20,health:100});
  }
  const gear=g.getEquippedSkills()[0];
  assert.ok(g.castGoldSlash(gear));
  assert.equal(g.mobs.filter(m=>m.health===50).length,15);
  assert.equal(g.holyGunRemaining(spare),8);
  assert.equal(g.castGoldSlash(gear),false);
  g.holyGunTime+=8;
}
assert.equal(sword.durability,40);
assert.equal(spare.durability,60);
console.log("Sword stats, recipes, four directions and shared cooldown passed");

// Route across three levels, a sibling branch, then a newer surface death.
a.returnDoor={tx:7,ty:8};
b.returnDoor={tx:-9,ty:12};
c.returnDoor={tx:16,ty:-4};
g.world.entrance={tx:2,ty:-3};
tree.current=c;
tree.recordDeath({tx:30,ty:11});
const markerAt=node=>{
  tree.current=node;
  const m=tree.deathMarker();
  return [m.tx,m.ty,!!m.viaDoor];
};
assert.deepEqual(markerAt(surface),[7,8,true]);
assert.deepEqual(markerAt(a),[-9,12,true]);
assert.deepEqual(markerAt(b),[16,-4,true]);
assert.deepEqual(markerAt(c),[30,11,false]);
assert.deepEqual(markerAt(f),[2,-3,true]);
tree.current=surface;
tree.recordDeath({tx:88,ty:19});
assert.deepEqual(markerAt(c),[2,-3,true]);
assert.deepEqual(markerAt(surface),[88,19,false]);
console.log("Cross-map death markers passed");

const crossbow=equip("yuanrong_crossbow");
g.nextAttackAt=0;
g.projectiles=[];
g.hideItemDetails=()=>{};
g.shootBow({area:"equipment",index:0,item:ITEMS.yuanrong_crossbow,stack:crossbow},{x:110,y:85});
assert.equal(g.projectiles.length,3);
assert.equal(new Set(g.projectiles.map(p=>p.x)).size,3);
for(const p of g.projectiles) {
  assert.equal(p.damage,60);
  assert.equal(p.range,240);
  assert.equal(p.vx,224);
  assert.equal(p.vy,168);
}
assert.equal(crossbow.durability,59);
for(const f of [F.COAL,F.SILICA,...W.MINERALS.map(m=>m.feature)]) {
  let draws=0;
  g.drawMapFeature({fillRect(){draws++;}},0,0,0,0,4,f);
  assert.equal(draws,1);
}
console.log("Parallel volley, durability and mineral markers passed");

{
  const makeCtx = (grads = []) => {
    const host = {};
    const target = {
      canvas: host,
      createRadialGradient(...args) {
        grads.push(args);
        return { addColorStop() {} };
      },
    };
    const proxy = new Proxy(target, {
      get(obj, prop) {
        if (prop in obj) return obj[prop];
        return () => {};
      },
      set(obj, prop, value) {
        obj[prop] = value;
        return true;
      },
    });
    return { proxy, host };
  };
  const makeCanvas = (grads) => {
    const { proxy, host } = makeCtx(grads);
    const canvas = { width: 0, height: 0, getContext: () => proxy };
    host.width = 480;
    host.height = 300;
    Object.defineProperty(proxy, "canvas", { value: canvas, configurable: true });
    return canvas;
  };
  const rCtx = vm.createContext({
    console,
    Math,
    performance,
    Image: class {},
    window: {},
    document: {
      readyState: "loading",
      addEventListener() {},
      createElement: () => makeCanvas([]),
    },
  });
  const RW = loadScripts(rCtx, ["config", "buildings", "world", "caves", "renderer"]);
  const renderer = new RW.Renderer(makeCanvas([]));
  const lightGradients = [];
  const origGrad = renderer.lightCtx.createRadialGradient.bind(renderer.lightCtx);
  renderer.lightCtx.createRadialGradient = (...args) => {
    lightGradients.push(args);
    return origGrad(...args);
  };
  const nearLava = { x: 110, y: 10, radius: 80, strength: 0.85 };
  const farLava = { x: 2010, y: 10, radius: 80, strength: 0.85 };
  const lavaMap = new Map([[1, nearLava], [2, farLava]]);
  renderer.setWorld({
    seed: 1,
    depth: 2,
    terrainAt: () => RW.TERRAIN.ROCK,
    featureAt: () => RW.FEATURE.NONE,
    isDug: () => false,
    lava: lavaMap,
  });
  const frame = {
    player: { x: 10, y: 10, tileX: 0, tileY: 0, terrain: RW.TERRAIN.ROCK, facing: "down", walkPhase: 0, health: 100, maxHealth: 100, isDiving: false },
    time: 0,
    lighting: { darkness: 0.9, warm: 0 },
    drops: [],
    target: null,
    placedObjects: new Map(),
    mobs: [],
    projectiles: [],
    roomIndex: null,
    lantern: false,
  };
  renderer.render(frame);
  assert.equal(renderer.portalLights.length, 1);
  assert.equal(renderer.portalLights[0], nearLava);
  assert.equal(renderer.portalLights[0].radius, 80);
  assert.equal(renderer.portalLights[0].strength, 0.85);
  assert.ok(lightGradients.some(([, , inner, , , outer]) => inner === RW.CONFIG.TILE_SIZE && outer === 80));

  lightGradients.length = 0;
  lavaMap.delete(1);
  renderer.render(frame);
  assert.equal(renderer.portalLights.length, 0);
  assert.equal(lightGradients.length, 0);
  console.log("Cave lava lighting regression checks passed");
}

{
  const sfxCues = [];
  const thunderCalls = [];
  const footsteps = [];
  let weather = "storm";
  let depth = 0;
  let enclosed = false;
  const sg = Object.create(Game.prototype);
  Object.assign(sg, {
    world: { get depth() { return depth; }, terrainAt: () => T.GRASS, featureAt: () => F.NONE },
    clock: new W.GameClock(),
    player: { x: 10, y: 10, moving: true, waterDepth: 0, terrain: T.GRASS },
    mobs: [],
    isDead: false,
    started: true,
    combatMusicUntil: 0,
    nextStepSoundAt: 0,
    lastStepPosition: { x: 0, y: 0 },
    stormLightning: null,
    nextLightningIn: 0.1,
    weatherAt: () => (depth ? "clear" : weather),
    closedRoomAtPosition: () => (enclosed ? 1 : null),
    canUseWorldInput: () => true,
    isOpenAirRainAt: (x, y) => !depth && (weather === "rain" || weather === "storm") && !enclosed,
    audio: {
      playThunder(args) { thunderCalls.push(args); },
      playFootstep(m, wet) { footsteps.push([m, Boolean(wet)]); },
      cue(name) { sfxCues.push(name); },
      update() {},
    },
  });

  // Storm triggers lightning flash first, then thunder after thunderDelay; indoor dims flash.
  sg.updateStormEffects(0.15);
  assert.ok(sg.stormLightning);
  assert.equal(thunderCalls.length, 0);
  sg.updateStormEffects(0.05);
  const outdoorFlash = sg.lightningIntensity();
  assert.ok(outdoorFlash > 0);
  enclosed = true;
  const indoorFlash = sg.lightningIntensity();
  assert.ok(indoorFlash > 0 && indoorFlash < outdoorFlash * 0.35);
  enclosed = false;

  sg.updateStormEffects(sg.stormLightning.thunderDelay + 0.1);
  assert.equal(thunderCalls.length, 1);
  assert.equal(typeof thunderCalls[0].near, "boolean");
  assert.ok(thunderCalls[0].pan >= -0.78 && thunderCalls[0].pan <= 0.78);

  // Entering caves or clearing weather clears active lightning immediately.
  sg.nextLightningIn = 0.05;
  sg.updateStormEffects(0.1);
  assert.ok(sg.stormLightning);
  depth = 1;
  sg.updateStormEffects(0.05);
  assert.equal(sg.stormLightning, null);
  assert.equal(sg.lightningIntensity(), 0);
  depth = 0;

  // Open-air rain triggers wetStep alongside wet-flagged footsteps; indoor, water or clear weather do not.
  weather = "rain";
  sg.updateAudio(1000);
  assert.deepEqual(footsteps, [["grass", true]]);
  assert.equal(sfxCues.filter(c => c === "wetStep").length, 1);

  enclosed = true;
  sg.player.x += 5;
  sg.updateAudio(1500);
  assert.equal(footsteps[1][1], false);
  assert.equal(sfxCues.filter(c => c === "wetStep").length, 1);

  enclosed = false;
  sg.player.waterDepth = 1;
  sg.player.x += 5;
  sg.updateAudio(2000);
  assert.deepEqual(footsteps[2], ["water", false]);
  assert.equal(sfxCues.filter(c => c === "wetStep").length, 1);

  sg.player.waterDepth = 0;
  weather = "clear";
  sg.player.x += 5;
  sg.updateAudio(2500);
  assert.equal(footsteps[3][1], false);
  assert.equal(sfxCues.filter(c => c === "wetStep").length, 1);

  // Open-air rain on rock cues soft wetRockStep instead of wetStep.
  weather = "rain";
  sg.player.terrain = T.ROCK;
  sg.player.x += 5;
  sg.updateAudio(3000);
  assert.deepEqual(footsteps[4], ["rock", true]);
  assert.equal(sfxCues.filter(c => c === "wetRockStep").length, 1);
  assert.equal(sfxCues.filter(c => c === "wetStep").length, 1);

  // Physical noise-filter synthesizers produce soft rock pats, soggy grass steps, 4 non-repeating variants and trimmed ambient.
  const scCtx = vm.createContext({ console, Math, Float32Array, localStorage: { getItem: () => null } });
  const SW = loadScripts(scCtx, ["config", "soundscape"]);
  const mockGain = () => ({ gain: { value: 1 }, connect() {} });
  const mockFilter = () => ({ type: "", frequency: { value: 0 }, Q: { value: 0 }, gain: { value: 0 }, connect() {} });
  const mockAudioCtx = {
    createGain: mockGain,
    createBiquadFilter: mockFilter,
    createBuffer(_ch, len) {
      const ch = new Float32Array(len);
      return { length: len, getChannelData: () => ch };
    },
  };
  const field = new SW.Soundscape(mockAudioCtx, mockGain(), { music: 1, ambient: 1, action: 1, combat: 1 });
  assert.ok(field.ambientTrim.gain.value > 0.5 && field.ambientTrim.gain.value < 0.85, "ambient trim should keep rain clear yet below foreground");
  assert.equal(field.ambientMidDip.type, "peaking");
  assert.ok(field.ambientMidDip.gain.value < 0, "ambient bus should dip midrange for melody clarity");
  const cuePeaks = {};
  for (const cue of ["wetStep", "wetRockStep"]) {
    const buf0 = field.buffer(cue);
    assert.equal(field.buffer(cue), buf0);
    const samples = buf0.getChannelData(0);
    const peak = samples.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    assert.ok(peak > 0.006 && peak < 0.193, cue + " peak out of Soundscape bounds: " + peak);
    cuePeaks[cue] = peak;
    let prev = field.variantBuffer(cue);
    const seen = new Set([prev]);
    for (let i = 0; i < 20; i++) {
      const next = field.variantBuffer(cue);
      assert.notEqual(next, prev);
      seen.add(next);
      prev = next;
    }
    assert.equal(seen.size, 4, cue + " expected 4 variants");
  }
  assert.ok(cuePeaks.wetRockStep < 0.11 && cuePeaks.wetRockStep < cuePeaks.wetStep, "wetRockStep should stay softer than wetStep: " + JSON.stringify(cuePeaks));
  console.log("Storm lightning, thunder timing and wet footsteps checks passed");
}

{
  // Rain water ripples appear on surface ocean during rain/storm, never in clear weather or caves.
  const ellipseCalls = [];
  const makeRippleCtx = (record) => {
    const host = {};
    const target = {
      canvas: host,
      createRadialGradient: () => ({ addColorStop() {} }),
      ellipse(...args) {
        if (record) ellipseCalls.push(args);
      },
    };
    const proxy = new Proxy(target, {
      get(obj, prop) {
        if (prop in obj) return obj[prop];
        return () => {};
      },
      set(obj, prop, value) {
        obj[prop] = value;
        return true;
      },
    });
    return { proxy, host };
  };
  const makeRippleCanvas = (record = false) => {
    const { proxy, host } = makeRippleCtx(record);
    const canvas = { width: 0, height: 0, getContext: () => proxy };
    host.width = 480;
    host.height = 300;
    Object.defineProperty(proxy, "canvas", { value: canvas, configurable: true });
    return canvas;
  };
  const rCtx = vm.createContext({
    console,
    Math,
    performance,
    Image: class {},
    window: {},
    document: {
      readyState: "loading",
      addEventListener() {},
      createElement: () => makeRippleCanvas(false),
    },
  });
  const RW = loadScripts(rCtx, ["config", "buildings", "world", "renderer", "renderer-world"]);
  const renderer = new RW.Renderer(makeRippleCanvas(true));
  let depth = 0;
  renderer.setWorld({
    seed: 42,
    get depth() { return depth; },
    terrainAt: () => RW.TERRAIN.OCEAN,
    waterDepthAt: () => 2,
    featureAt: () => RW.FEATURE.NONE,
    isDug: () => false,
  });
  const baseFrame = {
    player: { x: 10, y: 10, tileX: 0, tileY: 0, terrain: RW.TERRAIN.OCEAN, facing: "down", walkPhase: 0, health: 100, maxHealth: 100, isDiving: true },
    time: 1.5,
    lighting: { darkness: 0, warm: 0 },
    drops: [],
    target: null,
    placedObjects: new Map(),
    mobs: [],
    projectiles: [],
    roomIndex: null,
    lantern: false,
  };
  renderer.render({ ...baseFrame, weather: "rain" });
  assert.ok(ellipseCalls.length > 0, "expected ocean rain ripples when raining");
  ellipseCalls.length = 0;
  renderer.render({ ...baseFrame, weather: "storm" });
  assert.ok(ellipseCalls.length > 0, "expected ocean rain ripples during storm");
  ellipseCalls.length = 0;
  renderer.render({ ...baseFrame, weather: "clear" });
  assert.equal(ellipseCalls.length, 0, "no rain ripples in clear weather");
  depth = 1;
  renderer.render({ ...baseFrame, weather: "rain" });
  assert.equal(ellipseCalls.length, 0, "no rain ripples inside caves");
  console.log("Rain ocean ripple rendering checks passed");
}
