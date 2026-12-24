/* Scene lighting, enclosed room isolation, lava heat distortion and weather. */
(function () {
  "use strict";

  const { Renderer } = Wilds;
  const { TILE, VIEW_W, VIEW_H, CENTER_X, CENTER_Y, TORCH_LIGHT_RADIUS, TORCH_CORE_RADIUS } = Wilds._renderer;

  Object.assign(Renderer.prototype, {
    drawLavaHeatEffect(player, camX, camY, displayTime) {
      const ctx = this.ctx;
      if (!this.lavaBufferCanvas) {
        this.lavaBufferCanvas = document.createElement("canvas");
        this.lavaBufferCanvas.width = VIEW_W;
        this.lavaBufferCanvas.height = VIEW_H;
        this.lavaBufferCtx = this.lavaBufferCanvas.getContext("2d");
        this.lavaBufferCtx.imageSmoothingEnabled = false;
      }
      if (!this.lavaOverlayCanvas) {
        this.lavaOverlayCanvas = document.createElement("canvas");
        this.lavaOverlayCanvas.width = VIEW_W;
        this.lavaOverlayCanvas.height = VIEW_H;
        const overlayCtx = this.lavaOverlayCanvas.getContext("2d");
        const heat = overlayCtx.createRadialGradient(CENTER_X, CENTER_Y, 25, CENTER_X, CENTER_Y, 255);
        heat.addColorStop(0, "#ff7c0012");
        heat.addColorStop(1, "#df26008c");
        overlayCtx.fillStyle = heat;
        overlayCtx.fillRect(0, 0, VIEW_W, VIEW_H);
      }

      this.lavaBufferCtx.clearRect(0, 0, VIEW_W, VIEW_H);
      this.lavaBufferCtx.drawImage(ctx.canvas, 0, 0, VIEW_W, VIEW_H);

      ctx.save();
      ctx.globalAlpha = 0.28;
      const bandHeight = 6;
      for (let sy = 0; sy < VIEW_H; sy += bandHeight) {
        const shift = Math.round(Math.sin(displayTime * 9 + sy * 0.14) * 1.5);
        if (shift !== 0) {
          ctx.drawImage(this.lavaBufferCanvas, 0, sy, VIEW_W, bandHeight, shift, sy, VIEW_W, bandHeight);
        }
      }
      ctx.globalAlpha = 1;
      ctx.drawImage(this.lavaOverlayCanvas, 0, 0);
      for (let i = 0; i < 22; i += 1) {
        const f = (displayTime * 2 + i * 0.37) % 1;
        ctx.globalAlpha = 1 - f;
        ctx.fillStyle = i % 2 ? "#ff5608" : "#ffe461";
        ctx.fillRect(player.x - camX + Math.sin(i * 9 + f) * 10, player.y - camY + 8 - f * 29, 3, 8 - f * 6);
      }
      ctx.restore();
    },

    drawWeather(weather, displayTime, lightning = 0, options = {}) {
      if (weather !== "rain" && weather !== "storm") return;
      const ctx = this.ctx;
      ctx.save();
      const storm = weather === "storm";
      const sandstorm = Boolean(options?.sandstorm);
      const wind = options?.wind;
      if (sandstorm) {
        // Warm golden sand haze lowers clarity slightly + drifting horizontal sand streaks + sparse mist drops.
        ctx.fillStyle = storm ? "rgba(218, 174, 88, 0.24)" : "rgba(218, 176, 94, 0.16)";
        ctx.fillRect(0, 0, VIEW_W, VIEW_H);

        const vx = wind?.x || (storm ? 28 : 20);
        const vy = wind?.y || 4;
        ctx.strokeStyle = "rgba(247, 221, 148, 0.42)";
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        const dustCount = storm ? 95 : 58;
        for (let i = 0; i < dustCount; i++) {
          const sx = ((i * 151.3 + displayTime * (vx * 5.2 + (i % 5) * 14)) % VIEW_W + VIEW_W) % VIEW_W;
          const sy = ((i * 97.7 + displayTime * (vy * 4.5 + (i % 4) * 7)) % VIEW_H + VIEW_H) % VIEW_H;
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx + Math.sign(vx || 1) * (5 + (i % 4) * 2), sy + (vy / Math.max(1, Math.hypot(vx, vy))) * 4);
        }
        ctx.stroke();

        // Tiny sparse desert rain ("极小的雨")
        ctx.strokeStyle = "rgba(205, 228, 240, 0.25)";
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        for (let i = 0; i < (storm ? 24 : 14); i++) {
          const rx = ((i * 193.1 + displayTime * (vx * 2 + 24)) % VIEW_W + VIEW_W) % VIEW_W;
          const ry = (i * 89.3 + displayTime * 190) % VIEW_H;
          ctx.moveTo(rx, ry);
          ctx.lineTo(rx + Math.sign(vx || 1) * 2.2, ry + 4);
        }
        ctx.stroke();

        // Occasional tumbling brushweed rolling downwind during sandstorms
        const tumbleCount = storm ? 4 : 3;
        const speedMag = Math.max(8, Math.hypot(vx, vy));
        const nx = vx / speedMag;
        const ny = vy / speedMag;
        const spanW = VIEW_W + 90;
        const spanH = VIEW_H + 90;
        for (let i = 0; i < tumbleCount; i++) {
          const speed = (storm ? 76 : 54) + i * 11;
          const px = ((i * 197 + displayTime * nx * speed) % spanW + spanW) % spanW - 45;
          const py = ((i * 113 + displayTime * ny * speed) % spanH + spanH) % spanH - 45;
          const bounce = Math.abs(Math.sin(displayTime * (4.2 + i * 0.6) + i * 1.9)) * (storm ? 5.5 : 4.0);
          const r = 4.6 + (i % 2) * 1.4;
          const rot = displayTime * (nx >= 0 ? 5.5 : -5.5) + i * 1.4;
          // Ground shadow
          ctx.fillStyle = "rgba(68, 44, 14, 0.28)";
          ctx.beginPath();
          ctx.ellipse(px, py + r + 1, r * 0.95, 1.8, 0, 0, Math.PI * 2);
          ctx.fill();
          // Tangled dry twigs rotating with the wind
          ctx.save();
          ctx.translate(px, py - bounce);
          ctx.rotate(rot);
          ctx.strokeStyle = "#704d24";
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.arc(0, 0, r, 0, Math.PI * 1.85);
          ctx.stroke();
          ctx.strokeStyle = "#9c703b";
          ctx.lineWidth = 0.85;
          ctx.beginPath();
          ctx.moveTo(-r * 0.8, -r * 0.3); ctx.lineTo(r * 0.7, r * 0.5);
          ctx.moveTo(-r * 0.4, r * 0.8); ctx.lineTo(r * 0.6, -r * 0.6);
          ctx.moveTo(0, -r); ctx.lineTo(-r * 0.2, r * 0.85);
          ctx.stroke();
          ctx.restore();
        }
      } else {
        const windShift = storm ? 2.8 + Math.sin(displayTime * 0.9) * 1.4 : 1.5;
        ctx.strokeStyle = storm ? "#b9dfff70" : "#c8eaff4a";
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        for (let i = 0; i < (storm ? 195 : 95); i++) {
          const a = (i * 173.17 + displayTime * (storm ? 68 : 42)) % VIEW_W;
          const b = (i * 83.71 + displayTime * (224 + i % 7 * 12)) % VIEW_H;
          ctx.moveTo(a, b);
          ctx.lineTo(a + windShift, b + (storm ? 9 : 6));
        }
        ctx.stroke();
      }
      if (lightning > 0.005) {
        const alpha = Math.min(this.reduceMotion ? 0.18 : 0.52, lightning * (this.reduceMotion ? 0.3 : 0.72));
        ctx.fillStyle = "rgba(218, 236, 255, " + alpha.toFixed(3) + ")";
        ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      }
      ctx.restore();
    },

    drawSceneLighting(lighting, objects, roomIndex, camX, camY, time) {
      const original = this.ctx;
      const outdoor = this.outdoorSources;
      const portals = this.portalLightsFor(null, roomIndex);
      if (lighting.warm > 0.001) {
        if (!this.unlitSceneCanvas) {
          this.unlitSceneCanvas = document.createElement("canvas");
          this.unlitSceneCanvas.width = VIEW_W;
          this.unlitSceneCanvas.height = VIEW_H;
        }
        const unlit = this.unlitSceneCanvas.getContext("2d");
        unlit.clearRect(0, 0, VIEW_W, VIEW_H);
        unlit.drawImage(original.canvas, 0, 0, VIEW_W, VIEW_H);
        this.drawLighting(lighting, outdoor, camX, camY, time, portals);
        this.drawEnclosedLighting(roomIndex, objects, camX, camY, time);
        return;
      }
      if (!this.sceneLightingCanvas) {
        this.sceneLightingCanvas = document.createElement("canvas");
        this.sceneLightingCanvas.width = VIEW_W;
        this.sceneLightingCanvas.height = VIEW_H;
      }
      const mask = this.sceneLightingCanvas.getContext("2d");
      mask.clearRect(0, 0, VIEW_W, VIEW_H);
      try {
        this.ctx = mask;
        this.drawLighting(lighting, outdoor, camX, camY, time, portals);
        this.drawEnclosedLighting(roomIndex, objects, camX, camY, time, true);
      } finally {
        this.ctx = original;
      }
      original.drawImage(this.sceneLightingCanvas, 0, 0);
    },

    drawEnclosedLighting(roomIndex, objects, camX, camY, time, maskOnly = false) {
      if (!roomIndex?.closedRooms.length || (!maskOnly && !this.unlitSceneCanvas)) return;
      const ctx = this.ctx, h = Wilds.Buildings.WALL_HEIGHT;
      if (!this.boundaryOutdoorCanvas) {
        this.boundaryOutdoorCanvas = document.createElement("canvas");
        this.boundaryRestoreCanvas = document.createElement("canvas");
        for (const canvas of [this.boundaryOutdoorCanvas, this.boundaryRestoreCanvas]) {
          canvas.width = VIEW_W;
          canvas.height = VIEW_H;
        }
      }
      const outdoor = this.boundaryOutdoorCanvas.getContext("2d");
      outdoor.clearRect(0, 0, VIEW_W, VIEW_H);
      outdoor.drawImage(ctx.canvas, 0, 0, VIEW_W, VIEW_H);

      for (const { room, cells, torches } of this.visibleRoomLighting) {
        ctx.save(); ctx.beginPath();
        for (const tile of cells) ctx.rect(Math.round(tile.tx * TILE - camX), Math.round(tile.ty * TILE - camY - h), TILE, TILE + h);
        ctx.clip();
        if (maskOnly) ctx.clearRect(0, 0, VIEW_W, VIEW_H);
        else ctx.drawImage(this.unlitSceneCanvas, 0, 0, VIEW_W, VIEW_H);
        this.drawLighting({ darkness: 0.72, warm: 0 }, torches, camX, camY, time, this.portalLightsFor(room, roomIndex));
        ctx.restore();
      }
      const boundaries = objects.filter(object => Wilds.Buildings.isBlocking(object) &&
        (object.tiles || [object]).some(tile => {
          const room = roomIndex.at(tile.tx, tile.ty);
          return room && !(room.hasTile ? room.hasTile(tile.tx, tile.ty) : room.tiles.has(`${tile.tx},${tile.ty}`));
        }));
      const restore = this.boundaryRestoreCanvas.getContext("2d");
      restore.clearRect(0, 0, VIEW_W, VIEW_H);
      try {
        this.ctx = restore;
        for (const object of boundaries) this.drawFixedObject(object, camX, camY, time);
      } finally {
        this.ctx = ctx;
      }
      if (maskOnly) {
        ctx.globalCompositeOperation = "destination-out";
        ctx.drawImage(this.boundaryRestoreCanvas, 0, 0);
        ctx.globalCompositeOperation = "source-over";
      }
      restore.globalCompositeOperation = "source-in";
      restore.drawImage(this.boundaryOutdoorCanvas, 0, 0);
      restore.globalCompositeOperation = "source-over";
      ctx.drawImage(this.boundaryRestoreCanvas, 0, 0);
    },

    portalLightsFor(room, roomIndex = this.roomIndex) {
      return (this.portalLights || []).filter(light =>
        (roomIndex?.at(Math.floor(light.x / TILE), Math.floor(light.y / TILE)) || null) === room);
    },

    getLightSprites() {
      if (this.lightSprites || typeof document === "undefined") return this.lightSprites;
      const makeRadialSprite = (radius, innerRadius, stops) => {
        const size = Math.ceil(radius) * 2;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const c = canvas.getContext("2d");
        const center = size / 2;
        const grad = c.createRadialGradient(center, center, innerRadius, center, center, radius);
        for (const [offset, color] of stops) grad.addColorStop(offset, color);
        c.fillStyle = grad;
        c.fillRect(0, 0, size, size);
        return canvas;
      };
      this.lightSprites = {
        torchHole: makeRadialSprite(TORCH_LIGHT_RADIUS, TILE * 0.45, [
          [0, "rgba(0, 0, 0, 0.96)"],
          [0.48, "rgba(0, 0, 0, 0.9)"],
          [0.74, "rgba(0, 0, 0, 0.52)"],
          [0.9, "rgba(0, 0, 0, 0.18)"],
          [1, "rgba(0, 0, 0, 0)"],
        ]),
        steleHole: makeRadialSprite(TILE * 2.1, TILE * 0.3, [
          [0, "rgba(0, 0, 0, 0.9)"],
          [0.5, "rgba(0, 0, 0, 0.74)"],
          [0.82, "rgba(0, 0, 0, 0.3)"],
          [1, "rgba(0, 0, 0, 0)"],
        ]),
        torchGlow: makeRadialSprite(TORCH_CORE_RADIUS, 2, [
          [0, "rgba(255, 169, 85, 0.17)"],
          [0.45, "rgba(255, 146, 69, 0.08)"],
          [1, "rgba(255, 130, 60, 0)"],
        ]),
        steleGlow: makeRadialSprite(TILE * 1.9, 2, [
          [0, "rgba(142, 255, 213, 0.18)"],
          [0.55, "rgba(95, 218, 181, 0.08)"],
          [1, "rgba(76, 190, 160, 0)"],
        ]),
      };
      return this.lightSprites;
    },

    drawLighting(lighting, placedObjects, camX, camY, time, portalLights = []) {
      if (!lighting) return;

      const ctx = this.ctx;
      const sprites = this.getLightSprites();
      ctx.globalCompositeOperation = "source-over";

      const torches = lighting.darkness > 0.02 && placedObjects
        ? placedObjects.filter((object) => object.type === "torch" || object.type === "floor_lantern")
        : [];
      const activeRespawns = lighting.darkness > 0.02 && placedObjects
        ? placedObjects.filter((object) => object.type === "respawn_stele" && object.active)
        : [];
      const activeTotems = placedObjects
        ? placedObjects.filter((object) => object.type === "desert_totem" && object.activated)
        : [];

      if (lighting.darkness > 0.001) {
        const lightCtx = this.lightCtx;
        lightCtx.clearRect(0, 0, VIEW_W, VIEW_H);
        lightCtx.globalCompositeOperation = "source-over";
        lightCtx.fillStyle = "rgba(5, 12, 29, " + lighting.darkness.toFixed(3) + ")";
        lightCtx.fillRect(0, 0, VIEW_W, VIEW_H);

        if (torches.length > 0 || activeRespawns.length > 0 || activeTotems.length > 0 || portalLights.length > 0) {
          lightCtx.globalCompositeOperation = "destination-out";

          for (const torch of torches) {
            const sx = torch.tx * TILE - camX + TILE / 2;
            const sy = torch.ty * TILE - camY + TILE / 2;
            const isLantern = torch.type === "floor_lantern";
            const flicker = this.reduceMotion ? 1 : 0.96 + Math.sin(time * (isLantern ? 4.5 : 7) + torch.id) * 0.04;
            const radius = TORCH_LIGHT_RADIUS * (isLantern ? 1.15 : 1) * flicker;
            if (!isLantern && sprites?.torchHole) {
              lightCtx.drawImage(sprites.torchHole, sx - radius, sy - radius, radius * 2, radius * 2);
            } else {
              const hole = lightCtx.createRadialGradient(sx, sy, TILE * 0.45, sx, sy, radius);
              hole.addColorStop(0, "rgba(0, 0, 0, 0.96)");
              hole.addColorStop(0.48, "rgba(0, 0, 0, 0.9)");
              hole.addColorStop(0.74, "rgba(0, 0, 0, 0.52)");
              hole.addColorStop(0.9, "rgba(0, 0, 0, 0.18)");
              hole.addColorStop(1, "rgba(0, 0, 0, 0)");
              lightCtx.fillStyle = hole;
              lightCtx.fillRect(sx - radius, sy - radius, radius * 2, radius * 2);
            }
          }

          for (const stele of activeRespawns) {
            const sx = stele.tx * TILE - camX + TILE / 2;
            const sy = stele.ty * TILE - camY + TILE / 2;
            const flicker = this.reduceMotion ? 1 : 0.92 + Math.sin(time * 3.4 + stele.id) * 0.08;
            const radius = TILE * 2.1 * flicker;
            if (sprites?.steleHole) {
              lightCtx.drawImage(sprites.steleHole, sx - radius, sy - radius, radius * 2, radius * 2);
            } else {
              const hole = lightCtx.createRadialGradient(sx, sy, TILE * 0.3, sx, sy, radius);
              hole.addColorStop(0, "rgba(0, 0, 0, 0.9)");
              hole.addColorStop(0.5, "rgba(0, 0, 0, 0.74)");
              hole.addColorStop(0.82, "rgba(0, 0, 0, 0.3)");
              hole.addColorStop(1, "rgba(0, 0, 0, 0)");
              lightCtx.fillStyle = hole;
              lightCtx.fillRect(sx - radius, sy - radius, radius * 2, radius * 2);
            }
          }

          for (const totem of activeTotems) {
            const sx = totem.tx * TILE - camX + TILE / 2;
            const sy = totem.ty * TILE - camY + TILE / 2;
            const pulse = this.reduceMotion ? 1 : 0.95 + Math.sin(time * 4 + totem.id) * 0.05;
            const radius = TORCH_LIGHT_RADIUS * 1.25 * pulse;
            const hole = lightCtx.createRadialGradient(sx, sy, TILE * 0.6, sx, sy, radius);
            hole.addColorStop(0, "rgba(0, 0, 0, 0.98)");
            hole.addColorStop(0.55, "rgba(0, 0, 0, 0.85)");
            hole.addColorStop(1, "rgba(0, 0, 0, 0)");
            lightCtx.fillStyle = hole;
            lightCtx.fillRect(sx - radius, sy - radius, radius * 2, radius * 2);
          }

          for (const portal of portalLights) {
            const sx = portal.x - camX, sy = portal.y - camY, radius = portal.radius;
            const hole = lightCtx.createRadialGradient(sx, sy, TILE, sx, sy, radius);
            hole.addColorStop(0, "rgba(0,0,0," + portal.strength + ")");
            hole.addColorStop(0.5, "rgba(0,0,0," + portal.strength * 0.8 + ")");
            hole.addColorStop(1, "rgba(0,0,0,0)");
            lightCtx.fillStyle = hole;
            lightCtx.fillRect(sx - radius, sy - radius, radius * 2, radius * 2);
          }
          lightCtx.globalCompositeOperation = "source-over";
        }
        ctx.drawImage(this.lightCanvas, 0, 0);
      }

      if (lighting.warm > 0.001) {
        ctx.globalCompositeOperation = "screen";
        ctx.fillStyle = "rgba(" + (lighting.warmColor || "244, 151, 88") + ", " + lighting.warm.toFixed(3) + ")";
        ctx.fillRect(0, 0, VIEW_W, VIEW_H);
        ctx.globalCompositeOperation = "source-over";
      }

      if (torches.length > 0) {
        ctx.save();
        ctx.globalCompositeOperation = "screen";
        for (const torch of torches) {
          const sx = torch.tx * TILE - camX + TILE / 2;
          const sy = torch.ty * TILE - camY + TILE / 2;
          const isLantern = torch.type === "floor_lantern";
          const flicker = this.reduceMotion ? 1 : 0.92 + Math.sin(time * (isLantern ? 5.2 : 11) + torch.id) * 0.08;
          if (!isLantern && sprites?.torchGlow) {
            ctx.globalAlpha = flicker;
            ctx.drawImage(sprites.torchGlow, sx - TORCH_CORE_RADIUS, sy - TORCH_CORE_RADIUS, TORCH_CORE_RADIUS * 2, TORCH_CORE_RADIUS * 2);
          } else {
            const rad = isLantern ? TORCH_CORE_RADIUS * 1.25 : TORCH_CORE_RADIUS;
            const glow = ctx.createRadialGradient(sx, sy, 2, sx, sy, rad);
            if (isLantern) {
              glow.addColorStop(0, "rgba(255, 240, 148, " + (0.28 * flicker).toFixed(3) + ")");
              glow.addColorStop(0.48, "rgba(182, 232, 165, " + (0.12 * flicker).toFixed(3) + ")");
              glow.addColorStop(1, "rgba(120, 200, 150, 0)");
            } else {
              glow.addColorStop(0, "rgba(255, 169, 85, " + (0.17 * flicker).toFixed(3) + ")");
              glow.addColorStop(0.45, "rgba(255, 146, 69, " + (0.08 * flicker).toFixed(3) + ")");
              glow.addColorStop(1, "rgba(255, 130, 60, 0)");
            }
            ctx.fillStyle = glow;
            ctx.fillRect(sx - rad, sy - rad, rad * 2, rad * 2);
          }
        }
        ctx.restore();
      }

      if (portalLights.some(l => l.glowColor)) {
        ctx.save();
        ctx.globalCompositeOperation = "screen";
        for (const light of portalLights) {
          if (!light.glowColor) continue;
          const sx = light.x - camX;
          const sy = light.y - camY;
          const r = light.glowColor === "angler" ? TILE * 2.1 : TILE * 1.8;
          const pulse = this.reduceMotion ? 0.9 : 0.78 + Math.sin(time * 4.5 + light.x * 0.1) * 0.22;
          const glow = ctx.createRadialGradient(sx, sy, 1, sx, sy, r);
          if (light.glowColor === "jelly") {
            glow.addColorStop(0, "rgba(126, 232, 255, " + (0.32 * pulse).toFixed(3) + ")");
            glow.addColorStop(0.55, "rgba(168, 126, 255, " + (0.15 * pulse).toFixed(3) + ")");
            glow.addColorStop(1, "rgba(96, 150, 255, 0)");
          } else {
            glow.addColorStop(0, "rgba(255, 238, 128, " + (0.42 * pulse).toFixed(3) + ")");
            glow.addColorStop(0.5, "rgba(255, 186, 68, " + (0.18 * pulse).toFixed(3) + ")");
            glow.addColorStop(1, "rgba(255, 148, 36, 0)");
          }
          ctx.fillStyle = glow;
          ctx.fillRect(sx - r, sy - r, r * 2, r * 2);
        }
        ctx.restore();
      }

      if (activeRespawns.length > 0) {
        ctx.save();
        ctx.globalCompositeOperation = "screen";
        for (const stele of activeRespawns) {
          const sx = stele.tx * TILE - camX + TILE / 2;
          const sy = stele.ty * TILE - camY + TILE / 2;
          const pulse = this.reduceMotion ? 0.8 : 0.7 + Math.sin(time * 3.4 + stele.id) * 0.3;
          if (sprites?.steleGlow) {
            ctx.globalAlpha = pulse;
            ctx.drawImage(sprites.steleGlow, sx - TILE * 1.9, sy - TILE * 1.9, TILE * 3.8, TILE * 3.8);
          } else {
            const glow = ctx.createRadialGradient(sx, sy, 2, sx, sy, TILE * 1.9);
            glow.addColorStop(0, "rgba(142, 255, 213, " + (0.18 * pulse).toFixed(3) + ")");
            glow.addColorStop(0.55, "rgba(95, 218, 181, " + (0.08 * pulse).toFixed(3) + ")");
            glow.addColorStop(1, "rgba(76, 190, 160, 0)");
            ctx.fillStyle = glow;
            ctx.fillRect(sx - TILE * 1.9, sy - TILE * 1.9, TILE * 3.8, TILE * 3.8);
          }
        }
        ctx.restore();
      }

      if (activeTotems.length > 0) {
        ctx.save();
        ctx.globalCompositeOperation = "screen";
        for (const totem of activeTotems) {
          const sx = totem.tx * TILE - camX + TILE / 2;
          const sy = totem.ty * TILE - camY + TILE / 2 - 6;
          const pulse = this.reduceMotion ? 0.85 : 0.78 + Math.sin(time * 4.2 + totem.id) * 0.22;
          const r = TILE * 3.2;
          const glow = ctx.createRadialGradient(sx, sy, 2, sx, sy, r);
          glow.addColorStop(0, "rgba(255, 240, 155, " + (0.55 * pulse).toFixed(3) + ")");
          glow.addColorStop(0.35, "rgba(255, 198, 72, " + (0.3 * pulse).toFixed(3) + ")");
          glow.addColorStop(1, "rgba(255, 168, 36, 0)");
          ctx.fillStyle = glow;
          ctx.fillRect(sx - r, sy - r, r * 2, r * 2);
        }
        ctx.restore();
      }
    },
  });
})();
