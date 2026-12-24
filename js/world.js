/* =========================================================
   Infinite procedural terrain (World Gen v3 — Provinces & Planar Rivers).

   Macro layout:
     - 1/3 ocean + 2/3 half-area continents (scaled 1/sqrt(2) vs original).
     - Continents are partitioned into domain-warped anisotropic Voronoi
       provinces that border each other seamlessly like map provinces,
       mixing compact, elongated and bizarre shapes.
     - Province biome ratio over continent land:
         Desert : Rockland : Grassland = 1 : 1 : 2 (25% / 25% / 50%).
     - Inside grassland provinces:
         Pure grass : Coal-free bare rock : Lakes = 7 : 1 : 2 (70% / 10% / 20%).
     - Inside desert provinces:
         ~80% sand / ~20% sandstone rock, keeping altar, 1–2 vaults (16x11)
         and 2–3 wells strictly on dry ground inside the province.

   Strict O(1) two-pass planar hydrology (HYDRO_CELL = 640):
     - Pass 1 (rawRiverCache): purely local main rivers (200–520 tiles,
       hard reach <= 580 tiles from mouth) + up to 2 outward-branching
       tributaries per river, self-intersection free.
     - Pass 2 (riverCache): deterministic +/-2 neighbor priority trimming so
       no two channels ever cross each other (zero X-junctions; natural Y/T
       confluences only, keeping branch junctions >= 24 tiles apart).
     - Grassland lake connectors also stop cleanly at the first river met.
     - Isolated small ponds (diameter 5–8, shallow only) dot rockland and
       desert provinces without ever connecting to rivers.

   Water depth rules:
     - Small ponds: always shallow (depth 1).
     - Rivers / tributaries / connectors: shallow within 1 tile of shore.
     - Ocean & grassland lakes: shallow within 2 tiles of shore.

   Freezes legacy v1 chunks cleanly for Scheme A save compatibility.
   ========================================================= */

