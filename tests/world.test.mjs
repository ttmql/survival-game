/**
 * Headless checks for the World Gen v3 continental, hydrology & seagrass generator.
 * Run with: node tests/world.test.mjs
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

for (const file of ["js/config.js", "js/world.js"]) {
  vm.runInThisContext(readFileSync(join(root, file), "utf8"), { filename: file });
}

const { World, TERRAIN, FEATURE, isGrassPlantFeature, isDesertPlantFeature, isSeagrassFeature } = globalThis.Wilds;
let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log("  ok  " + name);
  } catch (error) {
    failed += 1;
    console.error("FAIL  " + name);
    console.error("      " + error.message);
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function assertNear(actual, expected, tolerance, label) {
  if (Math.abs(actual - expected) > tolerance) {
    throw new Error(
      label + ": expected " + expected + " ± " + tolerance + ", got " + actual.toFixed(3)
    );
  }
}

function fixedRandom(seedValue) {
  let state = seedValue | 0;
  return function random() {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

console.log("\nWilds — terrain generator checks (v3)\n");

const seeds = [0x1a2b3c4d, 0xdeadbeef, 0x7f4a0c11, 0x42ca9cbd];
const ratioResults = [];

for (const worldSeed of seeds) {
  const world = World.createWorld(worldSeed);
  const started = performance.now();
  const ratios = world.sampleRatios(120000, 20000);
  const elapsed = performance.now() - started;
  ratioResults.push({ worldSeed, ratios, elapsed });
}

test("v3 macro proportions match 1/3 ocean, 2/3 continent (1:1:2 desert/rock/grass) and grassland 7:1:2 (grass/rock/lake)", () => {
  for (const { worldSeed, ratios } of ratioResults) {
    const m = ratios.macro;
    assertNear(m.oceanPct, 33.33, 2.0, "seed " + worldSeed.toString(16) + " ocean");
    assertNear(m.landPct, 66.67, 2.0, "seed " + worldSeed.toString(16) + " continent");
    assertNear(m.desertOfLandPct, 25.0, 2.5, "seed " + worldSeed.toString(16) + " desert/land");
    assertNear(m.rockBiomeOfLandPct, 25.0, 2.5, "seed " + worldSeed.toString(16) + " rockBiome/land");
    assertNear(m.grassBiomeOfLandPct, 50.0, 2.5, "seed " + worldSeed.toString(16) + " grassBiome/land");
    assertNear(m.grassPureOfGrassPct, 70.0, 2.5, "seed " + worldSeed.toString(16) + " grassPure/grass");
    assertNear(m.grassOutcropOfGrassPct, 10.0, 1.8, "seed " + worldSeed.toString(16) + " grassOutcrop/grass");
    assertNear(m.grassLakeOfGrassPct, 20.0, 2.5, "seed " + worldSeed.toString(16) + " grassLake/grass");
  }
});

test("legacy worldGenVersion 1 keeps original 0 / 30 / 50 / 20 proportions", () => {
  const legacy = World.createWorld(0x1a2b3c4d, null, { genVersion: 1 });
  const ratios = legacy.sampleRatios(80000, 20000);
  const [ocean, grass, rock, , , desert = 0] = ratios.percentages;
  assert(desert === 0, "v1 world must not spawn desert, got " + desert);
  assertNear(rock, 30, 1.5, "v1 rock");
  assertNear(grass, 50, 1.5, "v1 grass");
  assertNear(ocean, 20, 1.5, "v1 ocean");
});

test("continents span super-giant landmasses and desert regions keep full core + protected facilities", () => {
  const world = World.createWorld(0x1a2b3c4d);
  // Measure longest continuous continent run along horizontal/vertical scanlines across [-1200, 1200]
  let maxSpan = 0;
  for (let y = -1200; y <= 1200; y += 80) {
    let run = 0;
    for (let x = -1200; x <= 1200; x += 8) {
      if (world.oceanValueAt(x, y) >= world.thresholds.ocean) {
        run += 8;
        if (run > maxSpan) maxSpan = run;
      } else {
        run = 0;
      }
    }
  }
  assert(maxSpan >= 420, "expected half-area continent span >= 420 tiles, got " + maxSpan);

  const regions = world.desertRegionsInBounds(-1200, -1200, 1200, 1200);
  assert(regions.length >= 2, "expected multiple desert provinces on continent");
  for (const r of regions) {
    let desertOrLava = 0;
    for (let ty = r.cy - 65; ty <= r.cy + 65; ty += 1) {
      for (let tx = r.cx - 65; tx <= r.cx + 65; tx += 1) {
        if (!r.contains(tx, ty)) continue;
        const t = world.terrainAt(tx, ty);
        if (t === TERRAIN.DESERT || t === TERRAIN.LAVA) {
          desertOrLava += 1;
        } else if (t === TERRAIN.OCEAN) {
          const body = world.waterBodyAt(tx, ty);
          if (body === "river" || body === "pond") {
            assert(!r.isProtected(tx, ty), "river/pond must never carve protected desert facility at " + tx + "," + ty);
          }
        }
      }
    }
    assert(desertOrLava >= 2500, "expected substantial desert province area, got " + desertOrLava + " in " + r.id);
    assert(r.altar && r.altar.tx === r.cx && r.altar.ty === r.cy, "desert altar at province center");
    assert(world.terrainAt(r.altar.tx, r.altar.ty) !== TERRAIN.OCEAN, "altar must stay dry");
    assert(Array.isArray(r.wells) && r.wells.length >= 2 && r.wells.length <= 3, "desert province must have 2..3 wells");
    for (const w of r.wells) assert(world.terrainAt(w.tx, w.ty) !== TERRAIN.OCEAN, "well must stay dry");
    for (const v of r.vaults) {
      assert(v.w === 16 && v.h === 11, "vault must be 16x11");
      assert(world.terrainAt(v.doorTx, v.doorTy) !== TERRAIN.OCEAN, "vault door must stay dry");
    }
  }
});

test("rivers span 220-580 tiles, 5-10 wide, doubled count, reach continent interiors, 1-tile shallow bank + deep center", () => {
  const world = World.createWorld(0x1a2b3c4d);
  const hydro = world.getHydroDebugInBounds(-1280, -1280, 1280, 1280);
  const mains = hydro.channels.filter((c) => !c.isTributary);
  const tribs = hydro.channels.filter((c) => c.isTributary);
  assert(mains.length >= 20, "expected doubled rivers (>=20), got " + mains.length);
  assert(tribs.length >= 10, "expected doubled tributaries (>=10), got " + tribs.length);
  assert(mains.some((c) => c.length >= 250 && c.length <= 584), "expected long 250..580 tile rivers");

  // Confirm rivers push deep into continent interiors (oceanValueAt well above ocean threshold)
  let deepInlandRivers = 0;
  let totalMainLen = 0;
  for (const c of mains) {
    totalMainLen += c.length;
    let maxOv = -1;
    for (const s of c.segs) {
      const ov = world.oceanValueAt(s.x2, s.y2);
      if (ov > maxOv) maxOv = ov;
    }
    if (maxOv > world.thresholds.ocean + 0.04) deepInlandRivers += 1;
  }
  const avgMainLen = totalMainLen / Math.max(1, mains.length);
  assert(deepInlandRivers >= 5, "expected multiple rivers reaching continent interiors, got " + deepInlandRivers);
  assert(avgMainLen >= 200, "expected substantial mean river length (>=200), got " + avgMainLen.toFixed(1));

  // Confirm rivers run in all 4 compass quadrants
  const dirs = new Set();
  for (const c of mains) {
    for (const s of c.segs) {
      assert(s.hw >= 2.5 - 1e-6 && s.hw <= 5.0 + 1e-6, "main river width must stay 5..10 tiles, got " + (s.hw * 2));
    }
    const s0 = c.segs[0];
    const sN = c.segs[c.segs.length - 1];
    const dx = sN.x2 - s0.x1;
    const dy = sN.y2 - s0.y1;
    if (Math.abs(dx) >= Math.abs(dy)) dirs.add(dx >= 0 ? "E" : "W");
    else dirs.add(dy >= 0 ? "S" : "N");
  }
  assert(dirs.size === 4, "rivers should flow in all 4 compass directions, got " + [...dirs].join(","));

  // Check river depth rule: shallow within 1 tile of shore, deep in center
  let riverShallow = 0;
  let riverDeep = 0;
  for (const c of mains) {
    if (riverShallow && riverDeep) break;
    const mid = c.segs[Math.min(c.segs.length - 1, Math.floor(c.segs.length / 2))];
    const cx = Math.round(mid.x1);
    const cy = Math.round(mid.y1);
    for (let dy = -6; dy <= 6; dy += 1) {
      for (let dx = -6; dx <= 6; dx += 1) {
        const tx = cx + dx;
        const ty = cy + dy;
        if (world.waterBodyAt(tx, ty) !== "river") continue;
        const d = world.waterDepthAt(tx, ty);
        let touchesLand1 = false;
        for (let ny = -1; ny <= 1 && !touchesLand1; ny += 1) {
          for (let nx = -1; nx <= 1; nx += 1) {
            if (world.terrainAt(tx + nx, ty + ny) !== TERRAIN.OCEAN) { touchesLand1 = true; break; }
          }
        }
        assert(d === (touchesLand1 ? 1 : 2), "river water depth mismatch at " + tx + "," + ty);
        if (d === 1) riverShallow += 1;
        else riverDeep += 1;
      }
    }
  }
  assert(riverShallow > 0 && riverDeep > 0, "rivers must contain both shallow banks and deep centers");
  // Confirm strict zero X-junctions across all main rivers, tributaries and lake connectors
  const allChannels = hydro.channels.concat(hydro.connectors || []);
  let crossings = 0;
  function strictlyCross(a, b) {
    const dax = a.x2 - a.x1, day = a.y2 - a.y1;
    const dbx = b.x2 - b.x1, dby = b.y2 - b.y1;
    const denom = dax * dby - day * dbx;
    if (Math.abs(denom) < 1e-9) return false;
    const qpx = b.x1 - a.x1, qpy = b.y1 - a.y1;
    const t = (qpx * dby - qpy * dbx) / denom;
    const u = (qpx * day - qpy * dax) / denom;
    return t > 0.02 && t < 0.98 && u > 0.02 && u < 0.98;
  }
  for (let i = 0; i < allChannels.length; i += 1) {
    const ca = allChannels[i];
    for (let j = i + 1; j < allChannels.length; j += 1) {
      const cb = allChannels[j];
      if (cb.maxX < ca.minX || cb.minX > ca.maxX || cb.maxY < ca.minY || cb.minY > ca.maxY) continue;
      for (let sa = 0; sa < ca.segs.length; sa += 1) {
        const s1 = ca.segs[sa];
        for (let sb = 0; sb < cb.segs.length; sb += 1) {
          const s2 = cb.segs[sb];
          if (s2.maxX < s1.minX || s2.minX > s1.maxX || s2.maxY < s1.minY || s2.minY > s1.maxY) continue;
          if (strictlyCross(s1, s2)) crossings += 1;
        }
      }
    }
  }
  assert(crossings === 0, "expected ZERO river X-junction crossings, got " + crossings);
});

test("organic grassland lakes (2-tile shallow + deep center, river-linked) & isolated small ponds (rock > desert, pure shallow)", () => {
  const world = World.createWorld(0x1a2b3c4d);
  const hydro = world.getHydroDebugInBounds(-1280, -1280, 1280, 1280);
  assert(hydro.lakes.length >= 10, "expected many grassland lakes (>=10), got " + hydro.lakes.length);
  assert(hydro.lakes.some((l) => l.linkedRiver), "expected some lakes linked to nearby rivers");
  const rockPonds = hydro.ponds.filter((p) => p.biome === "rock");
  const desertPonds = hydro.ponds.filter((p) => p.biome === "desert");
  assert(hydro.ponds.length >= 15, "expected many desert/rock small ponds, got " + hydro.ponds.length);
  assert(rockPonds.length > desertPonds.length, `expected rock ponds (${rockPonds.length}) to outnumber desert ponds (${desertPonds.length})`);

  let lakeDeep = 0;
  let lakeShallow = 0;
  for (const l of hydro.lakes.slice(0, 15)) {
    const cx = Math.round(l.cx);
    const cy = Math.round(l.cy);
    for (let ty = cy - 22; ty <= cy + 22; ty += 1) {
      for (let tx = cx - 22; tx <= cx + 22; tx += 1) {
        if (world.waterBodyAt(tx, ty) !== "lake") continue;
        const depth = world.waterDepthAt(tx, ty);
        if (depth === 2) lakeDeep += 1;
        else lakeShallow += 1;
      }
    }
  }
  assert(lakeShallow > 0 && lakeDeep > 0, "grassland lakes must have both shallow shores and deep centers");

  for (const p of hydro.ponds.slice(0, 25)) {
    const d = p.baseR * 2;
    assert(d >= 5 && d <= 8, "pond diameter should be 5..8, got " + d.toFixed(1));
    for (let ty = p.minY - 1; ty <= p.maxY + 1; ty += 1) {
      for (let tx = p.minX - 1; tx <= p.maxX + 1; tx += 1) {
        const body = world.waterBodyAt(tx, ty);
        assert(body !== "river", "small pond must NEVER connect to a river");
        if (body === "pond") {
          assert(world.waterDepthAt(tx, ty) === 1, "small pond must have NO deep water");
        }
      }
    }
  }
});

test("calibration thresholds are ordered and finite", () => {
  for (const worldSeed of seeds) {
    const world = World.createWorld(worldSeed);
    for (const k of ["ocean", "desert", "rock", "desertRock", "grassRock", "grassLake"]) {
      assert(Number.isFinite(world.thresholds[k]), k + " threshold must be finite");
      assert(world.thresholds[k] > 0 && world.thresholds[k] < 1, k + " threshold out of range: " + world.thresholds[k]);
    }
  }
});

test("the same seed reproduces the same world", () => {
  const a = World.createWorld(0x12345678);
  const b = World.createWorld(0x12345678);
  const random = fixedRandom(0xabc123);

  for (let i = 0; i < 4000; i += 1) {
    const x = Math.floor((random() * 2 - 1) * 4000);
    const y = Math.floor((random() * 2 - 1) * 4000);
    assert(a.terrainAt(x, y) === b.terrainAt(x, y), "tile mismatch at " + x + ", " + y);
  }
});

test("different seeds produce meaningfully different terrain", () => {
  const a = World.createWorld(0x11111111);
  const b = World.createWorld(0x22222222);
  const random = fixedRandom(0x505050);
  let differences = 0;

  for (let i = 0; i < 4000; i += 1) {
    const x = Math.floor((random() * 2 - 1) * 4000);
    const y = Math.floor((random() * 2 - 1) * 4000);
    if (a.terrainAt(x, y) !== b.terrainAt(x, y)) differences += 1;
  }

  assert(differences > 2200, "worlds look too similar: " + differences + "/4000");
});

test("terrain is stable across chunk boundaries and negative coordinates", () => {
  const world = World.createWorld(0x33445566);
  const points = [
    [0, 0], [15, 15], [16, 16], [-1, -1], [-16, -16], [-17, 31],
    [31, -32], [63, 64], [-64, 65], [999, -999],
  ];

  for (const [x, y] of points) {
    const first = world.terrainAt(x, y);
    const second = world.terrainAt(x, y);
    assert(first === second, "unstable tile at " + x + ", " + y);
    assert([TERRAIN.OCEAN, TERRAIN.GRASS, TERRAIN.ROCK, TERRAIN.DESERT, TERRAIN.LAVA].includes(first), "invalid terrain id");
  }
});

test("spawn is on a clear grass patch and opening view introduces water, grass and rock", () => {
  for (const worldSeed of seeds) {
    const world = World.createWorld(worldSeed);
    const spawn = world.findSpawn();
    assert(world.terrainAt(spawn.tx, spawn.ty) === TERRAIN.GRASS, "spawn must be grass");
    if (spawn.clearing) {
      for (let oy = -1; oy <= 1; oy += 1) {
        for (let ox = -1; ox <= 1; ox += 1) {
          assert(world.terrainAt(spawn.tx + ox, spawn.ty + oy) === TERRAIN.GRASS, "spawn clearing non-grass");
          assert(world.featureAt(spawn.tx + ox, spawn.ty + oy) === FEATURE.NONE, "spawn clearing blocked");
        }
      }
    }
    const counts = [0, 0, 0];
    for (let oy = -7; oy <= 7; oy += 1) {
      for (let ox = -12; ox <= 12; ox += 1) {
        const t = world.terrainAt(spawn.tx + ox, spawn.ty + oy);
        if (t <= 2) counts[t] += 1;
      }
    }
    assert(counts[TERRAIN.OCEAN] >= 20, "opening view needs visible water: " + counts.join("/"));
    assert(counts[TERRAIN.GRASS] >= 20, "opening view needs visible grass: " + counts.join("/"));
    assert(counts[TERRAIN.ROCK] >= 20, "opening view needs visible rock: " + counts.join("/"));
  }
});

test("features respect biomes: no coal on grass outcrop rock, large seagrass ocean-deep only, medium seagrass any deep water", () => {
  const w = World.createWorld(0x1a2b3c4d);
  let grassOutcrops = 0;
  let mainRockCoal = 0;
  let oceanLargeSg = 0;
  let oceanMedSg = 0;
  let inlandMedSg = 0;
  let invalid = [];

  // Scan a large region covering ocean, continent, grassland, rockland, rivers, lakes, ponds
  for (let ty = -320; ty <= 320; ty += 1) {
    for (let tx = -320; tx <= 320; tx += 1) {
      const t = w.terrainAt(tx, ty);
      const f = w.featureAt(tx, ty);
      if (t === TERRAIN.ROCK && w.isGrassOutcropRockAt(tx, ty)) {
        grassOutcrops += 1;
        if (f === FEATURE.COAL) invalid.push("coal-on-grass-rock@" + tx + "," + ty);
      } else if (f === FEATURE.COAL) {
        if (t !== TERRAIN.ROCK) invalid.push("coal@" + tx + "," + ty);
        mainRockCoal += 1;
      } else if (isGrassPlantFeature(f)) {
        if (t !== TERRAIN.GRASS) invalid.push("grassPlant@" + tx + "," + ty);
      } else if (isDesertPlantFeature(f)) {
        if (t !== TERRAIN.DESERT || w.isDesertRockAt(tx, ty)) invalid.push("desertPlant@" + tx + "," + ty);
      } else if (f === FEATURE.SILICA) {
        if (t !== TERRAIN.OCEAN || w.waterDepthAt(tx, ty) !== 2) invalid.push("silica@" + tx + "," + ty);
      } else if (f === FEATURE.LARGE_SEAGRASS) {
        if (t !== TERRAIN.OCEAN || w.waterDepthAt(tx, ty) !== 2 || w.waterBodyAt(tx, ty) !== "ocean") {
          invalid.push("largeSeagrass@" + tx + "," + ty + " body=" + w.waterBodyAt(tx, ty));
        }
        oceanLargeSg += 1;
      } else if (f === FEATURE.MEDIUM_SEAGRASS) {
        const body = w.waterBodyAt(tx, ty);
        if (t !== TERRAIN.OCEAN || w.waterDepthAt(tx, ty) !== 2 || body === "pond") {
          invalid.push("medSeagrass@" + tx + "," + ty + " body=" + body);
        }
        if (body === "ocean") oceanMedSg += 1;
        else inlandMedSg += 1;
      } else if (f !== FEATURE.NONE) {
        invalid.push("unknown@" + tx + "," + ty);
      }
    }
  }

  assert(invalid.length === 0, "invalid features: " + invalid.slice(0, 5).join(", "));
  assert(grassOutcrops > 200, "expected exposed coal-free rock outcrops in grassland, got " + grassOutcrops);
  assert(mainRockCoal > 200, "expected coal on main rockland, got " + mainRockCoal);
  assert(oceanLargeSg > 50, "expected large seagrass in ocean deep water, got " + oceanLargeSg);
  assert(oceanMedSg > 50, "expected medium seagrass in ocean deep water, got " + oceanMedSg);
  assert(inlandMedSg > 0, "expected medium seagrass in inland deep rivers/lakes, got " + inlandMedSg);
  assert(isSeagrassFeature(FEATURE.MEDIUM_SEAGRASS) && isSeagrassFeature(FEATURE.LARGE_SEAGRASS), "isSeagrassFeature helper");
});

test("surface features are deterministic for a seed", () => {
  const a = World.createWorld(0x13572468);
  const b = World.createWorld(0x13572468);
  const random = fixedRandom(0x99887766);

  for (let i = 0; i < 4000; i += 1) {
    const x = Math.floor((random() * 2 - 1) * 3000);
    const y = Math.floor((random() * 2 - 1) * 3000);
    assert(a.featureAt(x, y) === b.featureAt(x, y), "feature mismatch at " + x + ", " + y);
  }
});

test("features can be removed without changing the terrain underneath", () => {
  const world = World.createWorld(0x1a2b3c4d);
  const spawn = world.findSpawn();
  let tree = null;
  let coal = null;

  for (let oy = -40; oy <= 40 && (!tree || !coal); oy += 1) {
    for (let ox = -40; ox <= 40 && (!tree || !coal); ox += 1) {
      const tx = spawn.tx + ox;
      const ty = spawn.ty + oy;
      const feature = world.featureAt(tx, ty);
      if (isGrassPlantFeature(feature) && !tree) tree = { tx, ty };
      if (feature === FEATURE.COAL && !coal) coal = { tx, ty };
    }
  }

  assert(tree, "sample tree not found");
  assert(coal, "sample coal not found");

  const treeTerrain = world.terrainAt(tree.tx, tree.ty);
  const coalTerrain = world.terrainAt(coal.tx, coal.ty);

  world.removeFeatureAt(tree.tx, tree.ty);
  world.removeFeatureAt(coal.tx, coal.ty);

  assert(world.featureAt(tree.tx, tree.ty) === FEATURE.NONE, "tree should be removed");
  assert(world.featureAt(coal.tx, coal.ty) === FEATURE.NONE, "coal should be removed");
  assert(world.terrainAt(tree.tx, tree.ty) === treeTerrain, "tree terrain changed");
  assert(world.terrainAt(coal.tx, coal.ty) === coalTerrain, "coal terrain changed");
});

test("dug ground is tracked independently of terrain", () => {
  const world = World.createWorld(0x1a2b3c4d);
  const spawn = world.findSpawn();
  const tx = spawn.tx;
  const ty = spawn.ty;

  assert(world.isDug(tx, ty) === false, "spawn starts undug");
  const terrain = world.terrainAt(tx, ty);
  world.markDug(tx, ty);

  assert(world.isDug(tx, ty) === true, "tile should become dug");
  assert(world.terrainAt(tx, ty) === terrain, "digging must not change the terrain type");
});

test("chunk cache stays bounded while exploring a long line", () => {
  const world = World.createWorld(0x66778899);

  for (let cx = 0; cx < 230; cx += 1) {
    world.terrainAt(cx * 16 + 3, 3);
  }

  const stats = world.getCacheStats();
  assert(stats.cachedChunks <= stats.limit, "cache exceeded its limit");
  assert(stats.evictedChunks > 0, "cache never evicted an old chunk");
  assert(stats.generatedChunks >= 230, "not all requested chunks were generated");
});

test("sampling 120k points is not prohibitively slow", () => {
  const slowest = Math.max(...ratioResults.map((entry) => entry.elapsed));
  assert(slowest < 1200, "sampling took " + slowest.toFixed(0) + "ms");
});

console.log("\n  ratio samples (macro)");
for (const { worldSeed, ratios, elapsed } of ratioResults) {
  const m = ratios.macro;
  console.log(
    "  seed " + worldSeed.toString(16).padStart(8, "0") +
    "  ocean " + m.oceanPct.toFixed(2) + "%" +
    "  land " + m.landPct.toFixed(2) + "%" +
    "  desert/land " + m.desertOfLandPct.toFixed(2) + "%" +
    "  grassOutcrop " + m.grassOutcropOfGrassPct.toFixed(2) + "%" +
    "  (" + elapsed.toFixed(0) + "ms)"
  );
}

console.log("\n  " + passed + " passed, " + failed + " failed\n");
process.exitCode = failed === 0 ? 0 : 1;
