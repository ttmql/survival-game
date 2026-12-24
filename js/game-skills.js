/* Equipped skills, unified skill clock/cooldowns, accessories, tool skills and portals. */
(function () {
  "use strict";

  const { CONFIG, TERRAIN } = Wilds;
  const { MINING_RANGE, MINING_RULES, SKILL_KEY_ROWS, FIXED_KEYS, skillKeyLabel } = Wilds._game;

  Object.defineProperties(Wilds.Game.prototype, {
    holyGunTime: {
      configurable: true,
      get() { return this.skillTime ?? 0; },
      set(value) { this.skillTime = value; },
    },
    holyGunCasts: {
      configurable: true,
      get() { return this.activeVolleyCasts; },
      set(value) { this.activeVolleyCasts = value; },
    },
  });

  Object.assign(Wilds.Game.prototype, {
    getEquippedSkills() {
      const skills = [];
      const seen = new Set();
      this.inventory.equipment.forEach((stack, index) => {
        const item = this.inventory.itemDefinition(stack?.itemId);
        if (!item?.skill || seen.has(item.id)) return;
        seen.add(item.id);
        skills.push({ area: "equipment", index, item, stack });
      });
      return skills;
    },

    fixedKeyAction(code) {
      if (code === "KeyF" && this.sessionMode === "creative") {
        return this.isCreative() ? "快速疾行" : "创造模式疾行";
      }
      return FIXED_KEYS[code];
    },

    updateSkillBindings() {
      const skills = this.getEquippedSkills();
      const bindings = new Map();
      const unassigned = [];
      for (const skill of skills) {
        const preferred = this.skillKeyPreferences?.get(skill.item.id);
        if (preferred && !this.fixedKeyAction(preferred) && !bindings.has(preferred)) {
          bindings.set(preferred, skill);
        } else {
          unassigned.push(skill);
        }
      }
      for (const skill of unassigned) {
        let code = "Digit" + (skill.index + 1);
        if (bindings.has(code)) {
          code = SKILL_KEY_ROWS[0].slice(1, 9).find(key => !bindings.has(key));
        }
        bindings.set(code, skill);
      }
      this.skillBindings = bindings;
    },

    toggleSkillKeyboard() {
      if (this.closeGamePanel("skillKeyboard")) return;
      this.openGamePanel("skillKeyboard");
      this.renderSkillKeyboard();
      document.getElementById("closeSkillKeyboard").focus();
    },

    renderSkillKeyboard() {
      this.skillKeyboardGrid.replaceChildren();
      for (const row of SKILL_KEY_ROWS) {
        const keys = document.createElement("div");
        keys.className = "skill-key-row";
        for (const code of row) {
          const key = document.createElement("div");
          key.className = "skill-key";
          key.dataset.code = code;
          const label = document.createElement("kbd");
          label.textContent = skillKeyLabel(code);
          key.appendChild(label);

          const action = this.fixedKeyAction(code);
          const skill = this.skillBindings.get(code);
          if (action) {
            key.classList.add("is-fixed");
            const caption = document.createElement("span");
            caption.textContent = action;
            key.appendChild(caption);
          } else {
            if (skill) {
              const icon = document.createElement("div");
              icon.className = "skill-key-icon";
              icon.draggable = true;
              icon.title = skill.item.name;
              icon.setAttribute("aria-label", skill.item.name);
              icon.innerHTML = Wilds.itemIcon(skill.item);
              icon.addEventListener("dragstart", event => {
                event.dataTransfer.setData("text/plain", code);
                event.dataTransfer.effectAllowed = "move";
              });
              key.appendChild(icon);
            }
            key.addEventListener("dragover", event => {
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
            });
            key.addEventListener("drop", event => {
              event.preventDefault();
              this.moveSkillBinding(event.dataTransfer.getData("text/plain"), code);
            });
          }
          keys.appendChild(key);
        }
        this.skillKeyboardGrid.appendChild(keys);
      }
    },

    moveSkillBinding(from, to) {
      const skill = this.skillBindings.get(from);
      if (!skill || from === to || this.fixedKeyAction(to) || !SKILL_KEY_ROWS.some(row => row.includes(to))) return;
      const other = this.skillBindings.get(to);
      for (const [itemId, code] of this.skillKeyPreferences) {
        if (code === to || (other && code === from)) this.skillKeyPreferences.delete(itemId);
      }
      this.audio?.cue?.("confirm");
      this.skillKeyPreferences.set(skill.item.id, to);
      if (other) this.skillKeyPreferences.set(other.item.id, from);
      this.renderInventory();
      this.renderSkillKeyboard();
    },

    passiveSlot(effect) {
      if (this.isCreative()) return null;
      return this.inventory?.accessories?.find(s => s && Wilds.ITEMS[s.itemId]?.passive === effect);
    },

    hasLantern() { return !!this.passiveSlot("light"); },

    reviveHoursLeft() {
      return this.reviveReady ? Math.max(0, this.reviveReady - this.clock.day * 24 - this.clock.hours) : 0;
    },

    syncAccessories() {
      if (!this.player || !this.inventory?.accessories) return;
      const necklace = this.passiveSlot("health");
      this.audio?.field?.accessories(this);
      this.player.maxHealth = CONFIG.HEALTH_MAX + (necklace ? Wilds.ITEMS[necklace.itemId].healthBonus : 0);
      this.player.health = Math.min(this.player.health, this.player.maxHealth);
      if (!this.passiveSlot("illusion") && this.playerDisguise) {
        this.playerDisguise = null;
        if (this.activeGamePanel?.() === "illusion") this.closeGamePanel?.("illusion");
      }
      this.player.infiniteOxygen = Boolean(this.passiveSlot("oxygen"));
      if (this.player.infiniteOxygen) this.player.oxygen = this.player.maxOxygen;
      this.refreshAccessoryStatus();
    },

    refreshAccessoryStatus() {
      if (!this.accessoryStatus) return;
      const hours = this.reviveHoursLeft();
      const message = hours > 0 ? "复活甲冷却 · " + Math.ceil(hours * 60) + " 游戏分钟" : "仅佩戴时生效 · 同款限一件";
      if (this.accessoryStatus.textContent !== message) this.accessoryStatus.textContent = message;
    },

    wearAccessory(stack, amount) {
      const slots = this.inventory.accessories, index = slots.indexOf(stack);
      const life = stack.durability ?? Wilds.ITEMS[stack.itemId].maxDurability;
      stack.durability = Math.max(0, life - amount);
      if (stack.durability < 1e-7) {
        this.audio?.cue?.("broken");
        slots[index] = null;
        this.syncAccessories();
      }
      if (this.backpackOpen && Math.ceil(life) !== Math.ceil(stack.durability)) {
        this.renderInventorySlot(this.inventoryButtons.accessories[index], "accessories", index);
      }
    },

    updateAccessories(dt, sleep = false) {
      if (!this.inventory?.accessories || this.isCreative()) return;
      for (const stack of this.inventory.accessories) {
        if (!stack) continue;
        const effect = Wilds.ITEMS[stack.itemId].passive;
        if (effect === "health" || effect === "illusion" || effect === "oxygen" || (effect === "light" && !sleep)) this.wearAccessory(stack, dt);
      }
      if (this.backpackOpen) this.refreshAccessoryStatus();
    },

    castGoldSlash(gear) {
      if (this.player.portalFrozen) return false;
      const weaponCheck = this.canUseWeaponAction?.("goldSlash");
      if (weaponCheck && !weaponCheck.ok) {
        this.notifyWeaponBlocked?.(weaponCheck);
        return false;
      }
      if (this.skillCooldownRemaining(gear.stack) > 0) return false;
      const { tileX, tileY, facing } = this.player;
      const [dx, dy] = ({ up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] })[facing];
      const size = CONFIG.TILE_SIZE;
      const targets = this.mobs.filter(m => {
        if (m.dying || m.portalFrozen) return false;
        const x = Math.floor(m.x / size) - tileX, y = Math.floor(m.y / size) - tileY;
        const forward = x * dx + y * dy;
        return forward >= 1 && forward <= 5 && Math.abs(x * dy - y * dx) <= 1;
      });
      this.world.goldSlash = { x: (tileX + 0.5) * size, y: (tileY + 0.5) * size, dx, dy, start: this.elapsed };
      this.audio?.cue?.("slash");
      this.useEquippedSkill(gear, 8, 5);
      for (const mob of targets) this.damageMob(mob, 50);
      return true;
    },

    useMiningSkill(gear) {
      if (this.player.portalFrozen || !this.pointerInside) return false;
      const weaponCheck = this.canUseWeaponAction?.(gear.item.skill === "waterJet" ? "waterJet" : "harvest");
      if (weaponCheck && !weaponCheck.ok) {
        this.notifyWeaponBlocked?.(weaponCheck);
        return false;
      }
      if (this.skillCooldownRemaining(gear.stack) > 0) return false;
      const point = this.getPointerWorldPosition(this.pointerClientX, this.pointerClientY);
      if (!point) return;
      if (gear.item.skill === "waterJet") {
        if (this.sprayWater(point)) this.useEquippedSkill(gear, 3);
        return;
      }
      const S = CONFIG.TILE_SIZE, cx = Math.floor(point.x / S), cy = Math.floor(point.y / S);
      if (!this.withinRange(cx, cy, MINING_RANGE)) return;
      const type = gear.item.toolType, radius = type === "shovel" ? 2 : 1;
      let worked = false;
      for (let tx = cx - radius; tx <= cx + radius; tx++) for (let ty = cy - radius; ty <= cy + radius; ty++) {
        if (type === "hoe") {
          const key = this.tileKey(tx, ty);
          if (!this.withinRange(tx, ty, MINING_RANGE) || this.world.entranceAt?.(tx, ty) ||
              this.world.terrainAt(tx, ty) !== TERRAIN.GRASS ||
              this.world.featureAt(tx, ty) !== Wilds.FEATURE.NONE ||
              this.objectsAt(tx, ty).length || this.farm.has(key)) continue;
          this.farm.set(key, { tx, ty, soil: true, wet: false, dryAge: 0 });
        } else {
          const t = this.miningTargetAt(tx, ty, undefined, gear.item);
          if (!t || MINING_RULES[t.kind]?.tool !== type) continue;
          this.finishMining(t, true);
        }
        worked = true;
      }
      if (worked) {
        this.audio?.cue?.("gold_" + type, { tx: cx, ty: cy });
        this.useEquippedSkill(gear, 10, 5);
      }
    },

    sprayWater(point) {
      const { x, y } = this.player, S = CONFIG.TILE_SIZE;
      const distance = Math.hypot(point.x - x, point.y - y);
      if (!distance) return false;
      const dx = (point.x - x) / distance, dy = (point.y - y) / distance;
      const cells = new Set();
      let length = 0;
      // Sweep a transverse slice one logical pixel at a time, stopping at walls.
      for (let i = 0; i <= 12 * S; i++) {
        const slice = [];
        for (let j = -4; j <= 4; j++) {
          const offset = j * S / 24;
          const tx = Math.floor((x + i * dx - offset * dy) / S), ty = Math.floor((y + i * dy + offset * dx) / S);
          const k = this.tileKey(tx, ty);
          if (!cells.has(k)) slice.push({ tx, ty, k });
        }
        if (slice.some(t => this.isGroundBlockedForCreature(t.tx, t.ty))) break;
        length = i;
        for (const { tx, ty, k } of slice) {
          if (cells.has(k)) continue;
          cells.add(k);
          if (this.world.quench?.(tx, ty)) {
            this.audio?.cue?.("steam", { tx, ty });
            this.mapTerrainVersion = (this.mapTerrainVersion || 0) + 1;
          }
          const plot = this.farm.get(k);
          if (plot?.soil && !plot.wet) { plot.wet = true; this.farm.set(k, plot); }
        }
      }
      for (const mob of this.mobs) {
        if (mob.dying || mob.portalFrozen || !cells.has(this.tileKey(Math.floor(mob.x / S), Math.floor(mob.y / S)))) continue;
        this.audio?.cue?.("splash", mob);
        mob.summonerIgnite = null;
        if (mob.type === "enderman") {
          mob.health = 1;
          mob.waterDeathRemaining ??= 1.5;
          mob.waterDeathSource = "water";
        } else this.damageMob(mob, 10);
      }
      this.waterJet = { x, y, endX: x + dx * length, endY: y + dy * length, life: 0.32 };
      this.lastRangedShotAt = performance.now();
      this.audio?.cue?.("jet");
      return true;
    },

    portalPlan(worldX, worldY, fromMap = false) {
      const tx = Math.floor(worldX / CONFIG.TILE_SIZE), ty = Math.floor(worldY / CONFIG.TILE_SIZE);
      const x = (tx + 0.5) * CONFIG.TILE_SIZE, y = (ty + 0.5) * CONFIG.TILE_SIZE;
      const tiles = [];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) tiles.push({ tx: tx + dx, ty: ty + dy });
      const camera = this.getCameraCenter
        ? this.getCameraCenter()
        : { x: this.player.x + (this.player.cameraOffset?.x || 0), y: this.player.y + (this.player.cameraOffset?.y || 0) };
      const cameraX = camera.x, cameraY = camera.y;
      const visible = Number.isFinite(worldX) && Number.isFinite(worldY) && Math.abs(x - cameraX) <= CONFIG.VIEW_WIDTH / 2 && Math.abs(y - cameraY) <= CONFIG.VIEW_HEIGHT / 2;
      const isTileExplored = this.explored?.hasTile
        ? this.explored.hasTile(tx, ty)
        : Boolean(this.explored?.has(this.tileKey ? this.tileKey(tx, ty) : `${tx},${ty}`));
      const worldAllowed = visible && (this.cameraLocked !== false || !this.explored || isTileExplored);
      const mapAllowed = Number.isFinite(worldX) && Number.isFinite(worldY) &&
        Math.hypot(x - this.player.x, y - this.player.y) <= CONFIG.MAP_PORTAL_RANGE * CONFIG.TILE_SIZE &&
        isTileExplored;
      const activeVault = this.getActiveSealedVault?.() || null;
      const inAllowedArea = !activeVault || Boolean(this.isInsideDesertVault?.(activeVault, tx, ty));
      return {
        tx, ty, x, y, tiles, origin: { x: this.player.x, y: this.player.y }, radius: CONFIG.TILE_SIZE * 1.5,
        blockedByVault: !inAllowedArea,
        valid: inAllowedArea && (fromMap ? mapAllowed : worldAllowed) && tiles.some(tile => !this.isGroundBlockedForCreature(tile.tx, tile.ty)),
      };
    },

    startPortal(fromMap = false, equipped = this.getEquippedSkills().find(skill => skill.item.skill === "portal")) {
      if (!equipped || this.isDead || this.paused || this.sleeping || this.player.portalFrozen ||
        (fromMap ? this.activeGamePanel() !== "map" : !this.canUseWorldInput() || !this.pointerInside)) return false;
      const weaponCheck = this.canUseWeaponAction?.("portal", { allowSameChannel: true });
      if (weaponCheck && !weaponCheck.ok) {
        this.notifyWeaponBlocked?.(weaponCheck);
        return false;
      }
      if (this.skillCooldownRemaining(equipped.stack) > 0) { this.showToast("传送法阵冷却中"); return false; }
      const point = fromMap ? this.mapPortalTarget : this.getPointerWorldPosition(this.pointerClientX, this.pointerClientY);
      if (!point) return false;
      const target = this.portalPlan(point.x, point.y, fromMap);
      if (!target.valid) {
        const activeVault = this.getActiveSealedVault?.();
        if (activeVault && !this.isInsideDesertVault?.(activeVault, target.tx, target.ty)) {
          this.showToast("密室封印中，无法选中密室外的位置");
        } else {
          this.showToast("此处无法生成虫洞");
        }
        return false;
      }
      if (fromMap) this.closeMap();
      const cast = {
        id: (this.portalSequence = (this.portalSequence || 0) + 1),
        age: 0,
        radius: target.radius,
        ends: [{ x: this.player.x, y: this.player.y }, { x: target.x, y: target.y }],
        selected: [],
        captured: false,
        swapped: false,
        released: false,
      };
      (this.portalEffects ||= []).push(cast);
      this.useEquippedSkill(equipped, 8);
      this.audio?.playPortalOpen?.();
      return true;
    },

    capturePortalUnits(cast) {
      if (cast.swapped) return;
      cast.captured = true;
      const selected = new Set(cast.selected.map(entry => entry.unit));
      // First-outline entrants share the cast's fixed exchange/release deadlines.
      for (const unit of [this.player, ...this.mobs]) {
        if (unit.health <= 0 || unit.dying || unit.portalFrozen || selected.has(unit)) continue;
        const distances = cast.ends.map(end => Math.hypot(unit.x - end.x, unit.y - end.y));
        const from = distances[0] <= distances[1] ? 0 : 1;
        if (distances[from] > cast.radius) continue;
        const origin = cast.ends[from];
        cast.selected.push({ unit, from, dx: unit.x - origin.x, dy: unit.y - origin.y, teleported: false, released: false });
        cast.released = false;
        unit.portalFrozen = true; unit.portalOwner = cast.id; unit.moving = false;
        if (unit === this.player) { this.cancelMining(); this.clearFoodPress(); }
        else unit.jump = null;
      }
    },

    portalGroundClear(unit, x, y) {
      return unit === this.player ? !this.groundAreaBlocked(x - 4, y + 1, x + 4, y + 8) :
        !this.groundAreaBlocked(x - 5, y - 5, x + 5, y + 6);
    },

    portalLanding(unit, desired, end, reserved) {
      const activeVault = this.getActiveSealedVault?.() || null;
      const vaultAllows = (x, y) => {
        if (!activeVault) return true;
        if (unit === this.player && typeof this.isPointAllowedBySealedVault === "function") {
          return this.isPointAllowedBySealedVault(x, y);
        }
        return Boolean(this.isInsideDesertVault?.(activeVault, Math.floor(x / CONFIG.TILE_SIZE), Math.floor(y / CONFIG.TILE_SIZE)));
      };
      const free = (x, y) => vaultAllows(x, y) && this.portalGroundClear(unit, x, y) &&
        !reserved.some(other => Math.hypot(other.x - x, other.y - y) < 10);
      // Preserve even very close original formations; only fixtures may displace an exact offset.
      if (vaultAllows(desired.x, desired.y) && this.portalGroundClear(unit, desired.x, desired.y)) return desired;
      const cx = Math.floor(end.x / CONFIG.TILE_SIZE), cy = Math.floor(end.y / CONFIG.TILE_SIZE);
      // The destination's nine cells and their immediate neighbours come first.
      // If construction changed during preparation, search further without walking through walls.
      for (let radius = 2; radius <= 16; radius++) {
        const candidates = [];
        for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
          if (radius > 2 && Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
          const x = (cx + dx + 0.5) * CONFIG.TILE_SIZE, y = (cy + dy + 0.5) * CONFIG.TILE_SIZE;
          candidates.push({ x, y, distance: Math.hypot(x - desired.x, y - desired.y) });
        }
        candidates.sort((a, b) => a.distance - b.distance);
        const candidate = candidates.find(p => free(p.x, p.y));
        if (candidate) return candidate;
      }
      return null;
    },

    swapPortalUnits(cast, entries = cast.selected.filter(entry => !entry.teleported)) {
      cast.swapped = true;
      this.audio?.playPortalSwap?.();
      for (const entry of entries) entry.teleported = true;
      const reserved = [];
      // Resolve both directions from the same snapshot before moving anybody.
      const moves = entries.filter(({ unit }) => unit.health > 0 && !unit.dying && unit.portalOwner === cast.id).map(entry => {
        const end = cast.ends[1 - entry.from];
        const landing = this.portalLanding(entry.unit, { x: end.x + entry.dx, y: end.y + entry.dy }, end, reserved);
        if (landing) reserved.push(landing);
        return { ...entry, landing };
      });
      for (const { unit, landing } of moves) {
        if (!landing) continue;
        const oldX = unit.x, oldY = unit.y;
        unit.x = landing.x; unit.y = landing.y;
        if (unit === this.player) {
          if (this.cameraLocked !== false) {
            const cameraX = oldX + (unit.cameraOffset?.x || 0) - unit.x;
            const cameraY = oldY + (unit.cameraOffset?.y || 0) - unit.y;
            const duration = Math.min(Wilds.PORTAL_TIMING.CAMERA_RETURN_MAX, Math.max(Wilds.PORTAL_TIMING.CAMERA_RETURN,
              Math.hypot(cameraX, cameraY) / CONFIG.VIEW_WIDTH * Wilds.PORTAL_TIMING.CAMERA_RETURN));
            unit.cameraOffset = { x: cameraX, y: cameraY, startX: cameraX, startY: cameraY, age: 0, duration, returning: true };
          } else {
            unit.cameraOffset = null;
          }
          this.lastPlayerSafe = { ...landing };
          this.lastStepPosition = { ...landing };
          unit.isDiving = unit.waterDepth === 2; unit.isWading = unit.waterDepth === 1;
          this.updateExplored();
        } else {
          unit.lastSafeX = unit.x; unit.lastSafeY = unit.y;
          const tx = Math.floor(unit.x / CONFIG.TILE_SIZE), ty = Math.floor(unit.y / CONFIG.TILE_SIZE);
          const water = this.world.terrainAt(tx, ty) === TERRAIN.OCEAN;
          const deep = water && (this.world.waterDepthAt?.(tx, ty) ?? 2) === 2 && !this.hasWaterSupport(tx, ty);
          const amphibious = Boolean(unit.amphibious || unit.type === "turtle");
          unit.deepWaterEscape = !unit.aquatic && deep;
          unit.portalLandEscape = !amphibious && Boolean(unit.aquatic && !deep);
          unit.beached = !amphibious && Boolean(unit.aquatic && !water);
          if (unit.beached) { unit.moving = false; unit.aggro = false; }
        }
      }
    },

    releasePortalUnits(cast, entries = cast.selected) {
      for (const entry of entries) {
        const { unit } = entry;
        entry.released = true;
        if (unit.portalOwner !== cast.id) continue;
        unit.portalFrozen = false; unit.portalOwner = null;
        // Arrival hazards begin only after the invulnerable outline has ended.
        if (unit !== this.player && !unit.dying && unit.health > 0) this.updateMobOxygen(unit, 0);
      }
      cast.released = cast.age >= Wilds.PORTAL_TIMING.RELEASE && cast.selected.every(entry => entry.released);
    },

    capturePortalEntrants() {
      for (const cast of this.portalEffects || []) {
        if (cast.age >= Wilds.PORTAL_TIMING.PREPARE && cast.age < Wilds.PORTAL_TIMING.EXCHANGE) this.capturePortalUnits(cast);
      }
    },

    updatePortalEffects(dt) {
      for (const cast of this.portalEffects || []) {
        cast.age += dt;
        if (!cast.captured && cast.age >= Wilds.PORTAL_TIMING.PREPARE - 1e-9) this.capturePortalUnits(cast);
        else if (cast.age >= Wilds.PORTAL_TIMING.PREPARE && cast.age < Wilds.PORTAL_TIMING.EXCHANGE) this.capturePortalUnits(cast);
        if (!cast.swapped && cast.age >= Wilds.PORTAL_TIMING.EXCHANGE - 1e-9) this.swapPortalUnits(cast);
        if (!cast.released && cast.age >= Wilds.PORTAL_TIMING.RELEASE - 1e-9) this.releasePortalUnits(cast);
      }
      this.portalEffects = (this.portalEffects || []).filter(cast => cast.age < Wilds.PORTAL_TIMING.END - 1e-9);
    },

    updatePortalCamera(dt) {
      const offset = this.player.cameraOffset;
      if (!offset?.returning) return;
      offset.age += dt;
      const t = Math.min(1, offset.age / (offset.duration || Wilds.PORTAL_TIMING.CAMERA_RETURN));
      const factor = 1 - t * t * (3 - 2 * t);
      offset.x = offset.startX * factor; offset.y = offset.startY * factor;
      if (t >= 1) this.player.cameraOffset = null;
    },

    clearPortalEffects() {
      for (const cast of this.portalEffects || []) this.releasePortalUnits(cast);
      this.portalEffects = [];
      if (this.player) { this.player.portalFrozen = false; this.player.portalOwner = null; this.player.cameraOffset = null; }
    },

    /* ---------------- Unified skill clock & cooldowns ---------------- */

    skillCooldownRemaining(stack, time = this.skillTime ?? 0) {
      if (!stack || this.isCreative()) return 0;
      const shared = this.skillReadyAtByItem?.get(stack.itemId);
      const deadline = shared && this.inventory.equipment.includes(stack)
        ? Math.max(shared, stack.skillReadyAt || 0) : stack.skillReadyAt || 0;
      return Math.max(0, deadline - time);
    },

    useEquippedSkill(equipped, cooldown, cost = 1) {
      this.cancelMining();
      if (this.isCreative()) return;
      if (cooldown !== null) this.startSkillCooldown(equipped.item.id, cooldown);
      this.consumeToolDurability({ area: equipped.area, index: equipped.index, itemId: equipped.item.id }, cost);
    },

    startSkillCooldown(itemId, cooldown) {
      const readyAt = (this.skillTime ?? 0) + cooldown;
      (this.skillReadyAtByItem ||= new Map()).set(itemId, readyAt);
      for (const stack of this.inventory.equipment) {
        if (stack?.itemId === itemId) stack.skillReadyAt = readyAt;
      }
    },

    setSkillCooldown(itemId, cooldown) {
      this.startSkillCooldown(itemId, cooldown);
    },

    startHolyGun(equipped = this.getEquippedSkills().find(skill => skill.item.skill === "culling")) {
      if (!equipped || this.player.portalFrozen || !this.canUseWorldInput()) return false;
      const weaponCheck = this.canUseWeaponAction?.("culling", { allowSameChannel: true });
      if (weaponCheck && !weaponCheck.ok) {
        this.notifyWeaponBlocked?.(weaponCheck);
        return false;
      }
      if (this.skillCooldownRemaining(equipped.stack) > 0) { this.showToast("圣枪洗礼冷却中"); return false; }
      if (!this.pointerInside) { this.showToast("将鼠标移到游戏画面内瞄准"); return false; }
      (this.activeVolleyCasts ||= []).push({ age: 0, index: 0, times: this.cullingTimes() });
      this.useEquippedSkill(equipped, 20);
      this.updateSkills(0);
      return true;
    },

    updateSkills(dt) {
      const previousTime = this.skillTime ?? 0;
      this.skillTime = previousTime + dt;
      if (dt) {
        let changed = false;
        for (const stack of this.inventory.equipment) {
          if (!stack) continue;
          const before = this.skillCooldownRemaining(stack, previousTime);
          const after = this.skillCooldownRemaining(stack);
          if (before > 0 && !after) this.audio?.cue?.("ready");
          if (Math.ceil(before) !== Math.ceil(after)) changed = true;
        }
        if (changed) this.renderInventory();
      }
      if (!this.activeVolleyCasts?.length) return;
      if (this.player?.stunRemaining > 0) {
        this.interruptPlayerSkills?.("stun");
        return;
      }
      const target = this.getPointerWorldPosition(this.pointerClientX, this.pointerClientY);
      for (const cast of this.activeVolleyCasts) {
        cast.age += dt;
        if (!target) continue;
        while (cast.index < cast.times.length && cast.times[cast.index] <= cast.age + 1e-9) {
          cast.index++;
          this.fireCullingShot("player", this.player, target);
        }
      }
      this.activeVolleyCasts = this.activeVolleyCasts.filter(cast => cast.index < cast.times.length);
    },

    holyGunRemaining(stack, time = this.skillTime ?? 0) {
      return this.skillCooldownRemaining(stack, time);
    },

    updateHolyGun(dt) {
      this.updateSkills(dt);
    },
  });
})();
