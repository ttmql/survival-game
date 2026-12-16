/* Placed fixtures, occlusion ghosts, creatures, player, projectiles and skill effects. */
(function () {
  "use strict";

  const { CONFIG, Renderer } = Wilds;
  const { TILE, VIEW_W, VIEW_H, CENTER_X, CENTER_Y, PLAYER } = Wilds._renderer;

  Object.assign(Renderer.prototype, {
    drawSummonerTarget(ctx, x, y, valid, radius) {
      ctx.save();
      ctx.translate(Math.round(x), Math.round(y));
      ctx.fillStyle = valid ? "rgba(52,244,151,.21)" : "rgba(255,69,93,.22)";
      ctx.strokeStyle = valid ? "#7df7a1" : "#ff646f";
      ctx.lineWidth = radius > 8 ? 1.5 : 2;
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      for (let side = 0; side < 4; side++) {
        ctx.beginPath();
        ctx.moveTo(radius - 3, 0);
        ctx.lineTo(radius + 3, 0);
        ctx.stroke();
        ctx.rotate(Math.PI / 2);
      }
      ctx.restore();
    },

    drawSummonerEffects(state, player, mobs, camX, camY) {
      const ctx = this.ctx;
      const time = state.time;
      const circle = (x, y, radius, color, alpha) => {
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.stroke();
      };
      ctx.save();
      ctx.lineWidth = 1.5;
      const x = Math.round(player.x - camX), y = Math.round(player.y - camY);

      if (state.channel) {
        const { channel } = state;
        const progress = (time - channel.start) / (channel.until - channel.start);
        circle(x, y, 15, "#a5e9ff", 0.7);
        ctx.globalAlpha = 0.75;
        ctx.strokeStyle = "#63bcff";
        ctx.beginPath();
        ctx.arc(x, y, 20, time * 2, time * 2 + Math.PI * 1.6);
        ctx.stroke();
        ctx.fillStyle = "#163346";
        ctx.fillRect(x - 14, y - 32, 28, 4);
        ctx.fillStyle = "#8ce0ff";
        ctx.fillRect(x - 14, y - 32, 28 * progress, 4);
        ctx.globalAlpha = 0.28 + progress * 0.3;
        ctx.fillRect(x - 4, y - 64, 8, 59);
      }
      if (state.barrierUntil > time) {
        ctx.globalAlpha = 0.27;
        ctx.fillStyle = "#ffe596";
        ctx.beginPath();
        ctx.arc(x, y - 9, 17, 0, Math.PI * 2);
        ctx.fill();
        circle(x, y - 9, 17, "#fff5ab", 0.82);
        circle(x, y - 9, 19 + Math.sin(time * 9), "#ffcf60", 0.48);
      }
      if (state.heal) {
        circle(x, y + 2, 11, "#80f9a0", 0.78);
        ctx.fillStyle = "#a2ffbc";
        for (let i = 0; i < 3; i++) {
          const rise = (time * 21 + i * 7) % 21;
          const px = x - 11 + i * 11, py = y - 8 - rise;
          ctx.fillRect(px - 3, py, 7, 1);
          ctx.fillRect(px, py - 3, 1, 7);
        }
      }
      if (state.ghostUntil > time) {
        for (let i = 0; i < 3; i++) {
          circle(x, y + 2, 9 + ((time * 25 + i * 5) % 17), "#9fceff", 0.55 - i * 0.13);
        }
      }

      for (const mob of mobs) {
        if (mob.dying || mob.portalFrozen || (!mob.summonerIgnite && !(mob.summonerWeakUntil > time))) continue;
        const mx = Math.round(mob.x - camX), my = Math.round(mob.y - camY);
        if (mx < -25 || my < -25 || mx > VIEW_W + 25 || my > VIEW_H + 25) continue;
        if (mob.summonerWeakUntil > time) {
          circle(mx, my + 1, 13, "#b88ef8", 0.82);
          circle(mx, my - 10 + Math.sin(time * 8) * 3, 5, "#d9b7ff", 0.58);
        }
        if (mob.summonerIgnite) {
          for (let i = 0; i < 4; i++) {
            const rise = (time * 29 + i * 5) % 20;
            const px = mx - 9 + i * 5, py = my - rise;
            ctx.globalAlpha = 1 - rise / 24;
            ctx.fillStyle = i % 2 ? "#ffb14c" : "#ff5938";
            ctx.fillRect(px, py, 3, 6);
            ctx.fillStyle = "#ffe493";
            ctx.fillRect(px + 1, py + 2, 1, 3);
          }
        }
      }

      for (const effect of state.bursts) {
        const px = effect.x - camX, py = effect.y - camY;
        if (px < -35 || py < -35 || px > VIEW_W + 35 || py > VIEW_H + 35) continue;
        const progress = (time - effect.start) / (effect.until - effect.start);
        const color = Wilds.SUMMONER_SPELLS[effect.id].color;
        circle(px, py, 5 + progress * 23, color, 1 - progress);
        if (effect.id === "smite" || effect.id === "teleport") {
          ctx.globalAlpha = 0.85 * (1 - progress);
          ctx.strokeStyle = color;
          ctx.lineWidth = effect.id === "smite" ? 4 : 3;
          ctx.beginPath();
          ctx.moveTo(px - 6, py - 67);
          ctx.lineTo(px + 3, py - 36);
          ctx.lineTo(px - 5, py - 22);
          ctx.lineTo(px, py);
          ctx.stroke();
        } else {
          ctx.fillStyle = color;
          for (let i = 0; i < 8; i++) {
            const angle = i * Math.PI / 4;
            ctx.fillRect(px + Math.cos(angle) * (7 + progress * 22), py + Math.sin(angle) * (7 + progress * 22), 2, 2);
          }
        }
      }
      ctx.restore();
    },

    drawGoldSlash(slash, camX, camY, time) {
      if (!slash || time - slash.start >= 0.32) return;
      const c = this.ctx, t = (time - slash.start) / 0.32;
      c.save();
      c.translate(slash.x - camX, slash.y - camY);
      c.rotate(Math.atan2(slash.dy, slash.dx));
      c.globalAlpha = 1 - t;
      c.fillStyle = "#ffbc294d";
      c.fillRect(TILE / 2, -1.5 * TILE, 5 * TILE, 3 * TILE);
      c.beginPath();
      c.rect(TILE / 2, -1.5 * TILE, 5 * TILE, 3 * TILE);
      c.clip();
      const edge = TILE * (1.2 + 4.5 * t);
      for (const [color, width] of [["#ffaf24", 7], ["#fff6b5", 2]]) {
        c.beginPath(); c.moveTo(edge - 16, -1.5 * TILE);
        c.quadraticCurveTo(edge + 16, 0, edge - 16, 1.5 * TILE);
        c.lineWidth = width; c.strokeStyle = color; c.stroke();
      }
      c.restore();
    },

    drawWaterJet(jet, camX, camY) {
      if (!jet) return;
      const c = this.ctx;
      c.save();
      c.globalAlpha = Math.min(1, jet.life * 6);
      c.translate(jet.x - camX, jet.y - camY);
      c.rotate(Math.atan2(jet.endY - jet.y, jet.endX - jet.x));
      const len = Math.hypot(jet.endX - jet.x, jet.endY - jet.y);
      for (let i = 0; i < len; i += 1.5) {
        const wave = Math.sin(i * 0.25 + jet.life * 55);
        c.fillStyle = "#46bafa75";
        c.fillRect(i, wave - 2.5, 2, 5 + wave);
        if (wave > 0.4) { c.fillStyle = "#c6faff"; c.fillRect(i, wave - 2, 2, 1); }
        if (i % 9 === 0) { c.fillStyle = "#91deff"; c.fillRect(i, 5 * Math.sin(i + jet.life * 21), 2, 2); }
      }
      for (let i = 0; i < 14; i++) {
        const r = 3 + (i * 7 + jet.life * 43) % 10;
        c.fillStyle = i % 2 ? "#c4faff" : "#51baff";
        c.fillRect(len + r * Math.cos(i * 4), r * Math.sin(i * 4), 2, 2);
      }
      c.restore();
    },

    drawFireBreaths(mobs, camX, camY, time) {
      const c = this.ctx;
      for (const mob of mobs) {
        const breath = mob.fireBreath;
        if (mob.dying || !breath || breath.length <= 0) continue;
        const len = breath.length;
        if (len <= 1) continue;
        const maxLength = breath.maxLength || 140;
        const startHalf = breath.startHalfWidth ?? 3;
        const endHalf = breath.endHalfWidth ?? 14;
        const fade = Math.min(1, (breath.duration - breath.elapsed) / 0.15);
        c.save();
        c.globalAlpha = Math.max(0.15, fade);
        c.translate(mob.x + breath.dx * 6 - camX, mob.y - 10 + breath.dy * 2 - camY);
        c.rotate(Math.atan2(breath.dy, breath.dx));
        for (let i = 2; i <= len; i += 4) {
          const dRatio = i / maxLength;
          const tip = len > 8 ? Math.min(1, (len - i + 4) / 10) : 1;
          const wobble = Math.sin(i * 0.28 - time * 26) * (0.8 + dRatio * 2.2);
          const half = (startHalf + dRatio * (endHalf - startHalf)) * (0.65 + 0.35 * tip);
          c.fillStyle = "#d93b18cc";
          c.fillRect(i - 2, wobble - half, 5, half * 2);
          c.fillStyle = "#ff8b24ee";
          c.fillRect(i - 1, wobble * 0.7 - half * 0.7, 4, half * 1.4);
          if (i < len * 0.78) {
            const coreHalf = Math.max(1.2, half * 0.36);
            c.fillStyle = "#fff199";
            c.fillRect(i, wobble * 0.4 - coreHalf, 3, coreHalf * 2);
          }
        }
        for (let k = 0; k < 6; k++) {
          const dist = Math.min(len, ((k * 23 + time * 140) % len));
          const localHalf = startHalf + (dist / maxLength) * (endHalf - startHalf);
          const spread = (((k * 37 + time * 80) % 20) / 10 - 1) * localHalf;
          c.fillStyle = k % 2 ? "#ffe57a" : "#ff621f";
          c.fillRect(dist, spread, 2, 2);
        }
        c.restore();
      }
    },

    drawGiftImage(x, y, radius, alpha = 1) {
      const ctx = this.ctx; ctx.save(); ctx.globalAlpha = alpha; ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.clip();
      ctx.fillStyle = "#fff"; ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
      if (this.blgImage?.complete && this.blgImage.naturalWidth) {
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(this.blgImage, x - radius, y - radius, radius * 2, radius * 2);
      }
      ctx.restore();
    },

    getPortalSprites() {
      if (this.portalSprites || typeof document === "undefined") return this.portalSprites;
      const palette = Wilds.PORTAL_PALETTE;
      const makeDisc = () => {
        const r = 64, size = r * 2;
        const canvas = document.createElement("canvas");
        canvas.width = size; canvas.height = size;
        const c = canvas.getContext("2d");
        const grad = c.createRadialGradient(r, r, 2, r, r, r);
        grad.addColorStop(0, palette.core);
        grad.addColorStop(0.7, palette.body);
        grad.addColorStop(1, palette.edge);
        c.fillStyle = grad;
        c.beginPath(); c.arc(r, r, r, 0, Math.PI * 2); c.fill();
        return canvas;
      };
      const makeGlow = () => {
        const r = 64, size = r * 2;
        const canvas = document.createElement("canvas");
        canvas.width = size; canvas.height = size;
        const c = canvas.getContext("2d");
        const grad = c.createRadialGradient(r, r, 0, r, r, r);
        grad.addColorStop(0, "rgba(31,77,174,0)");
        grad.addColorStop(0.5, "rgba(31,77,174,0)");
        grad.addColorStop(0.56, "rgba(99,150,229,0.9)");
        grad.addColorStop(0.74, "rgba(30,72,159,0.38)");
        grad.addColorStop(1, "rgba(19,49,117,0)");
        c.fillStyle = grad;
        c.beginPath(); c.arc(r, r, r, 0, Math.PI * 2); c.fill();
        return canvas;
      };
      this.portalSprites = { disc: makeDisc(), glow: makeGlow() };
      return this.portalSprites;
    },

    drawPortalDisc(x, y, radius, age, flash, rimOnly = false) {
      const ctx = this.ctx, palette = Wilds.PORTAL_PALETTE;
      const sprites = this.getPortalSprites();
      ctx.save(); ctx.translate(x, y); ctx.rotate(age * 2.8);
      if (!rimOnly) {
        if (sprites?.disc) {
          ctx.drawImage(sprites.disc, -radius, -radius, radius * 2, radius * 2);
        } else {
          const glow = ctx.createRadialGradient(0, 0, 1, 0, 0, radius);
          glow.addColorStop(0, palette.core); glow.addColorStop(0.7, palette.body); glow.addColorStop(1, palette.edge);
          ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, 0, radius, 0, Math.PI * 2); ctx.fill();
        }
      }
      // Smooth rim illumination and a few broken wave rings make rotation visible.
      const rim = ctx.createLinearGradient(-radius, 0, radius, 0);
      rim.addColorStop(0, palette.body); rim.addColorStop(0.65, palette.edge); rim.addColorStop(1, flash ? palette.glow : palette.edge);
      ctx.strokeStyle = rim; ctx.lineWidth = flash ? 2 : 1;
      ctx.beginPath(); ctx.arc(0, 0, radius - 1, 0, Math.PI * 2); ctx.stroke();
      if (flash && rimOnly) {
        ctx.save(); ctx.globalCompositeOperation = "screen";
        const lightRadius = radius * 1.8;
        if (sprites?.glow) {
          ctx.drawImage(sprites.glow, -lightRadius, -lightRadius, lightRadius * 2, lightRadius * 2);
        } else {
          const light = ctx.createRadialGradient(0, 0, 0, 0, 0, lightRadius);
          light.addColorStop(0, "rgba(31,77,174,0)");
          light.addColorStop(0.5, "rgba(31,77,174,0)");
          light.addColorStop(0.56, "rgba(99,150,229,0.9)");
          light.addColorStop(0.74, "rgba(30,72,159,0.38)");
          light.addColorStop(1, "rgba(19,49,117,0)");
          ctx.fillStyle = light; ctx.beginPath(); ctx.arc(0, 0, lightRadius, 0, Math.PI * 2); ctx.fill();
        }
        ctx.strokeStyle = "#80a9e5"; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(0, 0, radius - 1, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
      ctx.save(); ctx.lineWidth = 0.8;
      ctx.strokeStyle = flash ? "rgba(44,76,140,0.7)" : "rgba(24,45,91,0.7)";
      for (let i = 0; i < 3; i++) {
        const waveRadius = radius * (0.28 + i * 0.22 + Math.sin(age * 2 + i) * 0.025);
        const start = i * 2.1 + age * (i % 2 ? -0.4 : 0.3);
        ctx.beginPath(); ctx.ellipse(0, 0, waveRadius, waveRadius * 0.92, i * 0.2, start, start + Math.PI * 1.35); ctx.stroke();
      }
      ctx.restore();
      ctx.restore();
    },

    drawPortals(effects, camX, camY, rimOnly) {
      for (const cast of effects) for (const end of cast.ends) {
        const x = end.x - camX, y = end.y - camY;
        if (x < -40 || x > VIEW_W + 40 || y < -40 || y > VIEW_H + 40) continue;
        this.ctx.save();
        this.drawPortalDisc(x, y, cast.radius, cast.age, cast.age >= Wilds.PORTAL_TIMING.PREPARE, rimOnly);
        this.ctx.restore();
      }
    },

    drawPortalPreview(target, camX, camY, time) {
      const ctx = this.ctx;
      for (const end of [target.origin, target]) {
        const x = end.x - camX, y = end.y - camY;
        ctx.save(); ctx.globalAlpha = 0.42;
        this.drawPortalDisc(x, y, target.radius, time, false);
        ctx.globalAlpha = 0.95; ctx.lineWidth = 1.5;
        ctx.strokeStyle = target.valid ? "#7df7a1" : "#ff646f";
        ctx.setLineDash([3, 2]); ctx.beginPath(); ctx.arc(x, y, target.radius, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
    },

    drawPortalSilhouette(draw, x, y) {
      if (!this.portalSpriteCanvas) {
        this.portalSpriteCanvas = document.createElement("canvas"); this.portalOutlineCanvas = document.createElement("canvas");
        for (const canvas of [this.portalSpriteCanvas, this.portalOutlineCanvas]) { canvas.width = 64; canvas.height = 64; }
      }
      const original = this.ctx, sprite = this.portalSpriteCanvas.getContext("2d"), outline = this.portalOutlineCanvas.getContext("2d");
      sprite.clearRect(0, 0, 64, 64); outline.clearRect(0, 0, 64, 64);
      sprite.save(); sprite.translate(32 - x, 44 - y);
      try { this.ctx = sprite; draw(); } finally { this.ctx = original; sprite.restore(); }
      outline.save();
      for (const [dx, dy] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]) outline.drawImage(this.portalSpriteCanvas, dx, dy);
      outline.globalCompositeOperation = "destination-out"; outline.drawImage(this.portalSpriteCanvas, 0, 0);
      outline.globalCompositeOperation = "source-in"; outline.fillStyle = Wilds.PORTAL_PALETTE.edge; outline.fillRect(0, 0, 64, 64);
      outline.restore();
      original.drawImage(this.portalOutlineCanvas, x - 32, y - 44);
    },

    drawPortalUnits(player, mobs, camX, camY, time) {
      const ctx = this.ctx;
      for (const mob of mobs) {
        if (!mob.portalFrozen || mob.dying) continue;
        const x = Math.round(mob.x - camX), y = Math.round(mob.y - camY);
        if (x < -40 || x > VIEW_W + 40 || y < -40 || y > VIEW_H + 40) continue;
        ctx.save(); ctx.translate(x, y);
        this.drawPortalSilhouette(() => this.drawMobBody({ ...mob, blinkFlash: 0 }, time), 0, 0);
        ctx.restore();
      }
      if (player.portalFrozen) this.drawPortalSilhouette(() => this.drawPlayer(player, true), this.playerScreenX, this.playerScreenY);
    },

    drawGiftPreview(target, camX, camY) {
      const ctx = this.ctx, x = target.x - camX, y = target.y - camY;
      ctx.save(); ctx.beginPath(); ctx.arc(x, y, 2, 0, Math.PI * 2);
      ctx.fillStyle = target.valid ? "#65f1ab" : "#fa6e79"; ctx.fill();
      ctx.strokeStyle = "#17332a"; ctx.lineWidth = 0.75; ctx.stroke(); ctx.restore();
    },

    drawGiftEffects(effects, camX, camY) {
      for (const effect of effects) {
        if (effect.age < effect.airTime) {
          const t = effect.age / effect.airTime, x = effect.startX + (effect.x - effect.startX) * t - camX, y = effect.startY + (effect.y - effect.startY) * t - camY - Math.sin(t * Math.PI) * 35;
          this.ctx.save(); this.ctx.translate(x, y); this.ctx.rotate(t * 3); this.ctx.fillStyle = "#10c3cf"; this.ctx.fillRect(-4, -4, 8, 8); this.ctx.fillStyle = "#ed4e7a"; this.ctx.fillRect(-1, -4, 2, 8); this.ctx.restore();
        } else this.drawGiftImage(effect.x - camX, effect.y - camY, effect.radius, Math.min(1, (effect.airTime + 5 - effect.age) / 0.5));
      }
    },

    drawPlacedObjects(objects, camX, camY, time) {
      const ctx = this.ctx;
      const ordered = objects.filter(o => o.type !== "roof" && o.type !== "wood_floor" && o.type !== "driftwood")
        .sort((a, b) => a.ty - b.ty || a.tx - b.tx || Number(a.type === "torch") - Number(b.type === "torch"));
      for (const object of ordered) {
        const x = Math.round(object.tx * TILE - camX), y = Math.round(object.ty * TILE - camY);
        if (x > VIEW_W + TILE || y > VIEW_H + 40 || x + TILE < -TILE || y + TILE < -40) continue;
        if (Wilds.Buildings.isBlocking(object) && object.type !== "tree") {
          ctx.fillStyle = "rgba(10, 18, 12, 0.3)";
          ctx.beginPath(); ctx.ellipse(x + 10, y + 17, 8, 2.4, 0, 0, Math.PI * 2); ctx.fill();
        }
        this.drawFixedObject(object, camX, camY, time);
      }
      this.drawOccludedFixtures(objects, camX, camY, time);
    },

    drawFixedObject(object, camX, camY, time) {
      const x = Math.round(object.tx * TILE - camX), y = Math.round(object.ty * TILE - camY);
      if (object.type === "tree") this.drawTree(object.tx, object.ty, x, y, this.world.seed);
      else if (["wall", "dungeon_wall", "monster_cage", "wood_door", "wood_fence", "fence_gate"].includes(object.type)) this.drawBuilding(object, x, y);
      else if (object.type === "workbench") this.drawPlacedWorkbench(x, y);
      else if (object.type === "torch") {
        const solid = this.buildingsAt(object.tx, object.ty).find(Wilds.Buildings.isBlocking);
        this.drawPlacedTorch(x, y - (solid ? Wilds.Buildings.height(solid) : 0), time, object.id);
      } else if (object.type === "stele") this.drawPlacedStele(x, y);
      else if (object.type === "respawn_stele") this.drawPlacedRespawnStele(x, y, time, object.active, object.id);
      else if (object.type === "bed") this.drawPlacedBed(x, y);
      else if (object.type === "storage_chest") this.drawPlacedChest(x, y);
      else if (object.type === "furnace") this.drawPlacedFurnace(x, y);
      else if (object.type === "wood_floor" || object.type === "driftwood") this.drawFloors([object], camX, camY);
      else if (object.type === "roof") this.drawRoofModel(x, y - Wilds.Buildings.WALL_HEIGHT);
    },

    fixtureBounds(object) {
      let height = Wilds.Buildings.height(object);
      if (object.type === "tree") return {
        left: object.tx * TILE - 1, right: (object.tx + 1) * TILE + 2,
        top: object.ty * TILE - height, bottom: (object.ty + 1) * TILE + 2,
      };
      if (object.type === "torch") {
        const solid = this.buildingsAt(object.tx, object.ty).find(Wilds.Buildings.isBlocking);
        height = (solid ? Wilds.Buildings.height(solid) : 0) + 3;
      }
      return {
        left: object.tx * TILE, right: (object.tx + 1) * TILE,
        top: object.ty * TILE - height, bottom: (object.ty + 1) * TILE,
      };
    },

    occludingFixtures(object, objects) {
      if (!this.viewerRoom && this.roomIndex?.at(object.tx, object.ty)) return [];
      const a = this.fixtureBounds(object);
      return objects.filter(front => {
        if (front.ty <= object.ty || front.type === "roof" || front.type === "wood_floor" || front.type === "driftwood") return false;
        const b = this.fixtureBounds(front);
        return b.left < a.right && b.right > a.left && b.top < a.bottom && b.bottom > a.top;
      });
    },

    drawOccludedFixtures(objects, camX, camY, time) {
      const ctx = this.ctx;
      const visible = objects.filter(o => o.type !== "roof" && o.tx * TILE > camX - TILE &&
        o.tx * TILE < camX + VIEW_W + TILE && o.ty * TILE > camY - TILE && o.ty * TILE < camY + VIEW_H + 40);
      const foregroundTiles = new Map();
      for (const object of visible) {
        if (object.type === "wood_floor" || object.type === "driftwood") continue;
        const key = `${object.tx},${object.ty}`;
        if (!foregroundTiles.has(key)) foregroundTiles.set(key, []);
        foregroundTiles.get(key).push(object);
      }
      this.occlusionGhostCount = 0;
      for (const object of visible) {
        const candidates = Wilds.Buildings.fixturesInTiles(foregroundTiles,
          object.tx - 1, object.ty + 1, object.tx + 1, object.ty + 2);
        if (!candidates.length) continue;
        const occluders = this.occludingFixtures(object, candidates);
        if (!occluders.length) continue;
        if (!this.fixtureGhostCanvas) {
          this.fixtureGhostCanvas = document.createElement("canvas");
          this.fixtureMaskCanvas = document.createElement("canvas");
          for (const canvas of [this.fixtureGhostCanvas, this.fixtureMaskCanvas]) {
            canvas.width = VIEW_W; canvas.height = VIEW_H;
          }
        }
        const ghost = this.fixtureGhostCanvas.getContext("2d"), mask = this.fixtureMaskCanvas.getContext("2d");
        ghost.clearRect(0, 0, VIEW_W, VIEW_H); mask.clearRect(0, 0, VIEW_W, VIEW_H);
        try {
          this.ctx = mask;
          for (const front of occluders) this.drawFixedObject(front, camX, camY, time);
          this.ctx = ghost; this.drawFixedObject(object, camX, camY, time);
          ghost.globalCompositeOperation = "destination-in";
          ghost.drawImage(this.fixtureMaskCanvas, 0, 0);
          ghost.globalCompositeOperation = "source-over";
        } finally { this.ctx = ctx; }
        ctx.save(); ctx.globalAlpha = 0.28;
        ctx.drawImage(this.fixtureGhostCanvas, 0, 0); ctx.restore();
        this.occlusionGhostCount++;
      }
    },

    drawPlacementPreview(target, camX, camY, time) {
      const ctx = this.ctx, object = target.object;
      this.previewFixture = object;
      try {
        ctx.save(); ctx.globalAlpha = target.valid ? 0.42 : 0.22;
        this.drawFixedObject(object, camX, camY, time);
        ctx.restore();
      } finally { this.previewFixture = null; }
      ctx.save(); ctx.lineWidth = 1;
      const color = target.valid ? "#a7efd1" : "#f18b7e";
      ctx.strokeStyle = color; ctx.fillStyle = target.valid ? "rgba(128,238,190,0.09)" : "rgba(241,112,96,0.13)";
      for (const tile of object.tiles) {
        const x = Math.round(tile.tx * TILE - camX), y = Math.round(tile.ty * TILE - camY);
        ctx.fillRect(x, y, TILE, TILE); ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
      }
      ctx.setLineDash([2, 2]); ctx.beginPath();
      ctx.moveTo(Math.round(object.tx * TILE - camX + 10), Math.round(object.ty * TILE - camY + 10));
      const lift = object.type === "roof" ? Wilds.Buildings.WALL_HEIGHT : Wilds.Buildings.height(object);
      ctx.lineTo(Math.round(object.tx * TILE - camX + 10), Math.round(object.ty * TILE - camY + 10 - lift));
      ctx.stroke(); ctx.restore();
    },

    drawFloors(objects, camX, camY) {
      const ctx = this.ctx;
      for (const o of objects) {
        if (o.type !== "wood_floor" && o.type !== "driftwood") continue;
        const x = Math.round(o.tx * TILE - camX), y = Math.round(o.ty * TILE - camY);
        if (x >= VIEW_W || y >= VIEW_H || x <= -TILE || y <= -TILE) continue;
        if (o.itemId === "marble_floor") {
          ctx.save(); ctx.translate(x, y);
          if ((o.tx + o.ty) % 2) { ctx.translate(TILE, 0); ctx.scale(-1, 1); }
          ctx.fillStyle = "#939ea4"; ctx.fillRect(0, 0, TILE, TILE);
          ctx.fillStyle = "#efefe7"; ctx.fillRect(0, 0, 19, 19);
          ctx.fillStyle = "#fffef8"; ctx.fillRect(0, 0, 19, 1); ctx.fillRect(0, 0, 1, 19);
          ctx.strokeStyle = "#bec9cd"; ctx.beginPath(); ctx.moveTo(0, 15); ctx.lineTo(8, 10);
          ctx.lineTo(10, 5); ctx.lineTo(18, 0); ctx.moveTo(8, 10); ctx.lineTo(14, 12); ctx.lineTo(19, 8);
          ctx.stroke(); ctx.restore(); continue;
        }
        if (o.type === "driftwood") {
          ctx.fillStyle = "#5a3c28"; ctx.fillRect(x, y, TILE, TILE);
          for (let col = 0; col < 4; col++) { ctx.fillStyle = col % 2 ? "#a67e50" : "#bd9765"; ctx.fillRect(x + col * 5 + 1, y, 4, TILE); }
          ctx.fillStyle = "#ddc695"; ctx.fillRect(x, y + 3, TILE, 2); ctx.fillRect(x, y + 15, TILE, 2); continue;
        }
        ctx.fillStyle = "#a97b48"; ctx.fillRect(x, y, TILE, TILE);
        for (let row = 0; row < 4; row++) {
          ctx.fillStyle = row % 2 ? "#bf9259" : "#b48750";
          ctx.fillRect(x + 1, y + row * 5 + 1, 18, 3);
          ctx.fillStyle = "#765031";
          ctx.fillRect(x, y + row * 5, TILE, 1);
          ctx.fillRect(x + (row % 2 ? 7 : 14), y + row * 5, 1, 5);
        }
      }
    },

    drawBuilding(object, x, y) {
      const ctx = this.ctx, B = Wilds.Buildings;
      if (object.type === "monster_cage") {
        ctx.fillStyle = "#191527"; ctx.fillRect(x + 1, y - 4, 18, 23);
        ctx.fillStyle = "#ab43ef"; ctx.fillRect(x + 5, y + 2, 10, 10);
        ctx.fillStyle = "#ffe395"; ctx.fillRect(x + 7, y + 4, 6, 5);
        ctx.fillStyle = "#82778f";
        for (let i = 2; i < 20; i += 5) ctx.fillRect(x + i, y - 3, 2, 21);
        for (const j of [-4, 0, 15]) ctx.fillRect(x + 1, y + j, 18, 2);
        return;
      }
      if (object.type === "dungeon_wall") {
        const top = y - B.WALL_HEIGHT;
        ctx.fillStyle = "#211d30"; ctx.fillRect(x, top, TILE, TILE + B.WALL_HEIGHT);
        ctx.fillStyle = "#554963"; ctx.fillRect(x + 1, top + 1, 18, 16);
        ctx.fillStyle = "#827387"; ctx.fillRect(x + 2, top + 1, 16, 2);
        for (let j = 0; j < 3; j++) {
          ctx.fillStyle = j % 2 ? "#443850" : "#51455b";
          ctx.fillRect(x + 1, y + 1 + j * 6, 18, 5);
          ctx.fillStyle = "#201b29"; ctx.fillRect(x + (j % 2 ? 5 : 13), y + j * 6, 1, 6);
        }
        ctx.strokeStyle = "#bf955d"; ctx.beginPath();
        ctx.moveTo(x + 10, top + 4); ctx.lineTo(x + 14, top + 10); ctx.lineTo(x + 10, top + 14);
        ctx.lineTo(x + 6, top + 10); ctx.closePath(); ctx.stroke();
        return;
      }
      if (object.type === "wall") {
        const h = B.WALL_HEIGHT;
        ctx.fillStyle = "#797d74"; ctx.fillRect(x, y - h, TILE, TILE + h);
        ctx.fillStyle = "#b9bbab"; ctx.fillRect(x + 1, y - h, 18, 18);
        ctx.fillStyle = "#979e8f"; ctx.fillRect(x + 2, y - h + 2, 16, 14);
        ctx.fillStyle = "#62685e";
        for (let row = 0; row < 3; row++) {
          ctx.fillRect(x, y + row * 6, TILE, 1);
          ctx.fillRect(x + (row % 2 ? 6 : 13), y + row * 6, 1, 6);
        }
        ctx.fillRect(x, y - h, 1, TILE + h); ctx.fillRect(x + 19, y - h, 1, TILE + h);
        return;
      }
      const at = (tx, ty) => this.buildingsAt(tx, ty);
      const isFence = object.type !== "wood_door";
      const h = isFence ? B.FENCE_HEIGHT : B.WALL_HEIGHT;
      const post = (px, py) => {
        ctx.fillStyle = "#714b2c"; ctx.fillRect(px - 2, py - h, 4, h + 2);
        ctx.fillStyle = "#c59a5d"; ctx.fillRect(px - 1, py - h, 2, 3);
      };
      const rail = (x1, y1, x2, y2) => {
        ctx.strokeStyle = "#b48950"; ctx.lineWidth = 2;
        for (const lift of [3, 8]) {
          ctx.beginPath(); ctx.moveTo(x1, y1 - lift); ctx.lineTo(x2, y2 - lift); ctx.stroke();
        }
      };
      if (object.type === "wood_fence") {
        const c = B.connections(object, at);
        for (const [on, dx, dy] of [[c.left, -10, 0], [c.right, 10, 0], [c.up, 0, -10], [c.down, 0, 10]]) {
          if (on) rail(x + 10, y + 10, x + 10 + dx, y + 10 + dy);
        }
        post(x + 10, y + 10);
        return;
      }
      const { horizontal, near } = B.doorPose(object, at);
      const hingeX = x + (horizontal ? (near ? 1 : 19) : (object.open ? 1 : 10));
      const hingeY = y + (horizontal ? (object.open ? 1 : 10) : (near ? 1 : 19));
      const endX = object.open ? (horizontal ? hingeX : x + 19) : (horizontal ? x + (near ? 19 : 1) : 10 + x);
      const endY = object.open ? (horizontal ? y + 19 : hingeY) : (horizontal ? y + 10 : y + (near ? 19 : 1));
      if (isFence) {
        rail(hingeX, hingeY, endX, endY); post(hingeX, hingeY); post(endX, endY);
      } else {
        ctx.fillStyle = "#a87941";
        ctx.beginPath(); ctx.moveTo(hingeX, hingeY); ctx.lineTo(endX, endY);
        ctx.lineTo(endX, endY - h); ctx.lineTo(hingeX, hingeY - h); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = "#593c24"; ctx.lineWidth = 2; ctx.stroke();
        for (const t of [0.25, 0.5, 0.75]) {
          const px = hingeX + (endX - hingeX) * t, py = hingeY + (endY - hingeY) * t;
          ctx.beginPath(); ctx.moveTo(px, py - h + 2); ctx.lineTo(px, py - 1); ctx.stroke();
        }
        ctx.fillStyle = "#efd18c"; ctx.fillRect(Math.round(hingeX + (endX - hingeX) * 0.8), Math.round(hingeY + (endY - hingeY) * 0.8 - 8), 2, 2);
        post(hingeX, hingeY);
      }
    },

    drawRoofs(objects, camX, camY) {
      const ctx = this.ctx, h = Wilds.Buildings.WALL_HEIGHT;
      const roofs = objects.filter(o => {
        if (o.type !== "roof") return false;
        const x = Math.round(o.tx * TILE - camX), y = Math.round(o.ty * TILE - camY) - h;
        return x < VIEW_W && y < VIEW_H && x > -TILE && y > -TILE;
      }).sort((a, b) => a.ty - b.ty || a.tx - b.tx);
      for (const transparent of [false, true]) {
        for (const o of roofs) {
          if (this.transparentRoofTiles.has(`${o.tx},${o.ty}`) !== transparent) continue;
          const x = Math.round(o.tx * TILE - camX), y = Math.round(o.ty * TILE - camY);
          ctx.save(); ctx.globalAlpha = transparent ? Wilds.Buildings.ROOF_INTERIOR_ALPHA : 1;
          this.drawRoofModel(x, y - h);
          ctx.restore();
        }
      }
    },

    drawRoofModel(x, y) {
      const ctx = this.ctx;
      ctx.fillStyle = "#795248"; ctx.fillRect(x, y, TILE, TILE);
      for (let row = 0; row < 4; row++) {
        const py = y + row * 5, offset = row % 2 ? -5 : 0;
        for (let col = offset; col < TILE; col += 10) {
          const left = Math.max(0, col), right = Math.min(TILE, col + 10);
          const width = right - left; if (width <= 0) continue;
          ctx.fillStyle = row % 2 ? "#a16f5c" : "#a97660"; ctx.fillRect(x + left, py, width, 4);
          ctx.fillStyle = "#b88a70"; ctx.fillRect(x + left, py, width, 1);
          ctx.fillStyle = "#8e604f"; ctx.fillRect(x + left, py + 3, width, 1);
          ctx.fillStyle = "#634b43"; ctx.fillRect(x + left, py + 4, width, 1);
          if (col >= 0) { ctx.fillStyle = "#80584b"; ctx.fillRect(x + col, py + 1, 1, 3); }
          if (col + 4 >= 0 && col + 4 < TILE) { ctx.fillStyle = "#b18068"; ctx.fillRect(x + col + 4, py + 2, 2, 1); }
        }
      }
    },

    drawPlacedWorkbench(x, y) {
      const ctx = this.ctx;
      ctx.fillStyle = "#3a2717";
      ctx.fillRect(x + 2, y + 5, 16, 3);
      ctx.fillRect(x + 3, y + 8, 2, 8);
      ctx.fillRect(x + 15, y + 8, 2, 8);
      ctx.fillStyle = "#9b6a3d";
      ctx.fillRect(x + 3, y + 5, 14, 2);
      ctx.fillStyle = "#c28c53";
      ctx.fillRect(x + 3, y + 4, 14, 1);
      ctx.fillStyle = "#694529";
      ctx.fillRect(x + 4, y + 8, 1, 6);
      ctx.fillRect(x + 15, y + 8, 1, 6);
      ctx.fillStyle = "#c7c2ac";
      ctx.fillRect(x + 11, y + 2, 5, 2);
      ctx.fillStyle = "#eee6c9";
      ctx.fillRect(x + 12, y + 2, 2, 1);
      ctx.fillStyle = "#6f4b2d";
      ctx.fillRect(x + 10, y + 3, 1, 1);
    },

    drawPlacedTorch(x, y, time, id) {
      const ctx = this.ctx;
      const flicker = this.reduceMotion ? 0 : Math.sin(time * 9 + id * 1.4);
      const flameX = x + 10;
      const flameY = y + 2 + Math.round(flicker * 0.6);

      ctx.fillStyle = "#3a2414";
      ctx.fillRect(x + 9, y + 7, 2, 9);
      ctx.fillStyle = "#8a5932";
      ctx.fillRect(x + 10, y + 7, 1, 8);
      ctx.fillStyle = "#d75d25";
      ctx.fillRect(flameX - 3, flameY + 2, 6, 5);
      ctx.fillStyle = "#f0a33a";
      ctx.fillRect(flameX - 2, flameY, 4, 5);
      ctx.fillStyle = "#ffe089";
      ctx.fillRect(flameX - 1, flameY - 2, 2, 3);
    },

    drawPlacedStele(x, y) {
      const ctx = this.ctx;

      ctx.fillStyle = "#26291f";
      ctx.fillRect(x + 1, y + 17, 18, 3);
      ctx.fillRect(x + 3, y + 14, 14, 3);
      ctx.fillStyle = "#66695b";
      ctx.fillRect(x + 2, y + 16, 16, 2);
      ctx.fillRect(x + 4, y + 13, 12, 2);
      ctx.fillStyle = "#a3a28f";
      ctx.fillRect(x + 4, y + 13, 12, 1);
      ctx.fillStyle = "#4d5045";
      ctx.fillRect(x + 2, y + 18, 16, 1);

      ctx.fillStyle = "#22251f";
      ctx.fillRect(x + 3, y - 10, 14, 25);
      ctx.fillRect(x + 4, y - 13, 12, 3);
      ctx.fillRect(x + 5, y - 15, 10, 2);
      ctx.fillStyle = "#777a6b";
      ctx.fillRect(x + 4, y - 10, 12, 23);
      ctx.fillRect(x + 5, y - 12, 10, 2);
      ctx.fillStyle = "#858777";
      ctx.fillRect(x + 5, y - 9, 10, 21);
      ctx.fillStyle = "#a6a794";
      ctx.fillRect(x + 5, y - 9, 1, 21);
      ctx.fillRect(x + 5, y - 13, 8, 1);
      ctx.fillStyle = "#5a5e50";
      ctx.fillRect(x + 14, y - 9, 1, 21);
      ctx.fillStyle = "#474a40";
      ctx.fillRect(x + 13, y + 10, 1, 2);

      ctx.fillStyle = "#4b4f43";
      ctx.fillRect(x + 6, y - 7, 1, 17);
      ctx.fillRect(x + 13, y - 7, 1, 17);
      ctx.fillRect(x + 6, y - 7, 8, 1);
      ctx.fillRect(x + 7, y + 2, 6, 1);
      ctx.fillStyle = "#3d4137";
      ctx.fillRect(x + 8, y - 4, 4, 1);
      ctx.fillRect(x + 8, y - 2, 3, 1);
      ctx.fillRect(x + 8, y, 4, 1);
      ctx.fillRect(x + 7, y + 4, 5, 1);
      ctx.fillRect(x + 8, y + 6, 3, 1);
      ctx.fillRect(x + 7, y + 8, 4, 1);
      ctx.fillRect(x + 10, y + 10, 2, 1);

      ctx.fillStyle = "#555a4b";
      ctx.fillRect(x + 8, y - 11, 4, 3);
      ctx.fillStyle = "#b7b49e";
      ctx.fillRect(x + 9, y - 11, 2, 1);
      ctx.fillStyle = "#3d4137";
      ctx.fillRect(x + 9, y - 9, 2, 1);

      ctx.fillStyle = "#5d6153";
      ctx.fillRect(x + 12, y - 6, 1, 3);
      ctx.fillRect(x + 11, y - 3, 1, 2);
      ctx.fillRect(x + 12, y + 1, 1, 1);
      ctx.fillStyle = "#9b9a88";
      ctx.fillRect(x + 4, y + 7, 1, 2);
      ctx.fillStyle = "#53663f";
      ctx.fillRect(x + 3, y + 12, 3, 2);
      ctx.fillRect(x + 15, y + 12, 2, 2);
      ctx.fillStyle = "#708552";
      ctx.fillRect(x + 4, y + 12, 1, 1);
      ctx.fillRect(x + 14, y + 13, 1, 1);
    },

    drawPlacedRespawnStele(x, y, time, active, id) {
      const ctx = this.ctx;
      const pulse = active && !this.reduceMotion
        ? 0.65 + Math.sin(time * 3.4 + id * 1.1) * 0.35
        : 0;

      ctx.fillStyle = "#24271f";
      ctx.fillRect(x + 4, y + 15, 12, 3);
      ctx.fillStyle = "#777b69";
      ctx.fillRect(x + 5, y + 14, 10, 2);
      ctx.fillStyle = "#a0a28f";
      ctx.fillRect(x + 5, y + 14, 10, 1);
      ctx.fillStyle = "#34392f";
      ctx.fillRect(x + 6, y - 5, 8, 20);
      ctx.fillStyle = "#858b79";
      ctx.fillRect(x + 7, y - 5, 6, 19);
      ctx.fillStyle = "#aeb39e";
      ctx.fillRect(x + 7, y - 5, 1, 19);
      ctx.fillStyle = "#5c6254";
      ctx.fillRect(x + 12, y - 4, 1, 18);
      ctx.fillStyle = "#4c5447";
      ctx.fillRect(x + 6, y - 5, 8, 2);

      if (active) {
        ctx.fillStyle = "rgba(83, 216, 178, " + (0.3 + pulse * 0.55).toFixed(3) + ")";
        ctx.fillRect(x + 9, y - 1, 2, 10);
        ctx.fillRect(x + 8, y + 3, 4, 3);
        ctx.fillStyle = "rgba(198, 255, 225, " + (0.55 + pulse * 0.4).toFixed(3) + ")";
        ctx.fillRect(x + 9, y + 1, 1, 2);
        ctx.fillRect(x + 10, y + 6, 1, 2);
        ctx.fillStyle = "rgba(115, 242, 195, " + (0.1 + pulse * 0.16).toFixed(3) + ")";
        ctx.beginPath();
        ctx.arc(x + 10, y + 4, 9, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = "#385c50";
        ctx.fillRect(x + 9, y, 2, 8);
        ctx.fillStyle = "#668478";
        ctx.fillRect(x + 9, y, 1, 2);
      }

      ctx.fillStyle = "#3d4438";
      ctx.fillRect(x + 6, y + 8, 3, 1);
      ctx.fillRect(x + 8, y + 11, 2, 1);
    },

    drawPlacedBed(x, y) {
      const ctx = this.ctx;
      ctx.fillStyle = "#3c2819";
      ctx.fillRect(x + 2, y + 7, 16, 4);
      ctx.fillStyle = "#6f4a2c";
      ctx.fillRect(x + 2, y + 7, 16, 2);
      ctx.fillStyle = "#b6493e";
      ctx.fillRect(x + 3, y + 9, 14, 4);
      ctx.fillStyle = "#e5dfcf";
      ctx.fillRect(x + 3, y + 5, 7, 4);
      ctx.fillStyle = "#f2eee0";
      ctx.fillRect(x + 3, y + 4, 7, 2);
      ctx.fillStyle = "#7c5837";
      ctx.fillRect(x + 3, y + 13, 2, 4);
      ctx.fillRect(x + 15, y + 13, 2, 4);
    },

    drawPlacedChest(x, y) {
      const ctx = this.ctx;
      ctx.fillStyle = "#3a2414";
      ctx.fillRect(x + 2, y + 5, 16, 11);
      ctx.fillStyle = "#78502c";
      ctx.fillRect(x + 2, y + 4, 16, 5);
      ctx.fillStyle = "#a9793f";
      ctx.fillRect(x + 3, y + 9, 14, 1);
      ctx.fillStyle = "#d0ad63";
      ctx.fillRect(x + 9, y + 3, 2, 12);
      ctx.fillStyle = "#e4c77e";
      ctx.fillRect(x + 9, y + 8, 2, 3);
      ctx.fillStyle = "#2c1c10";
      ctx.fillRect(x + 2, y + 15, 2, 2);
      ctx.fillRect(x + 16, y + 15, 2, 2);
    },

    drawPlacedFurnace(x, y) {
      const ctx = this.ctx;
      ctx.fillStyle = "#31332d";
      ctx.fillRect(x + 2, y + 3, 16, 14);
      ctx.fillStyle = "#6d6c60";
      ctx.fillRect(x + 3, y + 4, 14, 12);
      ctx.fillStyle = "#8c8a7b";
      ctx.fillRect(x + 4, y + 5, 12, 3);
      ctx.fillStyle = "#252019";
      ctx.fillRect(x + 5, y + 10, 10, 5);
      ctx.fillStyle = "#d98240";
      ctx.fillRect(x + 7, y + 12, 6, 3);
      ctx.fillStyle = "#f0c060";
      ctx.fillRect(x + 9, y + 12, 2, 2);
      ctx.fillStyle = "#5c5a50";
      ctx.fillRect(x + 8, y - 1, 4, 4);
      ctx.fillStyle = "#918f80";
      ctx.fillRect(x + 9, y - 2, 2, 2);
    },

    mobOccluders(mob, objects) {
      return objects.filter(object => {
        if (!Wilds.Buildings.isBlocking(object) || Wilds.Buildings.height(object) <= 0 ||
            (object.ty + 0.5) * TILE <= mob.y) return false;
        const b = this.fixtureBounds(object);
        return b.left < mob.x + 16 && b.right > mob.x - 16 && b.top < mob.y + 20 && b.bottom > mob.y - 32;
      });
    },

    drawMobsWithOcclusion(mobs, objects, camX, camY, time) {
      const ctx = this.ctx;
      for (const mob of mobs.slice().sort((a, b) => a.y - b.y)) {
        const occluders = this.mobOccluders(mob, objects);
        if (!occluders.length) { this.drawMobs([mob], camX, camY, time); continue; }
        if (!this.mobOcclusionCanvas) {
          this.mobOcclusionCanvas = document.createElement("canvas"); this.mobMaskCanvas = document.createElement("canvas");
          for (const canvas of [this.mobOcclusionCanvas, this.mobMaskCanvas]) { canvas.width = VIEW_W; canvas.height = VIEW_H; }
        }
        const layer = this.mobOcclusionCanvas.getContext("2d"), mask = this.mobMaskCanvas.getContext("2d");
        layer.clearRect(0, 0, VIEW_W, VIEW_H); mask.clearRect(0, 0, VIEW_W, VIEW_H);
        try {
          this.ctx = layer; this.drawMobs([mob], camX, camY, time);
          this.ctx = mask; for (const object of occluders) this.drawFixedObject(object, camX, camY, time);
        } finally { this.ctx = ctx; }
        layer.save(); layer.globalCompositeOperation = "destination-out";
        const hiddenRoom = !this.viewerRoom && this.roomIndex?.at(Math.floor(mob.x / TILE), Math.floor(mob.y / TILE));
        layer.globalAlpha = hiddenRoom ? 1 : 0.72;
        layer.drawImage(this.mobMaskCanvas, 0, 0); layer.restore();
        ctx.drawImage(this.mobOcclusionCanvas, 0, 0);
      }
    },

    drawPlayerWithOcclusion(player, objects, camX, camY, time) {
      const occluders = this.mobOccluders(player, objects);
      if (!occluders.length) { this.drawPlayer(player); return; }
      if (!this.playerOcclusionCanvas) {
        this.playerOcclusionCanvas = document.createElement("canvas"); this.playerMaskCanvas = document.createElement("canvas");
        for (const canvas of [this.playerOcclusionCanvas, this.playerMaskCanvas]) { canvas.width = VIEW_W; canvas.height = VIEW_H; }
      }
      const ctx = this.ctx, layer = this.playerOcclusionCanvas.getContext("2d"), mask = this.playerMaskCanvas.getContext("2d");
      layer.clearRect(0, 0, VIEW_W, VIEW_H); mask.clearRect(0, 0, VIEW_W, VIEW_H);
      try {
        this.ctx = layer; this.drawPlayer(player);
        this.ctx = mask; for (const object of occluders) this.drawFixedObject(object, camX, camY, time);
      } finally { this.ctx = ctx; }
      layer.save(); layer.globalCompositeOperation = "destination-out"; layer.globalAlpha = 0.72;
      layer.drawImage(this.playerMaskCanvas, 0, 0); layer.restore();
      ctx.drawImage(this.playerOcclusionCanvas, 0, 0);
    },

    mobHealthBarColor(mob) {
      return (mob.monster || this.hardcore) ? "#c96b56" : "#8ac56d";
    },

    drawMobs(mobs, camX, camY, time) {
      const ctx = this.ctx;
      for (const mob of mobs) {
        if (mob.portalFrozen && !mob.dying) continue;
        const sx = Math.round(mob.x - camX);
        const sy = Math.round(mob.y - camY);
        if (sx < -30 || sy < -30 || sx > VIEW_W + 30 || sy > VIEW_H + 30) continue;

        const deathProgress = mob.dying
          ? Math.max(0, Math.min(1, (performance.now() - mob.deathStartedAt) / mob.deathDuration))
          : 0;
        const flash = performance.now() < mob.hitFlashUntil;

        ctx.fillStyle = "rgba(7, 14, 9, 0.28)";
        ctx.beginPath();
        ctx.ellipse(sx, sy + 8, mob.type === "nailong" ? 9.5 : 7, 2.2, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.save();
        if (mob.dying) {
          ctx.translate(sx, sy + deathProgress * 4);
          ctx.rotate(deathProgress * 0.32);
          ctx.scale(1, Math.max(0.3, 1 - deathProgress * 0.55));
          ctx.globalAlpha = Math.max(0, 1 - deathProgress);
        } else {
          const jumpHeight = mob.jump ? Math.sin(Math.PI * mob.jump.elapsed / mob.jump.duration) * 16 : 0;
          ctx.translate(sx, sy - jumpHeight);
          if (flash) ctx.globalAlpha = 0.55;
        }

        this.drawMobBody(mob, time);
        ctx.restore();

        if (mob.dying) {
          ctx.fillStyle = "rgba(20, 25, 18, " + (0.35 * (1 - deathProgress)).toFixed(3) + ")";
          for (let i = 0; i < 4; i += 1) {
            const angle = Math.PI * 2 * (i / 4) + 0.6;
            const radius = 4 + deathProgress * 10;
            ctx.beginPath();
            ctx.arc(
              sx + Math.cos(angle) * radius,
              sy + 5 + Math.sin(angle) * radius * 0.5,
              1.4 + deathProgress * 1.2,
              0,
              Math.PI * 2
            );
            ctx.fill();
          }
        }

        if (!mob.dying && (mob.health < mob.maxHealth || mob.aggro)) {
          const width = 18;
          ctx.fillStyle = "rgba(5, 10, 7, 0.72)";
          const healthY = sy - (mob.type === "enderman" ? 35 : mob.type === "nailong" ? 24 : 18);
          ctx.fillRect(sx - width / 2, healthY, width, 3);
          ctx.fillStyle = this.mobHealthBarColor(mob);
          ctx.fillRect(sx - width / 2, healthY, width * (mob.health / mob.maxHealth), 3);
        }
        if (!mob.dying && mob.inDeepWater && !mob.aquatic) {
          ctx.fillStyle = "#0b233e"; ctx.fillRect(sx - 8, sy + 11, 16, 2);
          ctx.fillStyle = "#65d3ef"; ctx.fillRect(sx - 8, sy + 11, 16 * mob.oxygen / CONFIG.OXYGEN_MAX, 2);
        }
      }
    },

    drawMobBody(mob, time) {
      const ctx = this.ctx;
      if (mob.type === "enderman") {
        if (mob.blinkFlash > 0 && !mob.dying) {
          ctx.save(); ctx.globalAlpha *= mob.blinkFlash * 0.65;
          this.drawEnderman(mob.blinkFromX - mob.x, mob.blinkFromY - mob.y, true);
          ctx.restore();
        }
        this.drawEnderman(0, 0, mob.aggro, mob.blinkFlash);
      } else if (mob.aquatic) {
        this.drawAquatic(0, 0, mob.type === "shark", mob.beached ? 0 : time);
      } else if (mob.type === "sheep") {
        this.drawSheep(0, 0);
      } else if (mob.type === "algorithm_chicken") {
        this.drawChicken(0, 0, time);
      } else if (mob.type === "pig") {
        this.drawPig(0, 0);
      } else if (mob.type === "cow") {
        this.drawCow(0, 0);
      } else if (mob.type === "spider") {
        this.drawSpider(0, 0, time);
      } else if (mob.type === "zombie") {
        this.drawZombie(0, 0);
      } else if (mob.type === "savage_archer") {
        this.drawArcher(0, 0);
      } else if (mob.type === "dark_lucian") {
        this.drawDarkLucian(0, 0, Boolean(mob.culling));
      } else if (mob.type === "nailong") {
        this.drawNailong(0, 0, time, mob);
      }
    },

    drawAquatic(x, y, shark, time) {
      const ctx = this.ctx, w = shark ? 24 : 12, h = shark ? 10 : 6;
      const tail = Math.sin(time * 8) > 0 ? 1 : -1;
      ctx.fillStyle = shark ? "#547d89" : "#74bac3";
      ctx.beginPath(); ctx.moveTo(x - w / 2, y); ctx.lineTo(x - w / 2 - 5, y - h / 2 + tail); ctx.lineTo(x - w / 2 - 5, y + h / 2 + tail); ctx.closePath(); ctx.fill();
      ctx.fillRect(x - w / 2, y - h / 2, w, h); ctx.fillRect(x + w / 2, y - h / 2 + 2, 3, h - 4);
      ctx.fillStyle = shark ? "#a3c3c5" : "#bce5d5"; ctx.fillRect(x - w / 2 + 2, y + 1, w - 2, 2);
      if (shark) { ctx.fillStyle = "#446675"; ctx.beginPath(); ctx.moveTo(x - 4, y - 5); ctx.lineTo(x, y - 11); ctx.lineTo(x + 5, y - 5); ctx.fill(); ctx.fillStyle = "#e8e5c5"; ctx.fillRect(x + 8, y + 2, 4, 1); }
      ctx.fillStyle = "#173f4a"; ctx.fillRect(x + w / 2 - 3, y - 2, 1, 1);
    },

    drawPig(x, y) {
      const ctx = this.ctx;
      ctx.fillStyle = "#84535c";
      ctx.fillRect(x - 7, y + 4, 3, 5); ctx.fillRect(x + 4, y + 4, 3, 5);
      ctx.fillStyle = "#d88e98";
      ctx.fillRect(x - 9, y - 6, 17, 12);
      ctx.fillStyle = "#edb0b2";
      ctx.fillRect(x - 8, y - 7, 14, 3);
      ctx.fillRect(x + 4, y - 5, 7, 9);
      ctx.fillStyle = "#bb717e";
      ctx.fillRect(x + 3, y - 9, 3, 5); ctx.fillRect(x + 8, y - 8, 3, 4);
      ctx.fillStyle = "#f4bec0";
      ctx.fillRect(x + 7, y, 6, 4);
      ctx.fillStyle = "#573840";
      ctx.fillRect(x + 8, y + 1, 1, 2); ctx.fillRect(x + 11, y + 1, 1, 2);
      ctx.fillRect(x + 7, y - 3, 1, 2);
      ctx.fillStyle = "#d88e98";
      ctx.fillRect(x - 12, y - 3, 4, 2); ctx.fillRect(x - 12, y - 5, 2, 3);
    },

    drawCow(x, y) {
      const ctx = this.ctx;
      // 四条黑白花腿与黑色牛蹄
      ctx.fillStyle = "#2b2928";
      ctx.fillRect(x - 7, y + 4, 3, 5); ctx.fillRect(x + 4, y + 4, 3, 5);
      ctx.fillStyle = "#ece7da";
      ctx.fillRect(x - 7, y + 4, 3, 2); ctx.fillRect(x + 4, y + 4, 3, 2);
      // 牛身底色与奶牛花斑
      ctx.fillStyle = "#ece7da";
      ctx.fillRect(x - 10, y - 7, 17, 12);
      ctx.fillStyle = "#312d2a";
      ctx.fillRect(x - 8, y - 6, 6, 5);
      ctx.fillRect(x + 1, y - 4, 4, 6);
      ctx.fillRect(x - 5, y, 4, 4);
      // 头部、双角与垂耳
      ctx.fillStyle = "#453e38";
      ctx.fillRect(x + 4, y - 10, 8, 9);
      ctx.fillStyle = "#d7cbb4";
      ctx.fillRect(x + 4, y - 12, 2, 2); ctx.fillRect(x + 10, y - 12, 2, 2);
      ctx.fillStyle = "#312d2a";
      ctx.fillRect(x + 2, y - 9, 2, 3);
      // 粉嫩口鼻、鼻孔与眼睛
      ctx.fillStyle = "#e6b0b6";
      ctx.fillRect(x + 6, y - 4, 7, 4);
      ctx.fillStyle = "#6c484d";
      ctx.fillRect(x + 8, y - 3, 1, 2); ctx.fillRect(x + 11, y - 3, 1, 2);
      ctx.fillStyle = "#161413";
      ctx.fillRect(x + 6, y - 8, 1, 2); ctx.fillRect(x + 10, y - 8, 1, 2);
      // 细尾巴
      ctx.fillStyle = "#312d2a";
      ctx.fillRect(x - 12, y - 5, 2, 6);
    },

    drawSpider(x, y, time) {
      const ctx = this.ctx;
      for (let i = 0; i < 4; i += 1) {
        const offset = Math.round(Math.sin(time * 9 + i * 2) * 1.5);
        for (const side of [-1, 1]) {
          ctx.fillStyle = "#514451";
          ctx.fillRect(x + (side < 0 ? -10 : 4), y - 6 + i * 4, 6, 2);
          ctx.fillRect(x + (side < 0 ? -13 : 10), y - 8 + i * 5 + offset, 3, 4);
        }
      }
      ctx.fillStyle = "#362c3d"; ctx.fillRect(x - 6, y - 8, 12, 11);
      ctx.fillStyle = "#695067"; ctx.fillRect(x - 4, y - 7, 7, 3);
      ctx.fillStyle = "#4c394d"; ctx.fillRect(x - 5, y + 1, 10, 6);
      ctx.fillStyle = "#ec856a";
      ctx.fillRect(x - 3, y + 3, 2, 2); ctx.fillRect(x + 1, y + 3, 2, 2);
      ctx.fillStyle = "#dbc9b3";
      ctx.fillRect(x - 3, y + 7, 1, 2); ctx.fillRect(x + 2, y + 7, 1, 2);
    },

    drawSheep(x, y) {
      const ctx = this.ctx;
      ctx.fillStyle = "#e7e3d7";
      ctx.fillRect(x - 7, y - 8, 12, 7);
      ctx.fillRect(x - 5, y - 10, 8, 3);
      ctx.fillStyle = "#cfcabc";
      ctx.fillRect(x - 5, y - 2, 2, 5);
      ctx.fillRect(x + 2, y - 2, 2, 5);
      ctx.fillStyle = "#4c4b43";
      ctx.fillRect(x + 4, y - 9, 5, 4);
      ctx.fillRect(x + 7, y - 8, 2, 2);
      ctx.fillStyle = "#b3ad9e";
      ctx.fillRect(x - 3, y - 4, 1, 2);
    },

    drawChicken(x, y, time) {
      const ctx = this.ctx;
      ctx.fillStyle = "#e9e2cf";
      ctx.fillRect(x - 4, y - 7, 8, 7);
      ctx.fillRect(x - 1, y - 11, 4, 4);
      ctx.fillStyle = "#d8b45f";
      ctx.fillRect(x + 3, y - 9, 2, 1);
      ctx.fillStyle = "#b84c3f";
      ctx.fillRect(x, y - 12, 2, 1);
      ctx.fillStyle = "#4b8f89";
      ctx.fillRect(x - 3, y - 5, 1, 1);
      ctx.fillRect(x + 1, y - 3, 1, 1);
      ctx.fillStyle = "#d5b05a";
      ctx.fillRect(x - 2, y, 1, 3);
      ctx.fillRect(x + 1, y, 1, 3);
      if (Math.sin(time * 5) > 0.4) {
        ctx.fillRect(x - 1, y - 6, 2, 1);
      }
    },

    drawZombie(x, y) {
      const ctx = this.ctx;
      ctx.fillStyle = "#382f2a";
      ctx.fillRect(x - 5, y - 6, 10, 10);
      ctx.fillStyle = "#47602f";
      ctx.fillRect(x - 4, y - 12, 8, 7);
      ctx.fillRect(x - 8, y - 7, 3, 2);
      ctx.fillRect(x + 5, y - 7, 3, 2);
      ctx.fillStyle = "#6d8b48";
      ctx.fillRect(x - 3, y - 10, 6, 4);
      ctx.fillStyle = "#c9d18d";
      ctx.fillRect(x - 3, y - 9, 1, 1);
      ctx.fillRect(x + 2, y - 9, 1, 1);
      ctx.fillStyle = "#4a3c32";
      ctx.fillRect(x - 4, y + 4, 3, 4);
      ctx.fillRect(x + 1, y + 4, 3, 4);
    },

    drawEnderman(x, y, aggro, blinkFlash = 0) {
      const ctx = this.ctx;
      ctx.fillStyle = "#171320";
      for (const [left, top, width, height] of Wilds.ENDERMAN_PARTS) ctx.fillRect(x + left, y + top, width, height);
      ctx.fillStyle = "#2b2338";
      ctx.fillRect(x - 3, y - 28, 6, 1); ctx.fillRect(x - 2, y - 19, 1, 10);
      ctx.fillRect(x - 7, y - 19, 1, 16); ctx.fillRect(x + 5, y - 19, 1, 16);
      ctx.fillStyle = aggro ? "#eb9cff" : "#b96fe0";
      ctx.fillRect(x - 3, y - 26, 2, 1); ctx.fillRect(x + 1, y - 26, 2, 1);
      ctx.fillStyle = "#e4c5f5";
      ctx.fillRect(x - 2, y - 26, 1, 1); ctx.fillRect(x + 2, y - 26, 1, 1);
      if (aggro) { ctx.fillStyle = "#08070c"; ctx.fillRect(x - 2, y - 23, 4, 2); }
      if (blinkFlash > 0) {
        ctx.save(); ctx.globalAlpha *= Math.min(1, blinkFlash * 3);
        ctx.fillStyle = "#c77dff";
        for (let i = 0; i < 7; i++) {
          const angle = i * 2.4, spread = 5 + (0.4 - blinkFlash) * 24;
          ctx.fillRect(x + Math.round(Math.cos(angle) * spread), y - 12 + Math.round(Math.sin(angle) * spread), 1, 2);
        }
        ctx.restore();
      }
    },

    drawDarkLucian(x, y, firing) {
      const ctx = this.ctx;
      ctx.fillStyle = "#151e30"; ctx.beginPath(); ctx.moveTo(x - 5, y - 6); ctx.lineTo(x + 5, y - 6); ctx.lineTo(x + 8, y + 5); ctx.lineTo(x - 8, y + 5); ctx.fill();
      ctx.fillStyle = "#3d465e"; ctx.fillRect(x - 4, y - 6, 8, 8);
      ctx.fillStyle = "#b9c7d9"; ctx.fillRect(x - 1, y - 5, 2, 7);
      ctx.fillStyle = "#483539"; ctx.fillRect(x - 3, y - 12, 6, 6);
      ctx.fillStyle = "#131a28"; ctx.fillRect(x - 4, y - 14, 8, 4);
      ctx.fillStyle = "#66c9ff"; ctx.fillRect(x - 2, y - 9, 1, 1); ctx.fillRect(x + 1, y - 9, 1, 1);
      ctx.fillStyle = "#171d2a"; ctx.fillRect(x - 4, y + 4, 3, 5); ctx.fillRect(x + 1, y + 4, 3, 5);
      for (const side of [-1, 1]) {
        ctx.fillStyle = "#778fa9"; ctx.fillRect(x + side * 7 - 2, y - 5, 4, 7);
        ctx.fillStyle = "#23364e"; ctx.fillRect(x + side * 7 - 1, y - 3, 2, 4);
        ctx.fillStyle = firing ? "#a9f1ff" : "#437ea9"; ctx.fillRect(x + side * 7 - 1, y - 6, 2, 2);
      }
    },

    drawArcher(x, y) {
      const ctx = this.ctx;
      ctx.fillStyle = "#4b3a28";
      ctx.fillRect(x - 4, y - 5, 8, 9);
      ctx.fillStyle = "#6f5638";
      ctx.fillRect(x - 5, y - 7, 10, 4);
      ctx.fillStyle = "#c59669";
      ctx.fillRect(x - 2, y - 12, 5, 6);
      ctx.fillStyle = "#2f251b";
      ctx.fillRect(x - 4, y - 13, 9, 3);
      ctx.fillStyle = "#8b6b45";
      ctx.fillRect(x - 3, y + 4, 2, 4);
      ctx.fillRect(x + 2, y + 4, 2, 4);
      ctx.fillStyle = "#7a4d28";
      ctx.strokeStyle = "#7a4d28";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(x + 6, y - 1, 7, -Math.PI / 2, Math.PI / 2);
      ctx.stroke();
      ctx.fillStyle = "#e2d7bd";
      ctx.fillRect(x + 5, y - 8, 1, 14);
      ctx.fillStyle = "#d9caa4";
      ctx.fillRect(x + 5, y - 1, 7, 1);
    },

    drawNailong(x, y, time, mob = null) {
      const ctx = this.ctx;
      const breathing = Boolean(mob?.fireBreath);
      const hardLaugh = !breathing && Boolean(mob && (mob.laughTimer > 0 || mob.aggro));
      const faceRight = mob?.fireBreath
        ? mob.fireBreath.dx >= 0
        : (mob?.dirX ?? -1) > 0.05;
      const laughWave = Math.sin(time * (hardLaugh ? 24 : 10));
      const bob = Math.round(
        breathing ? Math.sin(time * 24) * 0.45 : hardLaugh ? laughWave * 1.1 : Math.sin(time * 5.2) * 0.55
      );
      const step = mob?.moving === false ? 0 : Math.sin(time * 8) * 0.6;
      const useGrad = typeof ctx.createRadialGradient === "function" && typeof ctx.createLinearGradient === "function";

      ctx.save();
      ctx.translate(x, y + bob);
      if (faceRight) ctx.scale(-1, 1);
      if (hardLaugh) ctx.rotate(laughWave * 0.045);

      // 微外八分开站立的粗壮双腿（圆润收脚、无尾巴、居中留出高弧裆部）
      const drawLeg = (traceLeg, lx, ly) => {
        ctx.save();
        traceLeg();
        if (useGrad) {
          const g = ctx.createLinearGradient(lx - 2, ly - 3, lx + 3, ly + 4);
          g.addColorStop(0, "#be982b");
          g.addColorStop(0.55, "#d8b53e");
          g.addColorStop(1, "#a07a21");
          ctx.fillStyle = g;
        } else {
          ctx.fillStyle = "#d5b13b";
        }
        ctx.fill();
        ctx.lineWidth = 0.7;
        ctx.strokeStyle = "#7a5e22";
        ctx.stroke();
        ctx.restore();
      };
      drawLeg(() => {
        const dy = step * 0.5;
        ctx.beginPath();
        ctx.moveTo(-7.2, 2.8 + dy);
        ctx.quadraticCurveTo(-7.9, 6.0 + dy, -7.5, 8.2 + dy);
        ctx.quadraticCurveTo(-5.5, 8.9 + dy, -3.7, 8.2 + dy);
        ctx.quadraticCurveTo(-3.2, 6.0 + dy, -2.8, 3.8 + dy);
        ctx.closePath();
      }, -5.4, 5.8 + step * 0.5);
      drawLeg(() => {
        const dy = -step * 0.5;
        ctx.beginPath();
        ctx.moveTo(2.4, 3.8 + dy);
        ctx.quadraticCurveTo(3.0, 6.2 + dy, 3.3, 8.2 + dy);
        ctx.quadraticCurveTo(5.6, 8.9 + dy, 7.9, 8.2 + dy);
        ctx.quadraticCurveTo(8.3, 5.6 + dy, 7.6, 2.4 + dy);
        ctx.closePath();
      }, 5.4, 5.8 - step * 0.5);

      // 圆顶前探光头 + 后颈微坡 + 右后超高拱起大驼背 + 圆垂下腹
      const traceBody = () => {
        ctx.beginPath();
        ctx.moveTo(-5.2, -19.2);
        ctx.bezierCurveTo(-8.8, -19.1, -10.5, -16.5, -10.0, -13.6);
        ctx.bezierCurveTo(-9.6, -11.3, -7.1, -9.2, -5.8, -8.2);
        ctx.bezierCurveTo(-8.8, -5.8, -9.8, 0.2, -7.6, 4.4);
        ctx.bezierCurveTo(-4.6, 6.7, 3.6, 6.8, 7.6, 4.0);
        ctx.bezierCurveTo(11.6, 1.0, 11.7, -6.4, 7.2, -11.8);
        ctx.bezierCurveTo(4.0, -15.6, 1.4, -15.9, -0.6, -17.4);
        ctx.bezierCurveTo(-2.2, -18.7, -3.6, -19.2, -5.2, -19.2);
        ctx.closePath();
      };

      ctx.save();
      traceBody();
      if (useGrad) {
        const bodyGrad = ctx.createRadialGradient(-4.8, -14.5, 2, 1.4, -2.5, 20);
        bodyGrad.addColorStop(0, "#eef07f");
        bodyGrad.addColorStop(0.46, "#dcbe4b");
        bodyGrad.addColorStop(0.84, "#bc9632");
        bodyGrad.addColorStop(1, "#987522");
        ctx.fillStyle = bodyGrad;
      } else {
        ctx.fillStyle = "#dcbe4b";
      }
      ctx.fill();
      ctx.clip();

      // 收折下颌下方的柔顺立体阴影，衬出前探脸庞
      ctx.fillStyle = "rgba(130, 96, 26, 0.42)";
      ctx.beginPath();
      ctx.ellipse(-6.2, -7.8, 2.8, 1.4, -0.35, 0, Math.PI * 2);
      ctx.fill();

      // 大片柔和边缘过渡的奶灰米白圆肚皮（无硬边、无横纹）
      if (useGrad) {
        const bellyGrad = ctx.createRadialGradient(-1.8, -1.2, 1.5, -1.0, 0.4, 7.8);
        bellyGrad.addColorStop(0, "#ebe6d6");
        bellyGrad.addColorStop(0.56, "#ded8c4");
        bellyGrad.addColorStop(0.82, "rgba(222, 216, 196, 0.72)");
        bellyGrad.addColorStop(1, "rgba(220, 190, 75, 0)");
        ctx.fillStyle = bellyGrad;
      } else {
        ctx.fillStyle = "#ded8c4";
      }
      ctx.beginPath();
      ctx.ellipse(-1.0, 0.2, 7.5, 5.8, -0.08, 0, Math.PI * 2);
      ctx.fill();

      // 下腹暖米灰垂坠阴影
      ctx.fillStyle = "rgba(148, 128, 92, 0.28)";
      ctx.beginPath();
      ctx.ellipse(-0.8, 4.6, 6.2, 2.1, -0.05, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.lineWidth = 0.75;
      ctx.strokeStyle = "#7a5e22";
      traceBody();
      ctx.stroke();

      // 招牌粗壮双曲臂弯肘 + 灰褐色张指小手紧扣捧腹
      const clutch = breathing ? -0.4 : hardLaugh ? Math.sin(time * 24) * 0.45 : Math.sin(time * 10) * 0.2;
      // 左臂（画面左侧：圆润左肩向下外弯成胖肘，再横弯前伸至左下腹）
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(-7.8, -6.9);
      ctx.bezierCurveTo(-11.4, -3.8, -11.5, 0.6, -9.5, 2.6 + clutch * 0.4);
      ctx.quadraticCurveTo(-7.3, 3.8 + clutch * 0.6, -4.3, 2.6 + clutch);
      ctx.lineTo(-4.3, 0.1 + clutch);
      ctx.quadraticCurveTo(-7.0, 0.4 + clutch * 0.4, -7.8, -0.6);
      ctx.quadraticCurveTo(-7.0, -3.0, -6.9, -4.8);
      ctx.closePath();
      if (useGrad) {
        const lg = ctx.createLinearGradient(-11, -5, -5, 3);
        lg.addColorStop(0, "#e5ca58");
        lg.addColorStop(0.65, "#d8b944");
        lg.addColorStop(1, "#af8b29");
        ctx.fillStyle = lg;
      } else {
        ctx.fillStyle = "#d8b944";
      }
      ctx.fill();
      ctx.lineWidth = 0.7;
      ctx.strokeStyle = "#7a5e22";
      ctx.stroke();
      // 左肘内弯立体折痕
      ctx.strokeStyle = "#8a6b24";
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.moveTo(-8.1, -1.8);
      ctx.quadraticCurveTo(-7.8, 0.0, -6.2, 0.4 + clutch * 0.4);
      ctx.stroke();
      ctx.restore();

      // 右臂（从大驼背前侧宽肩垂下弯出粗前臂，贴合体侧弯向腹部中央）
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(6.2, -6.8);
      ctx.bezierCurveTo(9.4, -3.2, 9.3, 1.0, 6.2, 3.1 + clutch * 0.4);
      ctx.quadraticCurveTo(3.4, 4.3 + clutch * 0.6, 0.1, 2.4 + clutch);
      ctx.lineTo(0.4, -0.1 + clutch);
      ctx.quadraticCurveTo(3.8, 0.3 + clutch * 0.4, 4.3, -1.0);
      ctx.quadraticCurveTo(4.0, -3.2, 3.4, -5.0);
      ctx.closePath();
      if (useGrad) {
        const rg = ctx.createLinearGradient(0, -5, 9, 3);
        rg.addColorStop(0, "#d4b440");
        rg.addColorStop(0.55, "#e0c24d");
        rg.addColorStop(1, "#a78426");
        ctx.fillStyle = rg;
      } else {
        ctx.fillStyle = "#d8b944";
      }
      ctx.fill();
      ctx.lineWidth = 0.7;
      ctx.strokeStyle = "#7a5e22";
      ctx.stroke();
      // 右肩腋窝与内肘折痕
      ctx.strokeStyle = "#8a6b24";
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.moveTo(3.3, -4.8);
      ctx.quadraticCurveTo(4.3, -2.0, 3.9, -0.6 + clutch * 0.4);
      ctx.stroke();
      ctx.restore();

      // 深灰褐色张指小手紧捂大肚子（左右指尖向中间拢紧轻触）
      const drawClaw = (palmX, palmY, dir, fingers) => {
        ctx.save();
        if (useGrad) {
          const cg = ctx.createLinearGradient(palmX - dir * 1.5, palmY - 1, palmX + dir * 2.8, palmY + 1.5);
          cg.addColorStop(0, "#5c5245");
          cg.addColorStop(1, "#362f26");
          ctx.fillStyle = cg;
          ctx.strokeStyle = cg;
        } else {
          ctx.fillStyle = "#4b4338";
          ctx.strokeStyle = "#4b4338";
        }
        ctx.beginPath();
        ctx.ellipse(palmX, palmY, 1.85, 1.35, dir * 0.15, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineCap = "round";
        ctx.lineWidth = 0.75;
        for (const [fx, fy] of fingers) {
          ctx.beginPath();
          ctx.moveTo(palmX + dir * 0.7, palmY + fy * 0.25);
          ctx.lineTo(palmX + fx, palmY + fy);
          ctx.stroke();
        }
        ctx.restore();
      };
      drawClaw(-4.1, 1.45 + clutch, 1, [[1.8, -1.5], [2.7, -0.4], [2.8, 0.55], [2.1, 1.4]]);
      drawClaw(0.8, 1.35 + clutch, -1, [[-1.7, -1.5], [-2.7, -0.45], [-2.7, 0.5], [-2.0, 1.4]]);

      // 原图灵魂五官：超宽眼距斜上挑细眯眼 + 倒三角斜张深黑大嘴
      const mouthGrow = breathing ? 0.45 : hardLaugh ? Math.abs(Math.sin(time * 20)) * 0.55 : 0.15;
      // 左眼贴左脸颊内缘（不戳出轮廓）、右眼高额右侧细长上挑弯眯眼
      ctx.strokeStyle = "#19130f";
      ctx.lineCap = "round";
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.moveTo(-9.4, -14.3);
      ctx.quadraticCurveTo(-8.4, -14.5, -7.4, -13.9);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(-4.8, -14.2);
      ctx.quadraticCurveTo(-3.1, -15.4, -1.5, -14.9);
      ctx.stroke();

      // 倒三角斜张深黑大嘴
      const traceMouth = () => {
        ctx.beginPath();
        ctx.moveTo(-8.6, -12.1);
        ctx.quadraticCurveTo(-5.3, -12.7, -2.2, -13.6);
        ctx.bezierCurveTo(-1.8, -11.5, -3.2, -8.4 - mouthGrow, -5.0, -8.2 - mouthGrow);
        ctx.bezierCurveTo(-6.7, -8.2 - mouthGrow, -8.3, -10.5, -8.6, -12.1);
        ctx.closePath();
      };

      ctx.save();
      traceMouth();
      ctx.fillStyle = "#200c0e";
      ctx.fill();
      ctx.clip();

      if (breathing) {
        // 喷火状态：张大嘴内发出炽热火光
        ctx.fillStyle = "#df4110";
        ctx.beginPath();
        ctx.ellipse(-5.5, -10.8, 2.8, 2.2, -0.15, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffea80";
        ctx.beginPath();
        ctx.ellipse(-5.8, -10.9, 1.5, 1.1, -0.15, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // 紧贴斜上唇的亮白上牙弧
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.15;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(-8.4, -12.0);
        ctx.quadraticCurveTo(-5.4, -12.5, -2.5, -13.3);
        ctx.stroke();

        // 口腔底部的暗红舌头与洁白下牙弧
        ctx.fillStyle = "#7d2d36";
        ctx.beginPath();
        ctx.ellipse(-5.1, -8.6 - mouthGrow * 0.5, 1.9, 0.95, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = "#ede6e6";
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(-7.2, -9.2);
        ctx.quadraticCurveTo(-5.1, -8.1 - mouthGrow, -3.1, -9.6);
        ctx.stroke();
      }
      ctx.restore();

      ctx.lineWidth = 0.55;
      ctx.strokeStyle = "#5c2824";
      traceMouth();
      ctx.stroke();

      ctx.restore();
    },

    drawHDProjectiles(projectiles, camX, camY, lighting, outdoorSources, roomIndex, time) {
      const visible = projectiles.filter(p => p.type === "culling_bullet" && p.x >= camX - 20 && p.x <= camX + VIEW_W + 20 && p.y >= camY - 20 && p.y <= camY + VIEW_H + 20);
      if (!visible.length) {
        if (this.projectileCanvas) this.projectileCanvas.hidden = true;
        return;
      }
      if (!this.projectileCanvas) {
        this.projectileCanvas = document.createElement("canvas");
        this.projectileCanvas.className = "projectile-hd-layer";
        this.projectileCanvas.setAttribute("aria-hidden", "true");
        this.projectileCanvas.width = VIEW_W * 3; this.projectileCanvas.height = VIEW_H * 3;
        this.canvas.insertAdjacentElement("afterend", this.projectileCanvas);
        this.projectileLightCanvas = document.createElement("canvas");
        this.projectileLightCanvas.width = VIEW_W; this.projectileLightCanvas.height = VIEW_H;
      }
      this.projectileCanvas.hidden = false;
      const hd = this.projectileCanvas.getContext("2d"), light = this.projectileLightCanvas.getContext("2d"), original = this.ctx;
      hd.setTransform(3, 0, 0, 3, 0, 0); hd.globalCompositeOperation = "source-over";
      hd.clearRect(0, 0, VIEW_W, VIEW_H);
      light.clearRect(0, 0, VIEW_W, VIEW_H);
      try {
        this.ctx = hd; this.drawProjectiles(visible, camX, camY, true);
        this.ctx = light; this.drawLighting(lighting, outdoorSources, camX, camY, time, this.portalLightsFor(null, roomIndex));
        for (const { room, cells, torches } of this.visibleRoomLighting) {
          light.save(); light.beginPath();
          for (const cell of cells) light.rect(Math.round(cell.tx * TILE - camX), Math.round(cell.ty * TILE - camY - Wilds.Buildings.WALL_HEIGHT), TILE, TILE + Wilds.Buildings.WALL_HEIGHT);
          light.clip(); light.clearRect(0, 0, VIEW_W, VIEW_H);
          this.drawLighting({ darkness: 0.72, warm: 0 }, torches, camX, camY, time, this.portalLightsFor(room, roomIndex));
          light.restore();
        }
      } finally { this.ctx = original; }
      hd.globalCompositeOperation = "source-atop";
      hd.drawImage(this.projectileLightCanvas, 0, 0);
      hd.globalCompositeOperation = "destination-out"; hd.imageSmoothingEnabled = false;
      hd.drawImage(this.foregroundCanvas, 0, 0);
      hd.globalCompositeOperation = "source-over";
    },

    drawProjectiles(projectiles, camX, camY, hd = false) {
      const ctx = this.ctx;
      for (const projectile of projectiles) {
        if ((projectile.type === "culling_bullet") !== hd) continue;
        const sx = projectile.x - camX;
        const sy = projectile.y - camY;
        if (sx < -20 || sy < -20 || sx > VIEW_W + 20 || sy > VIEW_H + 20) continue;
        const angle = Math.atan2(projectile.vy, projectile.vx);
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(angle);
        if (projectile.type === "culling_bullet") {
          ctx.lineCap = "round";
          const trail = ctx.createLinearGradient(-12, 0, 4, 0);
          trail.addColorStop(0, "rgba(25,68,220,0)"); trail.addColorStop(1, "rgba(45,102,255,0.28)");
          ctx.strokeStyle = trail; ctx.lineWidth = 5.6; ctx.beginPath(); ctx.moveTo(-12, 0); ctx.lineTo(3, 0); ctx.stroke();
          ctx.strokeStyle = "#2055e8"; ctx.lineWidth = 3.6; ctx.beginPath(); ctx.moveTo(-9, 0); ctx.lineTo(3, 0); ctx.stroke();
          ctx.strokeStyle = "#689aff"; ctx.lineWidth = 1.3; ctx.beginPath(); ctx.moveTo(-3, 0); ctx.lineTo(3, 0); ctx.stroke();
        } else if (projectile.owner === "player") {
          ctx.fillStyle = "#e8dfc2";
          ctx.fillRect(-6, -1, 12, 1);
          ctx.fillStyle = "#b7aa8c";
          ctx.fillRect(4, -2, 2, 3);
          ctx.fillStyle = "#d7c7a3";
          ctx.fillRect(-7, -2, 2, 3);
        } else {
          ctx.fillStyle = "#d8c7a2";
          ctx.fillRect(-6, -1, 12, 1);
          ctx.fillStyle = "#9e3f32";
          ctx.fillRect(-7, -2, 3, 3);
          ctx.fillStyle = "#5b4a37";
          ctx.fillRect(4, -2, 2, 3);
        }
        ctx.restore();
      }
    },

    drawDiveBubbles(time) {
      const ctx = this.ctx;
      const bubbles = [
        { x: -10, y: 6, phase: 0.08, speed: 0.22, size: 1 },
        { x: -6, y: 9, phase: 0.43, speed: 0.31, size: 1 },
        { x: 8, y: 7, phase: 0.71, speed: 0.2, size: 2 },
        { x: 12, y: 4, phase: 0.27, speed: 0.34, size: 1 },
        { x: 2, y: 10, phase: 0.59, speed: 0.26, size: 1 },
      ];

      for (let i = 0; i < bubbles.length; i += 1) {
        const bubble = bubbles[i];
        const cycle = (time * bubble.speed + bubble.phase) % 1;
        const x = (this.playerScreenX ?? CENTER_X) + bubble.x + Math.sin((time + bubble.phase) * 1.7) * 1.5;
        const y = (this.playerScreenY ?? CENTER_Y) + bubble.y - cycle * 23;
        const alpha = (1 - cycle) * 0.42;

        ctx.fillStyle = "rgba(195, 233, 227, " + alpha.toFixed(3) + ")";
        ctx.fillRect(Math.round(x), Math.round(y), bubble.size, bubble.size);
      }
    },

    drawPlayer(player, portalOutline = false) {
      if (player.portalFrozen && !portalOutline) return;
      const ctx = this.ctx;
      const cx = this.playerScreenX ?? CENTER_X;
      const cy = this.playerScreenY ?? CENTER_Y;
      const moving = player.moving;
      const phase = this.reduceMotion ? 0 : player.walkPhase * Math.PI * 2;
      const bob = moving && !this.reduceMotion ? (Math.sin(phase * 2) >= 0 ? 0 : -1) : 0;
      const stride = moving && !this.reduceMotion ? Math.sin(phase) : 0;
      const facing = player.facing;

      if (player.isDiving) {
        ctx.fillStyle = "rgba(192, 230, 222, 0.12)";
        ctx.beginPath();
        ctx.ellipse(cx, cy + 8, 9, 2.6, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = "rgba(193, 233, 225, 0.28)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(cx, cy + 8, 13, 3.7, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = PLAYER.shadow;
        ctx.beginPath();
        ctx.ellipse(cx, cy + 8, 8, 2.5, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      const bodyY = cy - 2 + bob;

      const legOffset = Math.round(stride * 1.5);
      const leftLift = legOffset > 0 ? 1 : 0;
      const rightLift = legOffset < 0 ? 1 : 0;

      this.pixel(cx - 4, bodyY + 5, 3, 4 - leftLift, PLAYER.pants);
      this.pixel(cx + 1, bodyY + 5, 3, 4 - rightLift, PLAYER.pants);
      this.pixel(cx - 4, bodyY + 8 - leftLift, 3, 2, PLAYER.boot);
      this.pixel(cx + 1, bodyY + 8 - rightLift, 3, 2, PLAYER.boot);

      if (facing === "left" || facing === "right") {
        const backX = facing === "right" ? cx - 6 : cx + 3;
        this.pixel(backX, bodyY, 3, 5, PLAYER.packShade);
        this.pixel(backX, bodyY + 1, 1, 1, PLAYER.pack);
      }

      this.pixel(cx - 5, bodyY, 10, 7, PLAYER.outline);
      this.pixel(cx - 4, bodyY + 1, 8, 6, PLAYER.cloak);
      this.pixel(cx - 4, bodyY + 1, 2, 4, PLAYER.cloakLight);
      this.pixel(cx + 2, bodyY + 2, 2, 5, PLAYER.cloakShade);
      this.pixel(cx - 4, bodyY + 5, 8, 1, PLAYER.hatBand);
      this.pixel(cx - 4, bodyY, 8, 1, PLAYER.scarf);

      this.pixel(cx - 5, bodyY + 2, 1, 3, PLAYER.skinShade);
      this.pixel(cx + 4, bodyY + 2, 1, 3, PLAYER.skinShade);

      if (facing === "up") {
        this.pixel(cx - 4, bodyY + 1, 8, 5, PLAYER.packShade);
        this.pixel(cx - 3, bodyY + 1, 6, 4, PLAYER.pack);
        this.pixel(cx - 3, bodyY + 1, 1, 4, "rgba(255, 238, 198, 0.2)");
        this.pixel(cx - 4, bodyY + 5, 8, 1, PLAYER.hatBand);
        this.pixel(cx - 5, bodyY + 2, 1, 3, PLAYER.hatBand);
        this.pixel(cx + 4, bodyY + 2, 1, 3, PLAYER.hatBand);
      }

      this.pixel(cx - 4, cy - 10 + bob, 8, 7, PLAYER.outline);
      this.pixel(cx - 3, cy - 9 + bob, 6, 5, PLAYER.skin);

      if (facing === "up") {
        this.pixel(cx - 3, cy - 9 + bob, 6, 4, PLAYER.hair);
        this.pixel(cx - 3, cy - 5 + bob, 6, 1, PLAYER.skinShade);
      } else if (facing === "left") {
        this.pixel(cx - 3, cy - 9 + bob, 3, 4, PLAYER.hair);
        this.pixel(cx - 4, cy - 7 + bob, 1, 1, PLAYER.outline);
      } else if (facing === "right") {
        this.pixel(cx, cy - 9 + bob, 3, 4, PLAYER.hair);
        this.pixel(cx + 3, cy - 7 + bob, 1, 1, PLAYER.outline);
      } else {
        this.pixel(cx - 3, cy - 9 + bob, 6, 2, PLAYER.hair);
        this.pixel(cx - 2, cy - 7 + bob, 1, 1, PLAYER.outline);
        this.pixel(cx + 1, cy - 7 + bob, 1, 1, PLAYER.outline);
        this.pixel(cx - 1, cy - 5 + bob, 2, 1, PLAYER.skinShade);
      }

      // Hat brim, band, crown.
      this.pixel(cx - 7, cy - 12 + bob, 14, 3, PLAYER.outline);
      this.pixel(cx - 6, cy - 12 + bob, 12, 1, PLAYER.hatShade);
      this.pixel(cx - 6, cy - 11 + bob, 12, 1, PLAYER.hat);
      this.pixel(cx - 4, cy - 13 + bob, 8, 1, PLAYER.hatBand);
      this.pixel(cx - 4, cy - 16 + bob, 8, 3, PLAYER.outline);
      this.pixel(cx - 3, cy - 16 + bob, 6, 3, PLAYER.hat);
      this.pixel(cx - 2, cy - 16 + bob, 3, 1, PLAYER.hatLight);

      if (facing === "left") {
        this.pixel(cx - 8, cy - 11 + bob, 1, 1, PLAYER.hatLight);
      } else if (facing === "right") {
        this.pixel(cx + 7, cy - 11 + bob, 1, 1, PLAYER.hatLight);
      }

      // Both water depths cover the waist; only deep water uses diving effects.
      if (player.isDiving || player.isWading) {
        ctx.fillStyle = "rgba(20, 78, 88, 0.26)";
        ctx.fillRect(cx - 8, cy + 2, 16, 8);
        ctx.fillStyle = "rgba(183, 228, 220, 0.22)";
        ctx.fillRect(cx - 9, cy + 2, 18, 1);
      }
    },
  });
})();
