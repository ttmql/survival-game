/* Farming plots, wild rice discovery, crop growth and watering. */
(function () {
  "use strict";

  const { CONFIG, FEATURE, TERRAIN } = Wilds;
  const { MINING_RANGE, FARM_WORLD_ACTIONS, worldActionFor, visitNewColumns } = Wilds._game;

  const SAND_CROPS = new Set(["cactus", "date_palm", "desert_aloe"]);
  const MATURE_FEATURE_BY_CROP = Object.freeze({
    sapling: FEATURE.TREE,
    birch_sapling: FEATURE.BIRCH_TREE,
    pine_tree: FEATURE.PINE_TREE,
    apple_tree: FEATURE.APPLE_TREE,
    cactus: FEATURE.FLOWER_CACTUS,
    date_palm: FEATURE.DATE_PALM,
    desert_aloe: FEATURE.DESERT_ALOE,
  });
  const CROP_SEED_ITEM = Object.freeze({
    sapling: "sapling",
    birch_sapling: "birch_sapling",
    pine_tree: "pinecone",
    apple_tree: "apple",
    cactus: "cactus_fruit",
    date_palm: "date_fruit",
    desert_aloe: "aloe_seed",
    wheat: "wheat_seed",
    rice: "rice_seed",
  });
  const isTreeOrDesertCrop = (crop) => Boolean(crop && MATURE_FEATURE_BY_CROP[crop] != null);

  class FarmFeatures extends Map {
    add(key) {
      return this.set(key, FEATURE.TREE);
    }
  }

  class FarmPlots extends Map {
    activeKeys = new Set();
    orderedActiveKeys = null;
    drawOrder = new Map();
    nextDrawOrder = 0;
    version = 0;

    set(key, plot) {
      if (!this.has(key)) this.drawOrder.set(key, this.nextDrawOrder++);
      const active = Boolean((plot.soil && !plot.wet) ||
        (plot.crop && (plot.growth < 3 || isTreeOrDesertCrop(plot.crop))));
      if (active && !this.activeKeys.has(key)) {
        this.activeKeys.add(key);
        this.orderedActiveKeys = null;
      } else if (!active && this.activeKeys.delete(key)) this.orderedActiveKeys = null;
      this.version += 1;
      return super.set(key, plot);
    }

    delete(key) {
      const existed = this.has(key);
      if (this.activeKeys.delete(key)) this.orderedActiveKeys = null;
      this.drawOrder.delete(key);
      if (existed) this.version += 1;
      return super.delete(key);
    }

    clear() {
      super.clear();
      this.activeKeys.clear();
      this.orderedActiveKeys = null;
      this.drawOrder.clear();
      this.nextDrawOrder = 0;
      this.version += 1;
    }

    growingOrDryingKeys() {
      // Preserve planting order when a maturing tree changes light for later plots.
      return this.orderedActiveKeys ??= [...this.activeKeys]
        .sort((a, b) => this.drawOrder.get(a) - this.drawOrder.get(b));
    }

    plotsInTiles(left, top, right, bottom) {
      const visible = [];
      for (let y = top; y <= bottom; y++) {
        for (let x = left; x <= right; x++) {
          const key = x + "," + y;
          const plot = this.get(key);
          if (plot) visible.push([this.drawOrder.get(key), plot]);
        }
      }
      return visible.sort((a, b) => a[0] - b[0]).map(entry => entry[1]);
    }
  }

  function bindWorldFarming(world, trees = new FarmFeatures()) {
    const wrapped = { ...world };
    const base = wrapped.featureAt;
    const remove = wrapped.removeFeatureAt;
    wrapped.featureAt = (x, y) => {
      const k = x + "," + y;
      if (typeof trees.get === "function") {
        const feat = trees.get(k);
        if (feat != null) return feat;
      } else if (trees.has(k)) {
        return FEATURE.TREE;
      }
      return base(x, y);
    };
    wrapped.removeFeatureAt = (x, y) => {
      trees.delete(x + "," + y);
      remove?.(x, y);
    };
    return { world: wrapped, farmTrees: trees };
  }

  Wilds.FarmPlots = FarmPlots;
  Wilds.FarmFeatures = FarmFeatures;
  Wilds.bindWorldFarming = bindWorldFarming;

  Object.assign(Wilds.Game.prototype, {
    // Farming time is measured in game days; pause freezes all progression.
    initFarming() {
      this.farm = new FarmPlots();
      this.farmVisited = new Set();
      this.lastRiceScan = null;
      this.waterEffects = [];
      const bound = bindWorldFarming(this.world);
      this.world = bound.world;
      this.farmTrees = bound.farmTrees;
    },

    useFarmItem(tx, ty, held = this.getSelectedStack()) {
      const action = worldActionFor(held?.item);
      if (!FARM_WORLD_ACTIONS.has(action)) return false;
      const item = held.item, key = this.tileKey(tx, ty);
      if (!this.withinRange(tx, ty, MINING_RANGE)) return true;
      const soil = this.farm.get(key);
      if (action === "fertilize") {
        if (!soil?.crop || soil.growth >= 3) return true;
        soil.growth = Math.min(3, soil.growth + 1);
        if (--held.stack.count <= 0) this.inventory.removeSlot(held.area, held.index);
        if (soil.growth >= 3) this.finishFarmGrowth(key, soil);
        else this.farm.set(key, soil);
        this.audio?.cue?.("fertilize", { tx, ty });
      } else if (action === "waterSoil") {
        const result = this.inventory.craft({ output: "glass_bottle", count: 1, costs: { [item.id]: 1 } });
        if (!result.ok) { this.showToast("背包空间不足"); return true; }
        for (let y = ty - 1; y <= ty + 1; y++) for (let x = tx - 1; x <= tx + 1; x++) {
          if (this.world.quench?.(x, y)) {
            this.audio?.cue?.("steam", { tx: x, ty: y });
            this.mapTerrainVersion = (this.mapTerrainVersion || 0) + 1;
          }
          const cellKey = this.tileKey(x, y);
          const plot = this.farm.get(cellKey);
          if (plot?.soil && !plot.wet) {
            plot.wet = true;
            this.farm.set(cellKey, plot);
          }
        }
        this.waterEffects.push({ tx, ty, age: 0 });
        this.audio?.playPourWater?.();
      } else if (action === "till") {
        if (this.world.entranceAt?.(tx, ty) || this.world.terrainAt(tx, ty) !== TERRAIN.GRASS ||
            this.world.featureAt(tx, ty) !== FEATURE.NONE ||
            this.objectsAt(tx, ty).length || soil) return true;
        this.farm.set(key, { tx, ty, soil: true, wet: false, dryAge: 0 });
        this.consumeToolDurability({ area: held.area, index: held.index, itemId: item.id });
        this.audio?.playDig?.();
      } else {
        const sandPlant = Boolean(item.sandPlant || SAND_CROPS.has(item.plant));
        const water = item.plant === "rice";
        if (soil?.crop || this.objectsAt(tx, ty).length || this.world.featureAt(tx, ty) !== FEATURE.NONE ||
            this.world.entranceAt?.(tx, ty)) return true;
        if (sandPlant) {
          if (this.world.terrainAt(tx, ty) !== TERRAIN.DESERT ||
              this.world.isDesertRockAt?.(tx, ty) ||
              this.world.isProtectedDesertTile?.(tx, ty)) return true;
          this.farm.set(key, { tx, ty, crop: item.plant, growth: 0 });
        } else {
          if (water ? this.world.waterDepthAt(tx, ty) !== 1 : !soil?.soil) return true;
          const f = soil || { tx, ty };
          f.crop = item.plant;
          f.growth = 0;
          this.farm.set(key, f);
        }
        if (--held.stack.count <= 0) this.inventory.removeSlot(held.area, held.index);
        this.audio?.cue?.("plant", { tx, ty });
      }
      this.cancelMining();
      this.hideItemDetails();
      this.renderInventory();
      this.syncHeldStats();
      return true;
    },

    updateFarming(dt) {
      if (!this.farm) return;
      if (!this.world?.depth) this.discoverWildRice();
      this.advanceFarmDays(dt / CONFIG.REAL_SECONDS_PER_GAME_DAY);
      if (!this.waterEffects.length) return;
      for (const e of this.waterEffects) {
        e.age += dt;
        if (e.age >= 1.2 && !e.drained) {
          e.drained = true;
          this.audio?.playWaterDrain?.();
        }
      }
      this.waterEffects = this.waterEffects.filter(e => e.age < 1.8);
    },

    discoverWildRice() {
      const tx = this.player.tileX, ty = this.player.tileY;
      const previous = this.lastRiceScan;
      if (previous?.tx === tx && previous.ty === ty) return;
      for (let y = ty - 9; y <= ty + 9; y++) {
        const overlaps = previous && Math.abs(y - previous.ty) <= 9;
        visitNewColumns(tx - 13, tx + 13, overlaps ? previous.tx - 13 : Infinity,
          overlaps ? previous.tx + 13 : Infinity, x => {
            if (!this.isWildRiceCandidate(x, y)) return;
            const key = this.tileKey(x, y);
            if (this.farmVisited.has(key)) return;
            this.farmVisited.add(key);
            if (!this.farm.has(key) && this.world.waterDepthAt(x, y) === 1 && !this.objectsAt(x, y).length) {
              this.farm.set(key, { tx: x, ty: y, crop: "rice", growth: 3 });
            }
          });
      }
      this.lastRiceScan = { tx, ty };
    },

    isWildRiceCandidate(x, y) {
      if (x % 3 !== 0 || y % 3 !== 0) return false;
      const roll = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ this.world.seed) >>> 0;
      // Keep old locations, plus half as many additional isolated locations.
      return roll % 13 === 0 || roll % 26 === 7;
    },

    advanceFarmDays(days, lit, weather = this.weatherAt()) {
      if (!this.farm) return;
      if (!lit) {
        const ambient = this.clock.lighting.darkness < 0.35;
        const portalLights = this.portalEffects?.length ? Wilds.portalLightSources(this.portalEffects) : null;
        lit = (x, y) => this.isPositionLit(x, y, ambient, portalLights);
      }
      for (const key of this.farm.growingOrDryingKeys?.() || this.farm.keys()) {
        const plot = this.farm.get(key);
        if (plot.soil && !plot.wet) {
          plot.dryAge += days;
          if (plot.dryAge >= 1 - 1e-9) {
            this.farm.delete(key);
            continue;
          }
        }
        const transforms = isTreeOrDesertCrop(plot.crop);
        const sandCrop = SAND_CROPS.has(plot.crop);
        if ((!sandCrop && weather === "storm") || !plot.crop || (plot.growth >= 3 && !transforms)) continue;
        if (transforms || lit((plot.tx + 0.5) * CONFIG.TILE_SIZE, (plot.ty + 0.5) * CONFIG.TILE_SIZE)) {
          plot.growth = Math.min(3, plot.growth + days);
          if (plot.growth >= 3) this.finishFarmGrowth(key, plot);
        }
      }
    },

    advanceSleepingFarm(hours) {
      const original = this.clock.time;
      // Sample illumination along the skipped interval, rather than using dawn's light.
      for (let passed = 0; passed < hours;) {
        const step = Math.min(0.25, hours - passed);
        this.clock.time = (original + (passed + step / 2) * 3600) % 86400;
        this.advanceFarmDays(
          step / 24,
          (x, y) => (this.clock.hours >= 6 && this.clock.hours < 18 ? this.isPositionLit(x, y) : this.isPositionLitBySource(x, y)),
          this.weatherAt((this.awayDay ?? this.clock.day) + Math.floor((original + (passed + step / 2) * 3600) / 86400))
        );
        passed += step;
      }
      this.clock.time = original;
    },

    finishFarmGrowth(key, plot) {
      const featureId = MATURE_FEATURE_BY_CROP[plot.crop];
      if (featureId != null) {
        this.farm.delete(key);
        if (typeof this.farmTrees.set === "function") this.farmTrees.set(key, featureId);
        else this.farmTrees.add(key);
        this.invalidateRooms?.();
        this.mapTerrainVersion = (this.mapTerrainVersion || 0) + 1;
      } else {
        this.farm.set(key, plot);
      }
    },

    harvestCrop(tx, ty) {
      const key = this.tileKey(tx, ty);
      const f = this.farm.get(key);
      if (!f?.crop) return;
      const transforms = isTreeOrDesertCrop(f.crop);
      const id = CROP_SEED_ITEM[f.crop] || (f.crop + "_seed");
      this.spawnDrop(id, f.growth >= 3 ? 2 : 1, tx, ty);
      if (f.growth >= 3 && !transforms) this.spawnDrop(f.crop, 1, tx, ty);
      delete f.crop;
      delete f.growth;
      if (f.soil) this.farm.set(key, f);
      else this.farm.delete(key);
      this.audio?.cue?.("harvest", { tx, ty });
    },

    fillWaterBottle(tx, ty, itemId = "glass_bottle") {
      if (!this.withinRange(tx, ty, MINING_RANGE) || this.world.terrainAt(tx, ty) !== TERRAIN.OCEAN) return false;
      const result = this.inventory.craft({ output: "water_bottle", count: 1, costs: { [itemId]: 1 } });
      if (!result.ok) {
        this.showToast("背包空间不足或没有玻璃瓶");
        return false;
      }
      this.renderInventory();
      this.syncHeldStats();
      this.hideItemDetails();
      this.audio?.playFillWater?.();
      this.showToast("获得装水玻璃瓶");
      return true;
    },
  });
})();
