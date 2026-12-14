/* Map-local terrain and state. An unvisited exit is only a coordinate. */
(function () {
  "use strict";
  const { TERRAIN: T, FEATURE: F, CONFIG, packTile, unpackTileX, unpackTileY, World: { hash2 } } = Wilds;
  const S = CONFIG.TILE_SIZE;
  const key = (x, y) => x + "," + y;
  const choose = list => list[Math.floor(Math.random() * list.length)];

  const SURFACE_CELL_W = 45;
  const SURFACE_CELL_H = 40;
  const SURFACE_CELL_AREA = SURFACE_CELL_W * SURFACE_CELL_H;
  const SURFACE_DOOR_ATTEMPTS = 80;
  const CAVE_MIN_LENGTH = 72;
  const CAVE_LENGTH_SPAN = 169;
  const LAVA_LIGHT_RADIUS_TILES = 4;
  const LAVA_LIGHT_STRENGTH = 0.85;
  const DEPTH_CHILD_THRESHOLDS = Object.freeze({
    1: [0.3, 0.6, 0.9, 1],
    default: [0.2, 0.7, 0.9, 1],
  });
  const DUNGEON_CHANCE_BY_DEPTH = Object.freeze([0, 0, 0.1, 0.45]);
  const ORE_BASE_DENSITY = 0.028;
  const ORE_DENSITY_SCALE_BY_DEPTH = Object.freeze([0, 1, 1.5, 1.5 * 1.2]);
  const HARDCORE_LAVA_RATIO = 0.7;
  const COAL_VEIN_WEIGHTS = Object.freeze([5, 3, 2]);
  const CAVE_DOOR_ENTRY_SALT = 0x57f184ad;
  const DUNGEON_ROLL_SALT = 0x73ac190d;

  function surfaceDoors(game) {
    const world = game.world;
    const cache = new Map();
    // One independent candidate per sector. Resolve before any local edits.
    const debugDoor = game.seedText === "12345678" ? { tx: 2, ty: 1, to: 1, debug: true } : null;
    return (x, y) => {
      if (debugDoor && x === 2 && y === 1) return debugDoor;
      const a = Math.floor(x / SURFACE_CELL_W);
      const b = Math.floor(y / SURFACE_CELL_H);
      const id = packTile(a, b);
      if ((a + b) % 2 === 0) return null;
      if (!cache.has(id)) {
        let door = null;
        for (let i = 0; i < SURFACE_DOOR_ATTEMPTS; i++) {
          const n = Math.floor(hash2(a, b, world.seed ^ Math.imul(i + 1, 7919)) * SURFACE_CELL_AREA);
          const tx = a * SURFACE_CELL_W + (n % SURFACE_CELL_W);
          const ty = b * SURFACE_CELL_H + Math.floor(n / SURFACE_CELL_W);
          if (world.terrainAt(tx, ty) === T.OCEAN || world.featureAt(tx, ty) !== F.NONE ||
              game.objectsAt(tx, ty).length || game.farm.has(key(tx, ty))) continue;
          door = { tx, ty, to: 1 };
          break;
        }
        cache.set(id, door);
      }
      const door = cache.get(id);
      return door?.tx === x && door.ty === y ? door : null;
    };
  }

  function generate(seed, depth, debug = false, options = {}) {
    const hardcore = Boolean(options?.hardcore);
    let seq = 0;
    const rand = () => hash2(++seq, depth, seed);
    const int = n => Math.floor(rand() * n);
    const floor = new Map();
    const workDoors = new Map();
    const ore = new Map();
    const dug = new Set();
    const lava = new Map();
    const length = CAVE_MIN_LENGTH + int(CAVE_LENGTH_SPAN);
    const spine = [];

    function carve(x, y, r) {
      for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
        if (dx * dx + dy * dy <= r * r) floor.set(packTile(x + dx, y + dy), T.ROCK);
      }
    }

    // Independent layout stream keeps branch decoration separate from loot rolls.
    let layoutIndex = 0;
    const pick = n => Math.floor(hash2(++layoutIndex, depth, seed ^ CAVE_DOOR_ENTRY_SALT) * n);
    let y = 0;
    let slope = 1;
    let turn = 0;
    let chamber = pick(12);
    let width = 2 + pick(3);
    const winding = 4 + pick(10);

    for (let x = 0; x < length; x++) {
      if (debug) {
        if (x % 7 === 0) slope = rand() < 0.5 ? -1 : 1;
        if (x && rand() < 0.7) y += slope;
        carve(x, y, x % 27 === 13 ? 5 + int(6) : 2 + int(3));
      } else {
        if (x === turn) {
          slope = pick(2) ? 1 : -1;
          turn += 3 + pick(winding);
          width = 2 + pick(3);
        }
        if (x && pick(10) < 7) y += slope;
        carve(x, y, width);
        if (x === chamber) {
          const radius = 5 + pick(6);
          const offset = pick(7) - 3;
          carve(x, y + offset, radius);
          carve(x + pick(6), y - offset, 4 + pick(4));
          chamber += 15 + pick(28);
        }
      }
      spine.push(y);
    }

    // Side galleries join the spine twice, leaving a rock island in the middle.
    if (!debug) {
      for (let start = pick(15); start < length - 24; start += 32 + pick(36)) {
        const span = 16 + pick(9);
        const side = pick(2) ? 1 : -1;
        const height = 10 + pick(10);
        for (let i = 0; i <= span * 4; i++) {
          const t = i / (span * 4);
          const x = start + Math.round(t * span);
          const by = spine[x] + side * Math.round(height * Math.sin(Math.PI * t));
          carve(x, by, 2);
          if (i === span * 2) carve(x, by, 3 + pick(4));
        }
      }
    }

    for (let i = int(6); i > 0; i--) {
      let x = 8 + int(length - 16);
      let by = spine[x];
      const dir = rand() < 0.5 ? -1 : 1;
      for (let j = 12 + int(22); j > 0; j--) {
        x += int(3) - 1;
        by += dir;
        carve(x, by, j === 1 ? 6 : 2 + int(2));
      }
    }

    const roll = rand();
    const thresholds = DEPTH_CHILD_THRESHOLDS[depth] || DEPTH_CHILD_THRESHOLDS.default;
    const count = depth === 3 ? 0 : debug ? 1 : thresholds.findIndex(limit => roll < limit);
    const entryX = debug ? 0 : pick(Math.floor(length * 0.22));
    workDoors.set(packTile(entryX, spine[entryX]), { tx: entryX, ty: spine[entryX], to: depth - 1 });
    for (let i = 1; i <= count; i++) {
      const tx = debug ? 9 : Math.floor((length - 3) * (i - 0.24 * pick(4) / 3) / count);
      const ty = spine[tx];
      workDoors.set(packTile(tx, ty), { tx, ty, to: depth + 1 });
    }

    // Extend a dry alcove beyond the northern edge of each local corridor.
    const corridor = new Set(floor.keys());
    const dryAccess = new Set();
    for (const [k, d] of [...workDoors]) {
      workDoors.delete(k);
      const x = d.tx;
      let doorY = d.ty;
      if (!debug) {
        let top = doorY;
        for (const cell of corridor) {
          const a = unpackTileX(cell);
          const b = unpackTileY(cell);
          if (Math.abs(a - x) <= 1) top = Math.min(top, b);
        }
        for (let b = top; b <= doorY; b++) floor.set(packTile(x, b), T.ROCK);
      }
      while (floor.has(packTile(x, doorY - 1))) dryAccess.add(packTile(x, doorY--));
      dryAccess.add(packTile(x, doorY));
      while (floor.has(packTile(x - 1, doorY)) || floor.has(packTile(x + 1, doorY)) || corridor.has(packTile(x, doorY))) {
        floor.set(packTile(x, --doorY), T.ROCK);
      }
      d.ty = doorY;
      workDoors.set(packTile(x, doorY), d);
    }

    const entrance = [...workDoors.values()][0];
    function liquid(tx, ty, type) {
      const k = packTile(tx, ty);
      if (!corridor.has(k) || workDoors.has(k) || dryAccess.has(k)) return;
      if (type === T.LAVA) {
        for (let a = tx - 1; a <= tx + 1; a++) for (let b = ty - 1; b <= ty + 1; b++) {
          if (floor.get(packTile(a, b)) === T.OCEAN) floor.set(packTile(a, b), T.ROCK);
        }
      } else {
        for (let a = tx - 1; a <= tx + 1; a++) for (let b = ty - 1; b <= ty + 1; b++) {
          if (lava.has(packTile(a, b))) return;
        }
      }
      floor.set(k, type);
      if (type === T.LAVA) {
        lava.set(k, {
          x: (tx + 0.5) * S,
          y: (ty + 0.5) * S,
          radius: LAVA_LIGHT_RADIUS_TILES * S,
          strength: LAVA_LIGHT_STRENGTH,
        });
      }
    }

    // Keep a continuous dry spine through all small pools, including bends.
    for (let i = 0; i < length / 16; i++) {
      const x = 4 + int(length - 8);
      const poolY = spine[x] + (rand() < 0.5 ? -2 : 2);
      const type = depth > 1 && i % 2 ? T.LAVA : T.OCEAN;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        if (Math.abs(spine[x + dx] - poolY - dy) > 1) liquid(x + dx, poolY + dy, type);
      }
    }

    let riverBank;
    if (depth === 3) {
      const bank = riverBank = Math.floor(length * (0.3 + 0.25 * rand()));
      for (let x = bank - 2; x <= bank + 9; x++) for (let ry = spine[bank] - 7; ry <= spine[bank] + 7; ry++) {
        const ck = packTile(x, ry);
        floor.set(ck, T.ROCK);
        lava.delete(ck);
        corridor.add(ck);
      }
      for (const k of floor.keys()) {
        const x = unpackTileX(k);
        const ry = unpackTileY(k);
        const edge = bank + Math.round(1.6 * Math.sin(ry * 0.32 + seed % 12) + Math.sin(ry * 0.65));
        if (x >= edge && x < edge + 7) liquid(x, ry, T.LAVA);
      }
    }

    // Attach a walled side chamber before the river, with one open doorway.
    let dungeon = null;
    const dungeonChance = DUNGEON_CHANCE_BY_DEPTH[depth];
    if ((debug && depth === 3) || hash2(seed, depth, DUNGEON_ROLL_SALT) < dungeonChance) {
      const x = 10;
      let chamberY = spine[x] + 5;
      // Keep new level-two chambers clear of the main route and its exits.
      if (depth === 2) for (let a = x - 5; a <= x + 5; a++) chamberY = Math.max(chamberY, spine[a] + 3);
      while (floor.has(packTile(x, chamberY))) chamberY++;
      const clear = (a, b) => {
        const ck = packTile(a, b);
        floor.set(ck, T.ROCK);
        lava.delete(ck);
      };
      for (let b = spine[x]; b < chamberY; b++) for (let a = x - 1; a <= x + 1; a++) clear(a, b);
      for (let b = chamberY; b <= chamberY + 8; b++) for (let a = x - 5; a <= x + 5; a++) clear(a, b);
      const loot = [
        { itemId: "ancient_gem", count: 1 + int(3) },
        { itemId: "summoner_bracelet", count: 1, durability: Wilds.ITEMS.summoner_bracelet.maxDurability },
      ];
      const ids = ["coal", ...Wilds.MINERALS.filter(m => m.weights[2]).map(m => m.id)];
      for (let n = 2 + int(4); n > 0; n--) {
        loot.push({ itemId: ids.splice(int(ids.length), 1)[0], count: 2 + int(4) });
      }
      dungeon = { x, y: chamberY, loot, timer: 3 };
    }

    // Reserve ore against the original dry floor before widening the river.
    const oreBase = [...floor.keys()].filter(k => floor.get(k) === T.ROCK && !workDoors.has(k)).length;
    if (depth === 3) {
      function expand(tx, ty) {
        if (floor.get(packTile(tx, ty)) !== T.ROCK ||
            (dungeon && Math.abs(tx - dungeon.x) <= 5 && ty <= dungeon.y + 8 && ty >= spine[dungeon.x] - 1)) return;
        for (let a = tx - 1; a <= tx + 1; a++) for (let b = ty - 1; b <= ty + 1; b++) {
          if (floor.get(packTile(a, b)) === T.OCEAN) return;
        }
        liquid(tx, ty, T.LAVA);
      }
      for (const k of corridor) {
        const x = unpackTileX(k);
        const ry = unpackTileY(k);
        const edge = riverBank + Math.round(1.6 * Math.sin(ry * 0.32 + seed % 12) + Math.sin(ry * 0.65));
        if (x >= edge - 2 && x < edge + 10) expand(x, ry);
      }
      // Frequent irregular side pools leave the main trail open outside the river.
      for (let x = 6; x < length - 3; x += 5 + pick(5)) {
        if (pick(10) >= 8) continue;
        const cy = spine[x] + (pick(2) ? 3 : -3);
        const radius = 2 + pick(3);
        for (let a = x - radius; a <= x + radius; a++) for (let b = cy - radius; b <= cy + radius; b++) {
          if (Math.abs(b - spine[a]) > 1 && (a - x) ** 2 + (b - cy) ** 2 <= radius * radius + pick(3)) {
            expand(a, b);
          }
        }
      }
    }
    if (hardcore) {
      const targetLava = Math.round(floor.size * HARDCORE_LAVA_RATIO);
      const protectedTiles = new Set([...workDoors.keys(), ...dryAccess]);
      if (dungeon) {
        for (let a = dungeon.x - 5; a <= dungeon.x + 5; a++) {
          for (let b = spine[dungeon.x] - 1; b <= dungeon.y + 8; b++) {
            protectedTiles.add(packTile(a, b));
          }
        }
      }
      const keepWaterTiles = new Set();
      for (const [k, t] of floor) {
        if (t === T.OCEAN && !protectedTiles.has(k)) {
          keepWaterTiles.add(k);
          if (keepWaterTiles.size >= 4) break;
        }
      }
      const touchesKeptWater = (tx, ty) => {
        for (let a = tx - 1; a <= tx + 1; a++) {
          for (let b = ty - 1; b <= ty + 1; b++) {
            if (keepWaterTiles.has(packTile(a, b))) return true;
          }
        }
        return false;
      };
      const canPlaceLava = (k) => !lava.has(k) && !protectedTiles.has(k) && floor.has(k) &&
        !keepWaterTiles.has(k) && !touchesKeptWater(unpackTileX(k), unpackTileY(k));
      const placeLavaTile = (k) => {
        const tx = unpackTileX(k);
        const ty = unpackTileY(k);
        for (let a = tx - 1; a <= tx + 1; a++) {
          for (let b = ty - 1; b <= ty + 1; b++) {
            const nk = packTile(a, b);
            if (floor.get(nk) === T.OCEAN) floor.set(nk, T.ROCK);
          }
        }
        floor.set(k, T.LAVA);
        lava.set(k, {
          x: (tx + 0.5) * S,
          y: (ty + 0.5) * S,
          radius: LAVA_LIGHT_RADIUS_TILES * S,
          strength: LAVA_LIGHT_STRENGTH,
        });
      };

      const seeds = [...floor.keys()].filter(canPlaceLava);
      for (let i = seeds.length - 1; i > 0; i--) {
        const j = int(i + 1);
        const tmp = seeds[i];
        seeds[i] = seeds[j];
        seeds[j] = tmp;
      }
      const fillLava = (allowPool) => {
        const frontier = [...lava.keys()];
        for (let idx = 0; idx < seeds.length && lava.size < targetLava; idx++) {
          if (!frontier.length) {
            const start = seeds[idx];
            if (!allowPool(start)) continue;
            placeLavaTile(start);
            frontier.push(start);
          }
          while (frontier.length && lava.size < targetLava) {
            const pickIdx = Math.max(0, frontier.length - 1 - int(Math.min(frontier.length, 6)));
            const cur = frontier.splice(pickIdx, 1)[0];
            const cx = unpackTileX(cur);
            const cy = unpackTileY(cur);
            for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              const nk = packTile(cx + dx, cy + dy);
              if (allowPool(nk)) {
                placeLavaTile(nk);
                frontier.push(nk);
                if (lava.size >= targetLava) break;
              }
            }
          }
        }
      };
      fillLava(canPlaceLava);
      if (lava.size < targetLava && keepWaterTiles.size) {
        keepWaterTiles.clear();
        fillLava(canPlaceLava);
      }
      if (lava.size < targetLava && dungeon) {
        protectedTiles.clear();
        for (const k of workDoors.keys()) protectedTiles.add(k);
        for (const k of dryAccess) protectedTiles.add(k);
        for (const [fx, fy] of [[dungeon.x, dungeon.y + 4], [dungeon.x + 3, dungeon.y + 6]]) {
          for (let a = fx - 1; a <= fx + 1; a++) for (let b = fy - 1; b <= fy + 1; b++) protectedTiles.add(packTile(a, b));
        }
        seeds.push(...[...floor.keys()].filter(k => !lava.has(k) && !protectedTiles.has(k)));
        fillLava(k => !lava.has(k) && !protectedTiles.has(k) && floor.has(k));
      }
    }

    const pool = [{ feature: F.COAL, weights: COAL_VEIN_WEIGHTS }, ...Wilds.MINERALS];
    const total = pool.reduce((n, m) => n + m.weights[depth - 1], 0);
    const tiles = [...floor.keys()].filter(k => floor.get(k) === T.ROCK && !workDoors.has(k));
    const density = ORE_BASE_DENSITY * ORE_DENSITY_SCALE_BY_DEPTH[depth];
    const target = Math.round(oreBase * density);
    // Grow each vein from a shuffled starting rock, using contiguous neighbours.
    for (let i = tiles.length - 1; i >= 0 && target - ore.size >= 2; i--) {
      const j = int(i + 1);
      const start = tiles[j];
      tiles[j] = tiles[i];
      if (ore.has(start)) continue;
      let weight = rand() * total;
      const mineral = pool.find(m => (weight -= m.weights[depth - 1]) < 0);
      const frontier = [start];
      const cluster = [];
      const size = Math.min(target - ore.size, depth + 1 + int(depth + 3));
      while (frontier.length && cluster.length < size) {
        const k = frontier.splice(int(frontier.length), 1)[0];
        if (ore.has(k) || floor.get(k) !== T.ROCK || workDoors.has(k)) continue;
        ore.set(k, mineral.feature);
        cluster.push(k);
        const cx = unpackTileX(k);
        const cy = unpackTileY(k);
        frontier.push(packTile(cx + 1, cy), packTile(cx - 1, cy), packTile(cx, cy - 1), packTile(cx, cy + 1));
      }
      if (cluster.length === 1) ore.delete(start);
    }
    if (hardcore && ore.size < target - 1) {
      for (const k of floor.keys()) {
        if (ore.size >= target) break;
        if (ore.has(k) || floor.get(k) !== T.ROCK || workDoors.has(k)) continue;
        let weight = rand() * total;
        const mineral = pool.find(m => (weight -= m.weights[depth - 1]) < 0) || pool[0];
        ore.set(k, mineral.feature);
      }
    }

    // Rotate once at generation time. No coordinate conversion in the frame loop.
    const rotation = debug ? 0 : pick(4);
    const rotate = (rx, ry) => (rotation === 1 ? [-ry, rx] : rotation === 2 ? [-rx, -ry] : rotation === 3 ? [ry, -rx] : [rx, ry]);
    const farEnd = rotate(length - 1, spine[length - 1]);
    if (rotation) {
      for (const map of [floor, ore, workDoors, lava]) {
        const entries = [...map];
        map.clear();
        for (const [k, v] of entries) {
          const [rx, ry] = rotate(unpackTileX(k), unpackTileY(k));
          if (map === workDoors) { v.tx = rx; v.ty = ry; }
          if (map === lava) { v.x = (rx + 0.5) * S; v.y = (ry + 0.5) * S; }
          map.set(packTile(rx, ry), v);
        }
      }
    }
    const doors = new Map();
    for (const d of workDoors.values()) doors.set(key(d.tx, d.ty), d);
    if (dungeon) {
      const { x, y: chamberY } = dungeon;
      dungeon.tile = (a, b) => rotate(x + a, chamberY + b);
      dungeon.inside = new Set();
      for (let a = -4; a <= 4; a++) for (let b = 1; b <= 7; b++) dungeon.inside.add(key(...dungeon.tile(a, b)));
      [dungeon.x, dungeon.y] = rotate(x, chamberY);
    }

    const terrainAt = (tx, ty) => floor.get(packTile(tx, ty)) ?? T.BEDROCK;
    return {
      seed,
      depth,
      oreBase,
      farEnd,
      rotation,
      dungeon,
      entrance,
      doors,
      lava,
      length,
      terrainAt,
      entranceAt: (tx, ty) => doors.get(key(tx, ty)),
      waterDepthAt: (tx, ty) => Number(terrainAt(tx, ty) === T.OCEAN),
      featureAt: (tx, ty) => (terrainAt(tx, ty) === T.BEDROCK ? F.BEDROCK : ore.get(packTile(tx, ty)) ?? F.NONE),
      removeFeatureAt: (tx, ty) => ore.delete(packTile(tx, ty)),
      isDug: (tx, ty) => dug.has(packTile(tx, ty)),
      markDug: (tx, ty) => dug.add(packTile(tx, ty)),
      quench(tx, ty) {
        const k = packTile(tx, ty);
        if (!lava.delete(k)) return false;
        floor.set(k, T.ROCK);
        ore.set(k, F.OBSIDIAN);
        return true;
      },
    };
  }

  function createLevelWorld(world, farmTrees) {
    if (!world) return world;
    if (Wilds.bindWorldFarming) return Wilds.bindWorldFarming(world, farmTrees).world;
    const wrapped = { ...world };
    const base = wrapped.featureAt;
    const remove = wrapped.removeFeatureAt;
    wrapped.featureAt = (x, y) => farmTrees.has(key(x, y)) ? F.TREE : base(x, y);
    wrapped.removeFeatureAt = (x, y) => {
      farmTrees.delete(key(x, y));
      remove?.(x, y);
    };
    return wrapped;
  }

  const LEVEL_STATE_FACTORIES = Object.freeze({
    world: ({ world, farmTrees }) => createLevelWorld(world, farmTrees),
    farm: () => (Wilds.FarmPlots ? new Wilds.FarmPlots() : new Map()),
    farmVisited: () => new Set(),
    farmTrees: ({ farmTrees }) => farmTrees,
    lastRiceScan: () => null,
    waterEffects: () => [],
    placedObjects: () => new Map(),
    placedObjectTiles: () => new Map(),
    activeRespawnSteles: () => new Set(),
    explored: () => (Wilds.ExploredChunks ? new Wilds.ExploredChunks() : new Set()),
    lastExploredTileX: () => null,
    lastExploredTileY: () => null,
    lastExploredRadius: () => null,
    drops: () => [],
    mobs: () => [],
    projectiles: () => [],
    giftEffects: () => [],
    mobSpawnTimer: () => 0.8,
  });

  const LevelState = {
    FIELDS: Object.freeze(Object.keys(LEVEL_STATE_FACTORIES)),

    create(world) {
      const ctx = { world, farmTrees: new Set() };
      const state = {};
      for (const field of LevelState.FIELDS) {
        state[field] = LEVEL_STATE_FACTORIES[field](ctx);
      }
      return state;
    },

    capture(game) {
      const state = {};
      for (const field of LevelState.FIELDS) {
        state[field] = game[field];
      }
      return state;
    },

    apply(game, state) {
      for (const field of LevelState.FIELDS) {
        game[field] = state[field];
      }
      return game;
    },
  };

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
      g.activeVolleyCasts=[];
      g.releaseMiningPointer();
      g.cancelMining();
      g.pointerTile=g.hoverTarget=g.groundClickCandidate=null;
      g.waterJet=null;
      this.current.state=LevelState.capture(g);
      this.current.hour=hour;
      this.current.left=now;
      this.current=node;
      if(node.state) {
        LevelState.apply(g, node.state);
      } else {
        const levelState = LevelState.create(generate(node.seed, node.depth, node.debug, { hardcore: Boolean(g.isHardcore?.()) }));
        LevelState.apply(g, levelState);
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
      g.mapTerrainVersion = (g.mapTerrainVersion || 0) + 1;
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
  Wilds.LevelState = LevelState;
  Wilds.Caves = { generate, CaveTree };
})();
