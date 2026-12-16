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
  for(const type of ['zombie','savage_archer','spider','enderman','dark_lucian','shark','pig','cow','nailong']){
    const m=g.spawnMob(type,2,0);g.damageMob(m,1);assert(!m.aggro);assert(!m.provoked);assert.equal(m.fleeUntil,0);assert(!g.canMonsterAggro(m));
    g.provokeEnderman(m);assert(!m.provoked);
  }
  g.player.applyHallucination(1);assert.equal(g.player.hallucinationRemainingHours,0);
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
  for(const type of ['sheep','pig','cow','algorithm_chicken']){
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
test('hardcore revives at an active respawn stele and only ends when none is active',()=>{
  const g=game();
  g.setGameMode('hardcore');
  const stele={tx:2,ty:0,active:true};
  let nextRespawn=null;
  g.caves={recordDeath(){},respawn:()=>nextRespawn,activate(){}};
  let respawnHidden=false, noRespawnHidden=true, newGameHidden=true, noRespawnText='';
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
  g.revealExplored=()=>{};
  g.updateExplored=()=>{};

  g.die();
  assert.equal(g.isDead,true);
  assert.equal(g.respawn,null);
  assert.equal(respawnHidden,true);
  assert.equal(noRespawnHidden,false);
  assert.equal(newGameHidden,false);
  assert.equal(noRespawnText,'没有复活点 · 游戏结束');
  g.respawnPlayer();
  assert.equal(g.isDead,true);

  g.closeDeath();
  g.player.health=100;
  g.activeRespawnSteles=new Set([stele]);
  nextRespawn=stele;
  g.die();
  assert.equal(g.isDead,true);
  assert.equal(g.respawn,stele);
  assert.equal(respawnHidden,false);
  assert.equal(noRespawnHidden,true);
  assert.equal(newGameHidden,true);
  g.respawnPlayer();
  assert.equal(g.isDead,false);
  assert.equal(g.player.health,100);
  assert.equal(g.isHardcore(),true);
});
test('hardcore caves match normal cave lava density and terrain across all depths',()=>{
  for(const depth of [1,2,3]){
    for(const seed of [1,7,19,42,88]){
      const normal=W.Caves.generate(seed,depth,false);
      const withFlag=W.Caves.generate(seed,depth,false,{hardcore:true});
      assert.equal(withFlag.lava.size,normal.lava.size,`depth=${depth} seed=${seed} lava count must match`);
      if(depth===1)assert.equal(withFlag.lava.size,0);
      for(let x=-5;x<120;x++)for(let y=-60;y<=60;y++){
        assert.equal(withFlag.terrainAt(x,y),normal.terrainAt(x,y));
      }
    }
  }
  const makeCaveTreeGame=(mode)=>{
    const g=game();
    g.setGameMode(mode);
    g.world={seed:42,findSpawn:()=>({tx:0,ty:0}),terrainAt:()=>W.TERRAIN.GRASS,featureAt:()=>W.FEATURE.NONE};
    g.player=new W.Player(g.world);
    g.placedObjectSequence=0;
    g.farm=new Map();g.explored=new Set();g.drops=[];g.activeRespawnSteles=new Set();
    g.portalEffects=[];
    g.summoner={time:0,finishTeleport(){},bursts:[]};
    g.renderer={setWorld(){}};
    g.releaseMiningPointer=()=>{};
    g.clearPortalEffects=()=>{};
    g.caves=new W.Caves.CaveTree(g);
    return g;
  };
  const sg=makeCaveTreeGame('survival'),hg=makeCaveTreeGame('hardcore');
  for(const depth of [1,2,3]){
    sg.caves.activate({seed:100+depth,depth,debug:false,children:new Map()});
    hg.caves.activate({seed:100+depth,depth,debug:false,children:new Map()});
    assert.equal(hg.world.lava.size,sg.world.lava.size,`CaveTree depth=${depth} hardcore lava matches survival`);
  }
});
test('survival caps animals at 10 while hardcore doubles surface caps, sets cave monster cap to 15 without quiet cooldown',()=>{
  const realGame=(mode,{terrain=W.TERRAIN.GRASS,waterDepth=0,depth=0}={})=>{
    const g=game();
    delete g.updateSpawner;
    delete g.wanderMob;
    g.animalTarget=5;g.monsterTarget=3;g.mobSpawnTimer=0;
    g.weatherSeed=123;
    g.clock={hours:22,day:1,lighting:{darkness:0.9}};
    g.world={depth,findSpawn:()=>({tx:0,ty:0}),terrainAt:()=>terrain,waterDepthAt:()=>waterDepth,featureAt:()=>W.FEATURE.NONE};
    g.player=new W.Player(g.world);
    g.setGameMode(mode);
    return g;
  };
  for(const [mode,expected] of [['survival',{timer:0.8,land:10,monsters:6,fish:6,sharks:2,cave:2,cage:10}],['hardcore',{timer:0.4,land:20,monsters:12,fish:12,sharks:4,cave:15,cage:20}]]){
    const surface=realGame(mode);
    surface.mobSpawnTimer=0;
    surface.updateSpawner(0.1);
    assert.equal(surface.mobSpawnTimer,expected.timer);
    for(let i=0;i<240;i++){surface.mobSpawnTimer=0;surface.updateSpawner(0.1);}
    assert.equal(surface.mobs.filter(m=>!m.monster&&!m.aquatic).length,expected.land,`${mode} land cap`);
    assert.equal(surface.mobs.filter(m=>m.monster&&!m.fromCage).length,expected.monsters,`${mode} monster cap`);

    const ocean=realGame(mode,{terrain:W.TERRAIN.OCEAN,waterDepth:2});
    for(let i=0;i<240;i++){ocean.mobSpawnTimer=0;ocean.updateSpawner(0.1);}
    assert.equal(ocean.mobs.filter(m=>m.type==='small_fish').length,expected.fish,`${mode} small_fish cap`);
    assert.equal(ocean.mobs.filter(m=>m.type==='shark').length,expected.sharks,`${mode} shark cap`);

    const cave=realGame(mode,{terrain:W.TERRAIN.ROCK,depth:1});
    for(let i=0;i<200;i++){cave.mobSpawnTimer=0;cave.updateSpawner(0.1);}
    const caveMonsters=cave.mobs.filter(m=>m.monster&&!m.fromCage);
    assert.equal(caveMonsters.length,expected.cave,`${mode} cave cap`);
    if(mode==='survival'){
      for(let k=0;k<2;k++)cave.beginMobDeath(caveMonsters[k],'player');
      assert.ok(cave.world.quietUntil>24+22,'survival sets quietUntil after 2 cave kills');
    }else{
      for(let k=0;k<15;k++)cave.beginMobDeath(caveMonsters[k],'player');
      assert.equal(cave.world.quietUntil,undefined,'hardcore never sets quietUntil');
      assert.equal(cave.world.kills,undefined,'hardcore does not track cave kill suppression');
      cave.mobs=[];
      cave.world.quietUntil=99999;
      for(let v=0;v<6;v++)cave.spawnMob('zombie',0,0);
      for(let i=0;i<200;i++){cave.mobSpawnTimer=0;cave.updateSpawner(0.1);}
      assert.equal(cave.mobs.filter(m=>m.monster&&!m.fromCage).length,15,'hardcore cave keeps respawning past 6 visible mobs up to 15 regardless of quietUntil');
    }

    const cageGame=realGame(mode,{terrain:W.TERRAIN.ROCK,depth:1});
    const cage={id:1,storageKey:'cage:0,0'};
    cageGame.placedObjects.set(cage.storageKey,cage);
    cageGame.world.dungeon={
      inside:new Set([cageGame.tileKey(cageGame.player.tileX,cageGame.player.tileY)]),
      cage,
      timer:0,
      tile:(i,j)=>[cageGame.player.tileX+i,cageGame.player.tileY+j],
    };
    for(let i=0;i<80;i++){cageGame.world.dungeon.timer=0;cageGame.updateCage(0.1);}
    assert.equal(cageGame.mobs.filter(m=>m.fromCage===cage.id).length,expected.cage,`${mode} cage cap`);
  }
});
test('hardcore makes land animals, aquatic animals and monsters within 25 tiles approach player without premature aggro',()=>{
  const setup=(mode,{terrain=(tx)=>W.TERRAIN.GRASS,waterDepth=()=>0,depth=0,feature=()=>W.FEATURE.NONE}={})=>{
    const g=game();
    delete g.wanderMob;
    g.setGameMode(mode);
    Object.defineProperty(g,'started',{value:true,configurable:true});
    g.clock=new W.GameClock();
    g.clock.setTimeOfDay(22);
    g.canUseWorldInput=()=>false;
    g.weatherSeed=123;
    g.world={depth,findSpawn:()=>({tx:0,ty:0}),terrainAt:terrain,waterDepthAt:waterDepth,featureAt:feature};
    g.player=new W.Player(g.world);
    g.lastPlayerSafe={x:g.player.x,y:g.player.y};
    g.audio={field:{update(){}},playAnimalHurt(){},playMonsterHurt(){},playPlayerHurt(){},cue(){},update(s){this.lastScene=s;}};
    return g;
  };

  for(const type of ['sheep','pig','cow','algorithm_chicken','zombie','savage_archer','spider','nailong','dark_lucian']){
    const g=setup('hardcore');
    const mob=g.spawnMob(type,20,0);
    const startDist=Math.hypot(mob.x-g.player.x,mob.y-g.player.y);
    for(let i=0;i<10;i++)g.updateMobs(0.1,1000+i*100);
    assert.equal(mob.aggro,false,`${type} outside view must not aggro yet`);
    assert.equal(mob.approachingPlayer,true,`${type} within 25 tiles must approach`);
    assert.ok(Math.hypot(mob.x-g.player.x,mob.y-g.player.y)<startDist,`${type} must move closer`);
  }

  const endermanGame=setup('hardcore',{terrain:()=>W.TERRAIN.ROCK,depth:1});
  const enderman=endermanGame.spawnMob('enderman',20,0);
  const endermanStart=Math.hypot(enderman.x-endermanGame.player.x,enderman.y-endermanGame.player.y);
  for(let i=0;i<10;i++)endermanGame.updateMobs(0.1,1000+i*100);
  assert.equal(enderman.aggro,false);
  assert.equal(enderman.provoked,false);
  assert.equal(enderman.approachingPlayer,true);
  assert.ok(Math.hypot(enderman.x-endermanGame.player.x,enderman.y-endermanGame.player.y)<endermanStart);

  for(const aquaticType of ['small_fish','shark']){
    const g=setup('hardcore',{terrain:(tx)=>tx<=1?W.TERRAIN.GRASS:W.TERRAIN.OCEAN,waterDepth:(tx)=>tx<=1?0:tx===2?1:2});
    const mob=g.spawnMob(aquaticType,20,0);
    const startX=mob.x;
    for(let i=0;i<10;i++)g.updateMobs(0.1,1000+i*100);
    assert.equal(mob.aggro,false,`${aquaticType} outside view stays unaggroed`);
    assert.equal(mob.beached,false,`${aquaticType} approaches through ocean before landing`);
    assert.equal(mob.approachingPlayer,true,`${aquaticType} within 25 tiles approaches`);
    assert.ok(mob.x<startX,`${aquaticType} swims toward player`);
  }

  const boundaryGame=setup('hardcore');
  const at25=boundaryGame.spawnMob('sheep',25,0);
  boundaryGame.updateMobs(0.1,1000);
  assert.equal(at25.approachingPlayer,true,'at exact 25 tiles enters approach mode');

  for(const outsideTiles of [26,30]){
    const farGame=setup('hardcore');
    const farMob=farGame.spawnMob('sheep',outsideTiles,0);
    farGame.updateMobs(0.1,1000);
    assert.equal(farMob.approachingPlayer,false,`${outsideTiles} tiles (> 25) does not enter approach mode`);
  }

  const normalGame=setup('survival');
  for(const type of ['sheep','zombie']){
    normalGame.mobs=[];
    const mob=normalGame.spawnMob(type,20,0);
    normalGame.updateMobs(0.1,1000);
    assert.equal(mob.approachingPlayer,false,`survival ${type} does not enter approach mode`);
  }

  const detourGame=setup('hardcore',{feature:(tx,ty)=>(tx===19&&Math.abs(ty)<=1)?W.FEATURE.TREE:W.FEATURE.NONE});
  const blockedZombie=detourGame.spawnMob('zombie',20,0);
  blockedZombie.x=20.3*W.CONFIG.TILE_SIZE;
  blockedZombie.lastSafeX=blockedZombie.x;
  const realRandom=Math.random;
  Math.random=()=>0.5;
  try{
    detourGame.updateMobs(0.2,1000);
    assert.equal(blockedZombie.approachingPlayer,true);
    assert.ok(blockedZombie.approachDetourUntil>1000,'head-on obstacle triggers sideways detour');
    for(let i=1;i<=45;i++){
      detourGame.updateMobs(0.2,1000+i*200);
      assert.equal(detourGame.mobCanOccupy(blockedZombie.x,blockedZombie.y,blockedZombie),true);
    }
    assert.ok(blockedZombie.x<19*W.CONFIG.TILE_SIZE,'detour navigates around the 3-tile tree wall');
  }finally{
    Math.random=realRandom;
  }
});

test('drops magnetize and auto-collect within 1 tile while respecting bag space, rooms and thrown exit',()=>{
  const g=game();
  g.drops=[];g.dropSequence=0;g.closedRoomAtPosition=()=>null;
  g.player.x=10;g.player.y=10;

  // Beyond 1 tile (40px): neither magnetizes nor collects.
  g.spawnDrop('wood',1,2,0);
  g.collectNearbyDrops(1000,0.05);
  g.collectNearbyDrops(1050,0.05);
  assert.equal(g.drops.length,1);
  assert.equal(g.drops[0].x,50);
  assert.equal(g.drops[0].attracting,false);
  assert.equal(g.inventory.countItem('wood'),0);

  // Within 1 tile (20px): smoothly pulls toward player over frames and auto-collects.
  g.player.x=30;g.player.y=10;
  g.collectNearbyDrops(1100,0.04);
  assert.equal(g.drops.length,1);
  assert.equal(g.drops[0].attracting,true);
  assert(g.drops[0].x<50 && g.drops[0].x>30);
  assert(g.drops[0].pullProgress>0);
  for(let k=1;k<=6 && g.drops.length;k++) g.collectNearbyDrops(1100+k*40,0.04);
  assert.equal(g.drops.length,0);
  assert.equal(g.inventory.countItem('wood'),1);

  // Full inventory: stays unattracted even within 1 tile.
  for(let n=0;n<8;n++) g.inventory.setSlot('equipment',n,{itemId:'wood',count:64});
  for(let n=0;n<32;n++) g.inventory.setSlot('backpack',n,{itemId:'wood',count:64});
  g.player.x=10;g.player.y=10;
  g.spawnDrop('rock',2,1,0);
  assert.equal(g.inventory.canAccept('rock',2),false);
  g.collectNearbyDrops(1300,0.05);
  assert.equal(g.drops.length,1);
  assert.equal(g.drops[0].attracting,false);
  assert.equal(g.drops[0].x,30);

  // Across closed room boundary: does not pull through walls.
  const rg=game();
  rg.drops=[];rg.dropSequence=0;rg.player.x=10;rg.player.y=10;
  rg.closedRoomAtPosition=(x)=>(x>=20?1:null);
  rg.spawnDrop('dirt',1,1,0);
  rg.collectNearbyDrops(1400,0.05);
  assert.equal(rg.drops.length,1);
  assert.equal(rg.drops[0].attracting,false);
  assert.equal(rg.drops[0].x,30);
  assert.equal(rg.inventory.countItem('dirt'),0);

  // Thrown item with requireExit waits until player leaves 1 tile before magnetizing back.
  const tg=game();
  tg.drops=[];tg.dropSequence=0;tg.closedRoomAtPosition=()=>null;
  tg.player.x=10;tg.player.y=10;
  tg.spawnDrop('rock',1,1,0,undefined,undefined,{requireExit:true});
  assert.equal(tg.drops[0].armed,false);
  tg.collectNearbyDrops(1500,0.1);
  assert.equal(tg.drops.length,1);
  assert.equal(tg.drops[0].attracting,false);
  assert.equal(tg.drops[0].x,30);

  tg.player.x=-20;tg.player.y=10;
  tg.collectNearbyDrops(1600,0.05);
  assert.equal(tg.drops[0].armed,true);

  tg.player.x=15;tg.player.y=10;
  for(let k=1;k<=6 && tg.drops.length;k++) tg.collectNearbyDrops(1600+k*50,0.05);
  assert.equal(tg.drops.length,0);
  assert.equal(tg.inventory.countItem('rock'),1);
});
console.log(`${passed} creative/survival/hardcore mode checks passed`);
