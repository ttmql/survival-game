/* Map-local terrain and state. An unvisited exit is only a coordinate. */
(function () {
  "use strict";
  const {TERRAIN:T, FEATURE:F, CONFIG, World:{hash2}} = Wilds;
  const S = CONFIG.TILE_SIZE, key = (x,y) => x+","+y;
  const choose = list => list[Math.floor(Math.random()*list.length)];

  function surfaceDoors(game) {
    const world=game.world, cache=new Map();
    // One independent candidate per 3600 cells. Resolve before any local edits.
    const debugDoor=game.seedText==="12345678" ? {tx:2,ty:1,to:1,debug:true} : null;
    return (x,y) => {
      if(debugDoor && x===2 && y===1) return debugDoor;
      const a=Math.floor(x/45), b=Math.floor(y/40), id=key(a,b);
      if ((a+b)%2===0) return null;
      if (!cache.has(id)) {
        let door=null;
        for(let i=0;i<80;i++) {
          const n=Math.floor(hash2(a,b,world.seed^Math.imul(i+1,7919))*1800);
          const tx=a*45+n%45, ty=b*40+Math.floor(n/45);
          if(world.terrainAt(tx,ty)===T.OCEAN || world.featureAt(tx,ty)!==F.NONE ||
            game.objectsAt(tx,ty).length || game.farm.has(key(tx,ty))) continue;
          door={tx,ty,to:1};
          break;
        }
        cache.set(id,door);
      }
      const door=cache.get(id);
      return door?.tx===x && door.ty===y ? door : null;
    };
  }

  function generate(seed,depth,debug=false) {
    let seq=0;
    const rand=()=>hash2(++seq,depth,seed), int=n=>Math.floor(rand()*n);
    const floor=new Map(), doors=new Map(), ore=new Map(), dug=new Set(), lava=new Map();
    const length=72+int(169), spine=[];
    function carve(x,y,r) {
      for(let dx=-r;dx<=r;dx++) for(let dy=-r;dy<=r;dy++) {
        if(dx*dx+dy*dy<=r*r) floor.set(key(x+dx,y+dy),T.ROCK);
      }
    }
    // Independent layout stream keeps branch decoration separate from loot rolls.
    let layoutIndex=0;
    const pick=n=>Math.floor(hash2(++layoutIndex,depth,seed^0x57f184ad)*n);
    let y=0, slope=1, turn=0, chamber=pick(12), width=2+pick(3);
    const winding=4+pick(10);
    for(let x=0;x<length;x++) {
      if(debug) {
        if(x%7===0) slope=rand()<.5?-1:1;
        if(x && rand()<.7) y+=slope;
        carve(x,y,x%27===13?5+int(6):2+int(3));
      } else {
        if(x===turn) {
          slope=pick(2)?1:-1;
          turn+=3+pick(winding);
          width=2+pick(3);
        }
        if(x && pick(10)<7) y+=slope;
        carve(x,y,width);
        if(x===chamber) {
          const radius=5+pick(6), offset=pick(7)-3;
          carve(x,y+offset,radius);
          carve(x+pick(6),y-offset,4+pick(4));
          chamber+=15+pick(28);
        }
      }
      spine.push(y);
    }
    // Side galleries join the spine twice, leaving a rock island in the middle.
    if(!debug) for(let start=pick(15);start<length-24;start+=32+pick(36)) {
      const span=16+pick(9), side=pick(2)?1:-1, height=10+pick(10);
      for(let i=0;i<=span*4;i++) {
        const t=i/(span*4), x=start+Math.round(t*span);
        const by=spine[x]+side*Math.round(height*Math.sin(Math.PI*t));
        carve(x,by,2);
        if(i===span*2) carve(x,by,3+pick(4));
      }
    }
    for(let i=int(6);i>0;i--) {
      let x=8+int(length-16), by=spine[x];
      const dir=rand()<.5?-1:1;
      for(let j=12+int(22);j>0;j--) {
        x+=int(3)-1;
        by+=dir;
        carve(x,by,j===1?6:2+int(2));
      }
    }
    const roll=rand();
    const thresholds=depth===1 ? [.3,.6,.9,1] : [.2,.7,.9,1];
    const count=depth===3 ? 0 : debug ? 1 : thresholds.findIndex(limit=>roll<limit);
    const entryX=debug?0:pick(Math.floor(length*.22));
    doors.set(key(entryX,spine[entryX]),{tx:entryX,ty:spine[entryX],to:depth-1});
    for(let i=1;i<=count;i++) {
      const tx=debug ? 9 : Math.floor((length-3)*(i-.24*pick(4)/3)/count), ty=spine[tx];
      doors.set(key(tx,ty),{tx,ty,to:depth+1});
    }
    // Extend a dry alcove beyond the northern edge of each local corridor.
    const corridor=new Set(floor.keys()), dryAccess=new Set();
    for(const [k,d] of [...doors]) {
      doors.delete(k);
      const x=d.tx;
      let y=d.ty;
      if(!debug) {
        let top=y;
        for(const k of corridor) {
          const [a,b]=k.split(",").map(Number);
          if(Math.abs(a-x)<=1) top=Math.min(top,b);
        }
        for(let b=top;b<=y;b++) floor.set(key(x,b),T.ROCK);
      }
      while(floor.has(key(x,y-1))) dryAccess.add(key(x,y--));
      dryAccess.add(key(x,y));
      while(floor.has(key(x-1,y)) || floor.has(key(x+1,y)) || corridor.has(key(x,y))) {
        floor.set(key(x,--y),T.ROCK);
      }
      d.ty=y;
      doors.set(key(x,y),d);
    }
    const entrance=[...doors.values()][0];
    function liquid(x,y,type) {
      const k=key(x,y);
      if(!corridor.has(k)||doors.has(k)||dryAccess.has(k)) return;
      if(type===T.LAVA) {
        for(let a=x-1;a<=x+1;a++) for(let b=y-1;b<=y+1;b++) {
          if(floor.get(key(a,b))===T.OCEAN) floor.set(key(a,b),T.ROCK);
        }
      } else {
        for(let a=x-1;a<=x+1;a++) for(let b=y-1;b<=y+1;b++)
          if(lava.has(key(a,b))) return;
      }
      floor.set(k,type);
      if(type===T.LAVA) lava.set(k,{x:(x+.5)*S,y:(y+.5)*S,radius:4*S,strength:.85});
    }
    // Keep a continuous dry spine through all small pools, including bends.
    for(let i=0;i<length/16;i++) {
      const x=4+int(length-8), y=spine[x]+(rand()<.5?-2:2);
      const type=depth>1 && i%2 ? T.LAVA:T.OCEAN;
      for(let dx=-1;dx<=1;dx++) for(let dy=-1;dy<=1;dy++) {
        if(Math.abs(spine[x+dx]-y-dy)>1) liquid(x+dx,y+dy,type);
      }
    }
    let riverBank;
    if(depth===3) {
      const bank=riverBank=Math.floor(length*(.3+.25*rand()));
      for(let x=bank-2;x<=bank+9;x++) for(let y=spine[bank]-7;y<=spine[bank]+7;y++) {
        floor.set(key(x,y),T.ROCK);
        lava.delete(key(x,y));
        corridor.add(key(x,y));
      }
      for(const k of floor.keys()) {
        const [x,y]=k.split(",").map(Number);
        const edge=bank+Math.round(1.6*Math.sin(y*.32+seed%12)+Math.sin(y*.65));
        if(x>=edge && x<edge+7) liquid(x,y,T.LAVA);
      }
    }
    // Attach a walled side chamber before the river, with one open doorway.
    let dungeon=null;
    const dungeonChance=[0,0,.10,.45][depth];
    if((debug && depth===3) || hash2(seed,depth,0x73ac190d)<dungeonChance) {
      const x=10;
      let y=spine[x]+5;
      // Keep new level-two chambers clear of the main route and its exits.
      if(depth===2) for(let a=x-5;a<=x+5;a++) y=Math.max(y,spine[a]+3);
      while(floor.has(key(x,y))) y++;
      const clear=(a,b)=>{
        floor.set(key(a,b),T.ROCK);
        lava.delete(key(a,b));
      };
      for(let b=spine[x];b<y;b++) for(let a=x-1;a<=x+1;a++) clear(a,b);
      for(let b=y;b<=y+8;b++) for(let a=x-5;a<=x+5;a++) clear(a,b);
      const loot=[{itemId:"ancient_gem",count:1+int(3)},
        {itemId:"summoner_bracelet",count:1,durability:Wilds.ITEMS.summoner_bracelet.maxDurability}];
      const ids=["coal",...Wilds.MINERALS.filter(m=>m.weights[2]).map(m=>m.id)];
      for(let n=2+int(4);n>0;n--) loot.push({itemId:ids.splice(int(ids.length),1)[0],count:2+int(4)});
      dungeon={x,y,loot,timer:3};
    }
    // Reserve ore against the original dry floor before widening the river.
    const oreBase=[...floor.keys()].filter(k=>floor.get(k)===T.ROCK&&!doors.has(k)).length;
    if(depth===3) {
      function expand(x,y) {
        if(floor.get(key(x,y))!==T.ROCK || (dungeon && Math.abs(x-dungeon.x)<=5 && y<=dungeon.y+8 && y>=spine[dungeon.x]-1)) return;
        for(let a=x-1;a<=x+1;a++) for(let b=y-1;b<=y+1;b++)
          if(floor.get(key(a,b))===T.OCEAN) return;
        liquid(x,y,T.LAVA);
      }
      for(const k of corridor) {
        const [x,y]=k.split(",").map(Number);
        const edge=riverBank+Math.round(1.6*Math.sin(y*.32+seed%12)+Math.sin(y*.65));
        if(x>=edge-2 && x<edge+10) expand(x,y);
      }
      // Frequent irregular side pools leave the main trail open outside the river.
      for(let x=6;x<length-3;x+=5+pick(5)) {
        if(pick(10)>=8) continue;
        const cy=spine[x]+(pick(2)?3:-3), radius=2+pick(3);
        for(let a=x-radius;a<=x+radius;a++) for(let b=cy-radius;b<=cy+radius;b++) {
          if(Math.abs(b-spine[a])>1 && (a-x)**2+(b-cy)**2<=radius*radius+pick(3)) expand(a,b);
        }
      }
    }
    const pool=[{feature:F.COAL,weights:[5,3,2]},...Wilds.MINERALS];
    const total=pool.reduce((n,m)=>n+m.weights[depth-1],0);
    const tiles=[...floor.keys()].filter(k=>floor.get(k)===T.ROCK&&!doors.has(k));
    const density=.028*[0,1,1.5,1.5*1.2][depth];
    const target=Math.round(oreBase*density);
    // Grow each vein from a shuffled starting rock, using contiguous neighbours.
    for(let i=tiles.length-1;i>=0 && target-ore.size>=2;i--) {
      const j=int(i+1), start=tiles[j];
      tiles[j]=tiles[i];
      if(ore.has(start)) continue;
      let weight=rand()*total;
      const mineral=pool.find(m=>(weight-=m.weights[depth-1])<0);
      const frontier=[start], cluster=[];
      const size=Math.min(target-ore.size,depth+1+int(depth+3));
      while(frontier.length && cluster.length<size) {
        const k=frontier.splice(int(frontier.length),1)[0];
        if(ore.has(k)||floor.get(k)!==T.ROCK||doors.has(k)) continue;
        ore.set(k,mineral.feature);
        cluster.push(k);
        const [x,y]=k.split(",").map(Number);
        frontier.push(key(x+1,y),key(x-1,y),key(x,y-1),key(x,y+1));
      }
      if(cluster.length===1) ore.delete(start);
    }
    // Rotate once at generation time. No coordinate conversion in the frame loop.
    const rotation=debug?0:pick(4);
    const rotate=(x,y)=>rotation===1?[-y,x]:rotation===2?[-x,-y]:rotation===3?[y,-x]:[x,y];
    const farEnd=rotate(length-1,spine[length-1]);
    if(rotation) {
      for(const map of [floor,ore,doors,lava]) {
        const entries=[...map];
        map.clear();
        for(const [k,v] of entries) {
          const [x,y]=rotate(...k.split(",").map(Number));
          if(map===doors) {v.tx=x;v.ty=y;}
          if(map===lava) {v.x=(x+.5)*S;v.y=(y+.5)*S;}
          map.set(key(x,y),v);
        }
      }
    }
    if(dungeon) {
      const {x,y}=dungeon;
      dungeon.tile=(a,b)=>rotate(x+a,y+b);
      dungeon.inside=new Set();
      for(let a=-4;a<=4;a++) for(let b=1;b<=7;b++) dungeon.inside.add(key(...dungeon.tile(a,b)));
      [dungeon.x,dungeon.y]=rotate(x,y);
    }
    const terrainAt=(x,y)=>floor.get(key(x,y))??T.BEDROCK;
    return {seed,depth,oreBase,farEnd,rotation,dungeon,entrance,doors,lava,length,terrainAt,
      entranceAt:(x,y)=>doors.get(key(x,y)),
      waterDepthAt:(x,y)=>Number(terrainAt(x,y)===T.OCEAN),
      featureAt:(x,y)=>terrainAt(x,y)===T.BEDROCK?F.BEDROCK:ore.get(key(x,y))??F.NONE,
      removeFeatureAt:(x,y)=>ore.delete(key(x,y)),
      isDug:(x,y)=>dug.has(key(x,y)),markDug:(x,y)=>dug.add(key(x,y)),
      quench(x,y) {
        const k=key(x,y);
        if(!lava.delete(k)) return false;
        floor.set(k,T.ROCK);
        ore.set(k,F.OBSIDIAN);
        return true;
      },
    };
  }

  const fields=("world farm farmVisited farmTrees lastRiceScan waterEffects placedObjects placedObjectTiles "+
    "activeRespawnSteles explored lastExploredTileX lastExploredTileY lastExploredRadius drops mobs "+
    "projectiles giftEffects mobSpawnTimer").split(" ");
  class CaveTree {
    constructor(game) {
      this.game=game;
      this.current={depth:0,children:new Map()};
      this.nodes=[this.current];
      game.world.entranceAt=surfaceDoors(game);
    }

    recordDeath(position) {
      this.death={node:this.current,position};
    }

    deathMarker() {
      if(!this.death) return null;
      const {node,position}=this.death;
      if(node===this.current) return position;

      // Descendants use the first downward edge. All other paths start uphill.
      let child=node;
      while(child.parent && child.parent!==this.current) child=child.parent;
      const door=child.parent===this.current ? child.returnDoor : this.game.world.entrance;
      return {tx:door.tx,ty:door.ty,viaDoor:true};
    }

    respawn() {
      const here=this.current, g=this.game;
      const local=g.nearestRespawnStele(g.player.x,g.player.y);
      if(local) return local;
      const groups=[];
      for(let n=here.parent;n;n=n.parent) groups.push([n]);
      let level=[here];
      while(level.length) {
        level=level.flatMap(n=>[...n.children.values()]);
        groups.push(level);
      }
      for(let d=1;d<=3;d++) groups.push(this.nodes.filter(n=>n.depth===d));
      for(const group of groups) {
        const node=choose(group.filter(n=>n!==here && n.state.activeRespawnSteles.size));
        if(node) return {...choose([...node.state.activeRespawnSteles]),node};
      }
      return null;
    }

    enter() {
      const g=this.game, p=g.player, from=this.current;
      const door=g.world.entranceAt(p.tileX,p.tileY);
      if(!door || p.portalFrozen || !g.canUseWorldInput()) return false;
      const id=key(door.tx,door.ty);
      let next=from.parent, exit=from.returnDoor;
      if(door.to>from.depth) {
        next=from.children.get(id);
        if(!next) {
          const seed=Math.floor(hash2(door.tx,door.ty,g.world.seed^0x61d82b39)*4294967296);
          next={seed,debug:from.debug||door.debug,depth:door.to,parent:from,returnDoor:door,children:new Map()};
          from.children.set(id,next);
          this.nodes.push(next);
        }
        exit=null;
      }
      this.activate(next);
      exit ??= g.world.entrance;
      p.x=(exit.tx+.5)*S;
      p.y=(exit.ty+.5)*S;
      g.lastPlayerSafe={x:p.x,y:p.y};
      g.audio?.field?.listen(g);
      const sound = next.depth === 0 ? "surface" : from.depth === 0 ? "descend" :
        next.depth > from.depth ? "deeper" : "ascend";
      g.audio?.cue?.(sound);
      g.updateExplored();
      g.syncHud(true);
      return true;
    }

    activate(node) {
      const g=this.game, now=performance.now(), hour=g.clock.day*24+g.clock.hours;
      g.clearPortalEffects();
      g.summoner.finishTeleport(false);
      g.summoner.bursts=[];
      this.current.skillTime=g.summoner.time;
      g.holyGunCasts=[];
      g.releaseMiningPointer();
      g.cancelMining();
      g.pointerTile=g.hoverTarget=g.groundClickCandidate=null;
      g.waterJet=null;
      this.current.state=Object.fromEntries(fields.map(k=>[k,g[k]]));
      this.current.hour=hour;
      this.current.left=now;
      this.current=node;
      if(node.state) Object.assign(g,node.state);
      else {
        g.world=generate(node.seed,node.depth,node.debug);
        g.initFarming();
        g.placedObjects=new Map();
        g.placedObjectTiles=new Map();
        g.activeRespawnSteles=new Set();
        g.explored=new Set();
        g.lastExploredTileX=g.lastExploredTileY=null;
        g.drops=[]; g.mobs=[]; g.projectiles=[]; g.giftEffects=[];
        g.mobSpawnTimer=.8;
        const room=g.world.dungeon;
        if(room) {
          const x=0,y=0;
          const place=(id,a,b)=>{
            const [tx,ty]=room.tile(a,b);
            return g.addPlacedObject(Wilds.ITEMS[id],tx,ty,[{tx,ty}]);
          };
          for(let i=-5;i<=5;i++) {
            if(i) place("dungeon_wall",x+i,y);
            place("dungeon_wall",x+i,y+8);
          }
          for(let i=1;i<8;i++) for(const side of [-5,5]) place("dungeon_wall",x+side,y+i);
          room.cage=place("monster_cage",x,y+4);
          const chest=place("storage_chest",x+3,y+6);
        room.chest=chest;
          room.loot.forEach((stack,i)=>chest.storage[i]=stack);
        }
      }
      g.invalidateRooms();
      g.lastDeath=this.deathMarker();
      g.player.world=g.world;
      g.renderer.setWorld(g.world);
      g.lastTileX=g.lastTerrain=null;
      g.combatMusicUntil=0;
      if(node.state) {
        const hours=Math.max(0,hour-node.hour);
        for(const drop of g.drops) drop.expiresAt+=now-node.left-hours*3600000/Wilds.TIME_SCALE;
        g.expireDrops(now);
        const away=g.summoner.time-node.skillTime;
        for(const mob of g.mobs) {
          if(mob.summonerIgnite) mob.summonerIgnite.next+=away;
          if(mob.summonerWeakUntil) mob.summonerWeakUntil+=away;
          for(const k of ["attackAt","deathStartedAt","fleeUntil","hitFlashUntil","nextDecisionAt"]) {
            if(mob[k]) mob[k]+=now-node.left;
          }
        }
        if(g.farm.size && hours) {
          const time=g.clock.time;
          g.clock.time=node.hour%24*3600;
          g.awayDay=Math.floor(node.hour/24);
          g.awayFarm=true;
          try { g.advanceSleepingFarm(hours); }
          finally { g.clock.time=time; g.awayFarm=false; g.awayDay=null; }
        }
      }
    }
  }
  Wilds.Caves={generate,CaveTree};
})();
