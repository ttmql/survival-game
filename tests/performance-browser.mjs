// Fixed-seed performance scenarios. Run with run-browser-test.ps1 -CheckScript performance-browser.mjs.
// Set WILDS_PERF_SOAK_SECONDS to sample retained heap while alternating camera views.
import assert from "node:assert/strict";

const port = Number(process.argv[2]), url = process.argv[3];
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
let targets;
for (let i = 0; i < 50; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); break; } catch { await delay(200); }
}
const ws = new WebSocket(targets.find(t => t.type === "page").webSocketDebuggerUrl);
await new Promise(resolve => ws.addEventListener("open", resolve, { once: true }));
let seq = 0; const pending = new Map(), errors = [];
ws.addEventListener("message", e => {
  const m = JSON.parse(e.data);
  if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.text);
  if (pending.has(m.id)) { const { resolve, reject } = pending.get(m.id); pending.delete(m.id); m.error ? reject(m.error) : resolve(m.result); }
});
function send(method, params = {}) { return new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); }); }
async function evaluate(expression) {
  const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true });
  if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}
function summarize(samples) {
  const sorted = samples.slice().sort((a, b) => a - b);
  const percentile = fraction => Number(sorted[Math.ceil(sorted.length * fraction) - 1].toFixed(2));
  return { median: percentile(0.5), p95: percentile(0.95) };
}

async function usedHeapMiB() {
  const { metrics } = await send("Performance.getMetrics");
  const bytes = metrics.find(item => item.name === "JSHeapUsedSize")?.value;
  return Number((bytes / 1048576).toFixed(2));
}

async function measure(name, hour, frames, { input = false, sceneOnly = false } = {}) {
  await evaluate(`(() => {
    const g = wildsGame;
    g.clock.setTimeOfDay(${hour});
    g.perf = { warmup: 3, wanted: ${frames}, frames: [], render: [], farming: [], movement: [], projectiles: [], fixtureCounts: [], input: [],
      sceneOnly: ${sceneOnly}, previous: 0, farmMs: 0, movementMs: 0, projectileMs: 0, fixtures: 0 };
  })()`);
  if (input) {
    for (let i = 0; i < 3; i++) {
      await send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyP", key: "p" });
      await send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyP", key: "p" });
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 740 + i, y: 420 });
      await send("Input.dispatchMouseEvent", { type: "mousePressed", button: "right", clickCount: 1, x: 740 + i, y: 420 });
      await send("Input.dispatchMouseEvent", { type: "mouseReleased", button: "right", clickCount: 1, x: 740 + i, y: 420 });
    }
  }
  const result = await evaluate(`new Promise((resolve, reject) => {
    const check = () => {
      const g = wildsGame, p = g.perf;
      if (p.render.length < p.wanted) return requestAnimationFrame(check);
      clearTimeout(timeout);
      resolve({ ...p, placed: g.placedObjects.size, crops: g.farm.size });
    };
    const timeout = setTimeout(() => reject(new Error("Performance sample did not finish")), 24000);
    requestAnimationFrame(check);
  })`);
  assert.equal(result.render.length, frames);
  const report = {
    scenario: name, hour, placed: result.placed, crops: result.crops, samples: frames,
    renderMs: summarize(result.render), frameIntervalMs: summarize(result.frames),
    farmingMs: summarize(result.farming), fixtureCandidates: Math.max(...result.fixtureCounts),
    movementMs: summarize(result.movement), projectileMs: summarize(result.projectiles),
    inputDelayMs: Object.fromEntries([...new Set(result.input.map(item => item.type))].map(type =>
      [type, summarize(result.input.filter(item => item.type === type).map(item => item.delay))])),
    usedJsHeapMiB: await usedHeapMiB(),
  };
  console.log(JSON.stringify(report));
  return report;
}

