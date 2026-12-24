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

    drawHammerChargePreview(target, camX, camY, time) {
      const ctx = this.ctx;
      const sx = target.startX - camX;
      const sy = target.startY - camY;
      const ex = target.endX - camX;
      const ey = target.endY - camY;
      const r = target.radius;
      const dist = Math.hypot(ex - sx, ey - sy);
      const ready = target.ready !== false;
      const fill = ready ? "rgba(255, 198, 64, 0.18)" : "rgba(176, 168, 152, 0.12)";
      const stroke = ready ? "#ffd65c" : "#b3aa98";
      const endStroke = target.hitWall ? "#ff7352" : stroke;

      ctx.save();
      ctx.beginPath();
      if (dist < 0.5) {
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
      } else {
        const angle = Math.atan2(ey - sy, ex - sx);
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(angle);
        ctx.arc(0, 0, r, Math.PI / 2, -Math.PI / 2, false);
        ctx.lineTo(dist, -r);
        ctx.arc(dist, 0, r, -Math.PI / 2, Math.PI / 2, false);
        ctx.closePath();
        ctx.restore();
      }
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = stroke;
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Animated directional chevrons along charge axis.
      if (dist >= 12) {
        const angle = Math.atan2(ey - sy, ex - sx);
        const spacing = 18;
        const shift = this.reduceMotion ? 0 : (time * 36) % spacing;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(angle);
        ctx.strokeStyle = ready ? "rgba(255, 232, 132, 0.85)" : "rgba(205, 198, 184, 0.55)";
        ctx.lineWidth = 1.5;
        for (let d = 10 + shift; d <= dist - 6; d += spacing) {
          ctx.beginPath();
          ctx.moveTo(d - 5, -6);
          ctx.lineTo(d + 2, 0);
          ctx.lineTo(d - 5, 6);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Endpoint ring (highlighted in orange-red if stopped by a wall).
      ctx.beginPath();
      ctx.arc(ex, ey, target.hitWall ? 6.5 : 5, 0, Math.PI * 2);
      ctx.fillStyle = target.hitWall ? "rgba(255, 115, 82, 0.28)" : "rgba(255, 214, 92, 0.22)";
      ctx.fill();
      ctx.strokeStyle = endStroke;
      ctx.lineWidth = 1.3;
      ctx.stroke();

      // Pulsing lock rings under every creature expected to be hit.
      if (target.hitMobs?.length) {
        const pulse = this.reduceMotion ? 1 : (0.9 + Math.sin(time * 9) * 0.14);
        for (const mob of target.hitMobs) {
          const mx = mob.x - camX;
          const my = mob.y - camY;
          ctx.beginPath();
          ctx.arc(mx, my, 12 * pulse, 0, Math.PI * 2);
          ctx.strokeStyle = "#ff6647";
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(mx, my, 9.5 * pulse, 0, Math.PI * 2);
          ctx.strokeStyle = "rgba(255, 226, 122, 0.85)";
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
      ctx.restore();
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
      const ctx = this.ctx, B = Wilds.Buildings;
      const ordered = objects.filter(o => !B.isRoof(o) && !B.isFloor(o))
        .sort((a, b) => a.ty - b.ty || a.tx - b.tx || Number(a.type === "torch") - Number(b.type === "torch"));
      for (const object of ordered) {
        const x = Math.round(object.tx * TILE - camX), y = Math.round(object.ty * TILE - camY);
        if (x > VIEW_W + TILE || y > VIEW_H + 40 || x + TILE < -TILE || y + TILE < -40) continue;
        if (B.isBlocking(object) && !Wilds.isTreeFeature(Wilds.FEATURE[object.type.toUpperCase()]) &&
            object.type !== "tree" && object.type !== "birch_tree" && object.type !== "pine_tree" &&
            object.type !== "apple_tree" && object.type !== "date_palm" &&
            object.type !== "cactus" && object.type !== "flower_cactus" && object.type !== "prickly_pear" &&
            object.type !== "desert_aloe") {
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
      else if (object.type === "birch_tree") this.drawBirchTree(object.tx, object.ty, x, y, this.world.seed);
      else if (object.type === "pine_tree") this.drawPineTree(object.tx, object.ty, x, y, this.world.seed);
      else if (object.type === "apple_tree") this.drawAppleTree(object.tx, object.ty, x, y, this.world.seed);
      else if (object.type === "date_palm") this.drawDatePalm(object.tx, object.ty, x, y, this.world.seed);
      else if (object.type === "cactus") this.drawCactus(object.tx, object.ty, x, y, this.world.seed);
      else if (object.type === "flower_cactus") this.drawFlowerCactus(object.tx, object.ty, x, y, this.world.seed);
      else if (object.type === "prickly_pear") this.drawPricklyPear(object.tx, object.ty, x, y, this.world.seed);
      else if (object.type === "desert_aloe") this.drawDesertAloe(object.tx, object.ty, x, y, this.world.seed);
      else if (["wall", "dungeon_wall", "monster_cage", "wood_door", "wood_fence", "fence_gate", "desert_wall", "desert_door", "desert_pillar", "desert_totem"].includes(object.type)) this.drawBuilding(object, x, y, time);
      else if (object.type === "workbench") this.drawPlacedWorkbench(x, y);
      else if (object.type === "torch") {
        const solid = this.buildingsAt(object.tx, object.ty).find(Wilds.Buildings.isBlocking);
        this.drawPlacedTorch(x, y - (solid ? Wilds.Buildings.height(solid) : 0), time, object.id);
      } else if (object.type === "stele") this.drawPlacedStele(x, y);
      else if (object.type === "respawn_stele") this.drawPlacedRespawnStele(x, y, time, object.active, object.id);
      else if (object.type === "bed") this.drawPlacedBed(x, y);
      else if (object.type === "storage_chest") this.drawPlacedChest(x, y);
      else if (object.type === "furnace") this.drawPlacedFurnace(x, y);
      else if (object.type === "weather_forecaster") this.drawPlacedWeatherForecaster(x, y, time, object.id);
      else if (object.type === "floor_lantern") this.drawPlacedFloorLantern(x, y, time, object.id);
      else if (Wilds.Buildings.isSeagrass(object)) this.drawSeagrass?.(x, y, object.type === "large_seagrass", time, object.tx, object.ty);
      else if (Wilds.Buildings.isFloor(object)) this.drawFloors([object], camX, camY);
      else if (Wilds.Buildings.isRoof(object)) this.drawRoofModel(x, y - Wilds.Buildings.WALL_HEIGHT, object.type);
    },

    fixtureBounds(object) {
      let height = Wilds.Buildings.height(object);
      if (object.type === "tree") return {
        left: object.tx * TILE - 1, right: (object.tx + 1) * TILE + 2,
        top: object.ty * TILE - height, bottom: (object.ty + 1) * TILE + 2,
      };
      if (object.type === "cactus") return {
        left: object.tx * TILE + 2, right: (object.tx + 1) * TILE - 2,
        top: object.ty * TILE - height, bottom: (object.ty + 1) * TILE,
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
      const B = Wilds.Buildings;
      if (!this.viewerRoom && this.roomIndex?.at(object.tx, object.ty)) return [];
      const a = this.fixtureBounds(object);
      return objects.filter(front => {
        if (front.ty <= object.ty || B.isRoof(front) || B.isFloor(front)) return false;
        const b = this.fixtureBounds(front);
        return b.left < a.right && b.right > a.left && b.top < a.bottom && b.bottom > a.top;
      });
    },

    drawOccludedFixtures(objects, camX, camY, time) {
      const ctx = this.ctx, B = Wilds.Buildings;
      const visible = objects.filter(o => !B.isRoof(o) && o.tx * TILE > camX - TILE &&
        o.tx * TILE < camX + VIEW_W + TILE && o.ty * TILE > camY - TILE && o.ty * TILE < camY + VIEW_H + 40);
      const foregroundTiles = new Map();
      for (const object of visible) {
        if (B.isFloor(object)) continue;
        const key = `${object.tx},${object.ty}`;
        if (!foregroundTiles.has(key)) foregroundTiles.set(key, []);
        foregroundTiles.get(key).push(object);
      }
      this.occlusionGhostCount = 0;
      for (const object of visible) {
        const candidates = B.fixturesInTiles(foregroundTiles,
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
      const lift = Wilds.Buildings.isRoof(object) ? Wilds.Buildings.WALL_HEIGHT : Wilds.Buildings.height(object);
      ctx.lineTo(Math.round(object.tx * TILE - camX + 10), Math.round(object.ty * TILE - camY + 10 - lift));
      ctx.stroke(); ctx.restore();
    },

    drawFloors(objects, camX, camY) {
      const ctx = this.ctx, B = Wilds.Buildings;
      for (const o of objects) {
        if (!B.isFloor(o)) continue;
        const x = Math.round(o.tx * TILE - camX), y = Math.round(o.ty * TILE - camY);
        if (x >= VIEW_W || y >= VIEW_H || x <= -TILE || y <= -TILE) continue;
        if (o.type === "acupressure_mat") {
          ctx.fillStyle = "#263d28"; ctx.fillRect(x, y, TILE, TILE);
          ctx.fillStyle = "#48914c"; ctx.fillRect(x + 1, y + 1, 18, 18);
          ctx.fillStyle = "#76bf6f"; ctx.fillRect(x + 1, y + 1, 18, 1); ctx.fillRect(x + 1, y + 1, 1, 18);
          ctx.fillStyle = "#2e6331"; ctx.fillRect(x + 1, y + 18, 18, 1); ctx.fillRect(x + 18, y + 1, 1, 18);
          for (let py = 4; py <= 14; py += 5) {
            for (let px = 4; px <= 14; px += 5) {
              ctx.fillStyle = "#495661"; ctx.fillRect(x + px, y + py + 1, 2, 2);
              ctx.fillStyle = "#d9e4ec"; ctx.fillRect(x + px, y + py, 2, 2);
              ctx.fillStyle = "#ffffff"; ctx.fillRect(x + px, y + py, 1, 1);
            }
          }
          continue;
        }
        if (o.type === "desert_floor") {
          const t = this.frameTime || 0;
          if (o.floorStyle === "vault_carpet") {
            ctx.fillStyle = "#5c3b10"; ctx.fillRect(x, y, TILE, TILE);
            ctx.fillStyle = "#d9a63b"; ctx.fillRect(x + 1, y + 1, 18, 18);
            ctx.fillStyle = "#8a1824"; ctx.fillRect(x, y + 3, TILE, 14);
            ctx.fillStyle = "#b82534"; ctx.fillRect(x, y + 5, TILE, 10);
            ctx.fillStyle = "#f7d46d"; ctx.fillRect(x, y + 3, TILE, 1); ctx.fillRect(x, y + 16, TILE, 1);
            ctx.fillStyle = "#ffeaa0"; ctx.fillRect(x + 8, y + 8, 4, 4);
            ctx.fillStyle = "#8a1824"; ctx.fillRect(x + 9, y + 9, 2, 2);
            continue;
          }
          if (o.floorStyle === "vault_throne") {
            ctx.fillStyle = "#3a250b"; ctx.fillRect(x, y, TILE, TILE);
            ctx.fillStyle = "#f0c14b"; ctx.fillRect(x + 1, y + 1, 18, 18);
            ctx.fillStyle = "#1b365e"; ctx.fillRect(x + 3, y + 3, 14, 14);
            ctx.fillStyle = "#d9a233"; ctx.fillRect(x + 5, y + 5, 10, 10);
            ctx.fillStyle = "#fff1ad"; ctx.fillRect(x + 8, y + 8, 4, 4);
            continue;
          }
          if (o.altarStyle) {
            const totem = Number.isInteger(o.altarCenterTx)
              ? this.buildingsAt?.(o.altarCenterTx, o.altarCenterTy)?.find?.(b => b.type === "desert_totem")
              : null;
            const lit = Boolean(totem?.activated);
            const pulse = lit ? (this.reduceMotion ? 0.9 : 0.7 + Math.sin(t * 4.5) * 0.3) : 0;
            if (o.altarStyle === "altar_step") {
              ctx.fillStyle = "#3d2608"; ctx.fillRect(x, y, TILE, TILE);
              ctx.fillStyle = "#b98427"; ctx.fillRect(x + 1, y + 1, 18, 18);
              ctx.fillStyle = "#e3b549"; ctx.fillRect(x + 2, y + 2, 16, 15);
              ctx.fillStyle = "#fff0aa"; ctx.fillRect(x + 2, y + 2, 16, 1);
              ctx.fillStyle = "#1d466e"; ctx.fillRect(x + 4, y + 8, 12, 3);
              ctx.fillStyle = "#f5d46e"; ctx.fillRect(x + 5, y + 9, 10, 1);
              continue;
            }
            if (o.altarStyle === "altar_path") {
              const vertical = Math.abs(o.altarDy || 0) > Math.abs(o.altarDx || 0);
              ctx.fillStyle = "#5c3b0e"; ctx.fillRect(x, y, TILE, TILE);
              ctx.fillStyle = "#e6b84c"; ctx.fillRect(x + 1, y + 1, 18, 18);
              ctx.fillStyle = "#7a1a25";
              if (vertical) {
                ctx.fillRect(x + 3, y, 14, TILE);
                ctx.fillStyle = "#b02836"; ctx.fillRect(x + 5, y, 10, TILE);
                ctx.fillStyle = lit ? "#ffe875" : "#f0c755";
                ctx.fillRect(x + 3, y, 1, TILE); ctx.fillRect(x + 16, y, 1, TILE);
                ctx.fillRect(x + 9, y + 3, 2, 4); ctx.fillRect(x + 9, y + 12, 2, 4);
              } else {
                ctx.fillRect(x, y + 3, TILE, 14);
                ctx.fillStyle = "#b02836"; ctx.fillRect(x, y + 5, TILE, 10);
                ctx.fillStyle = lit ? "#ffe875" : "#f0c755";
                ctx.fillRect(x, y + 3, TILE, 1); ctx.fillRect(x, y + 16, TILE, 1);
                ctx.fillRect(x + 3, y + 9, 4, 2); ctx.fillRect(x + 12, y + 9, 4, 2);
              }
              continue;
            }
            if (o.altarStyle === "altar_core") {
              // Seamless 3x3 dark lapis & gold solar astrolabe centered on (altarCenterTx, altarCenterTy).
              const dx = o.altarDx || 0;
              const dy = o.altarDy || 0;
              ctx.fillStyle = "#11223d"; ctx.fillRect(x, y, TILE, TILE);
              ctx.fillStyle = "#1a355c"; ctx.fillRect(x + 1, y + 1, 18, 18);
              const centerX = x + 10 - dx * TILE;
              const centerY = y + 10 - dy * TILE;
              ctx.save();
              ctx.strokeStyle = lit ? "rgba(255, 224, 96, " + (0.65 + pulse * 0.35).toFixed(2) + ")" : "#d9a73b";
              ctx.lineWidth = lit ? 1.8 : 1.3;
              ctx.beginPath(); ctx.arc(centerX, centerY, 26, 0, Math.PI * 2); ctx.stroke();
              ctx.beginPath(); ctx.arc(centerX, centerY, 18, 0, Math.PI * 2); ctx.stroke();
              // 8-point radiating solar star lines
              ctx.strokeStyle = lit ? "rgba(255, 240, 148, " + (0.55 + pulse * 0.4).toFixed(2) + ")" : "rgba(217, 167, 59, 0.72)";
              ctx.lineWidth = 1;
              for (let i = 0; i < 8; i += 1) {
                const a = i * (Math.PI / 4) + (lit ? t * 0.35 : 0);
                ctx.beginPath();
                ctx.moveTo(centerX + Math.cos(a) * 8, centerY + Math.sin(a) * 8);
                ctx.lineTo(centerX + Math.cos(a) * 26, centerY + Math.sin(a) * 26);
                ctx.stroke();
              }
              ctx.restore();
              if (lit) {
                ctx.fillStyle = "rgba(255, 214, 74, " + (0.12 + pulse * 0.12).toFixed(3) + ")";
                ctx.fillRect(x, y, TILE, TILE);
              }
              // Gold corner rivets
              ctx.fillStyle = "#ffe587";
              ctx.fillRect(x + 1, y + 1, 2, 2); ctx.fillRect(x + 17, y + 1, 2, 2);
              ctx.fillRect(x + 1, y + 17, 2, 2); ctx.fillRect(x + 17, y + 17, 2, 2);
              continue;
            }
            // altar_court sun-wheel mosaic stone
            ctx.fillStyle = "#6e4b14"; ctx.fillRect(x, y, TILE, TILE);
            ctx.fillStyle = (o.tx + o.ty) % 2 ? "#e2b24a" : "#ecc15c";
            ctx.fillRect(x + 1, y + 1, 18, 18);
            ctx.fillStyle = "#1b3d61";
            ctx.fillRect(x + 3, y + 3, 14, 1); ctx.fillRect(x + 3, y + 16, 14, 1);
            ctx.fillRect(x + 3, y + 3, 1, 14); ctx.fillRect(x + 16, y + 3, 1, 14);
            ctx.fillStyle = "#f7dc84"; ctx.fillRect(x + 7, y + 7, 6, 6);
            ctx.fillStyle = lit ? "#ffde5e" : "#22527d"; ctx.fillRect(x + 9, y + 9, 2, 2);
            continue;
          }
          ctx.fillStyle = "#8a5e19"; ctx.fillRect(x, y, TILE, TILE);
          ctx.fillStyle = (o.tx + o.ty) % 2 ? "#e7b94f" : "#f0c862";
          ctx.fillRect(x + 1, y + 1, 18, 18);
          ctx.fillStyle = "#fce79f";
          ctx.fillRect(x + 1, y + 1, 18, 1); ctx.fillRect(x + 1, y + 1, 1, 18);
          ctx.fillStyle = "#b88227";
          ctx.fillRect(x + 1, y + 18, 18, 1); ctx.fillRect(x + 18, y + 1, 1, 18);
          // Geometric sandstone meander inlay & corner brass rivets
          ctx.fillStyle = "#c9922f";
          ctx.fillRect(x + 3, y + 3, 14, 1); ctx.fillRect(x + 3, y + 16, 14, 1);
          ctx.fillRect(x + 3, y + 3, 1, 14); ctx.fillRect(x + 16, y + 3, 1, 14);
          ctx.fillStyle = "#d9a23b";
          ctx.fillRect(x + 7, y + 7, 6, 6);
          ctx.fillStyle = "#f7dc84";
          ctx.fillRect(x + 8, y + 8, 4, 4);
          ctx.fillStyle = "#fff1b8";
          ctx.fillRect(x + 2, y + 2, 1, 1); ctx.fillRect(x + 17, y + 2, 1, 1);
          ctx.fillRect(x + 2, y + 17, 1, 1); ctx.fillRect(x + 17, y + 17, 1, 1);
          continue;
        }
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

    drawCactus(tx, ty, x, y, seed = 0) {
      const ctx = this.ctx;
      const hash = ((Math.imul(tx + 17, 73856093) ^ Math.imul(ty - 23, 19349663) ^ seed) >>> 0);
      const tall = (hash % 3) === 0;
      const top = y - (tall ? 12 : 8);
      // Ground shadow
      ctx.fillStyle = "rgba(42, 28, 10, 0.30)";
      ctx.beginPath(); ctx.ellipse(x + 10, y + 17, 7, 2.4, 0, 0, Math.PI * 2); ctx.fill();
      // Left L-shaped arm with rounded top & vertical rib shading
      const lTop = top + (hash % 2 ? 5 : 7);
      ctx.fillStyle = "#16361a";
      ctx.fillRect(x + 1, lTop, 5, 7);
      ctx.fillRect(x + 2, lTop + 5, 5, 3);
      ctx.fillStyle = "#2d7835";
      ctx.fillRect(x + 2, lTop + 1, 3, 5);
      ctx.fillRect(x + 3, lTop + 5, 4, 2);
      ctx.fillStyle = "#62bf5c";
      ctx.fillRect(x + 2, lTop + 1, 1, 4);
      // Right L-shaped arm offset vertically
      const rTop = top + (hash % 2 ? 9 : 4);
      ctx.fillStyle = "#16361a";
      ctx.fillRect(x + 14, rTop, 5, 7);
      ctx.fillRect(x + 13, rTop + 5, 5, 3);
      ctx.fillStyle = "#286c30";
      ctx.fillRect(x + 15, rTop + 1, 3, 5);
      ctx.fillRect(x + 13, rTop + 5, 4, 2);
      ctx.fillStyle = "#52ab4d";
      ctx.fillRect(x + 15, rTop + 1, 1, 4);
      // Main rounded ribbed trunk
      ctx.fillStyle = "#132f17";
      ctx.fillRect(x + 7, top - 1, 6, 2);
      ctx.fillRect(x + 6, top, 8, y + 17 - top);
      ctx.fillStyle = "#2a7032";
      ctx.fillRect(x + 7, top, 6, y + 16 - top);
      ctx.fillStyle = "#3f9c47";
      ctx.fillRect(x + 8, top, 3, y + 15 - top);
      ctx.fillStyle = "#74cf6b";
      ctx.fillRect(x + 8, top + 1, 1, y + 13 - top);
      // Subtle vertical grooves
      ctx.fillStyle = "#1f5626";
      ctx.fillRect(x + 10, top + 2, 1, y + 13 - top);
      ctx.fillRect(x + 12, top + 3, 1, y + 12 - top);
      // Crisp pale spines
      ctx.fillStyle = "#f7f4c2";
      for (let sy = top + 3; sy < y + 15; sy += 4) {
        ctx.fillRect(x + 5, sy, 1, 1);
        ctx.fillRect(x + 14, sy + 1, 1, 1);
      }
      ctx.fillRect(x + 1, lTop + 2, 1, 1);
      ctx.fillRect(x + 18, rTop + 2, 1, 1);
    },

    drawFlowerCactus(tx, ty, x, y, seed = 0) {
      this.drawCactus(tx, ty, x, y, seed);
      const ctx = this.ctx;
      const hash = ((Math.imul(tx + 17, 73856093) ^ Math.imul(ty - 23, 19349663) ^ seed) >>> 0);
      const tall = (hash % 3) === 0;
      const top = y - (tall ? 12 : 8);
      const petal = (hash % 2 === 0) ? "#ffdf4a" : "#ff4d6d";
      const petalHi = (hash % 2 === 0) ? "#fff9b0" : "#ff9fb0";
      ctx.fillStyle = "#5a1a28";
      ctx.fillRect(x + 6, top - 4, 8, 4);
      ctx.fillStyle = petal;
      ctx.fillRect(x + 7, top - 5, 6, 4);
      ctx.fillRect(x + 6, top - 3, 8, 2);
      ctx.fillStyle = petalHi;
      ctx.fillRect(x + 8, top - 4, 3, 2);
      ctx.fillStyle = "#fff5b5";
      ctx.fillRect(x + 9, top - 3, 2, 1);
      // Small side bud hint showing cactus fruit is ready
      ctx.fillStyle = "#d43572";
      ctx.fillRect(x + 14, top + 1, 2, 2);
    },

    drawPricklyPear(tx, ty, x, y, seed = 0) {
      const ctx = this.ctx;
      const hash = ((Math.imul(tx + 29, 73856093) ^ Math.imul(ty + 11, 19349663) ^ seed) >>> 0);
      ctx.fillStyle = "rgba(42, 28, 10, 0.28)";
      ctx.beginPath(); ctx.ellipse(x + 10, y + 16, 8, 2.5, 0, 0, Math.PI * 2); ctx.fill();

      const drawPad = (px, py, rx, ry, rot) => {
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(rot);
        ctx.fillStyle = "#16381a";
        ctx.beginPath(); ctx.ellipse(0, 0, rx + 1, ry + 1, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#33853c";
        ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#62bf5c";
        ctx.beginPath(); ctx.ellipse(-rx * 0.25, -ry * 0.2, rx * 0.45, ry * 0.4, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#f7f4c2";
        ctx.fillRect(-1, -1, 1, 1);
        ctx.fillRect(Math.round(rx * 0.35), 1, 1, 1);
        ctx.restore();
      };
      // Chunky squat stacked pads
      drawPad(x + 10, y + 11, 6, 5.2, 0);
      drawPad(x + 5, y + 5, 4.2, 3.8, -0.45);
      drawPad(x + 15, y + 6, 4.0, 3.6, 0.42);
      drawPad(x + 10, y + 2, 3.6, 3.2, hash % 2 ? 0.12 : -0.12);
      if (hash % 3 === 0) {
        ctx.fillStyle = "#ffdf4a";
        ctx.fillRect(x + 9, y - 2, 3, 2);
      }
    },

    drawDatePalm(tx, ty, x, y, seed = 0) {
      const ctx = this.ctx;
      const hash = ((Math.imul(tx - 13, 73856093) ^ Math.imul(ty + 31, 19349663) ^ seed) >>> 0);
      const sway = hash % 2 ? 1 : -1;
      const bx = x + 10;
      const by = y + 17;
      const topX = bx + sway * 3;
      const topY = y - 16;

      ctx.fillStyle = "rgba(42, 28, 10, 0.30)";
      ctx.beginPath(); ctx.ellipse(bx, by, 8.5, 2.5, 0, 0, Math.PI * 2); ctx.fill();

      // Curved ringed palm trunk
      ctx.lineCap = "round";
      ctx.strokeStyle = "#4a2c12";
      ctx.lineWidth = 6.5;
      ctx.beginPath(); ctx.moveTo(bx, by); ctx.quadraticCurveTo(bx - sway * 2, y + 2, topX, topY); ctx.stroke();
      ctx.strokeStyle = "#8f5e2c";
      ctx.lineWidth = 4.5;
      ctx.beginPath(); ctx.moveTo(bx, by); ctx.quadraticCurveTo(bx - sway * 2, y + 2, topX, topY); ctx.stroke();
      // Trunk ring striations
      ctx.fillStyle = "#5c3917";
      for (let i = 1; i <= 6; i++) {
        const t = i / 7;
        const rx = bx + (topX - bx) * t - sway * 1.1 * Math.sin(t * Math.PI);
        const ry = by + (topY - by) * t;
        ctx.fillRect(Math.round(rx - 2), Math.round(ry), 4, 1);
      }

      // Hanging amber date fruit clusters beneath crown
      for (const ox of [-3, 1]) {
        ctx.fillStyle = "#52280d";
        ctx.fillRect(topX + ox, topY + 2, 3, 4);
        ctx.fillStyle = "#cf7728";
        ctx.fillRect(topX + ox, topY + 2, 2, 3);
        ctx.fillStyle = "#ffcb75";
        ctx.fillRect(topX + ox, topY + 2, 1, 1);
      }

      // Lush arching feathered palm fronds
      const fronds = [
        [-14, -1], [-12, -8], [-6, -12], [6, -12], [12, -8], [14, -1],
      ];
      for (const [dx, dy] of fronds) {
        ctx.strokeStyle = "#1d4520";
        ctx.lineWidth = 3.8;
        ctx.beginPath(); ctx.moveTo(topX, topY); ctx.quadraticCurveTo(topX + dx * 0.55, topY + dy - 4, topX + dx, topY + dy + 4); ctx.stroke();
        ctx.strokeStyle = "#48993b";
        ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.moveTo(topX, topY); ctx.quadraticCurveTo(topX + dx * 0.55, topY + dy - 4, topX + dx, topY + dy + 4); ctx.stroke();
        ctx.strokeStyle = "#8ed959";
        ctx.lineWidth = 0.9;
        ctx.beginPath(); ctx.moveTo(topX, topY - 0.5); ctx.quadraticCurveTo(topX + dx * 0.5, topY + dy - 4.5, topX + dx * 0.85, topY + dy + 1); ctx.stroke();
      }
      ctx.fillStyle = "#3c7a2d";
      ctx.beginPath(); ctx.arc(topX, topY, 2.5, 0, Math.PI * 2); ctx.fill();
    },

    drawDesertAloe(tileX, tileY, sx, sy, seed = 0) {
      const ctx = this.ctx;
      const hash = ((Math.imul(tileX + 19, 73856093) ^ Math.imul(tileY - 13, 19349663) ^ seed) >>> 0);
      const cx = sx + 10;
      const cy = sy + 13 + (hash & 1);

      ctx.fillStyle = "rgba(38, 24, 8, 0.34)";
      ctx.beginPath();
      ctx.ellipse(cx, cy + 4, 10, 3.0, 0, 0, Math.PI * 2);
      ctx.fill();

      const drawBlade = (bx, by, tx, ty, halfW, fillColor, hiColor) => {
        const dx = tx - bx;
        const dy = ty - by;
        const len = Math.max(1, Math.hypot(dx, dy));
        const nx = -dy / len;
        const ny = dx / len;
        const midX = bx + dx * 0.42;
        const midY = by + dy * 0.42;
        const lx = midX + nx * halfW;
        const ly = midY + ny * halfW;
        const rx = midX - nx * halfW;
        const ry = midY - ny * halfW;

        ctx.fillStyle = fillColor;
        ctx.strokeStyle = "#0f2d1f";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(bx + nx * halfW * 0.55, by + ny * halfW * 0.55);
        ctx.quadraticCurveTo(lx, ly, tx, ty);
        ctx.quadraticCurveTo(rx, ry, bx - nx * halfW * 0.55, by - ny * halfW * 0.55);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Central succulent ridge highlight
        ctx.strokeStyle = hiColor;
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.quadraticCurveTo(bx + dx * 0.46, by + dy * 0.46, bx + dx * 0.82, by + dy * 0.82);
        ctx.stroke();

        // Pale marginal teeth along both edges
        ctx.fillStyle = "#f4ffde";
        for (const t of [0.35, 0.62]) {
          const px = bx + dx * t;
          const py = by + dy * t;
          const w = halfW * (1 - t * 0.55);
          ctx.fillRect(Math.round(px + nx * w), Math.round(py + ny * w), 1, 1);
          ctx.fillRect(Math.round(px - nx * w), Math.round(py - ny * w), 1, 1);
        }
      };

      // Back tall blades
      drawBlade(cx - 2, cy + 1, cx - 7, cy - 11, 2.7, "#217a4d", "#5ac984");
      drawBlade(cx + 2, cy + 1, cx + 7, cy - 11, 2.7, "#217a4d", "#5ac984");
      drawBlade(cx, cy, cx, cy - 14, 3.0, "#248855", "#6be093");

      // Mid wide spreading blades
      drawBlade(cx - 2, cy + 2, cx - 10.5, cy - 4.5, 2.8, "#34b06b", "#8cf0a5");
      drawBlade(cx + 2, cy + 2, cx + 10.5, cy - 4.5, 2.8, "#34b06b", "#8cf0a5");
      drawBlade(cx - 1.5, cy + 1, cx - 4.5, cy - 8.5, 2.5, "#34b06b", "#8cf0a5");
      drawBlade(cx + 1.5, cy + 1, cx + 4.5, cy - 8.5, 2.5, "#34b06b", "#8cf0a5");

      // Front plump bright blades
      drawBlade(cx - 1, cy + 2.5, cx - 6.5, cy + 2.5, 2.3, "#63d988", "#c8ffd1");
      drawBlade(cx + 1, cy + 2.5, cx + 6.5, cy + 2.5, 2.3, "#63d988", "#c8ffd1");

      // Crisp rosette heart bud
      ctx.fillStyle = "#c8ffd1";
      ctx.beginPath();
      ctx.arc(cx, cy - 1, 1.8, 0, Math.PI * 2);
      ctx.fill();
    },

    drawBuilding(object, x, y, time = 0) {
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
      if (object.type === "desert_wall") {
        const h = B.WALL_HEIGHT;
        const vault = Boolean(object.vaultId || object.indestructible);
        ctx.fillStyle = "#5c3b0e"; ctx.fillRect(x, y - h, TILE, TILE + h);
        // Sunlit top cap stone
        ctx.fillStyle = vault ? "#f5cf6a" : "#f2c65e"; ctx.fillRect(x + 1, y - h, 18, 17);
        ctx.fillStyle = "#d9a63c"; ctx.fillRect(x + 2, y - h + 2, 16, 13);
        ctx.fillStyle = "#fff2ba"; ctx.fillRect(x + 1, y - h, 18, 2);
        // Three staggered ashlar sandstone courses
        for (let row = 0; row < 3; row++) {
          ctx.fillStyle = row % 2 ? "#c99432" : "#dba843";
          ctx.fillRect(x + 1, y + row * 6 + 1, 18, 5);
          ctx.fillStyle = "#fae08e";
          ctx.fillRect(x + 1, y + row * 6 + 1, 18, 1);
          ctx.fillStyle = "#7d5517";
          ctx.fillRect(x, y + row * 6, TILE, 1);
          ctx.fillRect(x + (row % 2 ? 6 : 13), y + row * 6, 1, 6);
        }
        // Dark base ambient occlusion
        ctx.fillStyle = "rgba(48, 28, 6, 0.35)"; ctx.fillRect(x, y + 17, TILE, 3);
        if (vault) {
          // Bronze temple trim & ancient solar relief band for indestructible vault masonry
          ctx.fillStyle = "#6e460d"; ctx.fillRect(x, y - 3, TILE, 4);
          ctx.fillStyle = "#f2c144"; ctx.fillRect(x + 1, y - 2, 18, 2);
          ctx.fillStyle = "#a8242c"; ctx.fillRect(x + 8, y - 2, 4, 2);
          ctx.fillStyle = "#fff4bd"; ctx.fillRect(x + 9, y - 2, 2, 1);
          ctx.fillStyle = "#b57a1c"; ctx.fillRect(x, y - h, 2, TILE + h); ctx.fillRect(x + 18, y - h, 2, TILE + h);
          ctx.fillStyle = "#ffe68c"; ctx.fillRect(x, y - h, 1, 2); ctx.fillRect(x + 19, y - h, 1, 2);
        } else {
          ctx.fillStyle = "#7d5517"; ctx.fillRect(x, y - h, 1, TILE + h); ctx.fillRect(x + 19, y - h, 1, TILE + h);
        }
        return;
      }
      if (object.type === "desert_pillar") {
        const h = B.WALL_HEIGHT;
        const brazier = Boolean(object.altarBrazier || object.indestructible);
        const totem = (brazier && Number.isInteger(object.altarCenterTx))
          ? this.buildingsAt?.(object.altarCenterTx, object.altarCenterTy)?.find?.(b => b.type === "desert_totem")
          : null;
        const lit = Boolean(totem?.activated);
        // Three-tier stepped sandstone & gold plinth
        ctx.fillStyle = "#3f2708"; ctx.fillRect(x, y + 14, 20, 6);
        ctx.fillStyle = "#bd8626"; ctx.fillRect(x + 1, y + 13, 18, 5);
        ctx.fillStyle = "#57370b"; ctx.fillRect(x + 2, y + 11, 16, 4);
        ctx.fillStyle = "#e6b74b"; ctx.fillRect(x + 3, y + 10, 14, 3);
        ctx.fillStyle = "#fff2ba"; ctx.fillRect(x + 3, y + 10, 14, 1);
        // Fluted cylindrical shaft with sunlit highlight and lapis inlay bands
        ctx.fillStyle = "#54350b"; ctx.fillRect(x + 3, y - h + 4, 14, TILE + h - 10);
        ctx.fillStyle = "#d9a338"; ctx.fillRect(x + 4, y - h + 5, 12, TILE + h - 12);
        ctx.fillStyle = "#f7d46e"; ctx.fillRect(x + 4, y - h + 5, 4, TILE + h - 12);
        ctx.fillStyle = "#b37c20"; ctx.fillRect(x + 13, y - h + 5, 3, TILE + h - 12);
        ctx.fillStyle = "#7a5113";
        ctx.fillRect(x + 7, y - h + 6, 1, TILE + h - 14);
        ctx.fillRect(x + 11, y - h + 6, 1, TILE + h - 14);
        ctx.fillStyle = "#1a3c63"; ctx.fillRect(x + 3, y - 3, 14, 3); ctx.fillRect(x + 3, y + 5, 14, 2);
        ctx.fillStyle = "#ffe587"; ctx.fillRect(x + 3, y - 4, 14, 1); ctx.fillRect(x + 3, y + 7, 14, 1);
        // Sculpted lotus-petal capital
        ctx.fillStyle = "#613e0c"; ctx.fillRect(x + 1, y - h + 1, 18, 5);
        ctx.fillStyle = "#f2cc63"; ctx.fillRect(x + 2, y - h + 1, 16, 4);
        ctx.fillStyle = "#fff8cf"; ctx.fillRect(x + 2, y - h + 1, 16, 1);
        ctx.fillStyle = "#20507d"; ctx.fillRect(x + 7, y - h + 2, 6, 2);
        ctx.fillStyle = "#ffe880"; ctx.fillRect(x + 9, y - h + 2, 2, 2);
        if (brazier) {
          // Bronze solar brazier bowl & animated sacred fire
          const flick = this.reduceMotion ? 0 : Math.sin(time * 9 + object.id * 1.7);
          const fh = lit ? 10 + Math.round(flick * 1.5) : 6 + Math.round(flick * 1);
          ctx.fillStyle = "#3d230d"; ctx.fillRect(x + 3, y - h - 2, 14, 4);
          ctx.fillStyle = "#a86b25"; ctx.fillRect(x + 4, y - h - 2, 12, 3);
          ctx.fillStyle = "#f7cf62"; ctx.fillRect(x + 3, y - h - 2, 14, 1);
          // Warm fire halo
          ctx.save();
          ctx.fillStyle = lit ? "rgba(255, 200, 68, 0.28)" : "rgba(255, 138, 42, 0.2)";
          ctx.beginPath(); ctx.arc(x + 10, y - h - 5, lit ? 12 : 9, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
          // Outer flame
          ctx.fillStyle = lit ? "#ff6a1f" : "#d94f1a";
          ctx.beginPath();
          ctx.moveTo(x + 5, y - h - 2);
          ctx.lineTo(x + 10 + flick * 0.8, y - h - 2 - fh);
          ctx.lineTo(x + 15, y - h - 2);
          ctx.closePath(); ctx.fill();
          // Mid flame
          ctx.fillStyle = lit ? "#ffcf42" : "#ff9d2b";
          ctx.beginPath();
          ctx.moveTo(x + 7, y - h - 2);
          ctx.lineTo(x + 10 - flick * 0.5, y - h - 1 - Math.round(fh * 0.72));
          ctx.lineTo(x + 13, y - h - 2);
          ctx.closePath(); ctx.fill();
          // White-hot core
          ctx.fillStyle = "#fffbd1";
          ctx.fillRect(x + 9, y - h - 5, 2, 3);
          // Rising golden sparks
          if (!this.reduceMotion) {
            const rise = (time * 18 + object.id * 5) % 12;
            ctx.fillStyle = lit ? "#fff6ad" : "#ffcf66";
            ctx.fillRect(Math.round(x + 9 + Math.sin(time * 5 + object.id) * 3), Math.round(y - h - 6 - rise), 1, 1);
          }
        }
        return;
      }
      if (object.type === "desert_totem") {
        const h = B.WALL_HEIGHT;
        const lit = Boolean(object.activated);
        const pulse = lit ? (this.reduceMotion ? 0.9 : 0.72 + Math.sin(time * 4.8 + object.id) * 0.28) : 0;
        // Ground contact shadow
        ctx.fillStyle = "rgba(24, 15, 6, 0.42)";
        ctx.beginPath(); ctx.ellipse(x + 10, y + 17, 13, 4, 0, 0, Math.PI * 2); ctx.fill();
        // Three-tier obsidian & gilded sandstone stepped pedestal
        ctx.fillStyle = "#2b1d11"; ctx.fillRect(x - 2, y + 13, 24, 7);
        ctx.fillStyle = "#cf9b33"; ctx.fillRect(x - 1, y + 12, 22, 2);
        ctx.fillStyle = "#192d4a"; ctx.fillRect(x, y + 9, 20, 4);
        ctx.fillStyle = "#f2c65e"; ctx.fillRect(x + 1, y + 8, 18, 2);
        ctx.fillStyle = "#3c270b"; ctx.fillRect(x + 2, y + 5, 16, 4);
        ctx.fillStyle = "#fff1b2"; ctx.fillRect(x + 3, y + 5, 14, 1);
        // Sweeping gilded pharaoh solar wings flanking the obelisk
        for (const dir of [-1, 1]) {
          const bx = x + 10 + dir * 5;
          ctx.fillStyle = "#4d310a";
          ctx.beginPath();
          ctx.moveTo(bx, y - 13);
          ctx.lineTo(bx + dir * 13, y - 19);
          ctx.lineTo(bx + dir * 11, y - 11);
          ctx.lineTo(bx + dir * 7, y - 6);
          ctx.lineTo(bx, y - 7);
          ctx.closePath(); ctx.fill();
          ctx.fillStyle = lit ? "#ffe375" : "#d9a63c";
          ctx.beginPath();
          ctx.moveTo(bx + dir, y - 12);
          ctx.lineTo(bx + dir * 11, y - 17);
          ctx.lineTo(bx + dir * 9, y - 11);
          ctx.lineTo(bx + dir * 6, y - 7);
          ctx.closePath(); ctx.fill();
          ctx.fillStyle = lit ? "#fff9cf" : "#1f4d78";
          ctx.fillRect(bx + (dir > 0 ? 3 : -8), y - 14, 5, 2);
          ctx.fillRect(bx + (dir > 0 ? 2 : -6), y - 11, 4, 1);
        }
        // Tapered sandstone & lapis obelisk body
        ctx.fillStyle = "#2d1f0d";
        ctx.beginPath(); ctx.moveTo(x + 10, y - h - 7); ctx.lineTo(x + 17, y - h + 2);
        ctx.lineTo(x + 15, y + 6); ctx.lineTo(x + 5, y + 6); ctx.lineTo(x + 3, y - h + 2); ctx.closePath(); ctx.fill();
        ctx.fillStyle = lit ? "#f7cf62" : "#cf9a34";
        ctx.beginPath(); ctx.moveTo(x + 10, y - h - 5); ctx.lineTo(x + 15, y - h + 2);
        ctx.lineTo(x + 14, y + 5); ctx.lineTo(x + 6, y + 5); ctx.lineTo(x + 5, y - h + 2); ctx.closePath(); ctx.fill();
        // Lapis recessed central shrine channel
        ctx.fillStyle = lit ? "#2b6ca8" : "#132c4d";
        ctx.fillRect(x + 7, y - h + 4, 6, TILE + h - 19);
        ctx.fillStyle = lit ? "#fff8cc" : "#f7dc82";
        ctx.fillRect(x + 5, y - h + 2, 2, TILE + h - 17);
        // Three carved hieroglyphic rune bands
        ctx.fillStyle = lit ? "rgba(255, 232, 92, " + pulse.toFixed(3) + ")" : "#7a95ad";
        ctx.fillRect(x + 8, y - 8, 4, 2);
        ctx.fillRect(x + 8, y - 4, 4, 2);
        ctx.fillRect(x + 8, y, 4, 2);
        // Horned solar-disc pharaoh crown
        ctx.fillStyle = "#4d310a";
        ctx.fillRect(x + 3, y - h - 6, 3, 7); ctx.fillRect(x + 14, y - h - 6, 3, 7);
        ctx.fillStyle = "#ffe587";
        ctx.fillRect(x + 4, y - h - 5, 1, 5); ctx.fillRect(x + 15, y - h - 5, 1, 5);
        ctx.fillStyle = lit ? "#ff922e" : "#8c5c19";
        ctx.beginPath(); ctx.arc(x + 10, y - h - 4, 4.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = lit ? "#fff8cc" : "#e6b84c";
        ctx.beginPath(); ctx.arc(x + 10, y - h - 4, 2.8, 0, Math.PI * 2); ctx.fill();
        // Central desert core jewel socket
        ctx.fillStyle = lit ? "#fffef0" : "#223b59";
        ctx.beginPath();
        ctx.moveTo(x + 10, y - h + 5); ctx.lineTo(x + 13, y - h + 8);
        ctx.lineTo(x + 10, y - h + 11); ctx.lineTo(x + 7, y - h + 8);
        ctx.closePath(); ctx.fill();
        if (lit) {
          ctx.save();
          // Vertical pillar of golden sunlight & twin counter-rotating corona halos
          ctx.fillStyle = "rgba(255, 224, 96, " + (0.24 * pulse).toFixed(3) + ")";
          ctx.fillRect(x + 5, y - h - 30, 10, h + 35);
          ctx.fillStyle = "rgba(255, 250, 198, " + (0.3 * pulse).toFixed(3) + ")";
          ctx.fillRect(x + 8, y - h - 30, 4, h + 35);
          ctx.strokeStyle = "rgba(255, 240, 148, " + (0.9 * pulse).toFixed(3) + ")";
          ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.ellipse(x + 10, y - h - 4, 13 + pulse * 3, 4.8, time * 1.9, 0, Math.PI * 2); ctx.stroke();
          ctx.strokeStyle = "rgba(255, 190, 72, " + (0.78 * pulse).toFixed(3) + ")";
          ctx.beginPath(); ctx.ellipse(x + 10, y - h - 4, 10 + pulse * 2.5, 3.6, -time * 1.4, 0, Math.PI * 2); ctx.stroke();
          for (let i = 0; i < 8; i += 1) {
            const rise = (time * 22 + i * 4.2) % 30;
            ctx.globalAlpha = 1 - rise / 30;
            ctx.fillStyle = i % 2 ? "#ffe875" : "#ffffff";
            ctx.fillRect(Math.round(x + 9 + Math.sin(time * 3.4 + i * 1.3) * 6), Math.round(y + 1 - rise), 2, 2);
          }
          ctx.restore();
        } else if (!this.reduceMotion) {
          // Subtle dormant golden dust motes floating near unlit sanctum
          const moteY = (time * 6 + object.id) % 14;
          ctx.fillStyle = "rgba(242, 206, 102, 0.45)";
          ctx.fillRect(Math.round(x + 4 + Math.sin(time + object.id) * 6), Math.round(y - 4 - moteY), 1, 1);
        }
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
      const isDesertDoor = object.type === "desert_door";
      const isFence = object.type !== "wood_door" && !isDesertDoor;
      const h = isFence ? B.FENCE_HEIGHT : B.WALL_HEIGHT;
      const post = (px, py) => {
        ctx.fillStyle = isDesertDoor ? "#7d581a" : "#714b2c"; ctx.fillRect(px - 2, py - h, 4, h + 2);
        ctx.fillStyle = isDesertDoor ? "#fae28e" : "#c59a5d"; ctx.fillRect(px - 1, py - h, 2, 3);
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
        ctx.fillStyle = isDesertDoor ? "#eab84e" : "#a87941";
        ctx.beginPath(); ctx.moveTo(hingeX, hingeY); ctx.lineTo(endX, endY);
        ctx.lineTo(endX, endY - h); ctx.lineTo(hingeX, hingeY - h); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = isDesertDoor ? "#7a5317" : "#593c24"; ctx.lineWidth = 2; ctx.stroke();
        for (const t of [0.25, 0.5, 0.75]) {
          const px = hingeX + (endX - hingeX) * t, py = hingeY + (endY - hingeY) * t;
          ctx.beginPath(); ctx.moveTo(px, py - h + 2); ctx.lineTo(px, py - 1); ctx.stroke();
        }
        ctx.fillStyle = isDesertDoor && object.locked ? "#ff5b4f" : "#efd18c";
        ctx.fillRect(Math.round(hingeX + (endX - hingeX) * 0.8), Math.round(hingeY + (endY - hingeY) * 0.8 - 8), 2, 2);
        if (isDesertDoor && object.locked) {
          const pulse = this.reduceMotion ? 0.9 : 0.65 + Math.sin(time * 7) * 0.35;
          const mx = Math.round((hingeX + endX) / 2);
          const my = Math.round((hingeY + endY) / 2 - h / 2);
          ctx.save();
          ctx.strokeStyle = "rgba(255, 62, 68, " + pulse.toFixed(2) + ")";
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(mx, my, 6 + pulse * 1.5, 0, Math.PI * 2); ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(mx - 5, my - 5); ctx.lineTo(mx + 5, my + 5);
          ctx.moveTo(mx + 5, my - 5); ctx.lineTo(mx - 5, my + 5);
          ctx.stroke();
          ctx.fillStyle = "#ffe575";
          ctx.fillRect(mx - 2, my - 2, 4, 4);
          ctx.fillStyle = "#ff2e36";
          ctx.fillRect(mx - 1, my - 1, 2, 2);
          ctx.restore();
        }
        post(hingeX, hingeY);
      }
    },

    drawRoofs(objects, camX, camY) {
      const ctx = this.ctx, B = Wilds.Buildings, h = B.WALL_HEIGHT;
      const roofs = objects.filter(o => {
        if (!B.isRoof(o)) return false;
        const x = Math.round(o.tx * TILE - camX), y = Math.round(o.ty * TILE - camY) - h;
        return x < VIEW_W && y < VIEW_H && x > -TILE && y > -TILE;
      }).sort((a, b) => a.ty - b.ty || a.tx - b.tx);
      for (const transparent of [false, true]) {
        for (const o of roofs) {
          if (this.transparentRoofTiles.has(`${o.tx},${o.ty}`) !== transparent) continue;
          const x = Math.round(o.tx * TILE - camX), y = Math.round(o.ty * TILE - camY);
          ctx.save(); ctx.globalAlpha = transparent ? B.ROOF_INTERIOR_ALPHA : 1;
          this.drawRoofModel(x, y - h, o.type);
          ctx.restore();
        }
      }
    },

    drawRoofModel(x, y, roofType = "roof") {
      const ctx = this.ctx;
      if (roofType === "desert_roof") {
        ctx.fillStyle = "#6e4614"; ctx.fillRect(x, y, TILE, TILE);
        for (let row = 0; row < 4; row++) {
          const py = y + row * 5;
          const off = row % 2 ? -5 : 0;
          for (let col = off; col < TILE; col += 10) {
            const left = Math.max(0, col), right = Math.min(TILE, col + 10);
            const w = right - left;
            if (w <= 0) continue;
            ctx.fillStyle = row % 2 ? "#dca53c" : "#eab84f";
            ctx.fillRect(x + left, py, w, 4);
            ctx.fillStyle = "#fce497";
            ctx.fillRect(x + left, py, w, 1);
            ctx.fillStyle = "#8e5f1a";
            ctx.fillRect(x + left, py + 4, w, 1);
            if (col >= 0) { ctx.fillStyle = "#9c6b20"; ctx.fillRect(x + col, py + 1, 1, 3); }
          }
        }
        // Exposed cedar timber rafter edge tips
        ctx.fillStyle = "#7a4923";
        ctx.fillRect(x, y, 2, TILE);
        ctx.fillStyle = "#b57a44";
        ctx.fillRect(x, y + 1, 1, TILE - 2);
        return;
      }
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

    drawPlacedFloorLantern(x, y, time, id) {
      const ctx = this.ctx;
      const pulse = this.reduceMotion ? 0.92 : 0.8 + Math.sin(time * 5 + id) * 0.2;
      ctx.fillStyle = "rgba(12, 18, 16, 0.36)";
      ctx.beginPath();
      ctx.ellipse(x + 10, y + 17, 7, 2.5, 0, 0, Math.PI * 2);
      ctx.fill();
      // Wooden plinth base
      ctx.fillStyle = "#473019";
      ctx.fillRect(x + 4, y + 14, 12, 4);
      ctx.fillStyle = "#6d4726";
      ctx.fillRect(x + 5, y + 13, 10, 2);
      // Wrought-iron lantern cage + glowing luminous sac core
      ctx.fillStyle = "#2b363e";
      ctx.fillRect(x + 5, y + 2, 10, 2);
      ctx.fillRect(x + 5, y + 11, 10, 2);
      ctx.fillRect(x + 5, y + 3, 2, 9);
      ctx.fillRect(x + 13, y + 3, 2, 9);
      ctx.fillRect(x + 8, y, 4, 2);
      ctx.fillStyle = "#ffd95a";
      ctx.fillRect(x + 7, y + 4, 6, 7);
      ctx.fillStyle = `rgba(255, 252, 210, ${pulse.toFixed(3)})`;
      ctx.fillRect(x + 8, y + 5, 4, 5);
    },

    drawPlacedWeatherForecaster(x, y, time, id) {
      const ctx = this.ctx;
      const forecast = this.tomorrowWeather || "clear";
      const phase = this.reduceMotion ? 0 : time * 2.8 + id * 0.7;
      // Heavy tortoise-shell divination pedestal & brass stand
      ctx.fillStyle = "#1f180c";
      ctx.fillRect(x + 2, y + 15, 16, 4);
      ctx.fillStyle = "#3f7d52";
      ctx.fillRect(x + 3, y + 13, 14, 3);
      ctx.fillStyle = "#c9963b";
      ctx.fillRect(x + 4, y + 11, 12, 3);
      ctx.fillStyle = "#f2c657";
      ctx.fillRect(x + 5, y + 11, 10, 1);
      ctx.fillStyle = "#8a5c1c";
      ctx.fillRect(x + 8, y + 4, 4, 8);
      ctx.fillStyle = "#ffd972";
      ctx.fillRect(x + 9, y + 4, 1, 7);

      // Enlarged 24×20 gold-rimmed tortoise-shell sky dial (clear from afar)
      ctx.fillStyle = "#1b3322";
      ctx.fillRect(x - 2, y - 16, 24, 20);
      ctx.fillStyle = "#3f7d52";
      ctx.fillRect(x - 1, y - 15, 22, 18);
      ctx.fillStyle = "#f0c158";
      ctx.fillRect(x - 1, y - 15, 22, 18);
      ctx.fillStyle = "#3f7d52";
      ctx.fillRect(x - 2, y - 16, 3, 3);
      ctx.fillRect(x + 19, y - 16, 3, 3);
      ctx.fillRect(x - 2, y + 1, 3, 3);
      ctx.fillRect(x + 19, y + 1, 3, 3);
      ctx.fillStyle = "#fff1ad";
      ctx.fillRect(x + 1, y - 15, 18, 1);

      // 20×16 high-contrast weather display screen
      const sx = x;
      const sy = y - 14;
      if (forecast === "clear") {
        // Bright blue sky + bold golden sun with 8 rays
        ctx.fillStyle = "#2b83bd";
        ctx.fillRect(sx, sy, 20, 16);
        ctx.fillStyle = "#4ca8d9";
        ctx.fillRect(sx, sy + 11, 20, 5);
        const cx = sx + 10;
        const cy = sy + 8;
        const pulse = this.reduceMotion ? 0 : (Math.sin(phase) > 0 ? 1 : 0);
        // 8 crisp rays
        ctx.fillStyle = "#ffb703";
        ctx.fillRect(cx - 1, cy - 7 - pulse * 0, 2, 2);
        ctx.fillRect(cx - 1, cy + 5, 2, 2);
        ctx.fillRect(cx - 7, cy - 1, 2, 2);
        ctx.fillRect(cx + 5, cy - 1, 2, 2);
        ctx.fillRect(cx - 5, cy - 5, 2, 2);
        ctx.fillRect(cx + 3, cy - 5, 2, 2);
        ctx.fillRect(cx - 5, cy + 3, 2, 2);
        ctx.fillRect(cx + 3, cy + 3, 2, 2);
        // Sun disc
        ctx.fillStyle = "#ffb703";
        ctx.beginPath();
        ctx.arc(cx, cy, 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffe45e";
        ctx.beginPath();
        ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#fffbe0";
        ctx.fillRect(cx - 1, cy - 2, 2, 2);
      } else if (forecast === "rain") {
        // Rainy slate sky + fluffy white cloud + 4 falling blue rain streaks
        ctx.fillStyle = "#24455e";
        ctx.fillRect(sx, sy, 20, 16);
        ctx.fillStyle = "#1c374d";
        ctx.fillRect(sx, sy + 10, 20, 6);
        // Fluffy cloud with crisp outline
        ctx.fillStyle = "#13293d";
        ctx.fillRect(sx + 2, sy + 4, 16, 6);
        ctx.fillRect(sx + 4, sy + 2, 11, 4);
        ctx.fillStyle = "#f4f9fc";
        ctx.fillRect(sx + 3, sy + 4, 14, 4);
        ctx.fillRect(sx + 5, sy + 2, 9, 3);
        ctx.fillRect(sx + 7, sy + 1, 5, 2);
        ctx.fillStyle = "#c3dae8";
        ctx.fillRect(sx + 3, sy + 7, 14, 2);
        // 4 bright falling rain streaks
        const off = this.reduceMotion ? 0 : Math.floor((phase * 1.4) % 3);
        const drops = [
          [sx + 4, sy + 10 + (off % 2)],
          [sx + 8, sy + 11 + ((off + 1) % 2)],
          [sx + 12, sy + 10 + (off % 2)],
          [sx + 16, sy + 11 + ((off + 1) % 2)],
        ];
        for (const [dx, dy] of drops) {
          ctx.fillStyle = "#5ce1ff";
          ctx.fillRect(dx, dy, 2, 4);
          ctx.fillStyle = "#ccf6ff";
          ctx.fillRect(dx, dy, 1, 2);
        }
      } else {
        // Storm indigo sky + dark thundercloud + prominent gold-white lightning bolt
        ctx.fillStyle = "#151f33";
        ctx.fillRect(sx, sy, 20, 16);
        // Heavy thundercloud
        ctx.fillStyle = "#0e1624";
        ctx.fillRect(sx + 2, sy + 3, 16, 6);
        ctx.fillRect(sx + 4, sy + 1, 11, 4);
        ctx.fillStyle = "#334157";
        ctx.fillRect(sx + 3, sy + 3, 14, 5);
        ctx.fillRect(sx + 5, sy + 1, 9, 3);
        ctx.fillStyle = "#778aa6";
        ctx.fillRect(sx + 5, sy + 1, 8, 1);
        ctx.fillRect(sx + 3, sy + 3, 4, 1);
        // Subtle flanking rain dots
        ctx.fillStyle = "#48b6e6";
        ctx.fillRect(sx + 3, sy + 10, 1, 3);
        ctx.fillRect(sx + 16, sy + 11, 1, 3);
        // Bold zigzag lightning bolt
        const flash = this.reduceMotion ? true : Math.sin(phase * 3.1) > -0.35;
        ctx.fillStyle = flash ? "#ffdd33" : "#e8b923";
        ctx.beginPath();
        ctx.moveTo(sx + 11, sy + 6);
        ctx.lineTo(sx + 6, sy + 11);
        ctx.lineTo(sx + 10, sy + 11);
        ctx.lineTo(sx + 8, sy + 16);
        ctx.lineTo(sx + 14, sy + 10);
        ctx.lineTo(sx + 10, sy + 10);
        ctx.lineTo(sx + 13, sy + 6);
        ctx.closePath();
        ctx.fill();
        if (flash) {
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(sx + 9, sy + 8, 2, 3);
          ctx.fillRect(sx + 10, sy + 11, 2, 2);
        }
      }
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
      if (mob.type === "desert_lord") return "#e0282e";
      return (mob.monster || mob.phantom || (this.hardcore && !mob.tamed)) ? "#c96b56" : "#8ac56d";
    },

    drawMobs(mobs, camX, camY, time) {
      const ctx = this.ctx;
      const now = performance.now();
      for (const mob of mobs) {
        if (mob.portalFrozen && !mob.dying) continue;
        const sx = Math.round(mob.x - camX);
        const sy = Math.round(mob.y - camY);
        if (sx < -40 || sy < -40 || sx > VIEW_W + 40 || sy > VIEW_H + 40) continue;

        const deathProgress = mob.dying
          ? Math.max(0, Math.min(1, (now - mob.deathStartedAt) / mob.deathDuration))
          : 0;
        const flash = now < mob.hitFlashUntil;

        ctx.fillStyle = "rgba(7, 14, 9, 0.28)";
        ctx.beginPath();
        const shadowRx = mob.type === "rattlesnake" ? 12
          : mob.type === "nailong" || mob.type === "camel" || mob.type === "desert_lord" ? 9.5
          : mob.type === "ostrich" ? 6.5 : 7;
        ctx.ellipse(sx, sy + 8, shadowRx, 2.4, 0, 0, Math.PI * 2);
        ctx.fill();

        if (!mob.dying && mob.slowUntil > now) {
          ctx.save();
          ctx.strokeStyle = "rgba(102, 245, 86, 0.72)";
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.ellipse(sx, sy + 7, shadowRx + 2, 3.2, 0, 0, Math.PI * 2);
          ctx.stroke();
          // Rising toxic venom bubbles
          for (let b = 0; b < 3; b++) {
            const rise = (time * 16 + b * 6 + mob.id * 2) % 18;
            ctx.globalAlpha = Math.max(0, 1 - rise / 18) * 0.85;
            ctx.fillStyle = b % 2 ? "#c2ff85" : "#62f54e";
            ctx.beginPath();
            ctx.arc(sx + Math.sin(time * 5 + b * 2.1) * 5, sy + 2 - rise, 1.1, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }
        if (!mob.dying && mob.type === "creeper" && mob.fuseRemaining != null) {
          const p = Math.max(0, Math.min(1, 1 - mob.fuseRemaining / 0.55));
          ctx.save();
          ctx.strokeStyle = "rgba(255, 76, 52, " + (0.45 + p * 0.5).toFixed(2) + ")";
          ctx.fillStyle = "rgba(255, 68, 42, " + (0.08 + p * 0.14).toFixed(2) + ")";
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(sx, sy + 4, 10 + p * 50, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }

        ctx.save();
        if (mob.dying) {
          ctx.translate(sx, sy + deathProgress * 4);
          ctx.rotate(deathProgress * 0.32);
          ctx.scale(1, Math.max(0.3, 1 - deathProgress * 0.55));
          ctx.globalAlpha = Math.max(0, 1 - deathProgress);
        } else {
          const jumpHeight = mob.jump ? Math.sin(Math.PI * mob.jump.elapsed / mob.jump.duration) * 16 : 0;
          ctx.translate(sx, sy - jumpHeight);
          if (mob.type === "creeper" && mob.fuseRemaining != null) {
            const p = Math.max(0, Math.min(1, 1 - mob.fuseRemaining / 0.55));
            const s = 1 + p * 0.24;
            ctx.scale(s, s);
          }
          if (mob.phantom) {
            ctx.globalAlpha = Math.max(0.18, mob.fadeTimer > 0
              ? (mob.fadeTimer / 0.35) * 0.6
              : 0.72 + Math.sin(time * 9 + (mob.flickerPhase || 0)) * 0.14);
          } else if (flash) ctx.globalAlpha = 0.55;
        }

        if (mob.phantom) {
          ctx.save();
          ctx.fillStyle = "rgba(182, 108, 255, 0.25)";
          ctx.beginPath();
          ctx.ellipse(0, 7, 10, 3.2, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        this.drawMobBody(mob, time);
        ctx.restore();

        if (!mob.dying && !mob.phantom && mob.stunRemaining > 0) {
          this.drawStunStars(sx, sy - (mob.type === "desert_lord" ? 26 : 18), time);
        }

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
          const width = mob.type === "desert_lord" ? 24 : 18;
          const prevAlpha = ctx.globalAlpha;
          if (mob.phantom) {
            ctx.globalAlpha = Math.max(0.18, mob.fadeTimer > 0
              ? (mob.fadeTimer / 0.35) * 0.6
              : 0.85);
          }
          ctx.fillStyle = "rgba(5, 10, 7, 0.72)";
          const healthY = sy - (
            mob.type === "enderman" ? 35
            : mob.type === "desert_lord" ? 30
            : mob.type === "nailong" || mob.type === "camel" || mob.type === "ostrich" ? 24
            : mob.type === "creeper" || mob.type === "rattlesnake" || mob.type === "manta_ray" ? 21
            : 18
          );
          ctx.fillRect(sx - width / 2, healthY, width, 3);
          ctx.fillStyle = this.mobHealthBarColor(mob);
          ctx.fillRect(sx - width / 2, healthY, width * (mob.health / mob.maxHealth), 3);
          if (mob.phantom) ctx.globalAlpha = prevAlpha;
        }
        if (!mob.dying && mob.inDeepWater && !mob.aquatic) {
          ctx.fillStyle = "#0b233e"; ctx.fillRect(sx - 8, sy + 11, 16, 2);
          ctx.fillStyle = "#65d3ef"; ctx.fillRect(sx - 8, sy + 11, 16 * mob.oxygen / CONFIG.OXYGEN_MAX, 2);
        }
      }
    },

    drawStunStars(sx, sy, time) {
      const ctx = this.ctx;
      ctx.save();
      ctx.strokeStyle = "rgba(255, 224, 96, 0.58)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(sx, sy, 8.5, 3, 0, 0, Math.PI * 2);
      ctx.stroke();
      for (let i = 0; i < 3; i++) {
        const a = time * 6 + i * (Math.PI * 2 / 3);
        const px = sx + Math.cos(a) * 8.5;
        const py = sy + Math.sin(a) * 3;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(time * 4 + i);
        ctx.fillStyle = i % 2 ? "#fff8b8" : "#ffcc2e";
        ctx.strokeStyle = "#5c3900";
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(0, -3.2);
        ctx.lineTo(1.1, -1.1);
        ctx.lineTo(3.2, 0);
        ctx.lineTo(1.1, 1.1);
        ctx.lineTo(0, 3.2);
        ctx.lineTo(-1.1, 1.1);
        ctx.lineTo(-3.2, 0);
        ctx.lineTo(-1.1, -1.1);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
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
        if (mob.type === "turtle") this.drawTurtle(0, 0, mob.beached ? 0 : time, mob);
        else if (mob.type === "crab") this.drawCrab(0, 0, time, mob);
        else if (mob.type === "pufferfish") this.drawPufferfish(0, 0, mob.beached ? 0 : time, mob);
        else if (mob.type === "swordfish") this.drawSwordfish(0, 0, mob.beached ? 0 : time, mob);
        else if (mob.type === "manta_ray") this.drawMantaRay(0, 0, mob.beached ? 0 : time, mob);
        else if (mob.type === "glow_jellyfish") this.drawGlowJellyfish(0, 0, mob.beached ? 0 : time, mob);
        else if (mob.type === "anglerfish") this.drawAnglerfish(0, 0, mob.beached ? 0 : time, mob);
        else this.drawAquatic(0, 0, mob.type === "shark", mob.beached ? 0 : time, mob);
      } else if (mob.type === "sheep") {
        this.drawSheep(0, 0);
      } else if (mob.type === "algorithm_chicken") {
        this.drawChicken(0, 0, time);
      } else if (mob.type === "pig") {
        this.drawPig(0, 0);
      } else if (mob.type === "cow") {
        this.drawCow(0, 0, mob);
      } else if (mob.type === "wolf") {
        this.drawWolf(0, 0, time, mob);
      } else if (mob.type === "ostrich") {
        this.drawOstrich(0, 0, time, mob);
      } else if (mob.type === "hyena") {
        this.drawHyena(0, 0, time, mob);
      } else if (mob.type === "scorpion") {
        this.drawScorpion(0, 0, time, mob);
      } else if (mob.type === "rattlesnake") {
        this.drawRattlesnake(0, 0, time, mob);
      } else if (mob.type === "camel") {
        this.drawCamel(0, 0, time, mob);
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
      } else if (mob.type === "creeper") {
        this.drawCreeper(0, 0, time, mob);
      } else if (mob.type === "desert_lord") {
        this.drawDesertLord(0, 0, time, mob);
      }
    },

    drawScorpion(x, y, time, mob) {
      const ctx = this.ctx;
      const scuttle = mob.dying ? 0 : Math.sin(time * 13 + mob.id) * 1.4;
      const clawSnap = mob.dying ? 0 : Math.abs(Math.sin(time * 6 + mob.id)) * (mob.aggro ? 1.5 : 0.6);
      // 3 pairs of segmented articulated legs
      for (const side of [-1, 1]) {
        ctx.fillStyle = "#291426";
        for (let l = 0; l < 3; l++) {
          const swing = Math.round(scuttle * (l % 2 ? 1 : -1));
          ctx.fillRect(x + side * 4, y - 1 + l * 3 + swing, side * 4, 2);
          ctx.fillRect(x + side * 7, y + l * 3 + swing, side * 2, 2);
        }
        // Heavy curved pincers snapping slightly
        ctx.fillStyle = "#4d2345";
        ctx.fillRect(x + side * 4, y - 6, side * 4, 3);
        ctx.fillStyle = "#7a3b6e";
        ctx.fillRect(x + side * 7, y - 10 + Math.round(clawSnap * 0.5), side * 4, 4);
        ctx.fillStyle = "#b05fa1";
        ctx.fillRect(x + side * 8, y - 11, side * 2, 2);
        ctx.fillStyle = "#241021";
        ctx.fillRect(x + side * 9, y - 9 + Math.round(clawSnap * 0.4), side * 1, 2);
      }
      // Segmented chitin carapace
      ctx.fillStyle = "#2c1528";
      ctx.fillRect(x - 5, y - 5, 10, 11);
      ctx.fillStyle = "#5c2d54";
      ctx.fillRect(x - 4, y - 4, 8, 9);
      ctx.fillStyle = "#8a487f";
      ctx.fillRect(x - 3, y - 3, 6, 3);
      ctx.fillRect(x - 3, y + 1, 6, 2);
      ctx.fillStyle = "#b86cab";
      ctx.fillRect(x - 2, y - 3, 4, 1);
      // Glowing venomous eyes
      ctx.fillStyle = mob.aggro ? "#ff5242" : "#dcff75";
      ctx.fillRect(x - 2, y - 6, 1, 2);
      ctx.fillRect(x + 1, y - 6, 1, 2);
      // Swaying arched segmented tail + dripping glowing lime venom tip
      const tailSway = mob.dying ? 0 : Math.round(Math.sin(time * 5 + mob.id) * 1.2);
      ctx.fillStyle = "#2e1529";
      ctx.fillRect(x - 2, y + 4, 4, 3);
      ctx.fillRect(x - 1 + tailSway, y - 9, 3, 13);
      ctx.fillRect(x - 1 + tailSway, y - 12, 5, 3);
      ctx.fillStyle = "#85457a";
      ctx.fillRect(x + tailSway, y - 9, 1, 11);
      ctx.fillStyle = "#b569a8";
      ctx.fillRect(x + tailSway, y - 11, 3, 1);
      ctx.fillStyle = "#76ff52";
      ctx.fillRect(x + 3 + tailSway, y - 13, 3, 3);
      ctx.fillStyle = "#eaffb8";
      ctx.fillRect(x + 4 + tailSway, y - 12, 1, 1);
    },

    drawRattlesnake(x, y, time, mob = null) {
      const ctx = this.ctx;
      const id = mob?.id || 0;
      const dying = Boolean(mob?.dying);
      const warn = Boolean(mob?.rattleWarning || mob?.aggro);
      const facingLeft = (mob?.dirX ?? 1) < 0;
      const rattleBuzz = (warn && !dying) ? Math.sin(time * 40 + id) * 1.45 : 0;

      // Build a smooth static 13-point sinuous S-curve spine for a long cartoon snake
      const pts = [];
      const count = 13;
      for (let i = 0; i < count; i += 1) {
        const t = i / (count - 1);
        const px = -15 + t * 26.5;
        const amp = warn ? 2.0 : 3.1;
        const wave = Math.sin(t * Math.PI * 2.1) * amp * (1 - t * 0.3);
        const tailLift = t < 0.18 ? -Math.pow((0.18 - t) / 0.18, 2) * 3.8 : 0;
        const neckLift = t > 0.68 ? -Math.pow((t - 0.68) / 0.32, 2) * (warn ? 11.5 : 6.2) : 0;
        const py = 4.2 + wave + neckLift + tailLift;
        pts.push({ x: px, y: py });
      }

      const traceSpine = (dy = 0) => {
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y + dy);
        for (let i = 1; i < pts.length - 1; i += 1) {
          const mx = (pts[i].x + pts[i + 1].x) * 0.5;
          const my = (pts[i].y + pts[i + 1].y) * 0.5 + dy;
          ctx.quadraticCurveTo(pts[i].x, pts[i].y + dy, mx, my);
        }
        const last = pts[pts.length - 1];
        ctx.lineTo(last.x, last.y + dy);
      };

      ctx.save();
      ctx.translate(x, y);
      if (facingLeft) ctx.scale(-1, 1);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      // 1. Thick dark cartoon outline + bright lime body + cream belly + cel highlight
      traceSpine(0);
      ctx.strokeStyle = "#1d3819";
      ctx.lineWidth = 8.4;
      ctx.stroke();

      traceSpine(0);
      ctx.strokeStyle = "#69cc4b";
      ctx.lineWidth = 6.0;
      ctx.stroke();

      traceSpine(1.35);
      ctx.strokeStyle = "#fcf1b3";
      ctx.lineWidth = 2.0;
      ctx.stroke();

      traceSpine(-1.25);
      ctx.strokeStyle = "#a6ef70";
      ctx.lineWidth = 1.35;
      ctx.stroke();

      // Cute rounded emerald dorsal spots along the mid-body
      for (const idx of [2, 4, 6, 8]) {
        const sp = pts[idx];
        ctx.fillStyle = "#3b8b2f";
        ctx.beginPath();
        ctx.ellipse(sp.x, sp.y - 1.15, 2.0, 1.3, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#b8f582";
        ctx.beginPath();
        ctx.arc(sp.x - 0.5, sp.y - 1.55, 0.55, 0, Math.PI * 2);
        ctx.fill();
      }

      // 2. Glossy golden beaded cartoon rattle tail
      const tail = pts[0];
      const beads = [
        { dx: -2.2, dy: -1.7, r: 2.3, color: "#f2b938" },
        { dx: -4.1, dy: -4.3, r: 2.0, color: "#ffd452" },
        { dx: -5.4, dy: -6.7, r: 1.5, color: "#ffe680" },
      ];
      for (let i = 0; i < beads.length; i += 1) {
        const b = beads[i];
        const bx = tail.x + b.dx + rattleBuzz * (0.4 + i * 0.35);
        const by = tail.y + b.dy;
        ctx.fillStyle = b.color;
        ctx.strokeStyle = "#4f3008";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(bx, by, b.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#fffbe0";
        ctx.beginPath();
        ctx.arc(bx - b.r * 0.32, by - b.r * 0.32, Math.max(0.45, b.r * 0.28), 0, Math.PI * 2);
        ctx.fill();
      }
      if (warn && !dying) {
        const vx = tail.x - 4.8 + rattleBuzz;
        const vy = tail.y - 5.2;
        ctx.strokeStyle = "rgba(255, 244, 178, 0.9)";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(vx, vy, 4.4, Math.PI * 0.72, Math.PI * 1.38);
        ctx.stroke();
        ctx.strokeStyle = "rgba(255, 210, 74, 0.72)";
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.arc(vx, vy, 6.7, Math.PI * 0.78, Math.PI * 1.32);
        ctx.stroke();
      }

      // 3. Round chibi cartoon head perched atop the raised neck
      const neck = pts[pts.length - 1];
      const hx = neck.x + 2.8;
      const hy = neck.y - 1.2;
      const headTilt = warn ? -0.14 : 0;

      ctx.save();
      ctx.translate(hx, hy);
      ctx.rotate(headTilt);

      // Forked flickering watermelon-pink tongue
      if (warn || Math.sin(time * 6.5 + id) > 0.35) {
        const flick = dying ? 0 : (warn ? Math.sin(time * 24 + id) * 1.2 : Math.sin(time * 12 + id) * 0.6);
        const tx = 5.4;
        const ty = warn ? 1.8 : 1.4;
        ctx.strokeStyle = "#ff4d6d";
        ctx.lineWidth = 1.35;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.quadraticCurveTo(tx + 2.6, ty + flick * 0.55, tx + 4.8, ty + flick);
        ctx.stroke();
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(tx + 4.7, ty + flick);
        ctx.lineTo(tx + 6.3, ty + flick - 1.4);
        ctx.moveTo(tx + 4.7, ty + flick);
        ctx.lineTo(tx + 6.3, ty + flick + 1.3);
        ctx.stroke();
      }

      // Base head silhouette & shading
      ctx.fillStyle = "#74d453";
      ctx.strokeStyle = "#1d3819";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, 6.2, 4.6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Cream lower jaw highlight
      ctx.fillStyle = "#fcf1b3";
      ctx.beginPath();
      ctx.ellipse(0.9, 2.2, 3.8, 1.45, 0, 0, Math.PI * 2);
      ctx.fill();

      // Glossy top crescent highlight
      ctx.strokeStyle = "#b9f788";
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      ctx.arc(-0.8, 0.2, 3.3, Math.PI * 1.15, Math.PI * 1.72);
      ctx.stroke();

      // Nostril
      ctx.fillStyle = "#265020";
      ctx.beginPath();
      ctx.arc(4.4, -0.7, 0.55, 0, Math.PI * 2);
      ctx.fill();

      // 3/4 view big cartoon eyes (far eye & near eye)
      const drawEye = (ex, ey, r, pr, doubleSpark) => {
        ctx.fillStyle = "#ffffff";
        ctx.strokeStyle = "#1d3819";
        ctx.lineWidth = 1.15;
        ctx.beginPath();
        ctx.arc(ex, ey, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#162014";
        ctx.beginPath();
        ctx.arc(ex + r * 0.24, ey + (warn ? 0.12 : 0), pr, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(ex + r * 0.05, ey - r * 0.32, Math.max(0.45, pr * 0.44), 0, Math.PI * 2);
        ctx.fill();
        if (doubleSpark) {
          ctx.beginPath();
          ctx.arc(ex + r * 0.46, ey + r * 0.26, 0.38, 0, Math.PI * 2);
          ctx.fill();
        }
      };
      drawEye(2.5, -2.3, 2.0, 1.15, false);
      drawEye(-0.6, -1.7, 2.45, 1.35, true);

      if (!warn) {
        // Cute peach blush & gentle smile
        ctx.fillStyle = "rgba(255, 128, 152, 0.72)";
        ctx.beginPath();
        ctx.ellipse(-1.9, 1.5, 1.6, 0.95, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = "#1d3819";
        ctx.lineWidth = 1.15;
        ctx.beginPath();
        ctx.moveTo(2.4, 1.4);
        ctx.quadraticCurveTo(3.9, 2.35, 5.2, 1.2);
        ctx.stroke();
      } else {
        // Angled angry eyebrows + open mouth with cute twin white fangs
        ctx.strokeStyle = "#1d3819";
        ctx.lineWidth = 1.55;
        ctx.beginPath();
        ctx.moveTo(-2.8, -4.4);
        ctx.lineTo(0.8, -3.2);
        ctx.moveTo(4.6, -4.6);
        ctx.lineTo(1.7, -3.4);
        ctx.stroke();

        ctx.fillStyle = "#b82942";
        ctx.strokeStyle = "#1d3819";
        ctx.lineWidth = 1.05;
        ctx.beginPath();
        ctx.ellipse(3.6, 1.9, 2.1, 1.35, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Twin cute white fangs
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.moveTo(2.5, 0.85);
        ctx.lineTo(3.1, 2.4);
        ctx.lineTo(3.7, 0.9);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(4.0, 0.9);
        ctx.lineTo(4.5, 2.35);
        ctx.lineTo(5.0, 1.0);
        ctx.closePath();
        ctx.fill();
      }

      ctx.restore();
      ctx.restore();

      // Unmirrored rounded cartoon alert bubble above the snake's head when warning
      if (warn && !dying) {
        const alertX = x + (facingLeft ? -16 : 16);
        const alertY = y - 20 + Math.sin(time * 12) * 1.2;
        ctx.fillStyle = "#ff4747";
        ctx.strokeStyle = "#7a131c";
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.arc(alertX, alertY, 4.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(alertX - 0.8, alertY - 2.6, 1.6, 3.1);
        ctx.beginPath();
        ctx.arc(alertX, alertY + 1.9, 0.85, 0, Math.PI * 2);
        ctx.fill();
      }
    },

    drawTurtle(x, y, time, mob) {
      const ctx = this.ctx;
      const inShell = Boolean(mob.shellUntil > performance.now());
      const paddle = (!inShell && !mob.dying) ? Math.sin(time * 6 + mob.id) * 1.5 : 0;
      const facingLeft = (mob.dirX ?? 1) < 0;
      ctx.save();
      if (facingLeft) {
        ctx.translate(x, y);
        ctx.scale(-1, 1);
        x = 0;
        y = 0;
      }
      if (!inShell) {
        // Four flippers, tail & peering head
        ctx.fillStyle = "#3f6e49";
        ctx.fillRect(x - 10, y - 5 + Math.round(paddle * 0.5), 5, 3);
        ctx.fillRect(x - 10, y + 3 - Math.round(paddle * 0.5), 5, 3);
        ctx.fillRect(x + 4, y - 6 - Math.round(paddle * 0.6), 6, 3);
        ctx.fillRect(x + 4, y + 4 + Math.round(paddle * 0.6), 6, 3);
        ctx.fillRect(x - 12, y - 1, 3, 2);
        // Head
        ctx.fillStyle = "#26452d";
        ctx.fillRect(x + 8, y - 3, 6, 6);
        ctx.fillStyle = "#5c9e64";
        ctx.fillRect(x + 9, y - 2, 4, 4);
        ctx.fillStyle = "#162419";
        ctx.fillRect(x + 12, y - 2, 1, 1);
        ctx.fillRect(x + 12, y + 1, 1, 1);
      }
      // Hexagonal green carapace
      ctx.fillStyle = inShell ? "#274730" : "#1f3826";
      ctx.fillRect(x - 9, y - 6, 17, 12);
      ctx.fillStyle = inShell ? "#3d7a4e" : "#448757";
      ctx.fillRect(x - 8, y - 5, 15, 10);
      ctx.fillStyle = "#62ab6e";
      ctx.fillRect(x - 5, y - 3, 9, 6);
      ctx.fillStyle = "#95d993";
      ctx.fillRect(x - 3, y - 2, 5, 2);
      // Shell ridge outline & shield rim when retracted
      ctx.fillStyle = "#d9c484";
      ctx.fillRect(x - 8, y + 4, 15, 1);
      if (inShell && !mob.dying) {
        ctx.strokeStyle = "rgba(182, 245, 214, 0.85)";
        ctx.lineWidth = 1.2;
        ctx.strokeRect(x - 10, y - 7, 19, 14);
      }
      ctx.restore();
    },

    drawCamel(x, y, time, mob) {
      const ctx = this.ctx;
      const facingRight = (mob.dirX || 1) >= 0;
      const gait = (mob.moving && !mob.dying) ? Math.sin(time * 10 + mob.id) * 2.2 : 0;
      ctx.save();
      if (!facingRight && mob.id !== this.mountedCamelId) ctx.scale(-1, 1);
      // 4 sturdy desert legs with walking stride
      const legs = [[-8, gait], [-3, -gait], [2, -gait], [7, gait]];
      for (const [lx, off] of legs) {
        ctx.fillStyle = "#6e491d";
        ctx.fillRect(x + lx, y + 3, 3, 6 + Math.round(off * 0.4));
        ctx.fillStyle = "#a67536";
        ctx.fillRect(x + lx + 1, y + 3, 1, 5 + Math.round(off * 0.4));
        ctx.fillStyle = "#3f270d";
        ctx.fillRect(x + lx, y + 8 + Math.round(off * 0.4), 3, 2);
      }
      // Broad sand-gold body + underbelly shade + twin rounded humps
      ctx.fillStyle = "#7d541e";
      ctx.fillRect(x - 10, y - 5, 21, 9);
      ctx.fillStyle = "#c99646";
      ctx.fillRect(x - 9, y - 4, 19, 7);
      ctx.fillStyle = "#a87630";
      ctx.fillRect(x - 9, y + 1, 19, 2);
      ctx.fillStyle = "#e6b865";
      ctx.fillRect(x - 8, y - 9, 6, 6);
      ctx.fillRect(x + 1, y - 9, 6, 6);
      ctx.fillStyle = "#fae096";
      ctx.fillRect(x - 7, y - 9, 4, 2);
      ctx.fillRect(x + 2, y - 9, 4, 2);
      // Long curved neck, head, lash-trimmed eye & muzzle
      ctx.fillStyle = "#916224";
      ctx.fillRect(x + 7, y - 11, 5, 10);
      ctx.fillStyle = "#dfb05b";
      ctx.fillRect(x + 8, y - 10, 3, 8);
      ctx.fillStyle = "#a8752c";
      ctx.fillRect(x + 5, y - 16, 10, 6);
      ctx.fillStyle = "#f2c874";
      ctx.fillRect(x + 6, y - 15, 8, 5);
      ctx.fillStyle = "#ffe59e";
      ctx.fillRect(x + 7, y - 15, 5, 2);
      ctx.fillStyle = "#8a5f25";
      ctx.fillRect(x + 6, y - 18, 2, 2);
      ctx.fillRect(x + 9, y - 17, 2, 1);
      ctx.fillStyle = "#26180b";
      ctx.fillRect(x + 11, y - 14, 1, 2);
      ctx.fillStyle = "#573919";
      ctx.fillRect(x + 14, y - 12, 1, 1);
      // Tail with tufted tip
      ctx.fillStyle = "#80541e";
      ctx.fillRect(x - 11, y - 2, 2, 6);
      ctx.fillStyle = "#4d3110";
      ctx.fillRect(x - 12, y + 3, 3, 2);
      // Tamed ornate desert scarf with hanging gold tassel
      if (mob.tamed) {
        ctx.fillStyle = mob.staying ? "#d93c34" : "#1ea4b8";
        ctx.fillRect(x + 6, y - 8, 6, 3);
        ctx.fillStyle = "#ffe070";
        ctx.fillRect(x + 6, y - 6, 6, 1);
        ctx.fillRect(x + 10, y - 7, 2, 4);
      }
      // Decorated leather mount saddle with brass stirrup
      if (mob.saddled) {
        ctx.fillStyle = "#4a1c12";
        ctx.fillRect(x - 4, y - 8, 9, 6);
        ctx.fillStyle = "#a33c26";
        ctx.fillRect(x - 3, y - 7, 7, 4);
        ctx.fillStyle = "#f2c64d";
        ctx.fillRect(x - 2, y - 6, 5, 1);
        ctx.fillRect(x - 1, y - 2, 2, 4);
        ctx.fillStyle = "#fff1ad";
        ctx.fillRect(x - 2, y + 2, 4, 1);
      }
      ctx.restore();
    },

    drawCreeper(x, y, time, mob) {
      const ctx = this.ctx;
      const fusing = mob.fuseRemaining != null;
      const whiteFlash = fusing && Math.sin(time * 48) > 0;
      const stride = (mob.moving && !mob.dying) ? Math.round(Math.sin(time * 11 + mob.id) * 1.2) : 0;
      // 4 shaded legs with walk alternation
      ctx.fillStyle = whiteFlash ? "#ffffff" : "#1d4f1d";
      ctx.fillRect(x - 6, y + 2 + stride, 5, 6);
      ctx.fillRect(x + 1, y + 2 - stride, 5, 6);
      ctx.fillStyle = whiteFlash ? "#fff4d6" : "#378a30";
      ctx.fillRect(x - 5, y + 3 + stride, 3, 4);
      ctx.fillRect(x + 2, y + 3 - stride, 3, 4);
      // Outlined torso & head with mossy pixel camo
      ctx.fillStyle = whiteFlash ? "#fff5d6" : "#1c4a1c";
      ctx.fillRect(x - 5, y - 6, 10, 10);
      ctx.fillRect(x - 6, y - 14, 12, 10);
      ctx.fillStyle = whiteFlash ? "#ffffff" : "#409e38";
      ctx.fillRect(x - 4, y - 5, 8, 8);
      ctx.fillRect(x - 5, y - 13, 10, 8);
      ctx.fillStyle = whiteFlash ? "#ffffff" : "#74de5d";
      ctx.fillRect(x - 4, y - 12, 3, 3);
      ctx.fillRect(x + 2, y - 8, 2, 2);
      ctx.fillRect(x - 3, y - 4, 2, 4);
      ctx.fillStyle = whiteFlash ? "#ffe6a6" : "#2b7326";
      ctx.fillRect(x + 1, y - 3, 2, 3);
      ctx.fillRect(x - 1, y - 13, 3, 2);
      if (!whiteFlash) {
        ctx.fillStyle = "#0e170d";
        ctx.fillRect(x - 3, y - 11, 2, 2);
        ctx.fillRect(x + 1, y - 11, 2, 2);
        ctx.fillRect(x - 1, y - 9, 2, 2);
        ctx.fillRect(x - 2, y - 8, 1, 3);
        ctx.fillRect(x + 1, y - 8, 1, 3);
      }
      // Sizzling sparks on fuse top
      if (fusing) {
        ctx.fillStyle = Math.sin(time * 60) > 0 ? "#fff49c" : "#ff6a2b";
        ctx.fillRect(x - 1, y - 17, 2, 3);
        ctx.fillRect(x + Math.round(Math.sin(time * 35) * 4), y - 16, 2, 2);
      }
    },

    drawDesertLord(x, y, time, mob) {
      const ctx = this.ctx;
      const now = performance.now();
      const swinging = Boolean(mob.swingUntil && now < mob.swingUntil);
      const capeWave = mob.dying ? 0 : Math.round(Math.sin(time * 6) * 1.5);
      const glow = mob.charging ? 1 : (0.55 + Math.sin(time * 5.2) * 0.3);
      if (mob.charging) {
        ctx.save();
        ctx.globalAlpha *= 0.45;
        ctx.fillStyle = "#ff5a2b";
        ctx.beginPath(); ctx.arc(x, y - 4, 19, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#ffe05e";
        ctx.beginPath(); ctx.arc(x, y - 4, 13, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
      // Billowing crimson-gold royal cape
      ctx.fillStyle = "#4d0e17";
      ctx.beginPath();
      ctx.moveTo(x - 8, y - 8); ctx.lineTo(x + 8, y - 8);
      ctx.lineTo(x + 10 + capeWave, y + 7); ctx.lineTo(x - 10 + capeWave, y + 7);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#941d2a";
      ctx.fillRect(x - 6, y - 7, 12, 12);
      ctx.fillStyle = "#f2c144";
      ctx.fillRect(x - 8 + capeWave, y + 5, 16, 1.5);
      // Heavy bronze greaves & boots
      ctx.fillStyle = "#4d300a";
      ctx.fillRect(x - 6, y + 3, 4, 7);
      ctx.fillRect(x + 2, y + 3, 4, 7);
      ctx.fillStyle = "#c9942a";
      ctx.fillRect(x - 5, y + 4, 2, 4);
      ctx.fillRect(x + 3, y + 4, 2, 4);
      // Golden warlord chestplate, lion-sun pauldrons & crimson core jewel
      ctx.fillStyle = "#6e440a";
      ctx.fillRect(x - 9, y - 10, 18, 13);
      ctx.fillStyle = "#ebb434";
      ctx.fillRect(x - 7, y - 9, 14, 11);
      ctx.fillStyle = "#fff1a8";
      ctx.fillRect(x - 11, y - 11, 5, 6);
      ctx.fillRect(x + 6, y - 11, 5, 6);
      ctx.fillStyle = "#b87e1c";
      ctx.fillRect(x - 10, y - 7, 4, 2);
      ctx.fillRect(x + 6, y - 7, 4, 2);
      ctx.fillStyle = "#d9232f";
      ctx.fillRect(x - 2, y - 6, 4, 5);
      ctx.fillStyle = "#ff9d96";
      ctx.fillRect(x - 1, y - 5, 2, 2);
      // Horned sun-king helm & blazing eyes
      ctx.fillStyle = "#633c09";
      ctx.fillRect(x - 6, y - 21, 12, 11);
      ctx.fillStyle = "#f7ca4d";
      ctx.fillRect(x - 5, y - 20, 10, 9);
      // Curved pharaoh crown horns & sun emblem
      ctx.fillStyle = "#ffe587";
      ctx.fillRect(x - 8, y - 22, 3, 5);
      ctx.fillRect(x + 5, y - 22, 3, 5);
      ctx.fillStyle = "#fff7c7";
      ctx.fillRect(x - 2, y - 25, 4, 5);
      ctx.fillStyle = "#d92b36";
      ctx.fillRect(x - 1, y - 24, 2, 2);
      ctx.fillStyle = "#1f0e07";
      ctx.fillRect(x - 4, y - 16, 8, 2);
      ctx.fillStyle = mob.charging ? "#ff3824" : "rgba(255, 84, 54, " + glow.toFixed(2) + ")";
      ctx.fillRect(x - 3, y - 16, 2, 2);
      ctx.fillRect(x + 1, y - 16, 2, 2);
      // Massive Charge Hammer (rotates into cleave pose during melee swing)
      ctx.save();
      ctx.translate(x + 9, y - 2);
      ctx.rotate(swinging ? 1.15 : mob.charging ? 0.55 : -0.18 + Math.sin(time * 3) * 0.06);
      ctx.fillStyle = "#3f240c";
      ctx.fillRect(-1, -13, 2, 20);
      ctx.fillStyle = "#8a5610";
      ctx.fillRect(-5, -18, 10, 7);
      ctx.fillStyle = "#ffd65c";
      ctx.fillRect(-4, -17, 8, 5);
      ctx.fillStyle = "#d42b33";
      ctx.fillRect(-1, -16, 2, 3);
      ctx.fillStyle = "#fff7cf";
      ctx.fillRect(-4, -17, 8, 1);
      ctx.restore();
    },

    drawCrab(x, y, time, mob) {
      const ctx = this.ctx;
      const scuttle = (mob.moving || mob.crabFleeUntil > performance.now()) ? Math.sin(time * 18 + mob.id) * 1.4 : 0;
      ctx.save();
      // Eight jointed side legs
      ctx.fillStyle = "#8a2219";
      for (const side of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
          const ly = y - 1 + i * 2 + (i % 2 ? scuttle : -scuttle) * 0.5;
          ctx.fillRect(x + (side > 0 ? 5 : -9), ly, 4, 1.5);
          ctx.fillRect(x + (side > 0 ? 8 : -10), ly + 1.5, 2, 2);
        }
      }
      // Raised big pincer claws
      ctx.fillStyle = "#9e291e";
      ctx.fillRect(x - 10, y - 7, 4, 4);
      ctx.fillRect(x + 6, y - 7, 4, 4);
      ctx.fillStyle = "#e04c38";
      ctx.fillRect(x - 11, y - 8, 5, 3);
      ctx.fillRect(x + 6, y - 8, 5, 3);
      ctx.fillStyle = "#fff0e3";
      ctx.fillRect(x - 9, y - 6, 2, 1);
      ctx.fillRect(x + 7, y - 6, 2, 1);
      // Wide scarlet oval carapace
      ctx.fillStyle = "#6e1c15";
      ctx.fillRect(x - 7, y - 4, 14, 8);
      ctx.fillStyle = "#d94330";
      ctx.fillRect(x - 6, y - 3, 12, 6);
      ctx.fillStyle = "#f28163";
      ctx.fillRect(x - 4, y - 2, 7, 2);
      // Stalked eyes
      ctx.fillStyle = "#b03224";
      ctx.fillRect(x - 3, y - 6, 2, 3);
      ctx.fillRect(x + 1, y - 6, 2, 3);
      ctx.fillStyle = "#1a1414";
      ctx.fillRect(x - 3, y - 7, 2, 2);
      ctx.fillRect(x + 1, y - 7, 2, 2);
      ctx.restore();
    },

    drawPufferfish(x, y, time, mob) {
      const ctx = this.ctx;
      const puffed = Boolean(mob.puffed || mob.puffedUntil > performance.now());
      const bob = Math.sin(time * 5 + mob.id) * 1.1;
      const facingLeft = (mob.dirX ?? 1) < 0;
      ctx.save();
      ctx.translate(x, y + bob);
      if (facingLeft) ctx.scale(-1, 1);
      if (puffed) {
        // Spiky inflated round ball
        ctx.fillStyle = "#fff6db";
        const spikes = [
          [0, -10, -2, -7, 2, -7], [0, 10, -2, 7, 2, 7],
          [-10, 0, -7, -2, -7, 2], [10, 0, 7, -2, 7, 2],
          [-7, -7, -4, -6, -6, -4], [7, -7, 4, -6, 6, -4],
          [-7, 7, -4, 6, -6, 4], [7, 7, 4, 6, 6, 4],
        ];
        for (const [tx, ty, x1, y1, x2, y2] of spikes) {
          ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(x1, y1); ctx.lineTo(x2, y2); ctx.closePath(); ctx.fill();
        }
        ctx.fillStyle = "#7a5e2c";
        ctx.beginPath(); ctx.arc(0, 0, 7.6, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#e8cf8e";
        ctx.beginPath(); ctx.arc(0, 0, 6.6, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#fff5d6";
        ctx.beginPath(); ctx.arc(0, 2, 5.2, 0, Math.PI); ctx.fill();
        ctx.fillStyle = "#8a6d32";
        ctx.fillRect(-4, -4, 2, 2); ctx.fillRect(0, -5, 2, 2); ctx.fillRect(-2, -1, 2, 2);
        ctx.fillStyle = "#1c1f1a";
        ctx.fillRect(3, -2, 1.5, 1.5);
        ctx.fillStyle = "#a35b3d";
        ctx.fillRect(5, 1, 2, 1.5);
      } else {
        // Relaxed small round fish
        ctx.fillStyle = "#d9be7a";
        ctx.fillRect(-5, -3, 9, 6);
        ctx.fillStyle = "#fff4d1";
        ctx.fillRect(-4, 1, 7, 2);
        ctx.fillStyle = "#b0924c";
        ctx.fillRect(-8, -2, 3, 4);
        ctx.fillRect(-2, -4, 3, 1);
        ctx.fillStyle = "#8c6f34";
        ctx.fillRect(-3, -2, 2, 1); ctx.fillRect(0, -1, 1, 1);
        ctx.fillStyle = "#1c1f1a";
        ctx.fillRect(2, -2, 1, 1);
      }
      ctx.restore();
    },

    drawSwordfish(x, y, time, mob) {
      const ctx = this.ctx;
      const tail = Math.sin(time * 12 + mob.id) * 2;
      const facingLeft = (mob.dirX ?? 1) < 0;
      const winding = mob.swordDash?.phase === "windup";
      ctx.save();
      ctx.translate(x, y);
      if (facingLeft) ctx.scale(-1, 1);
      if (winding && !mob.dying) {
        ctx.strokeStyle = "rgba(162, 238, 255, 0.85)";
        ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(26, 0); ctx.stroke();
      }
      // Crescent tail fin
      ctx.fillStyle = "#2b5d82";
      ctx.beginPath(); ctx.moveTo(-10, 0); ctx.lineTo(-16, -6 + tail); ctx.lineTo(-13, 0); ctx.lineTo(-16, 6 + tail); ctx.closePath(); ctx.fill();
      // Tall sail dorsal fin
      ctx.fillStyle = "#1e4b6e";
      ctx.beginPath(); ctx.moveTo(-4, -3); ctx.lineTo(2, -10); ctx.lineTo(6, -3); ctx.closePath(); ctx.fill();
      // Sleek silver-blue body
      ctx.fillStyle = "#2c6891";
      ctx.fillRect(-10, -3.5, 19, 7);
      ctx.fillStyle = "#62a6cf";
      ctx.fillRect(-9, -2.5, 17, 4);
      ctx.fillStyle = "#e6f6ff";
      ctx.fillRect(-8, 1, 15, 2);
      // Long needle bill
      ctx.fillStyle = "#1a3c54";
      ctx.fillRect(9, -1.5, 11, 2);
      ctx.fillStyle = "#a8e1fa";
      ctx.fillRect(9, -1, 10, 1);
      // Sharp eye
      ctx.fillStyle = "#0e1d26";
      ctx.fillRect(6, -2, 1.5, 1.5);
      ctx.restore();
    },

    drawMantaRay(x, y, time, mob) {
      const ctx = this.ctx;
      const alive = !mob.dying;
      const flap = alive ? Math.sin(time * 3.8 + (mob.id || 0)) : 0;
      const tailWave = alive ? Math.sin(time * 3.2 + (mob.id || 0) - 0.8) : 0;
      const tipY = 15.5 + flap * 1.9;
      const tipX = -3.2 - flap * 0.9;
      const dx = mob.dirX ?? 1;
      const dy = mob.dirY ?? 0;
      let orient = "right";
      if (mob.id != null && mob.id !== 0 && mob.id === this.mountedCamelId) {
        orient = this.mountedFacing || mob.facing || "right";
      } else if (mob.id === 0) {
        orient = "right";
      } else if (mob.facing === "up" || mob.facing === "down" || mob.facing === "left" || mob.facing === "right") {
        orient = mob.facing;
      } else if (Math.abs(dy) > Math.abs(dx) * 1.15) {
        orient = dy < 0 ? "up" : "down";
      } else {
        orient = dx < 0 ? "left" : "right";
      }
      ctx.save();
      ctx.translate(x, y);

      // 水下暗影在旋转前绘制，保证四个方向影子始终自然落在正下方
      const vertical = orient === "up" || orient === "down";
      ctx.fillStyle = "rgba(6, 22, 36, 0.24)";
      ctx.beginPath();
      ctx.ellipse(vertical ? 0 : -1, 3.2, vertical ? 7.0 : 12.5, vertical ? 11.5 : 6.2, 0, 0, Math.PI * 2);
      ctx.fill();

      if (orient === "left") ctx.scale(-1, 1);
      else if (orient === "up") ctx.rotate(-Math.PI / 2);
      else if (orient === "down") ctx.rotate(Math.PI / 2);

      // 滑翔尾流
      if (alive) {
        ctx.strokeStyle = "rgba(155, 232, 255, 0.24)";
        ctx.lineWidth = 1.05;
        ctx.lineCap = "round";
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(tipX - 1.5, side * (tipY - 1.4));
          ctx.quadraticCurveTo(tipX - 6.5, side * (tipY - 2.6 + flap * 0.45), tipX - 11.5, side * (tipY - 0.9 - flap * 0.35));
          ctx.stroke();
        }
      }

      // 柔韧渐变鞭尾与尾根小背鳍
      ctx.fillStyle = "#0e2236";
      ctx.beginPath();
      ctx.moveTo(-7.5, -1.35);
      ctx.bezierCurveTo(-13.5, -1.0 + tailWave * 0.7, -18.5, tailWave * 1.9 - 0.45, -23.5, tailWave * 2.6);
      ctx.bezierCurveTo(-18.5, tailWave * 1.9 + 0.55, -13.5, 1.0 + tailWave * 0.7, -7.5, 1.35);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#346991";
      ctx.beginPath();
      ctx.moveTo(-7.8, -0.55);
      ctx.quadraticCurveTo(-14.5, tailWave * 0.85, -20.8, tailWave * 2.15);
      ctx.quadraticCurveTo(-14.5, tailWave * 0.85 + 0.55, -7.8, 0.45);
      ctx.closePath();
      ctx.fill();

      // 尾根双腹鳍
      for (const side of [-1, 1]) {
        ctx.fillStyle = "#16334c";
        ctx.beginPath();
        ctx.moveTo(-6.2, side * 1.6);
        ctx.quadraticCurveTo(-10.2, side * 3.1, -9.8, side * 5.0);
        ctx.quadraticCurveTo(-7.2, side * 5.3, -5.6, side * 3.2);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "#bce6f7";
        ctx.beginPath();
        ctx.moveTo(-8.8, side * 4.5);
        ctx.quadraticCurveTo(-7.4, side * 4.9, -6.2, side * 3.4);
        ctx.quadraticCurveTo(-7.5, side * 4.2, -8.8, side * 4.5);
        ctx.closePath();
        ctx.fill();
      }

      // 尾根小背鳍
      ctx.fillStyle = "#0e2236";
      ctx.beginPath();
      ctx.moveTo(-5.8, -0.9);
      ctx.quadraticCurveTo(-8.2, -2.6, -9.5, -0.7);
      ctx.quadraticCurveTo(-8.0, 0.9, -5.8, 0.9);
      ctx.closePath();
      ctx.fill();

      // 流线新月展翼主躯干（外轮廓）
      const traceWings = (scaleX, scaleY, leadX, rearX) => {
        ctx.beginPath();
        ctx.moveTo(leadX, -3.9 * scaleY);
        ctx.bezierCurveTo(6.6 * scaleX, -6.2 * scaleY, 1.8 * scaleX, (-10.6 - flap * 0.8) * scaleY, tipX * scaleX, -tipY * scaleY);
        ctx.bezierCurveTo((tipX - 2.4) * scaleX, (-tipY + 3.2) * scaleY, -4.4 * scaleX, -7.8 * scaleY, rearX, -2.6 * scaleY);
        ctx.quadraticCurveTo(rearX - 1.2, 0, rearX, 2.6 * scaleY);
        ctx.bezierCurveTo(-4.4 * scaleX, 7.8 * scaleY, (tipX - 2.4) * scaleX, (tipY - 3.2) * scaleY, tipX * scaleX, tipY * scaleY);
        ctx.bezierCurveTo(1.8 * scaleX, (10.6 + flap * 0.8) * scaleY, 6.6 * scaleX, 6.2 * scaleY, leadX, 3.9 * scaleY);
        ctx.quadraticCurveTo(leadX - 1.3, 0, leadX, -3.9 * scaleY);
        ctx.closePath();
      };

      // 深海藏青外轮廓
      ctx.fillStyle = "#0d2033";
      traceWings(1, 1, 8.6, -7.2);
      ctx.fill();

      // 后翼缘珠光白腹边（黑背白腹质感）
      for (const side of [-1, 1]) {
        ctx.fillStyle = "#cdeeff";
        ctx.beginPath();
        ctx.moveTo(tipX - 0.3, side * (tipY - 0.7));
        ctx.bezierCurveTo(tipX - 2.1, side * (tipY - 3.2), -4.3, side * 7.6, -6.8, side * 2.5);
        ctx.quadraticCurveTo(-4.1, side * 6.5, tipX - 1.1, side * (tipY - 1.8));
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = "#9ad4eb";
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        ctx.moveTo(tipX - 0.7, side * (tipY - 1.6));
        ctx.quadraticCurveTo(-4.0, side * 7.0, -6.5, side * 2.7);
        ctx.stroke();
      }

      // 深靛青主翼面
      ctx.fillStyle = "#1c4469";
      traceWings(0.92, 0.91, 8.1, -6.3);
      ctx.fill();

      // 纺锤形柔蓝脊背核心
      ctx.fillStyle = "#2f6f9c";
      ctx.beginPath();
      ctx.moveTo(7.4, -2.5);
      ctx.bezierCurveTo(4.0, -4.4, -0.8, -5.2 - flap * 0.25, -5.5, -1.6);
      ctx.quadraticCurveTo(-6.2, 0, -5.5, 1.6);
      ctx.bezierCurveTo(-0.8, 5.2 + flap * 0.25, 4.0, 4.4, 7.4, 2.5);
      ctx.quadraticCurveTo(6.5, 0, 7.4, -2.5);
      ctx.closePath();
      ctx.fill();

      // 翼面弧形明暗流线
      ctx.strokeStyle = "rgba(126, 198, 232, 0.38)";
      ctx.lineWidth = 0.9;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(6.4, side * 3.1);
        ctx.bezierCurveTo(3.2, side * 5.8, -0.2, side * (8.6 + flap * 0.65), tipX + 0.6, side * (tipY - 3.6));
        ctx.stroke();
      }

      // 标志性对称浅冰蓝肩斑（蝠鲼白肩纹）
      for (const side of [-1, 1]) {
        ctx.fillStyle = "#bfeafa";
        ctx.beginPath();
        ctx.moveTo(6.2, side * 2.0);
        ctx.bezierCurveTo(4.8, side * 4.9, 1.6, side * (7.2 + flap * 0.35), -1.0, side * (6.2 + flap * 0.3));
        ctx.bezierCurveTo(0.8, side * 5.0, 3.0, side * 3.6, 4.4, side * 1.7);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "#e6f9ff";
        ctx.beginPath();
        ctx.moveTo(5.6, side * 2.4);
        ctx.quadraticCurveTo(3.2, side * 4.7, 0.3, side * (5.6 + flap * 0.25));
        ctx.quadraticCurveTo(2.4, side * 3.9, 4.4, side * 2.2);
        ctx.closePath();
        ctx.fill();
        // 细腻肩斑水波暗点
        ctx.fillStyle = "rgba(35, 86, 120, 0.42)";
        ctx.beginPath();
        ctx.arc(3.0, side * 3.9, 0.55, 0, Math.PI * 2);
        ctx.arc(1.2, side * (5.1 + flap * 0.2), 0.45, 0, Math.PI * 2);
        ctx.fill();
      }

      // 翼尖珠光微斑
      ctx.fillStyle = "rgba(205, 245, 255, 0.55)";
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(-1.8 - flap * 0.35, side * (10.2 + flap * 1.0), 0.8, 0, Math.PI * 2);
        ctx.arc(-3.0 - flap * 0.55, side * (12.4 + flap * 1.3), 0.55, 0, Math.PI * 2);
        ctx.arc(0.4 - flap * 0.2, side * (9.2 + flap * 0.8), 0.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // 细亮背脊线
      ctx.strokeStyle = "#66b5dc";
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.moveTo(6.4, 0);
      ctx.lineTo(-5.8, 0);
      ctx.stroke();

      // 深邃扁宽滤食口部阴影
      ctx.fillStyle = "#091622";
      ctx.beginPath();
      ctx.ellipse(8.2, 0, 1.5, 3.0, 0, 0, Math.PI * 2);
      ctx.fill();

      // 雕塑感弧弯头鳍（“魔鬼双角”）
      for (const side of [-1, 1]) {
        ctx.fillStyle = "#0d2033";
        ctx.beginPath();
        ctx.moveTo(7.4, side * 2.7);
        ctx.bezierCurveTo(10.8, side * 3.0, 12.8, side * 4.5, 13.0, side * 2.2);
        ctx.bezierCurveTo(12.2, side * 1.5, 10.2, side * 2.0, 7.6, side * 1.8);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "#285b84";
        ctx.beginPath();
        ctx.moveTo(7.8, side * 2.6);
        ctx.bezierCurveTo(10.3, side * 2.9, 12.0, side * 4.0, 12.2, side * 2.35);
        ctx.bezierCurveTo(11.3, side * 2.0, 9.8, side * 2.2, 7.9, side * 2.0);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = "#e2f7ff";
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(8.3, side * 2.15);
        ctx.quadraticCurveTo(10.5, side * 1.85, 12.2, side * 2.3);
        ctx.stroke();
      }

      // 精致侧眼（眼眶 + 黑瞳 + 高光）
      for (const side of [-1, 1]) {
        ctx.fillStyle = "#16354d";
        ctx.beginPath();
        ctx.arc(6.6, side * 4.2, 1.45, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#07121c";
        ctx.beginPath();
        ctx.arc(6.8, side * 4.35, 1.0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#eefcff";
        ctx.fillRect(6.9, side * 4.1 - (side > 0 ? 0.3 : 0.4), 0.7, 0.7);
      }

      // 航海风精雕坐骑鞍
      if (mob.saddled) {
        // 绕向翼根的皮带束带
        ctx.fillStyle = "#3f1f0a";
        ctx.fillRect(-1.4, -7.2, 2.2, 14.4);
        ctx.fillStyle = "#7a441c";
        ctx.fillRect(-0.9, -6.9, 1.2, 13.8);
        // 铜扣
        ctx.fillStyle = "#f2cb6b";
        ctx.fillRect(-1.1, -6.0, 1.6, 1.1);
        ctx.fillRect(-1.1, 4.9, 1.6, 1.1);
        // 弧形鞍垫外边
        ctx.fillStyle = "#47240d";
        ctx.beginPath();
        ctx.moveTo(4.0, -3.3);
        ctx.quadraticCurveTo(0, -4.4, -4.2, -3.2);
        ctx.quadraticCurveTo(-5.0, 0, -4.2, 3.2);
        ctx.quadraticCurveTo(0, 4.4, 4.0, 3.3);
        ctx.quadraticCurveTo(4.8, 0, 4.0, -3.3);
        ctx.closePath();
        ctx.fill();
        // 皮革鞍体
        ctx.fillStyle = "#9e5a26";
        ctx.beginPath();
        ctx.moveTo(3.3, -2.5);
        ctx.quadraticCurveTo(0, -3.5, -3.5, -2.4);
        ctx.quadraticCurveTo(-4.1, 0, -3.5, 2.4);
        ctx.quadraticCurveTo(0, 3.5, 3.3, 2.5);
        ctx.quadraticCurveTo(3.9, 0, 3.3, -2.5);
        ctx.closePath();
        ctx.fill();
        // 鞍垫高光与前后黄铜鞍桥
        ctx.fillStyle = "#cf894a";
        ctx.beginPath();
        ctx.ellipse(-0.2, -0.5, 2.4, 1.4, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#f2cb6b";
        ctx.fillRect(2.6, -2.4, 1.1, 4.8);
        ctx.fillRect(-3.8, -2.2, 1.0, 4.4);
        ctx.fillStyle = "#fff4c2";
        ctx.fillRect(2.8, -1.5, 0.5, 1.2);
      }
      ctx.restore();
    },

    drawGlowJellyfish(x, y, time, mob) {
      const ctx = this.ctx;
      const pulse = Math.sin(time * 3.8 + mob.id);
      const w = 10 + pulse * 1.4;
      const bob = pulse * 1.6;
      ctx.save();
      ctx.translate(x, y + bob);
      // Glowing tentacles
      ctx.fillStyle = "rgba(186, 134, 255, 0.85)";
      for (const tx of [-4, -1.5, 1.5, 4]) {
        const sway = Math.sin(time * 5 + tx + mob.id) * 1.3;
        ctx.fillRect(tx + sway * 0.4, 2, 1.2, 6 + (tx % 2 ? 2 : 0));
      }
      // Translucent bioluminescent bell
      ctx.fillStyle = "rgba(84, 198, 255, 0.78)";
      ctx.beginPath();
      ctx.arc(0, 1, w * 0.55, Math.PI, 0);
      ctx.lineTo(w * 0.55, 3);
      ctx.lineTo(-w * 0.55, 3);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "rgba(218, 248, 255, 0.9)";
      ctx.fillRect(-3, -3, 6, 2);
      ctx.fillStyle = "rgba(212, 152, 255, 0.72)";
      ctx.fillRect(-4, 0, 8, 2);
      ctx.restore();
    },

    drawAnglerfish(x, y, time, mob) {
      const ctx = this.ctx;
      const facingLeft = (mob.dirX ?? 1) < 0;
      const sway = Math.sin(time * 4.2 + mob.id) * 1.2;
      ctx.save();
      ctx.translate(x, y);
      if (facingLeft) ctx.scale(-1, 1);
      // Tail fin
      ctx.fillStyle = "#2b1d3d";
      ctx.beginPath(); ctx.moveTo(-7, 0); ctx.lineTo(-12, -4); ctx.lineTo(-12, 4); ctx.closePath(); ctx.fill();
      // Round dark abyssal body
      ctx.fillStyle = "#291c3a";
      ctx.beginPath(); ctx.arc(0, 0, 7.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#483363";
      ctx.beginPath(); ctx.arc(-1, -1, 5.6, 0, Math.PI * 2); ctx.fill();
      // Wide gaping mouth & sharp white teeth
      ctx.fillStyle = "#140b1f";
      ctx.fillRect(2, 0, 6, 4);
      ctx.fillStyle = "#f2ecd8";
      ctx.fillRect(3, 0, 1, 1.5); ctx.fillRect(5, 0, 1, 1.5); ctx.fillRect(7, 0, 1, 1.5);
      ctx.fillRect(4, 2.5, 1, 1.5); ctx.fillRect(6, 2.5, 1, 1.5);
      // Eerie eye
      ctx.fillStyle = "#d9f5ff";
      ctx.fillRect(2, -3.5, 2, 2);
      // Curved stalk + glowing golden lure lantern
      ctx.strokeStyle = "#8a7a5c";
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, -6); ctx.quadraticCurveTo(6, -12, 9 + sway, -5); ctx.stroke();
      ctx.fillStyle = "rgba(255, 232, 110, 0.4)";
      ctx.beginPath(); ctx.arc(9 + sway, -4, 4.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#fff5a8";
      ctx.beginPath(); ctx.arc(9 + sway, -4, 2, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    },

    drawAquatic(x, y, shark, time, mob = null) {
      const ctx = this.ctx, w = shark ? 24 : 12, h = shark ? 10 : 6;
      const tail = Math.sin(time * 8 + (mob?.id || 0)) > 0 ? 1 : -1;
      const fishPalettes = [
        ["#52b2c4", "#b5edf0", "#163b45"], // 青蓝
        ["#e87d35", "#ffd19e", "#4a240e"], // 橙黄小丑
        ["#d94f6d", "#ffb5c5", "#4a1722"], // 珊瑚粉
        ["#e6be3c", "#fff1a6", "#4d3c0d"], // 金黄
        ["#58b878", "#bdf2c9", "#173d24"], // 翡翠绿
      ];
      const pal = fishPalettes[(mob?.colorVariant || 0) % fishPalettes.length];
      ctx.save();
      if (!shark && (mob?.dirX ?? 1) < 0) {
        ctx.translate(x, y);
        ctx.scale(-1, 1);
        x = 0; y = 0;
      }
      ctx.fillStyle = shark ? "#547d89" : pal[0];
      ctx.beginPath(); ctx.moveTo(x - w / 2, y); ctx.lineTo(x - w / 2 - 5, y - h / 2 + tail); ctx.lineTo(x - w / 2 - 5, y + h / 2 + tail); ctx.closePath(); ctx.fill();
      ctx.fillRect(x - w / 2, y - h / 2, w, h); ctx.fillRect(x + w / 2, y - h / 2 + 2, 3, h - 4);
      ctx.fillStyle = shark ? "#a3c3c5" : pal[1]; ctx.fillRect(x - w / 2 + 2, y + 1, w - 2, 2);
      if (shark) { ctx.fillStyle = "#446675"; ctx.beginPath(); ctx.moveTo(x - 4, y - 5); ctx.lineTo(x, y - 11); ctx.lineTo(x + 5, y - 5); ctx.fill(); ctx.fillStyle = "#e8e5c5"; ctx.fillRect(x + 8, y + 2, 4, 1); }
      ctx.fillStyle = shark ? "#173f4a" : pal[2]; ctx.fillRect(x + w / 2 - 3, y - 2, 1, 1);
      ctx.restore();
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

    drawCow(x, y, mob = null) {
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
      // 坐骑鞍
      if (mob?.saddled) {
        ctx.fillStyle = "#472112";
        ctx.fillRect(x - 6, y - 8, 9, 6);
        ctx.fillStyle = "#b85a2d";
        ctx.fillRect(x - 5, y - 7, 7, 4);
        ctx.fillStyle = "#f0c85c";
        ctx.fillRect(x - 2, y - 4, 2, 5);
        ctx.fillRect(x - 5, y - 7, 7, 1);
      }
      // 石质犁耙挂架
      if (mob?.plowed) {
        ctx.fillStyle = "#6b4724";
        ctx.fillRect(x - 15, y + 1, 6, 2);
        ctx.fillStyle = "#7a766d";
        ctx.fillRect(x - 18, y + 1, 3, 8);
        ctx.fillStyle = "#a8a399";
        ctx.fillRect(x - 20, y + 2, 2, 7);
        ctx.fillRect(x - 16, y + 6, 2, 3);
      }
    },

    drawWolf(x, y, time, mob = null) {
      const ctx = this.ctx;
      const tamed = Boolean(mob?.tamed);
      const aggro = Boolean(mob?.aggro);
      const step = mob?.dying ? 0 : Math.round(Math.sin(time * 9 + (mob?.id || 0)) * 1.1);
      const fur = tamed ? "#a7896e" : "#858a91";
      const shade = tamed ? "#6e5642" : "#565a61";
      const belly = tamed ? "#dfd1be" : "#cfd3d6";
      // 摇晃的蓬松尾巴
      const tailWag = mob?.dying ? 0 : Math.round(Math.sin(time * (tamed ? 12 : 5) + (mob?.id || 0)) * 1.5);
      ctx.fillStyle = shade;
      ctx.fillRect(x - 11, y - 4 + tailWag, 4, 3);
      ctx.fillStyle = belly;
      ctx.fillRect(x - 12, y - 4 + tailWag, 2, 2);
      // 四肢
      ctx.fillStyle = shade;
      ctx.fillRect(x - 6, y + 3, 2, 5 + Math.max(0, step));
      ctx.fillRect(x - 2, y + 3, 2, 5 - Math.min(0, step));
      ctx.fillRect(x + 2, y + 3, 2, 5 + Math.max(0, -step));
      ctx.fillRect(x + 5, y + 3, 2, 5 - Math.min(0, -step));
      // 躯干与颈毛
      ctx.fillStyle = fur;
      ctx.fillRect(x - 7, y - 5, 13, 9);
      ctx.fillStyle = belly;
      ctx.fillRect(x - 5, y + 1, 9, 3);
      ctx.fillStyle = shade;
      ctx.fillRect(x - 7, y - 5, 13, 2);
      // 驯化红色项圈与金色小铃铛
      if (tamed) {
        ctx.fillStyle = "#c92c34";
        ctx.fillRect(x + 3, y - 6, 3, 7);
        ctx.fillStyle = "#ffda57";
        ctx.fillRect(x + 5, y - 1, 2, 2);
      }
      // 狼头、尖耳与口吻
      ctx.fillStyle = fur;
      ctx.fillRect(x + 4, y - 10, 7, 7);
      ctx.fillStyle = shade;
      ctx.fillRect(x + 4, y - 13, 2, 3);
      ctx.fillRect(x + 8, y - 13, 2, 3);
      ctx.fillStyle = belly;
      ctx.fillRect(x + 9, y - 6, 4, 3);
      ctx.fillStyle = "#222426";
      ctx.fillRect(x + 12, y - 6, 1, 2);
      // 眼睛
      ctx.fillStyle = aggro ? "#ff4a38" : "#181a1c";
      ctx.fillRect(x + 7, y - 8, 2, 2);
      if (aggro) {
        ctx.fillStyle = "#ffd1c7";
        ctx.fillRect(x + 8, y - 8, 1, 1);
      }
    },

    drawOstrich(x, y, time, mob = null) {
      const ctx = this.ctx;
      const run = mob?.dying ? 0 : Math.sin(time * 16 + (mob?.id || 0)) * 2.4;
      const bob = mob?.dying ? 0 : Math.round(Math.abs(Math.sin(time * 16 + (mob?.id || 0))) * -1.4);
      // 长粉腿
      ctx.fillStyle = "#d99e9b";
      ctx.fillRect(x - 2 + Math.round(run), y + 1, 2, 8);
      ctx.fillRect(x + 2 - Math.round(run), y + 1, 2, 8);
      ctx.fillStyle = "#7d5451";
      ctx.fillRect(x - 2 + Math.round(run), y + 8, 3, 2);
      ctx.fillRect(x + 2 - Math.round(run), y + 8, 3, 2);
      // 圆润黑白羽翼身体
      ctx.fillStyle = "#272528";
      ctx.fillRect(x - 6, y - 6 + bob, 12, 8);
      ctx.fillStyle = "#413d42";
      ctx.fillRect(x - 5, y - 5 + bob, 9, 4);
      // 白色蓬松尾羽与翼尖
      ctx.fillStyle = "#f2eee6";
      ctx.fillRect(x - 8, y - 4 + bob, 3, 4);
      ctx.fillRect(x - 5, y - 1 + bob, 5, 2);
      // 坐骑鞍
      if (mob?.saddled) {
        ctx.fillStyle = "#9c3e25";
        ctx.fillRect(x - 3, y - 7 + bob, 6, 4);
        ctx.fillStyle = "#ffd65c";
        ctx.fillRect(x - 1, y - 6 + bob, 2, 4);
      }
      // 纤长脖子与小脑袋
      ctx.fillStyle = "#e0a5a2";
      ctx.fillRect(x + 4, y - 17 + bob, 2, 13);
      ctx.fillStyle = "#e8b3af";
      ctx.fillRect(x + 3, y - 20 + bob, 5, 4);
      ctx.fillStyle = "#f0c857";
      ctx.fillRect(x + 8, y - 19 + bob, 4, 2);
      ctx.fillStyle = "#1a1718";
      ctx.fillRect(x + 6, y - 19 + bob, 1, 1);
      // 头顶小绒毛
      ctx.fillStyle = "#cfc6bd";
      ctx.fillRect(x + 4, y - 21 + bob, 2, 1);
    },

    drawHyena(x, y, time, mob = null) {
      const ctx = this.ctx;
      const aggro = Boolean(mob?.aggro);
      const step = mob?.dying ? 0 : Math.round(Math.sin(time * 10 + (mob?.id || 0)) * 1.1);
      // 短尾巴
      ctx.fillStyle = "#3f2e1f";
      ctx.fillRect(x - 10, y - 2, 3, 3);
      // 四肢（前略高后略低，经典驼背轮廓）
      ctx.fillStyle = "#5c452d";
      ctx.fillRect(x - 6, y + 3, 2, 5 + Math.max(0, step));
      ctx.fillRect(x - 2, y + 3, 2, 5 - Math.min(0, step));
      ctx.fillRect(x + 2, y + 2, 2, 6 + Math.max(0, -step));
      ctx.fillRect(x + 5, y + 2, 2, 6 - Math.min(0, -step));
      // 沙棕驼背躯干 + 深棕竖鬃
      ctx.fillStyle = "#9c784c";
      ctx.fillRect(x - 7, y - 4, 13, 8);
      ctx.fillRect(x - 2, y - 7, 8, 4);
      ctx.fillStyle = "#3f2c1c";
      ctx.fillRect(x - 3, y - 9, 8, 2);
      ctx.fillRect(x - 5, y - 6, 3, 2);
      // 经典斑点
      ctx.fillStyle = "#4d3621";
      ctx.fillRect(x - 5, y - 2, 2, 2);
      ctx.fillRect(x - 1, y - 3, 2, 2);
      ctx.fillRect(x + 2, y, 2, 2);
      ctx.fillRect(x - 3, y + 1, 2, 2);
      // 脑袋、圆耳与黑吻
      ctx.fillStyle = "#9c784c";
      ctx.fillRect(x + 4, y - 9, 7, 6);
      ctx.fillStyle = "#4d3621";
      ctx.fillRect(x + 4, y - 12, 2, 3);
      ctx.fillRect(x + 8, y - 12, 2, 3);
      ctx.fillStyle = "#2b2016";
      ctx.fillRect(x + 9, y - 6, 4, 3);
      if (aggro) {
        ctx.fillStyle = "#fff6e5";
        ctx.fillRect(x + 10, y - 4, 2, 1);
      }
      ctx.fillStyle = aggro ? "#ff4e3b" : "#181410";
      ctx.fillRect(x + 7, y - 8, 2, 2);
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
        } else if (projectile.type === "venom_bolt") {
          ctx.fillStyle = "rgba(82, 245, 72, 0.34)";
          ctx.fillRect(-13, -1.5, 9, 3);
          ctx.fillStyle = "#163315";
          ctx.beginPath(); ctx.moveTo(-7, -2); ctx.lineTo(4, -2); ctx.lineTo(8, 0); ctx.lineTo(4, 2); ctx.lineTo(-7, 2); ctx.closePath(); ctx.fill();
          ctx.fillStyle = "#5ef24b";
          ctx.fillRect(-6, -1, 10, 2);
          ctx.fillStyle = "#dbff9e";
          ctx.fillRect(2, -1, 4, 2);
          ctx.fillStyle = "#b768f0";
          ctx.fillRect(-8, -2.5, 3, 5);
        } else if (projectile.type === "venom_sting") {
          ctx.fillStyle = "rgba(136, 255, 82, 0.28)";
          ctx.fillRect(-10, -1, 6, 2);
          ctx.fillStyle = "#32182d";
          ctx.fillRect(-5, -1.5, 8, 3);
          ctx.fillStyle = "#8cf752";
          ctx.beginPath(); ctx.moveTo(1, -2); ctx.lineTo(7, 0); ctx.lineTo(1, 2); ctx.closePath(); ctx.fill();
          ctx.fillStyle = "#f2ffbd";
          ctx.fillRect(3, -0.5, 2, 1);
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
      const mounted = Boolean(this.mountedCamelId);
      const mountLift = mounted ? (this.mountedMob?.type === "camel" ? 6 : this.mountedMob?.type === "manta_ray" ? 3 : 5) : 0;
      const cx = this.playerScreenX ?? CENTER_X;
      const cy = (this.playerScreenY ?? CENTER_Y) - mountLift;
      const moving = player.moving;
      const phase = this.reduceMotion ? 0 : player.walkPhase * Math.PI * 2;
      const bob = moving && !this.reduceMotion ? (Math.sin(phase * 2) >= 0 ? 0 : -1) : 0;
      const stride = mounted ? 0 : (moving && !this.reduceMotion ? Math.sin(phase) : 0);
      const facing = player.facing;

      const disguiseType = this.playerDisguise;
      const disguiseDef = disguiseType && disguiseType !== "player" ? Wilds._game?.MOB_TYPES?.[disguiseType] : null;
      if (disguiseDef) {
        if (!mounted) {
          ctx.fillStyle = PLAYER.shadow;
          ctx.beginPath();
          ctx.ellipse(cx, cy + 8, 8, 2.5, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        const bodyY = cy - 2 + bob;
        if (facing === "up") this.drawPlayerHeldItem(cx, bodyY, facing, stride, true);
        ctx.save();
        ctx.translate(cx, cy + bob);
        if (facing === "left") ctx.scale(-1, 1);
        this.drawMobBody({
          id: 0,
          type: disguiseType,
          name: disguiseDef.name,
          monster: Boolean(disguiseDef.monster),
          aquatic: Boolean(disguiseDef.aquatic),
          tamed: false,
          dying: false,
          aggro: false,
          health: disguiseDef.maxHealth || 100,
          maxHealth: disguiseDef.maxHealth || 100,
        }, this.frameTime || 0);
        ctx.restore();
        if (facing !== "up") this.drawPlayerHeldItem(cx, bodyY, facing, stride, false);
        if ((player.isDiving || player.isWading) && !mounted) {
          ctx.fillStyle = "rgba(20, 78, 88, 0.26)";
          ctx.fillRect(cx - 8, cy + 2, 16, 8);
          ctx.fillStyle = "rgba(183, 228, 220, 0.22)";
          ctx.fillRect(cx - 9, cy + 2, 18, 1);
        }
        if (player.stunRemaining > 0 && !portalOutline) {
          this.drawStunStars(cx, cy - 20 + bob, performance.now() / 1000);
        }
        return;
      }

      if (player.isDiving && !mounted) {
        ctx.fillStyle = "rgba(192, 230, 222, 0.12)";
        ctx.beginPath();
        ctx.ellipse(cx, cy + 8, 9, 2.6, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = "rgba(193, 233, 225, 0.28)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(cx, cy + 8, 13, 3.7, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (!mounted) {
        ctx.fillStyle = PLAYER.shadow;
        ctx.beginPath();
        ctx.ellipse(cx, cy + 8, 8, 2.5, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      const bodyY = cy - 2 + bob;

      const legOffset = Math.round(stride * 1.5);
      const leftLift = legOffset > 0 ? 1 : 0;
      const rightLift = legOffset < 0 ? 1 : 0;

      if (facing === "up") {
        this.drawPlayerHeldItem(cx, bodyY, facing, stride, true);
      }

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

      if (facing !== "up") {
        this.drawPlayerHeldItem(cx, bodyY, facing, stride, false);
      }

      // Both water depths cover the waist; only deep water uses diving effects.
      if ((player.isDiving || player.isWading) && !mounted) {
        ctx.fillStyle = "rgba(20, 78, 88, 0.26)";
        ctx.fillRect(cx - 8, cy + 2, 16, 8);
        ctx.fillStyle = "rgba(183, 228, 220, 0.22)";
        ctx.fillRect(cx - 9, cy + 2, 18, 1);
      }
      if (player.stunRemaining > 0 && !portalOutline) {
        this.drawStunStars(cx, cy - 20 + bob, performance.now() / 1000);
      }
    },

    getItemSvgImage(item) {
      if (!item?.icon || typeof Image !== "function") return null;
      this.farmIconImages ||= new Map();
      if (!this.farmIconImages.has(item.id)) {
        const icon = new Image();
        icon.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(
          item.icon.replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" ')
        );
        this.farmIconImages.set(item.id, icon);
      }
      const img = this.farmIconImages.get(item.id);
      return img && img.complete && img.naturalWidth ? img : null;
    },

    heldMaterialPalette(item) {
      const id = String(item?.id || "");
      if (id.startsWith("diamond_")) return { main: "#46d9f5", light: "#c8f8ff", dark: "#1784a8", edge: "#0c3547" };
      if (id.startsWith("platinum_")) return { main: "#d5e0ec", light: "#f7fbff", dark: "#7d92ab", edge: "#2a394c" };
      if (id.startsWith("gold_")) return { main: "#f2c144", light: "#fff4b5", dark: "#a37015", edge: "#472e08" };
      if (id.startsWith("iron_")) return { main: "#b8c0c8", light: "#edf2f7", dark: "#68707a", edge: "#262b30" };
      if (id.startsWith("stone_")) return { main: "#96988b", light: "#d1cfbd", dark: "#5c5f55", edge: "#262924" };
      return { main: "#bd884c", light: "#e8bb7b", dark: "#7c5425", edge: "#2d1f11" };
    },

    drawPlayerHeldItem(cx, bodyY, facing, stride, behindBody) {
      const item = this.heldItem;
      if (!item) return;
      const ctx = this.ctx;
      const anim = this.heldAnim || {};
      const t = this.frameTime || 0;
      const swing = anim.swingProgress > 0 ? Math.sin((1 - anim.swingProgress) * Math.PI) : 0;
      const recoil = anim.recoilProgress > 0 ? Math.sin(anim.recoilProgress * Math.PI) : 0;
      const mineAngle = anim.mining ? Math.sin(t * 20) * 0.58 : 0;
      const bobY = Math.round(stride * 0.8);

      let ax = cx + 5;
      let ay = bodyY + 3 + bobY;
      let flipX = false;
      let baseAngle = 0;

      if (facing === "up") {
        if (!behindBody) return;
        ax = cx + 5;
        ay = bodyY + 1 + bobY;
        baseAngle = -0.35;
      } else if (facing === "left") {
        ax = cx - 5;
        ay = bodyY + 3 + bobY;
        flipX = true;
        baseAngle = 0.08;
      } else if (facing === "right") {
        ax = cx + 5;
        ay = bodyY + 3 + bobY;
        baseAngle = 0.08;
      } else {
        ax = cx + 5;
        ay = bodyY + 4 + bobY;
        baseAngle = 0.28;
      }

      if (anim.eating && !behindBody) {
        ax = cx + (flipX ? -2 : 2);
        ay = bodyY - 2 + Math.round(Math.sin(t * 22) * 1);
      }

      ctx.save();
      ctx.translate(ax + (flipX ? -swing * 3 : swing * 3), ay);
      if (flipX) ctx.scale(-1, 1);
      ctx.rotate(baseAngle + swing * 1.25 + mineAngle - recoil * 0.25);
      if (recoil > 0) ctx.translate(-recoil * 2.2, 0);

      const p = this.heldMaterialPalette(item);
      if (item.id === "charge_hammer") {
        // Golden winged Charge Hammer with crimson core jewel
        ctx.fillStyle = "#3f240c"; ctx.fillRect(-1, -9, 2, 13);
        ctx.fillStyle = "#8a5610"; ctx.fillRect(-4, -13, 9, 5);
        ctx.fillStyle = "#ffd65c"; ctx.fillRect(-3, -12, 7, 3);
        ctx.fillStyle = "#fff7cc"; ctx.fillRect(-3, -12, 7, 1);
        ctx.fillStyle = "#d42b33"; ctx.fillRect(0, -11, 2, 2);
      } else if (item.id === "swordfish_tail") {
        ctx.fillStyle = "#5c3b1e"; ctx.fillRect(-1, 0, 2, 3);
        ctx.fillStyle = "#1b3042"; ctx.fillRect(-1, -11, 3, 11);
        ctx.fillStyle = "#4c8db0"; ctx.fillRect(0, -10, 2, 9);
        ctx.fillStyle = "#b8ebff"; ctx.fillRect(0, -12, 4, 2); ctx.fillRect(-2, -11, 2, 2);
      } else if (item.id === "scorpion_venom_gun") {
        // Ornate brass-platinum venom gun with glowing green muzzle
        ctx.fillStyle = "#5c361a"; ctx.fillRect(-1, 0, 3, 4);
        ctx.fillStyle = "#d4a442"; ctx.fillRect(-1, -3, 7, 3);
        ctx.fillStyle = "#bdd6ea"; ctx.fillRect(5, -3, 4, 2);
        ctx.fillStyle = "#b768f0"; ctx.fillRect(1, -5, 4, 2);
        ctx.fillStyle = "#70ff52"; ctx.fillRect(8, -3.5, 2, 3);
      } else if (item.id === "lucian_holy_gun") {
        ctx.fillStyle = "#223246"; ctx.fillRect(-1, -1, 3, 4);
        ctx.fillStyle = "#b9d0de"; ctx.fillRect(-1, -3, 8, 2);
        ctx.fillStyle = "#62d4ff"; ctx.fillRect(6, -3, 3, 2);
      } else if (item.id === "water_gun") {
        ctx.fillStyle = "#17c4ef"; ctx.fillRect(-1, -2, 7, 3);
        ctx.fillStyle = "#ff943d"; ctx.fillRect(5, -2, 2, 2);
        ctx.fillStyle = "#125788"; ctx.fillRect(-1, 1, 2, 2);
      } else if (item.id === "yuanrong_crossbow") {
        ctx.fillStyle = "#6e3e1f"; ctx.fillRect(-1, -1, 7, 2);
        ctx.fillStyle = "#edb34f"; ctx.fillRect(3, -5, 2, 10);
        ctx.fillStyle = "#c7d8e4"; ctx.fillRect(0, -1, 8, 1);
      } else if (item.weaponType === "bow") {
        ctx.fillStyle = "#6e4729"; ctx.fillRect(1, -5, 2, 10);
        ctx.fillStyle = "#9e6b3d"; ctx.fillRect(0, -4, 1, 8);
        ctx.fillStyle = "#e0d8c0"; ctx.fillRect(0, -5, 1, 10);
        ctx.fillStyle = "#c7b28a"; ctx.fillRect(1, -1, 6, 1);
      } else if (item.toolType === "sword") {
        ctx.fillStyle = "#5c3b1e"; ctx.fillRect(-1, 0, 2, 3);
        ctx.fillStyle = p.dark; ctx.fillRect(-3, -1, 6, 1.5);
        ctx.fillStyle = p.edge; ctx.fillRect(-1, -11, 3, 10);
        ctx.fillStyle = p.main; ctx.fillRect(0, -10, 2, 9);
        ctx.fillStyle = p.light; ctx.fillRect(0, -10, 1, 8);
      } else if (item.toolType === "pickaxe") {
        ctx.fillStyle = "#6e4523"; ctx.fillRect(-1, -7, 2, 10);
        ctx.fillStyle = p.edge; ctx.fillRect(-4, -9, 9, 2);
        ctx.fillStyle = p.main; ctx.fillRect(-3, -8, 7, 1.5);
        ctx.fillStyle = p.light; ctx.fillRect(-2, -8, 3, 1);
        ctx.fillStyle = p.dark; ctx.fillRect(4, -7, 2, 2);
      } else if (item.toolType === "axe") {
        ctx.fillStyle = "#6e4523"; ctx.fillRect(-1, -8, 2, 11);
        ctx.fillStyle = p.edge; ctx.fillRect(0, -9, 5, 5);
        ctx.fillStyle = p.main; ctx.fillRect(1, -8, 3, 3);
        ctx.fillStyle = p.light; ctx.fillRect(3, -8, 1, 3);
      } else if (item.toolType === "shovel") {
        ctx.fillStyle = "#6e4523"; ctx.fillRect(-1, -6, 2, 9);
        ctx.fillStyle = p.edge; ctx.fillRect(-2, -10, 4, 5);
        ctx.fillStyle = p.main; ctx.fillRect(-1.5, -9, 3, 3);
        ctx.fillStyle = p.light; ctx.fillRect(-1, -9, 2, 1);
      } else if (item.toolType === "hoe") {
        ctx.fillStyle = "#6e4523"; ctx.fillRect(-1, -7, 2, 10);
        ctx.fillStyle = p.edge; ctx.fillRect(0, -8, 5, 2.5);
        ctx.fillStyle = p.main; ctx.fillRect(1, -7.5, 3, 1.5);
      } else if (item.id === "torch") {
        ctx.fillStyle = "#6b4327"; ctx.fillRect(-1, -4, 2, 7);
        ctx.fillStyle = "#f0a33b"; ctx.fillRect(-2, -7, 4, 4);
        ctx.fillStyle = "#ffe999"; ctx.fillRect(-1, -6, 2, 2);
      } else if (item.id === "enderman_portal") {
        ctx.fillStyle = "#081742"; ctx.beginPath(); ctx.arc(2, -2, 3.8, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#5ba4ff"; ctx.lineWidth = 1; ctx.stroke();
      } else if (item.id === "summoner_bracelet") {
        ctx.fillStyle = "#e6be5c"; ctx.beginPath(); ctx.arc(1.5, -1.5, 3, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#76e2d8"; ctx.beginPath(); ctx.arc(1.5, -1.5, 1.6, 0, Math.PI * 2); ctx.fill();
      } else if (item.id === "creation_scroll") {
        ctx.fillStyle = "#efe0b6"; ctx.fillRect(-1, -5, 5, 7);
        ctx.fillStyle = "#8d6235"; ctx.fillRect(-2, -5.5, 7, 1.5); ctx.fillRect(-2, 1.5, 7, 1.5);
      } else {
        const img = this.getItemSvgImage(item);
        if (img) {
          ctx.drawImage(img, -2, -8, 9, 9);
        } else {
          ctx.save();
          ctx.translate(2.5, -3.5);
          ctx.scale(0.55, 0.55);
          this.drawDropIcon(item.id, 0, 0);
          ctx.restore();
        }
      }

      // Tiny skin-toned hand clasping the held item grip
      ctx.fillStyle = PLAYER.skin;
      ctx.fillRect(-1, -1, 2.5, 2.5);
      ctx.restore();
    },

    drawDesertEffects(explosions, hammerCharge, mobs, player, camX, camY, time, desertVfx) {
      const ctx = this.ctx;
      if (explosions?.length) {
        ctx.save();
        for (const e of explosions) {
          const p = Math.max(0, Math.min(1, e.age / Math.max(0.05, e.duration)));
          const sx = Math.round(e.x - camX);
          const sy = Math.round(e.y - camY);
          const r = e.radius * (0.22 + p * 0.92);
          // Outer smoke cloud puffs
          ctx.globalAlpha = (1 - p) * 0.5;
          ctx.fillStyle = "#2b241f";
          for (let i = 0; i < 6; i++) {
            const a = i * (Math.PI / 3) + 0.4;
            const d = r * 0.52;
            ctx.beginPath();
            ctx.arc(sx + Math.cos(a) * d, sy + Math.sin(a) * d, 5 + p * 7, 0, Math.PI * 2);
            ctx.fill();
          }
          // Core fireball + blinding flash
          ctx.globalAlpha = (1 - p) * 0.65;
          ctx.fillStyle = p < 0.25 ? "#fffad4" : p < 0.55 ? "#ff9824" : "#d94318";
          ctx.beginPath(); ctx.arc(sx, sy, r * 0.68, 0, Math.PI * 2); ctx.fill();
          // Shockwave ring
          ctx.globalAlpha = (1 - p) * 0.92;
          ctx.strokeStyle = p < 0.3 ? "#ffffff" : "#ffd66b";
          ctx.lineWidth = Math.max(1, 4 * (1 - p));
          ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.stroke();
          // Flying sand & debris shards
          ctx.fillStyle = "#e6b85a";
          for (let i = 0; i < 10; i++) {
            const a = i * 0.628 + (e.x % 3);
            const d = r * (0.4 + p * 0.72);
            ctx.fillRect(Math.round(sx + Math.cos(a) * d), Math.round(sy + Math.sin(a) * d - Math.sin(p * Math.PI) * 8), 2, 2);
          }
        }
        ctx.restore();
      }

      if (hammerCharge?.trail?.length) {
        ctx.save();
        const len = hammerCharge.trail.length;
        for (let i = 0; i < len; i++) {
          const pt = hammerCharge.trail[i];
          const t = (i + 1) / len;
          const px = Math.round(pt.x - camX);
          const py = Math.round(pt.y - camY) - 2;
          ctx.fillStyle = "rgba(255, 206, 66, " + (t * 0.5).toFixed(3) + ")";
          ctx.beginPath(); ctx.arc(px, py, 4 + t * 5, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "rgba(255, 248, 198, " + (t * 0.6).toFixed(3) + ")";
          ctx.fillRect(px + (i % 2 ? -5 : 4), py + (i % 3 ? -3 : 2), 2, 2);
        }
        if (player) {
          const px = Math.round(player.x - camX);
          const py = Math.round(player.y - camY) - 2;
          ctx.fillStyle = "rgba(255, 224, 102, 0.25)";
          ctx.beginPath(); ctx.arc(px, py, 13, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = "#ffe680";
          ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.arc(px, py, 13, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.restore();
      }

      if (mobs?.length) {
        for (const mob of mobs) {
          if (mob.charging && !mob.dying) {
            const sx = Math.round(mob.x - camX);
            const sy = Math.round(mob.y - camY);
            ctx.save();
            if (mob.chargeTrail?.length) {
              for (let i = 0; i < mob.chargeTrail.length; i++) {
                const pt = mob.chargeTrail[i];
                const t = (i + 1) / mob.chargeTrail.length;
                ctx.fillStyle = "rgba(235, 58, 42, " + (t * 0.36).toFixed(3) + ")";
                ctx.beginPath(); ctx.arc(Math.round(pt.x - camX), Math.round(pt.y - camY) - 4, 8 + t * 6, 0, Math.PI * 2); ctx.fill();
              }
            }
            ctx.strokeStyle = "rgba(255, 208, 72, 0.85)";
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.arc(sx, sy - 4, 15 + Math.sin(time * 24) * 2.5, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      if (desertVfx?.length) {
        ctx.save();
        for (const v of desertVfx) {
          const p = Math.max(0, Math.min(1, v.age / Math.max(0.05, v.duration)));
          const sx = Math.round(v.x - camX);
          const sy = Math.round(v.y - camY);
          const fade = 1 - p;
          if (v.kind === "hammer_swing" || v.kind === "boss_slash") {
            const fx = (v.fromX ?? v.x) - camX;
            const fy = (v.fromY ?? v.y) - camY;
            const ang = Math.atan2(sy - fy, sx - fx);
            ctx.save();
            ctx.translate(fx, fy - 2);
            ctx.rotate(ang);
            ctx.globalAlpha = fade * 0.92;
            const boss = v.kind === "boss_slash";
            ctx.strokeStyle = boss ? "#ff4238" : "#ffcf48";
            ctx.lineWidth = (boss ? 7 : 5) * fade + 1;
            ctx.beginPath();
            ctx.arc(4, 0, boss ? 24 : 20, -1.05 + p * 0.3, 1.05 - p * 0.1);
            ctx.stroke();
            ctx.strokeStyle = "#fff8d6";
            ctx.lineWidth = 2 * fade;
            ctx.beginPath();
            ctx.arc(6, 0, boss ? 22 : 18, -0.85 + p * 0.25, 0.85);
            ctx.stroke();
            ctx.restore();
            ctx.globalAlpha = fade * 0.72;
            ctx.strokeStyle = boss ? "#ff8266" : "#ffe680";
            ctx.lineWidth = 1.6;
            ctx.beginPath(); ctx.arc(sx, sy, 6 + p * 16, 0, Math.PI * 2); ctx.stroke();
          } else if (v.kind === "sword_arc") {
            const fx = (v.fromX ?? v.x) - camX;
            const fy = (v.fromY ?? v.y) - camY;
            const ang = Math.atan2(sy - fy, sx - fx);
            const col = v.itemId?.startsWith("diamond") ? "#6ef2ff"
              : v.itemId?.startsWith("gold") ? "#ffe166"
              : v.itemId?.startsWith("platinum") ? "#e8f2ff" : "#fff5db";
            ctx.save();
            ctx.translate(fx, fy - 2);
            ctx.rotate(ang);
            ctx.globalAlpha = fade * 0.88;
            ctx.strokeStyle = col;
            ctx.lineWidth = 3.2 * fade + 0.6;
            ctx.beginPath(); ctx.arc(2, 0, 17, -0.95, 0.95); ctx.stroke();
            ctx.restore();
          } else if (v.kind === "venom_muzzle") {
            ctx.globalAlpha = fade * 0.85;
            ctx.fillStyle = "#8dff63";
            ctx.beginPath(); ctx.arc(sx, sy, 3 + p * 6, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = "#d992ff";
            ctx.fillRect(sx - 2, sy - 2, 4, 4);
          } else if (v.kind === "venom_splash") {
            ctx.globalAlpha = fade * 0.88;
            ctx.strokeStyle = "#69f54e";
            ctx.lineWidth = 1.8 * fade + 0.5;
            ctx.beginPath(); ctx.arc(sx, sy, 4 + p * 13, 0, Math.PI * 2); ctx.stroke();
            ctx.fillStyle = "#a8ff75";
            for (let i = 0; i < 8; i++) {
              const a = i * 0.785;
              const d = 3 + p * 14;
              ctx.fillRect(Math.round(sx + Math.cos(a) * d), Math.round(sy + Math.sin(a) * d), 2, 2);
            }
          } else if (v.kind === "hammer_impact") {
            const sc = v.scale || 1;
            ctx.globalAlpha = fade * 0.9;
            ctx.strokeStyle = v.boss ? "#ff5240" : "#ffd64a";
            ctx.lineWidth = 2.6 * fade + 0.6;
            ctx.beginPath(); ctx.arc(sx, sy, (5 + p * 22) * sc, 0, Math.PI * 2); ctx.stroke();
            ctx.fillStyle = "#fff8cf";
            const arm = 10 * sc * fade;
            ctx.fillRect(sx - arm, sy - 1, arm * 2, 2);
            ctx.fillRect(sx - 1, sy - arm, 2, arm * 2);
          } else if (v.kind === "boss_cap_shield") {
            ctx.globalAlpha = fade * 0.9;
            ctx.strokeStyle = "#ffe575";
            ctx.lineWidth = 2;
            ctx.beginPath();
            for (let i = 0; i < 6; i++) {
              const a = i * (Math.PI / 3) + p * 0.5;
              const r = 15 + p * 6;
              if (i === 0) ctx.moveTo(sx + Math.cos(a) * r, sy + Math.sin(a) * r);
              else ctx.lineTo(sx + Math.cos(a) * r, sy + Math.sin(a) * r);
            }
            ctx.closePath(); ctx.stroke();
          } else if (v.kind === "vault_seal") {
            ctx.globalAlpha = fade * 0.92;
            ctx.strokeStyle = v.boss ? "#ff3b30" : "#ffd452";
            ctx.lineWidth = 3 * fade + 1;
            ctx.beginPath(); ctx.arc(sx, sy, 6 + p * (v.boss ? 34 : 26), 0, Math.PI * 2); ctx.stroke();
            ctx.strokeStyle = "#ff5c52";
            ctx.lineWidth = 1.6;
            ctx.beginPath(); ctx.arc(sx, sy, 3 + p * 18, 0, Math.PI * 2); ctx.stroke();
          } else if (v.kind === "boss_defeat") {
            const sc = v.scale || 1;
            for (let ring = 0; ring < 3; ring++) {
              const rp = Math.max(0, Math.min(1, p * 1.15 - ring * 0.14));
              ctx.globalAlpha = (1 - rp) * 0.85;
              ctx.strokeStyle = ring === 1 ? "#ff4f3d" : "#ffe675";
              ctx.lineWidth = (3 - ring * 0.7) * (1 - rp) + 0.5;
              ctx.beginPath(); ctx.arc(sx, sy, (8 + rp * 48) * sc, 0, Math.PI * 2); ctx.stroke();
            }
            ctx.globalAlpha = fade;
            ctx.fillStyle = "#fff3b8";
            for (let i = 0; i < 12; i++) {
              const a = i * 0.523 + p * 1.2;
              const d = (6 + p * 38) * sc;
              ctx.fillRect(Math.round(sx + Math.cos(a) * d), Math.round(sy + Math.sin(a) * d), 2, 2);
            }
          } else if (v.kind === "camel_hearts") {
            ctx.globalAlpha = fade;
            ctx.fillStyle = "#62f58a";
            for (let i = 0; i < 4; i++) {
              const ox = Math.sin(i * 2.2 + p * 4) * 7;
              ctx.fillRect(Math.round(sx + ox), Math.round(sy - p * 16 - i * 3), 2, 2);
            }
            ctx.fillStyle = "#ffe985";
            ctx.fillRect(sx - 1, Math.round(sy - p * 14 - 4), 2, 2);
          } else if (v.kind === "sand_puff") {
            const sc = v.scale || 1;
            ctx.globalAlpha = fade * 0.65;
            ctx.fillStyle = "#f2cc72";
            for (let i = 0; i < 6; i++) {
              const a = i * 1.047;
              ctx.beginPath();
              ctx.arc(sx + Math.cos(a) * (4 + p * 12) * sc, sy + Math.sin(a) * (2 + p * 6) * sc, (2 + p * 2.5) * sc, 0, Math.PI * 2);
              ctx.fill();
            }
          } else if (v.kind === "cactus_drink") {
            ctx.globalAlpha = fade * 0.85;
            ctx.strokeStyle = "#70ff92";
            ctx.lineWidth = 2 * fade + 0.5;
            ctx.beginPath(); ctx.arc(sx, sy, 6 + p * 18, 0, Math.PI * 2); ctx.stroke();
          } else if (v.kind === "satiety_shield") {
            ctx.globalAlpha = fade * 0.88;
            ctx.strokeStyle = "#ffcb47";
            ctx.lineWidth = 2 * fade + 0.5;
            ctx.beginPath(); ctx.arc(sx, sy, 7 + p * 16, 0, Math.PI * 2); ctx.stroke();
          } else if (v.kind === "cactus_prick") {
            ctx.globalAlpha = fade * 0.9;
            ctx.strokeStyle = "#ff4e47";
            ctx.lineWidth = 1.5;
            for (let i = 0; i < 6; i++) {
              const a = i * 1.047;
              ctx.beginPath();
              ctx.moveTo(sx + Math.cos(a) * 3, sy + Math.sin(a) * 3);
              ctx.lineTo(sx + Math.cos(a) * (7 + p * 8), sy + Math.sin(a) * (7 + p * 8));
              ctx.stroke();
            }
          } else if (v.kind === "wall_impact") {
            ctx.globalAlpha = fade * 0.9;
            ctx.strokeStyle = v.boss ? "#ff8248" : "#ffe88c";
            ctx.lineWidth = 1.8 * fade + 0.4;
            ctx.beginPath(); ctx.arc(sx, sy, 3 + p * 11, 0, Math.PI * 2); ctx.stroke();
            ctx.fillStyle = "#fff8d4";
            for (let i = 0; i < 5; i++) {
              const a = i * 1.25 + 0.3;
              ctx.fillRect(Math.round(sx + Math.cos(a) * (2 + p * 10)), Math.round(sy + Math.sin(a) * (2 + p * 10)), 2, 2);
            }
          }
        }
        ctx.restore();
      }
    },
  });
})();
