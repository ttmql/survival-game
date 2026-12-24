/* Mobs, natural & dungeon spawning, room lighting, combat and projectiles. */
(function () {
  "use strict";

  const { CONFIG, TERRAIN } = Wilds;
  const { MOB_TYPES, MOB_DEATH_ANIMATION_MS, CAGE_LIVE_LIMIT, CULLING_SHOTS, CULLING_SECONDS } = Wilds._game;
  const NAILONG_FIRE_COOLDOWN = 6;
  const NAILONG_FIRE_DURATION = 1;
  const NAILONG_FIRE_SPREAD_DURATION = 0.6;
  const NAILONG_FIRE_RANGE_TILES = 7;
  const NAILONG_FIRE_TRIGGER_TILES = 10;
  const NAILONG_FIRE_START_HALF_WIDTH = 3;
  const NAILONG_FIRE_END_HALF_WIDTH = 14;
  const NAILONG_FIRE_DAMAGE = 15;
  const FACTION_ANIMAL_CAP = 15;
  const POND_FISH_CAP = 2;
  const FACTION_ANIMAL_CAPS = Object.freeze({ ocean: 30, meadow: 15, desert: 15 });
  const FACTION_ANIMAL_WEIGHTS = Object.freeze({
    ocean: Object.freeze([
      ["small_fish", 10], ["shark", 1], ["turtle", 1], ["crab", 1],
      ["pufferfish", 1], ["swordfish", 1], ["manta_ray", 1],
      ["glow_jellyfish", 1], ["anglerfish", 1],
    ]),
    lake: Object.freeze([
      ["small_fish", 10], ["shark", 1], ["turtle", 1], ["crab", 1],
      ["pufferfish", 1], ["swordfish", 1], ["anglerfish", 1],
    ]),
    meadow: Object.freeze([["sheep", 1], ["pig", 1], ["cow", 1], ["algorithm_chicken", 1], ["wolf", 1]]),
    desert: Object.freeze([["scorpion", 1], ["camel", 1], ["ostrich", 1], ["hyena", 1], ["rattlesnake", 0.25]]),
  });
  function buildFactionSpawnTable(densityEntries) {
    const rows = [];
    for (const [type, densityWeight] of densityEntries) {
      const pack = MOB_TYPES[type]?.pack;
      if (pack) {
        const [minPack, maxPack] = pack;
        const sizeCount = maxPack - minPack + 1;
        for (let count = minPack; count <= maxPack; count += 1) {
          rows.push(Object.freeze({
            type,
            count,
            spawnWeight: densityWeight / (sizeCount * count),
          }));
        }
      } else {
        rows.push(Object.freeze({ type, count: 1, spawnWeight: densityWeight }));
      }
    }
    return Object.freeze(rows);
  }
  const FACTION_SPAWN_TABLES = Object.freeze({
    ocean: buildFactionSpawnTable(FACTION_ANIMAL_WEIGHTS.ocean),
    lake: buildFactionSpawnTable(FACTION_ANIMAL_WEIGHTS.lake),
    meadow: buildFactionSpawnTable(FACTION_ANIMAL_WEIGHTS.meadow),
    desert: buildFactionSpawnTable(FACTION_ANIMAL_WEIGHTS.desert),
  });
  const OCEAN_DEEP_SOLO_WEIGHTS = Object.freeze(
    FACTION_ANIMAL_WEIGHTS.ocean.filter(([type]) => type !== "small_fish" && type !== "crab" && type !== "turtle")
  );
  const LAKE_DEEP_SOLO_WEIGHTS = Object.freeze(
    FACTION_ANIMAL_WEIGHTS.lake.filter(([type]) => type !== "small_fish" && type !== "crab" && type !== "turtle")
  );
  const FISH_PREDATORS = new Set(["shark", "swordfish", "anglerfish"]);
  const SWORDFISH_WINDUP_SECONDS = 0.45;
  const SWORDFISH_DASH_SECONDS = 0.34;
  const SWORDFISH_DASH_SPEED = 240;
  const SWORDFISH_DASH_COOLDOWN = 4;
  const PREDATOR_HUNT_TILES = 7;
  const SMALL_FISH_FEAR_TILES = 5;
  const PREDATOR_BITE_COOLDOWN_MS = 1100;
  const PREDATOR_HUNT_COOLDOWN_HOURS = 24;
  const SHORE_WANDER_MAX_TILES = 4;
  Wilds._game.POND_FISH_CAP = POND_FISH_CAP;
  Wilds._game.FACTION_ANIMAL_CAPS = FACTION_ANIMAL_CAPS;
  Wilds._game.FACTION_ANIMAL_WEIGHTS = FACTION_ANIMAL_WEIGHTS;
  Wilds._game.FACTION_SPAWN_TABLES = FACTION_SPAWN_TABLES;
  const MEADOW_SOLO_ANIMALS = ["sheep", "pig", "cow", "algorithm_chicken"];
  const DESERT_SOLO_WEIGHTS = Object.freeze(FACTION_ANIMAL_WEIGHTS.desert.filter(([type]) => type !== "hyena"));
  const LARGE_COLLISION_MOBS = new Set(["camel", "cow", "nailong", "desert_lord", "shark", "turtle", "manta_ray", "swordfish"]);
  const SMALL_COLLISION_MOBS = new Set(["algorithm_chicken", "small_fish", "crab", "pufferfish", "glow_jellyfish"]);
  const PLAYER_COLLISION_RADIUS = 5.5;
  const SAVAGE_DETECT_TILES = 4.5;
  const DOG_ATTACK_DAMAGE = 20;
  const DOG_ATTACK_COOLDOWN_MS = 900;
  const WOLF_SHEEP_COOLDOWN_MS = 1000;
  const PACK_COHESION_TILES = 3.2;
  const ENCLOSURE_WALL_TYPES = new Set(["wall", "desert_wall", "dungeon_wall", "wood_door", "desert_door"]);

  Object.assign(Wilds.Game.prototype, {
    applyDaylightDamage(dt) {
      if (dt <= 0 || this.world?.depth || this.weatherAt() === "storm") return;
      const now = performance.now();
      for (const mob of this.mobs) {
        if (!mob.monster || mob.dying || mob.portalFrozen || mob.type === "desert_lord" || mob.vaultId || this.closedRoomAtPosition(mob.x, mob.y)) continue;
        mob.health = Math.max(0, mob.health - 10 * dt * this.mobDamageMultiplier(mob));
        mob.hitFlashUntil = now + 120;
        if (mob.health <= 0) {
          this.beginMobDeath(mob, "sun");
        }
      }
    },

    spawnMob(type, tx, ty) {
      const definition = MOB_TYPES[type];
      if (!definition) return null;
      const mob = {
        id: ++this.mobSequence,
        type,
        name: definition.name,
        monster: definition.monster,
        aquatic: Boolean(definition.aquatic),
        amphibious: Boolean(definition.amphibious),
        provoked: false,
        maxHealth: definition.maxHealth,
        health: definition.maxHealth,
        speed: definition.speed,
        x: (tx + 0.5) * CONFIG.TILE_SIZE,
        y: (ty + 0.5) * CONFIG.TILE_SIZE,
        lastSafeX: (tx + 0.5) * CONFIG.TILE_SIZE,
        lastSafeY: (ty + 0.5) * CONFIG.TILE_SIZE,
        dirX: Math.random() * 2 - 1,
        dirY: Math.random() * 2 - 1,
        nextDecisionAt: 0,
        fleeUntil: 0,
        attackAt: 0,
        aggro: false,
        // Pig timers use game hours; spiders use simulation time for their leap.
        manureHoursRemaining: type === "pig" ? 12 + Math.random() * 12 : null,
        jumpCooldown: 0,
        jump: null,
        blinkCooldown: 0,
        blinkRetry: 0,
        blinkFlash: 0,
        laughCooldown: 0,
        laughTimer: 0,
        fireBreathCooldown: 0,
        fireBreath: null,
        oxygen: CONFIG.OXYGEN_MAX,
        maxOxygen: CONFIG.OXYGEN_MAX,
        deepWaterEscape: false,
        portalLandEscape: false,
        beached: false,
        portalFrozen: false,
        portalOwner: null,
        waterDeathRemaining: null,
        waterDeathSource: null,
        approachingPlayer: false,
        approachDecisionAt: 0,
        approachDetourUntil: 0,
        approachDetourSign: 0,
        hitFlashUntil: 0,
        dying: false,
        deathStartedAt: 0,
        deathDuration: MOB_DEATH_ANIMATION_MS,
        packId: null,
        plowed: false,
        cactusAvoid: null,
        cactusDetour: null,
        nextCactusAt: 0,
        nextMatAt: 0,
        shellUntil: 0,
        crabFleeUntil: 0,
        puffed: false,
        puffedUntil: 0,
        colorVariant: type === "small_fish" ? Math.floor(Math.random() * 5) : 0,
        swordDash: null,
        swordDashCooldown: 0,
        preyHuntCooldownHours: 0,
        preyHuntQuota: FISH_PREDATORS.has(type) ? (Math.random() < 0.5 ? 1 : 2) : 0,
        preyAttackedIds: [],
        rattleWarning: false,
        rattleHissCooldown: 0,
        rattleLeapCooldown: 0,
      };
      this.mobs.push(mob);
      return mob;
    },

    invalidateRooms() { this.roomTopologyDirty = true; },

    noteRoomFixtureChange(object, added) {
      const count = this.placedObjects.size;
      if (this.roomTopologyDirty || !this.roomIndex || this.roomObjectCount !== count + (added ? -1 : 1) ||
          Wilds.Buildings.isRoof(object) || Wilds.Buildings.isBlocking(object)) {
        this.invalidateRooms();
        return;
      }
      this.roomIndex.updateLightFixture(object, added);
      this.roomObjectCount = count;
    },

    getRoomIndex() {
      const count = this.placedObjects?.size || 0;
      if (!this.roomIndex || this.roomTopologyDirty || this.roomObjectCount !== count) {
        const objects = this.placedObjects ? [...this.placedObjects.values()] : [];
        this.roomIndex = new Wilds.Buildings.RoomIndex(objects, (tx, ty) => this.isGroundBlockedForCreature(tx, ty));
        this.roomObjectCount = count;
        this.roomTopologyDirty = false;
      }
      return this.roomIndex;
    },

    closedRoomAtPosition(x, y) {
      return this.getRoomIndex().at(Math.floor(x / CONFIG.TILE_SIZE), Math.floor(y / CONFIG.TILE_SIZE));
    },

    isOpenAirRainAt(x, y) {
      if (this.world?.depth) return false;
      const weather = this.weatherAt?.();
      if (weather !== "rain" && weather !== "storm") return false;
      return !this.closedRoomAtPosition(x, y);
    },

    canMonsterAggro(mob) {
      if (this.isCreative()) return false;
      return Boolean(this.closedRoomAtPosition(mob.x, mob.y)) === Boolean(this.closedRoomAtPosition(this.player.x, this.player.y));
    },

    isRoomInView(room) {
      const { x, y } = this.player;
      const halfWidth = (CONFIG.VIEW_WIDTH + CONFIG.TILE_SIZE) / 2;
      const halfHeight = (CONFIG.VIEW_HEIGHT + CONFIG.TILE_SIZE) / 2;
      const bounds = room.bounds;
      if (bounds && (bounds.left > x + halfWidth || bounds.right < x - halfWidth ||
          bounds.top > y + halfHeight || bounds.bottom < y - halfHeight)) return false;
      return (room.surfaceCells || room.cells).some(tile =>
        Math.abs((tile.tx + 0.5) * CONFIG.TILE_SIZE - x) <= halfWidth &&
        Math.abs((tile.ty + 0.5) * CONFIG.TILE_SIZE - y) <= halfHeight);
    },

    isInsideWalledEnclosure(tx, ty) {
      if (!this.placedObjects || this.placedObjects.size < 4 || !this.placedObjectTiles?.size) return false;
      const hasWallOrDoor = (x, y) => Boolean(this.objectsAt?.(x, y)?.some((o) => ENCLOSURE_WALL_TYPES.has(o.type)));
      if (hasWallOrDoor(tx, ty)) return true;
      const MAX_RAY = 24;
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const [dx, dy] of dirs) {
        let hit = false;
        for (let step = 1; step <= MAX_RAY; step += 1) {
          if (hasWallOrDoor(tx + dx * step, ty + dy * step)) {
            hit = true;
            break;
          }
        }
        if (!hit) return false;
      }
      const MAX_FLOOD = 256;
      const visited = new Set([this.tileKey(tx, ty)]);
      const queue = [[tx, ty]];
      let head = 0;
      while (head < queue.length) {
        const [cx, cy] = queue[head++];
        for (const [dx, dy] of dirs) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (hasWallOrDoor(nx, ny)) continue;
          const key = this.tileKey(nx, ny);
          if (visited.has(key)) continue;
          if (visited.size >= MAX_FLOOD) return false;
          visited.add(key);
          queue.push([nx, ny]);
        }
      }
      return true;
    },

    animalSpawnAllowed(tx, ty) {
      if (!this.world || this.world.depth) return false;
      const x = Math.floor(tx);
      const y = Math.floor(ty);
      if (this.world.entranceAt?.(x, y)) return false;
      if (this.objectsAt?.(x, y)?.length > 0) return false;
      if (this.farm?.get?.(this.tileKey(x, y))?.soil) return false;
      if (this.getRoomIndex().at(x, y)) return false;
      if (this.isTileInsideAnyDesertVault?.(x, y)) return false;
      if (this.isInsideWalledEnclosure(x, y)) return false;
      return true;
    },

    monsterSpawnAllowed(tx, ty, knownUnlit = false) {
      if (this.world?.depth && (this.world.terrainAt(tx, ty) !== TERRAIN.ROCK ||
          this.isMobInView({ x: (tx + 0.5) * CONFIG.TILE_SIZE, y: (ty + 0.5) * CONFIG.TILE_SIZE }))) return false;
      const vault = !this.world?.depth && this.findDesertVaultAt?.(tx, ty);
      if (vault && !this.instantiatedStructures?.has(vault.id)) return false;
      const x = (tx + 0.5) * CONFIG.TILE_SIZE, y = (ty + 0.5) * CONFIG.TILE_SIZE;
      const rooms = this.getRoomIndex();
      const room = rooms.at(tx, ty);
      const hour = this.clock.hours;
      if (room ? this.isRoomInView(room) : !this.world?.depth && this.weatherAt() !== "storm" && !(hour >= 20 || hour < 6)) return false;
      return knownUnlit || !this.isPositionLitBySource(x, y, rooms, room);
    },

    isPositionLit(x, y, ambient = this.clock.lighting.darkness < 0.35, portalLights) {
      const rooms = this.getRoomIndex();
      const room = rooms.at(Math.floor(x / CONFIG.TILE_SIZE), Math.floor(y / CONFIG.TILE_SIZE));
      return (!this.world?.depth && !room && ambient) || this.isPositionLitBySource(x, y, rooms, room, portalLights);
    },

    isPositionLitBySource(x, y, rooms = this.getRoomIndex(),
      room = rooms.at(Math.floor(x / CONFIG.TILE_SIZE), Math.floor(y / CONFIG.TILE_SIZE)), portalLights) {
      if (this.portalEffects?.length) {
        const lights = portalLights ?? Wilds.portalLightSources(this.portalEffects);
        if (lights.some(light => Math.hypot(x - light.x, y - light.y) < light.radius &&
          rooms.at(Math.floor(light.x / CONFIG.TILE_SIZE), Math.floor(light.y / CONFIG.TILE_SIZE)) === room)) return true;
      }
      const S = CONFIG.TILE_SIZE;
      if (!this.awayFarm && this.hasLantern() && Math.hypot(x - this.player.x, y - this.player.y) < 6 * S &&
         rooms.at(this.player.tileX, this.player.tileY) === room) return true;
      if (this.world?.lava && !room) {
        for (const l of this.world.lava.values()) if ((x - l.x) ** 2 + (y - l.y) ** 2 < l.radius ** 2) return true;
      }
      if (!room && typeof this.world?.lavaLightsNear === "function") {
        for (const l of this.world.lavaLightsNear(x, y, 220, 220)) {
          if ((x - l.x) ** 2 + (y - l.y) ** 2 < l.radius ** 2) return true;
        }
      }
      if (!room && this.world?.lights?.length) {
        for (const l of this.world.lights) {
          if ((x - l.x) ** 2 + (y - l.y) ** 2 < (l.radius || 160) ** 2) return true;
        }
      }
      return rooms.hasStaticLightAt(x, y, room);
    },

    findMobSpawnTile(monster) {
      if (!monster && this.world?.depth) return null;
      const px = this.player.tileX;
      const py = this.player.tileY;
      if (monster) {
        // Sample the same ordered pool without copying every room's floor tiles.
        let cellCount = 0;
        const ranges = [];
        for (const room of this.getRoomIndex().closedRooms) {
          if (!room.cells.length || this.isRoomInView(room)) continue;
          cellCount += room.cells.length;
          ranges.push({ cells: room.cells, end: cellCount });
        }
        for (let attempt = 0; attempt < Math.min(80, cellCount * 2); attempt++) {
          const offset = Math.floor(Math.random() * cellCount);
          let left = 0, right = ranges.length - 1;
          while (left < right) {
            const middle = Math.floor((left + right) / 2);
            if (offset < ranges[middle].end) right = middle;
            else left = middle + 1;
          }
          const { cells, end } = ranges[left];
          const tile = cells[offset + cells.length - end];
          const x = (tile.tx + 0.5) * CONFIG.TILE_SIZE, y = (tile.ty + 0.5) * CONFIG.TILE_SIZE;
          if (!this.isWithinMobRange(x, y)) continue;
          if (this.monsterSpawnAllowed(tile.tx, tile.ty) && this.mobCanOccupy(x, y) &&
              !this.mobs.some(m => !m.dying && Math.hypot(m.x - x, m.y - y) < CONFIG.TILE_SIZE)) return tile;
        }
      }
      for (let attempt = 0; attempt < 40; attempt += 1) {
        const angle = Math.random() * Math.PI * 2;
        const distance = 13 + Math.random() * (CONFIG.MOB_ACTIVE_RADIUS - 13);
        const tx = px + Math.round(Math.cos(angle) * distance);
        const ty = py + Math.round(Math.sin(angle) * distance);
        if (!this.isWithinMobRange((tx + 0.5) * CONFIG.TILE_SIZE, (ty + 0.5) * CONFIG.TILE_SIZE)) continue;
        if (Math.abs(tx - px) <= 12 && Math.abs(ty - py) <= 7.5) continue;
        if (monster ? !this.monsterSpawnAllowed(tx, ty) : !this.animalSpawnAllowed(tx, ty)) continue;
        if (this.world.terrainAt(tx, ty) === TERRAIN.OCEAN && (this.world.waterDepthAt?.(tx, ty) === 1 || !this.hasWaterSupport(tx, ty))) continue;
        if (this.isGroundBlockedForCreature(tx, ty)) continue;
        if (!this.mobCanOccupy((tx + 0.5) * CONFIG.TILE_SIZE, (ty + 0.5) * CONFIG.TILE_SIZE)) continue;
        const steps = Math.max(2, Math.ceil(distance * 2));
        let blocked = false;
        for (let i = 1; i < steps; i += 1) {
          const t = i / steps;
          const pathX = Math.floor(px + 0.5 + (tx - px) * t);
          const pathY = Math.floor(py + 0.5 + (ty - py) * t);
          if (this.world.terrainAt(pathX, pathY) === TERRAIN.OCEAN && !this.hasWaterSupport(pathX, pathY)) {
            blocked = true;
            break;
          }
        }
        if (!blocked) return { tx, ty };
      }
      return null;
    },

    mobDensityScale() {
      return this.isHardcore?.() ? 2 : 1;
    },

    isPlayerDisguisedAsCreature() {
      return Boolean(
        this.playerDisguise &&
        this.playerDisguise !== "player" &&
        MOB_TYPES[this.playerDisguise] &&
        this.passiveSlot?.("illusion")
      );
    },

    isDisguisedFromMob(mob, distance = Infinity) {
      if (!mob || !this.isPlayerDisguisedAsCreature()) return false;
      if (mob.provoked || mob.tamed || mob.type === "desert_lord") return false;
      if (mob.type === "savage_archer" && distance <= SAVAGE_DETECT_TILES * CONFIG.TILE_SIZE) return false;
      return true;
    },

    mobFaction(mob) {
      if (!mob || mob.monster || mob.tamed || mob.dying || mob.vaultId || mob.type === "desert_lord") return null;
      return MOB_TYPES[mob.type]?.faction || null;
    },

    countFactionAnimals() {
      const counts = { meadow: 0, desert: 0, ocean: 0 };
      for (const mob of this.mobs) {
        const faction = this.mobFaction(mob);
        if (faction && counts[faction] != null) counts[faction] += 1;
      }
      return counts;
    },

    waterBodyMatchesGroup(body, bodyGroup) {
      if (!bodyGroup) return true;
      if (bodyGroup === "pond") return body === "pond";
      if (bodyGroup === "lake") return body === "lake";
      if (bodyGroup === "oceanOrRiver") return body === "ocean" || body === "river";
      return body === bodyGroup;
    },

    nearestOceanBodyAt(tx, ty, maxR = 3) {
      let bestDist = Infinity;
      let bestBody = null;
      for (let oy = -maxR; oy <= maxR; oy += 1) {
        for (let ox = -maxR; ox <= maxR; ox += 1) {
          if (this.world.terrainAt(tx + ox, ty + oy) !== TERRAIN.OCEAN) continue;
          const d = Math.hypot(ox, oy);
          if (d < bestDist) {
            bestDist = d;
            bestBody = this.world.waterBodyAt?.(tx + ox, ty + oy) || "ocean";
          }
        }
      }
      return bestDist <= maxR ? bestBody : null;
    },

    countPondFish(pondId) {
      if (!pondId) return 0;
      const S = CONFIG.TILE_SIZE;
      let count = 0;
      for (const mob of this.mobs) {
        if (!mob || mob.dying || mob.monster || mob.tamed) continue;
        if (mob.spawnPondId === pondId) {
          count += 1;
          continue;
        }
        const tx = Math.floor(mob.x / S);
        const ty = Math.floor(mob.y / S);
        if (this.world.pondIdAt?.(tx, ty) === pondId) count += 1;
      }
      return count;
    },

    findFactionSpawnTile(faction, options = null) {
      if (this.world?.depth) return null;
      const S = CONFIG.TILE_SIZE;
      const px = this.player.tileX;
      const py = this.player.tileY;
      const bodyGroup = options?.bodyGroup || null;
      for (let attempt = 0; attempt < 48; attempt += 1) {
        const angle = Math.random() * Math.PI * 2;
        const distance = 13 + Math.random() * (CONFIG.MOB_ACTIVE_RADIUS - 13);
        const tx = px + Math.round(Math.cos(angle) * distance);
        const ty = py + Math.round(Math.sin(angle) * distance);
        const wx = (tx + 0.5) * S, wy = (ty + 0.5) * S;
        if (!this.isWithinMobRange(wx, wy)) continue;
        if (Math.abs(wx - this.player.x) <= CONFIG.VIEW_WIDTH / 2 && Math.abs(wy - this.player.y) <= CONFIG.VIEW_HEIGHT / 2) continue;
        if (!this.animalSpawnAllowed(tx, ty)) continue;
        const terrain = this.world.terrainAt(tx, ty);
        if (faction === "ocean") {
          const mode = options?.mode || (options?.shallowOnly ? "shallow" : "deep");
          const depth = this.world.waterDepthAt?.(tx, ty) ?? 2;
          if (mode === "shoreLand") {
            if (terrain === TERRAIN.OCEAN || terrain === TERRAIN.LAVA || terrain === TERRAIN.BEDROCK) continue;
            if (this.isGroundBlockedForCreature(tx, ty)) continue;
            const nearBody = this.nearestOceanBodyAt(tx, ty, 3);
            if (!nearBody || !this.waterBodyMatchesGroup(nearBody, bodyGroup)) continue;
            if (this.mobCanOccupy(wx, wy, { aquatic: true, amphibious: true, type: "crab" })) return { tx, ty };
            continue;
          }
          if (terrain !== TERRAIN.OCEAN || this.hasWaterSupport(tx, ty)) continue;
          const body = this.world.waterBodyAt?.(tx, ty) || "ocean";
          if (!this.waterBodyMatchesGroup(body, bodyGroup)) continue;
          if (mode === "shallow") {
            if (depth !== 1) continue;
            if (this.mobCanOccupy(wx, wy, { aquatic: true, amphibious: true, type: "turtle" })) return { tx, ty };
            continue;
          }
          if (mode === "anyOcean") {
            const testMob = body === "pond" ? { aquatic: true, type: "small_fish" } : { aquatic: true, type: "pufferfish" };
            if (this.mobCanOccupy(wx, wy, testMob)) return { tx, ty };
            continue;
          }
          if (depth !== 2) continue;
          if (this.mobCanOccupy(wx, wy, { aquatic: true })) return { tx, ty };
          continue;
        }
        if (faction === "meadow" && terrain !== TERRAIN.GRASS && terrain !== TERRAIN.ROCK) continue;
        if (faction === "desert" && terrain !== TERRAIN.DESERT) continue;
        if (this.isGroundBlockedForCreature(tx, ty)) continue;
        if (!this.mobCanOccupy(wx, wy)) continue;
        return { tx, ty };
      }
      return null;
    },

    rollWeightedAnimal(entries) {
      let total = 0;
      for (const [, weight] of entries) total += weight;
      let roll = Math.random() * total;
      for (const [type, weight] of entries) {
        roll -= weight;
        if (roll < 0) return type;
      }
      return entries[entries.length - 1][0];
    },

    rollFactionSpawn(faction) {
      const table = FACTION_SPAWN_TABLES[faction];
      let total = 0;
      for (const entry of table) total += entry.spawnWeight;
      let roll = Math.random() * total;
      for (const entry of table) {
        roll -= entry.spawnWeight;
        if (roll < 0) return entry;
      }
      return table[table.length - 1];
    },

    rollOceanAnimalType() {
      return this.rollFactionSpawn("ocean").type;
    },

    rollMeadowAnimalType() {
      return this.rollFactionSpawn("meadow").type;
    },

    rollDesertAnimalType() {
      return this.rollFactionSpawn("desert").type;
    },

    spawnPackMobs(type, anchorTx, anchorTy, count, options = null) {
      const def = MOB_TYPES[type];
      if (!def || count <= 0) return [];
      const minPack = def.pack?.[0] || 2;
      const isOcean = def.faction === "ocean";
      const bodyGroup = options?.bodyGroup || null;
      const radius = isOcean ? 3 : 2;
      const candidates = [];
      for (let oy = -radius; oy <= radius; oy += 1) {
        for (let ox = -radius; ox <= radius; ox += 1) {
          candidates.push([ox, oy]);
        }
      }
      candidates.sort((a, b) => (a[0] * a[0] + a[1] * a[1]) - (b[0] * b[0] + b[1] * b[1]));
      const validTiles = [];
      for (const [ox, oy] of candidates) {
        const tx = anchorTx + ox, ty = anchorTy + oy;
        const terrain = this.world.terrainAt(tx, ty);
        if (def.faction === "meadow" && terrain !== TERRAIN.GRASS && terrain !== TERRAIN.ROCK) continue;
        if (def.faction === "desert" && terrain !== TERRAIN.DESERT) continue;
        if (isOcean) {
          const depth = this.world.waterDepthAt?.(tx, ty) ?? 2;
          if (terrain !== TERRAIN.OCEAN || depth !== 2 || this.hasWaterSupport(tx, ty)) continue;
          const body = this.world.waterBodyAt?.(tx, ty) || "ocean";
          if (!this.waterBodyMatchesGroup(body, bodyGroup)) continue;
        }
        const wx = (tx + 0.5) * CONFIG.TILE_SIZE, wy = (ty + 0.5) * CONFIG.TILE_SIZE;
        if (!this.isWithinMobRange(wx, wy)) continue;
        if (!this.animalSpawnAllowed(tx, ty)) continue;
        if (!this.mobCanOccupy(wx, wy, isOcean ? { aquatic: true, type } : null)) continue;
        validTiles.push({ tx, ty });
      }
      if (validTiles.length < minPack) return [];
      const targetCount = Math.min(count, validTiles.length);
      const packId = `${type}_${this.packSequence = (this.packSequence || 0) + 1}`;
      const spawned = [];
      for (let i = 0; i < targetCount; i += 1) {
        const tile = validTiles[i];
        const mob = this.spawnMob(type, tile.tx, tile.ty);
        if (mob) {
          mob.packId = packId;
          spawned.push(mob);
        }
      }
      return spawned;
    },

    spawnAquaticPopulation() {
      const counts = this.countFactionAnimals();
      const cap = FACTION_ANIMAL_CAPS.ocean;
      if (counts.ocean >= cap || Math.random() > 0.65) return;
      const remaining = cap - counts.ocean;

      // Pick an aquatic anchor first so spawn table & per-pond cap follow the actual water body.
      const anchor = this.findFactionSpawnTile("ocean", { mode: "anyOcean" });
      if (!anchor) return;
      const body = this.world.waterBodyAt?.(anchor.tx, anchor.ty) || "ocean";

      // Small pond: small_fish only, capped at 2 per individual pond.
      if (body === "pond") {
        const pondId = this.world.pondIdAt?.(anchor.tx, anchor.ty) || `pond_tile:${anchor.tx},${anchor.ty}`;
        if (this.countPondFish(pondId) >= POND_FISH_CAP) return;
        const fish = this.spawnMob("small_fish", anchor.tx, anchor.ty);
        if (fish) fish.spawnPondId = pondId;
        return;
      }

      const isLake = body === "lake";
      const bodyGroup = isLake ? "lake" : "oceanOrRiver";
      const tableKey = isLake ? "lake" : "ocean";
      const soloWeights = isLake ? LAKE_DEEP_SOLO_WEIGHTS : OCEAN_DEEP_SOLO_WEIGHTS;
      const pick = this.rollFactionSpawn(tableKey);

      if (pick.type === "small_fish") {
        const deepSpot = this.findFactionSpawnTile("ocean", { mode: "deep", bodyGroup });
        if (!deepSpot) return;
        if (remaining >= 5) {
          const packSize = Math.min(remaining, pick.count);
          const pack = this.spawnPackMobs("small_fish", deepSpot.tx, deepSpot.ty, packSize, { bodyGroup });
          if (pack.length) return;
        }
        const fallback = this.rollWeightedAnimal(soloWeights);
        this.spawnMob(fallback, deepSpot.tx, deepSpot.ty);
        return;
      }
      if (pick.type === "turtle") {
        const shallowSpot = this.findFactionSpawnTile("ocean", { mode: "shallow", bodyGroup });
        if (shallowSpot) { this.spawnMob("turtle", shallowSpot.tx, shallowSpot.ty); return; }
        const deepSpot = this.findFactionSpawnTile("ocean", { mode: "deep", bodyGroup });
        if (deepSpot) this.spawnMob(this.rollWeightedAnimal(soloWeights), deepSpot.tx, deepSpot.ty);
        return;
      }
      if (pick.type === "crab") {
        const shoreSpot = this.findFactionSpawnTile("ocean", { mode: "shoreLand", bodyGroup });
        if (shoreSpot) { this.spawnMob("crab", shoreSpot.tx, shoreSpot.ty); return; }
        const deepSpot = this.findFactionSpawnTile("ocean", { mode: "deep", bodyGroup });
        if (deepSpot) this.spawnMob(this.rollWeightedAnimal(soloWeights), deepSpot.tx, deepSpot.ty);
        return;
      }
      if (pick.type === "pufferfish" || pick.type === "manta_ray") {
        const spot = this.findFactionSpawnTile("ocean", { mode: "anyOcean", bodyGroup });
        if (spot) this.spawnMob(pick.type, spot.tx, spot.ty);
        return;
      }
      const deepSpot = this.findFactionSpawnTile("ocean", { mode: "deep", bodyGroup });
      if (deepSpot) this.spawnMob(pick.type, deepSpot.tx, deepSpot.ty);
    },

    updateCage(dt) {
      const room = this.world?.dungeon;
      if (!room?.inside.has(this.tileKey(this.player.tileX, this.player.tileY))) return;
      this.audio?.field?.firstDungeon(room);
      const cage = room.cage;
      if (!cage || this.placedObjects.get(cage.storageKey) !== cage) return;
      // Count the whole map, including monsters that have wandered out of the room.
      // Death and distance cleanup release slots without a separate counter.
      const cageLimit = CAGE_LIVE_LIMIT * this.mobDensityScale();
      let alive = 0;
      for (const mob of this.mobs) {
        if (mob.fromCage === cage.id && !mob.dying && mob.health > 0) alive++;
        if (alive >= cageLimit) return;
      }
      room.timer -= dt;
      if (room.timer > 1e-8) return;
      const cells = [];
      for (let i = -3; i <= 3; i++) for (let j = 2; j <= 6; j++) {
        const [a, b] = room.tile(i, j);
        const px = (a + 0.5) * CONFIG.TILE_SIZE, py = (b + 0.5) * CONFIG.TILE_SIZE;
        if (this.mobCanOccupy(px, py) && Math.hypot(px - this.player.x, py - this.player.y) > 15 &&
          !this.mobs.some(m => !m.dying && Math.hypot(px - m.x, py - m.y) < 15)) cells.push([a, b]);
      }
      room.timer = 3;
      if (!cells.length) return;
      const mob = this.spawnNaturalMonster(this.rollMonsterType(), ...cells[Math.floor(Math.random() * cells.length)]);
      if (mob) {
        mob.fromCage = cage.id;
        this.audio?.cue?.("cageSpawn", cage);
      }
    },

    updateSpawner(dt) {
      if (this.world?.noMonsters) return;
      this.updateCage(dt);
      if (this.world?.depth && !this.isHardcore?.() && this.world.quietUntil > this.clock.day * 24 + this.clock.hours) return;
      this.mobSpawnTimer -= dt;
      if (this.mobSpawnTimer > 0) return;
      const scale = this.mobDensityScale();
      this.mobSpawnTimer = 0.8 / scale;
      if (!this.world?.depth && this.animalTarget !== 0) {
        const counts = this.countFactionAnimals();
        if (counts.ocean < FACTION_ANIMAL_CAPS.ocean) this.spawnAquaticPopulation();
        if (counts.meadow < FACTION_ANIMAL_CAPS.meadow && Math.random() < 0.85) {
          const spot = this.findFactionSpawnTile("meadow");
          if (spot) {
            const remaining = FACTION_ANIMAL_CAPS.meadow - counts.meadow;
            const pick = this.rollFactionSpawn("meadow");
            if (pick.type === "wolf" && remaining >= 2) {
              const packSize = Math.min(remaining, pick.count);
              const pack = this.spawnPackMobs("wolf", spot.tx, spot.ty, packSize);
              if (!pack.length) {
                const type = MEADOW_SOLO_ANIMALS[Math.floor(Math.random() * MEADOW_SOLO_ANIMALS.length)];
                this.spawnMob(type, spot.tx, spot.ty);
              }
            } else {
              const type = pick.type === "wolf"
                ? MEADOW_SOLO_ANIMALS[Math.floor(Math.random() * MEADOW_SOLO_ANIMALS.length)]
                : pick.type;
              this.spawnMob(type, spot.tx, spot.ty);
            }
          }
        }
        if (counts.desert < FACTION_ANIMAL_CAPS.desert && Math.random() < 0.85) {
          const spot = this.findFactionSpawnTile("desert");
          if (spot) {
            const remaining = FACTION_ANIMAL_CAPS.desert - counts.desert;
            const pick = this.rollFactionSpawn("desert");
            if (pick.type === "hyena" && remaining >= 3) {
              const packSize = Math.min(remaining, pick.count);
              const pack = this.spawnPackMobs("hyena", spot.tx, spot.ty, packSize);
              if (!pack.length) {
                const type = this.rollWeightedAnimal(DESERT_SOLO_WEIGHTS);
                this.spawnMob(type, spot.tx, spot.ty);
              }
            } else {
              const type = pick.type === "hyena"
                ? this.rollWeightedAnimal(DESERT_SOLO_WEIGHTS)
                : pick.type;
              this.spawnMob(type, spot.tx, spot.ty);
            }
          }
        }
      }

      let visibleMonsters = 0;
      let totalMonsters = 0;
      for (const mob of this.mobs) {
        if (mob.tamed || mob.vaultId || mob.type === "desert_lord") continue;
        if (mob.monster && !mob.fromCage) {
          totalMonsters += 1;
          if (this.isMobInView(mob)) visibleMonsters += 1;
        }
      }

      const monsterTarget = this.isHardcore?.() ? 6 : this.monsterTarget;
      const caveMonsterCap = this.isHardcore?.() ? 15 : 2;
      const monsterVisibleTarget = this.world?.depth ? Math.max(monsterTarget, caveMonsterCap) : monsterTarget;

      if (
        visibleMonsters < monsterVisibleTarget &&
        totalMonsters < (this.world?.depth ? caveMonsterCap : monsterTarget * 2) &&
        Math.random() < 0.8
      ) {
        const spot = this.findMobSpawnTile(true);
        if (spot) {
          const x = (spot.tx + 0.5) * CONFIG.TILE_SIZE;
          const y = (spot.ty + 0.5) * CONFIG.TILE_SIZE;
          const isDesertSpot = this.world.terrainAt(spot.tx, spot.ty) === TERRAIN.DESERT || this.world?.theme === "desert";
          const type = this.rollMonsterType({ allowEnderman: !this.isOpenAirRainAt(x, y), allowCreeper: isDesertSpot });
          this.spawnNaturalMonster(type, spot.tx, spot.ty);
        }
      }
    },

    rollMonsterType(options = {}) {
      const night = this.lucianNightKey();
      const available = !this.lucianSpawnNights?.has(night) && !(night === 1 && !this.firstNightLucianSpawned);
      const allowEnderman = options?.allowEnderman !== false;
      const allowCreeper = Boolean(options?.allowCreeper);
      const total = 27 + (allowEnderman ? 4 : 0) + (allowCreeper ? 6 : 0) + (available ? 1 : 0);
      let roll = Math.random() * total;
      if (roll < 10) return "zombie";
      roll -= 10;
      if (roll < 8) return "savage_archer";
      roll -= 8;
      if (roll < 5) return "spider";
      roll -= 5;
      if (roll < 4) return "nailong";
      roll -= 4;
      if (allowEnderman) {
        if (roll < 4) return "enderman";
        roll -= 4;
      }
      if (allowCreeper) {
        if (roll < 6) return "creeper";
        roll -= 6;
      }
      if (available) return "dark_lucian";
      return "zombie";
    },

    lucianNightKey() {
      // Midnight belongs to the same night; the next allowance starts at dawn.
      return this.clock.day - (this.clock.hours < 6 ? 1 : 0);
    },

    spawnNaturalMonster(type, tx, ty) {
      if (type === "enderman" && this.isOpenAirRainAt((tx + 0.5) * CONFIG.TILE_SIZE, (ty + 0.5) * CONFIG.TILE_SIZE)) return null;
      const night = this.lucianNightKey();
      if (type === "dark_lucian" && this.lucianSpawnNights?.has(night)) return null;
      const mob = this.spawnMob(type, tx, ty);
      if (mob && type === "dark_lucian") (this.lucianSpawnNights ||= new Set()).add(night);
      return mob;
    },

    isWithinMobRange(x, y) {
      return Math.hypot(x - this.player.x, y - this.player.y) <= CONFIG.MOB_ACTIVE_RADIUS * CONFIG.TILE_SIZE;
    },

    isMobInView(mob) {
      return (
        Math.abs(mob.x - this.player.x) <= CONFIG.VIEW_WIDTH / 2 &&
        Math.abs(mob.y - this.player.y) <= CONFIG.VIEW_HEIGHT / 2
      );
    },

    findNearestUnblockedPosition(x, y, canOccupy) {
      const centerX = Math.floor(x / CONFIG.TILE_SIZE);
      const centerY = Math.floor(y / CONFIG.TILE_SIZE);
      for (let radius = 0; radius <= 16; radius += 1) {
        for (let dy = -radius; dy <= radius; dy += 1) {
          for (let dx = -radius; dx <= radius; dx += 1) {
            if (radius > 0 && Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
            const candidateX = (centerX + dx + 0.5) * CONFIG.TILE_SIZE;
            const candidateY = (centerY + dy + 0.5) * CONFIG.TILE_SIZE;
            if (canOccupy(candidateX, candidateY)) {
              return { x: candidateX, y: candidateY };
            }
          }
        }
      }
      return { x, y };
    },

    creaturePathClear(x1, y1, x2, y2, canOccupy) {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const distance = Math.hypot(dx, dy);
      const steps = Math.max(1, Math.ceil(distance / 1));
      for (let step = 0; step <= steps; step += 1) {
        const t = step / steps;
        if (!canOccupy(x1 + dx * t, y1 + dy * t)) return false;
      }
      return true;
    },

    // Walking and jumping must end on a legal tile with a clear path from
    // the last safe position. Intentional teleports validate their landing
    // and replace that safe position atomically before this check.
    enforceGroundObstacleInvariant() {
      const player = this.player;
      const playerLastSafe = this.lastPlayerSafe;
      let playerCurrentValid = player.canOccupy(player.x, player.y);
      const playerMoved = playerLastSafe && (player.x !== playerLastSafe.x || player.y !== playerLastSafe.y);
      if (!player.portalFrozen && (!playerCurrentValid || (playerMoved && !this.creaturePathClear(
        playerLastSafe.x, playerLastSafe.y, player.x, player.y, (x, y) => player.canOccupy(x, y)
      )))) {
        const safe = playerLastSafe && player.canOccupy(playerLastSafe.x, playerLastSafe.y)
          ? playerLastSafe
          : this.findNearestUnblockedPosition(
            player.x,
            player.y,
            (x, y) => player.canOccupy(x, y)
          );
        player.x = safe.x;
        player.y = safe.y;
        playerCurrentValid = player.canOccupy(safe.x, safe.y);
      }
      if (playerCurrentValid && (!playerLastSafe || player.x !== playerLastSafe.x || player.y !== playerLastSafe.y)) {
        this.lastPlayerSafe = { x: player.x, y: player.y };
      }

      for (const mob of this.mobs) {
        if (mob.portalFrozen) continue;
        let currentValid = this.mobCanOccupy(mob.x, mob.y, mob);
        const moved = mob.x !== mob.lastSafeX || mob.y !== mob.lastSafeY;
        if (currentValid && !moved) continue;
        const lastSafeValid = moved && Number.isFinite(mob.lastSafeX) && Number.isFinite(mob.lastSafeY) &&
          this.mobCanOccupy(mob.lastSafeX, mob.lastSafeY, mob);
        const pathClear = !lastSafeValid || (currentValid && this.creaturePathClear(
          mob.lastSafeX, mob.lastSafeY, mob.x, mob.y, (x, y) => this.mobCanOccupy(x, y, mob)
        ));
        if (!currentValid || !pathClear) {
          const safe = lastSafeValid
            ? { x: mob.lastSafeX, y: mob.lastSafeY }
            : this.findNearestUnblockedPosition(
              mob.x,
              mob.y,
              (x, y) => this.mobCanOccupy(x, y, mob)
            );
          mob.x = safe.x;
          mob.y = safe.y;
          currentValid = lastSafeValid || this.mobCanOccupy(safe.x, safe.y, mob);
        }
        if (currentValid) {
          mob.lastSafeX = mob.x;
          mob.lastSafeY = mob.y;
        }
      }
    },

    /**
     * Creature collision footprint. Land creatures cannot occupy ocean or
     * any blocked tile; this small box (not just the centre point) prevents
     * half-body overlap into trees/objects.
     */
    mobCanOccupy(x, y, mob = null) {
      if (this.groundAreaBlocked(x - 5, y - 5, x + 5, y + 6)) return false;
      // Once exposed, water is traversable during the fatal countdown. Normal
      // endermen still avoid it, but collision repair must not eject an arrival.
      const waterExposedEnderman = mob?.type === "enderman" && mob.waterDeathRemaining != null;
      const hardcoreAquaticLand = Boolean(
        this.isHardcore?.() &&
        mob?.aquatic &&
        (mob.aggro || mob.beached || (Number.isFinite(mob.x) && Number.isFinite(mob.y) && (
          this.world.terrainAt(Math.floor(mob.x / CONFIG.TILE_SIZE), Math.floor(mob.y / CONFIG.TILE_SIZE)) !== TERRAIN.OCEAN ||
          (this.world.waterDepthAt?.(Math.floor(mob.x / CONFIG.TILE_SIZE), Math.floor(mob.y / CONFIG.TILE_SIZE)) ?? 2) !== 2
        )))
      );
      const isAmphibious = Boolean(mob?.amphibious || mob?.type === "turtle" || mob?.type === "crab");
      const isShallowAndDeep = Boolean(MOB_TYPES[mob?.type]?.shallowAndDeep);
      const halfWidth = 5;
      const minTileX = Math.floor((x - halfWidth) / CONFIG.TILE_SIZE);
      const maxTileX = Math.floor((x + halfWidth) / CONFIG.TILE_SIZE);
      const minTileY = Math.floor((y - 5) / CONFIG.TILE_SIZE);
      const maxTileY = Math.floor((y + 6) / CONFIG.TILE_SIZE);
      for (let ty = minTileY; ty <= maxTileY; ty += 1) {
        for (let tx = minTileX; tx <= maxTileX; tx += 1) {
          if (this.world.terrainAt(tx, ty) === TERRAIN.LAVA &&
            (!mob || Math.floor(mob.x / CONFIG.TILE_SIZE) !== tx || Math.floor(mob.y / CONFIG.TILE_SIZE) !== ty)) return false;
          if (isAmphibious) continue;
          const water = this.world.terrainAt(tx, ty) === TERRAIN.OCEAN;
          // Endermen fear both shallow and deep water, including supported water tiles.
          if (mob?.type === "enderman" && water && !waterExposedEnderman) return false;
          const depth = water ? (this.world.waterDepthAt?.(tx, ty) ?? 2) : 0;
          const pondSmallFish = water && mob?.type === "small_fish" && this.world.waterBodyAt?.(tx, ty) === "pond";
          if (mob?.aquatic
            ? !mob.portalLandEscape && !hardcoreAquaticLand && ((isShallowAndDeep || pondSmallFish) ? (depth === 0 || this.hasWaterSupport(tx, ty)) : (depth !== 2 || this.hasWaterSupport(tx, ty)))
            : depth === 2 && !this.hasWaterSupport(tx, ty) && !mob?.deepWaterEscape && !waterExposedEnderman) return false;
        }
      }
      return true;
    },

    stepBlockedByCactusAvoidance(x, y, mob, avoidCactus) {
      if (!avoidCactus) return false;
      if (Math.hypot(x - mob.x, y - mob.y) < 1e-5) return false;
      const hit = this.findTouchingCactusTile?.(x, y, 5, -5, 6);
      if (!hit) return false;
      const currentHit = this.findTouchingCactusTile?.(mob.x, mob.y, 5, -5, 6);
      if (!currentHit) return true;
      return Math.hypot(x - hit.x, y - hit.y) <= Math.hypot(mob.x - hit.x, mob.y - hit.y) + 1e-4;
    },

    stepCactusDetour(mob, dx, dy, distance, now, dt) {
      const d = mob.cactusDetour;
      if (!d || now >= d.until || !mob.aggro || distance <= CONFIG.TILE_SIZE * 1.15) {
        mob.cactusDetour = null;
        return false;
      }
      const S = CONFIG.TILE_SIZE;
      if ((mob.x - d.cx) * (-d.awayX) + (mob.y - d.cy) * (-d.awayY) > S * 0.7) {
        mob.cactusDetour = null;
        return false;
      }
      this.clearHardcoreApproach(mob);
      if (now < d.pushUntil) {
        const moved = this.moveMob(mob, d.awayX * 0.55 + d.tanX, d.awayY * 0.55 + d.tanY, dt, { avoidCactus: true });
        if (!moved) {
          d.tanX = -d.tanX;
          d.tanY = -d.tanY;
          this.moveMob(mob, d.awayX * 0.55 + d.tanX, d.awayY * 0.55 + d.tanY, dt, { avoidCactus: true });
        }
        return true;
      }
      const sideOffset = (mob.x - d.cx) * d.tanX + (mob.y - d.cy) * d.tanY;
      const len = distance || 1;
      const px = dx / len;
      const py = dy / len;
      const vx = sideOffset < S * 0.95 ? d.tanX * 0.95 + px * 0.35 : px * 0.85 + d.tanX * 0.25;
      const vy = sideOffset < S * 0.95 ? d.tanY * 0.95 + py * 0.35 : py * 0.85 + d.tanY * 0.25;
      const moved = this.moveMob(mob, vx, vy, dt, { avoidCactus: true });
      if (!moved) {
        d.tanX = -d.tanX;
        d.tanY = -d.tanY;
        const fx = sideOffset < S * 0.95 ? d.tanX * 0.95 + px * 0.35 : px * 0.85 + d.tanX * 0.25;
        const fy = sideOffset < S * 0.95 ? d.tanY * 0.95 + py * 0.35 : py * 0.85 + d.tanY * 0.25;
        this.moveMob(mob, fx, fy, dt, { avoidCactus: true });
      }
      return true;
    },

    mobCollisionRadius(mob) {
      if (!mob) return 6;
      if (LARGE_COLLISION_MOBS.has(mob.type)) return 7.5;
      if (SMALL_COLLISION_MOBS.has(mob.type)) return 4.5;
      return 6;
    },

    playerCollisionRadius() {
      const mount = this.getMountedMob?.();
      return mount ? Math.max(PLAYER_COLLISION_RADIUS, this.mobCollisionRadius(mount)) : PLAYER_COLLISION_RADIUS;
    },

    playerParticipatesInMobCollision() {
      return Boolean(this.player && !this.isDead && !this.player.portalFrozen && !this.hammerCharge && !this.player.revival);
    },

    mobParticipatesInCollision(mob) {
      return Boolean(mob && !mob.dying && !mob.portalFrozen && !mob.jump && !mob.charging && mob.id !== this.mountedCamelId);
    },

    stepBlockedByPlayerMobCollision(x, y) {
      if (!this.playerParticipatesInMobCollision() || !Array.isArray(this.mobs)) return false;
      const rP = this.playerCollisionRadius();
      for (const mob of this.mobs) {
        if (!this.mobParticipatesInCollision(mob)) continue;
        const minDist = rP + this.mobCollisionRadius(mob);
        const curDist = Math.hypot(this.player.x - mob.x, this.player.y - mob.y);
        const nextDist = Math.hypot(x - mob.x, y - mob.y);
        if (nextDist < minDist && nextDist < curDist - 1e-4) return true;
      }
      return false;
    },

    stepBlockedByMobCollision(x, y, mob) {
      if (!this.mobParticipatesInCollision(mob) || !Array.isArray(this.mobs)) return false;
      const rA = this.mobCollisionRadius(mob);
      for (const other of this.mobs) {
        if (other === mob || !this.mobParticipatesInCollision(other)) continue;
        const minDist = rA + this.mobCollisionRadius(other);
        const curDist = Math.hypot(mob.x - other.x, mob.y - other.y);
        const nextDist = Math.hypot(x - other.x, y - other.y);
        if (nextDist < minDist && nextDist < curDist - 1e-4) return true;
      }
      if (this.playerParticipatesInMobCollision()) {
        const minDist = rA + this.playerCollisionRadius();
        const curDist = Math.hypot(mob.x - this.player.x, mob.y - this.player.y);
        const nextDist = Math.hypot(x - this.player.x, y - this.player.y);
        if (nextDist < minDist && nextDist < curDist - 1e-4) return true;
      }
      return false;
    },

    resolveMobCollisions() {
      if (!Array.isArray(this.mobs) || !this.mobs.length) return;
      const active = this.mobs.filter((m) => this.mobParticipatesInCollision(m));
      const n = active.length;
      if (!n) return;
      const pushMob = (mob, dx, dy) => {
        if (Math.abs(dx) < 1e-5 && Math.abs(dy) < 1e-5) return 0;
        const tx = mob.x + dx;
        const ty = mob.y + dy;
        const can = (px, py) => this.mobCanOccupy(px, py, mob);
        if (this.creaturePathClear(mob.x, mob.y, tx, ty, can)) {
          mob.x = tx;
          mob.y = ty;
          mob.lastSafeX = tx;
          mob.lastSafeY = ty;
          return 1;
        }
        if (Math.abs(dx) > 1e-5 && this.creaturePathClear(mob.x, mob.y, tx, mob.y, can)) {
          mob.x = tx;
          mob.lastSafeX = tx;
          mob.lastSafeY = mob.y;
          return 0.5;
        }
        if (Math.abs(dy) > 1e-5 && this.creaturePathClear(mob.x, mob.y, mob.x, ty, can)) {
          mob.y = ty;
          mob.lastSafeX = mob.x;
          mob.lastSafeY = ty;
          return 0.5;
        }
        return 0;
      };
      for (let i = 0; i < n; i += 1) {
        const a = active[i];
        const rA = this.mobCollisionRadius(a);
        const aFixed = Boolean((a.tamed && a.staying) || a.bossDormant);
        for (let j = i + 1; j < n; j += 1) {
          const b = active[j];
          const minDist = rA + this.mobCollisionRadius(b);
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy);
          if (dist >= minDist) continue;
          let nx;
          let ny;
          if (dist < 1e-4) {
            const angle = (((a.id * 37 + b.id * 17) % 360) * Math.PI) / 180;
            nx = Math.cos(angle);
            ny = Math.sin(angle);
          } else {
            nx = dx / dist;
            ny = dy / dist;
          }
          const overlap = minDist - dist;
          const bFixed = Boolean((b.tamed && b.staying) || b.bossDormant);
          if (aFixed && !bFixed) {
            pushMob(b, nx * overlap, ny * overlap);
          } else if (bFixed && !aFixed) {
            pushMob(a, -nx * overlap, -ny * overlap);
          } else {
            const half = overlap * 0.52;
            const movedA = pushMob(a, -nx * half, -ny * half);
            const movedB = pushMob(b, nx * half, ny * half);
            if (movedA < 0.99 && movedB >= 0.99) {
              pushMob(b, nx * overlap * (1 - movedA * 0.5), ny * overlap * (1 - movedA * 0.5));
            } else if (movedB < 0.99 && movedA >= 0.99) {
              pushMob(a, -nx * overlap * (1 - movedB * 0.5), -ny * overlap * (1 - movedB * 0.5));
            }
          }
        }
      }
      if (!this.playerParticipatesInMobCollision()) return;
      const p = this.player;
      const rP = this.playerCollisionRadius();
      const canPushPlayerTo = (tx, ty) => {
        if (!p.canOccupy(tx, ty)) return false;
        if (this.isPointAllowedBySealedVault && this.isPointAllowedBySealedVault(tx, ty) === false) return false;
        const curTileX = Math.floor(p.x / CONFIG.TILE_SIZE);
        const curTileY = Math.floor(p.y / CONFIG.TILE_SIZE);
        const nextTileX = Math.floor(tx / CONFIG.TILE_SIZE);
        const nextTileY = Math.floor(ty / CONFIG.TILE_SIZE);
        const curTerrain = this.world?.terrainAt?.(curTileX, curTileY);
        const nextTerrain = this.world?.terrainAt?.(nextTileX, nextTileY);
        if (curTerrain !== TERRAIN.LAVA && nextTerrain === TERRAIN.LAVA) return false;
        const curDeep = curTerrain === TERRAIN.OCEAN && (this.world?.waterDepthAt?.(curTileX, curTileY) ?? 2) === 2;
        const nextDeep = nextTerrain === TERRAIN.OCEAN && (this.world?.waterDepthAt?.(nextTileX, nextTileY) ?? 2) === 2;
        if (!curDeep && nextDeep && !this.hasWaterSupport?.(nextTileX, nextTileY)) return false;
        return true;
      };
      const pushPlayer = (dx, dy) => {
        if (Math.abs(dx) < 1e-5 && Math.abs(dy) < 1e-5) return 0;
        const tx = p.x + dx;
        const ty = p.y + dy;
        let moved = 0;
        if (canPushPlayerTo(tx, ty)) {
          p.x = tx;
          p.y = ty;
          moved = 1;
        } else if (Math.abs(dx) > 1e-5 && canPushPlayerTo(tx, p.y)) {
          p.x = tx;
          moved = 0.5;
        } else if (Math.abs(dy) > 1e-5 && canPushPlayerTo(p.x, ty)) {
          p.y = ty;
          moved = 0.5;
        }
        if (moved > 0) {
          this.lastPlayerSafe = { x: p.x, y: p.y };
          this.syncMountedCamel?.();
        }
        return moved;
      };
      for (const mob of active) {
        const minDist = rP + this.mobCollisionRadius(mob);
        const dx = mob.x - p.x;
        const dy = mob.y - p.y;
        const dist = Math.hypot(dx, dy);
        if (dist >= minDist) continue;
        let nx;
        let ny;
        if (dist < 1e-4) {
          const angle = (((mob.id * 53 + 17) % 360) * Math.PI) / 180;
          nx = Math.cos(angle);
          ny = Math.sin(angle);
        } else {
          nx = dx / dist;
          ny = dy / dist;
        }
        const overlap = minDist - dist;
        const mobFixed = Boolean((mob.tamed && mob.staying) || mob.bossDormant);
        if (mobFixed) {
          const movedP = pushPlayer(-nx * overlap, -ny * overlap);
          if (movedP < 0.99) {
            pushMob(mob, nx * overlap * (1 - movedP * 0.5), ny * overlap * (1 - movedP * 0.5));
          }
        } else {
          const movedM = pushMob(mob, nx * overlap, ny * overlap);
          if (movedM < 0.99) {
            pushPlayer(-nx * overlap * (1 - movedM * 0.5), -ny * overlap * (1 - movedM * 0.5));
          }
        }
      }
    },

    distanceToNearestOceanTile(tx, ty, maxR = 6) {
      if (!this.world?.terrainAt) return Infinity;
      if (this.world.terrainAt(tx, ty) === TERRAIN.OCEAN) return 0;
      for (let r = 1; r <= maxR; r += 1) {
        for (let dy = -r; dy <= r; dy += 1) {
          for (let dx = -r; dx <= r; dx += Math.abs(dy) === r ? 1 : 2 * r) {
            if (this.world.terrainAt(tx + dx, ty + dy) === TERRAIN.OCEAN) return r;
          }
        }
      }
      return Infinity;
    },

    findShoreLandDirection(mob) {
      const S = CONFIG.TILE_SIZE;
      const baseTx = Math.floor(mob.x / S);
      const baseTy = Math.floor(mob.y / S);
      const isDryShore = (tx, ty) => {
        const t = this.world?.terrainAt?.(tx, ty);
        return t != null && t !== TERRAIN.OCEAN && t !== TERRAIN.LAVA && t !== TERRAIN.BEDROCK &&
          !this.isGroundBlockedForCreature?.(tx, ty) &&
          this.distanceToNearestOceanTile(tx, ty, 3) <= 3;
      };
      for (let r = 1; r <= 12; r += 1) {
        let best = null;
        let bestDist = Infinity;
        for (let dy = -r; dy <= r; dy += 1) {
          for (let dx = -r; dx <= r; dx += Math.abs(dy) === r ? 1 : 2 * r) {
            const tx = baseTx + dx;
            const ty = baseTy + dy;
            if (!isDryShore(tx, ty)) continue;
            const d = Math.hypot(dx, dy);
            if (d < bestDist) {
              bestDist = d;
              best = { dx, dy };
            }
          }
        }
        if (best) return best;
      }
      return null;
    },

    findNearestOceanDirection(mob, maxR = 20) {
      const S = CONFIG.TILE_SIZE;
      const baseTx = Math.floor(mob.x / S);
      const baseTy = Math.floor(mob.y / S);
      for (let r = 1; r <= maxR; r += 1) {
        let best = null;
        let bestDist = Infinity;
        for (let dy = -r; dy <= r; dy += 1) {
          for (let dx = -r; dx <= r; dx += Math.abs(dy) === r ? 1 : 2 * r) {
            if (this.world?.terrainAt?.(baseTx + dx, baseTy + dy) !== TERRAIN.OCEAN) continue;
            const d = Math.hypot(dx, dy);
            if (d < bestDist) { bestDist = d; best = { dx, dy }; }
          }
        }
        if (best) return best;
      }
      return null;
    },

    finishPredatorHunt(mob) {
      if (!mob) return;
      mob.preyHuntCooldownHours = PREDATOR_HUNT_COOLDOWN_HOURS;
      mob.preyAttackedIds = [];
      mob.preyHuntQuota = Math.random() < 0.5 ? 1 : 2;
    },

    findPreySmallFish(mob) {
      if (!mob || !this.isMobInView(mob) || (mob.preyHuntCooldownHours || 0) > 0) return null;
      if (!mob.preyHuntQuota) mob.preyHuntQuota = Math.random() < 0.5 ? 1 : 2;
      if (!Array.isArray(mob.preyAttackedIds)) mob.preyAttackedIds = [];
      const attacked = mob.preyAttackedIds;
      const quotaReached = attacked.length >= mob.preyHuntQuota;
      const maxSq = (PREDATOR_HUNT_TILES * CONFIG.TILE_SIZE) ** 2;
      let best = null;
      let bestAttacked = false;
      let bestSq = maxSq;
      for (const other of this.mobs) {
        if (other === mob || other.dying || other.portalFrozen || other.type !== "small_fish" || other.health <= 0) continue;
        if (!this.isMobInView(other)) continue;
        const alreadyAttacked = attacked.includes(other.id);
        if (quotaReached && !alreadyAttacked) continue;
        const dSq = (other.x - mob.x) ** 2 + (other.y - mob.y) ** 2;
        if (dSq >= maxSq) continue;
        if (alreadyAttacked && !bestAttacked) {
          best = other;
          bestAttacked = true;
          bestSq = dSq;
        } else if (alreadyAttacked === bestAttacked && dSq < bestSq) {
          best = other;
          bestSq = dSq;
        }
      }
      return best;
    },

    findNearestFishPredator(mob) {
      const maxSq = (SMALL_FISH_FEAR_TILES * CONFIG.TILE_SIZE) ** 2;
      let best = null;
      let bestSq = maxSq;
      for (const other of this.mobs) {
        if (other === mob || other.dying || other.portalFrozen || !FISH_PREDATORS.has(other.type) || other.health <= 0) continue;
        const dSq = (other.x - mob.x) ** 2 + (other.y - mob.y) ** 2;
        if (dSq < bestSq) {
          bestSq = dSq;
          best = other;
        }
      }
      return best;
    },

    startSwordfishDash(mob, dx, dy) {
      if (!mob || mob.swordDash || (mob.swordDashCooldown || 0) > 0) return false;
      const len = Math.hypot(dx, dy) || 1;
      mob.swordDash = {
        phase: "windup",
        elapsed: 0,
        windup: SWORDFISH_WINDUP_SECONDS,
        duration: SWORDFISH_DASH_SECONDS,
        dx: dx / len,
        dy: dy / len,
        hitPlayer: false,
      };
      mob.dirX = dx / len;
      mob.dirY = dy / len;
      mob.swordDashCooldown = SWORDFISH_DASH_COOLDOWN;
      return true;
    },

    updateSwordfishDash(mob, dx, dy, now, dt) {
      const d = mob.swordDash;
      if (!d) return false;
      if (d.phase === "windup") {
        d.elapsed += dt;
        const len = Math.hypot(dx, dy);
        if (len > 1e-3 && !this.isDead) {
          d.dx = dx / len;
          d.dy = dy / len;
          mob.dirX = d.dx;
          mob.dirY = d.dy;
        }
        if (d.elapsed >= d.windup) {
          d.phase = "dash";
          d.elapsed = 0;
          this.audio?.cue?.("snakeLeap", mob);
        }
        return true;
      }
      d.elapsed += dt;
      const step = SWORDFISH_DASH_SPEED * dt;
      const subSteps = Math.max(1, Math.ceil(step / 3));
      const sub = step / subSteps;
      let moved = false;
      let blocked = false;
      for (let i = 0; i < subSteps; i += 1) {
        const nx = mob.x + d.dx * sub;
        const ny = mob.y + d.dy * sub;
        if (this.mobCanOccupy(nx, ny, mob)) {
          mob.x = nx;
          mob.y = ny;
          mob.lastSafeX = nx;
          mob.lastSafeY = ny;
          moved = true;
        } else {
          blocked = true;
          break;
        }
        if (!d.hitPlayer && !this.isDead && !this.isCreative?.() && !this.player?.portalFrozen) {
          if (Math.hypot(this.player.x - mob.x, this.player.y - mob.y) <= CONFIG.TILE_SIZE * 0.95) {
            d.hitPlayer = true;
            this.damagePlayer(MOB_TYPES.swordfish.damage, mob);
          }
        }
      }
      if (blocked || !moved || d.elapsed >= d.duration) {
        mob.swordDash = null;
        mob.fleeUntil = now + 4500;
        mob.dirX = -dx || -d.dx;
        mob.dirY = -dy || -d.dy;
      }
      return true;
    },

    findDeepWaterDirection(mob) {
      const S = CONFIG.TILE_SIZE;
      const baseTx = Math.floor(mob.x / S);
      const baseTy = Math.floor(mob.y / S);
      const awayX = mob.x - (this.player?.x ?? mob.x);
      const awayY = mob.y - (this.player?.y ?? mob.y);
      const awayLen = Math.hypot(awayX, awayY) || 1;
      const anx = awayX / awayLen;
      const any = awayY / awayLen;
      const isDeep = (tx, ty) =>
        this.world?.terrainAt?.(tx, ty) === TERRAIN.OCEAN &&
        !this.hasWaterSupport?.(tx, ty) &&
        (this.world.waterDepthAt?.(tx, ty) ?? 2) === 2;
      const isOcean = (tx, ty) =>
        this.world?.terrainAt?.(tx, ty) === TERRAIN.OCEAN &&
        !this.hasWaterSupport?.(tx, ty);
      const curDepth = isOcean(baseTx, baseTy) ? (this.world.waterDepthAt?.(baseTx, baseTy) ?? 2) : 0;
      const depthProbes = [[3, 0], [-3, 0], [0, 3], [0, -3], [6, 0], [-6, 0], [0, 6], [0, -6]];
      const scoreDeepTile = (tx, ty, dist, dx, dy) => {
        let deepDepthScore = 0;
        for (const [ox, oy] of depthProbes) {
          if (isDeep(tx + ox, ty + oy)) deepDepthScore += 1;
        }
        const awayDot = (dx / (dist || 1)) * anx + (dy / (dist || 1)) * any;
        return curDepth < 2
          ? deepDepthScore * 4.5 - dist * 1.45 + awayDot * 2.0
          : deepDepthScore * 5.2 + awayDot * 4.0 - Math.abs(dist - 10) * 0.45;
      };

      let bestTarget = null;
      let bestScore = -Infinity;
      let bestShallow = null;
      let bestShallowDist = Infinity;

      for (let r = 1; r <= 36; r += r < 12 ? 1 : 2) {
        for (let dy = -r; dy <= r; dy += 1) {
          for (let dx = -r; dx <= r; dx += Math.abs(dy) === r ? 1 : 2 * r) {
            const tx = baseTx + dx;
            const ty = baseTy + dy;
            const dist = Math.hypot(dx, dy);
            if (isDeep(tx, ty)) {
              if (curDepth === 2 && dist < 2) continue;
              const score = scoreDeepTile(tx, ty, dist, dx, dy);
              if (score > bestScore) {
                bestScore = score;
                bestTarget = { dx, dy };
              }
            } else if (!bestTarget && isOcean(tx, ty) && dist < bestShallowDist) {
              bestShallowDist = dist;
              bestShallow = { dx, dy };
            }
          }
        }
      }

      const chosen = bestTarget || bestShallow;
      let ux = anx;
      let uy = any;
      if (chosen) {
        const len = Math.hypot(chosen.dx, chosen.dy) || 1;
        ux = chosen.dx / len;
        uy = chosen.dy / len;
      }
      const offsets = [0, 0.55, -0.55, 1.1, -1.1, 1.57, -1.57];
      for (const offset of offsets) {
        const cos = Math.cos(offset);
        const sin = Math.sin(offset);
        const cx = ux * cos - uy * sin;
        const cy = ux * sin + uy * cos;
        const nx = mob.x + cx * 10;
        const ny = mob.y + cy * 10;
        if (this.mobCanOccupy(nx, ny, mob) && !this.stepBlockedByMobCollision?.(nx, ny, mob)) {
          return { dx: cx, dy: cy };
        }
      }
      return { dx: ux, dy: uy };
    },

    tryRattlesnakeLeap(mob) {
      const dx = this.player.x - mob.x;
      const dy = this.player.y - mob.y;
      const distance = Math.hypot(dx, dy);
      if (mob.jump || (mob.rattleLeapCooldown || 0) > 0 || distance < 1e-3 || distance > CONFIG.TILE_SIZE * 3.1) return false;
      const dirX = dx / distance;
      const dirY = dy / distance;
      const candidates = [0.55, 0.9];
      for (const offset of candidates) {
        const travel = Math.max(0, distance - CONFIG.TILE_SIZE * offset);
        const tx = mob.x + dirX * travel;
        const ty = mob.y + dirY * travel;
        if (!this.creaturePathClear(mob.x, mob.y, tx, ty, (px, py) => this.mobCanOccupy(px, py, mob))) continue;
        mob.jump = {
          startX: mob.x,
          startY: mob.y,
          x: tx,
          y: ty,
          elapsed: 0,
          duration: 0.26,
          onLandDamage: MOB_TYPES.rattlesnake.damage,
        };
        mob.rattleLeapCooldown = 2.4;
        this.audio?.cue?.("snakeLeap", mob);
        return true;
      }
      return false;
    },

    // Move a mob toward (dx,dy), sliding along an obstacle axis if the full
    // diagonal is blocked. Always routes through the collision system.
    moveMob(mob, dx, dy, dt, options = null) {
      dt *= this.weatherSpeed(mob);
      dt *= this.seagrassSpeedFactor?.(mob.x, mob.y) ?? 1;
      if (mob.slowUntil > performance.now()) dt *= mob.slowFactor || 0.5;
      if (this.isSandstormAt?.(mob.x, mob.y)) dt *= 0.7;
      if (mob.portalFrozen || (mob.beached && !this.isHardcore?.())) return false;
      const avoidCactus = Boolean(options?.avoidCactus || !mob.aggro);
      const canStep = (x, y) => this.mobCanOccupy(x, y, mob) &&
        !this.stepBlockedByCactusAvoidance(x, y, mob, avoidCactus) &&
        !this.stepBlockedByMobCollision(x, y, mob);
      const length = Math.hypot(dx, dy) || 1;
      const stepX = (dx / length) * mob.speed * dt;
      const stepY = (dy / length) * mob.speed * dt;
      const nextX = mob.x + stepX;
      const nextY = mob.y + stepY;

      if (this.creaturePathClear(mob.x, mob.y, nextX, nextY, canStep)) {
        mob.x = nextX;
        mob.y = nextY;
        mob.lastSafeX = nextX;
        mob.lastSafeY = nextY;
        return true;
      }

      // Slide around obstacles instead of freezing against them.
      if (Math.abs(stepX) > 1e-6 && this.creaturePathClear(mob.x, mob.y, nextX, mob.y, canStep)) {
        mob.x = nextX;
        mob.lastSafeX = nextX;
        mob.lastSafeY = mob.y;
        return true;
      }
      if (Math.abs(stepY) > 1e-6 && this.creaturePathClear(mob.x, mob.y, mob.x, nextY, canStep)) {
        mob.y = nextY;
        mob.lastSafeX = mob.x;
        mob.lastSafeY = nextY;
        return true;
      }

      mob.dirX = -mob.dirX;
      mob.dirY = -mob.dirY;
      return false;
    },

    // A leap follows a ground path: both the full route and each frame use
    // the same footprint collision checks as walking. No jumping over fixtures.
    trySpiderJump(mob) {
      const dx = this.player.x - mob.x;
      const dy = this.player.y - mob.y;
      const distance = Math.hypot(dx, dy);
      if (mob.jump || mob.jumpCooldown > 0 || distance <= CONFIG.TILE_SIZE * 1.15 || distance > CONFIG.TILE_SIZE * 5) return false;
      const travel = distance - CONFIG.TILE_SIZE;
      const x = mob.x + dx / distance * travel;
      const y = mob.y + dy / distance * travel;
      if (!this.creaturePathClear(mob.x, mob.y, x, y, (px, py) => this.mobCanOccupy(px, py))) return false;
      mob.jump = { startX: mob.x, startY: mob.y, x, y, elapsed: 0, duration: 0.4 };
      this.audio?.cue?.("jump", mob);
      mob.jumpCooldown = 3;
      return true;
    },

    updateSpiderJump(mob, dt) {
      const jump = mob.jump;
      jump.elapsed = Math.min(jump.duration, jump.elapsed + dt * this.weatherSpeed(mob));
      const t = jump.elapsed / jump.duration;
      const x = jump.startX + (jump.x - jump.startX) * t;
      const y = jump.startY + (jump.y - jump.startY) * t;
      if (!this.creaturePathClear(mob.x, mob.y, x, y, (px, py) => this.mobCanOccupy(px, py))) {
        mob.jump = null;
        return;
      }
      mob.x = x;
      mob.y = y;
      mob.lastSafeX = x;
      mob.lastSafeY = y;
      if (t >= 1) {
        mob.jump = null;
        this.audio?.cue?.("land", mob);
        if (jump.onLandDamage > 0 && !this.isDead && !this.isCreative?.() &&
            Math.hypot(this.player.x - mob.x, this.player.y - mob.y) <= CONFIG.TILE_SIZE * 1.65) {
          this.damagePlayer(jump.onLandDamage, mob);
          mob.attackAt = performance.now() + 1100;
        }
      }
    },

    updateMobOxygen(mob, dt) {
      if (mob.portalFrozen || mob.dying || !this.world?.terrainAt) return;
      const tx = Math.floor(mob.x / CONFIG.TILE_SIZE), ty = Math.floor(mob.y / CONFIG.TILE_SIZE);
      const water = this.world.terrainAt(tx, ty) === TERRAIN.OCEAN;
      if (mob.type === "enderman") {
        const rain = this.isOpenAirRainAt(mob.x, mob.y);
        if (water && mob.waterDeathSource !== "water") mob.waterDeathSource = "water";
        if (mob.waterDeathRemaining != null) {
          mob.waterDeathRemaining = Math.max(0, mob.waterDeathRemaining - dt);
          if (mob.waterDeathRemaining <= 1e-9) this.beginMobDeath(mob, mob.waterDeathSource || "water");
          return;
        }
        if (water || rain) {
          mob.health = 1;
          mob.waterDeathRemaining = 1.5;
          mob.waterDeathSource = water ? "water" : "rain";
          return;
        }
      }
      if (mob.deepWaterEscape && this.mobCanOccupy(mob.x, mob.y, { ...mob, deepWaterEscape: false })) mob.deepWaterEscape = false;
      if (mob.portalLandEscape && this.mobCanOccupy(mob.x, mob.y, { ...mob, portalLandEscape: false })) mob.portalLandEscape = false;
      if (mob.aquatic) {
        if (mob.amphibious || mob.type === "turtle" || mob.type === "crab") {
          mob.beached = false;
          mob.oxygen = CONFIG.OXYGEN_MAX;
          mob.inDeepWater = water && (this.world.waterDepthAt?.(tx, ty) ?? 2) === 2 && !this.hasWaterSupport(tx, ty);
          return;
        }
        mob.beached = !water;
        if (mob.beached) {
          if (!this.isHardcore?.()) {
            mob.moving = false; mob.aggro = false;
          }
          mob.health = Math.max(0, mob.health - dt * 10 * this.mobDamageMultiplier(mob));
          if (mob.health <= 0) this.beginMobDeath(mob, "stranding");
        }
        return; // Aquatic creatures breathe in water and suffocate only on land.
      }
      const deep = water && (this.world.waterDepthAt?.(tx, ty) ?? 2) === 2 && !this.hasWaterSupport(tx, ty);
      mob.oxygen ??= CONFIG.OXYGEN_MAX;
      mob.inDeepWater = deep;
      if (deep) {
        if (mob.oxygen > 0) mob.oxygen = Math.max(0, mob.oxygen - dt * CONFIG.OXYGEN_DRAIN_PER_SECOND);
        else {
          mob.health = Math.max(0, mob.health - dt * CONFIG.DROWN_DAMAGE_PER_SECOND * this.mobDamageMultiplier(mob));
          if (mob.health <= 0) this.beginMobDeath(mob, "drowning");
        }
      } else mob.oxygen = Math.min(CONFIG.OXYGEN_MAX, mob.oxygen + dt * CONFIG.OXYGEN_REGEN_PER_SECOND);
    },

    endermanHovered(mob, point) {
      if (this.isDisguisedFromMob(mob, Math.hypot(mob.x - (this.player?.x ?? 0), mob.y - (this.player?.y ?? 0)))) return false;
      return !this.isCreative() && this.endermanHitTest(mob, point);
    },

    endermanHitTest(mob, point) {
      if (!point || !this.isMobInView(mob)) return false;
      const x = point.x - Math.round(mob.x), y = point.y - Math.round(mob.y);
      if (!Wilds.ENDERMAN_PARTS.some(([left, top, width, height]) =>
        x >= left && x < left + width && y >= top && y < top + height)) return false;
      // An opaque roof or a tall foreground fixture hides the real model.
      if (this.renderer) {
        const tileX = Math.floor(mob.x / CONFIG.TILE_SIZE), tileY = Math.floor(mob.y / CONFIG.TILE_SIZE);
        const objects = Wilds.Buildings.fixturesInTiles(this.placedObjectTiles, tileX - 2, tileY - 2, tileX + 2, tileY + 2);
        if (this.renderer.mobOccluders(mob, [...objects, ...(this.renderer.naturalFixtures || [])]).some(object => {
          const b = this.renderer.fixtureBounds(object);
          return point.x >= b.left && point.x < b.right && point.y >= b.top && point.y < b.bottom;
        })) return false;
        if (objects.some(object => Wilds.Buildings.isRoof(object) &&
          !this.renderer.transparentRoofTiles?.has(`${object.tx},${object.ty}`) && (() => {
            const b = this.renderer.fixtureBounds(object);
            return point.x >= b.left && point.x < b.right && point.y >= b.top && point.y < b.bottom;
          })())) return false;
      }
      return true;
    },

    provokeEnderman(mob, now = performance.now()) {
      if (this.isCreative()) return;
      if (mob.dying || mob.health <= 0) return;
      mob.provoked = true;
      mob.aggro = !this.isDead && this.isMobInView(mob) && this.canMonsterAggro(mob);
      if (mob.aggro) this.tryEndermanBlink(mob, now);
    },

    endermanBlinkLanding(mob) {
      const tileSize = CONFIG.TILE_SIZE, player = this.player;
      const canLand = (x, y) => Math.hypot(x - player.x, y - player.y) >= 12 &&
        this.mobCanOccupy(x, y, mob) && this.canMonsterAggro({ x, y }) &&
        !this.mobs.some(other => other !== mob && !other.dying && Math.hypot(other.x - x, other.y - y) < 12);
      const [forwardX, forwardY] = ({ up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] })[this.player.facing] || [0, 1];
      const behind = { x: player.x - forwardX * tileSize, y: player.y - forwardY * tileSize };
      if (canLand(behind.x, behind.y)) return behind;

      // Search outward for the nearest legal cell, irrespective of intervening walls.
      // The mob's current legal position provides a finite upper bound and a fallback.
      let best = canLand(mob.x, mob.y) ? { x: mob.x, y: mob.y } : null;
      let bestDistance = best ? Math.hypot(best.x - player.x, best.y - player.y) : Infinity;
      const maxRadius = Math.ceil(Math.hypot(mob.x - player.x, mob.y - player.y) / tileSize) + 1;
      const offset = Math.max(Math.abs(player.x - (player.tileX + 0.5) * tileSize), Math.abs(player.y - (player.tileY + 0.5) * tileSize));
      for (let radius = 1; radius <= maxRadius; radius++) {
        for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx += Math.abs(dy) === radius ? 1 : 2 * radius) {
          const x = (player.tileX + dx + 0.5) * tileSize, y = (player.tileY + dy + 0.5) * tileSize;
          const distance = Math.hypot(x - player.x, y - player.y);
          if (distance < bestDistance && canLand(x, y)) { best = { x, y }; bestDistance = distance; }
        }
        // No cell outside this square can be closer than its nearest outer edge.
        if (bestDistance <= (radius + 0.5) * tileSize - offset) break;
      }
      return best;
    },

    tryEndermanBlink(mob, now) {
      if (!mob.aggro || mob.portalFrozen || this.isDead || mob.blinkCooldown > 0 || mob.blinkRetry > 0 || !this.canMonsterAggro(mob)) return false;
      if (this.world?.terrainAt?.(this.player.tileX, this.player.tileY) === TERRAIN.OCEAN) return false;
      const landing = this.endermanBlinkLanding(mob);
      if (landing) {
        mob.blinkFromX = mob.x; mob.blinkFromY = mob.y; mob.blinkFlash = 0.4;
        mob.x = mob.lastSafeX = landing.x; mob.y = mob.lastSafeY = landing.y;
        mob.blinkCooldown = 8;
        mob.attackAt = now + 1000;
        this.audio?.playEndermanBlink?.(mob);
        // Teleportation ignores the route; the follow-up melee still needs range and a clear hit.
        if (Math.hypot(mob.x - this.player.x, mob.y - this.player.y) <= 1.5 * CONFIG.TILE_SIZE &&
          this.creaturePathClear(mob.x, mob.y, this.player.x, this.player.y, (x, y) => this.mobCanOccupy(x, y, mob))) this.damagePlayer(30, mob);
        return true;
      }
      // Only a world with no legal landing at all needs a delayed retry.
      mob.blinkRetry = 0.25;
      return false;
    },

    interruptMobSkills(mob) {
      if (!mob) return false;
      const interrupted = Boolean(
        mob.charging ||
        mob.chargeTrail ||
        mob.jump ||
        mob.fireBreath ||
        mob.culling ||
        mob.swordDash ||
        mob.fuseRemaining != null
      );
      mob.charging = null;
      mob.chargeTrail = null;
      mob.jump = null;
      mob.fireBreath = null;
      mob.culling = null;
      mob.swordDash = null;
      mob.fuseRemaining = null;
      return interrupted;
    },

    applyMobStun(mob, seconds) {
      if (!mob || mob.dying || mob.portalFrozen || mob.health <= 0) return false;
      const sec = Math.max(0, Number(seconds) || 0);
      if (sec <= 0) return false;
      mob.stunRemaining = Math.max(mob.stunRemaining || 0, sec);
      this.interruptMobSkills(mob);
      return true;
    },

    updateMobs(dt, now) {
      const player = this.player;
      const playerX = player.x;
      const playerY = player.y;
      const daylight = this.clock.hours >= 6 && this.clock.hours < 18;

      // Cleanup precedes damage/death animation so distant units cannot linger.
      for (let i = this.mobs.length - 1; i >= 0; i--) {
        const m = this.mobs[i];
        if (m.tamed || m.vaultId || m.type === "desert_lord") continue;
        if (!this.isWithinMobRange(m.x, m.y)) this.mobs.splice(i, 1);
      }
      if (daylight) {
        this.applyDaylightDamage(dt);
      }
      const gazeEnabled = this.pointerInside && this.canUseWorldInput();
      const rawGaze = gazeEnabled ? this.getPointerWorldPosition(this.pointerClientX, this.pointerClientY) : null;
      const gaze = rawGaze && (!this.isWorldTileVisible ||
        this.isWorldTileVisible(Math.floor(rawGaze.x / CONFIG.TILE_SIZE), Math.floor(rawGaze.y / CONFIG.TILE_SIZE)))
        ? rawGaze : null;
      const surfaceSandstormWeather = !this.world?.depth && (this.weatherAt?.() === "rain" || this.weatherAt?.() === "storm");
      const activeWind = surfaceSandstormWeather ? this.sandstormWindVector?.() : null;

      for (let i = this.mobs.length - 1; i >= 0; i -= 1) {
        const mob = this.mobs[i];
        if (mob.dying) {
          if (now - mob.deathStartedAt >= mob.deathDuration) {
            this.finishMobDeath(mob);
          }
          continue;
        }
        if (!mob.portalFrozen && this.world?.terrainAt(Math.floor(mob.x / CONFIG.TILE_SIZE), Math.floor(mob.y / CONFIG.TILE_SIZE)) === TERRAIN.LAVA) {
          this.audio?.cue?.("scorch", mob);
          mob.health = Math.max(0, mob.health - dt * 50);
          if (!mob.health) { this.beginMobDeath(mob, "lava"); continue; }
        }
        if (mob.id === this.mountedCamelId) continue;

        const dx = playerX - mob.x;
        const dy = playerY - mob.y;
        const distance = Math.hypot(dx, dy);

        // Living pigs produce one dropping every 12–24 game hours (~1–2/day).
        if (mob.type === "pig") {
          mob.manureHoursRemaining -= dt * Wilds.TIME_SCALE / 3600;
          while (mob.manureHoursRemaining <= 0) {
            this.spawnDrop("animal_manure", 1, Math.floor(mob.x / CONFIG.TILE_SIZE), Math.floor(mob.y / CONFIG.TILE_SIZE));
            mob.manureHoursRemaining += 12 + Math.random() * 12;
          }
        }
        if (mob.preyHuntCooldownHours > 0) {
          mob.preyHuntCooldownHours = Math.max(0, mob.preyHuntCooldownHours - dt * Wilds.TIME_SCALE / 3600);
        }
        mob.jumpCooldown = Math.max(0, mob.jumpCooldown - dt);
        mob.cullingCooldown = Math.max(0, (mob.cullingCooldown || 0) - dt);
        mob.blinkCooldown = Math.max(0, (mob.blinkCooldown || 0) - dt);
        mob.blinkRetry = Math.max(0, (mob.blinkRetry || 0) - dt);
        mob.blinkFlash = Math.max(0, (mob.blinkFlash || 0) - dt);
        mob.laughCooldown = Math.max(0, (mob.laughCooldown || 0) - dt);
        mob.laughTimer = Math.max(0, (mob.laughTimer || 0) - dt);
        mob.fireBreathCooldown = Math.max(0, (mob.fireBreathCooldown || 0) - dt);
        mob.rattleHissCooldown = Math.max(0, (mob.rattleHissCooldown || 0) - dt);
        mob.rattleLeapCooldown = Math.max(0, (mob.rattleLeapCooldown || 0) - dt);
        mob.swordDashCooldown = Math.max(0, (mob.swordDashCooldown || 0) - dt);
        if (mob.stunRemaining > 0) {
          mob.stunRemaining = Math.max(0, mob.stunRemaining - dt);
          this.interruptMobSkills(mob);
          this.updateMobOxygen(mob, dt);
          if (!mob.dying && !mob.portalFrozen && !mob.bossDormant && activeWind && this.isSandstormAt?.(mob.x, mob.y)) {
            this.applyWindDisplacement?.(mob, activeWind.x * dt, activeWind.y * dt);
          }
          continue;
        }

        this.updateMobOxygen(mob, dt);
        if (mob.dying || mob.portalFrozen || (mob.beached && !this.isHardcore?.())) continue;
        const inView = this.isMobInView(mob);

        if (mob.type === "desert_lord") {
          this.updateDesertBoss?.(mob, dx, dy, distance, now, dt);
          continue;
        } else if (mob.aggro && mob.cactusDetour &&
            !(mob.type === "creeper" && mob.fuseRemaining != null) &&
            !(mob.type === "spider" && mob.jump) &&
            !(mob.type === "nailong" && mob.fireBreath) &&
            this.stepCactusDetour(mob, dx, dy, distance, now, dt)) {
          // Detouring around cactus while chasing player; still apply sandstorm wind below.
        } else if (!mob.aggro && mob.cactusAvoid && now < mob.cactusAvoid.until) {
          this.clearHardcoreApproach(mob);
          this.moveMob(mob, mob.x - mob.cactusAvoid.x, mob.y - mob.cactusAvoid.y, dt, { avoidCactus: true });
        } else if (mob.aquatic) {
          const hardcore = Boolean(this.isHardcore?.());
          const disguised = this.isDisguisedFromMob(mob, distance);
          if (mob.type === "pufferfish") {
            mob.puffed = (!this.isDead && distance <= 3 * CONFIG.TILE_SIZE) || now < (mob.puffedUntil || 0);
          }
          if (mob.type === "swordfish" && mob.swordDash) {
            this.clearHardcoreApproach(mob);
            this.updateSwordfishDash(mob, dx, dy, now, dt);
            continue;
          }
          if (mob.tamed && mob.type === "manta_ray") {
            mob.aggro = false;
            mob.provoked = false;
            this.clearHardcoreApproach(mob);
            if (!mob.staying && distance > CONFIG.TILE_SIZE * 2.2) {
              this.moveMob(mob, dx, dy, dt * 1.15);
            }
            continue;
          }
          const provokedAggro = (mob.type === "shark" || mob.type === "glow_jellyfish" || mob.type === "anglerfish") && mob.provoked;
          mob.aggro = !this.isDead && !disguised && inView && this.canMonsterAggro(mob) && (hardcore || provokedAggro);
          if (mob.aggro) {
            this.clearHardcoreApproach(mob);
            if (distance > CONFIG.TILE_SIZE * 1.15) this.moveMob(mob, dx, dy, dt);
            else if (now >= mob.attackAt) {
              mob.attackAt = now + 1000;
              this.damagePlayer(MOB_TYPES[mob.type]?.damage ?? 5, mob);
              if (mob.type === "glow_jellyfish" && !this.isDead && !this.isCreative?.() && !this.player?.hammerInvincible) {
                this.player.applySlow?.(0.5, 0.5);
                this.audio?.cue?.("venomHit", this.player);
                this.showToast?.("被荧光水母蛰伤！移速降低 50%", 1500);
              }
            }
          } else if (!disguised && this.shouldHardcoreApproach(mob, distance)) {
            this.hardcoreApproachMob(mob, dx, dy, now, dt);
          } else {
            this.clearHardcoreApproach(mob);
            if (!hardcore && mob.type === "turtle" && now < mob.shellUntil) {
              const dir = this.findDeepWaterDirection(mob);
              mob.dirX = dir.dx;
              mob.dirY = dir.dy;
              this.moveMob(mob, dir.dx, dir.dy, dt * 1.35);
            } else if (!hardcore && mob.type === "crab" && now < mob.crabFleeUntil) {
              const dir = this.findDeepWaterDirection(mob);
              mob.dirX = dir.dx;
              mob.dirY = dir.dy;
              this.moveMob(mob, dir.dx, dir.dy, dt * 2.3);
            } else if (!hardcore && mob.type === "small_fish") {
              const predator = this.findNearestFishPredator(mob);
              if (predator) {
                mob.dirX = mob.x - predator.x;
                mob.dirY = mob.y - predator.y;
                this.moveMob(mob, mob.dirX, mob.dirY, dt * 1.25);
              } else if (now < mob.fleeUntil) {
                this.moveMob(mob, mob.dirX || -dx, mob.dirY || -dy, dt * 1.2);
              } else {
                this.wanderPackMob(mob, now, dt);
              }
            } else if (!hardcore && now < mob.fleeUntil) {
              this.moveMob(mob, mob.dirX || -dx, mob.dirY || -dy, dt * (mob.type === "swordfish" ? 1.35 : 1));
            } else if (FISH_PREDATORS.has(mob.type) && inView && !(mob.preyHuntCooldownHours > 0)) {
              const prey = this.findPreySmallFish(mob);
              if (prey) {
                const pdx = prey.x - mob.x, pdy = prey.y - mob.y;
                const pdist = Math.hypot(pdx, pdy);
                if (pdist > CONFIG.TILE_SIZE * 1.05) {
                  this.moveMob(mob, pdx, pdy, dt * (mob.type === "swordfish" ? 1.05 : 1));
                } else if (now >= mob.attackAt) {
                  mob.attackAt = now + PREDATOR_BITE_COOLDOWN_MS;
                  if (!Array.isArray(mob.preyAttackedIds)) mob.preyAttackedIds = [];
                  if (!mob.preyAttackedIds.includes(prey.id)) mob.preyAttackedIds.push(prey.id);
                  this.damageMob(prey, Math.min(18, MOB_TYPES[mob.type]?.damage ?? 15), "predator");
                  if ((prey.dying || prey.health <= 0) && mob.preyAttackedIds.length >= (mob.preyHuntQuota || 1)) {
                    this.finishPredatorHunt(mob);
                  }
                }
              } else {
                if ((mob.preyAttackedIds?.length || 0) >= (mob.preyHuntQuota || 1)) {
                  this.finishPredatorHunt(mob);
                }
                this.wanderMob(mob, now, dt);
              }
            } else if (mob.type === "crab") {
              const tx = Math.floor(mob.x / CONFIG.TILE_SIZE);
              const ty = Math.floor(mob.y / CONFIG.TILE_SIZE);
              const onWater = this.world.terrainAt(tx, ty) === TERRAIN.OCEAN;
              const oceanDist = this.distanceToNearestOceanTile(tx, ty, 6);
              if (onWater) {
                const dir = this.findShoreLandDirection(mob);
                if (dir) {
                  mob.dirX = dir.dx;
                  mob.dirY = dir.dy;
                  this.moveMob(mob, dir.dx, dir.dy, dt);
                } else {
                  this.wanderMob(mob, now, dt);
                }
              } else if (oceanDist > SHORE_WANDER_MAX_TILES) {
                const dir = this.findNearestOceanDirection(mob, 24);
                if (dir) {
                  mob.dirX = dir.dx;
                  mob.dirY = dir.dy;
                  this.moveMob(mob, dir.dx, dir.dy, dt);
                } else {
                  this.wanderMob(mob, now, dt);
                }
              } else {
                this.wanderMob(mob, now, dt);
              }
            } else if (mob.type === "turtle") {
              const tx = Math.floor(mob.x / CONFIG.TILE_SIZE);
              const ty = Math.floor(mob.y / CONFIG.TILE_SIZE);
              if (this.world.terrainAt(tx, ty) !== TERRAIN.OCEAN && this.distanceToNearestOceanTile(tx, ty, 8) > 6) {
                const dir = this.findNearestOceanDirection(mob, 24);
                if (dir) {
                  mob.dirX = dir.dx;
                  mob.dirY = dir.dy;
                  this.moveMob(mob, dir.dx, dir.dy, dt);
                } else {
                  this.wanderMob(mob, now, dt);
                }
              } else {
                this.wanderMob(mob, now, dt);
              }
            } else {
              this.wanderMob(mob, now, dt);
            }
          }
        } else if (mob.monster) {
          if (mob.type === "enderman" && !mob.provoked && this.endermanHovered(mob, gaze)) mob.provoked = true;
          const disguised = this.isDisguisedFromMob(mob, distance);
          mob.aggro = !this.isDead && !disguised && inView && this.canMonsterAggro(mob) && (mob.type !== "enderman" || mob.provoked);

          if (mob.type === "creeper") {
            if (mob.fuseRemaining != null) {
              mob.fuseRemaining = Math.max(0, mob.fuseRemaining - dt);
              if (mob.fuseRemaining <= 0) {
                this.detonateCreeper?.(mob);
                continue;
              }
            } else if (mob.aggro) {
              this.clearHardcoreApproach(mob);
              if (distance <= CONFIG.TILE_SIZE * 1.15) {
                mob.fuseRemaining = Wilds._desert?.CREEPER_FUSE_SECONDS ?? 0.55;
                this.audio?.cue?.("creeperFuse", mob);
              } else {
                this.moveMob(mob, dx, dy, dt);
              }
            } else if (this.shouldHardcoreApproach(mob, distance)) {
              this.hardcoreApproachMob(mob, dx, dy, now, dt);
            } else if (this.shouldSurvivalMonsterApproach(mob, distance, inView)) {
              this.hardcoreApproachMob(mob, dx, dy, now, dt, 0.45);
            } else {
              this.clearHardcoreApproach(mob);
              this.wanderMob(mob, now, dt);
            }
          } else if (mob.type === "spider" && mob.jump) {
            this.updateSpiderJump(mob, dt);
          } else if (mob.aggro) {
            this.clearHardcoreApproach(mob);
            const tileDistance = distance / CONFIG.TILE_SIZE;
            if (mob.type === "nailong") {
              if (mob.laughCooldown <= 0) {
                this.audio?.playNailongLaugh?.(mob);
                mob.laughCooldown = 4.5 + Math.random() * 2.5;
                mob.laughTimer = 3;
              }
              if (mob.fireBreath) {
                this.updateNailongFireBreath(mob, dt);
              } else if (mob.fireBreathCooldown <= 0 && distance <= NAILONG_FIRE_TRIGGER_TILES * CONFIG.TILE_SIZE) {
                this.startNailongFireBreath(mob, dx, dy);
                this.updateNailongFireBreath(mob, dt);
              }
            }
            if (mob.type === "nailong" && mob.fireBreath) {
              // Skip overlapping movement while channel-breathing fire.
            } else if (mob.type === "enderman" && this.tryEndermanBlink(mob, now)) {
              // Blinked.
            } else if (mob.type === "spider" && this.trySpiderJump(mob)) {
              this.updateSpiderJump(mob, dt);
            } else if (mob.type === "dark_lucian") {
              const firing = Boolean(mob.culling) || mob.cullingCooldown <= 0;
              this.updateCulling(mob, dt);
              if (firing && tileDistance > 1.15) this.moveMob(mob, dx, dy, dt);
            } else if (MOB_TYPES[mob.type]?.attack === "melee") {
              if (tileDistance > 1.15 || (mob.type === "enderman" &&
                this.world?.terrainAt?.(player.tileX, player.tileY) === TERRAIN.OCEAN)) {
                this.moveMob(mob, dx, dy, dt);
              } else if (now >= mob.attackAt && (mob.type !== "enderman" ||
                this.creaturePathClear(mob.x, mob.y, playerX, playerY, (x, y) => this.mobCanOccupy(x, y, mob)))) {
                mob.attackAt = now + 1000;
                this.damagePlayer(MOB_TYPES[mob.type]?.damage || 15, mob);
              }
            } else if (MOB_TYPES[mob.type]?.attack === "ranged") {
              if (tileDistance > 5.5) {
                this.moveMob(mob, dx, dy, dt);
              } else if (tileDistance > 0.35 && now >= mob.attackAt) {
                mob.attackAt = now + 1600;
                this.audio?.cue?.("bow", mob);
                this.spawnProjectile("enemy_arrow", "monster", mob.x, mob.y, playerX, playerY, MOB_TYPES[mob.type]?.damage || 25, 220, 7 * CONFIG.TILE_SIZE, mob.id);
              }
            }
          } else {
            if (mob.fireBreath) this.updateNailongFireBreath(mob, dt);
            if (mob.culling) this.updateCulling(mob, dt);
            if (mob.firstNightHunter && this.canMonsterAggro(mob) && !mob.culling && mob.cullingCooldown <= 0) {
              this.clearHardcoreApproach(mob);
              this.moveMob(mob, dx, dy, dt);
            } else if (this.shouldHardcoreApproach(mob, distance)) {
              this.hardcoreApproachMob(mob, dx, dy, now, dt);
            } else if (this.shouldSurvivalMonsterApproach(mob, distance, inView)) {
              this.hardcoreApproachMob(mob, dx, dy, now, dt, 0.45);
            } else {
              this.clearHardcoreApproach(mob);
              if (mob.type !== "dark_lucian") this.wanderMob(mob, now, dt);
            }
          }
        } else if (mob.type === "rattlesnake") {
          const hardcore = Boolean(this.isHardcore?.());
          const disguised = this.isDisguisedFromMob(mob, distance);
          if (mob.jump) {
            this.updateSpiderJump(mob, dt);
          } else if (!this.isDead && !this.isCreative?.() && !disguised && this.canMonsterAggro(mob)) {
            if (mob.provoked || (hardcore && inView)) {
              this.clearHardcoreApproach(mob);
              mob.aggro = true;
              mob.rattleWarning = true;
              if (distance <= CONFIG.TILE_SIZE * 3 && this.tryRattlesnakeLeap(mob)) {
                this.updateSpiderJump(mob, dt);
              } else if (distance > CONFIG.TILE_SIZE * 1.2) {
                this.moveMob(mob, dx, dy, dt * 1.15);
              } else if (now >= mob.attackAt) {
                mob.attackAt = now + 1100;
                this.damagePlayer(MOB_TYPES.rattlesnake.damage, mob);
              }
            } else if (distance <= CONFIG.TILE_SIZE * 3) {
              this.clearHardcoreApproach(mob);
              mob.aggro = true;
              mob.rattleWarning = true;
              if (this.tryRattlesnakeLeap(mob)) {
                this.updateSpiderJump(mob, dt);
              } else if (distance > CONFIG.TILE_SIZE * 1.2) {
                this.moveMob(mob, dx, dy, dt * 1.2);
              } else if (now >= mob.attackAt) {
                mob.attackAt = now + 1100;
                this.damagePlayer(MOB_TYPES.rattlesnake.damage, mob);
              }
            } else if (distance <= CONFIG.TILE_SIZE * 7) {
              this.clearHardcoreApproach(mob);
              mob.aggro = false;
              mob.rattleWarning = true;
              mob.moving = false;
              mob.dirX = dx;
              mob.dirY = dy;
              if ((mob.rattleHissCooldown || 0) <= 0) {
                mob.rattleHissCooldown = 1.6;
                this.audio?.cue?.("snakeHiss", mob);
              }
            } else {
              mob.aggro = false;
              mob.rattleWarning = false;
              if (hardcore && this.shouldHardcoreApproach(mob, distance)) {
                this.hardcoreApproachMob(mob, dx, dy, now, dt);
              } else {
                this.clearHardcoreApproach(mob);
                this.wanderMob(mob, now, dt);
              }
            }
          } else {
            mob.aggro = false;
            mob.rattleWarning = false;
            if (hardcore && !disguised && this.shouldHardcoreApproach(mob, distance)) {
              this.hardcoreApproachMob(mob, dx, dy, now, dt);
            } else {
              this.clearHardcoreApproach(mob);
              this.wanderMob(mob, now, dt);
            }
          }
        } else if (mob.type === "scorpion") {
          const hardcore = Boolean(this.isHardcore?.());
          const disguised = this.isDisguisedFromMob(mob, distance);
          mob.aggro = !this.isDead && !this.isCreative?.() && !disguised && inView && this.canMonsterAggro(mob) && (mob.provoked || hardcore);
          if (mob.aggro) {
            this.clearHardcoreApproach(mob);
            if (distance > CONFIG.TILE_SIZE * 5) {
              this.moveMob(mob, dx, dy, dt);
            } else if (now >= mob.attackAt) {
              mob.attackAt = now + 1500;
              this.audio?.cue?.("venomShot", mob);
              this.spawnProjectile("venom_sting", "monster", mob.x, mob.y, playerX, playerY,
                MOB_TYPES.scorpion?.damage ?? 12, 230, 5.2 * CONFIG.TILE_SIZE, mob.id);
            }
          } else if (hardcore && !disguised && this.shouldHardcoreApproach(mob, distance)) {
            this.hardcoreApproachMob(mob, dx, dy, now, dt);
          } else {
            this.clearHardcoreApproach(mob);
            this.wanderMob(mob, now, dt);
          }
        } else if (mob.tamed && mob.type === "wolf") {
          mob.aggro = false;
          mob.provoked = false;
          this.clearHardcoreApproach(mob);
          const target = this.findDogCombatTarget(mob, now);
          if (target) {
            const tdx = target.x - mob.x, tdy = target.y - mob.y;
            const tdist = Math.hypot(tdx, tdy);
            if (tdist > CONFIG.TILE_SIZE * 1.15) {
              this.moveMob(mob, tdx, tdy, dt * 1.25);
            } else if (now >= mob.attackAt) {
              mob.attackAt = now + DOG_ATTACK_COOLDOWN_MS;
              this.damageMob(target, DOG_ATTACK_DAMAGE, "dog");
            }
          } else if (!mob.staying && distance > CONFIG.TILE_SIZE * 2.2) {
            this.moveMob(mob, dx, dy, dt * 1.2);
          }
        } else if (mob.tamed && mob.type === "cow") {
          mob.aggro = false;
          mob.provoked = false;
          this.clearHardcoreApproach(mob);
        } else if (mob.tamed) {
          mob.aggro = false;
          mob.provoked = false;
          this.clearHardcoreApproach(mob);
          if (!mob.staying && distance > CONFIG.TILE_SIZE * 2.2) {
            this.moveMob(mob, dx, dy, dt * 1.15);
          }
        } else if (mob.type === "wolf" || mob.type === "hyena") {
          this.clearHardcoreApproach(mob);
          mob.aggro = !this.isDead && !this.isCreative?.() && Boolean(mob.provoked) && this.canMonsterAggro(mob);
          if (mob.aggro) {
            if (distance > CONFIG.TILE_SIZE * 1.15) this.moveMob(mob, dx, dy, dt);
            else if (now >= mob.attackAt) {
              mob.attackAt = now + 1000;
              this.damagePlayer(MOB_TYPES[mob.type]?.damage ?? 20, mob);
            }
          } else if (mob.type === "wolf" && inView) {
            const prey = this.findVisibleSheepForWolf(mob);
            if (prey) {
              const sdx = prey.x - mob.x, sdy = prey.y - mob.y;
              const sdist = Math.hypot(sdx, sdy);
              if (sdist > CONFIG.TILE_SIZE * 1.15) {
                this.moveMob(mob, sdx, sdy, dt);
              } else if (now >= mob.attackAt) {
                mob.attackAt = now + WOLF_SHEEP_COOLDOWN_MS;
                this.damageMob(prey, MOB_TYPES.wolf.damage, "wolf");
              }
            } else {
              this.wanderPackMob(mob, now, dt);
            }
          } else {
            this.wanderPackMob(mob, now, dt);
          }
        } else if (this.isHardcore?.()) {
          const disguised = this.isDisguisedFromMob(mob, distance);
          mob.aggro = !this.isDead && !disguised && inView && this.canMonsterAggro(mob);
          if (mob.aggro) {
            this.clearHardcoreApproach(mob);
            if (distance > CONFIG.TILE_SIZE * 1.15) this.moveMob(mob, dx, dy, dt);
            else if (now >= mob.attackAt) {
              mob.attackAt = now + 1000;
              this.damagePlayer(MOB_TYPES[mob.type]?.damage ?? 5, mob);
            }
          } else if (!disguised && this.shouldHardcoreApproach(mob, distance)) {
            this.hardcoreApproachMob(mob, dx, dy, now, dt);
          } else {
            this.clearHardcoreApproach(mob);
            this.wanderMob(mob, now, dt);
          }
        } else {
          this.clearHardcoreApproach(mob);
          if (now < mob.fleeUntil) {
            this.moveMob(mob, -dx, -dy, dt);
          } else {
            this.wanderMob(mob, now, dt);
          }
        }

        if (!mob.dying && !mob.portalFrozen && activeWind && this.isSandstormAt?.(mob.x, mob.y)) {
          this.applyWindDisplacement?.(mob, activeWind.x * dt, activeWind.y * dt);
        }
      }

      this.resolveMobCollisions();
      this.updateSpawner(dt);
    },

    updateCulling(mob, dt) {
      if (!mob.culling && mob.cullingCooldown <= 0) {
        // Stratified random timing keeps continuous rain without synchronized rows.
        const times = this.cullingTimes();
        this.audio?.cue?.("burst", mob);
        mob.culling = { age: 0, index: 0, times };
        mob.cullingCooldown = 20;
      }
      const cast = mob.culling;
      if (!cast) return;
      cast.age += dt;
      while (cast.index < cast.times.length && cast.times[cast.index] <= cast.age + 1e-9) {
        cast.index++;
        // Follow the player's current direction; each bullet keeps its own trajectory.
        this.fireCullingShot("monster", mob, this.player, mob.id);
      }
      if (cast.index >= cast.times.length) mob.culling = null;
    },

    cullingTimes() {
      const last = CULLING_SHOTS - 1;
      return Array.from({ length: CULLING_SHOTS }, (_, i) =>
        i === 0 ? 0 : i === last ? CULLING_SECONDS : (i + (Math.random() - 0.5) * 0.8) * CULLING_SECONDS / last);
    },

    fireCullingShot(owner, source, target, sourceMobId = null) {
      const dx = target.x - source.x, dy = target.y - source.y;
      const length = Math.hypot(dx, dy) || 1;
      const ux = dx / length, uy = dy / length;
      const offset = (Math.random() - 0.5) * CONFIG.TILE_SIZE * 0.5;
      const x = source.x - uy * offset, y = source.y + ux * offset;
      const projectile = this.spawnProjectile("culling_bullet", owner, x, y, x + ux * 100, y + uy * 100,
        10, (170 + Math.random() * 20) * 1.5, 12 * CONFIG.TILE_SIZE, sourceMobId);
      if (owner === "monster") projectile.skill = "culling";
    },

    spawnFirstNightLucian(force = false) {
      if (this.world?.depth) return false;
      if (this.isCreative()) return false;
      const firstNight = (this.clock.day === 1 && this.clock.hours >= 20) || (this.clock.day === 2 && this.clock.hours < 6);
      if (this.firstNightLucianSpawned || !firstNight || (!force && this.clock.day === 1 && this.clock.hours < this.firstNightLucianHour)) return false;
      if (!force && (this.elapsed || 0) < (this.nextFirstNightLucianAttempt || 0)) return false;
      this.nextFirstNightLucianAttempt = (this.elapsed || 0) + 0.5;
      // Reserve one encounter, but never bypass visibility, light or geometry.
      for (const radius of [13, 14, 15, 16]) for (let n = 0; n < 64; n++) {
        const angle = n * Math.PI / 32, tx = this.player.tileX + Math.round(Math.cos(angle) * radius), ty = this.player.tileY + Math.round(Math.sin(angle) * radius);
        const x = (tx + 0.5) * CONFIG.TILE_SIZE, y = (ty + 0.5) * CONFIG.TILE_SIZE;
        if (this.isMobInView({ x, y }) || this.isPositionLitBySource(x, y) || !this.monsterSpawnAllowed(tx, ty, true)) continue;
        if (Math.hypot(x - this.player.x, y - this.player.y) < CONFIG.TILE_SIZE * 1.2 || this.world.waterDepthAt(tx, ty) !== 0 || !this.mobCanOccupy(x, y)) continue;
        if (this.mobs.some(m => !m.dying && Math.hypot(m.x - x, m.y - y) < CONFIG.TILE_SIZE)) continue;
        if (!this.canMonsterAggro({ x, y }) || !this.creaturePathClear(this.player.x, this.player.y, x, y, (px, py) => this.mobCanOccupy(px, py))) continue;
        const mob = this.spawnNaturalMonster("dark_lucian", tx, ty);
        if (!mob) continue;
        this.firstNightLucianSpawned = true;
        mob.firstNightHunter = true;
        mob.cullingCooldown = 0;
        return true;
      }
      return false;
    },

    clearHardcoreApproach(mob) {
      mob.approachingPlayer = false;
      mob.approachDetourUntil = 0;
      mob.approachDetourSign = 0;
    },

    shouldHardcoreApproach(mob, distance) {
      return Boolean(
        this.isHardcore?.() &&
        !this.isDead &&
        !this.isDisguisedFromMob(mob, distance) &&
        mob?.type !== "wolf" &&
        mob?.type !== "hyena" &&
        !mob?.tamed &&
        this.canMonsterAggro(mob) &&
        distance > CONFIG.TILE_SIZE * 1.15
      );
    },

    shouldSurvivalMonsterApproach(mob, distance, inView = this.isMobInView(mob)) {
      return Boolean(
        !this.isHardcore?.() &&
        !this.isCreative?.() &&
        !this.isDead &&
        !this.isDisguisedFromMob(mob, distance) &&
        mob?.monster &&
        !inView &&
        this.canMonsterAggro(mob) &&
        distance > CONFIG.TILE_SIZE * 1.15 &&
        distance <= CONFIG.MONSTER_APPROACH_RADIUS * CONFIG.TILE_SIZE
      );
    },

    hardcoreApproachMob(mob, dx, dy, now, dt, speedScale = 1) {
      const distance = Math.hypot(dx, dy) || 1;
      const baseAngle = Math.atan2(dy, dx);
      const detouring = (mob.approachDetourUntil || 0) > now;
      const facingAway = (mob.dirX * dx + mob.dirY * dy) <= 0;
      if (!detouring && (!mob.approachingPlayer || now >= (mob.approachDecisionAt || 0) || facingAway)) {
        const offset = (Math.random() - 0.5) * (Math.PI / 3);
        mob.dirX = Math.cos(baseAngle + offset);
        mob.dirY = Math.sin(baseAngle + offset);
        mob.approachDecisionAt = now + 600 + Math.random() * 600;
        mob.approachingPlayer = true;
      }
      const prevX = mob.x;
      const prevY = mob.y;
      const stepDt = dt * speedScale;
      const moved = this.moveMob(mob, mob.dirX, mob.dirY, stepDt);
      const expectedStep = mob.speed * stepDt * this.weatherSpeed(mob);
      const forwardProgress = ((mob.x - prevX) * dx + (mob.y - prevY) * dy) / distance;
      const stalledTowardPlayer = !detouring && expectedStep > 1e-6 && forwardProgress < expectedStep * 0.25;
      if (!moved || stalledTowardPlayer) {
        if (detouring && !moved && mob.approachDetourSign) mob.approachDetourSign *= -1;
        else if (!mob.approachDetourSign) mob.approachDetourSign = Math.random() < 0.5 ? 1 : -1;
        const detourAngle = baseAngle + mob.approachDetourSign * (Math.PI / 2);
        mob.dirX = Math.cos(detourAngle);
        mob.dirY = Math.sin(detourAngle);
        mob.approachDetourUntil = now + 900;
        mob.approachDecisionAt = mob.approachDetourUntil;
        mob.approachingPlayer = true;
      } else if (!detouring) {
        mob.approachDetourSign = 0;
      }
    },

    wanderMob(mob, now, dt) {
      if (now >= mob.nextDecisionAt) {
        mob.nextDecisionAt = now + 900 + Math.random() * 1800;
        const angle = Math.random() * Math.PI * 2;
        mob.dirX = Math.cos(angle);
        mob.dirY = Math.sin(angle);
      }
      if (Math.abs(mob.dirX) + Math.abs(mob.dirY) > 0.05) {
        this.moveMob(mob, mob.dirX, mob.dirY, dt);
      }
    },

    wanderPackMob(mob, now, dt) {
      if (!mob.packId) {
        this.wanderMob(mob, now, dt);
        return;
      }
      let sumX = 0, sumY = 0, count = 0;
      let leader = null;
      for (const other of this.mobs) {
        if (other.dying || other.tamed || other.type !== mob.type || other.packId !== mob.packId) continue;
        sumX += other.x;
        sumY += other.y;
        count += 1;
        if (!leader || other.id < leader.id) leader = other;
      }
      if (count > 1) {
        const cx = sumX / count, cy = sumY / count;
        const dist = Math.hypot(cx - mob.x, cy - mob.y);
        if (dist > PACK_COHESION_TILES * CONFIG.TILE_SIZE) {
          mob.dirX = cx - mob.x;
          mob.dirY = cy - mob.y;
          this.moveMob(mob, mob.dirX, mob.dirY, dt);
          return;
        }
        if (leader && leader !== mob && Math.abs(leader.dirX) + Math.abs(leader.dirY) > 0.05) {
          if (now >= mob.nextDecisionAt) {
            mob.nextDecisionAt = now + 700 + Math.random() * 900;
            mob.dirX = leader.dirX * 0.8 + (Math.random() - 0.5) * 0.4;
            mob.dirY = leader.dirY * 0.8 + (Math.random() - 0.5) * 0.4;
          }
          this.moveMob(mob, mob.dirX, mob.dirY, dt);
          return;
        }
      }
      this.wanderMob(mob, now, dt);
    },

    findVisibleSheepForWolf(wolf) {
      let best = null, bestDist = Infinity;
      for (const mob of this.mobs) {
        if (mob.dying || mob.tamed || mob.type !== "sheep" || mob.health <= 0) continue;
        if (!this.isMobInView(mob)) continue;
        const dist = Math.hypot(mob.x - wolf.x, mob.y - wolf.y);
        if (dist < bestDist) {
          bestDist = dist;
          best = mob;
        }
      }
      return best;
    },

    findDogCombatTarget(dog, now) {
      const aliveValid = m => m && m !== dog && !m.dying && !m.tamed && !m.portalFrozen && !m.bossDormant && m.health > 0 && this.isWithinMobRange(m.x, m.y);
      if (this.lastPlayerAttacker && now - this.lastPlayerAttacker.at <= 6000) {
        const attacker = this.mobs.find(m => m.id === this.lastPlayerAttacker.mobId);
        if (aliveValid(attacker)) return attacker;
      }
      let bestAggro = null, bestDist = 14 * CONFIG.TILE_SIZE;
      for (const mob of this.mobs) {
        if (!aliveValid(mob) || !mob.aggro) continue;
        const d = Math.hypot(mob.x - this.player.x, mob.y - this.player.y);
        if (d < bestDist) {
          bestDist = d;
          bestAggro = mob;
        }
      }
      if (bestAggro) return bestAggro;
      if (this.lastPlayerAttackTarget && now - this.lastPlayerAttackTarget.at <= 8000) {
        const target = this.mobs.find(m => m.id === this.lastPlayerAttackTarget.mobId);
        if (aliveValid(target)) return target;
      }
      return null;
    },

    startNailongFireBreath(mob, dx, dy) {
      const length = Math.hypot(dx, dy);
      const ux = length > 1e-6 ? dx / length : 0;
      const uy = length > 1e-6 ? dy / length : 1;
      mob.fireBreath = {
        dx: ux,
        dy: uy,
        elapsed: 0,
        duration: NAILONG_FIRE_DURATION,
        spreadDuration: NAILONG_FIRE_SPREAD_DURATION,
        maxLength: NAILONG_FIRE_RANGE_TILES * CONFIG.TILE_SIZE,
        startHalfWidth: NAILONG_FIRE_START_HALF_WIDTH,
        endHalfWidth: NAILONG_FIRE_END_HALF_WIDTH,
        length: 0,
        endX: mob.x,
        endY: mob.y,
        hitIds: new Set(),
      };
      mob.fireBreathCooldown = NAILONG_FIRE_COOLDOWN;
      this.audio?.cue?.("fireBreath", mob);
    },

    updateNailongFireBreath(mob, dt) {
      const breath = mob.fireBreath;
      if (!breath) return;
      breath.elapsed = Math.min(breath.duration, breath.elapsed + dt);
      const maxLength = breath.maxLength || NAILONG_FIRE_RANGE_TILES * CONFIG.TILE_SIZE;
      const spread = Math.min(1, breath.elapsed / (breath.spreadDuration || NAILONG_FIRE_SPREAD_DURATION));
      const targetLength = maxLength * spread;
      let length = 0;
      this.withCollisionTiles(() => {
        for (let step = 2; step <= targetLength; step += 2) {
          const px = mob.x + breath.dx * step;
          const py = mob.y + breath.dy * step;
          if (this.groundAreaBlocked(px - 2, py - 2, px + 2, py + 2)) break;
          length = step;
        }
      });
      breath.length = length;
      breath.endX = mob.x + breath.dx * length;
      breath.endY = mob.y + breath.dy * length;

      if (length > 0) {
        const startHalf = breath.startHalfWidth ?? NAILONG_FIRE_START_HALF_WIDTH;
        const endHalf = breath.endHalfWidth ?? NAILONG_FIRE_END_HALF_WIDTH;
        const hitsFlame = (tx, ty, bodyRadius) => {
          const rx = tx - mob.x;
          const ry = ty - mob.y;
          const proj = rx * breath.dx + ry * breath.dy;
          if (proj < -bodyRadius || proj > length + bodyRadius) return false;
          const clamped = Math.max(0, Math.min(length, proj));
          const cx = mob.x + breath.dx * clamped;
          const cy = mob.y + breath.dy * clamped;
          const flameHalf = startHalf + (clamped / maxLength) * (endHalf - startHalf);
          return Math.hypot(tx - cx, ty - cy) <= flameHalf + bodyRadius;
        };
        for (const other of this.mobs) {
          if (other === mob || other.dying || other.health <= 0 || other.portalFrozen || breath.hitIds.has(other.id)) continue;
          if (hitsFlame(other.x, other.y, 7)) {
            breath.hitIds.add(other.id);
            this.damageMob(other, NAILONG_FIRE_DAMAGE, "monster");
            this.audio?.cue?.("scorch", other);
          }
        }
        if (!this.isDead && !this.isCreative() && !this.player.portalFrozen && this.player.health > 0 &&
            !breath.hitIds.has("player") &&
            hitsFlame(this.player.x, this.player.y, 6)) {
          breath.hitIds.add("player");
          this.damagePlayer(NAILONG_FIRE_DAMAGE, { name: mob.name, type: mob.type, skill: "fire_breath" });
          this.audio?.cue?.("burn");
        }
      }

      if (breath.elapsed >= breath.duration - 1e-9) mob.fireBreath = null;
    },

    beginMobDeath(mob, source = "player") {
      if (!mob || mob.dying || mob.portalFrozen) return;
      mob.dying = true;
      mob.fireBreath = null;
      mob.laughTimer = 0;
      this.audio?.cue?.(mob.monster ? "monsterDeath" : "animalDeath", mob);
      if (this.world?.depth && !this.isHardcore?.() && mob.monster && !mob.fromCage && ["player", "smite", "ignite"].includes(source)) {
        this.world.kills = (this.world.kills || 0) + 1;
        if (this.world.kills >= 2) {
          this.world.kills = 0;
          this.world.quietUntil = this.clock.day * 24 + this.clock.hours + 6;
        }
      }
      mob.deathSource = source;
      mob.health = 0;
      mob.deathStartedAt = performance.now();
      mob.aggro = false;
      mob.jump = null;
      mob.moving = false;
      mob.fleeUntil = 0;
    },

    finishMobDeath(mob) {
      const definition = MOB_TYPES[mob.type];
      const tx = Math.floor(mob.x / CONFIG.TILE_SIZE);
      const ty = Math.floor(mob.y / CONFIG.TILE_SIZE);
      if (definition && mob.deathSource !== "sun" && mob.deathSource !== "rain" && mob.deathSource !== "self_explode") {
        const copies = mob.deathSource === "smite" ? 2 : 1;
        for (let copy = 0; copy < copies; copy++) {
          for (const [itemId, count] of definition.drops) {
            this.spawnDrop(itemId, count, tx, ty);
          }
        }
      }
      if (mob.saddled && mob.deathSource !== "self_explode") {
        this.spawnDrop("mount_saddle", 1, tx, ty);
      }
      if (mob.plowed && mob.deathSource !== "self_explode") {
        this.spawnDrop("stone_plow", 1, tx, ty);
      }
      if (mob.id === this.mountedCamelId) {
        this.dismountCamel?.(true);
      }
      if (mob.type === "desert_lord") {
        this.onDesertVaultBossDefeated?.(mob);
      }
      const index = this.mobs.indexOf(mob);
      if (index >= 0) this.mobs.splice(index, 1);
    },

    mobDamageMultiplier(mob) {
      return this.summoner?.damageMultiplier(mob) ?? 1;
    },

    damageMob(mob, amount, source = "player") {
      if (!mob || mob.dying || mob.portalFrozen) return;
      const now = performance.now();
      let effective = amount * this.mobDamageMultiplier(mob);
      if (mob.type === "turtle" && mob.shellUntil > now) {
        effective *= 0.5;
        this.audio?.cue?.("deflect", mob);
      }
      const capped = this.clampBossDamage ? this.clampBossDamage(mob, effective) : effective;
      if (capped <= 0) {
        mob.hitFlashUntil = now + 80;
        return;
      }
      mob.health = Math.max(0, mob.health - capped);
      mob.hitFlashUntil = now + 160;
      if (this.audio) {
        if (mob.monster) this.audio.playMonsterHurt(mob);
        else this.audio.playAnimalHurt(mob);
      }
      const fromPlayer = source === "player" || source === "smite";
      if (fromPlayer && !mob.tamed && !this.isCreative()) {
        this.lastPlayerAttackTarget = { mobId: mob.id, at: now };
      }
      if (mob.type === "turtle" && mob.health > 0) {
        mob.shellUntil = now + 8000;
        mob.fleeUntil = now + 8000;
        if (!this.isHardcore?.()) mob.aggro = false;
        this.audio?.cue?.("shellRetract", mob);
        return;
      }
      if (mob.type === "crab" && mob.health > 0) {
        mob.crabFleeUntil = now + 8000;
        mob.fleeUntil = now + 8000;
        if (!this.isHardcore?.()) mob.aggro = false;
        this.audio?.cue?.("flee", mob);
        return;
      }
      if (mob.type === "pufferfish" && mob.health > 0) {
        mob.puffed = true;
        mob.puffedUntil = now + 4000;
      }
      if (source === "cactus" || source === "acupressure_mat") {
        if (mob.health <= 0) this.beginMobDeath(mob, source);
        return;
      }
      if (this.isCreative()) {
        mob.provoked = false; mob.aggro = false; mob.fleeUntil = 0;
      } else if (source === "wolf") {
        if (mob.type === "sheep" && !mob.tamed) {
          mob.fleeUntil = now + 1800;
        }
      } else if (source === "predator") {
        if (mob.type === "small_fish") {
          const fleeUntil = now + 3200;
          for (const ally of this.mobs) {
            if (ally.dying || ally.type !== "small_fish") continue;
            if (ally === mob || (mob.packId && ally.packId === mob.packId)) {
              ally.fleeUntil = fleeUntil;
            }
          }
        }
      } else if (mob.type === "swordfish" && fromPlayer && mob.health > 0) {
        this.startSwordfishDash(mob, this.player.x - mob.x, this.player.y - mob.y);
      } else if (mob.type === "shark" || mob.type === "glow_jellyfish" || mob.type === "anglerfish" || mob.type === "scorpion" || mob.type === "rattlesnake") {
        if (FISH_PREDATORS.has(mob.type) && !mob.provoked) mob.attackAt = 0;
        mob.provoked = true;
        mob.aggro = this.canMonsterAggro(mob);
      } else if (mob.type === "small_fish" && !mob.tamed) {
        const dx = mob.x - this.player.x;
        const dy = mob.y - this.player.y;
        const fleeUntil = now + 3200;
        if (mob.health > 0 && !(mob.fleeUntil > now)) this.audio?.cue?.("flee", mob);
        for (const ally of this.mobs) {
          if (ally.dying || ally.type !== "small_fish") continue;
          if (ally === mob || (mob.packId && ally.packId === mob.packId)) {
            ally.dirX = ally === mob ? dx : ally.x - this.player.x;
            ally.dirY = ally === mob ? dy : ally.y - this.player.y;
            ally.fleeUntil = fleeUntil;
          }
        }
      } else if (MOB_TYPES[mob.type]?.packAggro && !mob.tamed) {
        if (fromPlayer) {
          const packId = mob.packId;
          for (const ally of this.mobs) {
            if (ally.dying || ally.tamed || ally.type !== mob.type) continue;
            if (ally === mob || (packId && ally.packId === packId)) {
              ally.provoked = true;
              ally.aggro = this.canMonsterAggro(ally);
            }
          }
        }
      } else if (mob.type === "enderman") {
        // Friendly fire can hurt this mob, but only the player provokes it.
        if (fromPlayer) this.provokeEnderman(mob);
      } else if (mob.monster || (this.isHardcore?.() && !mob.tamed)) {
        mob.provoked = true;
        mob.aggro = this.canMonsterAggro(mob);
      } else if (!mob.tamed) {
        const dx = mob.x - this.player.x;
        const dy = mob.y - this.player.y;
        mob.dirX = dx;
        mob.dirY = dy;
        if (mob.health > 0 && !(mob.fleeUntil > now)) this.audio?.cue?.("flee", mob);
        mob.fleeUntil = now + 2600;
      }
      if (mob.health <= 0) {
        this.beginMobDeath(mob, source);
      }
    },

    damagePlayer(amount, attacker = null) {
      if (this.isDead || this.player.portalFrozen) return;
      const interrupted = this.summoner?.finishTeleport(false);
      if (this.isCreative() || this.player.summonerShielded || this.player.hammerInvincible || this.hammerCharge) return;
      const now = performance.now();
      const attackerId = attacker?.id ?? attacker?.mobId ?? null;
      if (attackerId != null) {
        this.lastPlayerAttacker = { mobId: attackerId, at: now };
      }
      const mount = this.getMountedMob?.() || this.getMountedCamel?.();
      if (mount && amount > 0 && mount.health > 0) {
        const mountName = MOB_TYPES[mount.type]?.name || "坐骑";
        const absorbed = Math.min(mount.health, amount);
        mount.health = Math.max(0, mount.health - absorbed);
        mount.hitFlashUntil = now + 160;
        this.audio?.playAnimalHurt?.(mount);
        const overflow = amount - absorbed;
        if (mount.health <= 0) {
          this.dismountCamel?.(true);
          this.beginMobDeath(mount, "monster");
          this.showToast("坐骑" + mountName + "已阵亡！", 2000);
        } else {
          this.showToast(mountName + "承受了 " + Math.round(absorbed) + " 点伤害", 1100);
        }
        amount = overflow;
        if (amount <= 0) return;
      }
      const shield = this.passiveSlot("shield");
      if (shield && amount > 0 && this.player.health > 0) {
        amount *= 0.5;
        this.audio?.cue?.("shield");
        this.wearAccessory(shield, 1);
      }
      this.player.takeDamage(amount, {
        type: attacker ? (attacker.type === "acupressure_mat" ? "acupressure_mat" : "monster") : "unknown",
        name: attacker?.name,
        monsterType: attacker?.type,
        skill: attacker?.skill,
      });
      if (this.audio) this.audio.playPlayerHurt();
      if (!interrupted) this.showToast("受到 " + amount + " 点伤害");
    },

    /**
     * Spawn a projectile with a velocity and range. `sourceMobId` lets a
     * monster arrow ignore the archer that fired it while still hitting any
     * other creature.
     */
    spawnProjectile(type, owner, x, y, targetX, targetY, damage, speed, range, sourceMobId = null) {
      const dx = targetX - x;
      const dy = targetY - y;
      const length = Math.hypot(dx, dy) || 1;
      const vx = (dx / length) * speed, vy = (dy / length) * speed;
      const projectile = {
        id: ++this.mobSequence,
        type,
        owner,
        sourceMobId,
        sourceName: (sourceMobId == null ? null : this.mobs.find(mob => mob.id === sourceMobId)?.name) ||
          (owner === "monster" ? "未知怪物" : null),
        x,
        y,
        vx,
        vy,
        speed: Math.hypot(vx, vy),
        damage,
        range,
        traveled: 0,
      };
      this.projectiles.push(projectile);
      if (type === "culling_bullet") {
        const distance = Math.hypot(x - this.player.x, y - this.player.y);
        const volume = Math.max(0, 1 - distance / (CONFIG.TILE_SIZE * 18));
        this.audio?.playHolyGunShot?.(volume, projectile);
      }
      return projectile;
    },

    isProjectileBlocked(tx, ty) {
      return this.isGroundBlockedForCreature(tx, ty);
    },

    projectilePathBlocked(x1, y1, x2, y2, projectile) {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy)));
      // Empty sweeps can skip the one-pixel samples. Keep sampling near a
      // blocker, and avoid scanning a large rectangle for a long diagonal.
      const extent = CONFIG.TILE_SIZE * 2;
      if (steps > 1 && Math.abs(dx) <= extent && Math.abs(dy) <= extent && !this.groundAreaBlocked(
        Math.min(x1, x1 + dx) - 0.5, Math.min(y1, y1 + dy) - 0.5,
        Math.max(x1, x1 + dx) + 0.5, Math.max(y1, y1 + dy) + 0.5
      )) return false;
      for (let step = 0; step <= steps; step += 1) {
        const t = step / steps;
        const x = x1 + dx * t, y = y1 + dy * t;
        if (this.groundAreaBlocked(x - 0.5, y - 0.5, x + 0.5, y + 0.5)) {
          if (projectile) this.audio?.field?.impact(this, projectile, x, y);
          return true;
        }
      }
      return false;
    },

    segmentHitsCircle(x1, y1, dx, dy, lengthSquared, cx, cy, radius) {
      const t = lengthSquared > 0
        ? Math.max(0, Math.min(1, ((cx - x1) * dx + (cy - y1) * dy) / lengthSquared))
        : 0;
      const closestX = x1 + dx * t;
      const closestY = y1 + dy * t;
      return Math.hypot(closestX - cx, closestY - cy) <= radius;
    },

    /**
     * Advance all projectiles. Uses swept sampling of the whole segment so a
     * very fast projectile cannot skip over a blocking tile in one frame.
     */
    updateProjectiles(dt) {
      const projectiles = this.projectiles;
      if (!projectiles.length) return;
      this.withCollisionTiles(() => {
        // Resolve newest shots first as before, while preserving the draw
        // order of surviving shots without shifting the array on each hit.
        let write = projectiles.length;
        for (let i = projectiles.length - 1; i >= 0; i--) {
          const projectile = projectiles[i];
          if (this.advanceProjectile(projectile, dt)) projectiles[--write] = projectile;
        }
        if (write) {
          projectiles.copyWithin(0, write);
          projectiles.length -= write;
        }
      });
    },

    advanceProjectile(projectile, dt) {
      const { x, y, vx, vy, damage, range } = projectile;
      const speed = projectile.speed ?? Math.hypot(vx, vy);
      const travelTime = speed > 0 ? Math.min(dt, Math.max(0, range - projectile.traveled) / speed) : dt;
      const stepX = vx * travelTime, stepY = vy * travelTime;
      const nextX = x + stepX, nextY = y + stepY;
      projectile.traveled += Math.hypot(stepX, stepY);
      if (this.projectilePathBlocked(x, y, nextX, nextY, projectile)) return false;

      const dx = nextX - x, dy = nextY - y;
      const lengthSquared = dx * dx + dy * dy;
      const left = Math.min(x, nextX) - 11, right = Math.max(x, nextX) + 11;
      const top = Math.min(y, nextY) - 11, bottom = Math.max(y, nextY) + 11;
      const fromPlayer = projectile.owner === "player";
      for (const mob of this.mobs) {
        if (mob.dying || mob.health <= 0 || mob.portalFrozen || (!fromPlayer && mob.id === projectile.sourceMobId)) continue;
        if (fromPlayer && mob.id === this.mountedCamelId) continue;
        if (mob.x < left || mob.x > right || mob.y < top || mob.y > bottom) continue;
        if (this.segmentHitsCircle(x, y, dx, dy, lengthSquared, mob.x, mob.y, 11)) {
          if (projectile.type === "venom_bolt") {
            mob.slowFactor = 0.5;
            mob.slowUntil = performance.now() + 6000;
            this.audio?.cue?.("venomHit", mob);
            this.spawnDesertVfx?.("venom_splash", nextX, nextY);
          }
          this.damageMob(mob, damage, fromPlayer ? "player" : "monster");
          return false;
        }
      }
      const player = this.player;
      if (!fromPlayer && !this.isCreative() && !this.isDead && !player.portalFrozen && !this.hammerCharge && !player.hammerInvincible && player.health > 0 &&
          player.x >= left && player.x <= right && player.y >= top && player.y <= bottom &&
          this.segmentHitsCircle(x, y, dx, dy, lengthSquared, player.x, player.y, 10)) {
        const prevMounted = this.mountedCamelId;
        this.damagePlayer(damage, { id: projectile.sourceMobId, name: projectile.sourceName || "未知怪物", skill: projectile.skill });
        if (projectile.type === "venom_sting" && !prevMounted) {
          player.applySlow?.(0.5, 0.5);
          this.audio?.cue?.("venomHit", player);
          this.spawnDesertVfx?.("venom_splash", nextX, nextY);
          this.showToast?.("被蝎子毒刺命中！移速降低 50%", 1800);
        }
        return false;
      }
      projectile.x = nextX;
      projectile.y = nextY;
      return projectile.traveled < range;
    },

    findMobAtPointer(worldX, worldY) {
      return this.mobs.find((mob) =>
        !mob.dying &&
        mob.id !== this.mountedCamelId &&
        (mob.type === "enderman" ? this.endermanHitTest(mob, { x: worldX, y: worldY }) :
          Math.hypot(mob.x - worldX, mob.y - worldY) < 14) &&
        Math.hypot(mob.x - this.player.x, mob.y - this.player.y) <= 2.6 * CONFIG.TILE_SIZE
      ) || null;
    },
  });
})();