try {
 const page = new URL(url);
 page.searchParams.set("seed", "12345678");
 await send("Page.enable");await send("Runtime.enable");await send("Performance.enable");
 await send("Page.navigate",{url:page.href});
 for(let i=0;i<100;i++){if(await evaluate("!!globalThis.wildsGame"))break;await delay(100);}
 await evaluate(`(() => {
   const g = wildsGame, r = g.renderer;
   g.beginGameFromStart();
   if (g.placedObjects.size < 2000 || g.farm.size < 1000) throw Error("Test village did not load");
   g.clock.update = () => {};
   g.updateSpawner = () => {};
   g.spawnFirstNightLucian = () => false;
   r.reduceMotion = true;
   const farming = g.updateFarming;
   g.updateFarming = function (dt) {
     if (this.perf?.sceneOnly) return;
     const start = performance.now();
     farming.call(this, dt);
     if (this.perf) this.perf.farmMs = performance.now() - start;
   };
   for (const [target, method, field, add] of [
     [g.player, "update", "movementMs", false], [g, "updateMobs", "movementMs", true],
     [g, "enforceGroundObstacleInvariant", "movementMs", true], [g, "updateProjectiles", "projectileMs", false],
   ]) {
     const step = target[method];
     target[method] = function (...args) {
       const start = performance.now();
       const result = step.apply(this, args);
       if (g.perf) g.perf[field] = (add ? g.perf[field] : 0) + performance.now() - start;
       return result;
     };
   }
   const drawFixtures = r.drawPlacedObjects;
   r.drawPlacedObjects = function (objects, ...args) {
     if (g.perf) g.perf.fixtures = objects.length;
     return drawFixtures.call(this, objects, ...args);
   };
   const render = r.render;
   r.render = function (...args) {
     const p = g.perf;
     if (!p || p.render.length >= p.wanted) return render.apply(this, args);
     const start = performance.now();
     const interval = p.previous ? start - p.previous : 0;
     p.previous = start;
     render.apply(this, args);
     if (p.warmup > 0) { p.warmup--; return; }
     p.frames.push(interval);
     p.render.push(performance.now() - start);
     p.farming.push(p.farmMs);
     p.movement.push(p.movementMs);
     p.projectiles.push(p.projectileMs);
     p.fixtureCounts.push(p.fixtures);
   };
   for (const type of ["keyup", "pointerdown"]) document.addEventListener(type, event => {
     if (g.perf) g.perf.input.push({type, delay: Math.max(0, performance.now() - event.timeStamp)});
   });
 })()`);
 await measure("village/live-day", 12, 30, { input: true });
 await measure("village/live-dusk", 19, 12, { input: true });
 await evaluate(`(() => {
   const g = wildsGame;
   for (const [type, x, y] of [["zombie", -5, 0], ["savage_archer", 0, 7], ["spider", 7, 0]]) g.spawnMob(type, x, y);
   for (let index = 0; index < 200; index++) {
     const x = -40 + (index % 20) * 8, y = -60 + Math.floor(index / 20) * 12;
     g.spawnProjectile("culling_bullet", "player", x, y, x + 60, y + 10, 10, 250, 240);
   }
 })()`);
 await measure("village/live-night-burst", 22, 12, { input: true });
 const sweep = await evaluate(`(() => {
   const g = wildsGame, saved = g.projectiles, samples = [];
   for (let i = 0; i < 200; i++) {
     const x = -300 + (i % 20) * 30, y = 360 + Math.floor(i / 20) * 20;
     g.spawnProjectile("arrow", "player", x, y, x + 80, y + 20, 0, 800, 240);
   }
   const batch = g.projectiles.splice(saved.length - 200);
   let remaining;
   try {
     for (let i = 0; i < 36; i++) {
       g.projectiles = batch.map(projectile => ({ ...projectile }));
       const start = performance.now();
       g.updateProjectiles(0.05);
       if (i >= 6) samples.push(performance.now() - start);
       remaining = g.projectiles.length;
     }
   } finally { g.projectiles = saved; }
   return { samples, remaining };
 })()`);
 console.log(JSON.stringify({ scenario: "village/projectile-sweep", projectiles: 200, remaining: sweep.remaining,
   projectileMs: summarize(sweep.samples) }));
 await evaluate(`(() => {
   const g = wildsGame;
   g.projectiles.length = 0; g.mobs.length = 0; g.drops.length = 0;
   g.player.health = g.player.maxHealth;
 })()`);
 const near = await measure("village/render-night", 22, 42, { sceneOnly: true });
 const fingerprint = () => evaluate(`(() => {
   const r = wildsGame.renderer, bytes = r.ctx.getImageData(0, 0, r.canvas.width, r.canvas.height).data;
   return bytes.reduce((hash, byte) => Math.imul(hash ^ byte, 16777619) >>> 0, 2166136261);
 })()`);
 const before = await fingerprint();
 await evaluate(`(() => {
   const g = wildsGame;
   for (let y = 400; y < 464; y++) for (let x = 400; x < 464; x++) {
     for (const id of ["wood_floor", "wall", (x + y) % 4 ? "roof" : "torch"]) {
       g.addPlacedObject(Wilds.ITEMS[id], x, y, [{tx: x, ty: y}]);
     }
   }
 })()`);
 const far = await measure("village/render-night-distant-buildings", 22, 42, { sceneOnly: true });
 const after = await fingerprint();
 assert.equal(after, before, "Distant buildings must not affect the visible scene");
 assert.equal(far.fixtureCandidates, near.fixtureCandidates, "Distant buildings must stay out of the draw list");
 console.log(JSON.stringify({sameScenePixels: before, addedDistantObjects: far.placed - near.placed}));
 const soakSeconds = Number(process.env.WILDS_PERF_SOAK_SECONDS || 0);
 if (Number.isFinite(soakSeconds) && soakSeconds > 0) {
   const retainedHeap = async () => {
     await send("HeapProfiler.collectGarbage");
     return usedHeapMiB();
   };
   const start = Date.now(), samples = [await retainedHeap()];
   const views = [[0, 0], [620, 480], [8340, 8060], [-440, -320]];
   for (let index = 0; Date.now() - start < soakSeconds * 1000; index++) {
     const [x, y] = views[index % views.length];
     await evaluate(`wildsGame.player.cameraOffset = { x: ${x}, y: ${y} }; true`);
     await delay(1000);
     if ((index + 1) % views.length === 0) samples.push(await retainedHeap());
   }
   await evaluate("wildsGame.player.cameraOffset = null; true");
   console.log(JSON.stringify({scenario: "village/camera-soak", seconds: soakSeconds, retainedHeapMiB: [...samples, await retainedHeap()]}));
 }
 const audioResult=await evaluate(`(async()=>{
 const a=Object.create(Wilds.AudioDirector.prototype);a.ctx=new AudioContext();await a.ctx.resume();
 a.musicGain=a.ctx.createGain();a.musicGain.gain.value=0;a.musicGain.connect(a.ctx.destination);a.sfxGain=a.musicGain;a.drumGain=a.musicGain;a.master=a.musicGain;a.muted=false;a.actionSounds={};
 a.noiseBuffer=a.ctx.createBuffer(1,4800,a.ctx.sampleRate);const now=a.ctx.currentTime;
 a.note(220,now,.1,'sine',.1,{fat:true});a.stringNote(220,now,.3,.1,0,'lead');a.pianoNote(220,now,.2,.1,0,'lead');a.malletNote(220,now,.2,.1,0,'lead');
 a.actionTone(220,.1,'sine',.1);a.noiseBurst(now,.1,.1,500);a.playWaterFlow();
 const peak=a.activeAudioNodes;for(let i=0;i<40&&a.activeAudioNodes;i++)await new Promise(resolve=>setTimeout(resolve,100));
 const remaining=a.activeAudioNodes;await a.ctx.close();return {peak,remaining};})()`);
 assert(audioResult.peak>20);assert.equal(audioResult.remaining,0,'Finished voices must release all their temporary audio nodes');
 const reloadStart=Date.now();await send('Page.reload',{ignoreCache:true});let reloaded=false;
 for(let i=0;i<100;i++){if(await evaluate('!!globalThis.wildsGame && !wildsGame.started')){reloaded=true;break;}await delay(50);}
 assert(reloaded,'Local page must reload and return to the start screen');
 console.log(JSON.stringify({audio:audioResult,reloadMs:Date.now()-reloadStart}));assert.deepEqual(errors,[]);
} finally {ws.close();}
