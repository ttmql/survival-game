/* Ground fixtures: category, stacking, neighbour connections and collision shape.
 * Open doors retain their blocking slot, but only their swung panel is solid.
 */
(function () {
  "use strict";
  const { packTile } = Wilds;
  const T = Wilds.CONFIG.TILE_SIZE;
  const WALL_HEIGHT = 18;
  const FENCE_HEIGHT = 11;
  const ROOF_INTERIOR_ALPHA = 0.04;
  const TORCH_RADIUS = Wilds.CONFIG.VIEW_WIDTH * 0.25;
  const STELE_RADIUS = 42;
  const LIGHT_BUCKET_SIZE = 8 * T;
  const WALL_CONNECTIONS = ["wall", "dungeon_wall", "wood_door", "desert_wall", "desert_door"];
  const FENCE_CONNECTIONS = ["wood_fence", "fence_gate"];
  const FIXTURES = {
    wall: { height: WALL_HEIGHT },
    dungeon_wall: { height: WALL_HEIGHT },
    desert_wall: { height: WALL_HEIGHT },
    desert_pillar: { height: WALL_HEIGHT },
    desert_totem: { height: 18, interact: "interactDesertTotem" },
    monster_cage: { height: 5 },
    wood_door: { height: WALL_HEIGHT, miningTool: "axe", door: true, connectsTo: WALL_CONNECTIONS },
    desert_door: { height: WALL_HEIGHT, miningTool: "pickaxe", door: true, connectsTo: WALL_CONNECTIONS },
    wood_fence: { height: FENCE_HEIGHT, miningTool: "axe", fence: true, connectsTo: FENCE_CONNECTIONS },
    fence_gate: { height: FENCE_HEIGHT, miningTool: "axe", door: true, connectsTo: FENCE_CONNECTIONS },
    roof: { priority: 1, roof: true },
    desert_roof: { priority: 1, roof: true },
    torch: { priority: 2, miningTool: "axe" },
    wood_floor: { priority: 3, miningTool: "axe", placement: "land" },
    desert_floor: { priority: 3, miningTool: "pickaxe", placement: "land" },
    acupressure_mat: { priority: 3, miningTool: "pickaxe", placement: "land" },
    driftwood: { priority: 3, miningTool: "axe", placement: "water", waterSupport: true },
    medium_seagrass: { priority: 4, miningTool: "axe", placement: "water", seagrass: true },
    large_seagrass: { priority: 4, miningTool: "axe", placement: "water", seagrass: true },
    workbench: { miningTool: "axe", interact: "openWorkbench" },
    bed: { miningTool: "axe", interact: "trySleep" },
    storage_chest: { miningTool: "axe", interact: "openStorage", storageSlots: 32 },
    furnace: { height: 5, interact: "openFurnace", usesFuel: true },
    floor_lantern: { height: 14, miningTool: "axe" },
    weather_forecaster: { height: 18, miningTool: "pickaxe", interact: "inspectWeatherForecaster" },
    stele: { height: 15, interact: "openStele" },
    respawn_stele: { height: 7, interact: "activateRespawnStele" },
    tree: { height: 12 },
    birch_tree: { height: 12 },
    pine_tree: { height: 12 },
    apple_tree: { height: 12 },
    date_palm: { height: 14 },
    cactus: { height: 12 },
    flower_cactus: { height: 12 },
    prickly_pear: { height: 8 },
    desert_aloe: { height: 10 },
  };
  const DEFAULT_FIXTURE = Object.freeze({});
  const rule = type => Object.hasOwn(FIXTURES, type) ? FIXTURES[type] : DEFAULT_FIXTURE;
  const miningTool = type => rule(type).miningTool ?? "pickaxe";
  const height = object => rule(object.type).height ?? 0;
  const priority = object => rule(object.type).priority ?? 0;
  const isBlocking = object => priority(object) === 0;
  const isDoor = object => rule(object.type).door === true;
  const isRoof = object => Boolean(object && rule(object.type).roof === true);
  const isFloor = object => Boolean(object && (object.type === "wood_floor" || object.type === "desert_floor" || object.type === "driftwood" || object.type === "acupressure_mat"));
  const isSeagrass = object => Boolean(object && rule(object.type).seagrass === true);
  const key = (object) => `${object.tx},${object.ty}` + (isBlocking(object) ? "" : `:${object.type}`);

  function connections(object, at) {
    const family = rule(object.type).connectsTo ?? FENCE_CONNECTIONS;
    const has = (dx, dy) => at(object.tx + dx, object.ty + dy).some(o => family.includes(o.type));
    return { left: has(-1, 0), right: has(1, 0), up: has(0, -1), down: has(0, 1) };
  }

  function doorPose(object, at) {
    const c = connections(object, at);
    // More neighbours wins; ties use horizontal. One neighbour is the hinge.
    const horizontal = Number(c.left) + Number(c.right) >= Number(c.up) + Number(c.down);
    const near = horizontal ? c.left || !c.right : c.up || !c.down;
    return { horizontal, near };
  }

  function rectangles(object, at) {
    if (!isBlocking(object)) return [];
    const x = object.tx * T, y = object.ty * T;
    if (isDoor(object) && object.open) {
      const { horizontal, near } = doorPose(object, at);
      return horizontal
        ? [[x + (near ? 0 : T - 2), y, 2, T]]
        : [[x, y + (near ? 0 : T - 2), T, 2]];
    }
    if (rule(object.type).fence) {
      const c = connections(object, at);
      const result = [[x + 8, y + 8, 4, 4]];
      if (c.left) result.push([x, y + 9, 10, 2]);
      if (c.right) result.push([x + 10, y + 9, 10, 2]);
      if (c.up) result.push([x + 9, y, 2, 10]);
      if (c.down) result.push([x + 9, y + 10, 2, 10]);
      return result;
    }
    return (object.tiles || [{ tx: object.tx, ty: object.ty }]).map(tile => [tile.tx * T, tile.ty * T, T, T]);
  }

  function transparentRoofs(objects, tx, ty) {
    const roofs = new Set(objects.filter(isRoof).map(o => `${o.tx},${o.ty}`));
    return connectedRoofTiles((x, y) => roofs.has(`${x},${y}`), tx, ty);
  }

  function connectedRoofTiles(hasRoof, tx, ty) {
    const visible = new Set(), pending = [[tx, ty]];
    while (pending.length) {
      const [x, y] = pending.pop(), k = `${x},${y}`;
      if (visible.has(k) || !hasRoof(x, y)) continue;
      visible.add(k);
      pending.push([x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]);
    }
    return visible;
  }

  function fixturesInTiles(index, left, top, right, bottom) {
    const fixtures = new Set();
    for (let ty = top; ty <= bottom; ty++) {
      for (let tx = left; tx <= right; tx++) {
        const occupants = index.get(`${tx},${ty}`);
        if (!occupants) continue;
        if (occupants[Symbol.iterator]) {
          for (const object of occupants) fixtures.add(object);
        } else fixtures.add(occupants);
      }
    }
    return [...fixtures];
  }
  // Flood only roofed, unblocked cells: encountering any unroofed opening
  // makes the entire connected interior open. Work is bounded by roof count.
  class RoomIndex {
    constructor(objects, boundary) {
      this.byTile = new Map();
      this.closedRooms = [];
      this.lightBuckets = new Map();
      const boundaryCache = new Map();
      const isBoundary = (tx, ty) => {
        const key = packTile(tx, ty);
        let cached = boundaryCache.get(key);
        if (cached === undefined) {
          cached = boundary(tx, ty);
          boundaryCache.set(key, cached);
        }
        return cached;
      };
      const roofObjects = [];
      const roofs = new Set();
      for (const o of objects) {
        if (isRoof(o)) {
          roofObjects.push(o);
          roofs.add(packTile(o.tx, o.ty));
        }
      }
      const visited = new Set();
      const hasTile = function (tx, ty) { return this.tiles.has(packTile(tx, ty)); };
      for (const roof of roofObjects) {
        const sx = roof.tx, sy = roof.ty;
        const startKey = packTile(sx, sy);
        if (visited.has(startKey)) continue;
        if (isBoundary(sx, sy)) { visited.add(startKey); continue; }
        const pending = [sx, sy], cells = [], tiles = new Set();
        let closed = true;
        while (pending.length) {
          const y = pending.pop(), x = pending.pop();
          const k = packTile(x, y);
          if (visited.has(k)) continue;
          visited.add(k);
          tiles.add(k);
          cells.push({ tx: x, ty: y });
          const neighbors = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]];
          for (let i = 0; i < 4; i++) {
            const nx = neighbors[i][0], ny = neighbors[i][1];
            if (isBoundary(nx, ny)) continue;
            const nk = packTile(nx, ny);
            if (!roofs.has(nk)) closed = false;
            else if (!visited.has(nk)) pending.push(nx, ny);
          }
        }
        if (closed) {
          const room = { id: this.closedRooms.length + 1, cells, tiles, hasTile };
          this.closedRooms.push(room);
          for (const k of tiles) this.byTile.set(k, room);
        }
      }
      // Boundary fixtures, including corner walls, belong to the enclosed room.
      // Shared walls have one deterministic owner so their lamps never light both rooms.
      for (const room of this.closedRooms) {
        room.surfaceCells = room.cells.slice();
        for (const cell of room.cells) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const tx = cell.tx + dx, ty = cell.ty + dy, key = packTile(tx, ty);
          if (isBoundary(tx, ty) && !this.byTile.has(key)) {
            this.byTile.set(key, room);
            room.surfaceCells.push({ tx, ty });
          }
        }
        const bounds = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
        for (const tile of room.surfaceCells) {
          const x = (tile.tx + 0.5) * T, y = (tile.ty + 0.5) * T;
          bounds.left = Math.min(bounds.left, x);
          bounds.top = Math.min(bounds.top, y);
          bounds.right = Math.max(bounds.right, x);
          bounds.bottom = Math.max(bounds.bottom, y);
        }
        room.bounds = bounds;
      }
      for (const object of objects) this.updateLightFixture(object, true);
      this.boundary = boundary;
    }

    at(tx, ty) { return this.byTile.get(packTile(tx, ty)) || null; }

    updateLightFixture(object, added) {
      const isLamp = object.type === "torch" || object.type === "floor_lantern";
      if (!isLamp && object.type !== "respawn_stele" && object.type !== "desert_totem") return;
      const x = (object.tx + 0.5) * T, y = (object.ty + 0.5) * T;
      const key = packTile(Math.floor(x / LIGHT_BUCKET_SIZE), Math.floor(y / LIGHT_BUCKET_SIZE));
      const bucket = this.lightBuckets.get(key);
      if (!added) {
        if (bucket?.delete(object) && !bucket.size) this.lightBuckets.delete(key);
        return;
      }
      const room = this.at(object.tx, object.ty);
      if (room && !isLamp) return;
      const lights = bucket || new Map();
      const radius = object.type === "torch" ? TORCH_RADIUS
        : (object.type === "floor_lantern" || object.type === "desert_totem") ? TORCH_RADIUS * 1.15
        : STELE_RADIUS;
      lights.set(object, { x, y, room, isTorch: isLamp, radiusSquared: radius ** 2 });
      if (!bucket) this.lightBuckets.set(key, lights);
    }

    hasStaticLightAt(x, y, room) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
      const radius = Math.max(TORCH_RADIUS * 1.15, STELE_RADIUS);
      const right = Math.floor((x + radius) / LIGHT_BUCKET_SIZE);
      const bottom = Math.floor((y + radius) / LIGHT_BUCKET_SIZE);
      for (let by = Math.floor((y - radius) / LIGHT_BUCKET_SIZE); by <= bottom; by++) {
        for (let bx = Math.floor((x - radius) / LIGHT_BUCKET_SIZE); bx <= right; bx++) {
          const bucket = this.lightBuckets.get(packTile(bx, by));
          if (!bucket) continue;
          for (const [object, light] of bucket) {
            if (light.room !== room || (!light.isTorch && !object.active && !object.activated)) continue;
            const dx = x - light.x, dy = y - light.y;
            if (dx * dx + dy * dy < light.radiusSquared) return true;
          }
        }
      }
      return false;
    }
  }

  Wilds.Buildings = { WALL_HEIGHT, FENCE_HEIGHT, ROOF_INTERIOR_ALPHA, TORCH_RADIUS, rule, height, miningTool, isBlocking, isDoor, isRoof, isFloor, isSeagrass, priority, key, connections, doorPose, rectangles, transparentRoofs, connectedRoofTiles, fixturesInTiles, RoomIndex };
})();
