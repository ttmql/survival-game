/* World terrain, resource veins, farming plots and ground drop rendering. */
(function () {
  "use strict";

  const { CONFIG, TERRAIN, FEATURE, Renderer } = Wilds;
  const { hash2, noise2 } = Wilds.World;
  const {
    TILE,
    VIEW_W,
    VIEW_H,
    GRASS_BASES,
    ROCK_BASES,
    OCEAN_BASES,
    DESERT_BASES,
    TREE,
    COAL,
  } = Wilds._renderer;

  Object.assign(Renderer.prototype, {
    drawFarming(farm, camX, camY) {
      const ctx = this.ctx, t = TILE;
      const left = Math.floor((camX - t) / t), top = Math.floor((camY - t) / t);
      const right = Math.floor((camX + VIEW_W + 1) / t), bottom = Math.floor((camY + VIEW_H + 1) / t);
      const tileCount = (right - left + 1) * (bottom - top + 1);
      const visible = (farm.size > tileCount && farm.plotsInTiles?.(left, top, right, bottom)) || farm.values();
      ctx.save();
      for (const f of visible) {
        const x = Math.round(f.tx * t - camX), y = Math.round(f.ty * t - camY);
        if (x < -t || y < -t || x > VIEW_W || y > VIEW_H) continue;
        if (f.soil) {
          // Uneven earth clods and short furrows, without plank-like stripes.
          ctx.fillStyle = f.wet ? "#594331" : "#8d6948"; ctx.fillRect(x, y, t, t);
          for (let i = 0; i < 28; i++) {
            const hash = (Math.imul(f.tx + 43, 73856093) ^ Math.imul(f.ty - 31, 19349663) ^ Math.imul(i + 7, 83492791)) >>> 0;
            const px = 1 + hash % 18, py = 1 + (hash >>> 8) % 18;
            ctx.fillStyle = f.wet ? (i % 2 ? "#46372c" : "#6b5037") : (i % 2 ? "#705236" : "#a68159");
            ctx.fillRect(x + px, y + py, 1 + hash % 3, 1 + (hash >>> 14) % 2);
          }
          ctx.strokeStyle = f.wet ? "#40342b" : "#644b34"; ctx.lineWidth = 1;
          for (let i = 0; i < 3; i++) {
            ctx.beginPath(); ctx.moveTo(x + 3 + i * 6, y + 4); ctx.lineTo(x + 2 + i * 6, y + 8);
            ctx.moveTo(x + 3 + i * 6, y + 12); ctx.lineTo(x + 2 + i * 6, y + 16); ctx.stroke();
          }
          if (f.wet) { ctx.fillStyle = "#6a7770"; ctx.fillRect(x + 5, y + 9, 3, 1); ctx.fillRect(x + 13, y + 16, 2, 1); }
        }
        if (!f.crop) continue;
        const stage = Math.min(3, Math.floor(f.growth));
        if (f.crop === "sapling" || f.crop === "birch_sapling" || f.crop === "pine_tree" || f.crop === "apple_tree") {
          const h = 7 + stage * 4, bx = x + 10, by = y + 17;
          ctx.strokeStyle = f.crop === "birch_sapling" ? "#dfd8c5" : "#68452e";
          ctx.lineWidth = stage ? 2 : 1;
          ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx, by - h);
          ctx.moveTo(bx, by - 4); ctx.lineTo(bx - 4, by - h + 2);
          ctx.moveTo(bx, by - 6); ctx.lineTo(bx + 4, by - h); ctx.stroke();
          if (f.crop === "birch_sapling") {
            ctx.fillStyle = "#3a352d";
            ctx.fillRect(bx - 1, by - 4, 2, 1);
            if (stage >= 1) ctx.fillRect(bx, by - 7, 1, 1);
          }
          if (f.crop === "pine_tree") {
            const cDark = "#1d4a35", cLight = "#3a7d5a";
            ctx.fillStyle = cDark;
            ctx.beginPath();
            ctx.moveTo(bx, by - h - 4); ctx.lineTo(bx - 4 - stage, by - h + 3); ctx.lineTo(bx + 4 + stage, by - h + 3);
            ctx.closePath(); ctx.fill();
            ctx.fillStyle = cLight;
            ctx.fillRect(bx - 1, by - h - 2, 2, 3);
          } else {
            const cDark = f.crop === "birch_sapling" ? "#5f8c31" : "#315a32";
            const cLight = f.crop === "birch_sapling" ? "#b8e665" : "#669849";
            for (const [dx, dy, r] of [[-4, 2, 2 + stage], [4, 0, 3 + stage], [0, -3, 2 + stage]]) {
              ctx.fillStyle = cDark; ctx.beginPath(); ctx.ellipse(bx + dx, by - h + dy, r, r * 0.75, -0.4, 0, Math.PI * 2); ctx.fill();
              ctx.fillStyle = cLight; ctx.fillRect(bx + dx - 1, by - h + dy - 1, 2, 1);
            }
            if (f.crop === "apple_tree" && stage >= 2) {
              ctx.fillStyle = "#e33b44";
              ctx.fillRect(bx - 3, by - h + 1, 2, 2);
              ctx.fillRect(bx + 2, by - h - 1, 2, 2);
            }
          }
          continue;
        }
        if (f.crop === "cactus") {
          const h = 4 + stage * 3, bx = x + 10, by = y + 17;
          ctx.fillStyle = "#16361a"; ctx.fillRect(bx - 3, by - h - 1, 6, h + 1);
          ctx.fillStyle = "#2f853b"; ctx.fillRect(bx - 2, by - h, 4, h - 1);
          ctx.fillStyle = "#6fd164"; ctx.fillRect(bx - 2, by - h, 1, Math.max(1, h - 2));
          if (stage >= 2) {
            ctx.fillStyle = "#2f853b";
            ctx.fillRect(bx - 5, by - h + 3, 2, 4);
            ctx.fillRect(bx + 3, by - h + 2, 2, 4);
            ctx.fillStyle = "#ff6b81"; ctx.fillRect(bx - 1, by - h - 2, 3, 2);
          }
          continue;
        }
        if (f.crop === "date_palm") {
          const h = 6 + stage * 4, bx = x + 10, by = y + 17;
          ctx.strokeStyle = "#7d5324"; ctx.lineWidth = stage ? 2.2 : 1.3;
          ctx.beginPath(); ctx.moveTo(bx, by); ctx.quadraticCurveTo(bx - 2, by - h * 0.5, bx + 1, by - h); ctx.stroke();
          ctx.strokeStyle = "#3f8c3a"; ctx.lineWidth = 1.4;
          for (const [dx, dy] of [[-5, -2], [5, -2], [-4, 2], [4, 2]]) {
            ctx.beginPath(); ctx.moveTo(bx + 1, by - h); ctx.quadraticCurveTo(bx + 1 + dx * 0.6, by - h - 2, bx + 1 + dx, by - h + dy); ctx.stroke();
          }
          continue;
        }
        if (f.crop === "desert_aloe") {
          const r = 3.2 + stage * 2.1, bx = x + 10, by = y + 16;
          ctx.strokeStyle = "#123322";
          ctx.lineWidth = 1.2;
          const petals = [
            [-r, -r * 0.55, "#34b06b"],
            [r, -r * 0.55, "#34b06b"],
            [0, -r * 1.25, "#289159"],
            [-r * 0.68, 1.2, "#6ee391"],
            [r * 0.68, 1.2, "#6ee391"],
          ];
          for (const [dx, dy, color] of petals) {
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.moveTo(bx - 1.2, by + 1);
            ctx.lineTo(bx + dx, by + dy);
            ctx.lineTo(bx + 1.2, by + 1);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = "#f4ffde";
            ctx.fillRect(Math.round(bx + dx * 0.58), Math.round(by + dy * 0.58), 1, 1);
          }
          ctx.fillStyle = "#c8ffd1";
          ctx.fillRect(bx - 1, by - 2, 2, 2);
          continue;
        }
        const rice = f.crop === "rice", h = [4, 8, 12, 14][stage];
        for (const dx of [5, 10, 15]) {
          const bx = x + dx, by = y + 17, top = by - h + (dx === 10 ? -1 : 1);
          ctx.strokeStyle = stage === 3 ? (rice ? "#8b9549" : "#ad8b3f") : "#4e7a37"; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx, top);
          // Long, narrow leaves; rice splays farther sideways.
          ctx.moveTo(bx, by - 2); ctx.quadraticCurveTo(bx - (rice ? 5 : 3), by - 5, bx - 4, by - h * 0.65);
          ctx.moveTo(bx, by - 4); ctx.quadraticCurveTo(bx + 4, by - 8, bx + 3, by - h * 0.85); ctx.stroke();
          if (stage >= 2) {
            ctx.fillStyle = stage === 3 ? (rice ? "#d8c37a" : "#e5bd5c") : "#87a54a";
            if (rice) {
              ctx.beginPath(); ctx.moveTo(bx, top + 2); ctx.quadraticCurveTo(bx + 4, top - 3, bx + 5, top + 5); ctx.stroke();
              for (let k = 0; k < 4; k++) { ctx.beginPath(); ctx.ellipse(bx + 1 + k, top + 1 + k * 0.8, 1, 1.7, -0.4, 0, Math.PI * 2); ctx.fill(); }
            } else {
              for (let k = 0; k < 3; k++) { ctx.fillRect(bx - 2, top + k * 2, 2, 2); ctx.fillRect(bx + 1, top + k * 2 - 1, 2, 2); }
              ctx.strokeStyle = stage === 3 ? "#dbc885" : "#9bb354"; ctx.beginPath(); ctx.moveTo(bx, top); ctx.lineTo(bx, top - 3); ctx.stroke();
            }
          }
        }
      }
      ctx.restore();
    },

    drawWaterEffects(effects, camX, camY) {
      const ctx = this.ctx, t = TILE;
      ctx.save();
      for (const e of effects) {
        ctx.fillStyle = `rgba(73,172,232,${0.42 * Math.max(0, 1 - e.age / 1.8)})`;
        ctx.fillRect((e.tx - 1) * t - camX, (e.ty - 1) * t - camY, t * 3, t * 3);
      }
      ctx.restore();
    },

    drawCaveDoor(x, y, to, door = null) {
      const c = this.ctx;
      c.save();
      c.translate(x, y);
      if (door?.kind === "desert_well") {
        // Ornate stepped octagonal sandstone well courtyard, lotus corner pillars, wooden winch & shimmering live water.
        const shimmer = this.reduceMotion ? 0 : Math.sin((this.frameTime || 0) * 3.4);
        c.fillStyle = "rgba(38, 25, 10, 0.30)";
        c.beginPath();
        c.moveTo(-12, -16); c.lineTo(32, -16); c.lineTo(39, -9); c.lineTo(39, 28);
        c.lineTo(32, 36); c.lineTo(-12, 36); c.lineTo(-19, 28); c.lineTo(-19, -9); c.closePath();
        c.fill();
        // Stepped sandstone outer platform
        c.fillStyle = "#6e4b16";
        c.beginPath();
        c.moveTo(-11, -18); c.lineTo(31, -18); c.lineTo(38, -11); c.lineTo(38, 27);
        c.lineTo(31, 34); c.lineTo(-11, 34); c.lineTo(-18, 27); c.lineTo(-18, -11); c.closePath();
        c.fill();
        c.fillStyle = "#d9ab4c";
        c.beginPath();
        c.moveTo(-10, -16); c.lineTo(30, -16); c.lineTo(36, -10); c.lineTo(36, 25);
        c.lineTo(30, 32); c.lineTo(-10, 32); c.lineTo(-16, 25); c.lineTo(-16, -10); c.closePath();
        c.fill();
        // Sun-lit mosaic paving & inlaid golden geometric trim
        c.fillStyle = "#efd074";
        c.fillRect(-11, -13, 42, 42);
        c.fillStyle = "#c48d2d";
        c.fillRect(-11, -13, 42, 2);
        c.fillRect(-11, 27, 42, 2);
        c.fillRect(-11, -13, 2, 42);
        c.fillRect(29, -13, 2, 42);
        c.fillStyle = "#a87421";
        c.fillRect(-16, 0, 52, 1);
        c.fillRect(-16, 18, 52, 1);
        c.fillRect(0, -16, 1, 48);
        c.fillRect(19, -16, 1, 48);
        c.fillStyle = "#fff1b8";
        c.fillRect(-10, -15, 40, 1);
        // Four corner sandstone pedestals with lotus capitals
        for (const [px, py] of [[-15, -15], [27, -15], [-15, 21], [27, 21]]) {
          c.fillStyle = "#5c3c11";
          c.fillRect(px, py, 8, 9);
          c.fillStyle = "#d9a63c";
          c.fillRect(px + 1, py + 1, 6, 7);
          c.fillStyle = "#fae08e";
          c.fillRect(px, py - 1, 8, 3);
          c.fillStyle = "#fff7cc";
          c.fillRect(px + 1, py - 1, 6, 1);
          c.fillStyle = "#32889b";
          c.fillRect(px + 3, py + 4, 2, 2);
        }
        // Circular/beveled stacked well rim
        c.fillStyle = "#5e3e12";
        c.fillRect(-2, -1, 24, 23);
        c.fillStyle = "#cf9b37";
        c.fillRect(-1, -2, 22, 22);
        c.fillStyle = "#f2c65e";
        c.fillRect(0, -1, 20, 20);
        c.fillStyle = "#fff2ba";
        c.fillRect(1, -1, 18, 2);
        c.fillStyle = "#91641b";
        c.fillRect(1, 17, 18, 2);
        // Deep oasis pit & animated shimmering water surface
        c.fillStyle = "#082330";
        c.fillRect(3, 3, 14, 14);
        c.fillStyle = "#104c61";
        c.fillRect(4, 6, 12, 10);
        c.fillStyle = "#1f7e9c";
        c.fillRect(4, 9, 12, 7);
        c.fillStyle = "#59ddf5";
        c.fillRect(Math.round(5 + shimmer * 1.1), 10, 5, 1);
        c.fillRect(Math.round(9 - shimmer * 1.1), 13, 4, 1);
        c.fillStyle = "rgba(218, 253, 255, " + (0.65 + shimmer * 0.25).toFixed(2) + ")";
        c.fillRect(Math.round(7 - shimmer * 0.6), 11, 2, 1);
        // Twin timber winch posts + pitched desert canopy roof + rope & bucket
        c.fillStyle = "#472912";
        c.fillRect(0, -8, 3, 16);
        c.fillRect(17, -8, 3, 16);
        c.fillStyle = "#7a4a24";
        c.fillRect(1, -8, 1, 15);
        c.fillRect(18, -8, 1, 15);
        // Windlass axle & coiled rope
        c.fillStyle = "#8a5a30";
        c.fillRect(2, -1, 16, 3);
        c.fillStyle = "#e3c584";
        c.fillRect(7, -2, 6, 4);
        c.fillStyle = "#b08c4f";
        c.fillRect(9, 2, 1, 5);
        // Hanging wooden bucket
        c.fillStyle = "#543218";
        c.fillRect(7, 6, 5, 4);
        c.fillStyle = "#a6703c";
        c.fillRect(8, 7, 3, 2);
        c.fillStyle = "#3dd2ed";
        c.fillRect(8, 6, 3, 1);
        // Pitched terracotta-sandstone mini roof
        c.fillStyle = "#6e3d1a";
        c.fillRect(-3, -10, 26, 4);
        c.fillStyle = "#c9853b";
        c.fillRect(-2, -12, 24, 3);
        c.fillStyle = "#f2c15d";
        c.fillRect(1, -14, 18, 2);
        c.fillStyle = "#fff1b5";
        c.fillRect(3, -14, 14, 1);
        c.restore();
        return;
      }
      const desertCave = door?.theme === "desert" || this.world?.theme === "desert" ||
        (this.world && !this.world.depth && this.world.terrainAt?.(door?.tx, door?.ty) === TERRAIN.DESERT);
      if (desertCave) {
        c.fillStyle = "#4d3413"; c.fillRect(1, 8, 18, 11); c.fillRect(4, 4, 12, 5); c.fillRect(7, 2, 6, 3);
        c.fillStyle = "#c9963a";
        for (const [a, b] of [[2, 9], [4, 5], [8, 3], [13, 5], [15, 9], [1, 14], [16, 14]]) {
          c.fillRect(a, b, 3, 4);
          c.fillStyle = "#fbe28c"; c.fillRect(a, b, 3, 1); c.fillStyle = "#c9963a";
        }
        c.fillStyle = "#171009"; c.fillRect(5, 10, 10, 8); c.fillRect(7, 7, 6, 5);
        c.fillStyle = "#8a6326"; c.fillRect(5, 17, 10, 1);
        c.font = "bold 9px monospace"; c.fillStyle = "#ffe887"; c.fillText(String(to), 7, 16);
        c.restore();
        return;
      }
      c.fillStyle = "#292633"; c.fillRect(1, 8, 18, 11); c.fillRect(4, 4, 12, 5); c.fillRect(7, 2, 6, 3);
      c.fillStyle = "#938678";
      for (const [a, b] of [[2, 9], [4, 5], [8, 3], [13, 5], [15, 9], [1, 14], [16, 14]]) {
        c.fillRect(a, b, 3, 4);
        c.fillStyle = "#d7bc92"; c.fillRect(a, b, 3, 1); c.fillStyle = "#938678";
      }
      c.fillStyle = "#0d0d19"; c.fillRect(5, 10, 10, 8); c.fillRect(7, 7, 6, 5);
      c.fillStyle = "#665446"; c.fillRect(5, 17, 10, 1);
      c.font = "bold 9px monospace"; c.fillStyle = "#ffe887"; c.fillText(String(to), 7, 16);
      c.restore();
    },

    drawVein(x, y, crystal) {
      const c = this.ctx;
      this.veinPaths ??= new Map();
      if (!this.veinPaths.has(crystal.id)) this.veinPaths.set(crystal.id, crystal.cut.map(d => new Path2D(d)));
      const [shape, facet] = this.veinPaths.get(crystal.id);
      const full = crystal.id === "obsidian";
      c.save();
      c.translate(x + (full ? 0 : 2), y + (full ? 0 : 2));
      if (full) c.scale(TILE / 16, TILE / 16);
      c.fillStyle = crystal.color;
      c.fill(shape);
      c.strokeStyle = "#171427"; c.stroke(shape);
      c.fillStyle = full ? "#7450ac" : "#eefaffaa"; c.fill(facet);
      c.restore();
    },

    drawTile(type, feature, dug, tileX, tileY, sx, sy, seed, time, col, row, cols, rows, types) {
      const ctx = this.ctx;
      const h0 = hash2(tileX, tileY, seed ^ 0x7a3c1f65);
      const h1 = hash2(tileX, tileY, seed ^ 0x19b7d4c3);
      const h2 = hash2(tileX, tileY, seed ^ 0x5d2e8a11);

      if (type === TERRAIN.BEDROCK) {
        if (this.world?.theme === "desert" || this.world?.kind === "desert_well") {
          const well = this.world.kind === "desert_well";
          ctx.fillStyle = well ? "#2a2013" : "#402d13";
          ctx.fillRect(sx, sy, TILE, TILE);
          for (let i = 0; i < 4; i++) {
            const a = sx + (i % 2) * 10, b = sy + Math.floor(i / 2) * 10;
            ctx.fillStyle = well
              ? ["#3b2c1a", "#473621", "#544028"][Math.floor((h0 + i * h1) % 1 * 3)]
              : ["#75531f", "#8a6326", "#9f7531"][Math.floor((h0 + i * h1) % 1 * 3)];
            ctx.fillRect(a + 1, b, 9, 8);
            ctx.fillStyle = well ? "#8b6d3c" : "#d9ab4c";
            ctx.fillRect(a + 2, b, 6, 1);
          }
          return;
        }
        ctx.fillStyle = "#060609"; ctx.fillRect(sx, sy, TILE, TILE);
        for (let i = 0; i < 4; i++) {
          const a = sx + i % 2 * 10, b = sy + Math.floor(i / 2) * 10;
          ctx.fillStyle = ["#14141b", "#101118", "#181820"][Math.floor((h0 + i * h1) % 1 * 3)];
          ctx.fillRect(a + 1, b, 9, 8);
          ctx.fillStyle = "#292933"; ctx.fillRect(a + 2, b, 6, 1);
          ctx.fillStyle = "#090a10"; ctx.fillRect(a + 6, b + 5, 4, 3);
        }
        return;
      }
      if (type === TERRAIN.LAVA) {
        ctx.fillStyle = "#ff7f19"; ctx.fillRect(sx, sy, TILE, TILE);
        for (let i = 0; i < 9; i++) {
          const a = sx + (i % 3) * 7, b = sy + Math.floor(i / 3) * 7;
          const heat = Math.sin(time * 2 + h0 * 6 + i * 2);
          ctx.fillStyle = heat > 0.7 ? "#ffcb39" : heat < -0.5 ? "#b33217" : "#eb5015";
          ctx.fillRect(a, b, 6, 5);
          ctx.fillStyle = heat > 0.2 ? "#ffed75" : "#ff9f28";
          ctx.fillRect(a + 2, b + 5, 4, 1);
        }
        return;
      }
      if (type === TERRAIN.OCEAN) {
        const isWellRiver = this.world?.kind === "desert_well";
        const shade = this.macroShade(tileX, tileY, seed ^ 0x41b7e2d9, OCEAN_BASES.length);
        const shallow = this.world.waterDepthAt?.(tileX, tileY) === 1;
        ctx.fillStyle = isWellRiver
          ? ["#1a6e7e", "#1e7a8a", "#238696"][shade % 3]
          : shallow ? ["#428f96", "#48999c", "#4c9c9b"][shade % 3] : OCEAN_BASES[shade];
        ctx.fillRect(sx, sy, TILE, TILE);
        if (dug) {
          ctx.fillStyle = "rgba(194,219,199,0.16)";
          ctx.fillRect(sx + 5, sy + 12, 7, 1);
          ctx.fillRect(sx + 11, sy + 8, 3, 1);
        }

        // Faint depth variation.
        if (h2 > 0.66) {
          ctx.fillStyle = "rgba(12, 48, 57, 0.2)";
          const px = 2 + Math.floor(h1 * 13);
          const py = 4 + Math.floor(h2 * 10);
          ctx.fillRect(sx + px, sy + py, 3 + Math.floor(h0 * 3), 2);
        }

        this.drawWaves(tileX, tileY, sx, sy, seed, time, h0, h1);
        this.drawShoreline(sx, sy, col, row, cols, rows, types, h0);
        return;
      }

      if (type === TERRAIN.DESERT) {
        const isDesertRock = Boolean(this.world?.isDesertRockAt?.(tileX, tileY));
        if (isDesertRock) {
          const shade = this.macroShade(tileX, tileY, seed ^ 0x4f7a1c83, 6);
          ctx.fillStyle = ["#b68639", "#aa7c32", "#c19242", "#9f722c", "#b18337", "#c79848"][shade];
          ctx.fillRect(sx, sy, TILE, TILE);
          // Stratified sandstone slabs with bevel highlights and fissures
          ctx.fillStyle = "rgba(246, 214, 134, 0.34)";
          ctx.fillRect(sx + 1, sy + 1, TILE - 2, 1);
          ctx.fillRect(sx + 1, sy + 10, TILE - 3, 1);
          ctx.fillStyle = "rgba(78, 52, 16, 0.42)";
          ctx.fillRect(sx, sy + 9, TILE, 1);
          const v1 = (tileY & 1) ? 7 : 12;
          const v2 = (tileY & 1) ? 14 : 5;
          ctx.fillRect(sx + v1, sy, 1, 9);
          ctx.fillRect(sx + v2, sy + 10, 1, 10);
          if (h0 > 0.42) {
            ctx.fillStyle = "rgba(86, 56, 18, 0.34)";
            ctx.fillRect(sx + 3 + Math.floor(h1 * 10), sy + 3 + Math.floor(h2 * 4), 4, 1);
            ctx.fillRect(sx + 4 + Math.floor(h2 * 10), sy + 13 + Math.floor(h0 * 4), 3, 1);
          }
          if (h1 > 0.62) {
            ctx.fillStyle = "rgba(248, 219, 146, 0.36)";
            ctx.fillRect(sx + 2 + Math.floor(h2 * 14), sy + 4 + Math.floor(h0 * 12), 2, 1);
          }
          ctx.fillStyle = "rgba(116, 79, 26, 0.48)";
          ctx.fillRect(sx + 2 + Math.floor(h0 * 14), sy + 3 + Math.floor(h1 * 13), 2, 2);
          if (dug) this.drawDugMark(TERRAIN.DESERT, sx, sy, tileX, tileY, seed);
          this.drawLandEdge(type, sx, sy, col, row, cols, rows, types, tileX, tileY, seed);
          return;
        }
        const shade = this.macroShade(tileX, tileY, seed ^ 0x9b4d2e71, DESERT_BASES.length);
        ctx.fillStyle = DESERT_BASES[shade];
        ctx.fillRect(sx, sy, TILE, TILE);

        // Flowing wind-carved wavy sand dune ripples
        ctx.strokeStyle = "rgba(255, 242, 188, 0.44)";
        ctx.lineWidth = 1;
        const wy = 4 + Math.floor(h0 * 7);
        ctx.beginPath();
        ctx.moveTo(sx + 1, sy + wy + 1);
        ctx.quadraticCurveTo(sx + 6, sy + wy - 1.5, sx + 10, sy + wy + 0.5);
        ctx.quadraticCurveTo(sx + 14, sy + wy + 2.5, sx + 19, sy + wy);
        ctx.stroke();
        ctx.strokeStyle = "rgba(168, 123, 44, 0.28)";
        ctx.beginPath();
        ctx.moveTo(sx + 1, sy + wy + 2);
        ctx.quadraticCurveTo(sx + 6, sy + wy - 0.5, sx + 10, sy + wy + 1.5);
        ctx.quadraticCurveTo(sx + 14, sy + wy + 3.5, sx + 19, sy + wy + 1);
        ctx.stroke();
        if (h1 > 0.38) {
          const wy2 = 13 + Math.floor(h2 * 4);
          ctx.strokeStyle = "rgba(255, 238, 178, 0.34)";
          ctx.beginPath();
          ctx.moveTo(sx + 3, sy + wy2);
          ctx.quadraticCurveTo(sx + 10, sy + wy2 - 1.6, sx + 17, sy + wy2 + 0.8);
          ctx.stroke();
        }
        // Small dry camelthorn tuft
        if (h2 > 0.72 && feature === FEATURE.NONE) {
          const cx = sx + 4 + Math.floor(h0 * 11);
          const cy = sy + 7 + Math.floor(h1 * 9);
          ctx.fillStyle = "rgba(118, 86, 40, 0.72)";
          ctx.fillRect(cx, cy + 2, 1, 2);
          ctx.fillRect(cx - 2, cy, 2, 1);
          ctx.fillRect(cx + 1, cy - 1, 2, 1);
          ctx.fillRect(cx - 1, cy + 1, 3, 1);
          ctx.fillStyle = "rgba(176, 146, 84, 0.62)";
          ctx.fillRect(cx - 2, cy - 1, 1, 1);
          ctx.fillRect(cx + 2, cy - 2, 1, 1);
        }
        // Scattered desert stone pebbles
        if (h2 > 0.86) {
          ctx.fillStyle = "rgba(145, 104, 34, 0.48)";
          ctx.fillRect(sx + 3 + Math.floor(h0 * 12), sy + 4 + Math.floor(h1 * 11), 2, 2);
        }
        if (dug) this.drawDugMark(TERRAIN.DESERT, sx, sy, tileX, tileY, seed);
        this.drawLandEdge(type, sx, sy, col, row, cols, rows, types, tileX, tileY, seed);
        return;
      }

      if (type === TERRAIN.GRASS) {
        const shade = this.macroShade(tileX, tileY, seed ^ 0x6f31a84b, GRASS_BASES.length);
        ctx.fillStyle = GRASS_BASES[shade];
        ctx.fillRect(sx, sy, TILE, TILE);

        // A sparse shadow clump, not a full-tile pattern.
        if (h2 > 0.7) {
          ctx.fillStyle = "rgba(44, 81, 39, 0.18)";
          const px = 3 + Math.floor(h1 * 12);
          const py = 3 + Math.floor(h0 * 11);
          ctx.fillRect(sx + px, sy + py, 4, 2);
        }

        const bladeCount = 3 + Math.floor(h1 * 3);
        for (let i = 0; i < bladeCount; i += 1) {
          const bh = hash2(tileX * 7 + i, tileY * 5 - i, seed ^ 0x3f6a9c21);
          const px = 2 + Math.floor(bh * (TILE - 5));
          const py = 3 + Math.floor(hash2(tileX - i, tileY * 11 + i, seed ^ 0x6b2f4d87) * (TILE - 7));
          ctx.fillStyle = i % 2 === 0 ? "rgba(177, 202, 126, 0.46)" : "rgba(45, 82, 38, 0.46)";
          ctx.fillRect(sx + px, sy + py, 1, 2);
          if (bh > 0.7) {
            ctx.fillRect(sx + px + 1, sy + py + 1, 1, 1);
          }
        }

        // Clover clusters
        if (h2 > 0.48) {
          const cx = sx + 3 + Math.floor(h0 * 11);
          const cy = sy + 4 + Math.floor(h1 * 11);
          ctx.fillStyle = "rgba(42, 92, 40, 0.62)";
          ctx.fillRect(cx + 1, cy + 1, 3, 2);
          ctx.fillStyle = "rgba(98, 168, 72, 0.82)";
          ctx.fillRect(cx, cy, 2, 2);
          ctx.fillRect(cx + 2, cy, 2, 2);
          ctx.fillRect(cx + 1, cy + 2, 2, 1);
          ctx.fillStyle = "rgba(154, 214, 110, 0.72)";
          ctx.fillRect(cx + 1, cy, 1, 1);
        }

        // Tall grass blades swaying gently in the breeze
        if (h1 > 0.4) {
          const gx = sx + 4 + Math.floor(h2 * 11);
          const gy = sy + 7 + Math.floor(h0 * 9);
          const sway = Math.round(Math.sin(time * 2.1 + tileX * 0.65 + tileY * 0.45) * 1.15);
          ctx.fillStyle = "rgba(56, 106, 44, 0.75)";
          ctx.fillRect(gx, gy + 2, 1, 3);
          ctx.fillRect(gx + 3, gy + 1, 1, 4);
          ctx.fillStyle = "rgba(156, 202, 104, 0.86)";
          ctx.fillRect(gx + sway, gy, 1, 2);
          ctx.fillRect(gx + 3 + sway, gy - 1, 1, 2);
          if (h2 > 0.68) {
            ctx.fillRect(gx + 6, gy + 2, 1, 2);
            ctx.fillRect(gx + 6 + sway, gy + 1, 1, 1);
          }
        }

        // Scattered white, butter-yellow & soft-lavender wildflowers
        if (h0 > 0.78) {
          const fx = sx + 4 + Math.floor(h1 * 11);
          const fy = sy + 4 + Math.floor(h2 * 10);
          const palette = [
            ["rgba(248, 248, 236, 0.94)", "rgba(240, 202, 74, 0.95)"],
            ["rgba(255, 224, 92, 0.94)", "rgba(220, 148, 42, 0.95)"],
            ["rgba(216, 186, 248, 0.94)", "rgba(246, 226, 118, 0.95)"],
          ][Math.floor(h2 * 3) % 3];
          ctx.fillStyle = "rgba(54, 104, 42, 0.72)";
          ctx.fillRect(fx, fy + 2, 1, 2);
          ctx.fillStyle = palette[0];
          ctx.fillRect(fx - 1, fy, 3, 1);
          ctx.fillRect(fx, fy - 1, 1, 3);
          ctx.fillStyle = palette[1];
          ctx.fillRect(fx, fy, 1, 1);
        }

        if (dug) this.drawDugMark(TERRAIN.GRASS, sx, sy, tileX, tileY, seed);

        this.drawLandEdge(type, sx, sy, col, row, cols, rows, types, tileX, tileY, seed);
        return;
      }

      // Rock
      const desertCave = Boolean(this.world?.depth && this.world?.theme === "desert");
      if (desertCave) {
        const shade = this.macroShade(tileX, tileY, seed ^ 0x2c9d6e17, DESERT_BASES.length);
        ctx.fillStyle = ["#a87e34", "#b4893b", "#c09343", "#c89c4a", "#b88c3d", "#9f752d"][shade];
        ctx.fillRect(sx, sy, TILE, TILE);
        ctx.fillStyle = "rgba(96, 67, 21, 0.34)";
        ctx.fillRect(sx, sy + 9, TILE, 1);
        ctx.fillRect(sx + (tileY % 2 ? 9 : 4), sy, 1, 10);
        ctx.fillRect(sx + (tileY % 2 ? 14 : 11), sy + 10, 1, 10);
        ctx.fillStyle = "#1c12073a";
        ctx.fillRect(sx, sy, TILE, TILE);
        if (dug) this.drawDugMark(TERRAIN.ROCK, sx, sy, tileX, tileY, seed);
        this.drawLandEdge(type, sx, sy, col, row, cols, rows, types, tileX, tileY, seed);
        return;
      }
      const shade = this.macroShade(tileX, tileY, seed ^ 0x2c9d6e17, ROCK_BASES.length);
      ctx.fillStyle = ROCK_BASES[shade];
      ctx.fillRect(sx, sy, TILE, TILE);

      if (h1 > 0.5) {
        ctx.fillStyle = "rgba(35, 38, 34, 0.26)";
        const px = 2 + Math.floor(h0 * 12);
        const py = 4 + Math.floor(h2 * 12);
        ctx.fillRect(sx + px, sy + py, 4, 2);
      }

      const crackCount = h0 > 0.55 ? 2 : 1;
      for (let i = 0; i < crackCount; i += 1) {
        const ch = hash2(tileX * 9 - i, tileY * 3 + i, seed ^ 0x4e8c1a2d);
        const px = 3 + Math.floor(ch * (TILE - 8));
        const py = 3 + Math.floor(hash2(tileX + i, tileY - i, seed ^ 0x71d3a6b9) * (TILE - 8));
        ctx.fillStyle = i === 0 ? "rgba(183, 179, 158, 0.3)" : "rgba(42, 45, 40, 0.42)";
        ctx.fillRect(sx + px, sy + py, 1, 3);
        if (i === 0) {
          ctx.fillRect(sx + px + 1, sy + py + 1, 2, 1);
        }
      }

      // Rock crevice dark-green thin moss, dry yellow drought-grass tufts & pale gravel pebbles
      if (h2 > 0.44 && feature !== FEATURE.COAL) {
        const mx = sx + 2 + Math.floor(h0 * 12);
        const my = sy + 2 + Math.floor(h1 * 12);
        ctx.fillStyle = "rgba(62, 98, 52, 0.72)";
        ctx.fillRect(mx, my + 1, 4, 2);
        ctx.fillRect(mx + 2, my, 2, 1);
        ctx.fillStyle = "rgba(92, 134, 68, 0.56)";
        ctx.fillRect(mx + 1, my + 1, 2, 1);
      }
      if (!this.world.depth && h1 > 0.56 && feature !== FEATURE.COAL) {
        const dx = sx + 3 + Math.floor(h2 * 11);
        const dy = sy + 6 + Math.floor(h0 * 10);
        ctx.fillStyle = "rgba(164, 140, 68, 0.82)";
        ctx.fillRect(dx, dy, 1, 3);
        ctx.fillRect(dx + 2, dy + 1, 1, 2);
        ctx.fillStyle = "rgba(208, 184, 98, 0.74)";
        ctx.fillRect(dx - 1, dy - 1, 1, 1);
        ctx.fillRect(dx + 3, dy, 1, 1);
      }
      if (!this.world.depth && h0 > 0.34 && feature !== FEATURE.COAL) {
        const px = sx + 3 + Math.floor(h1 * 12);
        const py = sy + 3 + Math.floor(h2 * 12);
        ctx.fillStyle = "rgba(202, 198, 180, 0.74)";
        ctx.fillRect(px, py, 2, 1);
        ctx.fillRect(px + 4, py + 3, 1, 1);
        ctx.fillStyle = "rgba(142, 138, 126, 0.62)";
        ctx.fillRect(px + 1, py + 1, 2, 1);
      }

      if (this.world.depth) { ctx.fillStyle = "#100e225e"; ctx.fillRect(sx, sy, TILE, TILE); }
      if (dug) this.drawDugMark(TERRAIN.ROCK, sx, sy, tileX, tileY, seed);

      // Occasional boulders give large stone fields a sense of scale.
      // Coal gets the tile to itself so the two dark shapes don't fight.
      if (h0 > 0.875 && feature !== FEATURE.COAL) {
        const bx = 3 + Math.floor(h1 * 9);
        const by = 4 + Math.floor(h2 * 9);
        ctx.fillStyle = "rgba(35, 37, 33, 0.34)";
        ctx.fillRect(sx + bx - 1, sy + by + 4, 8, 2);
        ctx.fillStyle = "rgba(101, 100, 89, 0.9)";
        ctx.fillRect(sx + bx, sy + by, 6, 4);
        ctx.fillStyle = "rgba(137, 134, 119, 0.62)";
        ctx.fillRect(sx + bx + 1, sy + by, 4, 1);
        ctx.fillStyle = "rgba(46, 48, 43, 0.55)";
        ctx.fillRect(sx + bx, sy + by + 3, 6, 1);
      }

      this.drawLandEdge(type, sx, sy, col, row, cols, rows, types, tileX, tileY, seed);
    },

    macroShade(tileX, tileY, seed, levels) {
      let value = noise2(tileX * 0.085 + 0.7, tileY * 0.085 - 0.4, seed);
      value = 0.5 + (value - 0.5) * 1.8;
      value = Math.max(0, Math.min(0.999, value));
      return Math.floor(value * levels);
    },

    drawWaves(tileX, tileY, sx, sy, seed, time, h0, h1) {
      const ctx = this.ctx;
      const count = 1 + Math.floor(h1 * 3);

      for (let i = 0; i < count; i += 1) {
        const wh = hash2(tileX * 13 + i, tileY * 17 - i, seed ^ 0x2c7f5b91);
        const px = 2 + Math.floor(wh * (TILE - 7));
        const py = 3 + Math.floor(hash2(tileX - i, tileY + i, seed ^ 0x6a19c4d7) * (TILE - 7));
        const width = 2 + Math.floor(hash2(tileX + i, tileY * 3 - i, seed ^ 0x38be72a5) * 4);
        const drift = Math.sin(time * 0.8 + h0 * Math.PI * 2 + i * 1.7) * 1.1;

        ctx.fillStyle = "rgba(151, 204, 196, 0.34)";
        ctx.fillRect(Math.round(sx + px + drift), sy + py, width, 1);

        if (wh > 0.72) {
          ctx.fillStyle = "rgba(206, 231, 215, 0.26)";
          ctx.fillRect(Math.round(sx + px + drift) + width, sy + py - 1, 1, 1);
        }
      }
    },

    drawRainRipples(weather, displayTime, firstX, firstY, cols, rows, types, exploredTiles, camX, camY, seed, roomIndex) {
      if ((weather !== "rain" && weather !== "storm") || this.world?.depth) return;
      const ctx = this.ctx;
      const storm = weather === "storm";
      const lanes = storm ? 2 : 1;
      const duty = storm ? 0.56 : 0.42;

      ctx.save();
      ctx.lineWidth = 0.75;
      for (let row = 0; row < rows; row += 1) {
        const tileY = firstY + row;
        const sy = Math.round(tileY * TILE - camY);
        if (sy > VIEW_H || sy + TILE < 0) continue;
        const rowStart = row * cols;

        for (let col = 0; col < cols; col += 1) {
          const index = rowStart + col;
          if (exploredTiles && !exploredTiles[index]) continue;
          if (types[index] !== TERRAIN.OCEAN) continue;
          const tileX = firstX + col;
          const sx = Math.round(tileX * TILE - camX);
          if (sx > VIEW_W || sx + TILE < 0) continue;
          if (roomIndex?.at?.(tileX, tileY)) continue;

          const above = this.neighbour(col, row - 1, cols, rows, types);
          const below = this.neighbour(col, row + 1, cols, rows, types);
          const left = this.neighbour(col - 1, row, cols, rows, types);
          const right = this.neighbour(col + 1, row, cols, rows, types);
          const nearShore =
            (above !== null && above !== TERRAIN.OCEAN) ||
            (below !== null && below !== TERRAIN.OCEAN) ||
            (left !== null && left !== TERRAIN.OCEAN) ||
            (right !== null && right !== TERRAIN.OCEAN);

          for (let lane = 0; lane < lanes; lane += 1) {
            const hPeriod = hash2(tileX * 19 + lane * 37, tileY * 23 - lane * 41, seed ^ 0x5c3a91e7);
            const hPhase = hash2(tileX * 11 - lane * 13, tileY * 31 + lane * 17, seed ^ 0x29b4d70f);
            const period = (storm ? 1.05 : 1.8) + hPeriod * (storm ? 0.85 : 1.3);
            const localT = displayTime + hPhase * period;
            const cycle = Math.floor(localT / period);
            const frac = (localT / period) - cycle;
            if (frac >= duty) continue;

            const u = frac / duty;
            const hx = hash2(tileX * 7 + cycle * 13 + lane * 53, tileY * 17 - cycle * 29, seed ^ 0x71e2a93c);
            const hy = hash2(tileX * 23 - cycle * 11, tileY * 9 + cycle * 37 + lane * 61, seed ^ 0x19d8f4a2);
            const hr = hash2(tileX + cycle, tileY - cycle + lane * 7, seed ^ 0x4f61b2c8);
            const maxRx = (nearShore ? 3.2 : 4.8) + hr * (nearShore ? 0.6 : 1.2);
            const margin = nearShore ? 4.5 : 3.5;
            const cx = sx + margin + hx * (TILE - margin * 2);
            const cy = sy + margin + hy * (TILE - margin * 2);

            if (u < 0.16) {
              const popAlpha = (1 - u / 0.16) * (storm ? 0.52 : 0.38);
              ctx.fillStyle = "rgba(232, 248, 244, " + popAlpha.toFixed(3) + ")";
              ctx.fillRect(Math.round(cx), Math.round(cy) - (u < 0.08 ? 1 : 0), 1, 1);
            }

            const eased = 1 - (1 - u) * (1 - u);
            const rx = 0.8 + eased * maxRx;
            const ry = rx * 0.62;
            const alpha = Math.sin(u * Math.PI) * (1 - u * 0.35) * (storm ? 0.42 : 0.32);
            if (alpha > 0.015) {
              ctx.strokeStyle = "rgba(210, 240, 238, " + alpha.toFixed(3) + ")";
              ctx.beginPath();
              ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
              ctx.stroke();
            }

            if (u > 0.24) {
              const iu = (u - 0.24) / 0.76;
              const ieased = 1 - (1 - iu) * (1 - iu);
              const irx = 0.6 + ieased * (maxRx * 0.65);
              const iry = irx * 0.62;
              const ialpha = Math.sin(iu * Math.PI) * (1 - iu * 0.4) * (storm ? 0.26 : 0.19);
              if (ialpha > 0.015) {
                ctx.strokeStyle = "rgba(222, 246, 244, " + ialpha.toFixed(3) + ")";
                ctx.beginPath();
                ctx.ellipse(cx, cy, irx, iry, 0, 0, Math.PI * 2);
                ctx.stroke();
              }
            }
          }
        }
      }
      ctx.restore();
    },

    drawShoreline(sx, sy, col, row, cols, rows, types, h0) {
      const above = this.neighbour(col, row - 1, cols, rows, types);
      const below = this.neighbour(col, row + 1, cols, rows, types);
      const left = this.neighbour(col - 1, row, cols, rows, types);
      const right = this.neighbour(col + 1, row, cols, rows, types);

      const touchesLand =
        (above !== null && above !== TERRAIN.OCEAN) ||
        (below !== null && below !== TERRAIN.OCEAN) ||
        (left !== null && left !== TERRAIN.OCEAN) ||
        (right !== null && right !== TERRAIN.OCEAN);

      if (!touchesLand) return;

      const ctx = this.ctx;
      const shallow = "rgba(79, 133, 127, 0.62)";
      const foam = "rgba(205, 224, 206, 0.34)";

      if (above !== null && above !== TERRAIN.OCEAN) {
        ctx.fillStyle = shallow;
        ctx.fillRect(sx, sy, TILE, 2);
        ctx.fillStyle = foam;
        const offset = 2 + Math.floor(h0 * 5);
        for (let x = offset; x < TILE - 2; x += 9) {
          ctx.fillRect(sx + x, sy + 1, 2, 1);
        }
      }

      if (below !== null && below !== TERRAIN.OCEAN) {
        ctx.fillStyle = shallow;
        ctx.fillRect(sx, sy + TILE - 2, TILE, 2);
        ctx.fillStyle = foam;
        const offset = 1 + Math.floor(h0 * 5);
        for (let x = offset; x < TILE - 3; x += 10) {
          ctx.fillRect(sx + x, sy + TILE - 2, 2, 1);
        }
      }

      if (left !== null && left !== TERRAIN.OCEAN) {
        ctx.fillStyle = shallow;
        ctx.fillRect(sx, sy, 2, TILE);
        ctx.fillStyle = foam;
        const offset = 2 + Math.floor(h0 * 4);
        for (let y = offset; y < TILE - 2; y += 9) {
          ctx.fillRect(sx + 1, sy + y, 1, 2);
        }
      }

      if (right !== null && right !== TERRAIN.OCEAN) {
        ctx.fillStyle = shallow;
        ctx.fillRect(sx + TILE - 2, sy, 2, TILE);
        ctx.fillStyle = foam;
        const offset = 1 + Math.floor(h0 * 5);
        for (let y = offset; y < TILE - 3; y += 10) {
          ctx.fillRect(sx + TILE - 2, sy + y, 1, 2);
        }
      }

      if (h0 > 0.74) {
        ctx.fillStyle = "rgba(199, 220, 202, 0.24)";
        ctx.fillRect(sx + 4 + Math.floor(((h0 * 37) % 1) * 10), sy + 5 + Math.floor(h0 * 8), 1, 1);
      }
    },

    drawLandEdge(type, sx, sy, col, row, cols, rows, types, tileX = 0, tileY = 0, seed = 0) {
      const above = this.neighbour(col, row - 1, cols, rows, types);
      const below = this.neighbour(col, row + 1, cols, rows, types);
      const left = this.neighbour(col - 1, row, cols, rows, types);
      const right = this.neighbour(col + 1, row, cols, rows, types);
      const ctx = this.ctx;

      ctx.fillStyle = type === TERRAIN.ROCK
        ? "rgba(24, 46, 38, 0.3)"
        : type === TERRAIN.DESERT
          ? "rgba(122, 86, 26, 0.28)"
          : "rgba(30, 67, 51, 0.24)";

      if (above === TERRAIN.OCEAN) ctx.fillRect(sx, sy, TILE, 1);
      if (below === TERRAIN.OCEAN) ctx.fillRect(sx, sy + TILE - 1, TILE, 1);
      if (left === TERRAIN.OCEAN) ctx.fillRect(sx, sy, 1, TILE);
      if (right === TERRAIN.OCEAN) ctx.fillRect(sx + TILE - 1, sy, 1, TILE);

      // Organic feathered transitions between desert and adjacent grass, rock or ocean.
      const drawFeatheredEdge = (side, colour, depth, salt) => {
        ctx.fillStyle = colour;
        for (let i = 0; i < TILE; i += 2) {
          const h = hash2(tileX * 13 + i, tileY * 17 + salt, seed ^ 0x51a7e3d9);
          const span = h > 0.72 ? depth : h > 0.35 ? Math.max(1, depth - 2) : h > 0.16 ? 1 : 0;
          if (!span) continue;
          if (side === 0) ctx.fillRect(sx + i, sy, 2, span);
          else if (side === 1) ctx.fillRect(sx + i, sy + TILE - span, 2, span);
          else if (side === 2) ctx.fillRect(sx, sy + i, span, 2);
          else ctx.fillRect(sx + TILE - span, sy + i, span, 2);
        }
      };

      if (type === TERRAIN.DESERT) {
        const sides = [[above, 0], [below, 1], [left, 2], [right, 3]];
        for (const [nb, side] of sides) {
          if (nb === null || nb === TERRAIN.DESERT) continue;
          if (nb === TERRAIN.OCEAN) {
            // Wet golden sandy shoreline softening desert-to-ocean contact
            drawFeatheredEdge(side, "rgba(189, 148, 72, 0.56)", 4, 41 + side);
          } else if (nb === TERRAIN.ROCK) {
            drawFeatheredEdge(side, "rgba(154, 134, 96, 0.52)", 5, 19 + side);
            drawFeatheredEdge(side, "rgba(130, 122, 98, 0.36)", 3, 29 + side);
          } else if (nb === TERRAIN.GRASS) {
            drawFeatheredEdge(side, "rgba(176, 162, 86, 0.5)", 5, 7 + side);
            drawFeatheredEdge(side, "rgba(128, 148, 78, 0.34)", 3, 13 + side);
          }
        }
      } else if (type === TERRAIN.GRASS || type === TERRAIN.ROCK) {
        const sides = [[above, 0], [below, 1], [left, 2], [right, 3]];
        for (const [nb, side] of sides) {
          if (nb !== TERRAIN.DESERT) continue;
          if (type === TERRAIN.GRASS) {
            // Wind-blown sand flecks & dry yellow-green fringe creeping onto meadow edge
            drawFeatheredEdge(side, "rgba(214, 184, 98, 0.48)", 5, 53 + side);
            drawFeatheredEdge(side, "rgba(232, 206, 126, 0.34)", 2, 61 + side);
          } else {
            // Sand-dusted badlands apron softening rock-to-desert transition
            drawFeatheredEdge(side, "rgba(202, 168, 92, 0.46)", 5, 71 + side);
            drawFeatheredEdge(side, "rgba(230, 198, 118, 0.3)", 2, 79 + side);
          }
        }
      }
    },

    neighbour(col, row, cols, rows, types) {
      if (col < 0 || row < 0 || col >= cols || row >= rows) return null;
      return types[row * cols + col];
    },

    drawTree(tileX, tileY, sx, sy, seed) {
      const ctx = this.ctx;
      const h0 = hash2(tileX, tileY, seed ^ 0x1f4a8c6d);
      const h1 = hash2(tileX - 13, tileY + 29, seed ^ 0x6d9b2a41);
      const h2 = hash2(tileX + 7, tileY * 3 + 1, seed ^ 0x2a7f5c13);

      const large = h0 > 0.62;
      const lean = h1 < 0.25 ? -1 : h1 > 0.75 ? 1 : 0;
      const spread = Math.floor(h1 * 3) - 1;
      const cx = sx + Math.floor(TILE / 2) + (large ? 1 : 0);
      const baseY = sy + TILE - 2;
      const topY = baseY - (large ? 28 : 25) + Math.floor(h2 * 2);
      const canopyX = cx + lean;

      // Contact shadow and a couple of roots anchor the tree to the turf.
      ctx.fillStyle = TREE.shadow;
      ctx.beginPath();
      ctx.ellipse(cx, baseY + 1, large ? 9 : 7, 2.5, 0, 0, Math.PI * 2);
      ctx.fill();

      this.pixel(cx - 3, baseY - 2, 2, 2, TREE.trunkDark);
      this.pixel(cx + 2, baseY - 2, 2, 1, TREE.trunkDark);

      // Trunk and a small branch, drawn before the crown.
      this.pixel(cx - 1, topY + 11, 3, baseY - topY - 10, TREE.trunkDark);
      this.pixel(cx, topY + 11, 1, baseY - topY - 11, TREE.trunk);
      this.pixel(cx - 2, topY + 20, 1, 2, TREE.trunkDark);

      // Irregular crown silhouette.
      this.pixel(canopyX - 6, topY + 4, 12, 9, TREE.outline);
      this.pixel(canopyX - 8 + spread, topY + 7, 17, 5, TREE.outline);
      this.pixel(canopyX - 4, topY + 1, 8, 4, TREE.outline);
      this.pixel(canopyX - 2, topY + 13, 5, 3, TREE.outline);
      this.pixel(canopyX + 6, topY + 6, 2, 4, TREE.outline);
      this.pixel(canopyX - 9, topY + 8, 2, 3, TREE.outline);

      // Dark underlayer gives the crown volume.
      this.pixel(canopyX - 5, topY + 5, 10, 7, TREE.dark);
      this.pixel(canopyX - 7 + spread, topY + 8, 15, 3, TREE.dark);
      this.pixel(canopyX - 3, topY + 2, 6, 3, TREE.dark);
      this.pixel(canopyX - 1, topY + 12, 4, 2, TREE.dark);

      // Mid-green leaves.
      this.pixel(canopyX - 4, topY + 5, 7, 5, TREE.mid);
      this.pixel(canopyX - 6 + spread, topY + 8, 12, 2, TREE.mid);
      this.pixel(canopyX - 2, topY + 2, 4, 2, TREE.mid);
      this.pixel(canopyX + 1, topY + 9, 3, 3, TREE.mid);

      // Sunlit leaves and stray silhouette pixels.
      this.pixel(canopyX - 4, topY + 4, 3, 2, TREE.light);
      this.pixel(canopyX + 1, topY + 6, 2, 2, TREE.light);
      this.pixel(canopyX - 6 + spread, topY + 8, 3, 1, TREE.light);
      if (large) this.pixel(canopyX - 1, topY + 10, 2, 1, TREE.light);

      this.pixel(canopyX - 4, topY + 4, 2, 1, TREE.highlight);
      this.pixel(canopyX + 2, topY + 6, 1, 1, TREE.highlight);
      this.pixel(canopyX - 6, topY + 10, 1, 1, TREE.highlight);
      this.pixel(canopyX - 9, topY + 9, 1, 1, TREE.mid);
      this.pixel(canopyX + 8, topY + 8, 1, 1, TREE.mid);
      this.pixel(canopyX + 4, topY + 3, 1, 1, TREE.mid);

      // A grass tuft covers the trunk base and embeds the tree in the turf.
      this.pixel(cx - 5, baseY - 1, 2, 1, "rgba(154, 184, 106, 0.4)");
      this.pixel(cx + 3, baseY - 1, 2, 1, "rgba(154, 184, 106, 0.4)");
    },

    drawBirchTree(tileX, tileY, sx, sy, seed) {
      const ctx = this.ctx;
      const h0 = hash2(tileX, tileY, seed ^ 0x3b7a91c5);
      const h1 = hash2(tileX + 11, tileY - 7, seed ^ 0x62e1849d);
      const cx = sx + 10;
      const baseY = sy + TILE - 2;
      const topY = baseY - (h0 > 0.55 ? 30 : 27);
      const lean = h1 < 0.3 ? -1 : h1 > 0.7 ? 1 : 0;

      ctx.fillStyle = "rgba(18, 34, 18, 0.28)";
      ctx.beginPath();
      ctx.ellipse(cx, baseY + 1, 7, 2.3, 0, 0, Math.PI * 2);
      ctx.fill();

      // Slender white birch trunk with crisp black bark bands
      this.pixel(cx - 2, topY + 12, 4, baseY - topY - 11, "#33302b");
      this.pixel(cx - 1, topY + 12, 2, baseY - topY - 11, "#efeae0");
      this.pixel(cx, topY + 12, 1, baseY - topY - 11, "#faf7f0");
      for (let by = topY + 14; by < baseY - 2; by += 4) {
        const leftSide = ((by + tileX) % 2) === 0;
        this.pixel(leftSide ? cx - 1 : cx, by, 2, 1, "#2f2b25");
      }

      // Airy bright lime-gold canopy
      const kx = cx + lean;
      this.pixel(kx - 5, topY + 2, 10, 11, "#2f4a1d");
      this.pixel(kx - 7, topY + 5, 14, 7, "#2f4a1d");
      this.pixel(kx - 3, topY, 6, 4, "#2f4a1d");
      this.pixel(kx - 4, topY + 3, 8, 9, "#6aa838");
      this.pixel(kx - 6, topY + 6, 12, 5, "#6aa838");
      this.pixel(kx - 2, topY + 1, 4, 3, "#6aa838");
      this.pixel(kx - 4, topY + 3, 6, 5, "#a3db54");
      this.pixel(kx - 5, topY + 6, 4, 3, "#a3db54");
      this.pixel(kx - 2, topY + 2, 3, 2, "#d8f58e");
      this.pixel(kx + 1, topY + 4, 2, 2, "#d8f58e");
    },

    drawPineTree(tileX, tileY, sx, sy, seed) {
      const ctx = this.ctx;
      const h0 = hash2(tileX, tileY, seed ^ 0x5c2b7e19);
      const cx = sx + 10;
      const baseY = sy + TILE - 2;
      const tall = h0 > 0.5 ? 2 : 0;

      ctx.fillStyle = "rgba(10, 22, 18, 0.34)";
      ctx.beginPath();
      ctx.ellipse(cx, baseY + 1, 8, 2.4, 0, 0, Math.PI * 2);
      ctx.fill();

      // Sturdy dark bark trunk
      this.pixel(cx - 2, baseY - 8, 4, 9, "#2d1a0e");
      this.pixel(cx - 1, baseY - 8, 2, 9, "#664024");
      this.pixel(cx, baseY - 7, 1, 7, "#8a5a33");

      // Three crisp layered evergreen needle tiers
      const tiers = [
        [baseY - 6, 9, 9],
        [baseY - 12 - tall, 7, 9],
        [baseY - 18 - tall * 2, 5, 10],
      ];
      for (const [bottom, hw, h] of tiers) {
        ctx.fillStyle = "#122b20";
        ctx.beginPath();
        ctx.moveTo(cx, bottom - h - 1);
        ctx.lineTo(cx - hw - 1, bottom + 1);
        ctx.lineTo(cx + hw + 1, bottom + 1);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = "#23573f";
        ctx.beginPath();
        ctx.moveTo(cx, bottom - h);
        ctx.lineTo(cx - hw, bottom);
        ctx.lineTo(cx + hw, bottom);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = "#3a7f58";
        ctx.beginPath();
        ctx.moveTo(cx, bottom - h);
        ctx.lineTo(cx - hw + 2, bottom - 1);
        ctx.lineTo(cx + 1, bottom - 1);
        ctx.closePath();
        ctx.fill();
      }
      // Tiny pine cones nestled in lower boughs
      this.pixel(cx - 4, baseY - 8, 2, 2, "#8c572b");
      this.pixel(cx + 3, baseY - 14 - tall, 2, 2, "#8c572b");
    },

    drawAppleTree(tileX, tileY, sx, sy, seed) {
      this.drawTree(tileX, tileY, sx, sy, seed);
      const h0 = hash2(tileX, tileY, seed ^ 0x1f4a8c6d);
      const h1 = hash2(tileX - 13, tileY + 29, seed ^ 0x6d9b2a41);
      const h2 = hash2(tileX + 7, tileY * 3 + 1, seed ^ 0x2a7f5c13);
      const large = h0 > 0.62;
      const lean = h1 < 0.25 ? -1 : h1 > 0.75 ? 1 : 0;
      const cx = sx + Math.floor(TILE / 2) + (large ? 1 : 0) + lean;
      const topY = (sy + TILE - 2) - (large ? 28 : 25) + Math.floor(h2 * 2);
      // Juicy glossy red apples hanging across the canopy
      const spots = [[-5, 6], [2, 4], [4, 9], [-1, 10]];
      for (const [ox, oy] of spots) {
        this.pixel(cx + ox, topY + oy, 3, 3, "#541118");
        this.pixel(cx + ox, topY + oy, 2, 2, "#e0343e");
        this.pixel(cx + ox, topY + oy, 1, 1, "#ff999e");
      }
    },

    drawWildMushroom(tileX, tileY, sx, sy, seed) {
      const ctx = this.ctx;
      const h0 = hash2(tileX, tileY, seed ^ 0x71e3b8d5);
      const mx = sx + 6 + Math.floor(h0 * 4);
      const my = sy + 9 + Math.floor(hash2(tileX - 3, tileY + 5, seed ^ 0x29c14a6b) * 3);

      // Soft ground shadow
      ctx.fillStyle = "rgba(18, 32, 16, 0.3)";
      ctx.beginPath();
      ctx.ellipse(mx + 3, my + 7, 6, 2, 0, 0, Math.PI * 2);
      ctx.fill();

      // Main red-capped toadstool
      this.pixel(mx + 1, my + 2, 3, 5, "#4a3829");
      this.pixel(mx + 2, my + 2, 2, 4, "#f0e3cc");
      this.pixel(mx - 2, my, 9, 4, "#4d1218");
      this.pixel(mx - 1, my - 2, 7, 4, "#4d1218");
      this.pixel(mx - 1, my, 7, 3, "#d9303e");
      this.pixel(mx, my - 1, 5, 2, "#ec4854");
      this.pixel(mx, my, 1, 1, "#fff8ed");
      this.pixel(mx + 3, my - 1, 1, 1, "#fff8ed");
      this.pixel(mx + 4, my + 1, 1, 1, "#fff8ed");

      // Companion tiny mushroom
      const sx2 = mx + 6;
      const sy2 = my + 3;
      this.pixel(sx2, sy2 + 1, 2, 3, "#e8d9be");
      this.pixel(sx2 - 1, sy2 - 1, 4, 3, "#4d1218");
      this.pixel(sx2, sy2, 2, 1, "#d9303e");
      this.pixel(sx2, sy2, 1, 1, "#fff8ed");
    },

    drawSilica(x, y) {
      const ctx = this.ctx;
      ctx.fillStyle = "#315f6a"; ctx.fillRect(x + 3, y + 9, 14, 6);
      ctx.fillStyle = "#8cbfc1"; ctx.fillRect(x + 5, y + 7, 4, 6); ctx.fillRect(x + 11, y + 9, 4, 5);
      ctx.fillStyle = "#d2ebe0"; ctx.fillRect(x + 5, y + 7, 2, 3); ctx.fillRect(x + 11, y + 9, 2, 2);
    },

    drawSeagrass(x, y, large, time = 0, tileX = 0, tileY = 0) {
      const ctx = this.ctx;
      const seed = (Math.imul(tileX | 0, 73856093) ^ Math.imul(tileY | 0, 19349663)) >>> 0;
      const phase = (seed % 628) / 100;
      const sway = this.reduceMotion ? 0 : Math.sin(time * 2.1 + phase);
      const sway2 = this.reduceMotion ? 0 : Math.sin(time * 1.7 + phase + 1.4);
      ctx.save();
      ctx.lineCap = "round";
      if (large) {
        // 大型深海巨藻：底层柔光 + 多束宽阔波浪藻带 + 发光气囊
        ctx.fillStyle = "rgba(8, 36, 42, 0.36)";
        ctx.beginPath();
        ctx.ellipse(x + 10, y + 15.5, 8.2, 2.8, 0, 0, Math.PI * 2);
        ctx.fill();
        const strands = [
          { bx: 5.2, h: 12.6, w: 2.5, lean: -2.0 + sway * 1.5, edge: "#0f3d3b", fill: "#227a66", hi: "#52c496" },
          { bx: 14.8, h: 12.2, w: 2.4, lean: 1.9 + sway2 * 1.4, edge: "#0e3838", fill: "#24826d", hi: "#59cca0" },
          { bx: 10.0, h: 14.8, w: 2.8, lean: sway * 1.9, edge: "#0d4039", fill: "#2f9c79", hi: "#79e6b8" },
        ];
        for (const s of strands) {
          const sx0 = x + s.bx;
          const sy0 = y + 17.2;
          const tx = sx0 + s.lean;
          const ty = sy0 - s.h;
          ctx.strokeStyle = s.edge;
          ctx.lineWidth = s.w + 1.4;
          ctx.beginPath();
          ctx.moveTo(sx0, sy0);
          ctx.bezierCurveTo(sx0 - s.lean * 0.45, sy0 - s.h * 0.4, sx0 + s.lean * 0.85, sy0 - s.h * 0.72, tx, ty);
          ctx.stroke();
          ctx.strokeStyle = s.fill;
          ctx.lineWidth = s.w;
          ctx.beginPath();
          ctx.moveTo(sx0, sy0);
          ctx.bezierCurveTo(sx0 - s.lean * 0.45, sy0 - s.h * 0.4, sx0 + s.lean * 0.85, sy0 - s.h * 0.72, tx, ty);
          ctx.stroke();
          ctx.strokeStyle = s.hi;
          ctx.lineWidth = 0.85;
          ctx.beginPath();
          ctx.moveTo(sx0 - 0.3, sy0 - 2.5);
          ctx.quadraticCurveTo(sx0 + s.lean * 0.35, sy0 - s.h * 0.55, tx - 0.2, ty + 1.2);
          ctx.stroke();
          // 浮力气囊点缀
          ctx.fillStyle = "#8af2c8";
          ctx.beginPath();
          ctx.arc(sx0 + s.lean * 0.42, sy0 - s.h * 0.56, 1.05, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        // 中型水草：清爽成簇青碧叶片
        ctx.fillStyle = "rgba(10, 44, 48, 0.30)";
        ctx.beginPath();
        ctx.ellipse(x + 10, y + 15.2, 6.2, 2.2, 0, 0, Math.PI * 2);
        ctx.fill();
        const blades = [
          { bx: 6.5, h: 9.8, w: 2.0, lean: -1.8 + sway * 1.4, edge: "#164f41", fill: "#2e8d68" },
          { bx: 13.5, h: 9.5, w: 2.0, lean: 1.7 + sway2 * 1.3, edge: "#154b3e", fill: "#349a71" },
          { bx: 10.0, h: 12.2, w: 2.2, lean: sway * 1.6, edge: "#145242", fill: "#46ba86" },
        ];
        for (const b of blades) {
          const sx0 = x + b.bx;
          const sy0 = y + 15.8;
          const tx = sx0 + b.lean;
          const ty = sy0 - b.h;
          ctx.strokeStyle = b.edge;
          ctx.lineWidth = b.w + 1.1;
          ctx.beginPath();
          ctx.moveTo(sx0, sy0);
          ctx.quadraticCurveTo(sx0 - b.lean * 0.25, sy0 - b.h * 0.55, tx, ty);
          ctx.stroke();
          ctx.strokeStyle = b.fill;
          ctx.lineWidth = b.w;
          ctx.beginPath();
          ctx.moveTo(sx0, sy0);
          ctx.quadraticCurveTo(sx0 - b.lean * 0.25, sy0 - b.h * 0.55, tx, ty);
          ctx.stroke();
          ctx.fillStyle = "#8cf0ba";
          ctx.fillRect(tx - 0.5, ty + 0.5, 1.1, 1.1);
        }
      }
      ctx.restore();
    },

    drawSeagrassFixtures(objects, camX, camY, time) {
      const B = Wilds.Buildings;
      for (const o of objects) {
        if (!B.isSeagrass(o)) continue;
        const x = Math.round(o.tx * TILE - camX);
        const y = Math.round(o.ty * TILE - camY);
        if (x >= VIEW_W || y >= VIEW_H || x <= -TILE || y <= -TILE) continue;
        this.drawSeagrass(x, y, o.type === "large_seagrass", time, o.tx, o.ty);
      }
    },

    drawCoal(tileX, tileY, sx, sy, seed) {
      const ctx = this.ctx;
      const h0 = hash2(tileX, tileY, seed ^ 0x5b8d1f27);
      const h1 = hash2(tileX + 17, tileY - 9, seed ^ 0x73c4a08b);
      const h2 = hash2(tileX - 5, tileY + 21, seed ^ 0x2e6f94d1);

      const x = sx + 4 + Math.floor(h0 * 5);
      const y = sy + 5 + Math.floor(h1 * 4);

      // A dusty scuff blends the seam into the surrounding stone.
      ctx.fillStyle = COAL.scuff;
      ctx.fillRect(x - 2, y + 2, 12, 6);
      ctx.fillRect(x + 1, y - 1, 6, 1);

      // Dark angular chunks.
      ctx.fillStyle = COAL.outline;
      ctx.fillRect(x - 1, y + 1, 6, 5);
      ctx.fillRect(x + 4, y + 3, 5, 4);
      ctx.fillRect(x, y + 5, 4, 3);
      ctx.fillRect(x + 6, y + 1, 3, 3);

      ctx.fillStyle = COAL.dark;
      ctx.fillRect(x, y + 2, 4, 3);
      ctx.fillRect(x + 5, y + 4, 3, 2);
      ctx.fillRect(x + 1, y + 6, 2, 1);
      ctx.fillRect(x + 7, y + 2, 1, 1);

      ctx.fillStyle = COAL.mid;
      ctx.fillRect(x, y + 2, 2, 1);
      ctx.fillRect(x + 5, y + 4, 1, 1);
      ctx.fillRect(x + 7, y + 2, 1, 1);

      // A couple of hard, pale facets read as coal under the ground light.
      ctx.fillStyle = COAL.light;
      ctx.fillRect(x + 1, y + 2, 1, 1);
      ctx.fillRect(x + 8, y + 4, 1, 1);

      if (h2 > 0.45) {
        ctx.fillStyle = COAL.glint;
        ctx.fillRect(x + 2, y + 3, 1, 1);
      }

      // Hairline cracks lead away from the seam.
      ctx.fillStyle = "rgba(29, 31, 28, 0.45)";
      ctx.fillRect(x - 2, y + 3, 2, 1);
      ctx.fillRect(x + 9, y + 6, 2, 1);
      ctx.fillRect(x + 3, y + 8, 3, 1);

      // A barely visible stone lip covers the cluster edge.
      ctx.fillStyle = "rgba(122, 119, 104, 0.32)";
      ctx.fillRect(x + 4, y + 2, 1, 1);
      ctx.fillRect(x - 1, y + 6, 1, 1);
    },

    drawDugMark(type, sx, sy, tileX, tileY, seed) {
      const ctx = this.ctx;
      const h = hash2(tileX, tileY, seed ^ 0x4d8b2a67);
      const wobble = Math.floor(h * 3) - 1;

      if (type === TERRAIN.DESERT) {
        if (this.world?.isDesertRockAt?.(tileX, tileY)) {
          // Chiseled sandstone scar with warm chipped rubble
          ctx.fillStyle = "rgba(69, 46, 14, 0.48)";
          ctx.fillRect(sx + 5 + wobble, sy + 8, 10, 4);
          ctx.fillStyle = "rgba(214, 166, 78, 0.42)";
          ctx.fillRect(sx + 6 + wobble, sy + 7, 5, 1);
          ctx.fillRect(sx + 13, sy + 9, 2, 1);
          ctx.fillStyle = "rgba(48, 31, 9, 0.48)";
          ctx.fillRect(sx + 8 + wobble, sy + 9, 2, 3);
          ctx.fillRect(sx + 10 + wobble, sy + 11, 3, 1);
        } else {
          ctx.fillStyle = "rgba(138, 102, 34, 0.56)";
          ctx.fillRect(sx + 5 + wobble, sy + 7, 10, 5);
          ctx.fillStyle = "rgba(247, 218, 134, 0.45)";
          ctx.fillRect(sx + 6 + wobble, sy + 6, 6, 1);
          ctx.fillStyle = "rgba(96, 68, 20, 0.36)";
          ctx.fillRect(sx + 7 + wobble, sy + 9, 6, 2);
        }
      } else if (type === TERRAIN.GRASS) {
        // A small exposed patch of soil rather than a missing tile.
        ctx.fillStyle = "rgba(62, 44, 28, 0.62)";
        ctx.fillRect(sx + 6 + wobble, sy + 8, 8, 5);
        ctx.fillStyle = "rgba(94, 68, 42, 0.55)";
        ctx.fillRect(sx + 7 + wobble, sy + 7, 4, 1);
        ctx.fillRect(sx + 10 + wobble, sy + 11, 3, 1);
        ctx.fillStyle = "rgba(42, 31, 21, 0.4)";
        ctx.fillRect(sx + 6 + wobble, sy + 7, 1, 1);
        ctx.fillRect(sx + 13 + wobble, sy + 10, 1, 1);
      } else {
        // A shallow pick scar and loose chips in the stone.
        ctx.fillStyle = "rgba(35, 38, 33, 0.34)";
        ctx.fillRect(sx + 5 + wobble, sy + 8, 10, 4);
        ctx.fillStyle = "rgba(132, 127, 111, 0.34)";
        ctx.fillRect(sx + 7 + wobble, sy + 7, 4, 1);
        ctx.fillRect(sx + 13, sy + 9, 2, 1);
        ctx.fillStyle = "rgba(21, 23, 20, 0.42)";
        ctx.fillRect(sx + 8 + wobble, sy + 9, 1, 3);
        ctx.fillRect(sx + 9 + wobble, sy + 11, 3, 1);
      }
    },

    drawDrops(drops, camX, camY, time) {
      const ctx = this.ctx;
      const halos = {
        ancient_gem: "rgba(161, 71, 255, 0.42)",
        revival_armor: "rgba(218, 178, 102, 0.24)",
        coal: "rgba(77, 130, 136, 0.22)",
        wood: "rgba(182, 118, 52, 0.24)",
        dirt: "rgba(146, 97, 50, 0.24)",
        rock: "rgba(150, 151, 137, 0.2)",
        workbench: "rgba(184, 128, 66, 0.25)",
        torch: "rgba(238, 145, 62, 0.3)",
        stele: "rgba(158, 160, 144, 0.24)",
        respawn_stele: "rgba(95, 191, 160, 0.3)",
        wool: "rgba(225, 223, 211, 0.24)",
        raw_mutton: "rgba(190, 92, 76, 0.28)",
        algorithm_chicken_leg: "rgba(217, 180, 105, 0.28)",
        zombie_elbow: "rgba(112, 138, 82, 0.28)",
        silk: "rgba(199, 191, 218, 0.24)",
        comfortable_bed: "rgba(196, 76, 67, 0.24)",
        wood_bow: "rgba(173, 132, 72, 0.26)",
        fine_sand: "rgba(238, 200, 96, 0.28)",
        desert_stone: "rgba(234, 185, 79, 0.28)",
        cactus: "rgba(92, 186, 98, 0.26)",
        cactus_juice: "rgba(98, 218, 117, 0.3)",
        scorpion_stinger: "rgba(142, 245, 98, 0.28)",
        camel_hump: "rgba(220, 174, 96, 0.28)",
        desert_core_fragment: "rgba(255, 204, 72, 0.36)",
        desert_core: "rgba(255, 224, 102, 0.44)",
        mount_saddle: "rgba(194, 132, 68, 0.28)",
        charge_hammer: "rgba(255, 206, 76, 0.38)",
        scorpion_venom_gun: "rgba(103, 242, 86, 0.32)",
        snake_heart: "rgba(222, 68, 74, 0.34)",
        turtle_shell: "rgba(86, 178, 118, 0.3)",
        turtle_head: "rgba(102, 186, 110, 0.28)",
        cooked_turtle_head: "rgba(196, 128, 66, 0.28)",
        weather_forecaster: "rgba(86, 198, 242, 0.34)",
        oxygen_pack: "rgba(99, 226, 255, 0.36)",
        birch_sapling: "rgba(166, 224, 96, 0.3)",
        pinecone: "rgba(194, 134, 72, 0.28)",
        apple: "rgba(235, 76, 86, 0.32)",
        wild_mushroom: "rgba(230, 72, 86, 0.34)",
        roasted_mushroom: "rgba(218, 146, 68, 0.3)",
        cactus_fruit: "rgba(232, 82, 144, 0.34)",
        date_fruit: "rgba(222, 136, 56, 0.32)",
        aloe_leaf: "rgba(102, 224, 146, 0.32)",
        aloe_seed: "rgba(128, 214, 114, 0.3)",
        pufferfish_meat: "rgba(232, 206, 152, 0.28)",
        cooked_pufferfish_meat: "rgba(230, 152, 68, 0.32)",
        rich_fish_fillet: "rgba(238, 128, 136, 0.3)",
        cooked_rich_fish_fillet: "rgba(235, 168, 72, 0.34)",
        swordfish_tail: "rgba(116, 202, 240, 0.36)",
        manta_wing: "rgba(106, 166, 208, 0.28)",
        cooked_manta_wing: "rgba(220, 148, 68, 0.3)",
        jellyfish_gel: "rgba(126, 224, 255, 0.38)",
        luminous_sac: "rgba(255, 226, 102, 0.42)",
        floor_lantern: "rgba(255, 218, 96, 0.38)",
        crab_claw: "rgba(226, 86, 68, 0.3)",
        cooked_crab_claw: "rgba(240, 126, 68, 0.32)",
        medium_seagrass: "rgba(68, 198, 138, 0.3)",
        large_seagrass: "rgba(48, 178, 136, 0.34)",
      };

      for (let i = 0; i < drops.length; i += 1) {
        const drop = drops[i];
        const wx = Number.isFinite(drop.x) ? drop.x : (drop.tx + 0.5) * TILE;
        const wy = Number.isFinite(drop.y) ? drop.y : (drop.ty + 0.5) * TILE;
        const pull = drop.attracting ? Math.max(0, Math.min(1, drop.pullProgress || 0)) : 0;
        const baseOffsetX = drop.id % 2 === 0 ? 8 : -8;
        const sx = Math.round(wx - camX + baseOffsetX * (1 - pull));
        const sy = Math.round(wy - camY + 7 * (1 - pull) - pull * 4);
        if (sx < -12 || sy < -12 || sx > VIEW_W + 12 || sy > VIEW_H + 12) continue;

        const bob = Math.sin(time * 3.2 + drop.id * 1.7) * (1 - pull * 0.6);

        ctx.fillStyle = halos[drop.itemId] || "rgba(236, 208, 139, 0.18)";
        ctx.beginPath();
        ctx.ellipse(sx, sy + 3, 9, 4.5, 0, 0, Math.PI * 2);
        ctx.fill();

        if (pull < 0.99) {
          ctx.fillStyle = "rgba(7, 16, 10, " + (0.35 * (1 - pull)).toFixed(3) + ")";
          ctx.beginPath();
          ctx.ellipse(sx, sy + 5, 5, 1.6, 0, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = drop.itemId === "ancient_gem" ? "#e7c6ff" : "rgba(236, 208, 139, 0.9)";
        ctx.fillRect(sx - 6, sy - 10 + bob, 2, 2);

        ctx.save();
        ctx.translate(sx, sy + bob);
        if (drop.itemId === "ancient_gem") {
          ctx.shadowColor = "#a646ff";
          ctx.shadowBlur = 5 + bob;
        } else if (drop.itemId === "desert_core" || drop.itemId === "charge_hammer") {
          ctx.shadowColor = "#ffba33";
          ctx.shadowBlur = 6 + bob;
        } else if (drop.itemId === "scorpion_venom_gun") {
          ctx.shadowColor = "#67f256";
          ctx.shadowBlur = 5 + bob;
        }
        const scale = 2 * (1 - pull * 0.25);
        ctx.scale(scale, scale);
        this.drawDropIcon(drop.itemId, 0, 0);
        ctx.restore();
      }
    },

    drawEquipmentDropIcon(definition, x, y) {
      const ctx = this.ctx;
      const stone = String(definition.id).startsWith("stone_");
      const head = stone ? "#94968a" : "#c18a4c";
      const light = stone ? "#cbc9b6" : "#e4b471";
      const dark = stone ? "#5f6259" : "#87602f";
      const edge = "#29251c";
      const handle = "#764c2b";
      const handleEdge = "#2c1b10";

      if (definition.weaponType === "bow") {
        ctx.fillStyle = "#2b1b10";
        ctx.fillRect(x - 5, y - 6, 2, 2);
        ctx.fillRect(x - 6, y - 4, 2, 2);
        ctx.fillRect(x - 6, y - 2, 2, 6);
        ctx.fillRect(x - 5, y + 4, 2, 2);
        ctx.fillStyle = "#8a5a31";
        ctx.fillRect(x - 4, y - 5, 1, 2);
        ctx.fillRect(x - 5, y - 3, 1, 6);
        ctx.fillRect(x - 4, y + 3, 1, 2);
        ctx.fillStyle = "#ddd6bd";
        ctx.fillRect(x - 4, y - 4, 1, 1);
        ctx.fillRect(x - 3, y - 2, 1, 1);
        ctx.fillRect(x - 2, y, 1, 1);
        ctx.fillRect(x - 3, y + 2, 1, 1);
        ctx.fillRect(x - 4, y + 3, 1, 1);
        ctx.fillStyle = "#d8ccb0";
        ctx.fillRect(x - 1, y - 1, 7, 1);
        ctx.fillRect(x + 5, y - 2, 1, 3);
      } else if (definition.id === "creation_scroll") {
        ctx.fillStyle = "#d7bc7b"; ctx.fillRect(x - 5, y - 3, 10, 7);
        ctx.fillStyle = "#efe0b6"; ctx.fillRect(x - 4, y - 2, 8, 5);
        ctx.fillStyle = "#8d6235"; ctx.fillRect(x - 5, y - 4, 10, 2);
        ctx.fillRect(x - 5, y + 4, 10, 1);
      } else if (definition.toolType === "axe") {
        ctx.fillStyle = handleEdge;
        ctx.fillRect(x - 3, y + 3, 3, 2);
        ctx.fillRect(x - 1, y + 1, 3, 2);
        ctx.fillRect(x + 1, y - 1, 3, 2);
        ctx.fillStyle = handle;
        ctx.fillRect(x - 2, y + 3, 1, 1);
        ctx.fillRect(x, y + 1, 1, 1);
        ctx.fillRect(x + 2, y - 1, 1, 1);
        ctx.fillStyle = edge;
        ctx.fillRect(x - 1, y - 5, 7, 3);
        ctx.fillRect(x + 4, y - 3, 2, 4);
        ctx.fillStyle = head;
        ctx.fillRect(x, y - 4, 5, 2);
        ctx.fillRect(x + 4, y - 2, 1, 2);
        ctx.fillStyle = light;
        ctx.fillRect(x, y - 4, 3, 1);
        ctx.fillStyle = dark;
        ctx.fillRect(x + 3, y - 2, 2, 1);
      } else if (definition.id === "enderman_portal") {
        this.drawPortalDisc(x, y, 6, 0, false);
      } else if (definition.id === "lucian_holy_gun") {
        ctx.fillStyle = "#26384e"; ctx.fillRect(x - 6, y - 5, 12, 4); ctx.fillRect(x - 2, y - 1, 4, 7);
        ctx.fillStyle = "#bed6e3"; ctx.fillRect(x - 6, y - 5, 12, 2); ctx.fillRect(x - 1, y, 2, 5);
        ctx.fillStyle = "#5bd3ff"; ctx.fillRect(x + 4, y - 4, 3, 2);
      } else if (definition.toolType === "hoe") {
        ctx.strokeStyle = handleEdge; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x - 4, y + 6); ctx.lineTo(x + 1, y - 6); ctx.stroke();
        ctx.strokeStyle = handle; ctx.lineWidth = 1; ctx.stroke();
        ctx.fillStyle = edge; ctx.beginPath(); ctx.moveTo(x, y - 6); ctx.lineTo(x + 6, y - 3); ctx.lineTo(x + 5, y + 2); ctx.lineTo(x + 1, y); ctx.closePath(); ctx.fill();
        ctx.fillStyle = head; ctx.beginPath(); ctx.moveTo(x + 1, y - 5); ctx.lineTo(x + 5, y - 3); ctx.lineTo(x + 4, y); ctx.lineTo(x + 2, y - 1); ctx.closePath(); ctx.fill();
        ctx.fillStyle = light; ctx.fillRect(x + 2, y - 4, 2, 1);
      } else if (definition.toolType === "pickaxe") {
        ctx.fillStyle = handleEdge;
        ctx.fillRect(x - 1, y - 2, 3, 8);
        ctx.fillStyle = handle;
        ctx.fillRect(x, y - 1, 1, 6);
        ctx.fillStyle = edge;
        ctx.fillRect(x - 6, y - 6, 12, 2);
        ctx.fillRect(x - 5, y - 4, 3, 2);
        ctx.fillRect(x + 2, y - 4, 3, 2);
        ctx.fillStyle = head;
        ctx.fillRect(x - 5, y - 5, 10, 1);
        ctx.fillStyle = light;
        ctx.fillRect(x - 5, y - 5, 3, 1);
        ctx.fillRect(x + 2, y - 5, 3, 1);
      } else if (definition.toolType === "shovel") {
        ctx.fillStyle = handleEdge;
        ctx.fillRect(x - 1, y - 7, 3, 8);
        ctx.fillStyle = handle;
        ctx.fillRect(x, y - 6, 1, 7);
        ctx.fillStyle = edge;
        ctx.fillRect(x - 4, y, 8, 5);
        ctx.fillRect(x - 3, y + 5, 6, 2);
        ctx.fillStyle = head;
        ctx.fillRect(x - 3, y + 1, 6, 4);
        ctx.fillStyle = light;
        ctx.fillRect(x - 3, y + 1, 6, 1);
        ctx.fillStyle = dark;
        ctx.fillRect(x, y + 5, 3, 1);
      } else if (definition.toolType === "sword") {
        ctx.fillStyle = edge;
        ctx.fillRect(x - 1, y - 8, 3, 9);
        ctx.fillRect(x - 5, y, 10, 2);
        ctx.fillRect(x - 1, y + 2, 3, 4);
        ctx.fillStyle = light;
        ctx.fillRect(x, y - 7, 1, 7);
        ctx.fillStyle = head;
        ctx.fillRect(x - 1, y - 7, 1, 7);
        ctx.fillRect(x - 4, y, 8, 1);
        ctx.fillStyle = handle;
        ctx.fillRect(x, y + 2, 1, 3);
        ctx.fillStyle = dark;
        ctx.fillRect(x - 1, y + 5, 3, 1);
      }
    },

    drawDropIcon(itemId, x, y) {
      const ctx = this.ctx;
      const definition = globalThis.Wilds && Wilds.ITEMS ? Wilds.ITEMS[itemId] : null;

      if (definition?.caveIcon || ["sapling", "wheat_seed", "rice_seed", "wheat", "rice", "wood_bowl", "bread", "raw_rice", "cooked_rice"].includes(itemId)) {
        if (typeof Image !== "function") return;
        this.farmIconImages ||= new Map();
        if (!this.farmIconImages.has(itemId)) {
          const icon = new Image();
          icon.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(definition.icon.replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" '));
          this.farmIconImages.set(itemId, icon);
        }
        const icon = this.farmIconImages.get(itemId);
        if (icon.complete && icon.naturalWidth) ctx.drawImage(icon, x - 7, y - 7, 14, 14);
        return;
      }

      if (definition && definition.kind === "equipment") {
        this.drawEquipmentDropIcon(definition, x, y);
      } else if (["wall", "wood_floor", "roof", "wood_door", "wood_fence", "fence_gate"].includes(itemId)) {
        ctx.save(); ctx.translate(x - 5, y - 2); ctx.scale(0.5, 0.5);
        if (itemId === "wood_floor") this.drawFloors([{ type: itemId, tx: 0, ty: 0 }], 0, 0);
        else if (itemId === "roof") this.drawRoofModel(0, -5);
        else this.drawBuilding({ type: itemId, tx: 0, ty: 0 }, 0, 0);
        ctx.restore();
      } else if (itemId === "blg_gift_box") {
        ctx.fillStyle = "#129ba9"; ctx.fillRect(x - 5, y - 3, 10, 8);
        ctx.fillStyle = "#10c3cf"; ctx.fillRect(x - 6, y - 5, 12, 3);
        ctx.fillStyle = "#ed4e7a"; ctx.fillRect(x - 1, y - 5, 2, 10);
      } else if (itemId === "enderman_portal_fragment") {
        ctx.fillStyle = "#10182f"; ctx.beginPath(); ctx.moveTo(x - 4, y - 5); ctx.lineTo(x + 3, y - 6); ctx.lineTo(x + 5, y); ctx.lineTo(x, y + 6); ctx.lineTo(x - 5, y + 2); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = "#5eacff"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x - 3, y - 4); ctx.lineTo(x, y - 1); ctx.lineTo(x - 2, y + 3); ctx.moveTo(x + 2, y - 3); ctx.lineTo(x + 3, y); ctx.lineTo(x, y + 4); ctx.stroke();
      } else if (itemId === "deep_sea_gills") {
        ctx.fillStyle = "#703e55"; ctx.fillRect(x - 3, y - 5, 6, 10); ctx.fillRect(x - 5, y - 2, 10, 5);
        ctx.fillStyle = "#ce8390"; ctx.fillRect(x - 2, y - 4, 4, 8); ctx.fillRect(x - 4, y - 1, 8, 3);
        ctx.fillStyle = "#793f59"; for (const row of [-2, 0, 2]) ctx.fillRect(x - 2, y + row, 5, 1);
        ctx.fillStyle = "#efd0be"; ctx.fillRect(x - 3, y - 3, 1, 5);
      } else if (["raw_fish", "cooked_fish"].includes(itemId)) {
        ctx.fillStyle = itemId === "raw_fish" ? "#8ac8cc" : itemId === "cooked_fish" ? "#c58c50" : "#ad6573";
        ctx.fillRect(x - 4, y - 2, 8, 5); ctx.fillRect(x - 6, y - 3, 2, 7); ctx.fillStyle = "#243c43"; ctx.fillRect(x + 2, y - 1, 1, 1);
      } else if (["fine_sand", "silica", "glass", "glass_bottle", "water_bottle", "driftwood"].includes(itemId)) {
        if (itemId === "driftwood") { ctx.save(); ctx.translate(x - 6, y - 6); ctx.scale(0.6, 0.6); this.drawFloors([{ type: "driftwood", tx: 0, ty: 0 }], 0, 0); ctx.restore(); }
        else { ctx.fillStyle = ({ fine_sand: "#dbc48f", silica: "#b4e2df", glass: "#a0e2dc", glass_bottle: "#c2efdf", water_bottle: "#57b9dc" })[itemId]; ctx.fillRect(x - 3, y - 3, 7, 7); ctx.fillStyle = "#efffe8"; ctx.fillRect(x - 2, y - 2, 1, 3); }
      } else if (itemId === "raw_pork" || itemId === "cooked_pork") {
        ctx.fillStyle = itemId === "raw_pork" ? "#d68489" : "#a65e38";
        ctx.fillRect(x - 4, y - 3, 9, 7);
        ctx.fillStyle = itemId === "raw_pork" ? "#f4c4b9" : "#d69b60";
        ctx.fillRect(x - 3, y - 2, 6, 2); ctx.fillRect(x - 3, y, 2, 3);
      } else if (itemId === "cow_leather") {
        ctx.fillStyle = "#6e4226"; ctx.fillRect(x - 5, y - 4, 10, 8);
        ctx.fillStyle = "#9d623b"; ctx.fillRect(x - 4, y - 3, 8, 6);
        ctx.fillStyle = "#c08355"; ctx.fillRect(x - 2, y - 2, 4, 3);
      } else if (itemId === "raw_beef" || itemId === "cooked_beef") {
        ctx.fillStyle = itemId === "raw_beef" ? "#a33339" : "#6d3a24";
        ctx.fillRect(x - 5, y - 3, 10, 6);
        ctx.fillStyle = itemId === "raw_beef" ? "#f7e6de" : "#381d13";
        ctx.fillRect(x - 3, y - 1, 3, 1); ctx.fillRect(x + 1, y + 1, 2, 1);
      } else if (itemId === "lollipop") {
        ctx.fillStyle = "#e0e5e4"; ctx.fillRect(x, y + 1, 1, 5);
        ctx.fillStyle = "#ff6aa8"; ctx.fillRect(x - 3, y - 5, 7, 6);
        ctx.fillStyle = "#ffdf65"; ctx.fillRect(x - 2, y - 4, 4, 4);
        ctx.fillStyle = "#62d9ff"; ctx.fillRect(x - 1, y - 3, 2, 2);
      } else if (itemId === "animal_manure") {
        ctx.fillStyle = "#725039";
        ctx.fillRect(x - 5, y + 1, 10, 3); ctx.fillRect(x - 3, y - 2, 6, 3); ctx.fillRect(x - 1, y - 4, 3, 2);
        ctx.fillStyle = "#a07b4a"; ctx.fillRect(x - 3, y + 1, 4, 1);
      } else if (itemId === "spider_leg") {
        ctx.fillStyle = "#51444f";
        ctx.fillRect(x - 5, y - 4, 3, 3); ctx.fillRect(x - 3, y - 2, 5, 2); ctx.fillRect(x + 1, y, 2, 5);
        ctx.fillStyle = "#94727f"; ctx.fillRect(x - 4, y - 4, 1, 2);
      } else if (itemId === "wool") {
        ctx.fillStyle = "#d7d5ca"; ctx.fillRect(x - 4, y - 3, 8, 6);
        ctx.fillStyle = "#f0eee3"; ctx.fillRect(x - 3, y - 4, 6, 2);
        ctx.fillStyle = "#aaa89f"; ctx.fillRect(x - 3, y + 2, 6, 1);
      } else if (itemId === "raw_mutton") {
        ctx.fillStyle = "#a65b4d"; ctx.fillRect(x - 4, y - 2, 8, 5);
        ctx.fillStyle = "#c77863"; ctx.fillRect(x - 3, y - 3, 6, 2);
        ctx.fillStyle = "#e7ddc8"; ctx.fillRect(x - 5, y, 2, 3);
        ctx.fillStyle = "#e0a28d"; ctx.fillRect(x, y - 1, 2, 1);
      } else if (itemId === "algorithm_chicken_leg") {
        ctx.fillStyle = "#d7b26a"; ctx.fillRect(x - 4, y - 2, 6, 5);
        ctx.fillStyle = "#efd393"; ctx.fillRect(x - 3, y - 3, 4, 2);
        ctx.fillStyle = "#d8d5c7"; ctx.fillRect(x + 2, y + 1, 3, 2);
        ctx.fillStyle = "#eeeadd"; ctx.fillRect(x + 4, y + 3, 1, 2);
      } else if (itemId === "zombie_elbow") {
        ctx.fillStyle = "#687b4f"; ctx.fillRect(x - 4, y - 2, 7, 5);
        ctx.fillStyle = "#829665"; ctx.fillRect(x - 3, y - 3, 5, 2);
        ctx.fillStyle = "#d9d1bd"; ctx.fillRect(x + 3, y + 1, 2, 2);
      } else if (itemId === "silk") {
        ctx.fillStyle = "#d7d2e0"; ctx.fillRect(x - 4, y - 4, 8, 8);
        ctx.fillStyle = "#eee9f4"; ctx.fillRect(x - 3, y - 3, 6, 6);
        ctx.fillStyle = "#b7aec9"; ctx.fillRect(x - 1, y - 2, 1, 4);
      } else if (itemId === "comfortable_bed") {
        ctx.fillStyle = "#3b2718"; ctx.fillRect(x - 5, y - 1, 10, 4);
        ctx.fillStyle = "#e4e0d0"; ctx.fillRect(x - 4, y - 2, 8, 2);
        ctx.fillStyle = "#b5483d"; ctx.fillRect(x - 4, y, 8, 3);
        ctx.fillStyle = "#f2eee0"; ctx.fillRect(x - 4, y - 4, 3, 2);
      } else if (itemId === "storage_chest") {
        ctx.fillStyle = "#6b4629"; ctx.fillRect(x - 5, y - 3, 10, 7);
        ctx.fillStyle = "#8b6037"; ctx.fillRect(x - 5, y - 4, 10, 2);
        ctx.fillStyle = "#c9a25b"; ctx.fillRect(x - 1, y - 4, 2, 8);
      } else if (itemId === "furnace") {
        ctx.fillStyle = "#6e6c61"; ctx.fillRect(x - 5, y - 4, 10, 9);
        ctx.fillStyle = "#2b241d"; ctx.fillRect(x - 3, y, 6, 4);
        ctx.fillStyle = "#e28745"; ctx.fillRect(x - 2, y + 1, 4, 2);
      } else if (itemId === "cooked_mutton") {
        ctx.fillStyle = "#8f4e35"; ctx.fillRect(x - 4, y - 2, 8, 5);
        ctx.fillStyle = "#f0e4c8"; ctx.fillRect(x - 5, y, 2, 3);
      } else if (itemId === "cooked_algorithm_chicken_leg") {
        ctx.fillStyle = "#b87b3d"; ctx.fillRect(x - 4, y - 2, 6, 5);
        ctx.fillStyle = "#e4e0d1"; ctx.fillRect(x + 2, y + 1, 3, 2);
      } else if (itemId === "strange_waste") {
        ctx.fillStyle = "#6a6745"; ctx.fillRect(x - 4, y - 2, 8, 5);
        ctx.fillStyle = "#8a855e"; ctx.fillRect(x - 2, y - 1, 2, 1);
      } else if (itemId === "workbench") {
        ctx.fillStyle = "#2b1c0f";
        ctx.fillRect(x - 6, y - 3, 12, 5);
        ctx.fillRect(x - 5, y + 2, 2, 4);
        ctx.fillRect(x + 3, y + 2, 2, 4);
        ctx.fillStyle = "#9c6a3c";
        ctx.fillRect(x - 5, y - 2, 10, 2);
        ctx.fillStyle = "#c6935a";
        ctx.fillRect(x - 5, y - 3, 10, 1);
        ctx.fillStyle = "#d0cdb9";
        ctx.fillRect(x + 1, y - 5, 4, 2);
        ctx.fillStyle = "#f0ebd2";
        ctx.fillRect(x + 2, y - 5, 2, 1);
      } else if (itemId === "torch") {
        ctx.fillStyle = "#2b1a0e";
        ctx.fillRect(x - 1, y - 1, 3, 6);
        ctx.fillStyle = "#7a4d2d";
        ctx.fillRect(x, y - 1, 1, 5);
        ctx.fillStyle = "#d65c24";
        ctx.fillRect(x - 3, y - 5, 6, 3);
        ctx.fillStyle = "#f0a33b";
        ctx.fillRect(x - 2, y - 7, 4, 4);
        ctx.fillStyle = "#ffe18b";
        ctx.fillRect(x - 1, y - 8, 2, 3);
      } else if (itemId === "stele") {
        ctx.fillStyle = "#242722";
        ctx.fillRect(x - 5, y - 5, 10, 10);
        ctx.fillStyle = "#73766a";
        ctx.fillRect(x - 4, y - 4, 8, 8);
        ctx.fillStyle = "#8f9183";
        ctx.fillRect(x - 3, y - 4, 6, 7);
        ctx.fillStyle = "#c0bea8";
        ctx.fillRect(x - 3, y - 3, 6, 1);
        ctx.fillStyle = "#4e5148";
        ctx.fillRect(x - 2, y - 1, 4, 1);
        ctx.fillRect(x - 1, y + 1, 3, 1);
        ctx.fillStyle = "#4c4f45";
        ctx.fillRect(x - 5, y + 5, 10, 2);
      } else if (itemId === "respawn_stele") {
        ctx.fillStyle = "#232821";
        ctx.fillRect(x - 4, y - 5, 8, 11);
        ctx.fillRect(x - 5, y + 5, 10, 2);
        ctx.fillStyle = "#7a8272";
        ctx.fillRect(x - 3, y - 4, 6, 9);
        ctx.fillStyle = "#a8b09c";
        ctx.fillRect(x - 3, y - 4, 1, 9);
        ctx.fillStyle = "#2e776a";
        ctx.fillRect(x - 1, y - 2, 3, 5);
        ctx.fillStyle = "#7ad0b1";
        ctx.fillRect(x, y - 3, 1, 5);
        ctx.fillStyle = "#5f6255";
        ctx.fillRect(x - 4, y + 5, 8, 1);
      } else if (itemId === "wood") {
        ctx.fillStyle = "#24160d";
        ctx.fillRect(x - 5, y - 3, 10, 4);
        ctx.fillRect(x - 4, y + 1, 9, 4);
        ctx.fillStyle = "#794724";
        ctx.fillRect(x - 4, y - 2, 8, 2);
        ctx.fillRect(x - 3, y + 2, 7, 2);
        ctx.fillStyle = "#aa6d36";
        ctx.fillRect(x - 4, y - 2, 6, 1);
        ctx.fillRect(x - 3, y + 2, 5, 1);
        ctx.fillStyle = "#e1a75c";
        ctx.fillRect(x + 3, y - 2, 2, 2);
        ctx.fillRect(x + 2, y + 2, 2, 2);
        ctx.fillStyle = "#8b5629";
        ctx.fillRect(x + 4, y - 1, 1, 1);
        ctx.fillRect(x + 3, y + 3, 1, 1);
      } else if (itemId === "coal") {
        ctx.fillStyle = "#050a0b";
        ctx.fillRect(x - 5, y - 1, 5, 5);
        ctx.fillRect(x - 1, y - 3, 4, 4);
        ctx.fillRect(x + 2, y, 4, 4);
        ctx.fillStyle = "#172326";
        ctx.fillRect(x - 4, y, 3, 3);
        ctx.fillRect(x, y - 2, 2, 2);
        ctx.fillRect(x + 3, y + 1, 2, 2);
        ctx.fillStyle = "#4d7075";
        ctx.fillRect(x - 3, y, 1, 1);
        ctx.fillRect(x, y - 2, 1, 1);
        ctx.fillRect(x + 3, y + 1, 1, 1);
        ctx.fillStyle = "#a6c6c3";
        ctx.fillRect(x + 1, y - 1, 1, 1);
      } else if (itemId === "dirt") {
        ctx.fillStyle = "#291a0e";
        ctx.fillRect(x - 4, y - 2, 9, 5);
        ctx.fillRect(x - 2, y - 3, 6, 1);
        ctx.fillStyle = "#704a27";
        ctx.fillRect(x - 3, y - 1, 7, 3);
        ctx.fillRect(x - 1, y - 2, 4, 1);
        ctx.fillStyle = "#966439";
        ctx.fillRect(x - 2, y - 1, 4, 1);
        ctx.fillStyle = "#bb844d";
        ctx.fillRect(x, y - 2, 1, 1);
        ctx.fillStyle = "#5d963f";
        ctx.fillRect(x, y - 6, 1, 3);
        ctx.fillRect(x - 1, y - 5, 1, 1);
        ctx.fillStyle = "#8fc063";
        ctx.fillRect(x + 1, y - 5, 1, 1);
      } else if (itemId === "fine_sand") {
        ctx.fillStyle = "#8a621c";
        ctx.fillRect(x - 5, y - 2, 10, 5);
        ctx.fillRect(x - 3, y - 3, 6, 1);
        ctx.fillStyle = "#deb354";
        ctx.fillRect(x - 4, y - 1, 8, 3);
        ctx.fillRect(x - 2, y - 2, 5, 1);
        ctx.fillStyle = "#fae08b";
        ctx.fillRect(x - 3, y - 1, 4, 1);
        ctx.fillRect(x + 1, y + 1, 2, 1);
      } else if (itemId === "snake_heart") {
        ctx.fillStyle = "#451018";
        ctx.fillRect(x - 3, y - 3, 6, 5);
        ctx.fillRect(x - 2, y + 2, 4, 2);
        ctx.fillStyle = "#c42b37";
        ctx.fillRect(x - 2, y - 2, 4, 4);
        ctx.fillStyle = "#8ef768";
        ctx.fillRect(x - 1, y - 1, 2, 2);
      } else if (itemId === "turtle_shell") {
        ctx.fillStyle = "#1e3828";
        ctx.fillRect(x - 4, y - 2, 8, 5);
        ctx.fillStyle = "#3f7d52";
        ctx.fillRect(x - 3, y - 1, 6, 3);
        ctx.fillStyle = "#95d993";
        ctx.fillRect(x - 1, y - 1, 2, 1);
      } else if (itemId === "turtle_head" || itemId === "cooked_turtle_head") {
        ctx.fillStyle = itemId === "cooked_turtle_head" ? "#381d0e" : "#1e3324";
        ctx.fillRect(x - 3, y - 2, 6, 4);
        ctx.fillStyle = itemId === "cooked_turtle_head" ? "#a35b2a" : "#4b8759";
        ctx.fillRect(x - 2, y - 1, 4, 2);
      } else if (itemId === "weather_forecaster") {
        ctx.fillStyle = "#c9963b";
        ctx.fillRect(x - 3, y + 1, 6, 2);
        ctx.fillStyle = "#3f7d52";
        ctx.fillRect(x - 3, y - 4, 6, 5);
        ctx.fillStyle = "#48b6e6";
        ctx.fillRect(x - 2, y - 3, 4, 3);
      } else if (itemId === "oxygen_pack") {
        ctx.fillStyle = "#1a3d52";
        ctx.fillRect(x - 3, y - 4, 2, 7);
        ctx.fillRect(x + 1, y - 4, 2, 7);
        ctx.fillStyle = "#63e2ff";
        ctx.fillRect(x - 2, y - 3, 1, 5);
        ctx.fillRect(x + 1, y - 3, 1, 5);
        ctx.fillStyle = "#e3a83e";
        ctx.fillRect(x - 2, y - 1, 4, 1);
      } else if (itemId === "rock") {
        ctx.fillStyle = "#222522";
        ctx.fillRect(x - 5, y - 2, 10, 5);
        ctx.fillRect(x - 3, y - 3, 6, 1);
        ctx.fillStyle = "#717468";
        ctx.fillRect(x - 4, y - 1, 8, 3);
        ctx.fillRect(x - 2, y - 2, 5, 1);
        ctx.fillStyle = "#9c9d8d";
        ctx.fillRect(x - 3, y - 1, 4, 1);
        ctx.fillStyle = "#c0bea7";
        ctx.fillRect(x - 2, y - 2, 2, 1);
        ctx.fillStyle = "#4a4d45";
        ctx.fillRect(x + 3, y + 1, 1, 1);
        ctx.fillRect(x + 1, y + 1, 1, 1);
      } else {
        ctx.fillStyle = "#20261f";
        ctx.fillRect(x - 3, y - 4, 6, 7);
        ctx.fillStyle = "#a9b1a9";
        ctx.fillRect(x - 2, y - 3, 4, 5);
        ctx.fillStyle = "#c9cdbd";
        ctx.fillRect(x - 1, y - 2, 2, 2);
      }
    },

    drawMiningTarget(target, camX, camY) {
      const ctx = this.ctx;
      const sx = Math.round(target.tx * TILE - camX);
      const sy = Math.round(target.ty * TILE - camY);
      const active = Boolean(target.active);

      ctx.strokeStyle = active ? "rgba(244, 216, 143, 0.95)" : "rgba(244, 216, 143, 0.55)";
      ctx.lineWidth = 1;
      ctx.strokeRect(sx + 1, sy + 1, TILE - 2, TILE - 2);

      if (!active) return;

      ctx.fillStyle = "rgba(244, 216, 143, 0.07)";
      ctx.fillRect(sx + 2, sy + 2, TILE - 4, TILE - 4);

      const progress = Math.max(0, Math.min(1, target.progress || 0));
      const barWidth = TILE - 8;
      ctx.fillStyle = "rgba(5, 12, 8, 0.58)";
      ctx.fillRect(sx + 4, sy + 3, barWidth, 2);
      ctx.fillStyle = "#e9cf86";
      ctx.fillRect(sx + 4, sy + 3, Math.round(barWidth * progress), 2);
    },
  });
})();
