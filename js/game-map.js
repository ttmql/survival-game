/* Exploration bitset chunks, minimap/world-map offscreen caching and map controls. */
(function () {
  "use strict";

  const { CONFIG, FEATURE, TERRAIN, packTile, unpackTileX, unpackTileY } = Wilds;
  const { MINIMAP_SCALE, MAP_SCALE, ORE_COLORS, MAP_COLORS, visitNewColumns, formatCoordinate } = Wilds._game;

  const EXPLORED_CHUNK_SHIFT = 4; // 16×16 tiles per chunk = 256 bits = 32 bytes
  const EXPLORED_CHUNK_MASK = 15;
  const EXPLORED_CHUNK_BYTES = 32;

  function parseTileKey(key) {
    if (typeof key !== "string") return null;
    const comma = key.indexOf(",");
    if (comma <= 0) return null;
    const tx = Number(key.slice(0, comma));
    const ty = Number(key.slice(comma + 1));
    if (!Number.isInteger(tx) || !Number.isInteger(ty)) return null;
    return [tx, ty];
  }

  class ExploredChunks {
    constructor() {
      this.chunks = new Map();
      this._size = 0;
      this.version = 0;
    }

    get size() {
      return this._size;
    }

    hasTile(tx, ty) {
      const ix = Math.floor(tx), iy = Math.floor(ty);
      const bits = this.chunks.get(packTile(ix >> EXPLORED_CHUNK_SHIFT, iy >> EXPLORED_CHUNK_SHIFT));
      if (!bits) return false;
      const idx = ((iy & EXPLORED_CHUNK_MASK) << EXPLORED_CHUNK_SHIFT) | (ix & EXPLORED_CHUNK_MASK);
      return (bits[idx >> 3] & (1 << (idx & 7))) !== 0;
    }

    addTile(tx, ty) {
      const ix = Math.floor(tx), iy = Math.floor(ty);
      const chunkId = packTile(ix >> EXPLORED_CHUNK_SHIFT, iy >> EXPLORED_CHUNK_SHIFT);
      let bits = this.chunks.get(chunkId);
      if (!bits) {
        bits = new Uint8Array(EXPLORED_CHUNK_BYTES);
        this.chunks.set(chunkId, bits);
      }
      const idx = ((iy & EXPLORED_CHUNK_MASK) << EXPLORED_CHUNK_SHIFT) | (ix & EXPLORED_CHUNK_MASK);
      const byteIndex = idx >> 3;
      const mask = 1 << (idx & 7);
      if (bits[byteIndex] & mask) return false;
      bits[byteIndex] |= mask;
      this._size += 1;
      this.version += 1;
      return true;
    }

    deleteTile(tx, ty) {
      const ix = Math.floor(tx), iy = Math.floor(ty);
      const chunkId = packTile(ix >> EXPLORED_CHUNK_SHIFT, iy >> EXPLORED_CHUNK_SHIFT);
      const bits = this.chunks.get(chunkId);
      if (!bits) return false;
      const idx = ((iy & EXPLORED_CHUNK_MASK) << EXPLORED_CHUNK_SHIFT) | (ix & EXPLORED_CHUNK_MASK);
      const byteIndex = idx >> 3;
      const mask = 1 << (idx & 7);
      if ((bits[byteIndex] & mask) === 0) return false;
      bits[byteIndex] &= ~mask;
      this._size -= 1;
      this.version += 1;
      return true;
    }

    has(key) {
      const coords = parseTileKey(key);
      return coords ? this.hasTile(coords[0], coords[1]) : false;
    }

    add(key) {
      const coords = parseTileKey(key);
      if (coords) this.addTile(coords[0], coords[1]);
      return this;
    }

    delete(key) {
      const coords = parseTileKey(key);
      return coords ? this.deleteTile(coords[0], coords[1]) : false;
    }

    exportChunks() {
      const out = [];
      for (const [chunkId, bits] of this.chunks) {
        let hex = "";
        for (let i = 0; i < bits.length; i += 1) {
          hex += bits[i].toString(16).padStart(2, "0");
        }
        out.push([chunkId, hex]);
      }
      return out;
    }

    importChunks(entries) {
      this.chunks.clear();
      this._size = 0;
      if (Array.isArray(entries)) {
        for (const entry of entries) {
          if (!Array.isArray(entry) || entry.length < 2) continue;
          const chunkId = Number(entry[0]);
          const raw = entry[1];
          if (!Number.isFinite(chunkId)) continue;
          const bits = new Uint8Array(EXPLORED_CHUNK_BYTES);
          if (typeof raw === "string") {
            const len = Math.min(EXPLORED_CHUNK_BYTES, Math.floor(raw.length / 2));
            for (let i = 0; i < len; i += 1) {
              const byte = parseInt(raw.slice(i * 2, i * 2 + 2), 16);
              if (Number.isFinite(byte)) bits[i] = byte;
            }
          } else if (Array.isArray(raw)) {
            const len = Math.min(EXPLORED_CHUNK_BYTES, raw.length);
            for (let i = 0; i < len; i += 1) bits[i] = Number(raw[i]) & 0xff;
          }
          let count = 0;
          for (let i = 0; i < EXPLORED_CHUNK_BYTES; i += 1) {
            let b = bits[i];
            while (b) {
              b &= b - 1;
              count += 1;
            }
          }
          if (count > 0) {
            this.chunks.set(chunkId, bits);
            this._size += count;
          }
        }
      }
      this.version += 1;
      return this;
    }

    clear() {
      this.chunks.clear();
      this._size = 0;
      this.version += 1;
    }

    forEach(callback, thisArg) {
      for (const key of this) {
        callback.call(thisArg, key, key, this);
      }
    }

    *[Symbol.iterator]() {
      for (const [chunkId, bits] of this.chunks) {
        const originX = unpackTileX(chunkId) << EXPLORED_CHUNK_SHIFT;
        const originY = unpackTileY(chunkId) << EXPLORED_CHUNK_SHIFT;
        for (let byteIndex = 0; byteIndex < EXPLORED_CHUNK_BYTES; byteIndex++) {
          const byte = bits[byteIndex];
          if (!byte) continue;
          const baseIdx = byteIndex << 3;
          for (let bit = 0; bit < 8; bit++) {
            if ((byte & (1 << bit)) === 0) continue;
            const idx = baseIdx + bit;
            const lx = idx & EXPLORED_CHUNK_MASK;
            const ly = idx >> EXPLORED_CHUNK_SHIFT;
            yield (originX + lx) + "," + (originY + ly);
          }
        }
      }
    }
  }

  Wilds.ExploredChunks = ExploredChunks;

  Object.assign(Wilds.Game.prototype, {
    tileKey(tx, ty) {
      return tx + "," + ty;
    },

    revealExplored(tx, ty) {
      const radius = this.exploredRadius;
      const radiusSq = radius * radius;
      const oldX = this.lastExploredTileX;
      const oldY = this.lastExploredTileY;
      const hasPrevious = oldX != null && this.lastExploredRadius === radius && this.explored.size > 0;
      const mark = typeof this.explored.addTile === "function"
        ? (x, y) => this.explored.addTile(x, y)
        : (x, y) => this.explored.add(this.tileKey(x, y));
      for (let dy = -radius; dy <= radius; dy += 1) {
        const y = ty + dy;
        const span = Math.floor(Math.sqrt(radiusSq - dy * dy));
        const oldDy = y - oldY;
        const oldSpan = hasPrevious && Math.abs(oldDy) <= radius
          ? Math.floor(Math.sqrt(radiusSq - oldDy * oldDy)) : null;
        visitNewColumns(tx - span, tx + span, oldSpan === null ? Infinity : oldX - oldSpan,
          oldSpan === null ? Infinity : oldX + oldSpan,
          x => mark(x, y));
      }
      this.lastExploredTileX = tx;
      this.lastExploredTileY = ty;
      this.lastExploredRadius = radius;
      if (typeof this.world?.freezeChunkVersion === "function") {
        const chunkSize = CONFIG.CHUNK_SIZE;
        const minCx = Math.floor((tx - radius) / chunkSize);
        const maxCx = Math.floor((tx + radius) / chunkSize);
        const minCy = Math.floor((ty - radius) / chunkSize);
        const maxCy = Math.floor((ty + radius) / chunkSize);
        for (let cy = minCy; cy <= maxCy; cy += 1) {
          const y0 = cy * chunkSize;
          const nearY = Math.max(y0, Math.min(ty, y0 + chunkSize - 1));
          const dy = nearY - ty;
          for (let cx = minCx; cx <= maxCx; cx += 1) {
            const x0 = cx * chunkSize;
            const nearX = Math.max(x0, Math.min(tx, x0 + chunkSize - 1));
            const dx = nearX - tx;
            if (dx * dx + dy * dy <= radiusSq) {
              this.world.freezeChunkVersion(cx, cy);
            }
          }
        }
      }
    },

    updateExplored() {
      if (!this.player) return;
      const tx = this.player.tileX;
      const ty = this.player.tileY;
      if (tx === this.lastExploredTileX && ty === this.lastExploredTileY &&
          this.lastExploredRadius === this.exploredRadius && this.explored.size > 0) return;
      this.revealExplored(tx, ty);
    },

    drawMapFeature(ctx, tx, ty, x, y, size, feature = this.world.featureAt(tx, ty)) {
      const plantStyle = feature === FEATURE.TREE ? ["#2f5731", "#4c8248"]
        : feature === FEATURE.BIRCH_TREE ? ["#6a8530", "#c2e069"]
        : feature === FEATURE.PINE_TREE ? ["#1c4230", "#326e4e"]
        : feature === FEATURE.APPLE_TREE ? ["#335e2f", "#e04c4c"]
        : feature === FEATURE.WILD_MUSHROOM ? ["#d63a49", "#fff2e0"]
        : feature === FEATURE.DATE_PALM ? ["#6e4b20", "#6da847"]
        : feature === FEATURE.CACTUS ? ["#2f7d3a", "#5ec968"]
        : feature === FEATURE.FLOWER_CACTUS ? ["#2f7d3a", "#ff728c"]
        : feature === FEATURE.PRICKLY_PEAR ? ["#35733e", "#87c963"]
        : feature === FEATURE.DESERT_ALOE ? ["#2d7850", "#7ee098"]
        : null;
      if (plantStyle) {
        const inset = Math.max(1, Math.floor(size / 4));
        ctx.fillStyle = plantStyle[0];
        ctx.fillRect(x + inset, y + inset, Math.max(1, size - 2 * inset), Math.max(1, size - 2 * inset));
        if (size >= 6) {
          ctx.fillStyle = plantStyle[1];
          ctx.fillRect(x + inset + 1, y + inset + 1, Math.max(1, size - 2 * inset - 2), Math.max(1, size - 2 * inset - 2));
        }
        return;
      }
      const color = ORE_COLORS.get(feature);
      if (color) {
        const inset = Math.max(1, Math.floor(size / 4));
        ctx.fillStyle = color;
        ctx.fillRect(x + inset, y + inset, size - 2 * inset, size - 2 * inset);
      }
    },

    drawMapEntrance(ctx, tx, ty, x, y, size) {
      const door = this.world.entranceAt?.(tx, ty);
      if (!door) return;
      ctx.save();
      const isWell = door.kind === "desert_well";
      ctx.fillStyle = isWell ? "#124256" : "#15101c";
      ctx.fillRect(x - 2, y - 2, size + 4, size + 4);
      ctx.font = "bold 9px monospace";
      ctx.fillStyle = isWell ? "#70e8ff" : "#ffe191";
      ctx.textAlign = "center";
      ctx.fillText(isWell ? "W" : String(door.to), x + size / 2, y + size / 2 + 3);
      ctx.restore();
    },

    drawMapFarmPlot(ctx, plot, x, y, size) {
      if (!plot) return;
      const big = size >= 6;
      if (plot.soil) {
        ctx.fillStyle = plot.wet ? "#4b3420" : "#7e5a38";
        ctx.fillRect(x, y, size, size);
        ctx.fillStyle = plot.wet ? "#352314" : "#614326";
        if (big) {
          ctx.fillRect(x, y + 2, size, 1);
          ctx.fillRect(x, y + 5, size, 1);
        } else {
          ctx.fillRect(x, y + Math.floor(size / 2), size, 1);
        }
      }
      if (plot.crop) {
        const mature = (plot.growth || 0) >= 3;
        const color = plot.crop === "wheat"
          ? (mature ? "#e8c654" : "#7ec452")
          : plot.crop === "rice"
            ? (mature ? "#d8cc62" : "#6dbf5e")
            : "#4ea148";
        const inset = big ? 2 : 1;
        ctx.fillStyle = color;
        ctx.fillRect(x + inset, y + inset, Math.max(1, size - 2 * inset), Math.max(1, size - 2 * inset));
      }
    },

    drawMapTileFixtures(ctx, objects, x, y, size, pass) {
      if (!objects?.length) return;
      const big = size >= 6;
      const mid = Math.floor(size / 2);
      if (pass === "floor") {
        for (const obj of objects) {
          const t = obj.type;
          if (t === "wood_floor") {
            ctx.fillStyle = obj.itemId === "marble_floor" ? "#e8e7dc" : "#9d7448";
            ctx.fillRect(x, y, size, size);
            if (big) {
              ctx.fillStyle = obj.itemId === "marble_floor" ? "#c9c8bd" : "#7d5934";
              ctx.fillRect(x, y + size - 1, size, 1);
            }
          } else if (t === "desert_floor") {
            if (obj.floorStyle === "vault_carpet") {
              ctx.fillStyle = "#a62330";
              ctx.fillRect(x, y, size, size);
              if (big) {
                ctx.fillStyle = "#f2c85c";
                ctx.fillRect(x + 1, y + 1, size - 2, 1);
              }
            } else if (obj.altarStyle) {
              ctx.fillStyle = "#d9a438";
              ctx.fillRect(x, y, size, size);
              ctx.fillStyle = "#245580";
              const inset = big ? 2 : 1;
              ctx.fillRect(x + inset, y + inset, Math.max(1, size - 2 * inset), Math.max(1, size - 2 * inset));
            } else {
              ctx.fillStyle = "#e6bc5a";
              ctx.fillRect(x, y, size, size);
              if (big) {
                ctx.fillStyle = "#be8f32";
                ctx.fillRect(x, y + size - 1, size, 1);
              }
            }
          } else if (t === "driftwood") {
            ctx.fillStyle = "#8d6d48";
            ctx.fillRect(x, y, size, size);
          } else if (t === "acupressure_mat") {
            ctx.fillStyle = "#3f8f47";
            ctx.fillRect(x, y, size, size);
            ctx.fillStyle = "#d7e3eb";
            if (big) {
              ctx.fillRect(x + 2, y + 2, 1, 1);
              ctx.fillRect(x + size - 3, y + 2, 1, 1);
              ctx.fillRect(x + 2, y + size - 3, 1, 1);
              ctx.fillRect(x + size - 3, y + size - 3, 1, 1);
            } else {
              ctx.fillRect(x + 1, y + 1, 2, 2);
            }
          }
        }
        return;
      }

      let hasTorch = false;
      let roofColor = null;
      let roofBorder = null;
      for (const obj of objects) {
        const t = obj.type;
        if (t === "torch") { hasTorch = true; continue; }
        if (t === "roof") { roofColor = "rgba(110, 74, 44, 0.34)"; roofBorder = "rgba(74, 47, 26, 0.55)"; continue; }
        if (t === "desert_roof") { roofColor = "rgba(218, 168, 66, 0.34)"; roofBorder = "rgba(145, 99, 24, 0.55)"; continue; }
        if (t === "wall") {
          ctx.fillStyle = "#545049"; ctx.fillRect(x, y, size, size);
          ctx.fillStyle = "#b4aea0"; ctx.fillRect(x + 1, y + 1, Math.max(1, size - 2), Math.max(1, size - 2));
        } else if (t === "dungeon_wall") {
          ctx.fillStyle = "#332842"; ctx.fillRect(x, y, size, size);
          ctx.fillStyle = "#6c5a82"; ctx.fillRect(x + 1, y + 1, Math.max(1, size - 2), Math.max(1, size - 2));
        } else if (t === "desert_wall") {
          ctx.fillStyle = "#6e4911"; ctx.fillRect(x, y, size, size);
          ctx.fillStyle = "#c98f2b"; ctx.fillRect(x + 1, y + 1, Math.max(1, size - 2), Math.max(1, size - 2));
        } else if (t === "desert_pillar") {
          ctx.fillStyle = "#6e4911"; ctx.fillRect(x, y, size, size);
          ctx.fillStyle = "#f0ca63"; ctx.fillRect(x + 1, y + 1, Math.max(1, size - 2), Math.max(1, size - 2));
        } else if (t === "wood_door" || t === "desert_door") {
          const dark = t === "desert_door" ? "#6e4911" : "#4a2e16";
          const body = t === "desert_door" ? "#e3ae3e" : "#b3733b";
          if (obj.open) {
            ctx.fillStyle = dark;
            ctx.fillRect(x, y, big ? 2 : 1, size);
          } else {
            ctx.fillStyle = dark; ctx.fillRect(x, y, size, size);
            ctx.fillStyle = body; ctx.fillRect(x + 1, y + 1, Math.max(1, size - 2), Math.max(1, size - 2));
            if (big) {
              ctx.fillStyle = "#ffe587";
              ctx.fillRect(x + size - 3, y + mid, 1, 1);
            }
          }
        } else if (t === "wood_fence" || t === "fence_gate") {
          ctx.fillStyle = t === "fence_gate" ? "#d6a468" : "#9c7040";
          ctx.fillRect(x, y + Math.max(1, mid - 1), size, big ? 2 : 1);
          ctx.fillRect(x + Math.max(1, mid - 1), y, big ? 2 : 1, size);
        } else if (t === "workbench") {
          ctx.fillStyle = "#c47e3e"; ctx.fillRect(x + 1, y + 1, Math.max(1, size - 2), Math.max(1, size - 2));
          ctx.fillStyle = "#e8dec0"; ctx.fillRect(x + 1, y + 1, Math.max(1, size - 2), big ? 2 : 1);
        } else if (t === "storage_chest") {
          ctx.fillStyle = "#9c5d27"; ctx.fillRect(x + 1, y + 1, Math.max(1, size - 2), Math.max(1, size - 2));
          ctx.fillStyle = "#f0c44d";
          ctx.fillRect(x + mid - (big ? 1 : 0), y + mid - (big ? 1 : 0), big ? 2 : 1, big ? 2 : 1);
        } else if (t === "furnace") {
          ctx.fillStyle = "#69686e"; ctx.fillRect(x + 1, y + 1, Math.max(1, size - 2), Math.max(1, size - 2));
          ctx.fillStyle = "#ff8029";
          ctx.fillRect(x + mid - (big ? 1 : 0), y + size - (big ? 3 : 2), big ? 2 : 1, big ? 2 : 1);
        } else if (t === "bed") {
          ctx.fillStyle = "#c93e3e"; ctx.fillRect(x + 1, y + 1, Math.max(1, size - 2), Math.max(1, size - 2));
          ctx.fillStyle = "#f0ece0"; ctx.fillRect(x + 1, y + 1, Math.max(1, size - 2), big ? 2 : 1);
        } else if (t === "stele") {
          ctx.fillStyle = "#8ba4b5"; ctx.fillRect(x + 1, y + 1, Math.max(1, size - 2), Math.max(1, size - 2));
          ctx.fillStyle = "#dcecf7"; ctx.fillRect(x + (big ? 2 : 1), y + (big ? 2 : 1), Math.max(1, size - (big ? 4 : 2)), Math.max(1, size - (big ? 4 : 2)));
        } else if (t === "respawn_stele") {
          if (!obj.active) {
            ctx.fillStyle = "#768794"; ctx.fillRect(x + 1, y + 1, Math.max(1, size - 2), Math.max(1, size - 2));
          }
        } else if (t === "desert_totem") {
          ctx.fillStyle = obj.activated ? "#ffdf59" : "#b88424";
          ctx.fillRect(x, y, size, size);
          ctx.fillStyle = obj.activated ? "#fff9cc" : "#1b4973";
          const inset = big ? 2 : 1;
          ctx.fillRect(x + inset, y + inset, Math.max(1, size - 2 * inset), Math.max(1, size - 2 * inset));
        } else if (t === "monster_cage") {
          ctx.fillStyle = "#2d1f3d"; ctx.fillRect(x, y, size, size);
          ctx.fillStyle = "#d751ff";
          const inset = big ? 2 : 1;
          ctx.fillRect(x + inset, y + inset, Math.max(1, size - 2 * inset), Math.max(1, size - 2 * inset));
        } else if (t === "weather_forecaster") {
          ctx.fillStyle = "#c9963b"; ctx.fillRect(x, y, size, size);
          ctx.fillStyle = "#48b6e6";
          const inset = big ? 2 : 1;
          ctx.fillRect(x + inset, y + inset, Math.max(1, size - 2 * inset), Math.max(1, size - 2 * inset));
        } else if (t === "floor_lantern") {
          ctx.fillStyle = "#473019"; ctx.fillRect(x, y, size, size);
          ctx.fillStyle = "#ffdf6b";
          const inset = big ? 2 : 1;
          ctx.fillRect(x + inset, y + inset, Math.max(1, size - 2 * inset), Math.max(1, size - 2 * inset));
        }
      }

      if (roofColor) {
        ctx.fillStyle = roofColor;
        ctx.fillRect(x, y, size, size);
        if (big) {
          ctx.strokeStyle = roofBorder;
          ctx.lineWidth = 1;
          ctx.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);
        }
      }
      if (hasTorch) {
        ctx.fillStyle = "#ffba3b";
        if (big) {
          ctx.fillRect(x + mid - 1, y + mid - 1, 3, 3);
          ctx.fillStyle = "#fff6b3";
          ctx.fillRect(x + mid, y + mid, 1, 1);
        } else {
          ctx.fillRect(x + 1, y + 1, 2, 2);
        }
      }
    },

    mapColorAt(tx, ty) {
      const terrain = this.world.terrainAt(tx, ty);
      if (terrain === TERRAIN.LAVA) return "#ff6122";
      if (terrain === TERRAIN.BEDROCK) return "#252430";
      if (terrain === TERRAIN.DESERT) {
        return this.world.isDesertRockAt?.(tx, ty) ? "#a87b33" : (MAP_COLORS.desert || "#d9b562");
      }
      if (terrain === TERRAIN.OCEAN) return MAP_COLORS.ocean;
      if (terrain === TERRAIN.GRASS) return MAP_COLORS.grass;
      if (terrain === TERRAIN.ROCK) return MAP_COLORS.rock;
      return MAP_COLORS.unknown;
    },

    drawMapArrow(ctx, x, y, angle, color, size) {
      ctx.save();
      ctx.translate(Math.round(x), Math.round(y));
      ctx.rotate(angle);
      ctx.fillStyle = "rgba(7, 14, 9, 0.8)";
      ctx.beginPath();
      ctx.moveTo(size + 2, 0);
      ctx.lineTo(-size, -size + 1);
      ctx.lineTo(-size, size - 1);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(size, 0);
      ctx.lineTo(-size + 1, -size + 1);
      ctx.lineTo(-size + 1, size - 1);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    },

    drawMinimapTerrain(baseCtx, width, height, originX, originY, scale) {
      const cols = Math.floor(width / scale);
      const rows = Math.floor(height / scale);
      const hasTile = typeof this.explored?.hasTile === "function"
        ? (tx, ty) => this.explored.hasTile(tx, ty)
        : (tx, ty) => this.explored.has(this.tileKey(tx, ty));

      baseCtx.imageSmoothingEnabled = false;
      baseCtx.fillStyle = MAP_COLORS.unknown;
      baseCtx.fillRect(0, 0, width, height);

      const hasFixtures = Boolean(this.placedObjectTiles?.size && typeof this.objectsAt === "function");
      const hasFarm = Boolean(this.farm?.size);
      for (let row = 0; row < rows; row += 1) {
        const ty = originY + row;
        const y = row * scale;
        for (let col = 0; col < cols; col += 1) {
          const tx = originX + col;
          if (!hasTile(tx, ty)) continue;

          baseCtx.fillStyle = this.mapColorAt(tx, ty);
          const x = col * scale;
          baseCtx.fillRect(x, y, scale, scale);

          if (hasFarm) {
            const plot = this.farm.get(tx + "," + ty);
            if (plot) this.drawMapFarmPlot(baseCtx, plot, x, y, scale);
          }
          const objects = hasFixtures ? this.objectsAt(tx, ty) : null;
          if (objects?.length) this.drawMapTileFixtures(baseCtx, objects, x, y, scale, "floor");
          const feature = this.world.featureAt(tx, ty);
          this.drawMapFeature(baseCtx, tx, ty, x, y, scale, feature);
          if (objects?.length) this.drawMapTileFixtures(baseCtx, objects, x, y, scale, "overlay");
          this.drawMapEntrance(baseCtx, tx, ty, x, y, scale);
        }
      }
    },

    drawMinimap() {
      if (!this.player || !this.world) return;

      const ctx = this.minimapCtx;
      const width = this.minimapCanvas.width;
      const height = this.minimapCanvas.height;
      const scale = MINIMAP_SCALE;
      const cols = Math.floor(width / scale);
      const rows = Math.floor(height / scale);
      const originX = this.player.tileX - Math.floor(cols / 2);
      const originY = this.player.tileY - Math.floor(rows / 2);
      const centerX = width / 2;
      const centerY = height / 2;
      const exploredVersion = typeof this.explored?.version === "number"
        ? this.explored.version : (this.explored?.size || 0);
      const terrainVersion = this.mapTerrainVersion || 0;
      const farmVersion = typeof this.farm?.version === "number"
        ? this.farm.version : (this.farm?.size || 0);

      if (!this.minimapBaseCanvas && typeof document !== "undefined") {
        this.minimapBaseCanvas = document.createElement("canvas");
        this.minimapBaseCanvas.width = width;
        this.minimapBaseCanvas.height = height;
        this.minimapBaseCtx = this.minimapBaseCanvas.getContext("2d");
      }

      if (this.minimapBaseCanvas) {
        if (this.minimapBaseCanvas.width !== width || this.minimapBaseCanvas.height !== height) {
          this.minimapBaseCanvas.width = width;
          this.minimapBaseCanvas.height = height;
          this.minimapBaseState = null;
        }
        const prev = this.minimapBaseState;
        const dirty = !prev ||
          prev.world !== this.world ||
          prev.originX !== originX ||
          prev.originY !== originY ||
          prev.exploredVersion !== exploredVersion ||
          prev.terrainVersion !== terrainVersion ||
          prev.farmVersion !== farmVersion;
        if (dirty) {
          this.drawMinimapTerrain(this.minimapBaseCtx, width, height, originX, originY, scale);
          this.minimapBaseState = { world: this.world, originX, originY, exploredVersion, terrainVersion, farmVersion };
        }
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(this.minimapBaseCanvas, 0, 0);
      } else {
        this.drawMinimapTerrain(ctx, width, height, originX, originY, scale);
      }

      // Show all nearby steles, with just one direction arrow for the nearest.
      const respawn = this.isDead ? (this.respawn?.node ? null : this.respawn) : this.nearestRespawnStele(this.player.x, this.player.y);
      for (const stele of this.activeRespawnSteles) {
        const dx = stele.tx - this.player.tileX;
        const dy = stele.ty - this.player.tileY;
        const mapX = centerX + dx * scale;
        const mapY = centerY + dy * scale;

        if (mapX > 6 && mapX < width - 6 && mapY > 6 && mapY < height - 6) {
          ctx.fillStyle = "rgba(17, 20, 14, 0.88)";
          ctx.fillRect(Math.round(mapX) - 3, Math.round(mapY) - 3, 6, 6);
          ctx.fillStyle = "#e8bb62";
          ctx.fillRect(Math.round(mapX) - 2, Math.round(mapY) - 2, 4, 4);
          ctx.fillStyle = "#fff0ae";
          ctx.fillRect(Math.round(mapX), Math.round(mapY) - 3, 1, 1);
        } else if (stele === respawn) {
          const angle = Math.atan2(dy, dx);
          const cos = Math.cos(angle);
          const sin = Math.sin(angle);
          const halfW = width / 2 - 7;
          const halfH = height / 2 - 7;
          const factor = Math.min(
            Math.abs(cos) > 0.0001 ? halfW / Math.abs(cos) : Infinity,
            Math.abs(sin) > 0.0001 ? halfH / Math.abs(sin) : Infinity
          );
          this.drawMapArrow(
            ctx,
            centerX + cos * factor,
            centerY + sin * factor,
            angle,
            "#e8bb62",
            3
          );
        }
      }

      // Last death marker.
      if (this.lastDeath) {
        const deathDx = this.lastDeath.tx - this.player.tileX;
        const deathDy = this.lastDeath.ty - this.player.tileY;
        const deathX = centerX + deathDx * scale;
        const deathY = centerY + deathDy * scale;
        if (deathX > 6 && deathX < width - 6 && deathY > 6 && deathY < height - 6) {
          ctx.strokeStyle = "#d56a55";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(deathX - 2.5, deathY - 2.5);
          ctx.lineTo(deathX + 2.5, deathY + 2.5);
          ctx.moveTo(deathX + 2.5, deathY - 2.5);
          ctx.lineTo(deathX - 2.5, deathY + 2.5);
          ctx.stroke();
        } else {
          const angle = Math.atan2(deathDy, deathDx);
          this.drawMapArrow(
            ctx,
            centerX + Math.cos(angle) * (width / 2 - 7),
            centerY + Math.sin(angle) * (height / 2 - 7),
            angle,
            "#d56a55",
            3
          );
        }
      }

      // Player marker.
      ctx.fillStyle = "rgba(14, 18, 13, 0.9)";
      ctx.beginPath();
      ctx.moveTo(centerX, centerY - 4);
      ctx.lineTo(centerX - 3, centerY + 3);
      ctx.lineTo(centerX + 3, centerY + 3);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#f3ecd3";
      ctx.beginPath();
      ctx.moveTo(centerX, centerY - 3);
      ctx.lineTo(centerX - 2, centerY + 2);
      ctx.lineTo(centerX + 2, centerY + 2);
      ctx.closePath();
      ctx.fill();

      const aria = "附近小地图" +
        (respawn ? "，最近复活点在 " + formatCoordinate(respawn.tx) + "，" + formatCoordinate(respawn.ty) : "，尚未设置复活点") +
        (this.lastDeath ? (this.lastDeath.viaDoor ? "，通往死亡点的洞口在 " : "，上次死亡点在 ") + formatCoordinate(this.lastDeath.tx) + "，" + formatCoordinate(this.lastDeath.ty) : "");
      if (this.lastMinimapAria !== aria) {
        this.lastMinimapAria = aria;
        this.minimapCanvas.setAttribute("aria-label", aria);
      }
    },

    openMap() {
      if (!this.world || this.isDead || this.sleeping || !this.openGamePanel("map")) return;
      this.mapPortalTarget = null;
      this.mapCamX = this.player.tileX - this.worldMapCanvas.width / (2 * MAP_SCALE);
      this.mapCamY = this.player.tileY - this.worldMapCanvas.height / (2 * MAP_SCALE);
      this.drawBigMap();
    },

    closeMap() {
      this.closeGamePanel("map");
    },

    toggleMap() {
      if (this.isDead) return;
      if (this.mapOpen) this.closeMap();
      else this.openMap();
    },

    drawBigMapTerrain(baseCtx, width, height, camX, camY, scale) {
      const hasTile = typeof this.explored?.hasTile === "function"
        ? (tx, ty) => this.explored.hasTile(tx, ty)
        : (tx, ty) => this.explored.has(this.tileKey(tx, ty));

      baseCtx.imageSmoothingEnabled = false;
      baseCtx.fillStyle = MAP_COLORS.unknown;
      baseCtx.fillRect(0, 0, width, height);

      const firstX = Math.floor(camX);
      const firstY = Math.floor(camY);
      const cols = Math.ceil(width / scale) + 1;
      const rows = Math.ceil(height / scale) + 1;

      const hasFixtures = Boolean(this.placedObjectTiles?.size && typeof this.objectsAt === "function");
      const hasFarm = Boolean(this.farm?.size);
      for (let row = 0; row < rows; row += 1) {
        const ty = firstY + row;
        const y = Math.round((ty - camY) * scale);
        for (let col = 0; col < cols; col += 1) {
          const tx = firstX + col;
          if (!hasTile(tx, ty)) continue;

          const x = Math.round((tx - camX) * scale);
          baseCtx.fillStyle = this.mapColorAt(tx, ty);
          baseCtx.fillRect(x, y, scale, scale);
          if (hasFarm) {
            const plot = this.farm.get(tx + "," + ty);
            if (plot) this.drawMapFarmPlot(baseCtx, plot, x, y, scale);
          }
          const objects = hasFixtures ? this.objectsAt(tx, ty) : null;
          if (objects?.length) this.drawMapTileFixtures(baseCtx, objects, x, y, scale, "floor");
          this.drawMapFeature(baseCtx, tx, ty, x, y, scale);
          if (objects?.length) this.drawMapTileFixtures(baseCtx, objects, x, y, scale, "overlay");
          this.drawMapEntrance(baseCtx, tx, ty, x, y, scale);
        }
      }
    },

    drawBigMap() {
      if (!this.world) return;

      const ctx = this.worldMapCtx;
      const width = this.worldMapCanvas.width;
      const height = this.worldMapCanvas.height;
      const scale = MAP_SCALE;
      const exploredVersion = typeof this.explored?.version === "number"
        ? this.explored.version : (this.explored?.size || 0);
      const terrainVersion = this.mapTerrainVersion || 0;
      const farmVersion = typeof this.farm?.version === "number"
        ? this.farm.version : (this.farm?.size || 0);

      if (!this.worldMapBaseCanvas && typeof document !== "undefined") {
        this.worldMapBaseCanvas = document.createElement("canvas");
        this.worldMapBaseCanvas.width = width;
        this.worldMapBaseCanvas.height = height;
        this.worldMapBaseCtx = this.worldMapBaseCanvas.getContext("2d");
      }

      if (this.worldMapBaseCanvas) {
        if (this.worldMapBaseCanvas.width !== width || this.worldMapBaseCanvas.height !== height) {
          this.worldMapBaseCanvas.width = width;
          this.worldMapBaseCanvas.height = height;
          this.worldMapBaseState = null;
        }
        const prev = this.worldMapBaseState;
        const dirty = !prev ||
          prev.world !== this.world ||
          prev.camX !== this.mapCamX ||
          prev.camY !== this.mapCamY ||
          prev.exploredVersion !== exploredVersion ||
          prev.terrainVersion !== terrainVersion ||
          prev.farmVersion !== farmVersion;
        if (dirty) {
          this.drawBigMapTerrain(this.worldMapBaseCtx, width, height, this.mapCamX, this.mapCamY, scale);
          this.worldMapBaseState = {
            world: this.world,
            camX: this.mapCamX,
            camY: this.mapCamY,
            exploredVersion,
            terrainVersion,
            farmVersion,
          };
        }
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(this.worldMapBaseCanvas, 0, 0);
      } else {
        this.drawBigMapTerrain(ctx, width, height, this.mapCamX, this.mapCamY, scale);
      }

      this.drawMapPortalPreview();
      const playerX = (this.player.x / CONFIG.TILE_SIZE - this.mapCamX) * scale;
      const playerY = (this.player.y / CONFIG.TILE_SIZE - this.mapCamY) * scale;
      if (playerX >= -10 && playerX <= width + 10 && playerY >= -10 && playerY <= height + 10) {
        ctx.fillStyle = "rgba(11, 17, 12, 0.9)";
        ctx.beginPath();
        ctx.arc(playerX, playerY, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#f3ecd3";
        ctx.beginPath();
        ctx.arc(playerX, playerY, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#283128";
        ctx.beginPath();
        ctx.arc(playerX, playerY, 1.2, 0, Math.PI * 2);
        ctx.fill();
      }

      const respawn = this.nearestRespawnStele(this.player.x, this.player.y);
      for (const stele of this.activeRespawnSteles) {
        const respawnX = (stele.tx + 0.5 - this.mapCamX) * scale;
        const respawnY = (stele.ty + 0.5 - this.mapCamY) * scale;
        if (respawnX > 12 && respawnX < width - 12 && respawnY > 12 && respawnY < height - 12) {
          ctx.save();
          ctx.translate(respawnX, respawnY);
          ctx.rotate(Math.PI / 4);
          ctx.fillStyle = "rgba(13, 18, 12, 0.9)";
          ctx.fillRect(-6, -6, 12, 12);
          ctx.fillStyle = "#e8bb62";
          ctx.fillRect(-4, -4, 8, 8);
          ctx.fillStyle = "#fff0ae";
          ctx.fillRect(-2, -2, 4, 4);
          ctx.restore();
        } else if (stele === respawn) {
          const angle = Math.atan2(respawnY - height / 2, respawnX - width / 2);
          this.drawMapArrow(
            ctx,
            width / 2 + Math.cos(angle) * (width / 2 - 24),
            height / 2 + Math.sin(angle) * (height / 2 - 24),
            angle,
            "#e8bb62",
            10
          );
        }
      }

      if (this.lastDeath) {
        const deathX = (this.lastDeath.tx + 0.5 - this.mapCamX) * scale;
        const deathY = (this.lastDeath.ty + 0.5 - this.mapCamY) * scale;
        if (deathX > 12 && deathX < width - 12 && deathY > 12 && deathY < height - 12) {
          ctx.strokeStyle = "#d56a55";
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(deathX - 5, deathY - 5);
          ctx.lineTo(deathX + 5, deathY + 5);
          ctx.moveTo(deathX + 5, deathY - 5);
          ctx.lineTo(deathX - 5, deathY + 5);
          ctx.stroke();
        } else {
          const angle = Math.atan2(deathY - height / 2, deathX - width / 2);
          this.drawMapArrow(
            ctx,
            width / 2 + Math.cos(angle) * (width / 2 - 28),
            height / 2 + Math.sin(angle) * (height / 2 - 28),
            angle,
            "#d56a55",
            10
          );
        }
      }

      const respawnText = respawn
        ? "最近复活点（共 " + this.activeRespawnSteles.size + " 处）：" +
          formatCoordinate(respawn.tx) + " · " + formatCoordinate(respawn.ty)
        : "复活点：尚未设置";
      if (this.lastMapRespawnText !== respawnText) {
        this.lastMapRespawnText = respawnText;
        this.mapRespawnCoords.textContent = respawnText;
      }

      const exploredText =
        (this.lastDeath
          ? (this.lastDeath.viaDoor ? "通往死亡点的洞口：" : "上次死亡点：") + formatCoordinate(this.lastDeath.tx) + " · " + formatCoordinate(this.lastDeath.ty) + " · "
          : "") +
        "已探索 " + this.explored.size + " 格";
      if (this.lastMapExploredText !== exploredText) {
        this.lastMapExploredText = exploredText;
        this.mapExploredCount.textContent = exploredText;
      }
    },

    updateMapPortalTarget(clientX, clientY) {
      if (!this.mapOpen) return;
      const rect = this.worldMapCanvas.getBoundingClientRect();
      const x = (clientX - rect.left) * this.worldMapCanvas.width / Math.max(1, rect.width);
      const y = (clientY - rect.top) * this.worldMapCanvas.height / Math.max(1, rect.height);
      if (x < 0 || y < 0 || x >= this.worldMapCanvas.width || y >= this.worldMapCanvas.height) return;
      this.mapPortalTarget = {
        x: (this.mapCamX + x / MAP_SCALE) * CONFIG.TILE_SIZE,
        y: (this.mapCamY + y / MAP_SCALE) * CONFIG.TILE_SIZE,
      };
    },

    drawMapPortalPreview() {
      const portal = this.getEquippedSkills().find(skill => skill.item.skill === "portal");
      const key = portal && this.skillBindingLabel(portal.item.id);
      const bracelet = this.summoner?.selection === "teleport" && this.summoner.equipped();
      const braceletKey = bracelet && this.skillBindingLabel(bracelet.item.id);
      const hints = [];
      if (key) hints.push(`${key} 虫洞 ${CONFIG.MAP_PORTAL_RANGE}格`);
      if (braceletKey) hints.push(`${braceletKey} 手环传送 ${Wilds.SUMMONER_SPELLS.teleport.range}格`);
      if (this.mapActionHint) {
        const hintText = hints.length
          ? `拖动地图 · 鼠标选点 · ${hints.join(" · ")} · 仅限已探索区域`
          : "按住拖动地图";
        if (this.lastMapActionHint !== hintText) {
          this.lastMapActionHint = hintText;
          this.mapActionHint.textContent = hintText;
        }
      }
      const preview = braceletKey && this.summoner.teleportPreview(this.mapPortalTarget, true);
      if (preview) {
        const x = (preview.x / CONFIG.TILE_SIZE - this.mapCamX) * MAP_SCALE;
        const y = (preview.y / CONFIG.TILE_SIZE - this.mapCamY) * MAP_SCALE;
        this.renderer.drawSummonerTarget(this.worldMapCtx, x, y, preview.valid, 8);
      }
      if (!portal || !this.mapPortalTarget) return;
      const target = this.portalPlan(this.mapPortalTarget.x, this.mapPortalTarget.y, true);
      const ctx = this.worldMapCtx, previous = this.renderer.ctx;
      const valid = target.valid && this.skillCooldownRemaining(portal.stack) <= 0;
      ctx.save();
      try {
        this.renderer.ctx = ctx;
        for (const end of [target.origin, target]) {
          const x = (end.x / CONFIG.TILE_SIZE - this.mapCamX) * MAP_SCALE;
          const y = (end.y / CONFIG.TILE_SIZE - this.mapCamY) * MAP_SCALE;
          const radius = target.radius / CONFIG.TILE_SIZE * MAP_SCALE;
          ctx.globalAlpha = 0.4;
          this.renderer.drawPortalDisc(x, y, radius, this.elapsed, false);
          ctx.globalAlpha = 1; ctx.lineWidth = 2; ctx.setLineDash([4, 3]);
          ctx.strokeStyle = valid ? "#7df7a1" : "#ff646f";
          ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.stroke();
        }
      } finally {
        this.renderer.ctx = previous;
        ctx.restore();
      }
    },

    bindMapEvents() {
      this.closeMapButton.addEventListener("click", () => {
        this.closeMap();
      });

      this.worldMapCanvas.addEventListener("pointerdown", (event) => {
        if (!this.mapOpen || event.button !== 0) return;
        event.preventDefault();
        this.updateMapPortalTarget(event.clientX, event.clientY);
        this.drawBigMap();
        this.mapDragging = true;
        this.mapDragLastX = event.clientX;
        this.mapDragLastY = event.clientY;
        this.worldMapCanvas.classList.add("is-dragging");
        try {
          this.worldMapCanvas.setPointerCapture(event.pointerId);
        } catch (error) {
          // Pointer capture is optional.
        }
      });

      this.worldMapCanvas.addEventListener("pointermove", (event) => {
        if (!this.mapOpen) return;
        if (!this.mapDragging) {
          this.updateMapPortalTarget(event.clientX, event.clientY);
          if (this.getEquippedSkills().some(gear => gear.item.skill === "portal") ||
              (this.summoner?.selection === "teleport" && this.summoner.equipped())) {
            this.drawBigMap();
          }
          return;
        }
        event.preventDefault();
        const rect = this.worldMapCanvas.getBoundingClientRect();
        const dx = (event.clientX - this.mapDragLastX) * (this.worldMapCanvas.width / Math.max(1, rect.width));
        const dy = (event.clientY - this.mapDragLastY) * (this.worldMapCanvas.height / Math.max(1, rect.height));
        this.mapDragLastX = event.clientX;
        this.mapDragLastY = event.clientY;
        this.mapCamX -= dx / MAP_SCALE;
        this.mapCamY -= dy / MAP_SCALE;
        this.updateMapPortalTarget(event.clientX, event.clientY);
        this.drawBigMap();
      });

      const endDrag = () => {
        if (!this.mapDragging) return;
        this.mapDragging = false;
        this.worldMapCanvas.classList.remove("is-dragging");
      };

      this.worldMapCanvas.addEventListener("pointerup", endDrag);
      this.worldMapCanvas.addEventListener("pointercancel", endDrag);
      this.worldMapCanvas.addEventListener("pointerleave", () => {
        endDrag();
        this.mapPortalTarget = null;
        if (this.mapOpen) this.drawBigMap();
      });
    },
  });
})();
