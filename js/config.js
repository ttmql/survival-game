/* Shared configuration. Kept dependency-free so the game runs from file://. */
(function () {
  "use strict";

  const TERRAIN = Object.freeze({
    OCEAN: 0,
    GRASS: 1,
    ROCK: 2, LAVA: 3, BEDROCK: 4,
    DESERT: 5,
  });

  // Features are solid ground fixtures by default. Embedded resources such
  // as coal are explicitly marked passable so future surface objects block
  // movement without needing another per-creature hard-coded check.
  // Columns are item ID, display name, crystal colour, pick tier and vein weights.
  // Silhouettes and facet highlights are shared by Canvas and inventory SVG.
  const cuts = {
    iron:["M1 10L4 4L10 2L15 7L13 13L6 15Z","M2 10L5 5L10 3L8 8Z"],
    sulfur:["M1 13V7L4 5L6 9L7 2L10 1L11 9L14 5L15 12L10 15Z","M8 3L10 2L9 10ZM2 8L4 7L5 11Z"],
    gold:["M1 12L3 8L6 7L7 4L12 3L15 7L13 11L9 12L7 15Z","M7 7L9 4H12L13 6ZM3 11L5 8H7Z"],
    brass:["M1 5L6 2L11 5V8L15 10V14L9 15L6 12L1 11Z","M2 5L6 3L10 5L6 7ZM7 10L11 9L14 10L10 12Z"],
    malachite:["M1 9L3 4L8 1L13 3L15 8L12 14L5 15Z","M3 9L5 5L9 3L13 6L9 5L6 7L5 11L9 13Z"],
    platinum:["M1 11L8 2L14 1L9 7L15 5L10 12L4 15Z","M2 11L9 3L12 2L6 10ZM6 13L13 7L9 12Z"],
    calcium:["M1 6L5 2H9V5H14V9H11V14H3V11H1Z","M2 6L6 3H8L5 6ZM5 10L9 6H13L9 10Z"],
    diamond:["M1 6L5 1H11L15 6L8 15Z","M2 6L5 2L6 6ZM6 6L8 2L11 6ZM6 7H10L8 14Z"],
    carbide:["M1 8L4 7L2 2L8 5L12 1L11 6L15 7L12 10L14 14L8 12L4 15L5 10Z","M4 4L8 6L10 4L8 9ZM9 10L13 8L11 11Z"],
    obsidian:["M0 0H16V16H0Z","M0 3L6 0L2 6ZM5 10L13 2L9 9L12 8L6 15ZM13 15L16 9V14Z"]
  };
  const MINERALS = [
    ["iron","铁矿","#378cff",2,5,3,2],
    ["sulfur","硫磺矿","#effa43",2,2,1,1],
    ["gold","金矿","#ffbd17",3,0,2,2],
    ["brass","黄铜矿","#e18232",3,0,2,2],
    ["malachite","孔雀石","#18eda0",3,0,.5,.5],
    ["platinum","铂金","#b1c3ff",3,0,1,1],
    ["calcium","碳酸钙","#fffbe1",3,0,.5,.5],
    ["diamond","钻石","#244cff",3,0,0,.5],
    ["carbide","电石","#cf86ff",3,0,0,1.5],
    ["obsidian","黑曜石","#251643",6,0,0,0],
  ].map(([id,name,color,tier,...weights],i)=>({id,name,color,tier,weights,feature:i+5,cut:cuts[id]}));
  const FEATURE = Object.freeze({
    NONE: 0,
    TREE: 1,
    COAL: 2,
    SILICA: 3, BEDROCK: 4, ...Object.fromEntries(MINERALS.map(m=>[m.id.toUpperCase(),m.feature])),
    CACTUS: 15,
    BIRCH_TREE: 16,
    PINE_TREE: 17,
    APPLE_TREE: 18,
    WILD_MUSHROOM: 19,
    FLOWER_CACTUS: 20,
    PRICKLY_PEAR: 21,
    DATE_PALM: 22,
    DESERT_ALOE: 23,
    MEDIUM_SEAGRASS: 24,
    LARGE_SEAGRASS: 25,
  });
  const PASSABLE_FEATURES = Object.freeze([
    FEATURE.COAL,
    FEATURE.SILICA,
    FEATURE.WILD_MUSHROOM,
    FEATURE.MEDIUM_SEAGRASS,
    FEATURE.LARGE_SEAGRASS,
    ...MINERALS.map(m=>m.feature),
  ]);
  const GRASS_PLANT_FEATURES = Object.freeze([
    FEATURE.TREE,
    FEATURE.BIRCH_TREE,
    FEATURE.PINE_TREE,
    FEATURE.APPLE_TREE,
    FEATURE.WILD_MUSHROOM,
  ]);
  const TREE_FEATURES = Object.freeze([
    FEATURE.TREE,
    FEATURE.BIRCH_TREE,
    FEATURE.PINE_TREE,
    FEATURE.APPLE_TREE,
    FEATURE.DATE_PALM,
  ]);
  const CACTUS_FEATURES = Object.freeze([
    FEATURE.CACTUS,
    FEATURE.FLOWER_CACTUS,
    FEATURE.PRICKLY_PEAR,
  ]);
  const DESERT_PLANT_FEATURES = Object.freeze([
    FEATURE.CACTUS,
    FEATURE.FLOWER_CACTUS,
    FEATURE.PRICKLY_PEAR,
    FEATURE.DATE_PALM,
    FEATURE.DESERT_ALOE,
  ]);
  const isTreeFeature = (feature) => TREE_FEATURES.includes(feature);
  const isCactusFeature = (feature) => CACTUS_FEATURES.includes(feature);
  const isGrassPlantFeature = (feature) => GRASS_PLANT_FEATURES.includes(feature);
  const isDesertPlantFeature = (feature) => DESERT_PLANT_FEATURES.includes(feature);
  const isSeagrassFeature = (feature) => feature === FEATURE.MEDIUM_SEAGRASS || feature === FEATURE.LARGE_SEAGRASS;
  const featureBlocksMovement = (feature) =>
    feature !== FEATURE.NONE && !PASSABLE_FEATURES.includes(feature);

  const CONFIG = Object.freeze({
    // Canvas / world units. The internal canvas is 480×300 pixels at 20px
    // per tile, which is exactly 24×15 tiles, upscaled with nearest-neighbour.
    TILE_SIZE: 20,
    VIEW_WIDTH: 480,
    VIEW_HEIGHT: 300,
    // Terrain is lazily generated in 16×16 chunks and cached up to this
    // many entries (oldest evicted first).
    CHUNK_SIZE: 16,
    CACHE_LIMIT: 192,
    // Natural population searches and distant-entity cleanup share this radius.
    MOB_ACTIVE_RADIUS: 50,
    MONSTER_APPROACH_RADIUS: 35,
    MAP_PORTAL_RANGE: 60,
    // Per-seed calibration: sample this many points to pin the ocean/rock
    // cut-offs so the target terrain ratios hold regardless of the seed.
    CALIBRATION_SAMPLES: 32768,
    CALIBRATION_EXTENT: 24000,
    // Player speed in pixels per second (walk / sprint).
    PLAYER_SPEED: 76,
    PLAYER_SPRINT_SPEED: 122,
    // Vital caps and rates.
    OXYGEN_MAX: 10,
    OXYGEN_DRAIN_PER_SECOND: 1,
    OXYGEN_REGEN_PER_SECOND: 1,
    HEALTH_MAX: 100,
    SATIETY_MAX: 100,
    SATIETY_GRACE_HOURS: 2,
    STARVATION_DAMAGE_PER_SECOND: 1,
    SATIETY_DRAIN_PER_GAME_DAY: 50,
    SATIETY_REGEN_HEALTH_PER_GAME_HOUR: 30,
    DROWN_DAMAGE_PER_SECOND: 10,
    // Ground drops disappear after one in-game day (~5 real minutes).
    DROP_LIFETIME_MS: 300000,
    // Time scale: 24 in-game hours pass in 300 real seconds.
    SECONDS_PER_GAME_DAY: 86400,
    REAL_SECONDS_PER_GAME_DAY: 300,
    GAME_START_HOUR: 6,
    SAMPLE_COUNT: 50000,
  });

  // Human-readable metadata for the HUD, minimap and world map.
  // `percent` is the target share used during seed calibration.
  const TERRAIN_META = Object.freeze({
    [TERRAIN.LAVA]: {key:"lava",name:"岩浆",uiColor:"#ff7521"},
    [TERRAIN.BEDROCK]: {key:"bedrock",name:"死石",uiColor:"#333440"},
    [TERRAIN.OCEAN]: Object.freeze({
      id: TERRAIN.OCEAN,
      key: "ocean",
      name: "海洋",
      percent: 20,
      uiColor: "#68b1b6",
    }),
    [TERRAIN.GRASS]: Object.freeze({
      id: TERRAIN.GRASS,
      key: "grass",
      name: "草地",
      percent: 30,
      uiColor: "#95b873",
    }),
    [TERRAIN.ROCK]: Object.freeze({
      id: TERRAIN.ROCK,
      key: "rock",
      name: "岩石",
      percent: 30,
      uiColor: "#b2aa9b",
    }),
    [TERRAIN.DESERT]: Object.freeze({
      id: TERRAIN.DESERT,
      key: "desert",
      name: "沙漠",
      percent: 20,
      uiColor: "#e2c36b",
    }),
  });

  // Terrain legend display order: desert, rock, grass, ocean.
  const TERRAIN_ORDER = Object.freeze([TERRAIN.DESERT, TERRAIN.ROCK, TERRAIN.GRASS, TERRAIN.OCEAN]);

  // Share the actual silhouette between drawing and gaze detection (no tile-sized hitbox).
  const ENDERMAN_PARTS = Object.freeze([
    [-4, -29, 8, 8], [-3, -20, 6, 12],
    [-7, -20, 2, 20], [5, -20, 2, 20],
    [-3, -8, 2, 16], [1, -8, 2, 16],
  ].map(part => Object.freeze(part)));
  const PORTAL_PALETTE = Object.freeze({ core: "#01030b", body: "#030917", edge: "#0a1d51", glow: "#15377e" });
  const PORTAL_TIMING = Object.freeze({ PREPARE: 1.5, EXCHANGE: 2, RELEASE: 2.5, END: 3, CAMERA_RETURN: 0.2, CAMERA_RETURN_MAX: 0.5 });
  function portalLightSources(effects = []) {
    return effects.filter(cast => cast.age < PORTAL_TIMING.END).flatMap(cast => cast.ends.map(end => ({
      x: end.x, y: end.y,
      radius: CONFIG.TILE_SIZE * (cast.age >= PORTAL_TIMING.PREPARE ? 6 : 4),
      strength: cast.age >= PORTAL_TIMING.PREPARE ? 0.98 : 0.85,
    })));
  }

  const TILE_COORD_BIAS = 0x2000000;
  const TILE_COORD_SPAN = 0x4000000;
  const packTile = (tx, ty) => (tx + TILE_COORD_BIAS) * TILE_COORD_SPAN + (ty + TILE_COORD_BIAS);
  const unpackTileX = (code) => Math.floor(code / TILE_COORD_SPAN) - TILE_COORD_BIAS;
  const unpackTileY = (code) => (code % TILE_COORD_SPAN) - TILE_COORD_BIAS;

  globalThis.Wilds = Object.assign(globalThis.Wilds || {}, {
    CONFIG,
    TERRAIN,
    FEATURE,
    MINERALS, PASSABLE_FEATURES,
    GRASS_PLANT_FEATURES,
    TREE_FEATURES,
    CACTUS_FEATURES,
    DESERT_PLANT_FEATURES,
    isTreeFeature,
    isCactusFeature,
    isGrassPlantFeature,
    isDesertPlantFeature,
    isSeagrassFeature,
    featureBlocksMovement,
    TERRAIN_META,
    TERRAIN_ORDER,
    ENDERMAN_PARTS,
    PORTAL_PALETTE,
    PORTAL_TIMING,
    portalLightSources,
    packTile,
    unpackTileX,
    unpackTileY,
  });
})();
