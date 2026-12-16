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

  Object.assign(Wilds.Game.prototype, {
    applyDaylightDamage(dt) {
      if (dt <= 0 || this.world?.depth || this.weatherAt() === "storm") return;
      const now = performance.now();
      for (const mob of this.mobs) {
        if (!mob.monster || mob.dying || mob.portalFrozen || this.closedRoomAtPosition(mob.x, mob.y)) continue;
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
      };
      this.mobs.push(mob);
      return mob;
    },

    invalidateRooms() { this.roomTopologyDirty = true; },

    noteRoomFixtureChange(object, added) {
      const count = this.placedObjects.size;
      if (this.roomTopologyDirty || !this.roomIndex || this.roomObjectCount !== count + (added ? -1 : 1) ||
          object.type === "roof" || Wilds.Buildings.isBlocking(object)) {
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

    monsterSpawnAllowed(tx, ty, knownUnlit = false) {
      if (this.world?.depth && (this.world.terrainAt(tx, ty) !== TERRAIN.ROCK ||
          this.isMobInView({ x: (tx + 0.5) * CONFIG.TILE_SIZE, y: (ty + 0.5) * CONFIG.TILE_SIZE }))) return false;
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
        if (monster && !this.monsterSpawnAllowed(tx, ty)) continue;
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

    spawnAquaticPopulation() {
      const S = CONFIG.TILE_SIZE;
      const scale = this.mobDensityScale();
      for (const [type, baseLimit] of [["small_fish", 6], ["shark", 2]]) {
        const limit = baseLimit * scale;
        if (this.mobs.filter(m => m.type === type && !m.dying).length >= limit || Math.random() > 0.55) continue;
        for (let attempt = 0; attempt < 40; attempt++) {
          const angle = Math.random() * Math.PI * 2, radius = 13 + Math.random() * (CONFIG.MOB_ACTIVE_RADIUS - 13);
          const tx = this.player.tileX + Math.round(Math.cos(angle) * radius);
          const ty = this.player.tileY + Math.round(Math.sin(angle) * radius);
          const wx = (tx + 0.5) * S, wy = (ty + 0.5) * S;
          if (!this.isWithinMobRange(wx, wy)) continue;
          if (Math.abs(wx - this.player.x) <= CONFIG.VIEW_WIDTH / 2 && Math.abs(wy - this.player.y) <= CONFIG.VIEW_HEIGHT / 2) continue;
          if (this.mobCanOccupy(wx, wy, { aquatic: true })) { this.spawnMob(type, tx, ty); break; }
        }
      }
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
      this.updateCage(dt);
      if (this.world?.depth && !this.isHardcore?.() && this.world.quietUntil > this.clock.day * 24 + this.clock.hours) return;
      this.mobSpawnTimer -= dt;
      if (this.mobSpawnTimer > 0) return;
      const scale = this.mobDensityScale();
      this.mobSpawnTimer = 0.8 / scale;
      if (!this.world?.depth) this.spawnAquaticPopulation();

      let visibleAnimals = 0;
      let visibleMonsters = 0;
      let totalAnimals = 0;
      let totalMonsters = 0;
      for (const mob of this.mobs) {
        if (!mob.monster && !mob.aquatic) {
          totalAnimals += 1;
          if (this.isMobInView(mob)) visibleAnimals += 1;
        } else if (mob.monster && !mob.fromCage) {
          totalMonsters += 1;
          if (this.isMobInView(mob)) visibleMonsters += 1;
        }
      }

      const animalTarget = this.animalTarget * scale;
      const monsterTarget = this.monsterTarget * scale;
      const caveMonsterCap = this.isHardcore?.() ? 15 : 2;
      const monsterVisibleTarget = this.world?.depth ? Math.max(monsterTarget, caveMonsterCap) : monsterTarget;

      if (
        !this.world?.depth && visibleAnimals < animalTarget &&
        totalAnimals < animalTarget * 2 &&
        Math.random() < 0.85
      ) {
        const spot = this.findMobSpawnTile(false);
        if (spot) {
          const types = ["sheep", "algorithm_chicken", "pig", "cow"];
          this.spawnMob(types[Math.floor(Math.random() * types.length)], spot.tx, spot.ty);
        }
      }

      if (
        visibleMonsters < monsterVisibleTarget &&
        totalMonsters < (this.world?.depth ? caveMonsterCap : monsterTarget * 2) &&
        Math.random() < 0.8
      ) {
        const spot = this.findMobSpawnTile(true);
        if (spot) {
          const x = (spot.tx + 0.5) * CONFIG.TILE_SIZE;
          const y = (spot.ty + 0.5) * CONFIG.TILE_SIZE;
          this.spawnNaturalMonster(
            this.rollMonsterType({ allowEnderman: !this.isOpenAirRainAt(x, y) }),
            spot.tx,
            spot.ty
          );
        }
      }
    },

    rollMonsterType(options = {}) {
      const night = this.lucianNightKey();
      const available = !this.lucianSpawnNights?.has(night) && !(night === 1 && !this.firstNightLucianSpawned);
      const allowEnderman = options?.allowEnderman !== false;
      const total = 27 + (allowEnderman ? 4 : 0) + (available ? 1 : 0);
      let roll = Math.random() * total;
      if (roll < 10) return "zombie";
      if ((roll -= 10) < 8) return "savage_archer";
      if ((roll -= 8) < 5) return "spider";
      if ((roll -= 5) < 4) return "nailong";
      if (allowEnderman) {
        if ((roll -= 4) < 4) return "enderman";
        return "dark_lucian";
      }
      return "dark_lucian";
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
      const halfWidth = 5;
      const minTileX = Math.floor((x - halfWidth) / CONFIG.TILE_SIZE);
      const maxTileX = Math.floor((x + halfWidth) / CONFIG.TILE_SIZE);
      const minTileY = Math.floor((y - 5) / CONFIG.TILE_SIZE);
      const maxTileY = Math.floor((y + 6) / CONFIG.TILE_SIZE);
      for (let ty = minTileY; ty <= maxTileY; ty += 1) {
        for (let tx = minTileX; tx <= maxTileX; tx += 1) {
          if (this.world.depth && this.world.terrainAt(tx, ty) === TERRAIN.LAVA &&
            (!mob || Math.floor(mob.x / CONFIG.TILE_SIZE) !== tx || Math.floor(mob.y / CONFIG.TILE_SIZE) !== ty)) return false;
          const water = this.world.terrainAt(tx, ty) === TERRAIN.OCEAN;
          // Endermen fear both shallow and deep water, including supported water tiles.
          if (mob?.type === "enderman" && water && !waterExposedEnderman) return false;
          const depth = water ? (this.world.waterDepthAt?.(tx, ty) ?? 2) : 0;
          if (mob?.aquatic
            ? !mob.portalLandEscape && !hardcoreAquaticLand && (depth !== 2 || this.hasWaterSupport(tx, ty))
            : depth === 2 && !this.hasWaterSupport(tx, ty) && !mob?.deepWaterEscape && !waterExposedEnderman) return false;
        }
      }
      return true;
    },

    // Move a mob toward (dx,dy), sliding along an obstacle axis if the full
    // diagonal is blocked. Always routes through the collision system.
    moveMob(mob, dx, dy, dt) {
      dt *= this.weatherSpeed(mob);
      if (mob.portalFrozen || (mob.beached && !this.isHardcore?.())) return false;
      const length = Math.hypot(dx, dy) || 1;
      const stepX = (dx / length) * mob.speed * dt;
      const stepY = (dy / length) * mob.speed * dt;
      const nextX = mob.x + stepX;
      const nextY = mob.y + stepY;

      if (this.creaturePathClear(mob.x, mob.y, nextX, nextY, (x, y) => this.mobCanOccupy(x, y, mob))) {
        mob.x = nextX;
        mob.y = nextY;
        mob.lastSafeX = nextX;
        mob.lastSafeY = nextY;
        return true;
      }

      // Slide around obstacles instead of freezing against them.
      if (Math.abs(stepX) > 1e-6 && this.creaturePathClear(mob.x, mob.y, nextX, mob.y, (x, y) => this.mobCanOccupy(x, y, mob))) {
        mob.x = nextX;
        mob.lastSafeX = nextX;
        mob.lastSafeY = mob.y;
        return true;
      }
      if (Math.abs(stepY) > 1e-6 && this.creaturePathClear(mob.x, mob.y, mob.x, nextY, (x, y) => this.mobCanOccupy(x, y, mob))) {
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
        if (objects.some(object => object.type === "roof" &&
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

    updateMobs(dt, now) {
      const player = this.player;
      const playerX = player.x;
      const playerY = player.y;
      const daylight = this.clock.hours >= 6 && this.clock.hours < 18;

      // Cleanup precedes damage/death animation so distant units cannot linger.
      for (let i = this.mobs.length - 1; i >= 0; i--) {
        if (!this.isWithinMobRange(this.mobs[i].x, this.mobs[i].y)) this.mobs.splice(i, 1);
      }
      if (daylight) {
        this.applyDaylightDamage(dt);
      }
      const gazeEnabled = this.pointerInside && this.canUseWorldInput();
      const rawGaze = gazeEnabled ? this.getPointerWorldPosition(this.pointerClientX, this.pointerClientY) : null;
      const gaze = rawGaze && (!this.isWorldTileVisible ||
        this.isWorldTileVisible(Math.floor(rawGaze.x / CONFIG.TILE_SIZE), Math.floor(rawGaze.y / CONFIG.TILE_SIZE)))
        ? rawGaze : null;

      for (let i = this.mobs.length - 1; i >= 0; i -= 1) {
        const mob = this.mobs[i];
        if (mob.dying) {
          if (now - mob.deathStartedAt >= mob.deathDuration) {
            this.finishMobDeath(mob);
          }
          continue;
        }
        if (!mob.portalFrozen && this.world?.depth && this.world.terrainAt(Math.floor(mob.x / CONFIG.TILE_SIZE), Math.floor(mob.y / CONFIG.TILE_SIZE)) === TERRAIN.LAVA) {
          this.audio?.cue?.("scorch", mob);
          mob.health = Math.max(0, mob.health - dt * 50);
          if (!mob.health) { this.beginMobDeath(mob, "lava"); continue; }
        }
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
        mob.jumpCooldown = Math.max(0, mob.jumpCooldown - dt);
        mob.cullingCooldown = Math.max(0, (mob.cullingCooldown || 0) - dt);
        mob.blinkCooldown = Math.max(0, (mob.blinkCooldown || 0) - dt);
        mob.blinkRetry = Math.max(0, (mob.blinkRetry || 0) - dt);
        mob.blinkFlash = Math.max(0, (mob.blinkFlash || 0) - dt);
        mob.laughCooldown = Math.max(0, (mob.laughCooldown || 0) - dt);
        mob.laughTimer = Math.max(0, (mob.laughTimer || 0) - dt);
        mob.fireBreathCooldown = Math.max(0, (mob.fireBreathCooldown || 0) - dt);
        this.updateMobOxygen(mob, dt);
        if (mob.dying || mob.portalFrozen || (mob.beached && !this.isHardcore?.())) continue;
        const inView = this.isMobInView(mob);

        if (mob.aquatic) {
          const hardcore = Boolean(this.isHardcore?.());
          mob.aggro = !this.isDead && inView && this.canMonsterAggro(mob) && (hardcore || (mob.type === "shark" && mob.provoked));
          if (mob.aggro) {
            this.clearHardcoreApproach(mob);
            if (distance > CONFIG.TILE_SIZE * 1.15) this.moveMob(mob, dx, dy, dt);
            else if (now >= mob.attackAt) {
              mob.attackAt = now + 1000;
              this.damagePlayer(MOB_TYPES[mob.type]?.damage ?? 5, mob);
            }
          } else if (this.shouldHardcoreApproach(mob, distance)) {
            this.hardcoreApproachMob(mob, dx, dy, now, dt);
          } else {
            this.clearHardcoreApproach(mob);
            if (!hardcore && now < mob.fleeUntil) this.moveMob(mob, -dx, -dy, dt);
            else this.wanderMob(mob, now, dt);
          }
        } else if (mob.monster) {
          if (mob.type === "enderman" && !mob.provoked && this.endermanHovered(mob, gaze)) mob.provoked = true;
          mob.aggro = !this.isDead && inView && this.canMonsterAggro(mob) && (mob.type !== "enderman" || mob.provoked);

          if (mob.type === "spider" && mob.jump) {
            this.updateSpiderJump(mob, dt);
            continue;
          }
          if (mob.aggro) {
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
                continue;
              }
              if (mob.fireBreathCooldown <= 0 && distance <= NAILONG_FIRE_TRIGGER_TILES * CONFIG.TILE_SIZE) {
                this.startNailongFireBreath(mob, dx, dy);
                this.updateNailongFireBreath(mob, dt);
                continue;
              }
            }
            if (mob.type === "enderman" && this.tryEndermanBlink(mob, now)) {
              continue;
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
              } else if (tileDistance > 1.4 && now >= mob.attackAt) {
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
            } else {
              this.clearHardcoreApproach(mob);
              if (mob.type !== "dark_lucian") this.wanderMob(mob, now, dt);
            }
          }
        } else if (this.isHardcore?.()) {
          mob.aggro = !this.isDead && inView && this.canMonsterAggro(mob);
          if (mob.aggro) {
            this.clearHardcoreApproach(mob);
            if (distance > CONFIG.TILE_SIZE * 1.15) this.moveMob(mob, dx, dy, dt);
            else if (now >= mob.attackAt) {
              mob.attackAt = now + 1000;
              this.damagePlayer(MOB_TYPES[mob.type]?.damage ?? 5, mob);
            }
          } else if (this.shouldHardcoreApproach(mob, distance)) {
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
      }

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
      return Boolean(this.isHardcore?.() && !this.isDead && distance > CONFIG.TILE_SIZE * 1.15);
    },

    hardcoreApproachMob(mob, dx, dy, now, dt) {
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
      const moved = this.moveMob(mob, mob.dirX, mob.dirY, dt);
      const expectedStep = mob.speed * dt * this.weatherSpeed(mob);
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
      if (definition && mob.deathSource !== "sun" && mob.deathSource !== "rain") {
        const copies = mob.deathSource === "smite" ? 2 : 1;
        for (let copy = 0; copy < copies; copy++) {
          for (const [itemId, count] of definition.drops) {
            this.spawnDrop(itemId, count, tx, ty);
          }
        }
      }
      const index = this.mobs.indexOf(mob);
      if (index >= 0) this.mobs.splice(index, 1);
    },

    mobDamageMultiplier(mob) {
      return this.summoner?.damageMultiplier(mob) ?? 1;
    },

    damageMob(mob, amount, source = "player") {
      if (!mob || mob.dying || mob.portalFrozen) return;
      mob.health = Math.max(0, mob.health - amount * this.mobDamageMultiplier(mob));
      mob.hitFlashUntil = performance.now() + 160;
      if (this.audio) {
        if (mob.monster) this.audio.playMonsterHurt(mob);
        else this.audio.playAnimalHurt(mob);
      }
      if (this.isCreative()) { mob.provoked = false; mob.aggro = false; mob.fleeUntil = 0; }
      else if (mob.type === "shark") { mob.provoked = true; mob.aggro = this.canMonsterAggro(mob); }
      else if (mob.type === "enderman") {
        // Friendly fire can hurt this mob, but only the player provokes it.
        if (source === "player" || source === "smite") this.provokeEnderman(mob);
      } else if (mob.monster || this.isHardcore?.()) {
        mob.provoked = true;
        mob.aggro = this.canMonsterAggro(mob);
      } else {
        const dx = mob.x - this.player.x;
        const dy = mob.y - this.player.y;
        mob.dirX = dx;
        mob.dirY = dy;
        if (mob.health > 0 && !(mob.fleeUntil > performance.now())) this.audio?.cue?.("flee", mob);
        mob.fleeUntil = performance.now() + 2600;
      }
      if (mob.health <= 0) {
        this.beginMobDeath(mob, source);
      }
    },

    damagePlayer(amount, attacker = null) {
      if (this.isDead || this.player.portalFrozen) return;
      const interrupted = this.summoner?.finishTeleport(false);
      if (this.isCreative() || this.player.summonerShielded) return;
      const shield = this.passiveSlot("shield");
      if (shield && amount > 0 && this.player.health > 0) {
        amount *= 0.5;
        this.audio?.cue?.("shield");
        this.wearAccessory(shield, 1);
      }
      this.player.takeDamage(amount, {
        type: attacker ? "monster" : "unknown",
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
        if (mob.x < left || mob.x > right || mob.y < top || mob.y > bottom) continue;
        if (this.segmentHitsCircle(x, y, dx, dy, lengthSquared, mob.x, mob.y, 11)) {
          this.damageMob(mob, damage, fromPlayer ? "player" : "monster");
          return false;
        }
      }
      const player = this.player;
      if (!fromPlayer && !this.isCreative() && !this.isDead && !player.portalFrozen && player.health > 0 &&
          player.x >= left && player.x <= right && player.y >= top && player.y <= bottom &&
          this.segmentHitsCircle(x, y, dx, dy, lengthSquared, player.x, player.y, 10)) {
        this.damagePlayer(damage, { name: projectile.sourceName || "未知怪物", skill: projectile.skill });
        return false;
      }
      projectile.x = nextX;
      projectile.y = nextY;
      return projectile.traveled < range;
    },

    findMobAtPointer(worldX, worldY) {
      return this.mobs.find((mob) =>
        !mob.dying &&
        (mob.type === "enderman" ? this.endermanHitTest(mob, { x: worldX, y: worldY }) :
          Math.hypot(mob.x - worldX, mob.y - worldY) < 14) &&
        Math.hypot(mob.x - this.player.x, mob.y - this.player.y) <= 2.6 * CONFIG.TILE_SIZE
      ) || null;
    },
  });
})();
