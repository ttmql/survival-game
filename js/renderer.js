/* =========================================================
   Canvas renderer coordinator.

   The world uses 480 × 300 logical coordinates (24 × 15 tiles).
   Terrain renders at native resolution. Only holy-gun bullets use a 3× layer.
   Sub-modules (renderer-world.js, renderer-entities.js, renderer-lighting.js)
   attach domain drawing methods onto Wilds.Renderer.prototype.
   ========================================================= */

(function () {
  "use strict";

  const { CONFIG, TERRAIN, FEATURE } = Wilds;

  const TILE = CONFIG.TILE_SIZE;
  const VIEW_W = CONFIG.VIEW_WIDTH;
  const VIEW_H = CONFIG.VIEW_HEIGHT;
  const CENTER_X = VIEW_W / 2;
  const CENTER_Y = VIEW_H / 2;
  const TORCH_LIGHT_RADIUS = VIEW_W * 0.25;
  const TORCH_CORE_RADIUS = TILE * 2.2;
  const NO_FIXTURES = Object.freeze([]);

  // Six-step, low-contrast palettes. A slow noise field chooses a shade
  // per tile, so light and shadow drift organically across the ground
  // instead of producing a one-tile checkerboard.
  const GRASS_BASES = ["#52763c", "#567a40", "#5a7e43", "#5e8246", "#628649", "#668a4c"];
  const ROCK_BASES = ["#55564e", "#5a5b52", "#5f6057", "#64645b", "#69685e", "#6e6c61", "#747263"];
  const OCEAN_BASES = ["#245a65", "#28606a", "#2b656f", "#2e6a73", "#326e77", "#35737b"];
  const DESERT_BASES = ["#cfa752", "#d5ae58", "#dbb660", "#e1bd68", "#e5c370", "#eac978"];

  const PLAYER = Object.freeze({
    outline: "#283128",
    shadow: "rgba(7, 16, 11, 0.34)",
    skin: "#e2b58a",
    skinShade: "#c79466",
    hair: "#4b3425",
    hat: "#d8b774",
    hatLight: "#efd796",
    hatShade: "#9b7a4a",
    hatBand: "#6f5533",
    cloak: "#3f7464",
    cloakLight: "#5a9683",
    cloakShade: "#2e584b",
    scarf: "#cb704c",
    pants: "#40382d",
    boot: "#5d4531",
    pack: "#86633f",
    packShade: "#61462d",
  });

  const TREE = Object.freeze({
    outline: "#203626",
    dark: "#355a34",
    mid: "#4a7641",
    light: "#67914f",
    highlight: "#83a960",
    trunk: "#5d4631",
    trunkDark: "#3b2b1f",
    trunkLight: "#7b5c3e",
    shadow: "rgba(13, 31, 17, 0.3)",
  });

  const COAL = Object.freeze({
    outline: "#0f1315",
    dark: "#1b2022",
    mid: "#2b3335",
    light: "#515b5b",
    glint: "#909892",
    scuff: "rgba(24, 28, 27, 0.42)",
  });

  function normalizeFrameState(renderer, stateOrPlayer, rest) {
    if (stateOrPlayer && typeof stateOrPlayer === "object" && "player" in stateOrPlayer) {
      return stateOrPlayer;
    }
    const [
      time,
      lighting,
      drops,
      target,
      placedObjects,
      mobs,
      projectiles,
      roomIndex = null,
      giftEffects = [],
      farm = new Map(),
      waterEffects = [],
      portalEffects = [],
      summoner = null,
      summonerTarget = null,
    ] = rest;
    return {
      player: stateOrPlayer,
      time,
      lighting,
      drops,
      target,
      placedObjects,
      mobs,
      projectiles,
      roomIndex,
      giftEffects,
      farm,
      waterEffects,
      portalEffects,
      summoner,
      summonerTarget,
      weather: renderer.weather,
      lightning: 0,
      waterJet: renderer.waterJet,
      lantern: renderer.lantern,
    };
  }

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.renderScale = 1;
      canvas.width = VIEW_W * this.renderScale;
      canvas.height = VIEW_H * this.renderScale;
      this.ctx = canvas.getContext("2d", { alpha: false });
      this.ctx.setTransform(this.renderScale, 0, 0, this.renderScale, 0, 0);
      this.ctx.imageSmoothingEnabled = false;
      this.world = null;
      this.typeScratch = new Uint8Array(0);
      this.featureScratch = new Uint8Array(0);
      this.dugScratch = new Uint8Array(0);
      this.exploredScratch = new Uint8Array(0);
      this.reduceMotion = false;
      this.blgImage = new Image();
      this.blgImage.src = "assets/blg-commemorative.png";

      this.lightCanvas = document.createElement("canvas");
      this.lightCanvas.width = VIEW_W;
      this.lightCanvas.height = VIEW_H;
      this.lightCtx = this.lightCanvas.getContext("2d");
      this.lightCtx.imageSmoothingEnabled = false;
      this.lavaBufferCanvas = null;
      this.lavaOverlayCanvas = null;

      if (window.matchMedia) {
        const query = window.matchMedia("(prefers-reduced-motion: reduce)");
        this.reduceMotion = query.matches;
        if (typeof query.addEventListener === "function") {
          query.addEventListener("change", (event) => {
            this.reduceMotion = event.matches;
          });
        }
      }
    }

    setWorld(world) {
      this.world = world;
      this.roofVisibilityIndex = null;
    }

    render(stateOrPlayer, ...rest) {
      if (!this.world) return;

      const frame = normalizeFrameState(this, stateOrPlayer, rest);
      const {
        player,
        time,
        lighting,
        drops,
        target,
        placedObjects,
        mobs,
        projectiles,
        roomIndex = null,
        giftEffects = [],
        farm = new Map(),
        waterEffects = [],
        portalEffects = [],
        summoner = null,
        summonerTarget = null,
      } = frame;
      const weather = frame.weather ?? this.weather;
      const tomorrowWeather = frame.tomorrowWeather || "clear";
      const lightning = frame.lightning ?? 0;
      const waterJet = frame.waterJet ?? this.waterJet;
      const lantern = frame.lantern ?? this.lantern;
      this.tomorrowWeather = tomorrowWeather;
      this.hardcore = Boolean(frame.hardcore);
      this.mountedCamelId = frame.mountedCamelId ?? null;
      this.mountedMob = frame.mountedMob || null;
      this.mountedFacing = player?.facing || "right";
      this.playerDisguise = frame.playerDisguise || null;

      const ctx = this.ctx;
      const world = this.world;
      const seed = world.seed;
      const camCenterX = Number.isFinite(frame.camera?.x) ? frame.camera.x : player.x + (player.cameraOffset?.x || 0);
      const camCenterY = Number.isFinite(frame.camera?.y) ? frame.camera.y : player.y + (player.cameraOffset?.y || 0);
      const camX = camCenterX - CENTER_X;
      const camY = camCenterY - CENTER_Y;

      const firstX = Math.floor(camX / TILE) - 1;
      const firstY = Math.floor(camY / TILE) - 1;
      const lastX = Math.floor((camX + VIEW_W) / TILE) + 1;
      const lastY = Math.floor((camY + VIEW_H) / TILE) + 1;
      const cols = lastX - firstX + 1;
      const rows = lastY - firstY + 1;
      const cellCount = cols * rows;

      this.playerScreenX = player.x - camX;
      this.playerScreenY = player.y - camY;
      this.cameraX = camX;
      this.cameraY = camY;
      this.heldItem = frame.heldItem || null;
      this.heldAnim = frame.heldAnim || null;
      this.frameTime = this.reduceMotion ? 0 : time;

      const explored = frame.explored;
      const hasExplored = explored
        ? (typeof explored.hasTile === "function"
          ? (tx, ty) => explored.hasTile(tx, ty)
          : (tx, ty) => explored.has(`${tx},${ty}`))
        : null;
      let exploredTiles = null;
      let allExplored = true;
      if (hasExplored) {
        if (this.exploredScratch.length < cellCount) this.exploredScratch = new Uint8Array(cellCount);
        exploredTiles = this.exploredScratch;
        let anyExplored = false;
        for (let row = 0; row < rows; row += 1) {
          const tileY = firstY + row;
          const rowStart = row * cols;
          for (let col = 0; col < cols; col += 1) {
            const visible = hasExplored(firstX + col, tileY) ? 1 : 0;
            exploredTiles[rowStart + col] = visible;
            if (visible) anyExplored = true;
            else allExplored = false;
          }
        }
        if (!anyExplored) {
          ctx.imageSmoothingEnabled = false;
          ctx.fillStyle = "#000000";
          ctx.fillRect(0, 0, VIEW_W, VIEW_H);
          return;
        }
      }

      this.roomIndex = roomIndex;
      this.portalLights = Wilds.portalLightSources(portalEffects);
      if (lantern) this.portalLights.push({ x: player.x, y: player.y, radius: 6 * TILE, strength: 0.98 });
      if (world.lava) {
        for (const light of world.lava.values()) {
          if (Math.abs(light.x - camCenterX) < CENTER_X + light.radius &&
            Math.abs(light.y - camCenterY) < CENTER_Y + light.radius) {
            this.portalLights.push(light);
          }
        }
      }
      if (typeof world.lavaLightsNear === "function") {
        for (const light of world.lavaLightsNear(camCenterX, camCenterY, CENTER_X + 160, CENTER_Y + 160)) {
          this.portalLights.push(light);
        }
      }
      if (Array.isArray(world.lights)) {
        for (const light of world.lights) {
          if (Math.abs(light.x - camCenterX) < CENTER_X + (light.radius || 160) &&
            Math.abs(light.y - camCenterY) < CENTER_Y + (light.radius || 160)) {
            this.portalLights.push(light);
          }
        }
      }
      for (const mob of mobs || []) {
        if (mob.dying) continue;
        if (mob.fireBreath?.length > 0) {
          const progress = Math.min(1, mob.fireBreath.length / (mob.fireBreath.maxLength || 7 * TILE));
          this.portalLights.push({
            x: mob.x + mob.fireBreath.dx * mob.fireBreath.length * 0.5,
            y: mob.y + mob.fireBreath.dy * mob.fireBreath.length * 0.5,
            radius: (2.2 + 2.5 * progress) * TILE,
            strength: 0.72,
          });
        }
        if ((lighting?.darkness || 0) > 0.05) {
          if (mob.type === "glow_jellyfish") {
            this.portalLights.push({
              x: mob.x,
              y: mob.y,
              radius: 3.4 * TILE,
              strength: 0.78,
              glowColor: "jelly",
            });
          } else if (mob.type === "anglerfish") {
            const facing = (mob.dirX ?? 1) >= 0 ? 1 : -1;
            this.portalLights.push({
              x: mob.x + facing * 7,
              y: mob.y - 4,
              radius: 4.2 * TILE,
              strength: 0.88,
              glowColor: "angler",
            });
          }
        }
      }
      this.viewerRoom = roomIndex?.at(player.tileX, player.tileY) || null;
      const visibleBuildings = this.prepareBuildings(placedObjects, roomIndex, player, camX, camY);

      if (this.typeScratch.length < cellCount) this.typeScratch = new Uint8Array(cellCount);
      if (this.featureScratch.length < cellCount) this.featureScratch = new Uint8Array(cellCount);
      if (this.dugScratch.length < cellCount) this.dugScratch = new Uint8Array(cellCount);

      const types = this.typeScratch;
      const features = this.featureScratch;
      const dugTiles = this.dugScratch;

      for (let row = 0; row < rows; row += 1) {
        const tileY = firstY + row;
        const rowStart = row * cols;
        for (let col = 0; col < cols; col += 1) {
          const tileX = firstX + col;
          const index = rowStart + col;
          if (exploredTiles && !allExplored && !exploredTiles[index] &&
              !(col > 0 && exploredTiles[index - 1]) &&
              !(col + 1 < cols && exploredTiles[index + 1]) &&
              !(row > 0 && exploredTiles[index - cols]) &&
              !(row + 1 < rows && exploredTiles[index + cols])) {
            types[index] = TERRAIN.GRASS;
            features[index] = FEATURE.NONE;
            dugTiles[index] = 0;
            continue;
          }
          types[index] = world.terrainAt(tileX, tileY);
          features[index] = world.featureAt(tileX, tileY);
          dugTiles[index] = world.isDug(tileX, tileY) ? 1 : 0;
        }
      }

      ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = "#12231c";
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);

      const displayTime = this.reduceMotion ? 0 : time;

      for (let row = 0; row < rows; row += 1) {
        const tileY = firstY + row;
        const sy = Math.round(tileY * TILE - camY);
        const rowStart = row * cols;

        for (let col = 0; col < cols; col += 1) {
          if (exploredTiles && !exploredTiles[rowStart + col]) continue;
          const tileX = firstX + col;
          const sx = Math.round(tileX * TILE - camX);
          const type = types[rowStart + col];
          const feature = features[rowStart + col];
          const dug = dugTiles[rowStart + col] === 1;

          if (sx > VIEW_W || sy > VIEW_H || sx + TILE < 0 || sy + TILE < 0) continue;

          this.drawTile(type, feature, dug, tileX, tileY, sx, sy, seed, displayTime, col, row, cols, rows, types);
        }
      }

      this.drawRainRipples(weather, displayTime, firstX, firstY, cols, rows, types, exploredTiles, camX, camY, seed, roomIndex);
      this.drawFarming(farm, camX, camY);
      this.naturalFixtures = [];
      for (let row = 0; row < rows; row += 1) {
        const tileY = firstY + row;
        const sy = Math.round(tileY * TILE - camY);
        const rowStart = row * cols;

        for (let col = 0; col < cols; col += 1) {
          if (exploredTiles && !exploredTiles[rowStart + col]) continue;
          const feature = features[rowStart + col];
          const door = world.entranceAt?.(firstX + col, tileY);
          if (door) this.drawCaveDoor(Math.round((firstX + col) * TILE - camX), sy, door.to, door);
          if (feature === FEATURE.NONE) continue;

          const tileX = firstX + col;
          const sx = Math.round(tileX * TILE - camX);

          if (feature === FEATURE.TREE) {
            this.naturalFixtures.push({ type: "tree", tx: tileX, ty: tileY });
          } else if (feature === FEATURE.BIRCH_TREE) {
            this.naturalFixtures.push({ type: "birch_tree", tx: tileX, ty: tileY });
          } else if (feature === FEATURE.PINE_TREE) {
            this.naturalFixtures.push({ type: "pine_tree", tx: tileX, ty: tileY });
          } else if (feature === FEATURE.APPLE_TREE) {
            this.naturalFixtures.push({ type: "apple_tree", tx: tileX, ty: tileY });
          } else if (feature === FEATURE.DATE_PALM) {
            this.naturalFixtures.push({ type: "date_palm", tx: tileX, ty: tileY });
          } else if (feature === FEATURE.CACTUS) {
            this.naturalFixtures.push({ type: "cactus", tx: tileX, ty: tileY });
          } else if (feature === FEATURE.FLOWER_CACTUS) {
            this.naturalFixtures.push({ type: "flower_cactus", tx: tileX, ty: tileY });
          } else if (feature === FEATURE.PRICKLY_PEAR) {
            this.naturalFixtures.push({ type: "prickly_pear", tx: tileX, ty: tileY });
          } else if (feature === FEATURE.WILD_MUSHROOM) {
            this.drawWildMushroom(tileX, tileY, sx, sy, seed);
          } else if (feature === FEATURE.DESERT_ALOE) {
            this.naturalFixtures.push({ type: "desert_aloe", tx: tileX, ty: tileY });
          } else if (feature === FEATURE.SILICA) {
            this.drawSilica(sx, sy);
          } else if (feature === FEATURE.MEDIUM_SEAGRASS || feature === FEATURE.LARGE_SEAGRASS) {
            this.drawSeagrass(sx, sy, feature === FEATURE.LARGE_SEAGRASS, displayTime, tileX, tileY);
          } else if (feature === FEATURE.COAL) {
            this.drawCoal(tileX, tileY, sx, sy, seed);
          } else if (feature >= FEATURE.IRON && feature < FEATURE.IRON + Wilds.MINERALS.length) {
            const crystal = Wilds.MINERALS[feature - FEATURE.IRON];
            if (crystal) this.drawVein(sx, sy, crystal);
          }
        }
      }

      const sceneFixtures = [...visibleBuildings, ...this.naturalFixtures];
      if (player.isDiving && !this.mountedCamelId) this.drawDiveBubbles(displayTime);

      this.drawSeagrassFixtures?.(visibleBuildings, camX, camY, displayTime);
      this.drawFloors(visibleBuildings, camX, camY);
      this.drawGiftEffects(giftEffects, camX, camY);
      this.drawPortals(portalEffects, camX, camY, false);
      if (projectiles && projectiles.length > 0) this.drawProjectiles(projectiles, camX, camY);

      if (!this.foregroundCanvas) {
        this.foregroundCanvas = document.createElement("canvas");
        this.foregroundCanvas.width = VIEW_W;
        this.foregroundCanvas.height = VIEW_H;
      }
      const foreground = this.foregroundCanvas.getContext("2d");
      foreground.clearRect(0, 0, VIEW_W, VIEW_H);
      foreground.imageSmoothingEnabled = false;
      this.ctx = foreground;
      try {
        if (sceneFixtures.length > 0) this.drawPlacedObjects(sceneFixtures, camX, camY, displayTime);
        const renderMobs = frame.phantomMobs?.length ? [...(mobs || []), ...frame.phantomMobs] : mobs;
        if (renderMobs && renderMobs.length > 0) this.drawMobsWithOcclusion(renderMobs, sceneFixtures, camX, camY, displayTime);
        if (!player.revival) this.drawPlayerWithOcclusion(player, sceneFixtures, camX, camY, displayTime);
        if (drops && drops.length > 0) this.drawDrops(drops, camX, camY, displayTime);
        if (summoner) this.drawSummonerEffects(summoner, player, mobs || [], camX, camY);
        this.drawRoofs(visibleBuildings, camX, camY);
        this.drawWaterEffects(waterEffects, camX, camY);
        this.drawGoldSlash(world.goldSlash, camX, camY, displayTime);
        this.drawWaterJet(waterJet, camX, camY);
        this.drawFireBreaths(mobs || [], camX, camY, displayTime);
        this.drawDesertEffects?.(frame.explosionEffects, frame.hammerCharge, mobs || [], player, camX, camY, displayTime, frame.desertVfx);
      } finally {
        this.ctx = ctx;
      }
      ctx.drawImage(this.foregroundCanvas, 0, 0);
      this.prepareFixtureLighting(roomIndex, lighting, camX, camY);
      this.drawSceneLighting(lighting, visibleBuildings, roomIndex, camX, camY, displayTime);
      this.drawPortals(portalEffects, camX, camY, true);
      this.drawPortalUnits(player, mobs || [], camX, camY, displayTime);

      if (target) {
        if (target.kind === "portal") this.drawPortalPreview(target, camX, camY, displayTime);
        else if (target.kind === "hammerCharge") this.drawHammerChargePreview?.(target, camX, camY, displayTime);
        else if (target.kind === "gift") this.drawGiftPreview(target, camX, camY);
        else if (target.kind === "placement") this.drawPlacementPreview(target, camX, camY, displayTime);
        else this.drawMiningTarget(target, camX, camY);
      }
      if (summonerTarget) {
        this.drawSummonerTarget(ctx, summonerTarget.x - camX, summonerTarget.y - camY, summonerTarget.valid, TILE / 2);
      }
      if (!player.revival && player.terrain === TERRAIN.LAVA) {
        this.drawLavaHeatEffect(player, camX, camY, displayTime);
      }
      this.drawWeather(weather, displayTime, lightning, { sandstorm: Boolean(frame.sandstorm), wind: frame.wind });
      this.drawHDProjectiles(projectiles || [], camX, camY, lighting, this.outdoorSources, roomIndex, displayTime);
      if (exploredTiles && !allExplored) {
        this.drawUnexploredFog(exploredTiles, firstX, firstY, cols, rows, camX, camY);
      }
    }

    drawUnexploredFog(exploredTiles, firstX, firstY, cols, rows, camX, camY) {
      const ctx = this.ctx;
      ctx.save();
      ctx.fillStyle = "#000000";
      for (let row = 0; row < rows; row += 1) {
        const tileY = firstY + row;
        const sy = Math.round(tileY * TILE - camY);
        const nextSy = Math.round((tileY + 1) * TILE - camY);
        const tileH = nextSy - sy;
        if (tileH <= 0 || sy >= VIEW_H || nextSy <= 0) continue;
        const rowStart = row * cols;
        let col = 0;
        while (col < cols) {
          if (exploredTiles[rowStart + col]) {
            col += 1;
            continue;
          }
          const runStart = col;
          while (col < cols && !exploredTiles[rowStart + col]) {
            col += 1;
          }
          const sx = Math.round((firstX + runStart) * TILE - camX);
          const nextSx = Math.round((firstX + col) * TILE - camX);
          const w = nextSx - sx;
          if (w > 0 && sx < VIEW_W && nextSx > 0) {
            ctx.fillRect(sx, sy, w, tileH);
          }
        }
      }
      ctx.restore();
    }

    prepareBuildings(source, roomIndex, player, camX, camY) {
      const indexed = source && !Array.isArray(source);
      if (indexed) {
        this.buildingTiles = source;
      } else {
        this.buildingTiles = new Map();
        for (const object of source || []) {
          for (const tile of object.tiles || [object]) {
            const key = `${tile.tx},${tile.ty}`;
            if (!this.buildingTiles.has(key)) this.buildingTiles.set(key, []);
            this.buildingTiles.get(key).push(object);
          }
        }
      }

      const hasRoof = (tx, ty) => this.buildingsAt(tx, ty).some(object => Wilds.Buildings.isRoof(object));
      const tx = player.tileX, ty = player.tileY;
      const sameRoofComponent = indexed && roomIndex && this.roofVisibilityIndex === roomIndex &&
        this.roofVisibilityTiles === source && this.transparentRoofTiles.has(`${tx},${ty}`);
      if (!sameRoofComponent) {
        this.transparentRoofTiles = Wilds.Buildings.connectedRoofTiles(hasRoof, tx, ty);
        this.roofVisibilityIndex = indexed ? roomIndex : null;
        this.roofVisibilityTiles = indexed ? source : null;
      }
      return this.fixturesNearView(camX, camY, TILE * 2);
    }

    fixturesNearView(camX, camY, margin) {
      return Wilds.Buildings.fixturesInTiles(
        this.buildingTiles,
        Math.floor((camX - margin) / TILE),
        Math.floor((camY - margin) / TILE),
        Math.floor((camX + VIEW_W + margin) / TILE),
        Math.floor((camY + VIEW_H + margin) / TILE)
      );
    }

    prepareFixtureLighting(roomIndex, lighting, camX, camY) {
      const rooms = new Map();
      if (roomIndex?.closedRooms.length) {
        const bottom = Math.floor((camY + VIEW_H + Wilds.Buildings.WALL_HEIGHT + 1) / TILE);
        const right = Math.floor((camX + VIEW_W + 1) / TILE);
        for (let ty = Math.ceil((camY - TILE - 1) / TILE); ty <= bottom; ty++) {
          for (let tx = Math.ceil((camX - TILE - 1) / TILE); tx <= right; tx++) {
            const room = roomIndex.at(tx, ty);
            if (!room || !(room.hasTile ? room.hasTile(tx, ty) : room.tiles.has(`${tx},${ty}`))) continue;
            if (!rooms.has(room)) rooms.set(room, { room, cells: [], torches: [] });
            rooms.get(room).cells.push({ tx, ty });
          }
        }
      }
      const outdoor = [];
      if (rooms.size || lighting?.darkness > 0.02 || this.buildingTiles?.size) {
        const lights = this.fixturesNearView(camX, camY, TORCH_LIGHT_RADIUS + TILE / 2)
          .filter(object => object.type === "torch" || object.type === "floor_lantern" || (object.type === "respawn_stele" && object.active) || (object.type === "desert_totem" && object.activated))
          .sort((a, b) => a.id - b.id);
        for (const object of lights) {
          const room = roomIndex?.at(object.tx, object.ty);
          if (!room) outdoor.push(object);
          else if (object.type === "torch" || object.type === "floor_lantern") rooms.get(room)?.torches.push(object);
        }
      }
      this.outdoorSources = outdoor;
      this.visibleRoomLighting = [...rooms.values()].sort((a, b) => a.room.id - b.room.id);
    }

    buildingsAt(tx, ty) {
      const occupants = this.buildingTiles?.get(`${tx},${ty}`);
      const objects = !occupants ? NO_FIXTURES : Array.isArray(occupants) ? occupants
        : occupants[Symbol.iterator] ? [...occupants] : [occupants];
      const preview = this.previewFixture;
      return preview?.tiles.some(tile => tile.tx === tx && tile.ty === ty) ? [...objects, preview] : objects;
    }

    pixel(x, y, width, height, color) {
      this.ctx.fillStyle = color;
      this.ctx.fillRect(x, y, width, height);
    }
  }

  globalThis.Wilds = Object.assign(globalThis.Wilds || {}, {
    Renderer,
    _renderer: {
      TILE,
      VIEW_W,
      VIEW_H,
      CENTER_X,
      CENTER_Y,
      TORCH_LIGHT_RADIUS,
      TORCH_CORE_RADIUS,
      NO_FIXTURES,
      GRASS_BASES,
      ROCK_BASES,
      OCEAN_BASES,
      DESERT_BASES,
      PLAYER,
      TREE,
      COAL,
    },
  });
})();
