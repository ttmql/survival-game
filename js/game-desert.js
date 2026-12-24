/* Desert biome hazards, sandstorm wind physics, desert creatures, camel mounts,
 * desert altar/totem, sealed desert vaults, Desert Lord boss fight & Charge Hammer. */
(function () {
  "use strict";

  const { CONFIG, FEATURE, TERRAIN } = Wilds;
  const { MOB_TYPES } = Wilds._game;
  const S = CONFIG.TILE_SIZE;

  const SANDSTORM_WIND_RAIN = 10;
  const SANDSTORM_WIND_STORM = 14;
  const CACTUS_DAMAGE = 5;
  const CACTUS_COOLDOWN_MS = 800;
  const CACTUS_AVOID_MS = 1800;
  const ACUPRESSURE_DPS = 10;
  const CAMEL_HEAL_AMOUNT = 80;
  const OSTRICH_HEAL_AMOUNT = 40;
  const DOG_HEAL_AMOUNT = 40;
  const MANTA_HEAL_AMOUNT = 60;
  const MOUNT_SPEED_FACTORS = Object.freeze({ camel: 1.5, ostrich: 2.1, cow: 1.15, manta_ray: 2.2 });
  const CREEPER_FUSE_SECONDS = 0.55;
  const CREEPER_EXPLOSION_TILES = 3;
  const BOSS_MAX_DAMAGE_PER_SEC = 60;
  const BOSS_MELEE_DAMAGE = 35;
  const BOSS_CHARGE_DAMAGE = 20;
  const BOSS_CHARGE_COOLDOWN = 10;
  const BOSS_CHARGE_SPEED = 235;
  const BOSS_CHARGE_DURATION = 0.55;
  const BOSS_STUN_SECONDS = 1.5;
  const HAMMER_CHARGE_DAMAGE = 20;
  const HAMMER_CHARGE_STUN = 2;
  const HAMMER_CHARGE_SPEED = 290;
  const HAMMER_CHARGE_DURATION = 0.38;
  const HAMMER_CHARGE_COOLDOWN = 6;
  const HAMMER_CHARGE_HIT_RADIUS = S * 1.1;

  Object.assign(Wilds.Game.prototype, {
    isSandstormAt(x = this.player?.x, y = this.player?.y) {
      if (!this.world || this.world.depth || !Number.isFinite(x) || !Number.isFinite(y)) return false;
      const weather = this.weatherAt?.();
      if (weather !== "rain" && weather !== "storm") return false;
      const tx = Math.floor(x / S);
      const ty = Math.floor(y / S);
      if (this.world.terrainAt(tx, ty) !== TERRAIN.DESERT) return false;
      if (this.closedRoomAtPosition?.(x, y)) return false;
      return true;
    },

    sandstormWindVector() {
      const weather = this.weatherAt?.();
      if (this.world?.depth || (weather !== "rain" && weather !== "storm")) {
        return { x: 0, y: 0, angle: 0, speed: 0 };
      }
      const day = this.clock?.day || 1;
      const seed = ((this.weatherSeed || 0) ^ 0x4b1e39d2) >>> 0;
      const angle = Wilds.World.hash2(day, 31, seed) * Math.PI * 2;
      const speed = weather === "storm" ? SANDSTORM_WIND_STORM : SANDSTORM_WIND_RAIN;
      return {
        x: Math.cos(angle) * speed,
        y: Math.sin(angle) * speed,
        angle,
        speed,
      };
    },

    applyWindDisplacement(mob, dx, dy) {
      if (!mob || (!dx && !dy)) return false;
      let moved = false;
      if (dx && this.mobCanOccupy(mob.x + dx, mob.y, mob) && !this.stepBlockedByMobCollision?.(mob.x + dx, mob.y, mob)) {
        mob.x += dx;
        mob.lastSafeX = mob.x;
        moved = true;
      }
      if (dy && this.mobCanOccupy(mob.x, mob.y + dy, mob) && !this.stepBlockedByMobCollision?.(mob.x, mob.y + dy, mob)) {
        mob.y += dy;
        mob.lastSafeY = mob.y;
        moved = true;
      }
      return moved;
    },

    mountSpeedFor(mob) {
      return mob ? (MOUNT_SPEED_FACTORS[mob.type] ?? 1.5) : 1;
    },

    getMountedMob() {
      if (!this.mountedCamelId) {
        if (this.player) {
          this.player.mountSpeedFactor = 1;
          this.player.mountWaterBreathing = false;
        }
        return null;
      }
      const mount = this.mobs?.find(m => m.id === this.mountedCamelId && !m.dying && m.health > 0 && m.tamed && m.saddled);
      if (!mount) {
        this.mountedCamelId = null;
        if (this.player) {
          this.player.mountSpeedFactor = 1;
          this.player.mountWaterBreathing = false;
        }
        return null;
      }
      return mount;
    },

    syncMountDirection(mount) {
      if (!mount || !this.player) return;
      const facing = this.player.facing || "right";
      mount.facing = facing;
      if (facing === "right") { mount.dirX = 1; mount.dirY = 0; }
      else if (facing === "left") { mount.dirX = -1; mount.dirY = 0; }
      else if (facing === "up") { mount.dirX = 0; mount.dirY = -1; }
      else if (facing === "down") { mount.dirX = 0; mount.dirY = 1; }
    },

    getMountedCamel() {
      return this.getMountedMob();
    },

    isDeepWaterBlockedForMount(tx, ty) {
      if (!this.world || this.world.terrainAt(tx, ty) !== TERRAIN.OCEAN) return false;
      return (this.world.waterDepthAt?.(tx, ty) ?? 2) === 2 && !this.hasWaterSupport?.(tx, ty);
    },

    isLandBlockedForWaterMount(tx, ty) {
      return !this.world || this.world.terrainAt(tx, ty) !== TERRAIN.OCEAN || Boolean(this.hasWaterSupport?.(tx, ty));
    },

    areaTouchesDeepWaterForMount(left, top, right, bottom) {
      const mount = this.getMountedMob?.();
      const waterMount = mount?.type === "manta_ray";
      const leftTile = Math.floor(left / S);
      const rightTile = Math.floor(right / S);
      const bottomTile = Math.floor(bottom / S);
      for (let ty = Math.floor(top / S); ty <= bottomTile; ty += 1) {
        for (let tx = leftTile; tx <= rightTile; tx += 1) {
          if (waterMount ? this.isLandBlockedForWaterMount(tx, ty) : this.isDeepWaterBlockedForMount(tx, ty)) return true;
        }
      }
      return false;
    },

    consumeHeldStack(held) {
      if (!held?.stack) return;
      held.stack.count -= 1;
      if (held.stack.count <= 0) {
        this.inventory.removeSlot(held.area, held.index);
        if (this.selectedSlot?.area === held.area && this.selectedSlot?.index === held.index) {
          this.selectedSlot = null;
        }
      }
    },

    spawnDesertVfx(kind, x, y, extra = {}) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      const durations = {
        hammer_swing: 0.28,
        sword_arc: 0.22,
        venom_muzzle: 0.18,
        venom_splash: 0.36,
        hammer_impact: 0.34,
        boss_slash: 0.30,
        boss_cap_shield: 0.34,
        vault_seal: 0.55,
        boss_defeat: 0.72,
        camel_hearts: 0.65,
        sand_puff: 0.36,
        cactus_drink: 0.52,
        satiety_shield: 0.58,
        cactus_prick: 0.28,
        wall_impact: 0.24,
      };
      (this.desertVfx ||= []).push({
        kind,
        x,
        y,
        age: 0,
        duration: extra.duration ?? durations[kind] ?? 0.32,
        ...extra,
      });
      if (this.desertVfx.length > 64) {
        this.desertVfx.splice(0, this.desertVfx.length - 64);
      }
    },

    getActiveSealedVault() {
      if (this.world?.depth || !this.desertVaults?.size || !this.player || this.isDead) return null;
      for (const vault of this.desertVaults.values()) {
        if (vault.state !== "active") continue;
        if (vault.trappedPlayer || this.isInsideDesertVault(vault, this.player.tileX, this.player.tileY)) {
          return vault;
        }
      }
      return null;
    },

    isTileInSealedVault(tx, ty) {
      const vault = this.getActiveSealedVault();
      return !vault || this.isInsideDesertVault(vault, tx, ty);
    },

    isPointAllowedBySealedVault(worldX, worldY) {
      const vault = this.getActiveSealedVault();
      if (!vault) return true;
      const tx = Math.floor(worldX / S);
      const ty = Math.floor(worldY / S);
      if (!this.isInsideDesertVault(vault, tx, ty)) return false;
      const minX = (vault.tx + 1) * S;
      const minY = (vault.ty + 1) * S;
      const maxX = (vault.tx + vault.w - 1) * S;
      const maxY = (vault.ty + vault.h - 1) * S;
      return (worldX - 4) >= minX && (worldX + 4) <= maxX && (worldY + 1) >= minY && (worldY + 8) <= maxY;
    },

    clampPlayerToSealedVault() {
      const vault = this.getActiveSealedVault();
      if (!vault || !this.player || this.isDead) return;
      const minX = (vault.tx + 1) * S + 4.5;
      const maxX = (vault.tx + vault.w - 1) * S - 4.5;
      const minY = (vault.ty + 1) * S + 0.5;
      const maxY = (vault.ty + vault.h - 1) * S - 8.5;
      if (this.player.x < minX) this.player.x = minX;
      if (this.player.x > maxX) this.player.x = maxX;
      if (this.player.y < minY) this.player.y = minY;
      if (this.player.y > maxY) this.player.y = maxY;
    },

    vaultBlocksRayPoint(worldX, worldY) {
      if (!this.desertVaults?.size || this.world?.depth) return false;
      const sealed = this.getActiveSealedVault();
      if (sealed && !this.isPointAllowedBySealedVault(worldX, worldY)) return true;
      const tx = Math.floor(worldX / S);
      const ty = Math.floor(worldY / S);
      for (const vault of this.desertVaults.values()) {
        if (!vault || vault.state === "cleared") continue;
        const onOuterX = tx === vault.tx || tx === vault.tx + vault.w - 1;
        const onOuterY = ty === vault.ty || ty === vault.ty + vault.h - 1;
        const inBox = tx >= vault.tx && tx < vault.tx + vault.w && ty >= vault.ty && ty < vault.ty + vault.h;
        if (inBox && (onOuterX || onOuterY)) {
          if (tx === vault.doorTx && ty === vault.doorTy) {
            const door = this.findVaultDoor(vault);
            if (!door || door.locked || !door.open) return true;
          } else {
            return true;
          }
        }
      }
      return false;
    },

    feedCamel(mob, held) {
      if (!mob || (mob.type !== "camel" && mob.type !== "ostrich") || mob.dying) return false;
      if (!held || held.item?.id !== "cactus_juice") return false;
      const sealedVault = this.getActiveSealedVault();
      if (sealedVault && !this.isInsideDesertVault(sealedVault, Math.floor(mob.x / S), Math.floor(mob.y / S))) {
        this.showToast("密室封印中，无法隔墙与外部生物互动");
        return true;
      }
      const label = MOB_TYPES[mob.type]?.name || "坐骑";
      if (mob.tamed && mob.health >= mob.maxHealth) {
        this.showToast(`${label}体力充沛，无需回血`);
        return true;
      }
      if (!this.isCreative?.()) {
        this.consumeHeldStack(held);
        if (!this.inventory.addItem("glass_bottle", 1)) {
          this.spawnDrop("glass_bottle", 1, this.player.tileX, this.player.tileY);
        }
      }
      if (!mob.tamed) {
        mob.tamed = true;
        mob.staying = false;
        mob.aggro = false;
        mob.provoked = false;
        mob.fleeUntil = 0;
        mob.health = mob.maxHealth;
        this.audio?.cue?.("camelTame", mob);
        this.spawnDesertVfx("camel_hearts", mob.x, mob.y - 10);
        this.showToast(`成功驯服${label}！它会跟随你移动，点击可切换原地待命`);
      } else {
        const heal = mob.type === "ostrich" ? OSTRICH_HEAL_AMOUNT : CAMEL_HEAL_AMOUNT;
        mob.health = Math.min(mob.maxHealth, mob.health + heal);
        this.audio?.cue?.("camelTame", mob);
        this.spawnDesertVfx("camel_hearts", mob.x, mob.y - 10);
        this.showToast(`喂食仙人掌液，${label}生命恢复至 ${Math.ceil(mob.health)} / ${mob.maxHealth}`);
      }
      this.renderInventory?.();
      this.syncHeldStats?.();
      this.hideItemDetails?.();
      return true;
    },

    feedMantaRay(mob, held) {
      if (!mob || mob.type !== "manta_ray" || mob.dying) return false;
      if (!held || held.item?.id !== "raw_fish") return false;
      const sealedVault = this.getActiveSealedVault();
      if (sealedVault && !this.isInsideDesertVault(sealedVault, Math.floor(mob.x / S), Math.floor(mob.y / S))) {
        this.showToast("密室封印中，无法隔墙与外部生物互动");
        return true;
      }
      if (mob.tamed && mob.health >= mob.maxHealth) {
        this.showToast("魔鬼鱼体力充沛，无需回血");
        return true;
      }
      if (!this.isCreative?.()) this.consumeHeldStack(held);
      if (!mob.tamed) {
        mob.tamed = true;
        mob.staying = false;
        mob.aggro = false;
        mob.provoked = false;
        mob.fleeUntil = 0;
        mob.health = mob.maxHealth;
        this.audio?.cue?.("camelTame", mob);
        this.spawnDesertVfx("camel_hearts", mob.x, mob.y - 10);
        this.showToast("成功驯服魔鬼鱼！装上【坐骑鞍】即可在水中高速骑乘（无法上岸）");
      } else {
        mob.health = Math.min(mob.maxHealth, mob.health + MANTA_HEAL_AMOUNT);
        this.audio?.cue?.("camelTame", mob);
        this.spawnDesertVfx("camel_hearts", mob.x, mob.y - 10);
        this.showToast(`喂食生鱼，魔鬼鱼生命恢复至 ${Math.ceil(mob.health)} / ${mob.maxHealth}`);
      }
      this.renderInventory?.();
      this.syncHeldStats?.();
      this.hideItemDetails?.();
      return true;
    },

    saddleCamel(mob, held) {
      if (!mob || (mob.type !== "camel" && mob.type !== "ostrich" && mob.type !== "cow" && mob.type !== "manta_ray") || mob.dying) return false;
      const sealedVault = this.getActiveSealedVault();
      if (sealedVault && !this.isInsideDesertVault(sealedVault, Math.floor(mob.x / S), Math.floor(mob.y / S))) {
        this.showToast("密室封印中，无法隔墙与外部生物互动");
        return true;
      }
      const label = MOB_TYPES[mob.type]?.name || "坐骑";
      if (mob.type === "cow") {
        if (mob.tamed && mob.saddled) {
          this.showToast("这头牛已经装好坐骑鞍了（右键即可骑乘）");
          return true;
        }
        if (!this.isCreative?.()) this.consumeHeldStack(held);
        mob.tamed = true;
        mob.saddled = true;
        mob.staying = true;
        mob.aggro = false;
        mob.provoked = false;
        mob.fleeUntil = 0;
        this.audio?.cue?.("saddleEquip", mob);
        this.spawnDesertVfx("camel_hearts", mob.x, mob.y - 10);
        this.showToast("已驯服牛并装上坐骑鞍！它会在原地待命，右键骑乘；装上【犁耙】可自动耕地");
        this.renderInventory?.();
        this.syncHeldStats?.();
        this.hideItemDetails?.();
        return true;
      }
      if (!mob.tamed) {
        this.showToast(mob.type === "manta_ray" ? "请先用【生鱼】驯服这只魔鬼鱼" : `请先用【仙人掌液】驯服这只${label}`);
        return true;
      }
      if (mob.saddled) {
        this.showToast(`这只${label}已经装好坐骑鞍了（右键即可骑乘）`);
        return true;
      }
      if (!this.isCreative?.()) {
        this.consumeHeldStack(held);
      }
      mob.saddled = true;
      this.audio?.cue?.("saddleEquip", mob);
      this.spawnDesertVfx("sand_puff", mob.x, mob.y);
      this.showToast(
        mob.type === "manta_ray"
          ? `已装备坐骑鞍！右键魔鬼鱼入水骑乘（${this.mountSpeedFor(mob)}倍移速，无法上岸），再次右键下马`
          : `已装备坐骑鞍！右键${label}骑乘（${this.mountSpeedFor(mob)}倍移速），再次右键下马`
      );
      this.renderInventory?.();
      this.syncHeldStats?.();
      this.hideItemDetails?.();
      return true;
    },

    mountAnimal(mob) {
      if (!mob || (mob.type !== "camel" && mob.type !== "ostrich" && mob.type !== "cow" && mob.type !== "manta_ray") || !mob.tamed || !mob.saddled || mob.dying) return false;
      if (this.player?.portalFrozen || this.isDead) return false;
      const sealedVault = this.getActiveSealedVault();
      if (sealedVault && !this.isInsideDesertVault(sealedVault, Math.floor(mob.x / S), Math.floor(mob.y / S))) {
        this.showToast("密室封印中，无法隔墙与外部生物互动");
        return false;
      }
      const label = MOB_TYPES[mob.type]?.name || "坐骑";
      const startTx = Math.floor(mob.x / S);
      const startTy = Math.floor(mob.y / S);
      if (mob.type === "manta_ray") {
        if (this.isLandBlockedForWaterMount(startTx, startTy)) {
          this.showToast("魔鬼鱼无法在陆地上骑乘");
          return false;
        }
        this.player.x = mob.x;
        this.player.y = mob.y;
        this.lastPlayerSafe = { x: mob.x, y: mob.y };
      } else if (this.isDeepWaterBlockedForMount(startTx, startTy) || this.isDeepWaterBlockedForMount(this.player.tileX, this.player.tileY)) {
        this.showToast(`不能骑着${label}进入深水区`);
        return false;
      }
      const factor = this.mountSpeedFor(mob);
      this.mountedCamelId = mob.id;
      mob.staying = mob.type === "cow";
      mob.aggro = false;
      mob.fleeUntil = 0;
      mob.x = this.player.x;
      mob.y = this.player.y;
      mob.lastSafeX = mob.x;
      mob.lastSafeY = mob.y;
      this.player.mountSpeedFactor = factor;
      this.player.mountWaterBreathing = mob.type === "manta_ray";
      this.syncMountDirection(mob);
      this.audio?.cue?.("camelMount", mob);
      this.spawnDesertVfx("sand_puff", mob.x, mob.y + 4);
      this.showToast(`已骑乘${label}（移速 ${factor} 倍 · 右键下马）`, 1800);
      this.syncHud?.(true);
      return true;
    },

    mountCamel(mob) {
      return this.mountAnimal(mob);
    },

    dismountCamel(silent = false) {
      const mount = this.getMountedMob();
      this.mountedCamelId = null;
      if (this.player) {
        this.player.mountSpeedFactor = 1;
        this.player.mountWaterBreathing = false;
      }
      if (mount && this.player) {
        mount.x = this.player.x;
        mount.y = this.player.y;
        mount.lastSafeX = mount.x;
        mount.lastSafeY = mount.y;
        if (mount.type === "cow") mount.staying = true;
        if (!silent) {
          const label = MOB_TYPES[mount.type]?.name || "坐骑";
          this.audio?.cue?.("camelDismount", mount);
          this.spawnDesertVfx("sand_puff", mount.x, mount.y + 4);
          this.showToast(`已从${label}上下来`, 1200);
        }
        this.resolveMobCollisions?.();
      }
      if (!silent) this.syncHud?.(true);
      return Boolean(mount);
    },

    handleCreatureInteractClick(mob, options = null) {
      if (!mob || mob.dying) return false;
      const itemOnly = Boolean(options?.itemOnly);
      const sealedVault = this.getActiveSealedVault();
      if (sealedVault && !this.isInsideDesertVault(sealedVault, Math.floor(mob.x / S), Math.floor(mob.y / S))) {
        if (!itemOnly) this.showToast("密室封印中，无法隔墙与外部生物互动");
        return !itemOnly;
      }
      const held = this.getSelectedStack?.();
      if (mob.type === "wolf") {
        if (held?.item?.id === "animal_bone") {
          if (!mob.tamed) {
            if (!this.isCreative?.()) this.consumeHeldStack(held);
            if (Math.random() < 0.5) {
              mob.tamed = true;
              mob.name = "狗";
              mob.staying = false;
              mob.aggro = false;
              mob.provoked = false;
              mob.packId = null;
              mob.fleeUntil = 0;
              mob.health = mob.maxHealth;
              this.audio?.cue?.("camelTame", mob);
              this.spawnDesertVfx("camel_hearts", mob.x, mob.y - 10);
              this.showToast("驯化成功！狼变成了忠诚的狗，短点切换静止/跟随，长按可攻击");
            } else {
              this.audio?.cue?.("confirm", mob);
              this.spawnDesertVfx("sand_puff", mob.x, mob.y + 2);
              this.showToast("狼叼走了兽骨还没认主，再试一次吧（50%概率驯化）");
            }
            this.renderInventory?.();
            this.syncHeldStats?.();
            this.hideItemDetails?.();
            return true;
          }
          if (mob.health >= mob.maxHealth) {
            this.showToast("狗狗体力充沛，无需回血");
            return true;
          }
          if (!this.isCreative?.()) this.consumeHeldStack(held);
          mob.health = Math.min(mob.maxHealth, mob.health + DOG_HEAL_AMOUNT);
          this.audio?.cue?.("camelTame", mob);
          this.spawnDesertVfx("camel_hearts", mob.x, mob.y - 10);
          this.showToast(`喂食兽骨，狗狗生命恢复至 ${Math.ceil(mob.health)} / ${mob.maxHealth}`);
          this.renderInventory?.();
          this.syncHeldStats?.();
          this.hideItemDetails?.();
          return true;
        }
        if (itemOnly) return false;
        if (mob.tamed) {
          mob.staying = !mob.staying;
          mob.approachingPlayer = false;
          this.audio?.cue?.("confirm", mob);
          this.spawnDesertVfx("sand_puff", mob.x, mob.y + 2);
          this.showToast(mob.staying ? "狗狗：保持原地静止（短点切换，长按可攻击）" : "狗狗：恢复跟随移动（短点切换，长按可攻击）", 1400);
          this.hideItemDetails?.();
          return true;
        }
        return false;
      }
      if (mob.type === "cow") {
        if (held?.item?.id === "mount_saddle") return this.saddleCamel(mob, held);
        if (held?.item?.id === "stone_plow") {
          if (!mob.tamed) {
            this.showToast("请先用【坐骑鞍】驯服这头牛");
            return true;
          }
          if (mob.plowed) {
            this.showToast("这头牛已经装好【犁耙】了");
            return true;
          }
          if (!this.isCreative?.()) this.consumeHeldStack(held);
          mob.plowed = true;
          this.audio?.cue?.("saddleEquip", mob);
          this.spawnDesertVfx("sand_puff", mob.x, mob.y);
          this.showToast("已给牛装上【犁耙】！骑牛走过草地会自动开垦为耕地");
          this.renderInventory?.();
          this.syncHeldStats?.();
          this.hideItemDetails?.();
          return true;
        }
        if (itemOnly) return false;
        if (mob.tamed) {
          this.showToast("牛：原地安静待命中（右键骑乘，长按可攻击）", 1300);
          this.hideItemDetails?.();
          return true;
        }
        return false;
      }
      if (mob.type === "manta_ray") {
        if (held?.item?.id === "raw_fish") return this.feedMantaRay(mob, held);
        if (held?.item?.id === "mount_saddle") return this.saddleCamel(mob, held);
        if (itemOnly) return false;
        if (mob.tamed) {
          mob.staying = !mob.staying;
          mob.approachingPlayer = false;
          this.audio?.cue?.("confirm", mob);
          this.spawnDesertVfx("sand_puff", mob.x, mob.y + 2);
          this.showToast(mob.staying ? "魔鬼鱼：保持原地浮游（短点切换，长按可攻击）" : "魔鬼鱼：恢复水中跟随（短点切换，长按可攻击）", 1300);
          this.hideItemDetails?.();
          return true;
        }
        return false;
      }
      if (mob.type === "camel" || mob.type === "ostrich") {
        if (held?.item?.id === "cactus_juice") return this.feedCamel(mob, held);
        if (held?.item?.id === "mount_saddle") return this.saddleCamel(mob, held);
        if (itemOnly) return false;
        if (mob.tamed) {
          const label = MOB_TYPES[mob.type]?.name || "坐骑";
          mob.staying = !mob.staying;
          mob.approachingPlayer = false;
          this.audio?.cue?.("confirm", mob);
          this.spawnDesertVfx("sand_puff", mob.x, mob.y + 2);
          this.showToast(mob.staying ? `${label}：保持原地不动（短点切换，长按可攻击）` : `${label}：恢复跟随移动（短点切换，长按可攻击）`, 1300);
          this.hideItemDetails?.();
          return true;
        }
      }
      return false;
    },

    handleTamedCamelClick(mob) {
      return this.handleCreatureInteractClick(mob);
    },

    applyCowPlowAtPlayer() {
      const mount = this.getMountedMob();
      if (!mount || mount.type !== "cow" || !mount.plowed || !this.player || !this.world || !this.farm) return false;
      const tx = this.player.tileX;
      const ty = this.player.tileY;
      const key = this.tileKey(tx, ty);
      if (this.farm.has(key)) return false;
      if (this.world.entranceAt?.(tx, ty)) return false;
      if (this.world.terrainAt(tx, ty) !== TERRAIN.GRASS) return false;
      if (this.world.isDug?.(tx, ty)) return false;
      if (this.world.featureAt(tx, ty) !== FEATURE.NONE) return false;
      if (this.objectsAt?.(tx, ty)?.length) return false;
      this.farm.set(key, { tx, ty, soil: true, wet: false, dryAge: 0 });
      this.mapTerrainVersion = (this.mapTerrainVersion || 0) + 1;
      this.spawnDesertVfx("sand_puff", (tx + 0.5) * S, (ty + 0.5) * S, { scale: 0.7 });
      return true;
    },

    syncMountedCamel() {
      const mount = this.getMountedMob();
      if (!mount || !this.player) return;
      this.player.mountSpeedFactor = this.mountSpeedFor(mount);
      this.player.mountWaterBreathing = mount.type === "manta_ray";
      this.syncMountDirection(mount);
      mount.x = this.player.x;
      mount.y = this.player.y;
      mount.lastSafeX = mount.x;
      mount.lastSafeY = mount.y;
      mount.staying = mount.type === "cow";
      mount.aggro = false;
    },

    findTouchingCactusTile(x, y, halfW, topOff, botOff) {
      if (!this.world?.featureAt) return null;
      const pad = 1.9;
      const left = x - halfW - pad;
      const right = x + halfW + pad;
      const top = y + topOff - pad;
      const bottom = y + botOff + pad;
      const minTx = Math.floor(left / S);
      const maxTx = Math.floor(right / S);
      const minTy = Math.floor(top / S);
      const maxTy = Math.floor(bottom / S);
      for (let ty = minTy; ty <= maxTy; ty += 1) {
        for (let tx = minTx; tx <= maxTx; tx += 1) {
          if (Wilds.isCactusFeature(this.world.featureAt(tx, ty))) {
            return { tx, ty, x: (tx + 0.5) * S, y: (ty + 0.5) * S };
          }
        }
      }
      return null;
    },

    updateAcupressureMats(dt, now) {
      if (!this.world || !this.player || dt <= 0) return;
      const hasMatAt = (tx, ty) => this.objectsAt?.(tx, ty)?.some(o => o.type === "acupressure_mat");
      const dmg = ACUPRESSURE_DPS * dt;
      if (!this.isDead && !this.isCreative?.() && !this.player.portalFrozen && !this.hammerCharge && !this.player.hammerInvincible && hasMatAt(this.player.tileX, this.player.tileY)) {
        const mount = this.getMountedMob();
        if (mount && mount.health > 0) {
          const absorbed = Math.min(mount.health, dmg);
          mount.health = Math.max(0, mount.health - absorbed);
          mount.hitFlashUntil = now + 140;
          if (mount.health <= 0) {
            const label = MOB_TYPES[mount.type]?.name || "坐骑";
            this.dismountCamel?.(true);
            this.beginMobDeath(mount, "acupressure_mat");
            this.showToast(`坐骑${label}被指压板酸爽带走了！`, 2000);
          }
          const overflow = dmg - absorbed;
          if (overflow > 0) {
            this.player.takeDamage(overflow, { type: "acupressure_mat", name: "指压板" });
          }
        } else {
          this.player.takeDamage(dmg, { type: "acupressure_mat", name: "指压板" });
        }
        if (now >= (this.nextMatVfxAt || 0)) {
          this.nextMatVfxAt = now + 500;
          this.audio?.cue?.("cactusPrick", this.player);
          this.spawnDesertVfx("cactus_prick", this.player.x, this.player.y + 4);
        }
      }
      for (const mob of this.mobs || []) {
        if (mob.dying || mob.portalFrozen || mob.bossDormant || mob.id === this.mountedCamelId) continue;
        const mtx = Math.floor(mob.x / S);
        const mty = Math.floor(mob.y / S);
        if (!hasMatAt(mtx, mty)) continue;
        const effective = dmg * (this.mobDamageMultiplier?.(mob) ?? 1);
        const capped = this.clampBossDamage ? this.clampBossDamage(mob, effective) : effective;
        if (capped > 0) {
          mob.health = Math.max(0, mob.health - capped);
          if (mob.health <= 0) {
            this.beginMobDeath(mob, "acupressure_mat");
            continue;
          }
        }
        if (now >= (mob.nextMatAt || 0)) {
          mob.nextMatAt = now + 500;
          mob.hitFlashUntil = now + 140;
          this.audio?.cue?.("cactusPrick", mob);
          this.spawnDesertVfx("cactus_prick", mob.x, mob.y + 4);
        }
      }
    },

    detonateCreeper(mob) {
      if (!mob || mob.dying) return;
      const ex = mob.x;
      const ey = mob.y;
      const etx = Math.floor(ex / S);
      const ety = Math.floor(ey / S);

      this.audio?.cue?.("explode", mob);
      (this.explosionEffects ||= []).push({
        x: ex,
        y: ey,
        radius: CREEPER_EXPLOSION_TILES * S,
        age: 0,
        duration: 0.45,
      });

      const radiusSq = CREEPER_EXPLOSION_TILES * CREEPER_EXPLOSION_TILES;
      let terrainChanged = false;
      let roomsChanged = false;
      for (let ty = ety - CREEPER_EXPLOSION_TILES; ty <= ety + CREEPER_EXPLOSION_TILES; ty += 1) {
        for (let tx = etx - CREEPER_EXPLOSION_TILES; tx <= etx + CREEPER_EXPLOSION_TILES; tx += 1) {
          const dx = tx - etx;
          const dy = ty - ety;
          if (dx * dx + dy * dy > radiusSq) continue;
          if (this.world?.entranceAt?.(tx, ty)) continue;

          const terrain = this.world?.terrainAt?.(tx, ty);
          if (terrain === TERRAIN.BEDROCK) continue;

          const objs = [...(this.objectsAt?.(tx, ty) || [])];
          for (const obj of objs) {
            if (obj.indestructible) continue;
            this.detachPlacedObject?.(obj);
            if (Wilds.Buildings.isBlocking(obj) || Wilds.Buildings.isRoof(obj)) roomsChanged = true;
            terrainChanged = true;
          }

          const feat = this.world?.featureAt?.(tx, ty);
          if (feat && feat !== FEATURE.NONE && feat !== FEATURE.BEDROCK) {
            this.world.removeFeatureAt?.(tx, ty);
            if (Wilds.featureBlocksMovement(feat)) roomsChanged = true;
            terrainChanged = true;
          }

          if (terrain !== TERRAIN.OCEAN && terrain !== TERRAIN.LAVA && !this.world?.isDug?.(tx, ty)) {
            this.world?.markDug?.(tx, ty);
            this.farm?.delete?.(this.tileKey(tx, ty));
            terrainChanged = true;
          }
        }
      }
      if (terrainChanged) this.mapTerrainVersion = (this.mapTerrainVersion || 0) + 1;
      if (roomsChanged) this.invalidateRooms?.();

      // Player explosion damage: <= 1 tile -> 100, attenuates linearly to 30 at 3 tiles.
      if (!this.isDead && !this.isCreative?.() && !this.player?.portalFrozen) {
        const playerTiles = Math.hypot(this.player.x - ex, this.player.y - ey) / S;
        if (playerTiles <= CREEPER_EXPLOSION_TILES + 1e-6) {
          const raw = playerTiles <= 1
            ? 100
            : Math.round(100 - ((playerTiles - 1) / (CREEPER_EXPLOSION_TILES - 1)) * 70);
          this.damagePlayer(Math.max(30, raw), { name: mob.name, type: mob.type, skill: "explode" });
        }
      }

      // Splash nearby mobs within 3 tiles (excluding self).
      for (const other of [...(this.mobs || [])]) {
        if (other === mob || other.dying || other.portalFrozen || other.health <= 0) continue;
        const otherTiles = Math.hypot(other.x - ex, other.y - ey) / S;
        if (otherTiles <= CREEPER_EXPLOSION_TILES + 1e-6) {
          const dmg = otherTiles <= 1
            ? 100
            : Math.round(100 - ((otherTiles - 1) / (CREEPER_EXPLOSION_TILES - 1)) * 70);
          this.damageMob(other, Math.max(30, dmg), "monster");
        }
      }

      this.beginMobDeath(mob, "self_explode");
    },

    addIndestructibleObject(itemId, tx, ty, props = {}) {
      const item = Wilds.ITEMS[itemId];
      if (!item) return null;
      const existing = this.objectsAt?.(tx, ty)?.find(o => o.type === item.placeType);
      if (existing) {
        Object.assign(existing, props, { indestructible: true });
        return existing;
      }
      const obj = this.addPlacedObject(item, tx, ty, [{ tx, ty }]);
      Object.assign(obj, props, { indestructible: true });
      return obj;
    },

    ensureDesertStructuresNear(tx = this.player?.tileX, ty = this.player?.tileY) {
      if (!this.world || this.world.depth || typeof this.world.desertRegionsInBounds !== "function") return;
      if (!Number.isFinite(tx) || !Number.isFinite(ty)) return;
      this.instantiatedStructures ||= new Set();
      this.desertVaults ||= new Map();

      const regions = this.world.desertRegionsInBounds(tx - 80, ty - 80, tx + 80, ty + 80);
      let changed = false;

      for (const region of regions) {
        const altarKey = "altar:" + region.id;
        if (
          Math.hypot(region.altar.tx - tx, region.altar.ty - ty) <= 56 &&
          !this.instantiatedStructures.has(altarKey)
        ) {
          this.instantiatedStructures.add(altarKey);
          const { tx: ax, ty: ay } = region.altar;
          // 7x7 chamfered octagonal stepped solar sanctum.
          for (let oy = -3; oy <= 3; oy += 1) {
            for (let ox = -3; ox <= 3; ox += 1) {
              const distX = Math.abs(ox);
              const distY = Math.abs(oy);
              if (distX === 3 && distY === 3) continue;
              let altarStyle = "altar_court";
              if (distX <= 1 && distY <= 1) {
                altarStyle = "altar_core";
              } else if (distX === 0 || distY === 0) {
                altarStyle = "altar_path";
              } else if (distX === 3 || distY === 3) {
                altarStyle = "altar_step";
              }
              this.addIndestructibleObject("desert_floor", ax + ox, ay + oy, {
                altarStyle,
                altarDx: ox,
                altarDy: oy,
                altarCenterTx: ax,
                altarCenterTy: ay,
              });
            }
          }
          for (const [px, py] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) {
            this.addIndestructibleObject("desert_pillar", ax + px, ay + py, {
              altarBrazier: true,
              altarCenterTx: ax,
              altarCenterTy: ay,
            });
          }
          this.addIndestructibleObject("desert_totem", ax, ay, { activated: false });
          changed = true;
        }

        for (const vault of region.vaults || []) {
          if (this.instantiatedStructures.has(vault.id)) continue;
          const vcx = vault.tx + vault.w / 2;
          const vcy = vault.ty + vault.h / 2;
          if (Math.hypot(vcx - tx, vcy - ty) > 56) continue;
          this.instantiatedStructures.add(vault.id);
          const x0 = vault.tx;
          const y0 = vault.ty;
          const x1 = x0 + vault.w - 1;
          const y1 = y0 + vault.h - 1;
          const bossTileX = Math.floor(vault.bossTx);
          const bossTileY = Math.floor(vault.bossTy);

          for (let vx = x0; vx <= x1; vx += 1) {
            for (let vy = y0; vy <= y1; vy += 1) {
              const isEdge = vx === x0 || vx === x1 || vy === y0 || vy === y1;
              if (isEdge) {
                if (vx === vault.doorTx && vy === vault.doorTy) {
                  this.addIndestructibleObject("desert_door", vx, vy, {
                    open: true,
                    locked: false,
                    vaultId: vault.id,
                  });
                } else {
                  this.addIndestructibleObject("desert_wall", vx, vy, { vaultId: vault.id });
                }
              } else {
                const floorProps = { vaultId: vault.id };
                if (Math.abs(vx - bossTileX) <= 1 && Math.abs(vy - bossTileY) <= 1) {
                  floorProps.floorStyle = "vault_throne";
                } else if (vy === vault.doorTy) {
                  floorProps.floorStyle = "vault_carpet";
                }
                this.addIndestructibleObject("desert_floor", vx, vy, floorProps);
                this.addIndestructibleObject("desert_roof", vx, vy, { vaultId: vault.id });
              }
            }
          }

          // Symmetrical torch sconces lighting the wide horizontal vault interior.
          const torchCols = vault.w >= 14
            ? [x0 + 1, x0 + 5, x0 + 10, x1 - 1]
            : [x0 + 1, x1 - 1];
          const torchPositions = [];
          for (const tc of torchCols) {
            torchPositions.push([tc, y0 + 1], [tc, y1 - 1]);
          }
          if (vault.w < 14) {
            torchPositions.push([x0 + 1, y0 + 5], [x1 - 1, y0 + 5]);
          }
          for (const [tx0, ty0] of torchPositions) {
            this.addIndestructibleObject("torch", tx0, ty0, { vaultId: vault.id });
          }

          const boss = this.spawnMob("desert_lord", bossTileX, bossTileY);
          if (boss) {
            boss.x = (vault.bossTx + 0.5) * S;
            boss.y = (vault.bossTy + 0.5) * S;
            boss.lastSafeX = boss.x;
            boss.lastSafeY = boss.y;
            boss.vaultId = vault.id;
            boss.bossDormant = true;
            boss.bossHomeX = boss.x;
            boss.bossHomeY = boss.y;
            boss.recentDamageLog = [];
            boss.chargeCooldown = BOSS_CHARGE_COOLDOWN;
            boss.charging = null;
          }

          this.desertVaults.set(vault.id, {
            ...vault,
            state: "idle",
            doorKey: Wilds.Buildings.key({ type: "desert_door", tx: vault.doorTx, ty: vault.doorTy }),
            bossId: boss?.id ?? null,
          });
          changed = true;
        }
      }

      if (changed) {
        this.invalidateRooms?.();
        this.mapTerrainVersion = (this.mapTerrainVersion || 0) + 1;
      }
    },

    interactDesertTotem(object) {
      if (!object || object.type !== "desert_totem") return false;
      if (object.activated) {
        this.showToast("沙漠图腾已点燃金色光芒，正静待远方秘主苏醒…");
        return true;
      }
      const held = this.getSelectedStack?.();
      if (held?.item?.id !== "desert_core") {
        this.showToast("需要手持【沙漠核心】才能唤醒沙漠图腾");
        return true;
      }
      if (!this.isCreative?.()) {
        this.consumeHeldStack(held);
      }
      object.activated = true;
      object.activatedAt = performance.now();
      this.getRoomIndex?.()?.updateLightFixture?.(object, true);
      this.invalidateRooms?.();
      this.mapTerrainVersion = (this.mapTerrainVersion || 0) + 1;
      this.renderInventory?.();
      this.syncHeldStats?.();
      this.hideItemDetails?.();
      this.audio?.cue?.("totemActivate", object);
      this.showToast("沙漠图腾被【沙漠核心】唤醒！耀眼金光直冲沙海天际！", 3200);
      return true;
    },

    isInsideDesertVault(vault, tx, ty) {
      if (!vault) return false;
      return tx >= vault.tx + 1 && tx <= vault.tx + vault.w - 2 &&
        ty >= vault.ty + 1 && ty <= vault.ty + vault.h - 2;
    },

    findDesertVaultAt(tx, ty) {
      if (this.world?.depth) return null;
      const x = Math.floor(tx);
      const y = Math.floor(ty);
      if (this.desertVaults?.size) {
        for (const vault of this.desertVaults.values()) {
          if (x >= vault.tx && x < vault.tx + vault.w && y >= vault.ty && y < vault.ty + vault.h) {
            return vault;
          }
        }
      }
      const region = this.world?.desertRegionAt?.(x, y);
      if (region?.vaults?.length) {
        for (const vault of region.vaults) {
          if (x >= vault.tx && x < vault.tx + vault.w && y >= vault.ty && y < vault.ty + vault.h) {
            return vault;
          }
        }
      }
      return null;
    },

    isTileInsideAnyDesertVault(tx, ty) {
      return Boolean(this.findDesertVaultAt(tx, ty));
    },

    findVaultDoor(vault) {
      if (!vault) return null;
      return this.placedObjects?.get(vault.doorKey) ||
        this.objectsAt?.(vault.doorTx, vault.doorTy)?.find(o => o.type === "desert_door") || null;
    },

    findVaultBoss(vault) {
      if (!vault || !this.mobs) return null;
      return this.mobs.find(m => m.id === vault.bossId || (m.type === "desert_lord" && m.vaultId === vault.id)) || null;
    },

    showBossBanner(text, durationMs = 3600) {
      if (this.bossBannerEl) {
        const label = this.bossBannerTextEl || this.bossBannerEl;
        label.textContent = text;
        this.bossBannerEl.hidden = false;
        window.clearTimeout(this.bossBannerTimer);
        this.bossBannerTimer = window.setTimeout(() => {
          if (this.bossBannerEl) this.bossBannerEl.hidden = true;
          this.bossBannerTimer = 0;
        }, durationMs);
      } else {
        this.showToast?.(text, durationMs);
      }
    },

    activateDesertVault(vault) {
      if (!vault || vault.state !== "idle") return;
      vault.state = "active";
      vault.trappedPlayer = true;
      // Immediately cancel any pre-placed portal or teleport channel attempting to pull player outside.
      this.clearPortalEffects?.();
      if (this.summoner?.channel) this.summoner.finishTeleport(false, true);
      const door = this.findVaultDoor(vault);
      if (door) {
        door.open = false;
        door.locked = true;
        this.invalidateRooms?.();
        this.mapTerrainVersion = (this.mapTerrainVersion || 0) + 1;
        this.audio?.cue?.("vaultSeal", door);
        this.spawnDesertVfx("vault_seal", (door.tx + 0.5) * S, (door.ty + 0.5) * S);
      }
      // Keep the player safely inside if standing near the threshold when the door shuts (supports all 4 sides).
      if (this.player) {
        if (vault.doorTx === vault.tx && Math.abs(this.player.tileY - vault.doorTy) <= 1 && this.player.tileX <= vault.tx + 1) {
          const safeX = (vault.tx + 1.55) * S;
          if (this.player.x < safeX && this.player.canOccupy(safeX, this.player.y)) this.player.x = safeX;
        } else if (vault.doorTx === vault.tx + vault.w - 1 && Math.abs(this.player.tileY - vault.doorTy) <= 1 && this.player.tileX >= vault.doorTx - 1) {
          const safeX = (vault.doorTx - 0.55) * S;
          if (this.player.x > safeX && this.player.canOccupy(safeX, this.player.y)) this.player.x = safeX;
        } else if (vault.doorTy === vault.ty && Math.abs(this.player.tileX - vault.doorTx) <= 1 && this.player.tileY <= vault.ty + 1) {
          const safeY = (vault.ty + 1.55) * S;
          if (this.player.y < safeY && this.player.canOccupy(this.player.x, safeY)) this.player.y = safeY;
        } else if (this.player.tileY >= vault.doorTy - 1 && Math.abs(this.player.tileX - vault.doorTx) <= 1) {
          const safeY = (vault.doorTy - 0.85) * S;
          if (this.player.y > safeY && this.player.canOccupy(this.player.x, safeY)) this.player.y = safeY;
        }
      }
      this.clampPlayerToSealedVault();
      let boss = this.findVaultBoss(vault);
      if (!boss || boss.dying) {
        boss = this.spawnMob("desert_lord", Math.floor(vault.bossTx), Math.floor(vault.bossTy));
        if (boss) {
          boss.x = (vault.bossTx + 0.5) * S;
          boss.y = (vault.bossTy + 0.5) * S;
          boss.lastSafeX = boss.x;
          boss.lastSafeY = boss.y;
          boss.vaultId = vault.id;
          boss.bossHomeX = boss.x;
          boss.bossHomeY = boss.y;
        }
      }
      if (boss) {
        vault.bossId = boss.id;
        boss.bossDormant = false;
        boss.aggro = !this.isCreative?.() && !this.isDead;
        boss.chargeCooldown = BOSS_CHARGE_COOLDOWN;
        boss.charging = null;
        boss.chargeTrail = null;
        boss.recentDamageLog = [];
        this.spawnDesertVfx("vault_seal", boss.x, boss.y, { boss: true });
      }
      this.audio?.cue?.("bossRoar", boss || this.player);
      this.showBossBanner("击败沙漠领主以逃离此密室", 3800);
      this.syncBossUI();
    },

    resetDesertVault(vault) {
      if (!vault) return;
      vault.state = "idle";
      vault.trappedPlayer = false;
      const door = this.findVaultDoor(vault);
      if (door) {
        door.open = true;
        door.locked = false;
        this.invalidateRooms?.();
        this.mapTerrainVersion = (this.mapTerrainVersion || 0) + 1;
      }
      let boss = this.findVaultBoss(vault);
      if (boss && !boss.dying) {
        boss.health = boss.maxHealth;
        boss.x = boss.bossHomeX ?? (vault.bossTx + 0.5) * S;
        boss.y = boss.bossHomeY ?? (vault.bossTy + 0.5) * S;
        boss.lastSafeX = boss.x;
        boss.lastSafeY = boss.y;
        boss.bossDormant = true;
        boss.aggro = false;
        boss.provoked = false;
        boss.charging = null;
        boss.chargeTrail = null;
        boss.chargeCooldown = BOSS_CHARGE_COOLDOWN;
        boss.stunRemaining = 0;
        boss.slowUntil = 0;
        boss.slowFactor = 1;
        boss.recentDamageLog = [];
      } else if (!boss) {
        boss = this.spawnMob("desert_lord", Math.floor(vault.bossTx), Math.floor(vault.bossTy));
        if (boss) {
          boss.x = (vault.bossTx + 0.5) * S;
          boss.y = (vault.bossTy + 0.5) * S;
          boss.lastSafeX = boss.x;
          boss.lastSafeY = boss.y;
          boss.vaultId = vault.id;
          boss.bossDormant = true;
          boss.bossHomeX = boss.x;
          boss.bossHomeY = boss.y;
          boss.recentDamageLog = [];
          boss.chargeCooldown = BOSS_CHARGE_COOLDOWN;
          vault.bossId = boss.id;
        }
      }
      this.syncBossUI();
    },

    onDesertVaultBossDefeated(boss) {
      const vault = boss?.vaultId ? this.desertVaults?.get(boss.vaultId) : null;
      if (vault) {
        vault.state = "cleared";
        vault.trappedPlayer = false;
        const door = this.findVaultDoor(vault);
        if (door) {
          door.open = true;
          door.locked = false;
          this.invalidateRooms?.();
          this.mapTerrainVersion = (this.mapTerrainVersion || 0) + 1;
          this.audio?.cue?.("vaultOpen", door);
          this.spawnDesertVfx("boss_defeat", (door.tx + 0.5) * S, (door.ty + 0.5) * S, { scale: 0.65 });
        }
      }
      if (boss) this.spawnDesertVfx("boss_defeat", boss.x, boss.y);
      if (this.bossBannerTimer) { window.clearTimeout(this.bossBannerTimer); this.bossBannerTimer = 0; }
      if (this.bossBannerEl) this.bossBannerEl.hidden = true;
      this.audio?.cue?.("bossDefeat", boss || this.player);
      this.showToast("沙漠领主已被击败！密室大门已解锁开启！", 3500);
      this.syncBossUI();
    },

    onPlayerRespawn(spot, targetNode) {
      const vaults = this.caves?.nodes?.[0]?.state?.desertVaults || this.desertVaults;
      if (!vaults?.size) return;
      const inSurface = !targetNode || targetNode.depth === 0;
      for (const vault of vaults.values()) {
        if (vault.state !== "active") continue;
        if (inSurface && spot && this.isInsideDesertVault(vault, spot.tx, spot.ty)) {
          continue; // Reviving at a stele placed inside the vault resumes the battle without resetting.
        }
        const surfaceNode = this.caves?.nodes?.[0];
        if (surfaceNode && this.caves?.current !== surfaceNode && surfaceNode.state) {
          const placed = surfaceNode.state.placedObjects;
          const door = placed?.get(vault.doorKey);
          if (door) { door.open = true; door.locked = false; }
          const mobs = surfaceNode.state.mobs || [];
          const boss = mobs.find(m => m.id === vault.bossId || (m.type === "desert_lord" && m.vaultId === vault.id));
          if (boss) {
            boss.health = boss.maxHealth;
            boss.x = boss.bossHomeX ?? (vault.bossTx + 0.5) * S;
            boss.y = boss.bossHomeY ?? (vault.bossTy + 0.5) * S;
            boss.lastSafeX = boss.x;
            boss.lastSafeY = boss.y;
            boss.bossDormant = true;
            boss.aggro = false;
            boss.charging = null;
            boss.chargeCooldown = BOSS_CHARGE_COOLDOWN;
            boss.stunRemaining = 0;
            boss.recentDamageLog = [];
          }
          vault.state = "idle";
          vault.trappedPlayer = false;
        } else {
          this.resetDesertVault(vault);
        }
      }
    },

    activeDesertBoss() {
      if (this.world?.depth || !this.desertVaults?.size || !this.player || (this.isDead && !this.player.revival)) return null;
      for (const vault of this.desertVaults.values()) {
        if (vault.state !== "active") continue;
        if (!vault.trappedPlayer && !this.isInsideDesertVault(vault, this.player.tileX, this.player.tileY)) continue;
        const boss = this.findVaultBoss(vault);
        if (boss && !boss.dying && boss.health > 0) return boss;
      }
      return null;
    },

    syncBossUI() {
      const boss = this.activeDesertBoss();
      const hasBoss = Boolean(boss);
      if (this._bossUiActive !== hasBoss) {
        this._bossUiActive = hasBoss;
        this.viewport?.classList?.toggle("is-boss-fight", hasBoss);
        if (this.bossBarEl) this.bossBarEl.hidden = !hasBoss;
      }
      if (!this.bossBarEl || !boss) {
        this._bossUiLastKey = "";
        return;
      }
      const pct = Math.max(0, Math.min(100, (boss.health / boss.maxHealth) * 100));
      const pctStr = pct.toFixed(2) + "%";
      const nameStr = boss.name || "沙漠领主";
      const valStr = `${Math.ceil(boss.health)} / ${boss.maxHealth}`;
      const key = `${nameStr}|${valStr}|${pctStr}`;
      if (this._bossUiLastKey !== key) {
        this._bossUiLastKey = key;
        if (this.bossBarFillEl) this.bossBarFillEl.style.width = pctStr;
        if (this.bossBarNameEl) this.bossBarNameEl.textContent = nameStr;
        if (this.bossBarValueEl) this.bossBarValueEl.textContent = valStr;
      }
    },

    clampBossDamage(mob, rawDamage, now = performance.now()) {
      if (mob?.type !== "desert_lord") return rawDamage;
      mob.recentDamageLog = (mob.recentDamageLog || []).filter(entry => entry.at > now - 1000);
      const spent = mob.recentDamageLog.reduce((sum, entry) => sum + entry.amount, 0);
      const allowed = Math.max(0, BOSS_MAX_DAMAGE_PER_SEC - spent);
      const dealt = Math.min(allowed, rawDamage);
      if (dealt < rawDamage && rawDamage > 0 && now >= (mob.nextCapShieldAt || 0)) {
        mob.nextCapShieldAt = now + 220;
        this.spawnDesertVfx("boss_cap_shield", mob.x, mob.y - 4);
        this.audio?.cue?.("deflect", mob);
      }
      if (dealt > 0) {
        mob.recentDamageLog.push({ at: now, amount: dealt });
      }
      return dealt;
    },

    updateDesertBoss(mob, dx, dy, distance, now, dt) {
      if (mob.bossDormant) return;
      if (this.isDead) {
        mob.aggro = false;
      } else if (!this.isCreative?.()) {
        mob.aggro = true;
      }
      if (mob.stunRemaining > 0) {
        if (this.interruptMobSkills) this.interruptMobSkills(mob);
        else {
          mob.charging = null;
          mob.chargeTrail = null;
        }
        return;
      }
      if (mob.charging) {
        const c = mob.charging;
        c.elapsed += dt;
        const totalStep = BOSS_CHARGE_SPEED * dt;
        const subSteps = Math.max(1, Math.ceil(totalStep / 3));
        const subDist = totalStep / subSteps;
        let moved = false;
        let hitWall = false;
        for (let i = 0; i < subSteps; i += 1) {
          const nx = mob.x + c.dx * subDist;
          const ny = mob.y + c.dy * subDist;
          if (this.mobCanOccupy(nx, ny, mob)) {
            mob.x = nx;
            mob.y = ny;
            mob.lastSafeX = mob.x;
            mob.lastSafeY = mob.y;
            moved = true;
          } else {
            hitWall = true;
            this.spawnDesertVfx("wall_impact", nx, ny, { boss: true });
            this.audio?.cue?.("hammerImpact", mob);
            break;
          }
          if (!c.hitPlayer && !this.isDead && !this.isCreative?.() && !this.player?.portalFrozen) {
            if (Math.hypot(this.player.x - mob.x, this.player.y - mob.y) <= S * 0.9) {
              c.hitPlayer = true;
              const hadChannel = Boolean(this.isPlayerChannelingSkill?.());
              this.damagePlayer(BOSS_CHARGE_DAMAGE, { name: mob.name, type: mob.type, skill: "boss_charge" });
              const stunRes = this.applyPlayerStun
                ? this.applyPlayerStun(BOSS_STUN_SECONDS, { silentToast: true })
                : (this.player.applyStun?.(BOSS_STUN_SECONDS), { stunned: (this.player.stunRemaining || 0) > 0, interrupted: false });
              if (stunRes.stunned) {
                this.audio?.cue?.("stun", this.player);
                this.spawnDesertVfx("hammer_impact", this.player.x, this.player.y, { boss: true });
                this.showToast(
                  (stunRes.interrupted || hadChannel)
                    ? "被沙漠领主冲锋撞击！技能被打断并眩晕 1.5 秒"
                    : "被沙漠领主冲锋撞击！眩晕 1.5 秒",
                  1500
                );
              }
            }
          }
        }
        (mob.chargeTrail ||= []).push({ x: mob.x, y: mob.y });
        if (mob.chargeTrail.length > 8) mob.chargeTrail.shift();
        if (hitWall || !moved || c.elapsed >= c.duration) {
          mob.charging = null;
          mob.chargeTrail = null;
        }
        return;
      }

      mob.chargeCooldown = Math.max(0, (mob.chargeCooldown ?? BOSS_CHARGE_COOLDOWN) - dt);
      if (!this.isDead && mob.aggro && mob.chargeCooldown <= 0 && distance > 8) {
        const len = Math.hypot(dx, dy) || 1;
        mob.charging = {
          dx: dx / len,
          dy: dy / len,
          elapsed: 0,
          duration: BOSS_CHARGE_DURATION,
          hitPlayer: false,
        };
        mob.chargeTrail = [{ x: mob.x, y: mob.y }];
        mob.chargeCooldown = BOSS_CHARGE_COOLDOWN;
        this.audio?.cue?.("bossCharge", mob);
        this.spawnDesertVfx("sand_puff", mob.x, mob.y + 4, { scale: 1.4 });
        return;
      }

      if (mob.aggro) {
        if (distance > S * 1.35) {
          this.moveMob(mob, dx, dy, dt);
        } else if (now >= mob.attackAt) {
          mob.attackAt = now + 1000;
          mob.swingUntil = now + 260;
          this.audio?.cue?.("bossMelee", mob);
          this.spawnDesertVfx("boss_slash", this.player.x, this.player.y, {
            fromX: mob.x,
            fromY: mob.y,
          });
          this.damagePlayer(BOSS_MELEE_DAMAGE, mob);
        }
      } else if (this.player?.revival) {
        this.wanderMob?.(mob, now, dt);
      }
    },

    hammerChargePlan(pointerWorld = null, heldStack = null) {
      const player = this.player;
      if (!player) return null;
      let dx = 0;
      let dy = 0;
      if (pointerWorld && Number.isFinite(pointerWorld.x) && Number.isFinite(pointerWorld.y)) {
        dx = pointerWorld.x - player.x;
        dy = pointerWorld.y - player.y;
      }
      if (Math.hypot(dx, dy) < 2) {
        const dirs = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
        [dx, dy] = dirs[player.facing] || [0, 1];
      }
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const totalDist = HAMMER_CHARGE_SPEED * HAMMER_CHARGE_DURATION;
      const subSteps = Math.max(1, Math.ceil(totalDist / 3));
      const subStep = totalDist / subSteps;
      let simX = player.x;
      let simY = player.y;
      let hitWall = false;
      const points = [{ x: simX, y: simY }];
      for (let s = 0; s < subSteps; s += 1) {
        let stepMoved = false;
        const candX = simX + ux * subStep;
        if (Math.abs(ux) > 1e-6 && player.canOccupy(candX, simY) && this.isPointAllowedBySealedVault(candX, simY)) {
          simX = candX;
          stepMoved = true;
        }
        const candY = simY + uy * subStep;
        if (Math.abs(uy) > 1e-6 && player.canOccupy(simX, candY) && this.isPointAllowedBySealedVault(simX, candY)) {
          simY = candY;
          stepMoved = true;
        }
        if (!stepMoved) {
          hitWall = true;
          break;
        }
        points.push({ x: simX, y: simY });
      }
      const radiusSq = HAMMER_CHARGE_HIT_RADIUS * HAMMER_CHARGE_HIT_RADIUS;
      const mountedId = this.mountedCamelId;
      const hitMobs = [];
      for (const mob of this.mobs || []) {
        if (mob.dying || mob.portalFrozen || mob.health <= 0 || mob.id === mountedId) continue;
        for (let i = 0; i < points.length; i += 1) {
          const p = points[i];
          const mdx = mob.x - p.x;
          const mdy = mob.y - p.y;
          if (mdx * mdx + mdy * mdy <= radiusSq) {
            hitMobs.push({ id: mob.id, x: mob.x, y: mob.y });
            break;
          }
        }
      }
      const cooldown = heldStack ? (this.skillCooldownRemaining?.(heldStack) || 0) : 0;
      return {
        kind: "hammerCharge",
        startX: player.x,
        startY: player.y,
        endX: simX,
        endY: simY,
        dx: ux,
        dy: uy,
        points,
        radius: HAMMER_CHARGE_HIT_RADIUS,
        hitWall,
        hitMobs,
        ready: cooldown <= 0,
        cooldown,
      };
    },

    castHammerCharge(gear) {
      if (!gear || this.player?.portalFrozen || this.isDead) return false;
      const weaponCheck = this.canUseWeaponAction?.("hammerCharge");
      if (weaponCheck && !weaponCheck.ok) {
        this.notifyWeaponBlocked?.(weaponCheck);
        return false;
      }
      if (this.skillCooldownRemaining(gear.stack) > 0) return false;
      const pointer = this.pointerInside
        ? this.getPointerWorldPosition?.(this.pointerClientX, this.pointerClientY)
        : null;
      let dx = 0;
      let dy = 0;
      if (pointer) {
        dx = pointer.x - this.player.x;
        dy = pointer.y - this.player.y;
      }
      if (Math.hypot(dx, dy) < 2) {
        const dirs = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
        [dx, dy] = dirs[this.player.facing] || [0, 1];
      }
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      this.player.facing = Math.abs(ux) >= Math.abs(uy) ? (ux > 0 ? "right" : "left") : (uy > 0 ? "down" : "up");
      this.hammerCharge = {
        dx: ux,
        dy: uy,
        elapsed: 0,
        duration: HAMMER_CHARGE_DURATION,
        speed: HAMMER_CHARGE_SPEED,
        hitMobIds: new Set(),
        trail: [{ x: this.player.x, y: this.player.y }],
      };
      this.player.hammerInvincible = true;
      this.spawnDesertVfx("hammer_impact", this.player.x, this.player.y, { scale: 0.7 });
      this.audio?.cue?.("hammerCharge", this.player);
      this.useEquippedSkill(gear, HAMMER_CHARGE_COOLDOWN, 1);
      return true;
    },

    updateHammerCharge(dt) {
      const charge = this.hammerCharge;
      if (!charge || !this.player) return;
      charge.elapsed += dt;
      const totalStep = charge.speed * dt;
      const subSteps = Math.max(1, Math.ceil(totalStep / 3));
      const subStep = totalStep / subSteps;
      let moved = false;
      let hitWall = false;
      const mountedId = this.mountedCamelId;

      for (let s = 0; s < subSteps; s += 1) {
        let stepMoved = false;
        const candX = this.player.x + charge.dx * subStep;
        if (Math.abs(charge.dx) > 1e-6 && this.player.canOccupy(candX, this.player.y) && this.isPointAllowedBySealedVault(candX, this.player.y)) {
          this.player.x = candX;
          stepMoved = true;
          moved = true;
        }
        const candY = this.player.y + charge.dy * subStep;
        if (Math.abs(charge.dy) > 1e-6 && this.player.canOccupy(this.player.x, candY) && this.isPointAllowedBySealedVault(this.player.x, candY)) {
          this.player.y = candY;
          stepMoved = true;
          moved = true;
        }
        if (!stepMoved) {
          hitWall = true;
          this.spawnDesertVfx("wall_impact", this.player.x + charge.dx * 8, this.player.y + charge.dy * 8);
          this.audio?.cue?.("hammerImpact", this.player);
          break;
        }
        for (const mob of [...(this.mobs || [])]) {
          if (mob.dying || mob.portalFrozen || mob.health <= 0 || mob.id === mountedId) continue;
          if (charge.hitMobIds.has(mob.id)) continue;
          if (Math.hypot(mob.x - this.player.x, mob.y - this.player.y) <= HAMMER_CHARGE_HIT_RADIUS) {
            charge.hitMobIds.add(mob.id);
            if (this.applyMobStun) this.applyMobStun(mob, HAMMER_CHARGE_STUN);
            else {
              mob.stunRemaining = Math.max(mob.stunRemaining || 0, HAMMER_CHARGE_STUN);
              this.interruptMobSkills?.(mob);
            }
            this.damageMob(mob, HAMMER_CHARGE_DAMAGE, "player");
            this.spawnDesertVfx("hammer_impact", mob.x, mob.y);
            this.audio?.cue?.("hammerImpact", mob);
            this.audio?.cue?.("stun", mob);
          }
        }
      }

      charge.trail.push({ x: this.player.x, y: this.player.y });
      if (charge.trail.length > 10) charge.trail.shift();

      if (hitWall || !moved || charge.elapsed >= charge.duration) {
        this.hammerCharge = null;
        this.player.hammerInvincible = false;
      }
      this.clampPlayerToSealedVault();
    },

    updateDesertSystems(dt, now) {
      if (!this.world || !this.player) return;
      if (
        this._lastDesertStructWorld !== this.world ||
        this._lastDesertStructTx !== this.player.tileX ||
        this._lastDesertStructTy !== this.player.tileY
      ) {
        this._lastDesertStructWorld = this.world;
        this._lastDesertStructTx = this.player.tileX;
        this._lastDesertStructTy = this.player.tileY;
        this.ensureDesertStructuresNear(this.player.tileX, this.player.tileY);
      }

      if (!this.world.depth && this.desertVaults?.size && !this.isDead) {
        for (const vault of this.desertVaults.values()) {
          if (vault.state === "idle" && this.isInsideDesertVault(vault, this.player.tileX, this.player.tileY)) {
            this.activateDesertVault(vault);
          }
        }
      }

      if (!this.isDead && !this.isCreative?.() && !this.player.portalFrozen && !this.hammerCharge && !this.player.hammerInvincible) {
        const hitCactus = this.findTouchingCactusTile(this.player.x, this.player.y, 4, 1, 8);
        if (hitCactus && now >= (this.nextCactusDamageAt || 0)) {
          this.nextCactusDamageAt = now + CACTUS_COOLDOWN_MS;
          this.audio?.cue?.("cactusPrick", this.player);
          this.spawnDesertVfx("cactus_prick", this.player.x, this.player.y);
          this.damagePlayer(CACTUS_DAMAGE, { name: "仙人掌", type: "cactus" });
        }
      }

      for (const mob of this.mobs || []) {
        if (mob.dying || mob.portalFrozen || mob.bossDormant || mob.id === this.mountedCamelId) continue;
        if (now < (mob.nextCactusAt || 0)) continue;
        const hit = this.findTouchingCactusTile(mob.x, mob.y, 5, -5, 6);
        if (!hit) continue;
        mob.nextCactusAt = now + CACTUS_COOLDOWN_MS;
        if (mob.aggro) {
          const rx = mob.x - hit.x;
          const ry = mob.y - hit.y;
          const rLen = Math.hypot(rx, ry) || 1;
          const ux = rx / rLen;
          const uy = ry / rLen;
          const t1x = -uy, t1y = ux;
          const t2x = uy, t2y = -ux;
          const open1 = Boolean(this.mobCanOccupy?.(mob.x + t1x * S, mob.y + t1y * S, mob));
          const open2 = Boolean(this.mobCanOccupy?.(mob.x + t2x * S, mob.y + t2y * S, mob));
          const ptx = this.player.x - mob.x;
          const pty = this.player.y - mob.y;
          const dot1 = t1x * ptx + t1y * pty;
          const dot2 = t2x * ptx + t2y * pty;
          let useFirst;
          if (open1 !== open2) useFirst = open1;
          else if (Math.abs(dot1 - dot2) > 1e-3) useFirst = dot1 > dot2;
          else useFirst = (mob.id % 2) === 1;
          mob.cactusDetour = {
            cx: hit.x,
            cy: hit.y,
            awayX: ux,
            awayY: uy,
            tanX: useFirst ? t1x : t2x,
            tanY: useFirst ? t1y : t2y,
            pushUntil: now + 220,
            until: now + 1350,
          };
          mob.cactusAvoid = null;
        } else {
          mob.cactusAvoid = { x: hit.x, y: hit.y, until: now + CACTUS_AVOID_MS };
        }
        this.audio?.cue?.("cactusPrick", mob);
        this.spawnDesertVfx("cactus_prick", mob.x, mob.y);
        this.damageMob(mob, CACTUS_DAMAGE, "cactus");
      }

      if (this.explosionEffects?.length) {
        for (const e of this.explosionEffects) e.age += dt;
        this.explosionEffects = this.explosionEffects.filter(e => e.age < e.duration);
      }
      if (this.desertVfx?.length) {
        for (const v of this.desertVfx) v.age += dt;
        this.desertVfx = this.desertVfx.filter(v => v.age < v.duration);
      }
      this.clampPlayerToSealedVault();
    },
  });

  Wilds._desert = Object.freeze({
    SANDSTORM_WIND_RAIN,
    SANDSTORM_WIND_STORM,
    CACTUS_DAMAGE,
    CAMEL_HEAL_AMOUNT,
    CREEPER_FUSE_SECONDS,
    CREEPER_EXPLOSION_TILES,
    BOSS_MAX_DAMAGE_PER_SEC,
    BOSS_MELEE_DAMAGE,
    BOSS_CHARGE_DAMAGE,
    BOSS_CHARGE_COOLDOWN,
    BOSS_STUN_SECONDS,
    HAMMER_CHARGE_DAMAGE,
    HAMMER_CHARGE_STUN,
    HAMMER_CHARGE_COOLDOWN,
    HAMMER_CHARGE_HIT_RADIUS,
  });
})();