(function () {
  "use strict";

  const { CONFIG, TERRAIN, FEATURE, packTile } = Wilds;
  const CHUNK_SIZE = CONFIG.CHUNK_SIZE;
  const WORLD_GEN_VERSION = 3;

  // Legacy v1 constants (frozen chunks only)
  const TARGET_OCEAN_V1 = 0.2;
  const TARGET_ROCK_V1 = 0.3;
  const ROCK_SHARE_OF_LAND_V1 = TARGET_ROCK_V1 / (1 - TARGET_OCEAN_V1);

  // Macro v3 target ratios (inland water counts toward continent land area)
  const TARGET_OCEAN_SHARE = 1 / 3;
  const TARGET_DESERT_OF_LAND = 0.25;
  const TARGET_ROCK_OF_NON_DESERT_LAND = 1 / 3; // 1/3 of 75% => 25% rockland, 50% grassland
  const TARGET_GRASS_LAKE_SHARE = 0.2; // 7:1:2 inside grassland
  const TARGET_GRASS_ROCK_SHARE = 0.1; // 10% of total grassland (12.5% of non-lake 80%)

  // Chunk metadata flags
  const META_NONE = 0;
  const META_WATER_OCEAN = 1;
  const META_WATER_RIVER = 2;
  const META_WATER_LAKE = 3;
  const META_WATER_POND = 4;
  const META_GRASS_ROCK = 5;

  // Anisotropic domain-warped Voronoi province constants
  const PROVINCE_CELL = 240;
  const PROVINCE_HALF_CELL = PROVINCE_CELL / 2;
  const PROVINCE_JITTER = PROVINCE_CELL * 0.34;
  const PROVINCE_SITE_CACHE_LIMIT = 32768;
  const PROVINCE_MAX_WARP = 110;
  const PROVINCE_BOUNDS_PAD = 360;
  const DESERT_LAVA_LIGHT_RADIUS = 4 * CONFIG.TILE_SIZE;
  const DESERT_LAVA_LIGHT_STRENGTH = 0.85;

  // Hydrology grid (max reach 580 < 640 => +/-2 raw neighbor cells capture every overlap)
  const HYDRO_CELL = 640;
  const HYDRO_CACHE_LIMIT = 1024;
  const LAKE_POND_MARGIN = 190;
  const RIVER_STEP = 4;
  const MAX_RIVER_REACH = 580;
  const MIN_JUNCTION_GAP = 24;
  const MIN_BRANCH_GAP = 28;
  const CALIBRATION_CACHE = new Map();
  const CALIBRATION_CACHE_LIMIT = 32;
  const CALIBRATION_V3_LAND_LIMIT = 8192;
  const STATIC_WORLD_CACHE = new Map();
  const STATIC_WORLD_CACHE_LIMIT = 4;

  // Half-area macro continent field (scaled by 1/sqrt(2) from 820/380/160/62)
  const CONTINENT_OCTAVES = Object.freeze([
    Object.freeze({ frequency: 1 / 580, amplitude: 0.56, offsetX: 17.3, offsetY: -8.1, salt: 0x1b56c4e9 }),
    Object.freeze({ frequency: 1 / 270, amplitude: 0.24, offsetX: -31.7, offsetY: 22.4, salt: 0x7feb352d }),
    Object.freeze({ frequency: 1 / 113, amplitude: 0.13, offsetX: 8.9, offsetY: 3.6, salt: 0x846ca68b }),
    Object.freeze({ frequency: 1 / 44, amplitude: 0.07, offsetX: -14.2, offsetY: -26.8, salt: 0x9e3779b1 }),
  ]);

  const CONTINENT_WARP = Object.freeze({
    frequency: 1 / 368,
    amplitude: 120,
    saltX: 0x5bf03635,
    saltY: 0x27d4eb2d,
  });

  // Legacy v1 rock field (still used only for v1 frozen chunks)
  const ROCK_OCTAVES = Object.freeze([
    Object.freeze({ frequency: 1 / 150, amplitude: 0.52, offsetX: 3.1, offsetY: -10.4, salt: 0x1e9f3a71 }),
    Object.freeze({ frequency: 1 / 72, amplitude: 0.30, offsetX: 17.3, offsetY: 8.2, salt: 0x7c3d9b45 }),
    Object.freeze({ frequency: 1 / 34, amplitude: 0.18, offsetX: -9.7, offsetY: 21.6, salt: 0x53a8e21d }),
  ]);

  const ROCK_WARP = Object.freeze({
    frequency: 1 / 220,
    amplitude: 58,
    saltX: 0xabcdef01,
    saltY: 0x13579bdf,
  });

  const VIEW_HALF_W = Math.floor(CONFIG.VIEW_WIDTH / CONFIG.TILE_SIZE / 2);
  const VIEW_HALF_H = Math.floor(CONFIG.VIEW_HEIGHT / CONFIG.TILE_SIZE / 2);
  const SPAWN_CENTER_STEP = 18;
  const SPAWN_CENTER_RADIUS = 1080;
  const SPAWN_CLEARING_RADIUS = 28;
  const SPAWN_SAMPLE_X = Object.freeze([-12, -8, -4, 0, 4, 8, 12]);
  const SPAWN_SAMPLE_Y = Object.freeze([-7, -4, 0, 4, 7]);

  // Surface feature density fields
  const TREE_FIELD = Object.freeze({
    frequency: 0.045,
    offsetX: 11.7,
    offsetY: -7.3,
    salt: 0x3a5f18d7,
    rollSalt: 0x74c2a91b,
    baseChance: 0.012,
    chanceScale: 0.15,
  });

  const COAL_FIELD = Object.freeze({
    frequency: 0.07,
    offsetX: 4.2,
    offsetY: 9.1,
    salt: 0x7e2a4c91,
    rollSalt: 0x19d4e6af,
    baseChance: 0.018,
    chanceScale: 0.18,
  });

  const CACTUS_FIELD = Object.freeze({
    frequency: 0.055,
    offsetX: -6.4,
    offsetY: 13.2,
    salt: 0x4c9e21b7,
    rollSalt: 0x82a71d3f,
    baseChance: 0.011,
    chanceScale: 0.062,
  });

  const SEAGRASS_FIELD = Object.freeze({
    frequency: 0.095,
    offsetX: 6.3,
    offsetY: -11.4,
    salt: 0x2d9c61a3,
    rollSalt: 0x67b4e29d,
    typeSalt: 0x41e7b825,
  });

  const GRASS_PLANT_WEIGHTS = Object.freeze([
    Object.freeze([FEATURE.TREE, 3]),
    Object.freeze([FEATURE.BIRCH_TREE, 3]),
    Object.freeze([FEATURE.PINE_TREE, 3]),
    Object.freeze([FEATURE.APPLE_TREE, 3]),
    Object.freeze([FEATURE.WILD_MUSHROOM, 1]),
  ]);

  const DESERT_PLANT_WEIGHTS = Object.freeze([
    Object.freeze([FEATURE.CACTUS, 4]),
    Object.freeze([FEATURE.FLOWER_CACTUS, 6]),
    Object.freeze([FEATURE.PRICKLY_PEAR, 2]),
    Object.freeze([FEATURE.DATE_PALM, 2]),
    Object.freeze([FEATURE.DESERT_ALOE, 2]),
  ]);

  function pickWeightedFeature(entries, roll) {
    let total = 0;
    for (let i = 0; i < entries.length; i += 1) total += entries[i][1];
    let target = roll * total;
    for (let i = 0; i < entries.length; i += 1) {
      target -= entries[i][1];
      if (target < 0) return entries[i][0];
    }
    return entries[entries.length - 1][0];
  }

  function imul(a, b) {
    return Math.imul(a | 0, b | 0);
  }

  /** Deterministic 2D integer hash in [0, 1). */
  function hash2(x, y, seed) {
    let h = imul(x, 0x27d4eb2d) ^ imul(y, 0x165667b1) ^ (seed | 0);
    h = imul(h ^ (h >>> 15), 0x2c1b3c6d);
    h = imul(h ^ (h >>> 12), 0x297a2d39);
    h ^= h >>> 15;
    return (h >>> 0) / 4294967296;
  }

  function hashSeedInt(x, y, seed) {
    let h = imul(x, 0x27d4eb2d) ^ imul(y, 0x165667b1) ^ (seed | 0);
    h = imul(h ^ (h >>> 15), 0x2c1b3c6d);
    h = imul(h ^ (h >>> 12), 0x297a2d39);
    h ^= h >>> 15;
    return h >>> 0;
  }

  function mulberry32(seed) {
    let state = seed | 0;
    return function random() {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function fade(t) {
    return t * t * t * (t * (t * 6 - 15) + 10);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function clamp01(v) {
    return v <= 0 ? 0 : v >= 1 ? 1 : v;
  }

  function noise2(x, y, seed) {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const u = fade(x - x0);
    const v = fade(y - y0);
    return lerp(
      lerp(hash2(x0, y0, seed), hash2(x0 + 1, y0, seed), u),
      lerp(hash2(x0, y0 + 1, seed), hash2(x0 + 1, y0 + 1, seed), u),
      v
    );
  }

  function warpedFbm(x, y, seed, warp, octaves) {
    const warpX = noise2(x * warp.frequency + 9.3, y * warp.frequency - 5.1, seed ^ warp.saltX);
    const warpY = noise2(x * warp.frequency - 4.7, y * warp.frequency + 12.6, seed ^ warp.saltY);
    const wx = x + (warpX - 0.5) * warp.amplitude;
    const wy = y + (warpY - 0.5) * warp.amplitude;
    let sum = 0;
    let totalWeight = 0;
    for (let i = 0; i < octaves.length; i += 1) {
      const oct = octaves[i];
      sum += oct.amplitude * noise2(wx * oct.frequency + oct.offsetX, wy * oct.frequency + oct.offsetY, seed ^ oct.salt);
      totalWeight += oct.amplitude;
    }
    return sum / totalWeight;
  }

  /** Broad continent/ocean field. Low values become ocean. */
  function oceanValueAt(x, y, seed) {
    return warpedFbm(x, y, seed, CONTINENT_WARP, CONTINENT_OCTAVES);
  }

  /** Legacy v1 rock field. */
  function rockValueAt(x, y, seed) {
    return warpedFbm(x, y, seed, ROCK_WARP, ROCK_OCTAVES);
  }

  /** Exposed bare-rock outcrop field inside grassland (10% of grassland, no coal). */
  function grassRockValueAt(x, y, seed) {
    return noise2(x / 14 - 4.2, y / 14 + 7.5, seed ^ 0x3f8c2a51) * 0.65 +
      noise2(x / 6 + 9.1, y / 6 - 3.4, seed ^ 0x71d4e92b) * 0.35;
  }

  /** Sandstone outcrop field inside desert regions (~20% desert rock). */
  function desertRockValueAt(x, y, seed) {
    return noise2(x / 11 + 3.7, y / 11 - 6.1, seed ^ 0x5c3a8d17) * 0.65 +
      noise2(x / 4.5 - 2.3, y / 4.5 + 8.9, seed ^ 0x1e9b4f23) * 0.35;
  }

  /** Smooth organic grassland lake noise field (7:1:2 inside grassland provinces). */
  function grassLakeValueAt(x, y, seed) {
    const wx = x + (noise2(x / 92 + 5.4, y / 92 - 3.7, seed ^ 0x61b2c3d4) - 0.5) * 22;
    const wy = y + (noise2(x / 92 - 6.2, y / 92 + 8.1, seed ^ 0x2f4e6d8c) - 0.5) * 22;
    return noise2(wx / 76 + 11.3, wy / 76 - 5.9, seed ^ 0x47a9e1c3) * 0.72 +
      noise2(wx / 34 - 2.8, wy / 34 + 9.4, seed ^ 0x8d5b3a7f) * 0.28;
  }

  function grassLakeMask(oceanVal, edgeGap, oceanThreshold) {
    const coastMask = clamp01((oceanVal - oceanThreshold) / 0.032);
    const borderMask = clamp01((edgeGap - 4) / 14);
    return coastMask * borderMask;
  }

  /* -----------------------------------------------------------------------
     Domain-warped anisotropic Voronoi province system (seamless borders,
     mixing compact, elongated and bizarre shapes).
     ----------------------------------------------------------------------- */

  function warpDeltaX(x, y, seed) {
    return (noise2(x / 260 + 7.1, y / 260 - 4.3, seed ^ 0x3a91c5d7) - 0.5) * 72 +
      (noise2(x / 95 - 2.6, y / 95 + 11.8, seed ^ 0x6e42b8f1) - 0.5) * 26 +
      (noise2(x / 35 + 15.2, y / 35 - 8.4, seed ^ 0x1d73a9e5) - 0.5) * 8;
  }

  function warpDeltaY(x, y, seed) {
    return (noise2(x / 260 - 9.4, y / 260 + 6.2, seed ^ 0x5c27e1b3) - 0.5) * 72 +
      (noise2(x / 95 + 13.7, y / 95 - 5.1, seed ^ 0x2b84d6a9) - 0.5) * 26 +
      (noise2(x / 35 - 6.8, y / 35 + 12.5, seed ^ 0x4f19c37b) - 0.5) * 8;
  }

  function buildProvinceSite(px, py, seed) {
    const ox = (hash2(px, py, seed ^ 0x41a2b3c4) * 2 - 1) * PROVINCE_JITTER;
    const oy = (hash2(px, py, seed ^ 0x91d2e3f4) * 2 - 1) * PROVINCE_JITTER;
    const sx = px * PROVINCE_CELL + PROVINCE_HALF_CELL + ox;
    const sy = py * PROVINCE_CELL + PROVINCE_HALF_CELL + oy;
    const rot = hash2(px, py, seed ^ 0x13572468) * Math.PI;
    const archetype = hash2(px, py, seed ^ 0x7b3e19a5);
    const rStretch = hash2(px, py, seed ^ 0x24681357);
    const rWeight = hash2(px, py, seed ^ 0x8a4c2e61);

    let stretch = 1;
    let weight = 1;
    if (archetype < 0.35) {
      // Compact, fairly regular province
      stretch = 1.0 + rStretch * 0.35;
      weight = 0.88 + rWeight * 0.27;
    } else if (archetype < 0.70) {
      // Elongated ribbon-like province
      stretch = 1.85 + rStretch * 1.40;
      weight = 0.85 + rWeight * 0.40;
    } else {
      // Bizarre / giant-or-tiny irregular province
      stretch = 1.15 + rStretch * 1.50;
      weight = 0.62 + rWeight * 0.86;
    }
    const sqrtS = Math.sqrt(stretch);
    return {
      px,
      py,
      id: px + "," + py,
      sx,
      sy,
      rot,
      cosR: Math.cos(rot),
      sinR: Math.sin(rot),
      invSx: 1 / sqrtS,
      invSy: sqrtS,
      stretch,
      weight,
      invWeight: 1 / weight,
      invWeightSq: 1 / (weight * weight),
      desertRank: hash2(px, py, seed ^ 0x6c8e9cf5),
      rockRank: hash2(px, py, seed ^ 0x2a7d4e19),
    };
  }

  function makeProvinceSystem(seed) {
    const siteCache = new Map();
    const centerCache = new Map();

    function getSite(px, py) {
      const k = packTile(px, py);
      let s = siteCache.get(k);
      if (!s) {
        s = buildProvinceSite(px, py, seed);
        siteCache.set(k, s);
        if (siteCache.size > PROVINCE_SITE_CACHE_LIMIT) {
          siteCache.delete(siteCache.keys().next().value);
        }
      }
      return s;
    }

    function provinceAt(tx, ty) {
      const wx = tx + warpDeltaX(tx, ty, seed);
      const wy = ty + warpDeltaY(tx, ty, seed);
      const bx = Math.floor(wx / PROVINCE_CELL);
      const by = Math.floor(wy / PROVINCE_CELL);

      let best = null;
      let d1Sq = Infinity;
      let d2Sq = Infinity;

      for (let ny = by - 2; ny <= by + 2; ny += 1) {
        for (let nx = bx - 2; nx <= bx + 2; nx += 1) {
          const site = getSite(nx, ny);
          const dx = wx - site.sx;
          const dy = wy - site.sy;
          const rx = (dx * site.cosR + dy * site.sinR) * site.invSx;
          const ry = (-dx * site.sinR + dy * site.cosR) * site.invSy;
          const scoreSq = (rx * rx + ry * ry) * site.invWeightSq;
          if (scoreSq < d1Sq) {
            d2Sq = d1Sq;
            d1Sq = scoreSq;
            best = site;
          } else if (scoreSq < d2Sq) {
            d2Sq = scoreSq;
          }
        }
      }
      const dist1 = Math.sqrt(d1Sq);
      const dist2 = Math.sqrt(d2Sq);
      return { px: best.px, py: best.py, site: best, dist1, dist2, edgeGap: dist2 - dist1 };
    }

    function provinceWorldCenter(px, py) {
      const k = packTile(px, py);
      let c = centerCache.get(k);
      if (!c) {
        const site = getSite(px, py);
        let cx = site.sx;
        let cy = site.sy;
        for (let i = 0; i < 4; i += 1) {
          cx = site.sx - warpDeltaX(cx, cy, seed);
          cy = site.sy - warpDeltaY(cx, cy, seed);
        }
        c = { cx: Math.round(cx), cy: Math.round(cy) };
        centerCache.set(k, c);
        if (centerCache.size > PROVINCE_SITE_CACHE_LIMIT) {
          centerCache.delete(centerCache.keys().next().value);
        }
      }
      return c;
    }

    return { getSite, provinceAt, provinceWorldCenter };
  }

  const ELIGIBLE_OCEAN_RING = Object.freeze([
    [22, 0], [-22, 0], [0, 22], [0, -22],
    [32, 32], [32, -32], [-32, 32], [-32, -32],
  ]);
  const ELIGIBLE_OWNER_RING = Object.freeze([
    [20, 0], [-20, 0], [0, 20], [0, -20],
  ]);

  function makeDesertEligibilityChecker(provs, seed, oceanThreshold, cache) {
    return function isDesertProvinceEligible(px, py) {
      const k = packTile(px, py);
      const cached = cache.get(k);
      if (cached !== undefined) return cached;

      const site = provs.getSite(px, py);
      if (site.stretch > 2.35) {
        cache.set(k, false);
        return false;
      }
      const { cx, cy } = provs.provinceWorldCenter(px, py);
      if (oceanValueAt(cx, cy, seed) < oceanThreshold) {
        cache.set(k, false);
        return false;
      }
      for (let i = 0; i < ELIGIBLE_OCEAN_RING.length; i += 1) {
        if (oceanValueAt(cx + ELIGIBLE_OCEAN_RING[i][0], cy + ELIGIBLE_OCEAN_RING[i][1], seed) < oceanThreshold) {
          cache.set(k, false);
          return false;
        }
      }
      const cp = provs.provinceAt(cx, cy);
      if (cp.px !== px || cp.py !== py) {
        cache.set(k, false);
        return false;
      }
      for (let i = 0; i < ELIGIBLE_OWNER_RING.length; i += 1) {
        const rp = provs.provinceAt(cx + ELIGIBLE_OWNER_RING[i][0], cy + ELIGIBLE_OWNER_RING[i][1]);
        if (rp.px !== px || rp.py !== py) {
          cache.set(k, false);
          return false;
        }
      }
      cache.set(k, true);
      return true;
    };
  }

  function buildDesertRegion(px, py, seed, provs, oceanThreshold) {
    const site = provs.getSite(px, py);
    const { cx, cy } = provs.provinceWorldCenter(px, py);
    const id = px + "," + py;

    const ownsLand = (tx, ty) => {
      if (oceanValueAt(tx, ty, seed) < oceanThreshold) return false;
      const p = provs.provinceAt(tx, ty);
      return p.px === px && p.py === py;
    };

    const contains = (tx, ty) => {
      const p = provs.provinceAt(tx, ty);
      return p.px === px && p.py === py;
    };

    const rectFitsProvince = (rx, ry, rw, rh, pad) => {
      const x0 = rx - pad;
      const x1 = rx + rw - 1 + pad;
      const y0 = ry - pad;
      const y1 = ry + rh - 1 + pad;
      for (let y = y0; y <= y1; y += 4) {
        if (!ownsLand(x0, y) || !ownsLand(x1, y)) return false;
      }
      for (let x = x0; x <= x1; x += 4) {
        if (!ownsLand(x, y0) || !ownsLand(x, y1)) return false;
      }
      return ownsLand(Math.round((x0 + x1) * 0.5), Math.round((y0 + y1) * 0.5)) &&
        ownsLand(x1, y1) && ownsLand(x0, y1) && ownsLand(x1, y0);
    };

    const tileFitsProvince = (tx, ty, pad) => {
      for (let dy = -pad; dy <= pad; dy += pad || 1) {
        for (let dx = -pad; dx <= pad; dx += pad || 1) {
          if (!ownsLand(tx + dx, ty + dy)) return false;
        }
      }
      return true;
    };

    const altar = { tx: cx, ty: cy };
    const vaults = [];
    const overlapsVault = (a, b, gap = 4) => !(
      a.tx + a.w + gap <= b.tx || b.tx + b.w + gap <= a.tx ||
      a.ty + a.h + gap <= b.ty || b.ty + b.h + gap <= a.ty
    );
    const makeVault = (index, angle, dist) => {
      const vcx = cx + Math.round(Math.cos(angle) * dist);
      const vcy = cy + Math.round(Math.sin(angle) * dist);
      const w = 16;
      const h = 11;
      const vx = vcx - 8;
      const vy = vcy - 5;
      return {
        id: "vault:" + id + ":" + index,
        tx: vx,
        ty: vy,
        w,
        h,
        doorTx: vx,
        doorTy: vy + 5,
        bossTx: vx + 11.5,
        bossTy: vy + 5,
      };
    };

    const findVault = (index, prefAngle, other) => {
      // Search along province major axis first so elongated desert provinces always fit 16x11 vaults.
      for (const dist of [24, 28, 34, 40, 20, 46, 52]) {
        for (let a = 0; a < 16; a += 1) {
          const offset = a === 0 ? 0 : (a % 2 ? 1 : -1) * Math.ceil(a / 2) * (Math.PI / 8);
          const cand = makeVault(index, prefAngle + offset, dist);
          if (Math.hypot(cand.tx + 8 - cx, cand.ty + 5 - cy) < 16) continue;
          if (other && overlapsVault(other, cand, 4)) continue;
          if (rectFitsProvince(cand.tx, cand.ty, cand.w, cand.h, 2)) return cand;
        }
      }
      return makeVault(index, prefAngle, 23);
    };

    const v0Angle = site.rot + (hash2(px, py, seed ^ 0x3b81f29a) < 0.5 ? 0 : Math.PI);
    const v0 = findVault(0, v0Angle, null);
    vaults.push(v0);

    if (hash2(px, py, seed ^ 0x2d41e9c3) < 0.5) {
      const v1 = findVault(1, v0Angle + Math.PI, v0);
      if (!overlapsVault(v0, v1, 4) && rectFitsProvince(v1.tx, v1.ty, v1.w, v1.h, 2)) {
        vaults.push(v1);
      }
    }

    const nearAnyVault = (tx, ty, pad) => {
      for (const v of vaults) {
        if (tx >= v.tx - pad && tx <= v.tx + v.w - 1 + pad && ty >= v.ty - pad && ty <= v.ty + v.h - 1 + pad) {
          return true;
        }
      }
      return false;
    };

    // Exactly 2 or 3 desert wells strictly inside the province and within 54 tiles of center.
    const wellCount = hash2(px, py, seed ^ 0x517cc1b7) < 0.5 ? 2 : 3;
    const wells = [];
    const baseWellAngle = site.rot + hash2(px, py, seed ^ 0x62b1a4d5) * Math.PI * 2;
    const canPlaceWell = (wx, wy, strictProvince = true) => {
      if (Math.hypot(wx - altar.tx, wy - altar.ty) < 12) return false;
      if (Math.hypot(wx - cx, wy - cy) > 54) return false;
      if (nearAnyVault(wx, wy, 5)) return false;
      for (const prev of wells) {
        if (Math.hypot(wx - prev.tx, wy - prev.ty) < 18) return false;
      }
      return strictProvince ? tileFitsProvince(wx, wy, 2) : ownsLand(wx, wy);
    };

    for (let i = 0; i < wellCount; i += 1) {
      let chosen = null;
      for (let attempt = 0; attempt < 28 && !chosen; attempt += 1) {
        const sectorAngle = baseWellAngle + (i * Math.PI * 2) / wellCount +
          (hash2(px * 13 + i, py * 17 + attempt, seed ^ 0x19e3c5a7) - 0.5) * 1.1;
        const dist = 15 + Math.floor(hash2(px * 7 + attempt, py * 29 + i, seed ^ 0x74a2b8d1) * 34);
        const wx = cx + Math.round(Math.cos(sectorAngle) * dist);
        const wy = cy + Math.round(Math.sin(sectorAngle) * dist);
        if (canPlaceWell(wx, wy, true)) chosen = { wx, wy };
      }
      if (!chosen) {
        outer: for (let d = 14; d <= 54; d += 3) {
          for (let a = 0; a < 24; a += 1) {
            const ang = site.rot + (a * Math.PI * 2) / 24 + i * 0.7;
            const wx = cx + Math.round(Math.cos(ang) * d);
            const wy = cy + Math.round(Math.sin(ang) * d);
            if (canPlaceWell(wx, wy, true)) { chosen = { wx, wy }; break outer; }
          }
        }
      }
      if (!chosen) {
        outer2: for (let d = 12; d <= 54; d += 3) {
          for (let a = 0; a < 24; a += 1) {
            const ang = site.rot + (a * Math.PI * 2) / 24 + i * 0.7;
            const wx = cx + Math.round(Math.cos(ang) * d);
            const wy = cy + Math.round(Math.sin(ang) * d);
            if (canPlaceWell(wx, wy, false)) { chosen = { wx, wy }; break outer2; }
          }
        }
      }
      if (chosen) {
        wells.push(Object.freeze({ id: "well:" + id + ":" + i, tx: chosen.wx, ty: chosen.wy }));
      }
    }
    const well = wells[0] || Object.freeze({ id: "well:" + id + ":0", tx: cx + 14, ty: cy + 14 });

    const isProtected = (tx, ty) => {
      if (Math.abs(tx - altar.tx) <= 5 && Math.abs(ty - altar.ty) <= 5) return true;
      for (const w of wells) {
        if (Math.abs(tx - w.tx) <= 2 && Math.abs(ty - w.ty) <= 2) return true;
      }
      return nearAnyVault(tx, ty, 2);
    };

    const isNearFacility = (tx, ty, extraPad = 0) => {
      const altarPad = 8 + extraPad;
      if (Math.abs(tx - altar.tx) <= altarPad && Math.abs(ty - altar.ty) <= altarPad) return true;
      const wellPad = 5 + extraPad;
      for (const w of wells) {
        if (Math.abs(tx - w.tx) <= wellPad && Math.abs(ty - w.ty) <= wellPad) return true;
      }
      return nearAnyVault(tx, ty, 4 + extraPad);
    };

    const lavaTiles = new Map();
    for (let k = 0; k < 3; k += 1) {
      if (hash2(px * 17 + k, py * 31 - k, seed ^ 0x6f2d8c41) >= 0.72) continue;
      const la = site.rot + hash2(px * 11 + k, py * 13 + 7, seed ^ 0x4b12e9a5) * Math.PI * 2;
      const ld = 14 + Math.floor(hash2(px * 23 - k, py * 19 + 3, seed ^ 0x7a34b2d9) * 38);
      const lx0 = cx + Math.round(Math.cos(la) * ld);
      const ly0 = cy + Math.round(Math.sin(la) * ld);
      const radiusSq = k === 0 ? 2.5 : 2.1;
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          if (dx * dx + dy * dy > radiusSq) continue;
          const lx = lx0 + dx;
          const ly = ly0 + dy;
          if (!ownsLand(lx, ly) || isProtected(lx, ly)) continue;
          lavaTiles.set(packTile(lx, ly), {
            tx: lx,
            ty: ly,
            x: (lx + 0.5) * CONFIG.TILE_SIZE,
            y: (ly + 0.5) * CONFIG.TILE_SIZE,
            radius: DESERT_LAVA_LIGHT_RADIUS,
            strength: DESERT_LAVA_LIGHT_STRENGTH,
          });
        }
      }
    }

    return Object.freeze({
      id,
      mx: px,
      my: py,
      cx,
      cy,
      altar,
      well,
      wells: Object.freeze(wells),
      vaults: Object.freeze(vaults),
      lavaTiles,
      contains,
      isProtected,
      isNearFacility,
    });
  }

  function classifyV1(oceanValue, rockValue, thresholds) {
    if (oceanValue < thresholds.ocean) return TERRAIN.OCEAN;
    if (rockValue > thresholds.rock) return TERRAIN.ROCK;
    return TERRAIN.GRASS;
  }

  /* -----------------------------------------------------------------------
     Planar geometry helpers (zero X-junctions for river network)
     ----------------------------------------------------------------------- */

  function distToSegmentSq(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    let t = lenSq > 1e-8 ? ((px - x1) * dx + (py - y1) * dy) / lenSq : 0;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const qx = x1 + t * dx;
    const qy = y1 + t * dy;
    return (px - qx) * (px - qx) + (py - qy) * (py - qy);
  }

  function closestPointOnSegment(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    let t = lenSq > 1e-8 ? ((px - x1) * dx + (py - y1) * dy) / lenSq : 0;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const x = x1 + t * dx;
    const y = y1 + t * dy;
    return { x, y, t, dSq: (px - x) * (px - x) + (py - y) * (py - y) };
  }

  function segmentIntersection(a1x, a1y, a2x, a2y, b1x, b1y, b2x, b2y) {
    const dax = a2x - a1x;
    const day = a2y - a1y;
    const dbx = b2x - b1x;
    const dby = b2y - b1y;
    const denom = dax * dby - day * dbx;
    if (Math.abs(denom) < 1e-9) return null;
    const qpx = b1x - a1x;
    const qpy = b1y - a1y;
    const t = (qpx * dby - qpy * dbx) / denom;
    const u = (qpx * day - qpy * dax) / denom;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
      return { t, u, x: a1x + t * dax, y: a1y + t * day };
    }
    return null;
  }

  function segToSegDistInfo(a1x, a1y, a2x, a2y, b1x, b1y, b2x, b2y) {
    const inter = segmentIntersection(a1x, a1y, a2x, a2y, b1x, b1y, b2x, b2y);
    if (inter) {
      return { dSq: 0, t: inter.t, x: inter.x, y: inter.y, intersect: true };
    }
    const c1 = closestPointOnSegment(a2x, a2y, b1x, b1y, b2x, b2y);
    const c2 = closestPointOnSegment(a1x, a1y, b1x, b1y, b2x, b2y);
    const c3 = closestPointOnSegment(b1x, b1y, a1x, a1y, a2x, a2y);
    const c4 = closestPointOnSegment(b2x, b2y, a1x, a1y, a2x, a2y);
    let bestD = c1.dSq;
    let bestT = 1;
    let bestX = c1.x;
    let bestY = c1.y;
    if (c2.dSq < bestD) { bestD = c2.dSq; bestT = 0; bestX = c2.x; bestY = c2.y; }
    if (c3.dSq < bestD) { bestD = c3.dSq; bestT = c3.t; bestX = b1x; bestY = b1y; }
    if (c4.dSq < bestD) { bestD = c4.dSq; bestT = c4.t; bestX = b2x; bestY = b2y; }
    return { dSq: bestD, t: bestT, x: bestX, y: bestY, intersect: false };
  }

  function comparePrio(a, b) {
    if (a.tier !== b.tier) return a.tier - b.tier;
    if (a.hash !== b.hash) return a.hash - b.hash;
    if (a.hx !== b.hx) return a.hx - b.hx;
    if (a.hy !== b.hy) return a.hy - b.hy;
    return a.idx - b.idx;
  }

  function makeIrregularBlob(cx, cy, baseR, rng, maxStretch = 1.35) {
    const rot = rng() * Math.PI * 2;
    const stretch = 1 / maxStretch + rng() * (maxStretch - 1 / maxStretch);
    const cosR = Math.cos(rot);
    const sinR = Math.sin(rot);
    const a2 = 0.08 + rng() * 0.1;
    const a3 = 0.06 + rng() * 0.07;
    const a4 = 0.04 + rng() * 0.05;
    const p2 = rng() * Math.PI * 2;
    const p3 = rng() * Math.PI * 2;
    const p4 = rng() * Math.PI * 2;
    const boundR = Math.ceil(baseR * Math.max(stretch, 1 / stretch) * (1 + a2 + a3 + a4)) + 2;
    return {
      cx,
      cy,
      baseR,
      cosR,
      sinR,
      invSx: 1 / stretch,
      invSy: stretch,
      a2, a3, a4,
      p2, p3, p4,
      minX: Math.floor(cx - boundR),
      minY: Math.floor(cy - boundR),
      maxX: Math.ceil(cx + boundR),
      maxY: Math.ceil(cy + boundR),
      contains(x, y) {
        if (x < this.minX || x > this.maxX || y < this.minY || y > this.maxY) return false;
        const dx = x - this.cx;
        const dy = y - this.cy;
        const rx = (dx * this.cosR + dy * this.sinR) * this.invSx;
        const ry = (-dx * this.sinR + dy * this.cosR) * this.invSy;
        const dist = Math.hypot(rx, ry);
        const ang = Math.atan2(ry, rx);
        const mod = 1 + this.a2 * Math.sin(2 * ang + this.p2) +
          this.a3 * Math.sin(3 * ang + this.p3) +
          this.a4 * Math.sin(4 * ang + this.p4);
        return dist <= this.baseR * mod;
      },
    };
  }

  /**
   * Calibrate cut-offs for this seed:
   *   - v3: 1/3 ocean, 2/3 half-area continents;
   *         provinces partitioned into 25% desert / 25% rockland / 50% grassland;
   *         grassland partitioned into 70% grass / 10% coal-free rock / 20% lake.
   *   - v1: frozen legacy 20% ocean, 50% grass, 30% rock.
   */
  function calibrate(seed) {
    const cacheKey = seed >>> 0;
    const cachedThresholds = CALIBRATION_CACHE.get(cacheKey);
    if (cachedThresholds) return cachedThresholds;

    const count = CONFIG.CALIBRATION_SAMPLES;
    const extent = CONFIG.CALIBRATION_EXTENT;
    const oceanValues = new Float64Array(count);
    const rockValues = new Float32Array(count);
    const sampleTx = new Int32Array(count);
    const sampleTy = new Int32Array(count);
    const random = mulberry32(seed ^ 0x9e3779b9);

    for (let i = 0; i < count; i += 1) {
      const x = (random() * 2 - 1) * extent;
      const y = (random() * 2 - 1) * extent;
      sampleTx[i] = Math.floor(x);
      sampleTy[i] = Math.floor(y);
      oceanValues[i] = oceanValueAt(x, y, seed);
      rockValues[i] = rockValueAt(x, y, seed);
    }

    // Legacy v1 thresholds
    const sortedOceanV1 = Float64Array.from(oceanValues);
    sortedOceanV1.sort();
    const oceanV1 = sortedOceanV1[Math.floor(count * TARGET_OCEAN_V1)];
    const landRockV1 = new Float32Array(count);
    let landCountV1 = 0;
    for (let i = 0; i < count; i += 1) {
      if (oceanValues[i] >= oceanV1) landRockV1[landCountV1++] = rockValues[i];
    }
    const landSliceV1 = landRockV1.subarray(0, landCountV1);
    landSliceV1.sort();
    const rockV1 = landSliceV1[Math.floor(landCountV1 * (1 - ROCK_SHARE_OF_LAND_V1))];

    // v3 continent / ocean threshold: 1/3 ocean, 2/3 continent
    const oceanV3 = sortedOceanV1[Math.floor(count * TARGET_OCEAN_SHARE)];

    const provs = makeProvinceSystem(seed);
    const eligCache = new Map();
    const isDesertEligible = makeDesertEligibilityChecker(provs, seed, oceanV3, eligCache);

    const landIndices = new Int32Array(count);
    let nearLandCount = 0;
    for (let i = 0; i < count; i += 1) {
      if (oceanValues[i] >= oceanV3 && Math.abs(sampleTx[i]) <= 8000 && Math.abs(sampleTy[i]) <= 8000) {
        landIndices[nearLandCount++] = i;
      }
    }
    let poolCount = nearLandCount;
    if (poolCount < 4096) {
      poolCount = 0;
      for (let i = 0; i < count; i += 1) {
        if (oceanValues[i] >= oceanV3) landIndices[poolCount++] = i;
      }
    }

    const chosenCap = Math.min(poolCount, CALIBRATION_V3_LAND_LIMIT);
    const desertRanks = new Float32Array(chosenCap);
    const sampleDesertRank = new Float32Array(chosenCap);
    const sampleRockRank = new Float32Array(chosenCap);
    const sampleDesertOk = new Uint8Array(chosenCap);
    const sampleOcean = new Float32Array(chosenCap);
    const sampleEdgeGap = new Float32Array(chosenCap);
    const sampleXArr = new Int32Array(chosenCap);
    const sampleYArr = new Int32Array(chosenCap);
    let eligCount = 0;

    for (let k = 0; k < chosenCap; k += 1) {
      const idx = poolCount <= chosenCap ? landIndices[k] : landIndices[Math.floor((k * poolCount) / chosenCap)];
      const tx = sampleTx[idx];
      const ty = sampleTy[idx];
      const p = provs.provinceAt(tx, ty);
      const ok = isDesertEligible(p.px, p.py) ? 1 : 0;
      sampleDesertOk[k] = ok;
      sampleDesertRank[k] = p.site.desertRank;
      sampleRockRank[k] = p.site.rockRank;
      sampleOcean[k] = oceanValues[idx];
      sampleEdgeGap[k] = p.edgeGap;
      sampleXArr[k] = tx;
      sampleYArr[k] = ty;
      if (ok) desertRanks[eligCount++] = p.site.desertRank;
    }

    // Desert province rank cut: exactly 25% of total continent land area
    const desertSlice = desertRanks.subarray(0, eligCount);
    desertSlice.sort();
    const targetDesertCount = Math.floor(chosenCap * TARGET_DESERT_OF_LAND);
    let desertRankCut = 1.0;
    if (eligCount > 0 && targetDesertCount < eligCount) {
      desertRankCut = desertSlice[targetDesertCount];
    } else if (eligCount > 0) {
      desertRankCut = 1.01;
    }

    // Rockland province rank cut: 1/3 of non-desert 75% land => 25% of total continent land area
    const rockRanks = new Float32Array(chosenCap);
    let nonDesertCount = 0;
    for (let k = 0; k < chosenCap; k += 1) {
      if (sampleDesertOk[k] && sampleDesertRank[k] < desertRankCut) continue;
      rockRanks[nonDesertCount++] = sampleRockRank[k];
    }
    const rockSlice = rockRanks.subarray(0, nonDesertCount);
    rockSlice.sort();
    const rockRankCut = nonDesertCount
      ? rockSlice[Math.min(nonDesertCount - 1, Math.floor(nonDesertCount * TARGET_ROCK_OF_NON_DESERT_LAND))]
      : 0.33;

    // Grassland lake threshold: 20% of grassland provinces (masked near coastlines & borders)
    const grassLakeVals = new Float32Array(chosenCap);
    let grassCount = 0;
    for (let k = 0; k < chosenCap; k += 1) {
      if (sampleDesertOk[k] && sampleDesertRank[k] < desertRankCut) continue;
      if (sampleRockRank[k] < rockRankCut) continue;
      const mask = grassLakeMask(sampleOcean[k], sampleEdgeGap[k], oceanV3);
      grassLakeVals[grassCount++] = grassLakeValueAt(sampleXArr[k], sampleYArr[k], seed) * mask;
    }
    const lakeSlice = grassLakeVals.subarray(0, grassCount);
    lakeSlice.sort();
    const grassLakeCut = grassCount
      ? lakeSlice[Math.min(grassCount - 1, Math.floor(grassCount * (1 - TARGET_GRASS_LAKE_SHARE)))]
      : 0.55;

    // Independent noise fields calibrated over all 32k points for tiny standard error.
    const desertRockSamples = new Float32Array(count);
    const grassRockSamples = new Float32Array(count);
    for (let i = 0; i < count; i += 1) {
      desertRockSamples[i] = desertRockValueAt(sampleTx[i], sampleTy[i], seed);
      grassRockSamples[i] = grassRockValueAt(sampleTx[i], sampleTy[i], seed);
    }
    desertRockSamples.sort();
    grassRockSamples.sort();
    const desertRockV3 = desertRockSamples[Math.min(count - 1, Math.floor(count * 0.8))];
    // 10% of total grassland = 12.5% of the non-lake 80% portion
    const rockShareOfNonLakeGrass = TARGET_GRASS_ROCK_SHARE / (1 - TARGET_GRASS_LAKE_SHARE);
    const grassRockV3 = grassRockSamples[Math.min(count - 1, Math.floor(count * (1 - rockShareOfNonLakeGrass)))];

    const result = Object.freeze({
      ocean: oceanV3,
      desert: desertRankCut,
      rock: rockRankCut,
      desertRock: desertRockV3,
      grassRock: grassRockV3,
      grassLake: grassLakeCut,
      v1: Object.freeze({ ocean: oceanV1, rock: rockV1 }),
    });
    CALIBRATION_CACHE.set(cacheKey, result);
    if (CALIBRATION_CACHE.size > CALIBRATION_CACHE_LIMIT) {
      CALIBRATION_CACHE.delete(CALIBRATION_CACHE.keys().next().value);
    }
    return result;
  }

  function getStaticWorldCache(seed, thresholds) {
    const key = seed >>> 0;
    let entry = STATIC_WORLD_CACHE.get(key);
    if (entry) return entry;
    const provs = makeProvinceSystem(key);
    const desertEligCache = new Map();
    const isDesertEligible = makeDesertEligibilityChecker(provs, key, thresholds.ocean, desertEligCache);
    entry = {
      provs,
      desertEligCache,
      isDesertEligible,
      regionCache: new Map(),
      rawRiverCache: new Map(),
      riverCache: new Map(),
      lakePondCache: new Map(),
    };
    STATIC_WORLD_CACHE.set(key, entry);
    if (STATIC_WORLD_CACHE.size > STATIC_WORLD_CACHE_LIMIT) {
      STATIC_WORLD_CACHE.delete(STATIC_WORLD_CACHE.keys().next().value);
    }
    return entry;
  }

  function createWorld(rawSeed, layout = null, options = null) {
    const seed = rawSeed >>> 0;
    const thresholds = calibrate(seed);
    const defaultGenVersion = Math.max(1, Number(options?.genVersion) || WORLD_GEN_VERSION);

    const cache = new Map();
    const metaCache = new Map();
    const depthChunks = new Map();
    const removedFeatures = new Set();
    const dugTiles = new Set();
    const quenchedLava = new Set();
    const chunkGenVersions = new Map();
    const stats = {
      generatedChunks: 0,
      cacheHits: 0,
      cacheMisses: 0,
      evictedChunks: 0,
    };

    const shared = getStaticWorldCache(seed, thresholds);
    const { provs, desertEligCache, isDesertEligible, regionCache, rawRiverCache, riverCache, lakePondCache } = shared;

    function provinceBiomeFor(px, py) {
      const site = provs.getSite(px, py);
      if (site.desertRank < thresholds.desert && isDesertEligible(px, py)) return "desert";
      if (site.rockRank < thresholds.rock) return "rock";
      return "grass";
    }

    function getRegion(px, py) {
      const k = packTile(px, py);
      let region = regionCache.get(k);
      if (!region) {
        region = buildDesertRegion(px, py, seed, provs, thresholds.ocean);
        regionCache.set(k, region);
        if (regionCache.size > 256) {
          regionCache.delete(regionCache.keys().next().value);
        }
      }
      return region;
    }

    function desertRegionForTile(tx, ty) {
      const x = Math.floor(tx);
      const y = Math.floor(ty);
      if (oceanValueAt(x, y, seed) < thresholds.ocean) return null;
      const p = provs.provinceAt(x, y);
      if (provinceBiomeFor(p.px, p.py) !== "desert") return null;
      return getRegion(p.px, p.py);
    }

    function isNearAnyDesertFacility(x, y, extraPad = 0) {
      const wx = x + warpDeltaX(x, y, seed);
      const wy = y + warpDeltaY(x, y, seed);
      const bx = Math.floor(wx / PROVINCE_CELL);
      const by = Math.floor(wy / PROVINCE_CELL);
      for (let ny = by - 1; ny <= by + 1; ny += 1) {
        for (let nx = bx - 1; nx <= bx + 1; nx += 1) {
          const site = provs.getSite(nx, ny);
          if (site.desertRank >= thresholds.desert) continue;
          if (Math.abs(x - site.sx) > 190 + extraPad || Math.abs(y - site.sy) > 190 + extraPad) continue;
          if (!isDesertEligible(nx, ny)) continue;
          const { cx, cy } = provs.provinceWorldCenter(nx, ny);
          if (Math.abs(x - cx) > 74 + extraPad || Math.abs(y - cy) > 74 + extraPad) continue;
          const region = getRegion(nx, ny);
          if (region.isNearFacility(x, y, extraPad)) return true;
        }
      }
      return false;
    }

    function isNearAnyDesertLava(x, y, pad = 6) {
      const wx = x + warpDeltaX(x, y, seed);
      const wy = y + warpDeltaY(x, y, seed);
      const bx = Math.floor(wx / PROVINCE_CELL);
      const by = Math.floor(wy / PROVINCE_CELL);
      for (let ny = by - 1; ny <= by + 1; ny += 1) {
        for (let nx = bx - 1; nx <= bx + 1; nx += 1) {
          const site = provs.getSite(nx, ny);
          if (site.desertRank >= thresholds.desert) continue;
          if (Math.abs(x - site.sx) > 190 + pad || Math.abs(y - site.sy) > 190 + pad) continue;
          if (!isDesertEligible(nx, ny)) continue;
          const { cx, cy } = provs.provinceWorldCenter(nx, ny);
          if (Math.abs(x - cx) > 76 + pad || Math.abs(y - cy) > 76 + pad) continue;
          const region = getRegion(nx, ny);
          for (const lava of region.lavaTiles.values()) {
            if (Math.abs(x - lava.tx) <= pad && Math.abs(y - lava.ty) <= pad) return true;
          }
        }
      }
      return false;
    }

    function classifyContinentBiome(tx, ty) {
      if (oceanValueAt(tx, ty, seed) < thresholds.ocean) return "ocean";
      const p = provs.provinceAt(tx, ty);
      return provinceBiomeFor(p.px, p.py);
    }

    function makeSeg(x1, y1, x2, y2, hw) {
      const pad = hw + 1;
      return {
        x1, y1, x2, y2, hw,
        hwSq: hw * hw,
        minX: Math.min(x1, x2) - pad,
        minY: Math.min(y1, y2) - pad,
        maxX: Math.max(x1, x2) + pad,
        maxY: Math.max(y1, y2) + pad,
      };
    }

    function recomputeBounds(segs) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (let i = 0; i < segs.length; i += 1) {
        const s = segs[i];
        if (s.minX < minX) minX = s.minX;
        if (s.minY < minY) minY = s.minY;
        if (s.maxX > maxX) maxX = s.maxX;
        if (s.maxY > maxY) maxY = s.maxY;
      }
      return { minX, minY, maxX, maxY };
    }

    function traceRawPolyline(startX, startY, anchorX, anchorY, startAngle, maxLen, baseHW, endHW, rSeed, isTributary, stopAtOcean, inlandGuide) {
      const segs = [];
      let x = startX;
      let y = startY;
      let heading = startAngle;
      let traveled = 0;
      const meanderSalt = rSeed ^ 0x51a7c3d9;
      const widthSalt = rSeed ^ 0x2f81d6a3;
      const maxHW = isTributary ? 3.75 : 5.0;
      const minHW = 2.5;
      const steerCandidates = [0, 0.28, -0.28, 0.58, -0.58, 0.92, -0.92, 1.32, -1.32];
      let stepIndex = 0;
      let cachedGradAng = startAngle;
      let hasGrad = false;
      const maxReachSq = MAX_RIVER_REACH * MAX_RIVER_REACH;

      while (traveled < maxLen) {
        const progress = traveled / Math.max(1, maxLen);
        const wNoise = (noise2(traveled / 34, 1.7, widthSalt) - 0.5) * 1.1;
        const hw = Math.max(minHW, Math.min(maxHW, lerp(baseHW, endHW, progress) + wNoise));

        // Gentle meandering anchored to startAngle (no long-range convergence to peaks)
        const turnNoise = (noise2(x / 96, y / 96, meanderSalt) - 0.5) * 0.14 +
          (noise2(traveled / 34, 4.3, meanderSalt ^ 0x33) - 0.5) * 0.06;
        const diffToStart = Math.atan2(Math.sin(startAngle - heading), Math.cos(startAngle - heading));
        heading += turnNoise + diffToStart * (progress < 0.45 ? 0.055 : 0.025);

        if (inlandGuide && progress < 0.16) {
          if (stepIndex % 2 === 0) {
            const gx = oceanValueAt(x + 60, y, seed) - oceanValueAt(x - 60, y, seed);
            const gy = oceanValueAt(x, y + 60, seed) - oceanValueAt(x, y - 60, seed);
            if (Math.hypot(gx, gy) > 1e-4) {
              cachedGradAng = Math.atan2(gy, gx);
              hasGrad = true;
            } else {
              hasGrad = false;
            }
          }
          if (hasGrad) {
            const diffGrad = Math.atan2(Math.sin(cachedGradAng - heading), Math.cos(cachedGradAng - heading));
            heading += diffGrad * 0.04;
          }
        }

        const preferInland = traveled < maxLen * 0.65;
        let nx = x;
        let ny = y;
        let accepted = false;
        let chosenAngle = heading;
        let fallbackMove = null;
        for (let i = 0; i < steerCandidates.length; i += 1) {
          const ang = heading + steerCandidates[i];
          const cosA = Math.cos(ang);
          const sinA = Math.sin(ang);
          const cx = x + cosA * RIVER_STEP;
          const cy = y + sinA * RIVER_STEP;
          if ((cx - anchorX) * (cx - anchorX) + (cy - anchorY) * (cy - anchorY) > maxReachSq) continue;
          if (isNearAnyDesertFacility(cx, cy, Math.ceil(hw))) continue;
          if (!fallbackMove) fallbackMove = { cx, cy, ang };
          if (!preferInland || oceanValueAt(x + cosA * 28, y + sinA * 28, seed) >= thresholds.ocean) {
            nx = cx;
            ny = cy;
            chosenAngle = ang;
            accepted = true;
            break;
          }
        }
        if (!accepted && fallbackMove) {
          nx = fallbackMove.cx;
          ny = fallbackMove.cy;
          chosenAngle = fallbackMove.ang;
          accepted = true;
        }
        if (!accepted) break;

        // Prevent self-intersection loops inside the raw channel
        if (segs.length >= 8) {
          let selfHit = false;
          for (let j = 0; j < segs.length - 7; j += 1) {
            const prev = segs[j];
            if (Math.max(x, nx) + hw + 1 < prev.minX || Math.min(x, nx) - hw - 1 > prev.maxX ||
                Math.max(y, ny) + hw + 1 < prev.minY || Math.min(y, ny) - hw - 1 > prev.maxY) {
              continue;
            }
            const info = segToSegDistInfo(x, y, nx, ny, prev.x1, prev.y1, prev.x2, prev.y2);
            const clear = prev.hw + hw + 1;
            if (info.intersect || info.dSq <= clear * clear) {
              selfHit = true;
              break;
            }
          }
          if (selfHit) break;
        }

        heading = chosenAngle;
        stepIndex += 1;
        segs.push(makeSeg(x, y, nx, ny, hw));
        x = nx;
        y = ny;
        traveled += RIVER_STEP;

        if (stopAtOcean && traveled >= 88 && oceanValueAt(x, y, seed) < thresholds.ocean) {
          break;
        }
      }

      if (!segs.length) return null;
      const b = recomputeBounds(segs);
      return { segs, length: traveled, isTributary, ...b };
    }

    /**
     * Pass 1: Purely local raw river cell (zero recursion into neighbors).
     */
    function getRawRiverCell(hx, hy) {
      const k = packTile(hx, hy);
      let cell = rawRiverCache.get(k);
      if (cell) return cell;

      const rng = mulberry32(hashSeedInt(hx, hy, seed ^ 0x4f1bbcdc));
      const baseX = hx * HYDRO_CELL;
      const baseY = hy * HYDRO_CELL;
      const probes = 12;
      const step = HYDRO_CELL / probes;
      const mouths = [];
      const offsets = [[24, 0], [-24, 0], [0, 24], [0, -24]];

      for (let py = 0; py < probes; py += 1) {
        for (let px = 0; px < probes; px += 1) {
          const sx0 = baseX + (px + 0.15 + rng() * 0.7) * step;
          const sy0 = baseY + (py + 0.15 + rng() * 0.7) * step;
          if (oceanValueAt(sx0, sy0, seed) < thresholds.ocean) continue;

          let ox = 0, oy = 0, foundOcean = false;
          for (let i = 0; i < offsets.length; i += 1) {
            const tx = sx0 + offsets[i][0];
            const ty = sy0 + offsets[i][1];
            if (oceanValueAt(tx, ty, seed) < thresholds.ocean) {
              ox = tx; oy = ty; foundOcean = true; break;
            }
          }
          if (!foundOcean) continue;

          let ax = ox, ay = oy, bx = sx0, by = sy0;
          for (let it = 0; it < 6; it += 1) {
            const mx = (ax + bx) * 0.5;
            const my = (ay + by) * 0.5;
            if (oceanValueAt(mx, my, seed) < thresholds.ocean) { ax = mx; ay = my; }
            else { bx = mx; by = my; }
          }
          const mouthX = bx;
          const mouthY = by;
          if (mouthX < baseX || mouthX >= baseX + HYDRO_CELL || mouthY < baseY || mouthY >= baseY + HYDRO_CELL) continue;
          if (isNearAnyDesertFacility(mouthX, mouthY, 8)) continue;

          const gx =
            (oceanValueAt(mouthX + 32, mouthY, seed) - oceanValueAt(mouthX - 32, mouthY, seed)) * 0.25 +
            (oceanValueAt(mouthX + 88, mouthY, seed) - oceanValueAt(mouthX - 88, mouthY, seed)) * 0.40 +
            (oceanValueAt(mouthX + 160, mouthY, seed) - oceanValueAt(mouthX - 160, mouthY, seed)) * 0.35;
          const gy =
            (oceanValueAt(mouthX, mouthY + 32, seed) - oceanValueAt(mouthX, mouthY - 32, seed)) * 0.25 +
            (oceanValueAt(mouthX, mouthY + 88, seed) - oceanValueAt(mouthX, mouthY - 88, seed)) * 0.40 +
            (oceanValueAt(mouthX, mouthY + 160, seed) - oceanValueAt(mouthX, mouthY - 160, seed)) * 0.35;
          const gLen = Math.hypot(gx, gy);
          if (gLen < 1e-5) continue;
          const inX = gx / gLen;
          const inY = gy / gLen;

          if (oceanValueAt(mouthX + inX * 48, mouthY + inY * 48, seed) < thresholds.ocean) continue;
          if (oceanValueAt(mouthX + inX * 96, mouthY + inY * 96, seed) < thresholds.ocean) continue;
          if (oceanValueAt(mouthX + inX * 136, mouthY + inY * 136, seed) < thresholds.ocean - 0.01) continue;

          mouths.push({ x: mouthX, y: mouthY, inX, inY, order: rng() });
        }
      }

      mouths.sort((a, b) => a.order - b.order);
      const targetMouths = 5 + Math.floor(rng() * 4);
      const picked = [];
      const channels = [];
      let localIdx = 0;

      for (let i = 0; i < mouths.length && picked.length < targetMouths; i += 1) {
        const m = mouths[i];
        if (picked.some((p) => (p.x - m.x) * (p.x - m.x) + (p.y - m.y) * (p.y - m.y) < 84 * 84)) continue;
        const rSeed = hashSeedInt(hx * 31 + i, hy * 17 + 7, seed ^ 0x91827364);
        const rRng = mulberry32(rSeed);
        const startX = m.x - m.inX * 5;
        const startY = m.y - m.inY * 5;
        const baseAngle = Math.atan2(m.inY, m.inX) + (rRng() * 2 - 1) * 0.38;
        const targetLen = 200 + Math.floor(rRng() * 321); // 200..520 tiles
        const mouthHW = 3.6 + rRng() * 1.25;
        const endHW = 2.6 + rRng() * 0.7;
        const main = traceRawPolyline(startX, startY, m.x, m.y, baseAngle, targetLen, mouthHW, endHW, rSeed, false, true, true);
        if (!main || main.length < 140) continue;

        const mainId = `${hx},${hy}:${localIdx}`;
        const mainPrio = { tier: 0, hash: hashSeedInt(hx * 7 + localIdx, hy * 13 + 3, seed ^ 0x71e3b95d), hx, hy, idx: localIdx };
        const branchPts = [];
        localIdx += 1;
        picked.push(m);
        main.id = mainId;
        main.prio = mainPrio;
        main.branchPts = branchPts;
        main.parentId = null;
        main.parentSegIdx = -1;
        channels.push(main);

        const segCount = main.segs.length;
        if (segCount >= 28) {
          const tribSpecs = [
            [0.28 + rRng() * 0.16, 0.58],
            [0.56 + rRng() * 0.16, 0.38],
          ];
          for (let t = 0; t < tribSpecs.length; t += 1) {
            if (rRng() >= tribSpecs[t][1]) continue;
            const segIdx = Math.min(segCount - 2, Math.max(4, Math.floor(segCount * tribSpecs[t][0])));
            const s = main.segs[segIdx];
            const mx = (s.x1 + s.x2) * 0.5;
            const my = (s.y1 + s.y2) * 0.5;
            if (branchPts.some((bp) => Math.hypot(bp.x - mx, bp.y - my) < MIN_BRANCH_GAP)) continue;
            const mainAng = Math.atan2(s.y2 - s.y1, s.x2 - s.x1);
            const spread = 0.68 + rRng() * 0.44;
            const leftVal = oceanValueAt(mx + Math.cos(mainAng + spread) * 60, my + Math.sin(mainAng + spread) * 60, seed);
            const rightVal = oceanValueAt(mx + Math.cos(mainAng - spread) * 60, my + Math.sin(mainAng - spread) * 60, seed);
            const side = leftVal >= rightVal ? spread : -spread;
            const tLen = 90 + Math.floor(rRng() * 111);
            const tStartHW = Math.min(3.6, Math.max(2.6, s.hw * 0.82));
            const tEndHW = 2.5 + rRng() * 0.35;
            const trib = traceRawPolyline(
              mx, my, m.x, m.y, mainAng + side, tLen, tStartHW, tEndHW,
              rSeed ^ (0x55aa11 * (t + 1)), true, true, false
            );
            if (trib && trib.segs.length >= 6) {
              branchPts.push({ x: mx, y: my });
              trib.id = `${hx},${hy}:${localIdx}`;
              trib.prio = { tier: 1, hash: hashSeedInt(hx * 11 + localIdx, hy * 19 + 5, seed ^ 0x3f2a9c41), hx, hy, idx: localIdx };
              trib.branchPts = [];
              trib.parentId = mainId;
              trib.parentSegIdx = segIdx;
              localIdx += 1;
              channels.push(trib);
            }
          }
        }
      }

      cell = { channels };
      rawRiverCache.set(k, cell);
      if (rawRiverCache.size > HYDRO_CACHE_LIMIT) {
        rawRiverCache.delete(rawRiverCache.keys().next().value);
      }
      return cell;
    }

    function trimChannelAgainstHigher(ch, higherChannels) {
      const segs = [];
      let length = 0;
      const isTrib = ch.isTributary;

      for (let i = 0; i < ch.segs.length; i += 1) {
        const s = ch.segs[i];
        let bestHit = null;

        for (let c = 0; c < higherChannels.length; c += 1) {
          const other = higherChannels[c];
          if (other.maxX + s.hw + 1 < s.minX || other.minX - s.hw - 1 > s.maxX ||
              other.maxY + s.hw + 1 < s.minY || other.minY - s.hw - 1 > s.maxY) {
            continue;
          }
          const skipParentWindow = isTrib && other.id === ch.parentId;
          for (let j = 0; j < other.segs.length; j += 1) {
            if (skipParentWindow && Math.abs(j - ch.parentSegIdx) <= 6) continue;
            const o = other.segs[j];
            const pad = s.hw + 1.0;
            if (o.maxX + pad < s.minX || o.minX - pad > s.maxX ||
                o.maxY + pad < s.minY || o.minY - pad > s.maxY) {
              continue;
            }
            const info = segToSegDistInfo(s.x1, s.y1, s.x2, s.y2, o.x1, o.y1, o.x2, o.y2);
            const clear = o.hw + s.hw + 1.0;
            if (info.intersect || info.dSq <= clear * clear) {
              if (!bestHit || info.t < bestHit.t || (info.t === bestHit.t && info.dSq < bestHit.dSq)) {
                bestHit = { t: info.t, dSq: info.dSq, x: info.x, y: info.y, other, hw: s.hw };
              }
            }
          }
        }

        if (bestHit) {
          const nearBranch = bestHit.other.branchPts?.some(
            (bp) => Math.hypot(bp.x - bestHit.x, bp.y - bestHit.y) < MIN_JUNCTION_GAP
          );
          if (!nearBranch) {
            // Clean T/Y confluence stopping strictly on the other centerline (never crosses through)
            const dx = bestHit.x - s.x1;
            const dy = bestHit.y - s.y1;
            const dLen = Math.hypot(dx, dy);
            if (dLen > 0.25 && dLen <= RIVER_STEP * 3.5) {
              segs.push(makeSeg(s.x1, s.y1, bestHit.x, bestHit.y, bestHit.hw));
              length += dLen;
            }
          }
          break;
        }

        segs.push(s);
        length += Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
      }

      if (!segs.length) return null;
      const b = recomputeBounds(segs);
      return {
        id: ch.id,
        prio: ch.prio,
        isTributary: ch.isTributary,
        parentId: ch.parentId,
        parentSegIdx: ch.parentSegIdx,
        branchPts: ch.branchPts,
        segs,
        length,
        ...b,
      };
    }

    /**
     * Pass 2: Strictly O(1) non-recursive planar river cell (+/-2 raw cells only).
     * Guarantees zero X-crossings anywhere in the infinite plane.
     */
    function getRiverCell(hx, hy) {
      const k = packTile(hx, hy);
      let cell = riverCache.get(k);
      if (cell) return cell;

      const ownRaw = getRawRiverCell(hx, hy);
      if (ownRaw.channels.length === 0) {
        cell = { channels: [] };
        riverCache.set(k, cell);
        if (riverCache.size > HYDRO_CACHE_LIMIT) {
          riverCache.delete(riverCache.keys().next().value);
        }
        return cell;
      }

      let oMinX = Infinity, oMinY = Infinity, oMaxX = -Infinity, oMaxY = -Infinity;
      for (let i = 0; i < ownRaw.channels.length; i += 1) {
        const c = ownRaw.channels[i];
        if (c.minX < oMinX) oMinX = c.minX;
        if (c.minY < oMinY) oMinY = c.minY;
        if (c.maxX > oMaxX) oMaxX = c.maxX;
        if (c.maxY > oMaxY) oMaxY = c.maxY;
      }
      const nMinX = Math.max(hx - 2, Math.floor((oMinX - MAX_RIVER_REACH) / HYDRO_CELL));
      const nMaxX = Math.min(hx + 2, Math.floor((oMaxX + MAX_RIVER_REACH) / HYDRO_CELL));
      const nMinY = Math.max(hy - 2, Math.floor((oMinY - MAX_RIVER_REACH) / HYDRO_CELL));
      const nMaxY = Math.min(hy + 2, Math.floor((oMaxY + MAX_RIVER_REACH) / HYDRO_CELL));

      const neighborRaw = [];
      for (let ny = nMinY; ny <= nMaxY; ny += 1) {
        for (let nx = nMinX; nx <= nMaxX; nx += 1) {
          const rc = getRawRiverCell(nx, ny);
          for (let i = 0; i < rc.channels.length; i += 1) neighborRaw.push(rc.channels[i]);
        }
      }

      const channels = [];
      const mainSegCounts = new Map();

      // Trim main rivers first so tributaries can drop cleanly if their parent was cut short.
      for (const ch of ownRaw.channels) {
        if (ch.isTributary) continue;
        const higher = neighborRaw.filter(
          (o) => o.id !== ch.id && comparePrio(o.prio, ch.prio) < 0 &&
            !(o.maxX + 6 < ch.minX || o.minX - 6 > ch.maxX || o.maxY + 6 < ch.minY || o.minY - 6 > ch.maxY)
        );
        const trimmed = trimChannelAgainstHigher(ch, higher);
        if (trimmed && trimmed.length >= 90) {
          mainSegCounts.set(ch.id, trimmed.segs.length);
          channels.push(trimmed);
        } else {
          mainSegCounts.set(ch.id, 0);
        }
      }

      for (const ch of ownRaw.channels) {
        if (!ch.isTributary) continue;
        const parentCount = mainSegCounts.get(ch.parentId) ?? 0;
        if (ch.parentSegIdx >= parentCount - 1) continue;
        const higher = neighborRaw.filter(
          (o) => o.id !== ch.id && comparePrio(o.prio, ch.prio) < 0 &&
            !(o.maxX + 6 < ch.minX || o.minX - 6 > ch.maxX || o.maxY + 6 < ch.minY || o.minY - 6 > ch.maxY)
        );
        const trimmed = trimChannelAgainstHigher(ch, higher);
        if (trimmed && trimmed.segs.length >= 6) {
          channels.push(trimmed);
        }
      }

      cell = { channels };
      riverCache.set(k, cell);
      if (riverCache.size > HYDRO_CACHE_LIMIT) {
        riverCache.delete(riverCache.keys().next().value);
      }
      return cell;
    }

    function collectNearbyRiverChannels(minX, minY, maxX, maxY) {
      const hx0 = Math.floor(minX / HYDRO_CELL) - 1;
      const hx1 = Math.floor(maxX / HYDRO_CELL) + 1;
      const hy0 = Math.floor(minY / HYDRO_CELL) - 1;
      const hy1 = Math.floor(maxY / HYDRO_CELL) + 1;
      const out = [];
      for (let hy = hy0; hy <= hy1; hy += 1) {
        for (let hx = hx0; hx <= hx1; hx += 1) {
          const cell = getRiverCell(hx, hy);
          for (const ch of cell.channels) {
            if (ch.maxX < minX || ch.minX > maxX || ch.maxY < minY || ch.minY > maxY) continue;
            out.push(ch);
          }
        }
      }
      return out;
    }

    function buildConnectorChannel(x0, y0, x1, y1, rngSeed, existingRivers) {
      const segs = [];
      const dist = Math.hypot(x1 - x0, y1 - y0);
      const steps = Math.max(2, Math.ceil(dist / 4.5));
      const nx = -(y1 - y0) / (dist || 1);
      const ny = (x1 - x0) / (dist || 1);
      const curveAmp = Math.min(16, dist * 0.2) * (hash2(Math.round(x0), Math.round(y0), rngSeed) * 2 - 1);
      let px = x0;
      let py = y0;
      const hw = 2.75; // 5.5 tiles wide
      let reachedRiver = false;

      for (let i = 1; i <= steps; i += 1) {
        const t = i / steps;
        const wobble = Math.sin(t * Math.PI) * curveAmp +
          Math.sin(t * Math.PI * 2 + (rngSeed % 7)) * Math.min(4, dist * 0.05);
        const cx = lerp(x0, x1, t) + nx * wobble;
        const cy = lerp(y0, y1, t) + ny * wobble;
        if (i < steps && isNearAnyDesertFacility(cx, cy, 4)) return null;

        // Stop cleanly at the very first river met (Y/T confluence, zero crossing)
        let bestHit = null;
        const sMinX = Math.min(px, cx) - hw - 1;
        const sMinY = Math.min(py, cy) - hw - 1;
        const sMaxX = Math.max(px, cx) + hw + 1;
        const sMaxY = Math.max(py, cy) + hw + 1;
        for (let r = 0; r < existingRivers.length; r += 1) {
          const ch = existingRivers[r];
          if (ch.maxX + hw + 1 < sMinX || ch.minX - hw - 1 > sMaxX ||
              ch.maxY + hw + 1 < sMinY || ch.minY - hw - 1 > sMaxY) {
            continue;
          }
          for (let j = 0; j < ch.segs.length; j += 1) {
            const o = ch.segs[j];
            const info = segToSegDistInfo(px, py, cx, cy, o.x1, o.y1, o.x2, o.y2);
            const clear = o.hw + hw + 1.0;
            if (info.intersect || info.dSq <= clear * clear) {
              if (!bestHit || info.t < bestHit.t) {
                bestHit = { t: info.t, x: info.x, y: info.y, other: ch };
              }
            }
          }
        }
        if (bestHit) {
          const nearBranch = bestHit.other.branchPts?.some(
            (bp) => Math.hypot(bp.x - bestHit.x, bp.y - bestHit.y) < MIN_JUNCTION_GAP
          );
          if (nearBranch) return null;
          const dLen = Math.hypot(bestHit.x - px, bestHit.y - py);
          if (dLen > 0.25 && dLen <= RIVER_STEP * 3.5) {
            segs.push(makeSeg(px, py, bestHit.x, bestHit.y, hw));
          }
          reachedRiver = true;
          break;
        }
        segs.push(makeSeg(px, py, cx, cy, hw));
        px = cx;
        py = cy;
      }

      if (!segs.length || !reachedRiver) return null;
      const b = recomputeBounds(segs);
      return { segs, isConnector: true, branchPts: [], ...b };
    }

    function getLakePondCell(hx, hy) {
      const k = packTile(hx, hy);
      let cell = lakePondCache.get(k);
      if (cell) return cell;

      const rng = mulberry32(hashSeedInt(hx, hy, seed ^ 0x7c3e9a51));
      const baseX = hx * HYDRO_CELL;
      const baseY = hy * HYDRO_CELL;
      const nearbyRivers = collectNearbyRiverChannels(baseX - 120, baseY - 120, baseX + HYDRO_CELL + 120, baseY + HYDRO_CELL + 120);

      const lakes = [];
      const connectors = [];
      const ponds = [];

      // Discover organic grassland lakes generated by grassLakeValueAt & connect nearby ones cleanly to rivers.
      const lakeGrid = 10;
      const lakeStep = HYDRO_CELL / lakeGrid;
      for (let gy = 0; gy < lakeGrid; gy += 1) {
        for (let gx = 0; gx < lakeGrid; gx += 1) {
          const cx = Math.floor(baseX + (gx + 0.5) * lakeStep);
          const cy = Math.floor(baseY + (gy + 0.5) * lakeStep);
          const ov = oceanValueAt(cx, cy, seed);
          if (ov < thresholds.ocean) continue;
          const p = provs.provinceAt(cx, cy);
          if (provinceBiomeFor(p.px, p.py) !== "grass") continue;
          const mask = grassLakeMask(ov, p.edgeGap, thresholds.ocean);
          if (grassLakeValueAt(cx, cy, seed) * mask < thresholds.grassLake + 0.03) continue;
          if (lakes.some((l) => Math.hypot(l.cx - cx, l.cy - cy) < 38)) continue;

          // Check whether a river already touches this lake center area
          let linkedRiver = false;
          let bestPt = null;
          let bestDistSq = 95 * 95;
          for (const ch of nearbyRivers) {
            if (ch.maxX + 95 < cx || ch.minX - 95 > cx || ch.maxY + 95 < cy || ch.minY - 95 > cy) continue;
            for (const s of ch.segs) {
              const cp = closestPointOnSegment(cx, cy, s.x1, s.y1, s.x2, s.y2);
              if (cp.dSq < bestDistSq) {
                bestDistSq = cp.dSq;
                bestPt = cp;
              }
            }
          }
          if (bestPt) {
            if (bestDistSq <= 22 * 22) {
              linkedRiver = true;
            } else {
              const conn = buildConnectorChannel(
                cx, cy, bestPt.x, bestPt.y,
                hashSeedInt(cx, cy, seed ^ 0x31a8d5),
                nearbyRivers.concat(connectors)
              );
              if (conn) {
                connectors.push(conn);
                linkedRiver = true;
              }
            }
          }
          lakes.push({ cx, cy, linkedRiver });
        }
      }

      // Small isolated ponds (diameter 5–8, shallow only) in rockland & desert provinces; never linked to rivers.
      const pondGrid = 14;
      const pondStep = HYDRO_CELL / pondGrid;
      const allRiverLike = nearbyRivers.concat(connectors);
      for (let gy = 0; gy < pondGrid; gy += 1) {
        for (let gx = 0; gx < pondGrid; gx += 1) {
          const cx = baseX + (gx + 0.18 + rng() * 0.64) * pondStep;
          const cy = baseY + (gy + 0.18 + rng() * 0.64) * pondStep;
          const passRoll = rng();
          const biome = classifyContinentBiome(Math.floor(cx), Math.floor(cy));
          if (biome !== "desert" && biome !== "rock") continue;
          const passProb = biome === "rock" ? 0.62 : 0.18;
          if (passRoll > passProb) continue;

          const minPondGap = biome === "rock" ? 12 : 16;
          if (ponds.some((p) => Math.hypot(p.cx - cx, p.cy - cy) < minPondGap)) continue;

          const seaPad = biome === "rock" ? 12 : 14;
          const seaDiag = Math.round(seaPad * 0.72);
          let nearOcean = false;
          for (const [ox, oy] of [[seaPad, 0], [-seaPad, 0], [0, seaPad], [0, -seaPad], [seaDiag, seaDiag], [-seaDiag, seaDiag], [seaDiag, -seaDiag], [-seaDiag, -seaDiag]]) {
            if (oceanValueAt(cx + ox, cy + oy, seed) < thresholds.ocean) { nearOcean = true; break; }
          }
          if (nearOcean) continue;
          if (isNearAnyDesertFacility(cx, cy, 8)) continue;
          if (biome === "desert" && isNearAnyDesertLava(cx, cy, 6)) continue;

          const riverPad = biome === "rock" ? 11 : 13;
          const riverPadSq = riverPad * riverPad;
          let nearRiver = false;
          for (const ch of allRiverLike) {
            if (ch.maxX + riverPad < cx || ch.minX - riverPad > cx || ch.maxY + riverPad < cy || ch.minY - riverPad > cy) continue;
            for (const s of ch.segs) {
              if (distToSegmentSq(cx, cy, s.x1, s.y1, s.x2, s.y2) < riverPadSq) {
                nearRiver = true;
                break;
              }
            }
            if (nearRiver) break;
          }
          if (nearRiver) continue;

          const baseR = 2.6 + rng() * 1.15; // diameter ~5.2–7.5
          const blob = makeIrregularBlob(cx, cy, baseR, rng, 1.16);
          blob.id = `pond:${hx},${hy}:${ponds.length}`;
          blob.biome = biome;
          ponds.push(blob);
        }
      }

      cell = { lakes, connectors, ponds };
      lakePondCache.set(k, cell);
      if (lakePondCache.size > HYDRO_CACHE_LIMIT) {
        lakePondCache.delete(lakePondCache.keys().next().value);
      }
      return cell;
    }

    function collectHydroForBounds(minX, minY, maxX, maxY) {
      const riverSegs = [];
      const ponds = [];
      const rhx0 = Math.floor(minX / HYDRO_CELL) - 1;
      const rhx1 = Math.floor(maxX / HYDRO_CELL) + 1;
      const rhy0 = Math.floor(minY / HYDRO_CELL) - 1;
      const rhy1 = Math.floor(maxY / HYDRO_CELL) + 1;
      for (let hy = rhy0; hy <= rhy1; hy += 1) {
        for (let hx = rhx0; hx <= rhx1; hx += 1) {
          const rCell = getRiverCell(hx, hy);
          for (const ch of rCell.channels) {
            if (ch.maxX < minX || ch.minX > maxX || ch.maxY < minY || ch.minY > maxY) continue;
            for (const s of ch.segs) {
              if (s.maxX < minX || s.minX > maxX || s.maxY < minY || s.minY > maxY) continue;
              riverSegs.push(s);
            }
          }
        }
      }
      const lhx0 = Math.floor((minX - LAKE_POND_MARGIN) / HYDRO_CELL);
      const lhx1 = Math.floor((maxX + LAKE_POND_MARGIN) / HYDRO_CELL);
      const lhy0 = Math.floor((minY - LAKE_POND_MARGIN) / HYDRO_CELL);
      const lhy1 = Math.floor((maxY + LAKE_POND_MARGIN) / HYDRO_CELL);
      for (let hy = lhy0; hy <= lhy1; hy += 1) {
        for (let hx = lhx0; hx <= lhx1; hx += 1) {
          const lpCell = getLakePondCell(hx, hy);
          for (const ch of lpCell.connectors) {
            if (ch.maxX < minX || ch.minX > maxX || ch.maxY < minY || ch.minY > maxY) continue;
            for (const s of ch.segs) {
              if (s.maxX < minX || s.minX > maxX || s.maxY < minY || s.minY > maxY) continue;
              riverSegs.push(s);
            }
          }
          for (const p of lpCell.ponds) {
            if (p.maxX < minX || p.minX > maxX || p.maxY < minY || p.minY > maxY) continue;
            ponds.push(p);
          }
        }
      }
      return { riverSegs, ponds };
    }

    function getChunkGenVersion(cx, cy) {
      return chunkGenVersions.get(packTile(Math.floor(cx), Math.floor(cy))) ?? defaultGenVersion;
    }

    function freezeChunkVersion(cx, cy, version = defaultGenVersion) {
      const key = packTile(Math.floor(cx), Math.floor(cy));
      if (!chunkGenVersions.has(key)) {
        chunkGenVersions.set(key, Math.max(1, Number(version) || WORLD_GEN_VERSION));
      }
      return chunkGenVersions.get(key);
    }

    function freezeTileChunk(tx, ty, version = defaultGenVersion) {
      const cx = Math.floor(Math.floor(tx) / CHUNK_SIZE);
      const cy = Math.floor(Math.floor(ty) / CHUNK_SIZE);
      return freezeChunkVersion(cx, cy, version);
    }

    function importState(state) {
      if (!state) return;
      if (Array.isArray(state.removedFeatures)) {
        for (const k of state.removedFeatures) removedFeatures.add(k);
      }
      if (Array.isArray(state.dugTiles)) {
        for (const k of state.dugTiles) dugTiles.add(k);
      }
      if (Array.isArray(state.quenchedLava)) {
        for (const k of state.quenchedLava) quenchedLava.add(k);
      }
      if (Array.isArray(state.chunkGenVersions)) {
        for (const entry of state.chunkGenVersions) {
          if (!Array.isArray(entry) || entry.length < 2) continue;
          const ver = Math.max(1, Number(entry[1]) || WORLD_GEN_VERSION);
          chunkGenVersions.set(entry[0], ver);
        }
      }
      cache.clear();
      metaCache.clear();
      depthChunks.clear();
    }

    function exportState() {
      return {
        genVersion: defaultGenVersion,
        removedFeatures: [...removedFeatures],
        dugTiles: [...dugTiles],
        quenchedLava: [...quenchedLava],
        chunkGenVersions: [...chunkGenVersions.entries()],
      };
    }

    if (options && (options.removedFeatures || options.dugTiles || options.quenchedLava || options.chunkGenVersions)) {
      importState(options);
    }

    function generateChunk(cx, cy) {
      const chunkVersion = getChunkGenVersion(cx, cy);
      const data = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE);
      const meta = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE);
      const originX = cx * CHUNK_SIZE;
      const originY = cy * CHUNK_SIZE;
      const isV3 = chunkVersion >= 2;
      const hydro = (!layout && isV3)
        ? collectHydroForBounds(originX - 2, originY - 2, originX + CHUNK_SIZE + 2, originY + CHUNK_SIZE + 2)
        : null;

      for (let ly = 0; ly < CHUNK_SIZE; ly += 1) {
        const y = originY + ly;
        const rowStart = ly * CHUNK_SIZE;
        for (let lx = 0; lx < CHUNK_SIZE; lx += 1) {
          const x = originX + lx;
          const idx = rowStart + lx;

          const presetTerrain = layout?.terrainAt(x, y);
          if (presetTerrain !== undefined) {
            data[idx] = presetTerrain;
            meta[idx] = presetTerrain === TERRAIN.OCEAN ? META_WATER_OCEAN : META_NONE;
            continue;
          }

          const oceanValue = oceanValueAt(x, y, seed);
          if (!isV3) {
            const t1 = classifyV1(oceanValue, rockValueAt(x, y, seed), thresholds.v1);
            data[idx] = t1;
            meta[idx] = t1 === TERRAIN.OCEAN ? META_WATER_OCEAN : META_NONE;
            continue;
          }

          if (oceanValue < thresholds.ocean) {
            data[idx] = TERRAIN.OCEAN;
            meta[idx] = META_WATER_OCEAN;
            continue;
          }

          const prov = provs.provinceAt(x, y);
          const biome = provinceBiomeFor(prov.px, prov.py);
          const desertRegion = biome === "desert" ? getRegion(prov.px, prov.py) : null;
          const protectedTile = desertRegion ? desertRegion.isProtected(x, y) : false;

          if (!protectedTile && hydro) {
            let carved = META_NONE;
            for (let i = 0; i < hydro.riverSegs.length; i += 1) {
              const s = hydro.riverSegs[i];
              if (x < s.minX || x > s.maxX || y < s.minY || y > s.maxY) continue;
              if (distToSegmentSq(x, y, s.x1, s.y1, s.x2, s.y2) <= s.hwSq) {
                carved = META_WATER_RIVER;
                break;
              }
            }
            if (!carved) {
              for (let i = 0; i < hydro.ponds.length; i += 1) {
                if (hydro.ponds[i].contains(x, y)) { carved = META_WATER_POND; break; }
              }
            }
            if (carved) {
              data[idx] = TERRAIN.OCEAN;
              meta[idx] = carved;
              continue;
            }
          }

          if (biome === "desert") {
            const pk = packTile(x, y);
            if (desertRegion.lavaTiles.has(pk)) {
              data[idx] = quenchedLava.has(pk) ? TERRAIN.ROCK : TERRAIN.LAVA;
            } else {
              data[idx] = TERRAIN.DESERT;
            }
            meta[idx] = META_NONE;
            continue;
          }

          if (biome === "rock") {
            data[idx] = TERRAIN.ROCK;
            meta[idx] = META_NONE;
            continue;
          }

          // Grassland province: 70% grass / 10% coal-free bare rock / 20% lake
          const effLake = grassLakeValueAt(x, y, seed) * grassLakeMask(oceanValue, prov.edgeGap, thresholds.ocean);
          if (effLake >= thresholds.grassLake) {
            data[idx] = TERRAIN.OCEAN;
            meta[idx] = META_WATER_LAKE;
          } else if (grassRockValueAt(x, y, seed) >= thresholds.grassRock) {
            data[idx] = TERRAIN.ROCK;
            meta[idx] = META_GRASS_ROCK;
          } else {
            data[idx] = TERRAIN.GRASS;
            meta[idx] = META_NONE;
          }
        }
      }

      stats.generatedChunks += 1;
      return { data, meta };
    }

    function ensureChunk(cx, cy) {
      const key = packTile(cx, cy);
      const cached = cache.get(key);
      if (cached !== undefined) {
        stats.cacheHits += 1;
        return { data: cached, meta: metaCache.get(key) };
      }
      stats.cacheMisses += 1;
      const built = generateChunk(cx, cy);
      cache.set(key, built.data);
      metaCache.set(key, built.meta);
      if (cache.size > CONFIG.CACHE_LIMIT) {
        const oldestKey = cache.keys().next().value;
        cache.delete(oldestKey);
        metaCache.delete(oldestKey);
        stats.evictedChunks += 1;
      }
      return built;
    }

    function terrainAt(tx, ty) {
      const tileX = Math.floor(tx);
      const tileY = Math.floor(ty);
      const cx = Math.floor(tileX / CHUNK_SIZE);
      const cy = Math.floor(tileY / CHUNK_SIZE);
      const lx = tileX - cx * CHUNK_SIZE;
      const ly = tileY - cy * CHUNK_SIZE;
      return ensureChunk(cx, cy).data[ly * CHUNK_SIZE + lx];
    }

    function metaAt(tx, ty) {
      const tileX = Math.floor(tx);
      const tileY = Math.floor(ty);
      const cx = Math.floor(tileX / CHUNK_SIZE);
      const cy = Math.floor(tileY / CHUNK_SIZE);
      const lx = tileX - cx * CHUNK_SIZE;
      const ly = tileY - cy * CHUNK_SIZE;
      return ensureChunk(cx, cy).meta[ly * CHUNK_SIZE + lx];
    }

    function waterBodyAt(tx, ty) {
      const x = Math.floor(tx);
      const y = Math.floor(ty);
      if (terrainAt(x, y) !== TERRAIN.OCEAN) return "none";
      const m = metaAt(x, y);
      if (m === META_WATER_RIVER) return "river";
      if (m === META_WATER_LAKE) return "lake";
      if (m === META_WATER_POND) return "pond";
      return "ocean";
    }

    function pondIdAt(tx, ty) {
      const x = Math.floor(tx);
      const y = Math.floor(ty);
      if (waterBodyAt(x, y) !== "pond") return null;
      const hx0 = Math.floor((x - 16) / HYDRO_CELL);
      const hx1 = Math.floor((x + 16) / HYDRO_CELL);
      const hy0 = Math.floor((y - 16) / HYDRO_CELL);
      const hy1 = Math.floor((y + 16) / HYDRO_CELL);
      for (let hy = hy0; hy <= hy1; hy += 1) {
        for (let hx = hx0; hx <= hx1; hx += 1) {
          const lp = getLakePondCell(hx, hy);
          for (let i = 0; i < lp.ponds.length; i += 1) {
            const p = lp.ponds[i];
            if (p.contains(x, y)) return p.id;
          }
        }
      }
      return null;
    }

    function isGrassOutcropRockAt(tx, ty) {
      const x = Math.floor(tx);
      const y = Math.floor(ty);
      return terrainAt(x, y) === TERRAIN.ROCK && metaAt(x, y) === META_GRASS_ROCK;
    }

    function waterDepthAt(tx, ty) {
      tx = Math.floor(tx);
      ty = Math.floor(ty);
      if (terrainAt(tx, ty) !== TERRAIN.OCEAN) return 0;
      const cx = Math.floor(tx / CHUNK_SIZE);
      const cy = Math.floor(ty / CHUNK_SIZE);
      const cKey = packTile(cx, cy);
      const idx = (ty - cy * CHUNK_SIZE) * CHUNK_SIZE + (tx - cx * CHUNK_SIZE);
      let chunk = depthChunks.get(cKey);
      if (chunk !== undefined && chunk[idx] !== 0) return chunk[idx];

      const m = metaAt(tx, ty);
      let depth = 2;
      if (m === META_WATER_POND) {
        depth = 1;
      } else {
        const radius = m === META_WATER_RIVER ? 1 : 2;
        outer: for (let dy = -radius; dy <= radius; dy += 1) {
          for (let dx = -radius; dx <= radius; dx += 1) {
            if (terrainAt(tx + dx, ty + dy) !== TERRAIN.OCEAN) {
              depth = 1;
              break outer;
            }
          }
        }
      }

      if (!chunk) {
        chunk = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE);
        depthChunks.set(cKey, chunk);
        if (depthChunks.size > CONFIG.CACHE_LIMIT) {
          depthChunks.delete(depthChunks.keys().next().value);
        }
      }
      chunk[idx] = depth;
      return depth;
    }

    function desertRegionAt(tx, ty) {
      const x = Math.floor(tx);
      const y = Math.floor(ty);
      if (getChunkGenVersion(Math.floor(x / CHUNK_SIZE), Math.floor(y / CHUNK_SIZE)) < 2) return null;
      return desertRegionForTile(x, y);
    }

    function desertRegionsInBounds(minTx, minTy, maxTx, maxTy) {
      const lowX = Math.floor(minTx);
      const lowY = Math.floor(minTy);
      const highX = Math.floor(maxTx);
      const highY = Math.floor(maxTy);
      const minPx = Math.floor((lowX - PROVINCE_BOUNDS_PAD) / PROVINCE_CELL);
      const maxPx = Math.floor((highX + PROVINCE_BOUNDS_PAD) / PROVINCE_CELL);
      const minPy = Math.floor((lowY - PROVINCE_BOUNDS_PAD) / PROVINCE_CELL);
      const maxPy = Math.floor((highY + PROVINCE_BOUNDS_PAD) / PROVINCE_CELL);
      const out = [];
      for (let py = minPy; py <= maxPy; py += 1) {
        for (let px = minPx; px <= maxPx; px += 1) {
          if (provinceBiomeFor(px, py) !== "desert") continue;
          const region = getRegion(px, py);
          if (region.cx + PROVINCE_BOUNDS_PAD < lowX || region.cx - PROVINCE_BOUNDS_PAD > highX ||
              region.cy + PROVINCE_BOUNDS_PAD < lowY || region.cy - PROVINCE_BOUNDS_PAD > highY) {
            continue;
          }
          if (getChunkGenVersion(Math.floor(region.cx / CHUNK_SIZE), Math.floor(region.cy / CHUNK_SIZE)) >= 2) {
            out.push(region);
          }
        }
      }
      return out;
    }

    function isProtectedDesertTile(tx, ty) {
      const x = Math.floor(tx);
      const y = Math.floor(ty);
      const region = desertRegionAt(x, y);
      return region ? region.isProtected(x, y) : false;
    }

    function isDesertRockAt(tx, ty) {
      const x = Math.floor(tx);
      const y = Math.floor(ty);
      if (terrainAt(x, y) !== TERRAIN.DESERT) return false;
      return desertRockValueAt(x, y, seed) >= thresholds.desertRock;
    }

    function desertSurfaceAt(tx, ty) {
      if (terrainAt(tx, ty) !== TERRAIN.DESERT) return null;
      return isDesertRockAt(tx, ty) ? "rock" : "sand";
    }

    function quench(tx, ty) {
      const x = Math.floor(tx);
      const y = Math.floor(ty);
      if (getChunkGenVersion(Math.floor(x / CHUNK_SIZE), Math.floor(y / CHUNK_SIZE)) < 2) return false;
      const region = desertRegionForTile(x, y);
      const pk = packTile(x, y);
      if (!region || !region.lavaTiles.has(pk) || quenchedLava.has(pk)) return false;
      if (terrainAt(x, y) !== TERRAIN.LAVA) return false;
      freezeTileChunk(x, y);
      quenchedLava.add(pk);
      const cx = Math.floor(x / CHUNK_SIZE);
      const cy = Math.floor(y / CHUNK_SIZE);
      const cached = cache.get(packTile(cx, cy));
      if (cached) {
        cached[(y - cy * CHUNK_SIZE) * CHUNK_SIZE + (x - cx * CHUNK_SIZE)] = TERRAIN.ROCK;
      }
      return true;
    }

    function lavaLightsNear(centerX, centerY, halfW, halfH) {
      const pad = DESERT_LAVA_LIGHT_RADIUS;
      const minTx = Math.floor((centerX - halfW - pad) / CONFIG.TILE_SIZE);
      const maxTx = Math.floor((centerX + halfW + pad) / CONFIG.TILE_SIZE);
      const minTy = Math.floor((centerY - halfH - pad) / CONFIG.TILE_SIZE);
      const maxTy = Math.floor((centerY + halfH + pad) / CONFIG.TILE_SIZE);
      const lights = [];
      for (const region of desertRegionsInBounds(minTx, minTy, maxTx, maxTy)) {
        for (const [pk, light] of region.lavaTiles) {
          if (quenchedLava.has(pk)) continue;
          if (terrainAt(light.tx, light.ty) !== TERRAIN.LAVA) continue;
          if (Math.abs(light.x - centerX) < halfW + light.radius &&
              Math.abs(light.y - centerY) < halfH + light.radius) {
            lights.push(light);
          }
        }
      }
      return lights;
    }

    function featureAt(tx, ty) {
      const x = Math.floor(tx);
      const y = Math.floor(ty);

      if (removedFeatures.has(packTile(x, y)) || layout?.contains(x, y)) return FEATURE.NONE;
      const terrain = terrainAt(x, y);
      if (terrain === TERRAIN.LAVA) return FEATURE.NONE;

      if (terrain === TERRAIN.OCEAN) {
        if (waterDepthAt(x, y) !== 2) return FEATURE.NONE;
        if (hash2(x, y, seed ^ 0x6a71c932) < 0.01) return FEATURE.SILICA;
        const body = waterBodyAt(x, y);
        if (body === "pond") return FEATURE.NONE;
        const density = noise2(
          x * SEAGRASS_FIELD.frequency + SEAGRASS_FIELD.offsetX,
          y * SEAGRASS_FIELD.frequency + SEAGRASS_FIELD.offsetY,
          seed ^ SEAGRASS_FIELD.salt
        );
        const chance = body === "ocean"
          ? 0.025 + density * density * 0.18
          : 0.018 + density * density * 0.11;
        if (hash2(x, y, seed ^ SEAGRASS_FIELD.rollSalt) >= chance) return FEATURE.NONE;
        if (body === "ocean") {
          return hash2(x, y, seed ^ SEAGRASS_FIELD.typeSalt) < 0.45
            ? FEATURE.LARGE_SEAGRASS
            : FEATURE.MEDIUM_SEAGRASS;
        }
        return FEATURE.MEDIUM_SEAGRASS;
      }

      if (terrain === TERRAIN.DESERT) {
        const region = desertRegionAt(x, y);
        if (region?.isProtected(x, y)) return FEATURE.NONE;
        if (isDesertRockAt(x, y)) return FEATURE.NONE;
        const density = noise2(
          x * CACTUS_FIELD.frequency + CACTUS_FIELD.offsetX,
          y * CACTUS_FIELD.frequency + CACTUS_FIELD.offsetY,
          seed ^ CACTUS_FIELD.salt
        );
        let chance = CACTUS_FIELD.baseChance + density * density * CACTUS_FIELD.chanceScale;
        const prov = provs.provinceAt(x, y);
        if (prov.edgeGap < 10) chance *= 0.6;
        if (hash2(x, y, seed ^ CACTUS_FIELD.rollSalt) >= chance) return FEATURE.NONE;
        return pickWeightedFeature(DESERT_PLANT_WEIGHTS, hash2(x, y, seed ^ 0x92d4a7c3));
      }

      if (terrain === TERRAIN.ROCK) {
        const pk = packTile(x, y);
        if (quenchedLava.has(pk)) return FEATURE.OBSIDIAN;
        if (metaAt(x, y) === META_GRASS_ROCK) return FEATURE.NONE;
      }

      const field = terrain === TERRAIN.GRASS ? TREE_FIELD : COAL_FIELD;
      const density = noise2(
        x * field.frequency + field.offsetX,
        y * field.frequency + field.offsetY,
        seed ^ field.salt
      );
      let chance = field.baseChance + density * density * field.chanceScale;
      const chunkV3 = getChunkGenVersion(Math.floor(x / CHUNK_SIZE), Math.floor(y / CHUNK_SIZE)) >= 2;
      if (terrain === TERRAIN.GRASS && chunkV3) {
        const prov = provs.provinceAt(x, y);
        if (prov.edgeGap < 10) chance *= 0.72;
      }

      if (hash2(x, y, seed ^ field.rollSalt) >= chance) return FEATURE.NONE;
      if (terrain === TERRAIN.GRASS) {
        return chunkV3
          ? pickWeightedFeature(GRASS_PLANT_WEIGHTS, hash2(x, y, seed ^ 0x51c7e4b9))
          : FEATURE.TREE;
      }
      return FEATURE.COAL;
    }

    function removeFeatureAt(tx, ty) {
      freezeTileChunk(tx, ty);
      removedFeatures.add(packTile(Math.floor(tx), Math.floor(ty)));
    }

    function isDug(tx, ty) {
      return dugTiles.has(packTile(Math.floor(tx), Math.floor(ty)));
    }

    function markDug(tx, ty) {
      freezeTileChunk(tx, ty);
      dugTiles.add(packTile(Math.floor(tx), Math.floor(ty)));
    }

    function isGrassPatch(tx, ty) {
      for (let oy = -1; oy <= 1; oy += 1) {
        for (let ox = -1; ox <= 1; ox += 1) {
          const x = tx + ox;
          const y = ty + oy;
          if (terrainAt(x, y) !== TERRAIN.GRASS) return false;
          if (featureAt(x, y) !== FEATURE.NONE) return false;
        }
      }
      return true;
    }

    function viewCounts(tx, ty, step) {
      const counts = [0, 0, 0, 0, 0, 0];
      for (let oy = -VIEW_HALF_H; oy <= VIEW_HALF_H; oy += step) {
        for (let ox = -VIEW_HALF_W; ox <= VIEW_HALF_W; ox += step) {
          counts[terrainAt(tx + ox, ty + oy)] += 1;
        }
      }
      return counts;
    }

    function sampleTileTerrainNoChunk(x, y, hydro) {
      const isV3 = getChunkGenVersion(Math.floor(x / CHUNK_SIZE), Math.floor(y / CHUNK_SIZE)) >= 2;
      const oceanValue = oceanValueAt(x, y, seed);
      if (!isV3) return classifyV1(oceanValue, rockValueAt(x, y, seed), thresholds.v1);
      if (oceanValue < thresholds.ocean) return TERRAIN.OCEAN;

      const prov = provs.provinceAt(x, y);
      const biome = provinceBiomeFor(prov.px, prov.py);
      const desertRegion = biome === "desert" ? getRegion(prov.px, prov.py) : null;
      const protectedTile = desertRegion ? desertRegion.isProtected(x, y) : false;

      if (!protectedTile && hydro) {
        for (let i = 0; i < hydro.riverSegs.length; i += 1) {
          const s = hydro.riverSegs[i];
          if (x < s.minX || x > s.maxX || y < s.minY || y > s.maxY) continue;
          if (distToSegmentSq(x, y, s.x1, s.y1, s.x2, s.y2) <= s.hwSq) return TERRAIN.OCEAN;
        }
        for (let i = 0; i < hydro.ponds.length; i += 1) {
          if (hydro.ponds[i].contains(x, y)) return TERRAIN.OCEAN;
        }
      }

      if (biome === "desert") {
        const pk = packTile(x, y);
        if (desertRegion.lavaTiles.has(pk)) {
          return quenchedLava.has(pk) ? TERRAIN.ROCK : TERRAIN.LAVA;
        }
        return TERRAIN.DESERT;
      }

      if (biome === "rock") return TERRAIN.ROCK;

      const effLake = grassLakeValueAt(x, y, seed) * grassLakeMask(oceanValue, prov.edgeGap, thresholds.ocean);
      if (effLake >= thresholds.grassLake) return TERRAIN.OCEAN;
      if (grassRockValueAt(x, y, seed) >= thresholds.grassRock) return TERRAIN.ROCK;
      return TERRAIN.GRASS;
    }

    function sparseViewCounts(tx, ty) {
      const counts = [0, 0, 0, 0, 0, 0];
      if (layout) {
        for (let i = 0; i < SPAWN_SAMPLE_Y.length; i += 1) {
          for (let j = 0; j < SPAWN_SAMPLE_X.length; j += 1) {
            counts[terrainAt(tx + SPAWN_SAMPLE_X[j], ty + SPAWN_SAMPLE_Y[i])] += 1;
          }
        }
        return counts;
      }
      let potentialLand = 0;
      let hasV3Land = false;
      for (let i = 0; i < SPAWN_SAMPLE_Y.length; i += 1) {
        const y = ty + SPAWN_SAMPLE_Y[i];
        for (let j = 0; j < SPAWN_SAMPLE_X.length; j += 1) {
          const x = tx + SPAWN_SAMPLE_X[j];
          const isV3 = getChunkGenVersion(Math.floor(x / CHUNK_SIZE), Math.floor(y / CHUNK_SIZE)) >= 2;
          const cut = isV3 ? thresholds.ocean : thresholds.v1.ocean;
          if (oceanValueAt(x, y, seed) >= cut) {
            potentialLand += 1;
            if (isV3) hasV3Land = true;
          }
        }
      }
      if (potentialLand < 4) {
        counts[TERRAIN.OCEAN] = SPAWN_SAMPLE_X.length * SPAWN_SAMPLE_Y.length;
        return counts;
      }
      const hydro = hasV3Land ? collectHydroForBounds(tx - 14, ty - 9, tx + 14, ty + 9) : null;
      for (let i = 0; i < SPAWN_SAMPLE_Y.length; i += 1) {
        const y = ty + SPAWN_SAMPLE_Y[i];
        for (let j = 0; j < SPAWN_SAMPLE_X.length; j += 1) {
          counts[sampleTileTerrainNoChunk(tx + SPAWN_SAMPLE_X[j], y, hydro)] += 1;
        }
      }
      return counts;
    }

    function viewMinimumShare(counts) {
      const total = counts[0] + counts[1] + counts[2] + counts[3] + counts[4] + counts[5];
      return total === 0 ? 0 : Math.min(counts[0], counts[1], counts[2]) / total;
    }

    function findGrassPatchNear(centerX, centerY, maxRadius) {
      for (let radius = 0; radius <= maxRadius; radius += 1) {
        if (radius === 0) {
          if (isGrassPatch(centerX, centerY)) return { tx: centerX, ty: centerY };
          continue;
        }
        for (let x = centerX - radius; x <= centerX + radius; x += 1) {
          for (const y of [centerY - radius, centerY + radius]) {
            if (isGrassPatch(x, y)) return { tx: x, ty: y };
          }
        }
        for (let y = centerY - radius + 1; y <= centerY + radius - 1; y += 1) {
          for (const x of [centerX - radius, centerX + radius]) {
            if (isGrassPatch(x, y)) return { tx: x, ty: y };
          }
        }
      }
      return null;
    }

    function findSpawn() {
      if (layout?.spawn) return { ...layout.spawn };
      let best = null;

      const evaluateCenter = (centerX, centerY) => {
        const sparse = sparseViewCounts(centerX, centerY);
        if (sparse[0] < 2 || sparse[1] < 2 || sparse[2] < 2 || viewMinimumShare(sparse) < 0.08) {
          return null;
        }
        const patch = findGrassPatchNear(centerX, centerY, SPAWN_CLEARING_RADIUS);
        if (!patch) return null;

        const composition = viewCounts(patch.tx, patch.ty, 1);
        const share = viewMinimumShare(composition);
        if (Math.min(composition[0], composition[1], composition[2]) >= 20 && share >= 0.06) {
          let hasCoal = false;
          let hasTree = false;
          coalScan: for (let oy = -VIEW_HALF_H; oy <= VIEW_HALF_H; oy += 1) {
            for (let ox = -VIEW_HALF_W; ox <= VIEW_HALF_W; ox += 1) {
              const f = featureAt(patch.tx + ox, patch.ty + oy);
              if (f === FEATURE.COAL) hasCoal = true;
              else if (Wilds.isGrassPlantFeature(f)) hasTree = true;
              if (hasCoal && hasTree) break coalScan;
            }
          }
          if (hasCoal && hasTree) {
            return { tx: patch.tx, ty: patch.ty, clearing: true, composition: composition.slice(), share };
          }
        }

        if (!best || share > best.share) {
          best = { tx: patch.tx, ty: patch.ty, clearing: true, composition: composition.slice(), share };
        }
        return null;
      };

      for (let radius = 0; radius <= SPAWN_CENTER_RADIUS; radius += SPAWN_CENTER_STEP) {
        if (radius === 0) {
          const found = evaluateCenter(0, 0);
          if (found) return found;
          continue;
        }
        for (let x = -radius; x <= radius; x += SPAWN_CENTER_STEP) {
          const top = evaluateCenter(x, -radius);
          if (top) return top;
          const bottom = evaluateCenter(x, radius);
          if (bottom) return bottom;
        }
        for (let y = -radius + SPAWN_CENTER_STEP; y <= radius - SPAWN_CENTER_STEP; y += SPAWN_CENTER_STEP) {
          const left = evaluateCenter(-radius, y);
          if (left) return left;
          const right = evaluateCenter(radius, y);
          if (right) return right;
        }
      }

      if (best) return best;
      const clearing = findGrassPatchNear(0, 0, 128);
      if (clearing) {
        return { tx: clearing.tx, ty: clearing.ty, clearing: true, composition: viewCounts(clearing.tx, clearing.ty, 1), share: 0 };
      }
      return fallbackSpawn();
    }

    function fallbackSpawn() {
      for (let radius = 0; radius <= 768; radius += 4) {
        for (let x = -radius; x <= radius; x += 4) {
          for (const y of [-radius, radius]) {
            if (terrainAt(x, y) === TERRAIN.GRASS) {
              return { tx: x, ty: y, clearing: false, composition: null, share: 0 };
            }
          }
        }
        for (let y = -radius + 4; y <= radius - 4; y += 4) {
          for (const x of [-radius, radius]) {
            if (terrainAt(x, y) === TERRAIN.GRASS) {
              return { tx: x, ty: y, clearing: false, composition: null, share: 0 };
            }
          }
        }
      }
      return { tx: 0, ty: 0, clearing: false, composition: null, share: 0 };
    }

    function sampleRatios(count, extent) {
      const total = Number.isFinite(count) ? count : CONFIG.SAMPLE_COUNT;
      const range = Number.isFinite(extent) ? extent : 8000;
      const random = mulberry32(seed ^ 0xb5297a4d);
      const counts = [0, 0, 0, 0, 0, 0];
      const isV3 = defaultGenVersion >= 2;
      let macroOcean = 0;
      let macroLand = 0;
      let landDesert = 0;
      let landRockBiome = 0;
      let landGrassBiome = 0;
      let grassPure = 0;
      let grassOutcrop = 0;
      let grassLake = 0;

      for (let i = 0; i < total; i += 1) {
        const x = (random() * 2 - 1) * range;
        const y = (random() * 2 - 1) * range;
        const ov = oceanValueAt(x, y, seed);
        if (!isV3) {
          counts[classifyV1(ov, rockValueAt(x, y, seed), thresholds.v1)] += 1;
          continue;
        }
        if (ov < thresholds.ocean) {
          macroOcean += 1;
          counts[TERRAIN.OCEAN] += 1;
          continue;
        }
        macroLand += 1;
        const tx = Math.floor(x);
        const ty = Math.floor(y);
        const prov = provs.provinceAt(tx, ty);
        const biome = provinceBiomeFor(prov.px, prov.py);
        if (biome === "desert") {
          landDesert += 1;
          counts[TERRAIN.DESERT] += 1;
        } else if (biome === "rock") {
          landRockBiome += 1;
          counts[TERRAIN.ROCK] += 1;
        } else {
          landGrassBiome += 1;
          const effLake = grassLakeValueAt(tx, ty, seed) * grassLakeMask(ov, prov.edgeGap, thresholds.ocean);
          if (effLake >= thresholds.grassLake) {
            grassLake += 1;
            counts[TERRAIN.OCEAN] += 1;
          } else if (grassRockValueAt(tx, ty, seed) >= thresholds.grassRock) {
            grassOutcrop += 1;
            counts[TERRAIN.ROCK] += 1;
          } else {
            grassPure += 1;
            counts[TERRAIN.GRASS] += 1;
          }
        }
      }

      return Object.freeze({
        total,
        counts: Object.freeze(counts.slice()),
        fractions: Object.freeze(counts.map((value) => value / total)),
        percentages: Object.freeze(counts.map((value) => (value / total) * 100)),
        macro: Object.freeze({
          oceanPct: (macroOcean / total) * 100,
          landPct: (macroLand / total) * 100,
          desertOfLandPct: macroLand ? (landDesert / macroLand) * 100 : 0,
          rockBiomeOfLandPct: macroLand ? (landRockBiome / macroLand) * 100 : 0,
          grassBiomeOfLandPct: macroLand ? (landGrassBiome / macroLand) * 100 : 0,
          grassPureOfGrassPct: landGrassBiome ? (grassPure / landGrassBiome) * 100 : 0,
          grassOutcropOfGrassPct: landGrassBiome ? (grassOutcrop / landGrassBiome) * 100 : 0,
          grassLakeOfGrassPct: landGrassBiome ? (grassLake / landGrassBiome) * 100 : 0,
        }),
      });
    }

    function getCacheStats() {
      return {
        cachedChunks: cache.size,
        limit: CONFIG.CACHE_LIMIT,
        generatedChunks: stats.generatedChunks,
        cacheHits: stats.cacheHits,
        cacheMisses: stats.cacheMisses,
        evictedChunks: stats.evictedChunks,
      };
    }

    return Object.freeze({
      seed,
      genVersion: defaultGenVersion,
      thresholds,
      terrainAt,
      waterDepthAt,
      waterBodyAt,
      pondIdAt,
      isGrassOutcropRockAt,
      featureAt,
      removeFeatureAt,
      isDug,
      markDug,
      desertRegionAt,
      desertRegionsInBounds,
      isProtectedDesertTile,
      isDesertRockAt,
      desertSurfaceAt,
      quench,
      lavaLightsNear,
      getChunkGenVersion,
      freezeChunkVersion,
      freezeTileChunk,
      exportState,
      importState,
      oceanValueAt: (x, y) => oceanValueAt(x, y, seed),
      rockValueAt: (x, y) => rockValueAt(x, y, seed),
      provinceAt: (x, y) => provs.provinceAt(x, y),
      getHydroDebugInBounds: (minX, minY, maxX, maxY) => {
        const channels = [];
        const connectors = [];
        const lakes = [];
        const ponds = [];
        const hx0 = Math.floor(minX / HYDRO_CELL);
        const hx1 = Math.floor(maxX / HYDRO_CELL);
        const hy0 = Math.floor(minY / HYDRO_CELL);
        const hy1 = Math.floor(maxY / HYDRO_CELL);
        for (let hy = hy0; hy <= hy1; hy += 1) {
          for (let hx = hx0; hx <= hx1; hx += 1) {
            channels.push(...getRiverCell(hx, hy).channels);
            const lp = getLakePondCell(hx, hy);
            connectors.push(...lp.connectors);
            lakes.push(...lp.lakes);
            ponds.push(...lp.ponds);
          }
        }
        return { channels, connectors, lakes, ponds };
      },
      findSpawn,
      sampleRatios,
      getCacheStats,
    });
  }

  globalThis.Wilds = Object.assign(globalThis.Wilds || {}, {
    World: Object.freeze({
      GEN_VERSION: WORLD_GEN_VERSION,
      DESERT_CELL: PROVINCE_CELL,
      PROVINCE_CELL,
      HYDRO_CELL,
      GRASS_PLANT_WEIGHTS,
      DESERT_PLANT_WEIGHTS,
      createWorld,
      hash2,
      noise2,
      oceanValueAt,
      rockValueAt,
      desertRockValueAt,
      grassRockValueAt,
      grassLakeValueAt,
      calibrate,
    }),
  });
})();
