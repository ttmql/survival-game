import vm from 'node:vm';
import assert from 'node:assert/strict';
import { loadScripts } from './load-game.mjs';
const context=vm.createContext({console,performance,Math,document:{readyState:'loading',addEventListener(){}}});
const W=loadScripts(context,['config','buildings','time','world','inventory','player','caves','game']);
const Game=W.Game;
function game(){
  const g=Object.create(Game.prototype);
  Object.assign(g,{gameMode:'survival',sessionMode:'creative',inventory:new W.Inventory(),world:{findSpawn:()=>({tx:0,ty:0}),terrainAt:()=>W.TERRAIN.GRASS,featureAt:()=>W.FEATURE.NONE},
    placedObjects:new Map(),placedObjectTiles:new Map(),mobs:[],mobSequence:0,clock:{hours:22,day:1},selectedSlot:{area:'equipment',index:0},
    updateModeUI(){},renderInventory(){},syncHeldStats(){},syncHud(){},cancelMining(){},hideItemDetails(){},showToast(){},updateSpawner(){},wanderMob(){}});
  g.player=new W.Player(g.world);return g;
}
let passed=0;
function test(name,fn){fn();passed++;console.log('  ok  '+name);}
test('creative overflow uses the hidden backpack for tools and materials without corrupting the full hotbar',()=>{
  const i=new W.Inventory();i.creative=true;
  i.setSlot('equipment',0,{itemId:'wood',count:64});
  for(let n=1;n<8;n++)assert(i.addEquipment('stone_sword'));
  assert(i.addEquipment('wood_axe'));assert.equal(i.addItem('rock',64),64);
  assert.equal(i.backpack[0].itemId,'wood_axe');assert.equal(i.backpack[1].itemId,'rock');assert.equal(i.backpack[1].count,64);
  assert.equal(i.equipment[0].count,64);assert(i.equipment.slice(1).every(s=>s.itemId==='stone_sword'));
});
test('creative damage, drowning, starvation and toxic effects cannot hurt or kill the player',()=>{
  const g=game();g.setGameMode('creative');g.player.oxygen=0;g.player.satiety=0;
  g.world.terrainAt=()=>W.TERRAIN.OCEAN;
  g.player.updateVitals(100);g.player.takeDamage(999);g.damagePlayer(999,{name:'test'});g.die();
  g.player.applyPoison(1000,1);g.player.applySlow(10,.5);g.updateSurvival(24);
  assert.equal(g.player.health,100);assert(!g.isDead);assert.equal(g.player.poisonDamageRemaining,0);assert.equal(g.player.speedFactor,1);
});
test('creative cannot provoke any monster or shark, including attacks and enderman hover',()=>{
  const g=game();g.setGameMode('creative');
  for(const type of ['zombie','savage_archer','spider','enderman','dark_lucian','shark','pig']){
    const m=g.spawnMob(type,2,0);g.damageMob(m,1);assert(!m.aggro);assert(!m.provoked);assert.equal(m.fleeUntil,0);assert(!g.canMonsterAggro(m));
    g.provokeEnderman(m);assert(!m.provoked);
  }
  assert(!g.endermanHovered(g.mobs[3],{x:50,y:10}));assert(!g.spawnFirstNightLucian(true));
  assert.equal(g.findMobAtPointer(50,-16),g.mobs[3]);
  g.updateMobs(.1,performance.now());assert(g.mobs.every(m=>!m.aggro));assert.equal(g.player.health,100);
});
test('catalogue partitions every item exactly once by capabilities',()=>{
  const g=game(),counts={tools:0,equipment:0,materials:0,fixtures:0};
  for(const item of Object.values(W.ITEMS))assert(++counts[g.creativeItemCategory(item)]>0);
  assert.equal(g.creativeItemCategory(W.ITEMS.wood_hoe),'tools');assert.equal(g.creativeItemCategory(W.ITEMS.wood_sword),'equipment');
  assert.equal(g.creativeItemCategory(W.ITEMS.wood),'materials');assert.equal(g.creativeItemCategory(W.ITEMS.wall),'fixtures');
  assert(Object.values(counts).every(n=>n>0));
});
test('catalogue clicks fill chosen hotbar with one durable tool or sixty-four materials, never the backpack',()=>{
  const g=game();g.setGameMode('creative');g.creativePick='wood_axe';g.handleSlotClick('equipment',3);
  assert.equal(g.inventory.equipment[3].count,1);assert.equal(g.inventory.equipment[3].durability,W.ITEMS.wood_axe.maxDurability);
  g.creativePick='wood';g.handleSlotClick('equipment',4);assert.equal(g.inventory.equipment[4].count,64);
  g.handleSlotClick('backpack',0);assert(g.inventory.backpack.every(s=>s===null));
});
test('creative tools keep durability and every mining category uses the fastest tool speed',()=>{
  const g=game();g.setGameMode('creative');g.inventory.addEquipment('enderman_portal');
  const tool={area:'equipment',index:0,itemId:'enderman_portal'};
  for(let n=0;n<100;n++)g.consumeToolDurability(tool);assert.equal(g.inventory.equipment[0].durability,15);
  const duration=g.miningProfile('tree').duration;
  for(const kind of ['placed','crop','dirt','rock','sand','coal','silica'])assert.equal(g.miningProfile(kind,'wall').duration,duration);
  g.setGameMode('survival');g.consumeToolDurability(tool);assert.equal(g.inventory.equipment[0].durability,14);
});
test('fivefold travel toggles without affecting normal or simulated survival speed',()=>{
  const g=game(),p=g.player;p.canOccupy=()=>true;p.update(.1,1,0,false);const normal=p.speed;
  p.creative=true;p.fastTravel=true;p.update(.1,1,0,false);assert.equal(p.speed,normal*5);
  p.fastTravel=false;p.update(.1,1,0,false);assert.equal(p.speed,normal);
  p.creative=false;p.fastTravel=true;p.update(.1,1,0,false);assert.equal(p.speed,normal);
});
test('simulation and creative share the same backpack and retain pickups made while it is hidden',()=>{
  const g=game();g.inventory.setSlot('backpack',2,{itemId:'wood',count:7});
  const backpack=g.inventory.backpack;
  g.setGameMode('creative');assert.equal(g.inventory.backpack,backpack);assert.equal(g.inventory.backpack[2].count,7);assert(g.player.creative);
  for(let i=0;i<8;i++)g.inventory.setSlot('equipment',i,{itemId:'wood',count:64});
  assert(g.canAddToBackpack('rock',10));assert.equal(g.inventory.addItem('rock',10),10);
  g.setGameMode('survival');assert(!g.inventory.creative);assert.equal(g.inventory.backpack[2].count,7);
  assert.equal(g.inventory.backpack[0].itemId,'rock');assert.equal(g.inventory.backpack[0].count,10);
  g.player.takeDamage(10);assert.equal(g.player.health,90);assert(g.canMonsterAggro(g.spawnMob('zombie',2,0)));
  g.setGameMode('creative');assert.equal(g.player.health,100);assert.equal(g.inventory.backpack,backpack);assert.equal(g.inventory.backpack[0].count,10);
});
test('actual drop collection fills the hidden backpack when the creative hotbar is full',()=>{
  const g=game();g.setGameMode('creative');g.drops=[];g.dropSequence=0;
  for(let n=0;n<8;n++)g.inventory.setSlot('equipment',n,{itemId:'wood',count:64});
  g.spawnDrop('rock',3,0,0);g.drops[0].armed=true;g.collectNearbyDrops(performance.now());
  assert.equal(g.drops.length,0);assert.equal(g.inventory.backpack[0].itemId,'rock');assert.equal(g.inventory.backpack[0].count,3);
  assert(g.inventory.equipment.every(s=>s.itemId==='wood'&&s.count===64));
  g.setGameMode('survival');assert.equal(g.inventory.backpack[0].count,3);
});
test('hardcore mode keeps surface storm weather and clears in caves',()=>{
  const g=game();
  g.weatherSeed=123;
  g.setGameMode('hardcore');
  assert.equal(g.isHardcore(),true);
  for(const day of [1,2,3,7,25]){
    assert.equal(g.weatherAt(day),'storm');
  }
  g.weatherSeed=undefined;
  assert.equal(g.weatherAt(1),'storm');
  g.world.depth=1;
  assert.equal(g.weatherAt(1),'clear');
});
test('hardcore mode makes land animals hostile with damage 5 and triggers combat music',()=>{
  const g=game();
  g.setGameMode('hardcore');
  Object.defineProperty(g,'started',{value:true,configurable:true});
  g.clock=new W.GameClock();
  g.canUseWorldInput=()=>false;
  g.isMobInView=()=>true;
  g.closedRoomAtPosition=()=>null;
  g.canMonsterAggro=()=>true;
  g.mobCanOccupy=()=>true;
  g.creaturePathClear=()=>true;
  g.audio={field:{update(){}},playAnimalHurt(){},playMonsterHurt(){},playPlayerHurt(){},cue(){},update(s){this.lastScene=s;}};
  const now=10000;
  for(const type of ['sheep','pig','algorithm_chicken']){
    g.mobs=[];
    g.player.health=100;
    g.combatMusicUntil=0;
    const mob=g.spawnMob(type,2,0);
    g.updateMobs(0.1,now);
    assert.equal(mob.aggro,true,`${type} must aggro in hardcore`);
    g.damageMob(mob,5,'player');
    assert.equal(mob.fleeUntil,0,`${type} must not flee in hardcore`);
    assert.equal(mob.aggro,true);
    mob.x=g.player.x+10; mob.y=g.player.y; mob.attackAt=0;
    g.updateMobs(0.05,now);
    assert.equal(g.player.health,95,`${type} must deal 5 damage in hardcore`);
    g.updateAudio(now);
    assert.equal(g.audio.lastScene.combat,true,`${type} aggro must play combat music`);
  }
});
test('hardcore aquatic animals chase onto land, deal damage, and still suffer stranding drain',()=>{
  const g=game();
  g.setGameMode('hardcore');
  g.world={
    findSpawn:()=>({tx:0,ty:0}),
    terrainAt:(tx)=>tx<=1?W.TERRAIN.GRASS:W.TERRAIN.OCEAN,
    waterDepthAt:(tx)=>tx<=1?0:tx===2?1:2,
    featureAt:()=>W.FEATURE.NONE,
  };
  g.player.world=g.world;
  g.player.x=10; g.player.y=10;
  g.isMobInView=()=>true;
  g.closedRoomAtPosition=()=>null;
  g.canMonsterAggro=()=>true;
  assert.equal(g.mobCanOccupy(50,10,{aquatic:true}),false);
  const fish=g.spawnMob('small_fish',3,0);
  g.updateMobs(0.2,1000);
  assert.equal(fish.aggro,true);
  assert.equal(g.mobCanOccupy(10,10,fish),true);
  assert.equal(fish.x<70,true,'fish must swim toward land in hardcore');
  fish.x=15; fish.y=10; fish.attackAt=0;
  g.updateMobs(0.5,2000);
  assert.equal(g.player.health,95);
  assert.equal(fish.beached,true);
  assert.equal(fish.health,25);
  g.updateMobs(3.0,5000);
  assert.equal(fish.dying,true);
  assert.equal(fish.deathSource,'stranding');

  g.player.health=100;
  g.mobs=[];
  const shark=g.spawnMob('shark',1,0);
  shark.aggro=true; shark.attackAt=0;
  g.updateMobs(0.1,6000);
  assert.equal(g.player.health,75);
});
test('hardcore ends the game on first death without checking respawn steles',()=>{
  const g=game();
  g.setGameMode('hardcore');
  const stele={tx:2,ty:0,active:true};
  g.activeRespawnSteles=new Set([stele]);
  g.caves={recordDeath(){},respawn:()=>stele,activate(){}};
  let respawnHidden=false, noRespawnHidden=true, newGameHidden=true, hintHidden=false, noRespawnText='';
  g.deathTitle={textContent:''};
  g.deathHint={hidden:false,textContent:''};
  g.respawnButton={set hidden(v){respawnHidden=v;},get hidden(){return respawnHidden;}};
  g.deathNoRespawn={set hidden(v){noRespawnHidden=v;},get hidden(){return noRespawnHidden;},set textContent(v){noRespawnText=v;},get textContent(){return noRespawnText;}};
  g.deathNewGameBtn={set hidden(v){newGameHidden=v;},get hidden(){return newGameHidden;}};
  g.deathOverlay={hidden:true};
  g.bagButton={disabled:false};
  g.minimapCanvas=null;
  g.keys=new Set();
  g.drawMinimap=()=>{};
  g.closeSleep=()=>{};
  g.clearPortalEffects=()=>{};
  g.clearFoodPress=()=>{};
  g.closeGamePanels=()=>{};
  g.releaseMiningPointer=()=>{};
  g.spawnDrop=()=>{};
  g.die();
  assert.equal(g.isDead,true);
  assert.equal(g.respawn,null);
  assert.equal(respawnHidden,true);
  assert.equal(noRespawnHidden,false);
  assert.equal(newGameHidden,false);
  assert(noRespawnText.includes('极限生存'));
  g.respawnPlayer();
  assert.equal(g.isDead,true);
});
test('hardcore caves fill ~70% floor with lava without reducing ore count across all depths',()=>{
  for(const depth of [1,2,3]){
    for(const seed of [1,7,19,42,88]){
      const normal=W.Caves.generate(seed,depth,false,{hardcore:false});
      const hardcore=W.Caves.generate(seed,depth,false,{hardcore:true});
      const stats=(cave)=>{
        const seen=new Set(['0,0']),queue=[[0,0]];
        let floor=0,lava=0,ores=0;
        for(const [x,y] of queue){
          const t=cave.terrainAt(x,y);
          if(t===W.TERRAIN.BEDROCK)continue;
          floor++;
          if(t===W.TERRAIN.LAVA)lava++;
          const f=cave.featureAt(x,y);
          if(f!==W.FEATURE.NONE)ores++;
          for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
            const k=(x+dx)+','+(y+dy);
            if(!seen.has(k)){seen.add(k);queue.push([x+dx,y+dy]);}
          }
        }
        return {floor,lava,ores};
      };
      const n=stats(normal),h=stats(hardcore);
      const ratio=h.lava/h.floor;
      assert(Math.abs(ratio-0.7)<=0.02,`depth=${depth} seed=${seed} ratio=${ratio.toFixed(3)}`);
      assert(h.ores>=n.ores-1,`depth=${depth} seed=${seed} hardcore ores=${h.ores} < normal=${n.ores}`);
      for(const l of hardcore.lava.values()){
        const tx=Math.floor(l.x/20),ty=Math.floor(l.y/20);
        for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
          assert.notEqual(hardcore.terrainAt(tx+dx,ty+dy),W.TERRAIN.OCEAN);
        }
      }
      for(const d of hardcore.doors.values()){
        assert.equal(hardcore.terrainAt(d.tx,d.ty),W.TERRAIN.ROCK);
      }
    }
  }
});
console.log(`${passed} creative/survival/hardcore mode checks passed`);
