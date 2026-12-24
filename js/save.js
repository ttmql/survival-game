/* Save persistence (IndexedDB with localStorage/memory fallback) and versioned world serialization. */
(function () {
  "use strict";

  const SAVE_SCHEMA_VERSION = 1;
  const DEFAULT_WORLD_GEN_VERSION = 1;
  const DB_NAME = "wilds-at-ease-saves";
  const DB_VERSION = 1;
  const LOCAL_STORAGE_KEY = "wilds_saves_v1_data";

  // Map deprecated or renamed item IDs to replacements when migrating older saves.
  const ITEM_MIGRATION_MAP = Object.freeze({});

  function deepClone(value) {
    if (value === null || value === undefined || typeof value !== "object") return value;
    if (typeof structuredClone === "function") {
      try {
        return structuredClone(value);
      } catch {
        // Fall back to JSON copy if non-cloneable fields ever appear.
      }
    }
    return JSON.parse(JSON.stringify(value));
  }

  function makeId(prefix) {
    if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") {
      return `${prefix}_${globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
    }
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }

  function sortSavesDesc(list) {
    return list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0) || (b.seq || 0) - (a.seq || 0));
  }

  function sortBackupsDesc(list) {
    return list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0) || (b.seq || 0) - (a.seq || 0));
  }

  function stripSaveSnapshot(record) {
    if (!record) return null;
    const { snapshot: _omit, ...meta } = record;
    return {
      ...meta,
      summary: record.summary ? deepClone(record.summary) : {},
    };
  }

  function createMemoryBackend() {
    const saves = new Map();
    const backups = new Map();
    let seq = 0;

    return {
      kind: "memory",
      async listSaveRecords() {
        return sortSavesDesc([...saves.values()].map(deepClone));
      },
      async getSaveRecord(id) {
        const rec = saves.get(id);
        return rec ? deepClone(rec) : null;
      },
      async putSaveRecord(record) {
        const copy = deepClone(record);
        if (!copy.seq) copy.seq = ++seq;
        saves.set(copy.id, copy);
        return deepClone(copy);
      },
      async deleteSaveAndBackups(id) {
        saves.delete(id);
        for (const [bakId, bak] of backups) {
          if (bak.saveId === id) backups.delete(bakId);
        }
      },
      async listBackupRecords(saveId) {
        const list = [];
        for (const bak of backups.values()) {
          if (bak.saveId === saveId) list.push(deepClone(bak));
        }
        return sortBackupsDesc(list);
      },
      async getBackupRecord(backupId) {
        const bak = backups.get(backupId);
        return bak ? deepClone(bak) : null;
      },
      async putBackupRecord(record) {
        const copy = deepClone(record);
        if (!copy.seq) copy.seq = ++seq;
        backups.set(copy.id, copy);
        return deepClone(copy);
      },
      async deleteBackupRecord(backupId) {
        backups.delete(backupId);
      },
    };
  }

  function createLocalStorageBackend(storageKey = LOCAL_STORAGE_KEY) {
    let seq = 0;
    const readData = () => {
      try {
        const raw = globalThis.localStorage?.getItem(storageKey);
        if (!raw) return { saves: {}, backups: {} };
        const parsed = JSON.parse(raw);
        return {
          saves: parsed?.saves && typeof parsed.saves === "object" ? parsed.saves : {},
          backups: parsed?.backups && typeof parsed.backups === "object" ? parsed.backups : {},
        };
      } catch {
        return { saves: {}, backups: {} };
      }
    };
    const writeData = (data) => {
      globalThis.localStorage?.setItem(storageKey, JSON.stringify(data));
    };

    return {
      kind: "localStorage",
      async listSaveRecords() {
        const { saves } = readData();
        return sortSavesDesc(Object.values(saves).map(deepClone));
      },
      async getSaveRecord(id) {
        const { saves } = readData();
        return saves[id] ? deepClone(saves[id]) : null;
      },
      async putSaveRecord(record) {
        const data = readData();
        const copy = deepClone(record);
        if (!copy.seq) copy.seq = ++seq;
        data.saves[copy.id] = copy;
        writeData(data);
        return deepClone(copy);
      },
      async deleteSaveAndBackups(id) {
        const data = readData();
        delete data.saves[id];
        for (const [bakId, bak] of Object.entries(data.backups)) {
          if (bak?.saveId === id) delete data.backups[bakId];
        }
        writeData(data);
      },
      async listBackupRecords(saveId) {
        const { backups } = readData();
        const list = Object.values(backups).filter((b) => b && b.saveId === saveId).map(deepClone);
        return sortBackupsDesc(list);
      },
      async getBackupRecord(backupId) {
        const { backups } = readData();
        return backups[backupId] ? deepClone(backups[backupId]) : null;
      },
      async putBackupRecord(record) {
        const data = readData();
        const copy = deepClone(record);
        if (!copy.seq) copy.seq = ++seq;
        data.backups[copy.id] = copy;
        writeData(data);
        return deepClone(copy);
      },
      async deleteBackupRecord(backupId) {
        const data = readData();
        delete data.backups[backupId];
        writeData(data);
      },
    };
  }

  function createIndexedDbBackend() {
    let dbPromise = null;
    let seq = 0;

    function openDb() {
      if (dbPromise) return dbPromise;
      dbPromise = new Promise((resolve, reject) => {
        if (typeof globalThis.indexedDB === "undefined" || typeof globalThis.indexedDB.open !== "function") {
          reject(new Error("IndexedDB unavailable"));
          return;
        }
        let req;
        try {
          req = globalThis.indexedDB.open(DB_NAME, DB_VERSION);
        } catch (err) {
          reject(err);
          return;
        }
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains("saves")) {
            const saves = db.createObjectStore("saves", { keyPath: "id" });
            saves.createIndex("by_updatedAt", "updatedAt", { unique: false });
          }
          if (!db.objectStoreNames.contains("backups")) {
            const backups = db.createObjectStore("backups", { keyPath: "id" });
            backups.createIndex("by_saveId", "saveId", { unique: false });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error("IndexedDB open failed"));
      });
      return dbPromise;
    }

    async function runTx(storeNames, mode, fn) {
      const db = await openDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(storeNames, mode);
        let value;
        tx.oncomplete = () => resolve(value);
        tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
        tx.onerror = () => reject(tx.error || new Error("IndexedDB transaction failed"));
        const result = fn(tx);
        if (result && typeof result === "object" && "onsuccess" in result) {
          result.onsuccess = () => { value = result.result; };
        } else {
          value = result;
        }
      });
    }

    function reqToPromise(req) {
      return new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error("IndexedDB request failed"));
      });
    }

    return {
      kind: "indexedDB",
      openDb,
      async listSaveRecords() {
        const db = await openDb();
        const tx = db.transaction(["saves"], "readonly");
        const list = await reqToPromise(tx.objectStore("saves").getAll());
        return sortSavesDesc((list || []).map(deepClone));
      },
      async getSaveRecord(id) {
        const db = await openDb();
        const tx = db.transaction(["saves"], "readonly");
        const rec = await reqToPromise(tx.objectStore("saves").get(id));
        return rec ? deepClone(rec) : null;
      },
      async putSaveRecord(record) {
        const copy = deepClone(record);
        if (!copy.seq) copy.seq = ++seq;
        await runTx(["saves"], "readwrite", (tx) => tx.objectStore("saves").put(copy));
        return deepClone(copy);
      },
      async deleteSaveAndBackups(id) {
        const db = await openDb();
        await new Promise((resolve, reject) => {
          const tx = db.transaction(["saves", "backups"], "readwrite");
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error || new Error("IndexedDB delete aborted"));
          tx.onerror = () => reject(tx.error || new Error("IndexedDB delete failed"));
          tx.objectStore("saves").delete(id);
          const idx = tx.objectStore("backups").index("by_saveId");
          const keysReq = idx.getAllKeys(id);
          keysReq.onsuccess = () => {
            const store = tx.objectStore("backups");
            for (const key of keysReq.result || []) store.delete(key);
          };
        });
      },
      async listBackupRecords(saveId) {
        const db = await openDb();
        const tx = db.transaction(["backups"], "readonly");
        const list = await reqToPromise(tx.objectStore("backups").index("by_saveId").getAll(saveId));
        return sortBackupsDesc((list || []).map(deepClone));
      },
      async getBackupRecord(backupId) {
        const db = await openDb();
        const tx = db.transaction(["backups"], "readonly");
        const rec = await reqToPromise(tx.objectStore("backups").get(backupId));
        return rec ? deepClone(rec) : null;
      },
      async putBackupRecord(record) {
        const copy = deepClone(record);
        if (!copy.seq) copy.seq = ++seq;
        await runTx(["backups"], "readwrite", (tx) => tx.objectStore("backups").put(copy));
        return deepClone(copy);
      },
      async deleteBackupRecord(backupId) {
        await runTx(["backups"], "readwrite", (tx) => tx.objectStore("backups").delete(backupId));
      },
    };
  }

  function createSaveStore(customBackend = null) {
    let activeBackend = customBackend;
    let queue = Promise.resolve();
    let backupSeq = 0;

    async function resolveBackend() {
      if (activeBackend) return activeBackend;
      if (typeof globalThis.indexedDB !== "undefined") {
        const idb = createIndexedDbBackend();
        try {
          await idb.openDb();
          activeBackend = idb;
          return activeBackend;
        } catch {
          // Fall through to localStorage / memory.
        }
      }
      try {
        if (typeof globalThis.localStorage !== "undefined") {
          const probeKey = "__wilds_probe__";
          globalThis.localStorage.setItem(probeKey, "1");
          globalThis.localStorage.removeItem(probeKey);
          activeBackend = createLocalStorageBackend();
          return activeBackend;
        }
      } catch {
        // Fall through to memory.
      }
      activeBackend = createMemoryBackend();
      return activeBackend;
    }

    function enqueue(fn) {
      const next = queue.then(async () => {
        const backend = await resolveBackend();
        return fn(backend);
      });
      queue = next.catch(() => {});
      return next;
    }

    return {
      get backendKind() {
        return activeBackend?.kind || "auto";
      },

      listSaves() {
        return enqueue(async (backend) => {
          const records = await backend.listSaveRecords();
          const summaries = [];
          for (const rec of records) {
            const backups = await backend.listBackupRecords(rec.id);
            const meta = stripSaveSnapshot(rec);
            meta.summary = { ...(meta.summary || {}), backupCount: backups.length };
            summaries.push(meta);
          }
          return summaries;
        });
      },

      getSave(id) {
        return enqueue(async (backend) => {
          const rec = await backend.getSaveRecord(id);
          if (!rec) return null;
          const backups = await backend.listBackupRecords(id);
          rec.summary = { ...(rec.summary || {}), backupCount: backups.length };
          return rec;
        });
      },

      putSave(record) {
        return enqueue(async (backend) => {
          if (!record || !record.id) throw new Error("Save record requires id");
          const existing = await backend.getSaveRecord(record.id);
          const backups = await backend.listBackupRecords(record.id);
          const now = Date.now();
          const next = deepClone(record);
          next.createdAt = existing?.createdAt || next.createdAt || now;
          next.updatedAt = next.updatedAt || now;
          next.summary = { ...(next.summary || {}), backupCount: backups.length };
          return backend.putSaveRecord(next);
        });
      },

      deleteSave(id) {
        return enqueue((backend) => backend.deleteSaveAndBackups(id));
      },

      listBackups(saveId) {
        return enqueue((backend) => backend.listBackupRecords(saveId));
      },

      createBackup(saveId, label = "") {
        return enqueue(async (backend) => {
          const save = await backend.getSaveRecord(saveId);
          if (!save) throw new Error("Save not found: " + saveId);
          const existingBackups = await backend.listBackupRecords(saveId);
          const createdAt = Date.now();
          const backupNumber = existingBackups.length + 1;
          const backup = {
            id: makeId("bak"),
            saveId,
            seq: ++backupSeq,
            createdAt,
            label: (label && String(label).trim()) || `备份 #${backupNumber}`,
            summary: deepClone(save.summary || {}),
            snapshot: deepClone(save.snapshot),
          };
          await backend.putBackupRecord(backup);
          save.summary = { ...(save.summary || {}), backupCount: existingBackups.length + 1 };
          await backend.putSaveRecord(save);
          return deepClone(backup);
        });
      },

      restoreBackup(saveId, backupId) {
        return enqueue(async (backend) => {
          const save = await backend.getSaveRecord(saveId);
          if (!save) throw new Error("Save not found: " + saveId);
          const backup = await backend.getBackupRecord(backupId);
          if (!backup || backup.saveId !== saveId) throw new Error("Backup not found: " + backupId);
          const backups = await backend.listBackupRecords(saveId);
          const snap = deepClone(backup.snapshot);
          const restored = {
            ...save,
            sessionMode: snap?.sessionMode || save.sessionMode,
            gameMode: snap?.gameMode || save.gameMode,
            seed: snap?.seed ?? save.seed,
            seedText: snap?.seedText ?? save.seedText,
            schemaVersion: snap?.schemaVersion ?? save.schemaVersion,
            worldGenVersion: snap?.worldGenVersion ?? save.worldGenVersion,
            updatedAt: Date.now(),
            summary: { ...(deepClone(backup.summary) || save.summary || {}), backupCount: backups.length },
            snapshot: snap,
          };
          await backend.putSaveRecord(restored);
          return deepClone(restored);
        });
      },

      deleteBackup(saveId, backupId) {
        return enqueue(async (backend) => {
          const backup = await backend.getBackupRecord(backupId);
          if (!backup || backup.saveId !== saveId) return false;
          await backend.deleteBackupRecord(backupId);
          const save = await backend.getSaveRecord(saveId);
          if (save) {
            const remaining = await backend.listBackupRecords(saveId);
            save.summary = { ...(save.summary || {}), backupCount: remaining.length };
            await backend.putSaveRecord(save);
          }
          return true;
        });
      },
    };
  }

  function serializeStack(stack) {
    if (!stack || !stack.itemId) return null;
    const out = {
      itemId: String(stack.itemId),
      count: Number.isFinite(stack.count) ? stack.count : 1,
    };
    if (Number.isFinite(stack.durability)) out.durability = stack.durability;
    if (Number.isFinite(stack.skillReadyAt)) out.skillReadyAt = stack.skillReadyAt;
    return out;
  }

  function serializeExplored(explored) {
    if (!explored) return [];
    if (typeof explored.exportChunks === "function") {
      return { kind: "chunks", data: explored.exportChunks() };
    }
    return { kind: "keys", data: [...explored] };
  }

  function serializePlacedObject(object, refTime) {
    const out = {
      id: object.id,
      type: object.type,
      itemId: object.itemId,
      tx: object.tx,
      ty: object.ty,
      tiles: Array.isArray(object.tiles) ? object.tiles.map((t) => ({ tx: t.tx, ty: t.ty })) : [{ tx: object.tx, ty: object.ty }],
      storageKey: object.storageKey || Wilds.Buildings.key(object),
      open: Boolean(object.open),
    };
    if (object.active) out.active = true;
    if (object.indestructible) out.indestructible = true;
    if (object.activated) out.activated = true;
    if (object.locked) out.locked = true;
    if (object.vaultId) out.vaultId = object.vaultId;
    if (object.altarStyle) out.altarStyle = object.altarStyle;
    if (Number.isInteger(object.altarDx)) out.altarDx = object.altarDx;
    if (Number.isInteger(object.altarDy)) out.altarDy = object.altarDy;
    if (Number.isInteger(object.altarCenterTx)) out.altarCenterTx = object.altarCenterTx;
    if (Number.isInteger(object.altarCenterTy)) out.altarCenterTy = object.altarCenterTy;
    if (object.altarBrazier) out.altarBrazier = true;
    if (object.floorStyle) out.floorStyle = object.floorStyle;
    if (Number.isFinite(object.activatedAt)) out.activatedAtAgeMs = Math.max(0, refTime - object.activatedAt);
    if (object.storage) out.storage = object.storage.map(serializeStack);
    if (object.fuel !== null && object.fuel !== undefined) out.fuel = Number(object.fuel) || 0;
    return out;
  }

  function serializeMob(mob, refTime) {
    const out = {
      id: mob.id,
      type: mob.type,
      x: mob.x,
      y: mob.y,
      lastSafeX: Number.isFinite(mob.lastSafeX) ? mob.lastSafeX : mob.x,
      lastSafeY: Number.isFinite(mob.lastSafeY) ? mob.lastSafeY : mob.y,
      dirX: Number.isFinite(mob.dirX) ? mob.dirX : 0,
      dirY: Number.isFinite(mob.dirY) ? mob.dirY : 0,
      health: mob.health,
      maxHealth: mob.maxHealth,
      speed: mob.speed,
      provoked: Boolean(mob.provoked),
      aggro: Boolean(mob.aggro),
      oxygen: mob.oxygen,
      maxOxygen: mob.maxOxygen,
      deepWaterEscape: Boolean(mob.deepWaterEscape),
      portalLandEscape: Boolean(mob.portalLandEscape),
      beached: Boolean(mob.beached),
      manureHoursRemaining: mob.manureHoursRemaining ?? null,
      jumpCooldown: mob.jumpCooldown || 0,
      blinkCooldown: mob.blinkCooldown || 0,
      blinkRetry: mob.blinkRetry || 0,
      blinkFlash: mob.blinkFlash || 0,
      laughCooldown: mob.laughCooldown || 0,
      laughTimer: mob.laughTimer || 0,
      fireBreathCooldown: mob.fireBreathCooldown || 0,
      cullingCooldown: mob.cullingCooldown || 0,
      fromCage: mob.fromCage ?? undefined,
      firstNightHunter: Boolean(mob.firstNightHunter),
      approachingPlayer: Boolean(mob.approachingPlayer),
      approachDetourSign: mob.approachDetourSign || 0,
      waterDeathRemaining: mob.waterDeathRemaining ?? null,
      waterDeathSource: mob.waterDeathSource ?? null,
      summonerIgnite: mob.summonerIgnite ? { ...mob.summonerIgnite } : null,
      summonerWeakUntil: mob.summonerWeakUntil || 0,
      tamed: Boolean(mob.tamed),
      staying: Boolean(mob.staying),
      saddled: Boolean(mob.saddled),
      plowed: Boolean(mob.plowed),
      packId: mob.packId ?? null,
      name: mob.name ?? undefined,
      vaultId: mob.vaultId ?? null,
      bossDormant: Boolean(mob.bossDormant),
      bossHomeX: Number.isFinite(mob.bossHomeX) ? mob.bossHomeX : null,
      bossHomeY: Number.isFinite(mob.bossHomeY) ? mob.bossHomeY : null,
      chargeCooldown: mob.chargeCooldown || 0,
      stunRemaining: mob.stunRemaining || 0,
      shellRemainingMs: mob.shellUntil > refTime ? mob.shellUntil - refTime : 0,
      crabFleeRemainingMs: mob.crabFleeUntil > refTime ? mob.crabFleeUntil - refTime : 0,
      puffedRemainingMs: mob.puffedUntil > refTime ? mob.puffedUntil - refTime : 0,
      colorVariant: mob.colorVariant ?? 0,
      swordDashCooldown: mob.swordDashCooldown || 0,
      preyHuntCooldownHours: mob.preyHuntCooldownHours || 0,
      preyHuntQuota: Number.isFinite(mob.preyHuntQuota) ? mob.preyHuntQuota : 0,
      preyAttackedIds: Array.isArray(mob.preyAttackedIds) ? mob.preyAttackedIds.slice() : [],
      rattleWarning: Boolean(mob.rattleWarning),
      rattleLeapCooldown: mob.rattleLeapCooldown || 0,
      slowFactor: mob.slowFactor ?? 1,
      slowRemainingMs: mob.slowUntil > refTime ? mob.slowUntil - refTime : 0,
      fuseRemaining: mob.fuseRemaining ?? null,
      fleeRemainingMs: mob.fleeUntil > refTime ? mob.fleeUntil - refTime : 0,
      attackRemainingMs: mob.attackAt > refTime ? mob.attackAt - refTime : 0,
      nextDecisionRemainingMs: mob.nextDecisionAt > refTime ? mob.nextDecisionAt - refTime : 0,
      approachDecisionRemainingMs: mob.approachDecisionAt > refTime ? mob.approachDecisionAt - refTime : 0,
      approachDetourRemainingMs: mob.approachDetourUntil > refTime ? mob.approachDetourUntil - refTime : 0,
      hitFlashRemainingMs: mob.hitFlashUntil > refTime ? mob.hitFlashUntil - refTime : 0,
    };
    return out;
  }

  function serializeDrop(drop, refTime) {
    return {
      id: drop.id,
      itemId: drop.itemId,
      count: drop.count,
      durability: drop.durability ?? undefined,
      skillReadyAt: drop.skillReadyAt ?? undefined,
      tx: drop.tx,
      ty: drop.ty,
      x: Number.isFinite(drop.x) ? drop.x : (drop.tx + 0.5) * Wilds.CONFIG.TILE_SIZE,
      y: Number.isFinite(drop.y) ? drop.y : (drop.ty + 0.5) * Wilds.CONFIG.TILE_SIZE,
      armed: Boolean(drop.armed),
      ageMs: Number.isFinite(drop.createdAt) ? Math.max(0, refTime - drop.createdAt) : 0,
      remainingMs: Number.isFinite(drop.expiresAt) ? Math.max(1000, drop.expiresAt - refTime) : Wilds.CONFIG.DROP_LIFETIME_MS,
    };
  }

  function serializeLevelState(state, refTime, worldFallback = null) {
    const world = state.world || worldFallback;
    const worldState = typeof world?.exportState === "function" ? world.exportState() : null;
    if (worldState && state.world?.depth) {
      if (Number(state.world.kills) > 0) worldState.kills = Number(state.world.kills);
      if (Number(state.world.quietUntil) > 0) worldState.quietUntil = Number(state.world.quietUntil);
    }

    const placedList = [];
    if (state.placedObjects) {
      for (const obj of state.placedObjects.values()) {
        placedList.push(serializePlacedObject(obj, refTime));
      }
    }

    const farmEntries = [];
    if (state.farm) {
      const entries = [...state.farm.entries()];
      if (state.farm.drawOrder) {
        entries.sort((a, b) => (state.farm.drawOrder.get(a[0]) ?? 0) - (state.farm.drawOrder.get(b[0]) ?? 0));
      }
      for (const [k, plot] of entries) {
        farmEntries.push([k, { ...plot }]);
      }
    }

    const mobs = [];
    for (const mob of state.mobs || []) {
      if (!mob.dying && mob.health > 0) mobs.push(serializeMob(mob, refTime));
    }

    const drops = [];
    for (const drop of state.drops || []) {
      if (drop && drop.count > 0 && !(drop.expiresAt <= refTime)) {
        drops.push(serializeDrop(drop, refTime));
      }
    }

    return {
      worldState,
      dungeonRefs: world?.dungeon ? {
        cageKey: world.dungeon.cage?.storageKey || null,
        chestKey: world.dungeon.chest?.storageKey || null,
      } : null,
      placedObjects: placedList,
      farm: farmEntries,
      farmVisited: state.farmVisited ? [...state.farmVisited] : [],
      farmTrees: state.farmTrees
        ? (typeof state.farmTrees.get === "function" ? [...state.farmTrees.entries()] : [...state.farmTrees])
        : [],
      lastRiceScan: state.lastRiceScan ? { ...state.lastRiceScan } : null,
      explored: serializeExplored(state.explored),
      lastExploredTileX: state.lastExploredTileX ?? null,
      lastExploredTileY: state.lastExploredTileY ?? null,
      lastExploredRadius: state.lastExploredRadius ?? null,
      instantiatedStructures: state.instantiatedStructures ? [...state.instantiatedStructures] : [],
      desertVaults: state.desertVaults ? [...state.desertVaults.entries()] : [],
      mobs,
      drops,
      mobSpawnTimer: state.mobSpawnTimer ?? 0.8,
    };
  }

  function captureActiveState(game) {
    return {
      world: game.world,
      farm: game.farm,
      farmVisited: game.farmVisited,
      farmTrees: game.farmTrees,
      lastRiceScan: game.lastRiceScan,
      placedObjects: game.placedObjects,
      explored: game.explored,
      lastExploredTileX: game.lastExploredTileX,
      lastExploredTileY: game.lastExploredTileY,
      lastExploredRadius: game.lastExploredRadius,
      instantiatedStructures: game.instantiatedStructures,
      desertVaults: game.desertVaults,
      mobs: game.mobs,
      drops: game.drops,
      mobSpawnTimer: game.mobSpawnTimer,
    };
  }

  function serializeGame(game, meta = {}) {
    const now = performance.now();
    const nodesList = game.caves?.nodes?.length
      ? game.caves.nodes
      : [{ depth: game.world?.depth || 0, seed: game.seed, debug: false, parent: null, children: new Map() }];
    const currentNode = game.caves?.current || nodesList[0];
    const currentNodeIndex = Math.max(0, nodesList.indexOf(currentNode));

    const nodes = nodesList.map((node) => {
      const isCurrent = node === currentNode;
      const nodeState = isCurrent ? captureActiveState(game) : (node.state || {});
      const refTime = isCurrent ? now : (Number.isFinite(node.left) ? node.left : now);
      const children = [];
      if (node.children instanceof Map) {
        for (const [doorKey, childNode] of node.children.entries()) {
          const childIndex = nodesList.indexOf(childNode);
          if (childIndex >= 0) children.push([doorKey, childIndex]);
        }
      }
      return {
        depth: node.depth || 0,
        seed: node.seed ?? game.seed,
        debug: Boolean(node.debug),
        kind: node.kind || nodeState.world?.kind || null,
        theme: node.theme || nodeState.world?.theme || null,
        parentIndex: node.parent ? nodesList.indexOf(node.parent) : -1,
        returnDoor: node.returnDoor ? { ...node.returnDoor } : null,
        hour: node.hour ?? 0,
        leftAgeMs: !isCurrent && Number.isFinite(node.left) ? Math.max(0, now - node.left) : 0,
        skillTime: node.skillTime ?? game.summoner?.time ?? 0,
        children,
        state: serializeLevelState(nodeState, refTime),
      };
    });

    const p = game.player;
    const player = {
      x: p.x,
      y: p.y,
      facing: p.facing || "down",
      health: p.health,
      maxHealth: p.maxHealth,
      oxygen: p.oxygen,
      maxOxygen: p.maxOxygen,
      satiety: p.satiety,
      maxSatiety: p.maxSatiety,
      creative: Boolean(p.creative),
      fastTravel: Boolean(p.fastTravel),
      manureDietHours: p.manureDietHours || 0,
      poisonRemainingHours: p.poisonRemainingHours || 0,
      poisonDamageRemaining: p.poisonDamageRemaining || 0,
      poisonSources: Array.isArray(p.poisonSources) ? deepClone(p.poisonSources) : [],
      slowRemainingHours: p.slowRemainingHours || 0,
      speedFactor: p.speedFactor ?? 1,
      hallucinationRemainingHours: p.hallucinationRemainingHours || 0,
      mushroomHallucinationHours: p.mushroomHallucinationHours || 0,
      satietyLockHours: p.satietyLockHours || 0,
      speedBoostRemainingHours: p.speedBoostRemainingHours || 0,
      speedBoostFactor: p.speedBoostFactor ?? 1,
      stunRemaining: p.stunRemaining || 0,
      deathCause: p.deathCause ? deepClone(p.deathCause) : null,
      revivalRemainingMs: p.revival ? Math.max(0, p.revival.duration - (now - p.revival.start)) : 0,
    };

    const respawn = game.respawn
      ? {
          tx: game.respawn.tx,
          ty: game.respawn.ty,
          viaDoor: Boolean(game.respawn.viaDoor),
          nodeIndex: game.respawn.node ? nodesList.indexOf(game.respawn.node) : -1,
        }
      : null;

    const caveDeath = game.caves?.death
      ? {
          nodeIndex: nodesList.indexOf(game.caves.death.node),
          position: { ...game.caves.death.position },
        }
      : null;

    const worldGenVersion = Math.max(
      DEFAULT_WORLD_GEN_VERSION,
      Number(nodes[0]?.state?.worldState?.genVersion) || Wilds.World?.GEN_VERSION || DEFAULT_WORLD_GEN_VERSION
    );

    const snapshot = {
      schemaVersion: SAVE_SCHEMA_VERSION,
      worldGenVersion,
      sessionMode: game.sessionMode || "survival",
      gameMode: game.gameMode || "survival",
      seed: game.seed,
      seedText: game.seedText || "",
      weatherSeed: game.weatherSeed ?? null,
      clock: {
        day: game.clock?.day || 1,
        time: game.clock?.time || 0,
      },
      elapsed: game.elapsed || 0,
      skillTime: game.skillTime || 0,
      reviveReady: game.reviveReady || 0,
      satietyGraceRemaining: game.satietyGraceRemaining ?? Wilds.CONFIG.SATIETY_GRACE_HOURS,
      firstNightLucianSpawned: Boolean(game.firstNightLucianSpawned),
      firstNightLucianHour: game.firstNightLucianHour ?? 21,
      lucianSpawnNights: game.lucianSpawnNights ? [...game.lucianSpawnNights] : [],
      isDead: Boolean(game.isDead),
      mountedCamelId: game.mountedCamelId ?? null,
      baseRespawn: game.baseRespawn ? { ...game.baseRespawn } : null,
      lastDeath: game.lastDeath ? { ...game.lastDeath } : null,
      respawn,
      caveDeath,
      lastPlayerSafe: game.lastPlayerSafe ? { ...game.lastPlayerSafe } : { x: p.x, y: p.y },
      heldSlotIndex: Number.isInteger(game.heldSlotIndex) ? game.heldSlotIndex : 0,
      skillKeyPreferences: game.skillKeyPreferences ? [...game.skillKeyPreferences.entries()] : [],
      skillReadyAtByItem: game.skillReadyAtByItem ? [...game.skillReadyAtByItem.entries()] : [],
      placedObjectSequence: game.placedObjectSequence || 0,
      dropSequence: game.dropSequence || 0,
      mobSequence: game.mobSequence || 0,
      packSequence: game.packSequence || 0,
      playerDisguise: game.playerDisguise || null,
      stormLightning: game.stormLightning ? { ...game.stormLightning } : null,
      nextLightningIn: Number.isFinite(game.nextLightningIn) ? game.nextLightningIn : 4,
      player,
      inventory: {
        equipment: (game.inventory?.equipment || []).map(serializeStack),
        backpack: (game.inventory?.backpack || []).map(serializeStack),
        accessories: (game.inventory?.accessories || []).map(serializeStack),
      },
      summoner: game.summoner
        ? {
            selection: game.summoner.selection || "flash",
            time: game.summoner.time || 0,
            heal: game.summoner.heal ? { ...game.summoner.heal } : null,
            barrierUntil: game.summoner.barrierUntil || 0,
            ghostUntil: game.summoner.ghostUntil || 0,
          }
        : null,
      currentNodeIndex,
      nodes,
    };

    const surfaceExplored = nodes[0]?.state?.explored;
    let exploredCount = 0;
    if (surfaceExplored?.kind === "keys") exploredCount = surfaceExplored.data.length;
    else if (nodes[0] && currentNodeIndex === 0 && game.explored) exploredCount = game.explored.size || 0;
    else if (surfaceExplored?.kind === "chunks" && Wilds.ExploredChunks) {
      exploredCount = new Wilds.ExploredChunks().importChunks(surfaceExplored.data).size;
    }

    const nowMs = Date.now();
    const record = {
      id: meta.id || game.currentSaveId || makeId("save"),
      name: (meta.name ?? game.currentSaveName ?? "").trim() || "荒野世界",
      sessionMode: snapshot.sessionMode,
      gameMode: snapshot.gameMode,
      seed: snapshot.seed,
      seedText: snapshot.seedText,
      schemaVersion: SAVE_SCHEMA_VERSION,
      worldGenVersion,
      createdAt: meta.createdAt || game.currentSaveCreatedAt || nowMs,
      updatedAt: nowMs,
      summary: {
        day: snapshot.clock.day,
        timeFormatted: game.clock?.formatTime ? game.clock.formatTime() : "06:00",
        phaseLabel: game.clock?.phase?.label || "清晨",
        health: Math.round(player.health),
        maxHealth: Math.round(player.maxHealth),
        depth: nodes[currentNodeIndex]?.depth || 0,
        exploredCount,
        backupCount: meta.backupCount ?? 0,
      },
      snapshot,
    };
    return record;
  }

  function migrateSnapshot(rawSnapshot, options = {}) {
    const snapshot = deepClone(rawSnapshot);
    const items = options.items || Wilds.ITEMS || {};
    const mobTypes = options.mobTypes || Wilds._game?.MOB_TYPES || null;
    const migrations = { ...ITEM_MIGRATION_MAP, ...(options.itemMigrations || {}) };
    let removedItems = 0;
    let removedMobs = 0;

    const remapId = (id) => {
      if (!id) return null;
      let cur = String(id);
      const seen = new Set();
      while (Object.hasOwn(migrations, cur) && !seen.has(cur)) {
        seen.add(cur);
        cur = migrations[cur];
      }
      return cur;
    };

    const cleanStack = (stack) => {
      if (!stack || !stack.itemId) return null;
      const mapped = remapId(stack.itemId);
      const def = mapped ? items[mapped] : null;
      if (!def) {
        removedItems += 1;
        return null;
      }
      const next = {
        itemId: mapped,
        count: Math.max(1, Number(stack.count) || 1),
      };
      if (Number.isFinite(stack.durability)) {
        next.durability = def.maxDurability > 0 ? Math.min(def.maxDurability, Math.max(0, stack.durability)) : stack.durability;
      }
      if (Number.isFinite(stack.skillReadyAt)) next.skillReadyAt = stack.skillReadyAt;
      return next;
    };

    if (snapshot.inventory) {
      for (const area of ["equipment", "backpack", "accessories"]) {
        if (Array.isArray(snapshot.inventory[area])) {
          snapshot.inventory[area] = snapshot.inventory[area].map(cleanStack);
        }
      }
    }

    if (Array.isArray(snapshot.skillKeyPreferences)) {
      const cleaned = [];
      for (const [id, code] of snapshot.skillKeyPreferences) {
        const mapped = remapId(id);
        if (mapped && items[mapped]) cleaned.push([mapped, code]);
      }
      snapshot.skillKeyPreferences = cleaned;
    }

    if (Array.isArray(snapshot.skillReadyAtByItem)) {
      const cleaned = [];
      for (const [id, at] of snapshot.skillReadyAtByItem) {
        const mapped = remapId(id);
        if (mapped && items[mapped]) cleaned.push([mapped, at]);
      }
      snapshot.skillReadyAtByItem = cleaned;
    }

    snapshot.dropSequence = Number(snapshot.dropSequence) || 0;
    for (const node of snapshot.nodes || []) {
      const state = node?.state;
      if (!state) continue;

      if (Array.isArray(state.drops)) {
        const nextDrops = [];
        for (const drop of state.drops) {
          const mapped = remapId(drop?.itemId);
          if (!mapped || !items[mapped]) {
            removedItems += 1;
            continue;
          }
          nextDrops.push({ ...drop, itemId: mapped });
        }
        state.drops = nextDrops;
      }

      if (Array.isArray(state.placedObjects)) {
        const nextObjects = [];
        for (const obj of state.placedObjects) {
          const mapped = remapId(obj?.itemId);
          const def = mapped ? items[mapped] : null;
          if (!def) {
            removedItems += 1;
            // Preserve valid items stored inside a deprecated container by spilling them as drops.
            if (Array.isArray(obj?.storage)) {
              for (const slot of obj.storage) {
                const salvaged = cleanStack(slot);
                if (salvaged) {
                  (state.drops ||= []).push({
                    id: ++snapshot.dropSequence,
                    itemId: salvaged.itemId,
                    count: salvaged.count,
                    durability: salvaged.durability,
                    skillReadyAt: salvaged.skillReadyAt,
                    tx: obj.tx,
                    ty: obj.ty,
                    x: (obj.tx + 0.5) * Wilds.CONFIG.TILE_SIZE,
                    y: (obj.ty + 0.5) * Wilds.CONFIG.TILE_SIZE,
                    armed: true,
                    ageMs: 0,
                    remainingMs: Wilds.CONFIG.DROP_LIFETIME_MS,
                  });
                }
              }
            }
            continue;
          }
          const nextObj = { ...obj, itemId: mapped };
          if (def.placeType) nextObj.type = def.placeType;
          if (Array.isArray(obj.storage)) nextObj.storage = obj.storage.map(cleanStack);
          nextObjects.push(nextObj);
        }
        state.placedObjects = nextObjects;
      }

      if (Array.isArray(state.farm)) {
        const nextFarm = [];
        for (const [k, plot] of state.farm) {
          if (!plot) continue;
          if (plot.crop) {
            const mappedCrop = remapId(plot.crop);
            if (!mappedCrop || !items[mappedCrop]) {
              removedItems += 1;
              if (plot.soil) nextFarm.push([k, { tx: plot.tx, ty: plot.ty, soil: true, wet: Boolean(plot.wet), dryAge: plot.dryAge || 0 }]);
              continue;
            }
            nextFarm.push([k, { ...plot, crop: mappedCrop }]);
          } else {
            nextFarm.push([k, { ...plot }]);
          }
        }
        state.farm = nextFarm;
      }

      if (Array.isArray(state.mobs) && mobTypes) {
        const nextMobs = [];
        for (const mob of state.mobs) {
          if (!mob || !mobTypes[mob.type]) {
            removedMobs += 1;
            continue;
          }
          nextMobs.push(mob);
        }
        state.mobs = nextMobs;
      }
    }

    snapshot.schemaVersion = SAVE_SCHEMA_VERSION;
    return { snapshot, removedItems, removedMobs };
  }

  function restoreWorldNode(nodeData, currentVersion) {
    const rawWorld = nodeData.depth === 0
      ? Wilds.World.createWorld(nodeData.seed, null, {
          ...(nodeData.state?.worldState || {}),
          genVersion: currentVersion,
        })
      : nodeData.kind === "desert_well" && Wilds.Caves?.generateDesertWell
        ? Wilds.Caves.generateDesertWell(nodeData.seed, nodeData.depth)
        : Wilds.Caves.generate(nodeData.seed, nodeData.depth, Boolean(nodeData.debug), {
            theme: nodeData.theme || null,
          });
    if (nodeData.depth > 0 && nodeData.state?.worldState && typeof rawWorld.importState === "function") {
      rawWorld.importState(nodeData.state.worldState);
    }
    const levelState = Wilds.LevelState.create(rawWorld);
    const savedState = nodeData.state || {};
    const refTime = performance.now() - (nodeData.leftAgeMs || 0);

    if (Array.isArray(savedState.instantiatedStructures)) {
      levelState.instantiatedStructures = new Set(savedState.instantiatedStructures);
    }
    if (Array.isArray(savedState.desertVaults)) {
      levelState.desertVaults = new Map(savedState.desertVaults.map(([k, v]) => [k, { ...v }]));
    }
    if (Array.isArray(savedState.farmTrees)) {
      for (const entry of savedState.farmTrees) {
        if (Array.isArray(entry)) {
          const [k, feat] = entry;
          if (typeof levelState.farmTrees.set === "function") levelState.farmTrees.set(k, Number(feat) || Wilds.FEATURE.TREE);
          else levelState.farmTrees.add(k);
        } else if (typeof entry === "string") {
          if (typeof levelState.farmTrees.set === "function") levelState.farmTrees.set(entry, Wilds.FEATURE.TREE);
          else levelState.farmTrees.add(entry);
        }
      }
    }
    if (Array.isArray(savedState.farmVisited)) {
      for (const k of savedState.farmVisited) levelState.farmVisited.add(k);
    }
    if (Array.isArray(savedState.farm)) {
      for (const [k, plot] of savedState.farm) levelState.farm.set(k, { ...plot });
    }
    levelState.lastRiceScan = savedState.lastRiceScan ? { ...savedState.lastRiceScan } : null;

    if (savedState.explored?.kind === "chunks" && typeof levelState.explored.importChunks === "function") {
      levelState.explored.importChunks(savedState.explored.data);
    } else if (Array.isArray(savedState.explored?.data)) {
      for (const key of savedState.explored.data) levelState.explored.add(key);
    } else if (Array.isArray(savedState.explored)) {
      for (const key of savedState.explored) levelState.explored.add(key);
    }
    levelState.lastExploredTileX = savedState.lastExploredTileX ?? null;
    levelState.lastExploredTileY = savedState.lastExploredTileY ?? null;
    levelState.lastExploredRadius = savedState.lastExploredRadius ?? null;

    for (const savedObj of savedState.placedObjects || []) {
      const obj = {
        id: savedObj.id,
        type: savedObj.type,
        itemId: savedObj.itemId,
        tx: savedObj.tx,
        ty: savedObj.ty,
        tiles: Array.isArray(savedObj.tiles) ? savedObj.tiles.map((t) => ({ tx: t.tx, ty: t.ty })) : [{ tx: savedObj.tx, ty: savedObj.ty }],
        storageKey: savedObj.storageKey,
        open: Boolean(savedObj.open),
        storage: Array.isArray(savedObj.storage) ? savedObj.storage.map((s) => (s ? { ...s } : null)) : null,
        fuel: savedObj.fuel !== undefined ? savedObj.fuel : null,
      };
      if (savedObj.indestructible) obj.indestructible = true;
      if (savedObj.activated) obj.activated = true;
      if (savedObj.locked) obj.locked = true;
      if (savedObj.vaultId) obj.vaultId = savedObj.vaultId;
      if (savedObj.altarStyle) obj.altarStyle = savedObj.altarStyle;
      if (Number.isInteger(savedObj.altarDx)) obj.altarDx = savedObj.altarDx;
      if (Number.isInteger(savedObj.altarDy)) obj.altarDy = savedObj.altarDy;
      if (Number.isInteger(savedObj.altarCenterTx)) obj.altarCenterTx = savedObj.altarCenterTx;
      if (Number.isInteger(savedObj.altarCenterTy)) obj.altarCenterTy = savedObj.altarCenterTy;
      if (savedObj.altarBrazier) obj.altarBrazier = true;
      if (savedObj.floorStyle) obj.floorStyle = savedObj.floorStyle;
      if (savedObj.active) {
        obj.active = true;
        obj.activatedAt = Number.isFinite(savedObj.activatedAtAgeMs) ? refTime - savedObj.activatedAtAgeMs : refTime;
      }
      levelState.placedObjects.set(obj.storageKey, obj);
      for (const tile of obj.tiles) {
        const k = tile.tx + "," + tile.ty;
        const previous = levelState.placedObjectTiles.get(k);
        const occupants = previous instanceof Set ? previous : new Set(previous ? [previous] : []);
        occupants.add(obj);
        levelState.placedObjectTiles.set(k, occupants);
      }
      if (obj.type === "respawn_stele" && obj.active) {
        levelState.activeRespawnSteles.add(obj);
      }
    }

    if (levelState.world?.dungeon && savedState.dungeonRefs) {
      levelState.world.dungeon.cage = savedState.dungeonRefs.cageKey
        ? levelState.placedObjects.get(savedState.dungeonRefs.cageKey) || null
        : null;
      levelState.world.dungeon.chest = savedState.dungeonRefs.chestKey
        ? levelState.placedObjects.get(savedState.dungeonRefs.chestKey) || null
        : null;
    }

    const mobTypes = Wilds._game?.MOB_TYPES || {};
    for (const m of savedState.mobs || []) {
      const def = mobTypes[m.type];
      if (!def) continue;
      const maxHealth = def.maxHealth ?? m.maxHealth;
      levelState.mobs.push({
        id: m.id,
        type: m.type,
        name: (m.type === "wolf" && m.tamed) ? "狗" : (m.name || def.name),
        monster: Boolean(def.monster),
        aquatic: Boolean(def.aquatic),
        amphibious: Boolean(def.amphibious),
        provoked: Boolean(m.provoked),
        maxHealth,
        health: Math.max(0, Math.min(maxHealth, Number(m.health) || maxHealth)),
        speed: def.speed ?? m.speed,
        x: m.x,
        y: m.y,
        lastSafeX: Number.isFinite(m.lastSafeX) ? m.lastSafeX : m.x,
        lastSafeY: Number.isFinite(m.lastSafeY) ? m.lastSafeY : m.y,
        dirX: m.dirX || 0,
        dirY: m.dirY || 0,
        nextDecisionAt: m.nextDecisionRemainingMs > 0 ? refTime + m.nextDecisionRemainingMs : 0,
        fleeUntil: m.fleeRemainingMs > 0 ? refTime + m.fleeRemainingMs : 0,
        attackAt: m.attackRemainingMs > 0 ? refTime + m.attackRemainingMs : 0,
        aggro: Boolean(m.aggro),
        manureHoursRemaining: m.manureHoursRemaining ?? null,
        jumpCooldown: m.jumpCooldown || 0,
        jump: null,
        blinkCooldown: m.blinkCooldown || 0,
        blinkRetry: m.blinkRetry || 0,
        blinkFlash: m.blinkFlash || 0,
        laughCooldown: m.laughCooldown || 0,
        laughTimer: m.laughTimer || 0,
        fireBreathCooldown: m.fireBreathCooldown || 0,
        fireBreath: null,
        oxygen: m.oxygen ?? Wilds.CONFIG.OXYGEN_MAX,
        maxOxygen: m.maxOxygen ?? Wilds.CONFIG.OXYGEN_MAX,
        deepWaterEscape: Boolean(m.deepWaterEscape),
        portalLandEscape: Boolean(m.portalLandEscape),
        beached: Boolean(m.beached),
        portalFrozen: false,
        portalOwner: null,
        waterDeathRemaining: m.waterDeathRemaining ?? null,
        waterDeathSource: m.waterDeathSource ?? null,
        fromCage: m.fromCage,
        firstNightHunter: Boolean(m.firstNightHunter),
        approachingPlayer: Boolean(m.approachingPlayer),
        approachDecisionAt: m.approachDecisionRemainingMs > 0 ? refTime + m.approachDecisionRemainingMs : 0,
        approachDetourUntil: m.approachDetourRemainingMs > 0 ? refTime + m.approachDetourRemainingMs : 0,
        approachDetourSign: m.approachDetourSign || 0,
        summonerIgnite: m.summonerIgnite ? { ...m.summonerIgnite } : null,
        summonerWeakUntil: m.summonerWeakUntil || 0,
        tamed: Boolean(m.tamed),
        staying: Boolean(m.staying),
        saddled: Boolean(m.saddled),
        plowed: Boolean(m.plowed),
        packId: m.packId ?? null,
        cactusAvoid: null,
        cactusDetour: null,
        nextCactusAt: 0,
        nextMatAt: 0,
        vaultId: m.vaultId ?? null,
        bossDormant: Boolean(m.bossDormant),
        bossHomeX: Number.isFinite(m.bossHomeX) ? m.bossHomeX : null,
        bossHomeY: Number.isFinite(m.bossHomeY) ? m.bossHomeY : null,
        chargeCooldown: m.chargeCooldown || 0,
        stunRemaining: m.stunRemaining || 0,
        shellUntil: m.shellRemainingMs > 0 ? refTime + m.shellRemainingMs : 0,
        crabFleeUntil: m.crabFleeRemainingMs > 0 ? refTime + m.crabFleeRemainingMs : 0,
        puffed: m.puffedRemainingMs > 0,
        puffedUntil: m.puffedRemainingMs > 0 ? refTime + m.puffedRemainingMs : 0,
        colorVariant: Number.isFinite(m.colorVariant) ? m.colorVariant : 0,
        swordDash: null,
        swordDashCooldown: m.swordDashCooldown || 0,
        preyHuntCooldownHours: Math.max(0, Number(m.preyHuntCooldownHours) || 0),
        preyHuntQuota: m.preyHuntQuota > 0
          ? m.preyHuntQuota
          : ((m.type === "shark" || m.type === "swordfish" || m.type === "anglerfish") ? (Math.random() < 0.5 ? 1 : 2) : 0),
        preyAttackedIds: Array.isArray(m.preyAttackedIds) ? m.preyAttackedIds.slice() : [],
        rattleWarning: Boolean(m.rattleWarning),
        rattleLeapCooldown: m.rattleLeapCooldown || 0,
        slowFactor: m.slowFactor ?? 1,
        slowUntil: m.slowRemainingMs > 0 ? refTime + m.slowRemainingMs : 0,
        fuseRemaining: m.fuseRemaining ?? null,
        recentDamageLog: [],
        hitFlashUntil: m.hitFlashRemainingMs > 0 ? refTime + m.hitFlashRemainingMs : 0,
        dying: false,
        deathStartedAt: 0,
        deathDuration: Wilds._game?.MOB_DEATH_ANIMATION_MS || 800,
      });
    }

    for (const d of savedState.drops || []) {
      levelState.drops.push({
        id: d.id,
        itemId: d.itemId,
        count: d.count,
        durability: d.durability,
        skillReadyAt: d.skillReadyAt,
        tx: d.tx,
        ty: d.ty,
        x: d.x,
        y: d.y,
        attracting: false,
        pullProgress: 0,
        armed: Boolean(d.armed),
        createdAt: refTime - (d.ageMs || 0),
        expiresAt: refTime + (Number.isFinite(d.remainingMs) ? d.remainingMs : Wilds.CONFIG.DROP_LIFETIME_MS),
      });
    }

    levelState.mobSpawnTimer = Number.isFinite(savedState.mobSpawnTimer) ? savedState.mobSpawnTimer : 0.8;
    return levelState;
  }

  function restoreGame(game, record, options = {}) {
    const rawSnapshot = record?.snapshot || record;
    const { snapshot, removedItems, removedMobs } = migrateSnapshot(rawSnapshot, options);
    const now = performance.now();
    const currentGenVersion = Math.max(
      DEFAULT_WORLD_GEN_VERSION,
      Number(options.currentGenVersion) || Wilds.World?.GEN_VERSION || DEFAULT_WORLD_GEN_VERSION
    );

    game.paused = false;
    if (game.pauseOverlay) game.pauseOverlay.hidden = true;
    game.sessionMode = snapshot.sessionMode === "creative" ? "creative" : snapshot.sessionMode === "hardcore" ? "hardcore" : "survival";
    game.gameMode = snapshot.gameMode === "creative" ? "creative" : snapshot.gameMode === "hardcore" ? "hardcore" : "survival";
    game.seed = snapshot.seed >>> 0;
    game.seedText = snapshot.seedText || "";
    game.weatherSeed = snapshot.weatherSeed ?? null;
    game.currentSaveId = record?.id || game.currentSaveId || null;
    game.currentSaveName = record?.name || game.currentSaveName || "荒野世界";
    game.currentSaveCreatedAt = record?.createdAt || Date.now();
    game.autoSaveElapsed = 0;

    game.inventory = new Wilds.Inventory();
    game.inventory.creative = game.isCreative();
    for (const area of ["equipment", "backpack", "accessories"]) {
      const savedSlots = snapshot.inventory?.[area] || [];
      const target = game.inventory.getSlots(area);
      for (let i = 0; i < target.length; i += 1) {
        target[i] = savedSlots[i] ? { ...savedSlots[i] } : null;
      }
    }

    const nodeEntries = snapshot.nodes?.length ? snapshot.nodes : [];
    const currentIdx = Math.max(0, Math.min(nodeEntries.length - 1, Number(snapshot.currentNodeIndex) || 0));
    const treeNodes = nodeEntries.map((nd) => ({
      seed: nd.seed,
      debug: Boolean(nd.debug),
      kind: nd.kind || null,
      theme: nd.theme || null,
      depth: nd.depth || 0,
      parent: null,
      returnDoor: nd.returnDoor ? { ...nd.returnDoor } : null,
      children: new Map(),
      hour: nd.hour || 0,
      left: now - (nd.leftAgeMs || 0),
      skillTime: nd.skillTime || 0,
      state: restoreWorldNode(nd, currentGenVersion),
    }));

    for (let i = 0; i < treeNodes.length; i += 1) {
      const nd = nodeEntries[i];
      if (nd.parentIndex >= 0 && treeNodes[nd.parentIndex]) {
        treeNodes[i].parent = treeNodes[nd.parentIndex];
      }
      for (const [doorKey, childIdx] of nd.children || []) {
        if (treeNodes[childIdx]) treeNodes[i].children.set(doorKey, treeNodes[childIdx]);
      }
    }

    const activeNode = treeNodes[currentIdx];
    Wilds.LevelState.apply(game, activeNode.state);
    if (treeNodes[0]?.state?.world && Wilds.Caves?.surfaceDoors) {
      const surfaceWorld = treeNodes[0].state.world;
      const surfaceFarm = treeNodes[0].state.farm;
      const surfacePlaced = treeNodes[0].state.placedObjects;
      const surfaceTiles = treeNodes[0].state.placedObjectTiles;
      surfaceWorld.entranceAt = Wilds.Caves.surfaceDoors({
        world: surfaceWorld,
        seedText: game.seedText,
        farm: surfaceFarm,
        objectsAt: (tx, ty) => {
          const key = tx + "," + ty;
          const indexed = surfaceTiles.get(key);
          const anchor = surfacePlaced.get(key);
          const list = [];
          if (indexed instanceof Set) list.push(...indexed);
          else if (indexed) list.push(indexed);
          if (anchor && !list.includes(anchor)) list.push(anchor);
          return list;
        },
      });
    }

    if (Wilds.Caves) {
      const activeEntranceAt = game.world?.entranceAt;
      const caves = new Wilds.Caves.CaveTree(game);
      caves.nodes = treeNodes;
      caves.current = activeNode;
      if (snapshot.caveDeath && treeNodes[snapshot.caveDeath.nodeIndex]) {
        caves.death = {
          node: treeNodes[snapshot.caveDeath.nodeIndex],
          position: { ...snapshot.caveDeath.position },
        };
      }
      if (currentIdx === 0 && Wilds.Caves.surfaceDoors) {
        game.world.entranceAt = Wilds.Caves.surfaceDoors(game);
      } else if (activeEntranceAt) {
        game.world.entranceAt = activeEntranceAt;
      }
      game.caves = caves;
    } else {
      game.caves = null;
    }

    const spawnWorld = treeNodes[0]?.state?.world?.findSpawn
      ? treeNodes[0].state.world
      : (game.world?.findSpawn ? game.world : {
          findSpawn: () => ({ tx: 0, ty: 0 }),
          terrainAt: (...args) => game.world.terrainAt(...args),
          waterDepthAt: (...args) => game.world.waterDepthAt?.(...args) ?? 0,
        });
    game.player = new Wilds.Player(spawnWorld);
    game.player.world = game.world;
    const sp = snapshot.player || {};
    game.player.x = Number.isFinite(sp.x) ? sp.x : game.player.x;
    game.player.y = Number.isFinite(sp.y) ? sp.y : game.player.y;
    game.player.facing = sp.facing || "down";
    game.player.maxHealth = sp.maxHealth || Wilds.CONFIG.HEALTH_MAX;
    game.player.health = Number.isFinite(sp.health) ? sp.health : game.player.maxHealth;
    game.player.maxOxygen = sp.maxOxygen || Wilds.CONFIG.OXYGEN_MAX;
    game.player.oxygen = Number.isFinite(sp.oxygen) ? sp.oxygen : game.player.maxOxygen;
    game.player.maxSatiety = sp.maxSatiety || Wilds.CONFIG.SATIETY_MAX;
    game.player.satiety = Number.isFinite(sp.satiety) ? sp.satiety : game.player.maxSatiety;
    game.player.creative = game.isCreative();
    game.player.fastTravel = Boolean(sp.fastTravel && game.player.creative);
    game.player.manureDietHours = sp.manureDietHours || 0;
    game.player.poisonRemainingHours = sp.poisonRemainingHours || 0;
    game.player.poisonDamageRemaining = sp.poisonDamageRemaining || 0;
    game.player.poisonSources = Array.isArray(sp.poisonSources) ? deepClone(sp.poisonSources) : [];
    game.player.slowRemainingHours = sp.slowRemainingHours || 0;
    game.player.speedFactor = sp.speedFactor ?? 1;
    game.player.hallucinationRemainingHours = sp.hallucinationRemainingHours || 0;
    game.player.mushroomHallucinationHours = sp.mushroomHallucinationHours || 0;
    game.hallucinationPhantoms = [];
    game.player.satietyLockHours = sp.satietyLockHours || 0;
    game.player.speedBoostRemainingHours = sp.speedBoostRemainingHours || 0;
    game.player.speedBoostFactor = sp.speedBoostFactor ?? 1;
    game.player.stunRemaining = sp.stunRemaining || 0;
    game.player.deathCause = sp.deathCause ? deepClone(sp.deathCause) : null;
    game.player.revival = sp.revivalRemainingMs > 0
      ? { start: now - (3000 - sp.revivalRemainingMs), duration: 3000, progress: (3000 - sp.revivalRemainingMs) / 3000 }
      : null;
    game.mountedCamelId = snapshot.mountedCamelId ?? null;
    game.explosionEffects = [];
    game.hammerCharge = null;
    game.nextCactusDamageAt = 0;
    game.player.isBlockedTile = (tx, ty) => game.isGroundBlockedForCreature(tx, ty);
    game.player.isSupportedTile = (tx, ty) => game.hasWaterSupport(tx, ty);
    game.player.isBlockedArea = (l, t, r, b) => game.groundAreaBlocked(l, t, r, b) ||
      (Boolean(game.mountedCamelId) && Boolean(game.areaTouchesDeepWaterForMount?.(l, t, r, b)));
    game.player.isBlockedByMob = (x, y) => Boolean(game.stepBlockedByPlayerMobCollision?.(x, y));
    game.syncMountedCamel?.();
    if (game.bossBannerEl) game.bossBannerEl.hidden = true;
    game.syncBossUI?.();
    game.player.isDiving = game.player.waterDepth === 2;
    game.player.isWading = game.player.waterDepth === 1;
    game.lastPlayerSafe = snapshot.lastPlayerSafe ? { ...snapshot.lastPlayerSafe } : { x: game.player.x, y: game.player.y };

    game.clock.day = snapshot.clock?.day || 1;
    game.clock.time = Number.isFinite(snapshot.clock?.time) ? snapshot.clock.time : Wilds.CONFIG.GAME_START_HOUR * 3600;
    game.elapsed = snapshot.elapsed || 0;
    game.skillTime = snapshot.skillTime || 0;
    game.reviveReady = snapshot.reviveReady || 0;
    game.satietyGraceRemaining = snapshot.satietyGraceRemaining ?? Wilds.CONFIG.SATIETY_GRACE_HOURS;
    game.firstNightLucianSpawned = Boolean(snapshot.firstNightLucianSpawned);
    game.firstNightLucianHour = snapshot.firstNightLucianHour ?? 21;
    game.lucianSpawnNights = new Set(snapshot.lucianSpawnNights || []);
    let maxObjId = snapshot.placedObjectSequence || 0;
    for (const obj of activeNode.state.placedObjects.values()) {
      if (obj.id > maxObjId) maxObjId = obj.id;
    }
    game.placedObjectSequence = maxObjId;
    game.dropSequence = snapshot.dropSequence || 0;
    let maxMobId = snapshot.mobSequence || 0;
    for (const mob of activeNode.state.mobs || []) {
      if (mob.id > maxMobId) maxMobId = mob.id;
    }
    game.mobSequence = maxMobId;
    game.packSequence = snapshot.packSequence || 0;
    game.playerDisguise = snapshot.playerDisguise || null;
    game.stormLightning = snapshot.stormLightning ? { ...snapshot.stormLightning } : null;
    game.nextLightningIn = Number.isFinite(snapshot.nextLightningIn) ? snapshot.nextLightningIn : 4;
    game.skillKeyPreferences = new Map(snapshot.skillKeyPreferences || []);
    game.skillReadyAtByItem = new Map(snapshot.skillReadyAtByItem || []);
    game.heldSlotIndex = Number.isInteger(snapshot.heldSlotIndex) ? snapshot.heldSlotIndex : 0;

    game.summoner = new Wilds.SummonerBracelet(game);
    if (snapshot.summoner) {
      game.summoner.selection = snapshot.summoner.selection || "flash";
      game.summoner.time = snapshot.summoner.time || 0;
      game.summoner.heal = snapshot.summoner.heal ? { ...snapshot.summoner.heal } : null;
      game.summoner.barrierUntil = snapshot.summoner.barrierUntil || 0;
      game.summoner.ghostUntil = snapshot.summoner.ghostUntil || 0;
      game.summoner.syncPlayerBuffs();
    }

    game.mapTerrainVersion = (game.mapTerrainVersion || 0) + 1;
    game.activeVolleyCasts = [];
    game.portalEffects = [];
    game.portalSequence = 0;
    game.waterEffects = [];
    game.waterJet = null;
    game.desertVfx = [];
    game.combatMusicUntil = 0;
    if (!game.world?.depth && game.desertVaults?.size && game.player && !game.isDead) {
      for (const vault of game.desertVaults.values()) {
        if (vault.state === "active" && game.isInsideDesertVault?.(vault, game.player.tileX, game.player.tileY)) {
          vault.trappedPlayer = true;
        }
      }
    }
    game.renderer?.setWorld(game.world);
    game.invalidateRooms?.();
    game.setCameraLocked?.(true);
    game.closeGamePanels?.();
    game.closeSleep?.();
    game.clearFoodPress?.();
    game.releaseMiningPointer?.();
    game.cancelMining?.();
    game.keys?.clear();

    game.baseRespawn = snapshot.baseRespawn ? { ...snapshot.baseRespawn } : null;
    game.lastDeath = snapshot.lastDeath ? { ...snapshot.lastDeath } : null;
    game.isDead = Boolean(snapshot.isDead);
    game.respawn = snapshot.respawn
      ? {
          tx: snapshot.respawn.tx,
          ty: snapshot.respawn.ty,
          viaDoor: Boolean(snapshot.respawn.viaDoor),
          node: snapshot.respawn.nodeIndex >= 0 ? treeNodes[snapshot.respawn.nodeIndex] || null : null,
        }
      : null;

    if (game.isDead && !game.player.revival && game.deathOverlay) {
      if (game.deathTitle) game.deathTitle.textContent = game.deathReasonText();
      const canRespawn = Boolean(game.respawn);
      if (game.deathHint) game.deathHint.hidden = !canRespawn;
      if (game.respawnButton) game.respawnButton.hidden = !canRespawn;
      if (game.deathNoRespawn) game.deathNoRespawn.hidden = canRespawn;
      if (game.deathNewGameBtn) game.deathNewGameBtn.hidden = canRespawn;
      game.deathOverlay.hidden = false;
      if (game.bagButton) game.bagButton.disabled = true;
    } else {
      game.closeDeath?.();
    }

    game.updateExplored?.();
    game.swapSelection = null;
    game.renderInventory?.();
    game.syncHeldStats?.();
    game.lastTileX = null;
    game.lastTileY = null;
    game.lastTerrain = null;
    game.lastClockText = null;
    game.lastClockDay = null;
    game.lastClockPhase = null;
    if (game.seedCode) game.seedCode.textContent = game.seedText;
    game.updateModeUI?.();
    game.syncHud?.(true);
    game.drawMinimap?.();

    return { removedItems, removedMobs };
  }

  const SaveStore = createSaveStore();

  globalThis.Wilds = Object.assign(globalThis.Wilds || {}, {
    SaveStore,
    SaveCodec: Object.freeze({
      SCHEMA_VERSION: SAVE_SCHEMA_VERSION,
      ITEM_MIGRATION_MAP,
      serializeGame,
      migrateSnapshot,
      restoreGame,
    }),
    createSaveStore,
    createMemorySaveBackend: createMemoryBackend,
  });
})();
