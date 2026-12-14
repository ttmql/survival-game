import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";

export const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function connectCdp(port, { retries = 60, retryMs = 200 } = {}) {
  let targets;
  for (let i = 0; i < retries; i++) {
    try {
      targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      if (targets?.some(t => t.type === "page")) break;
    } catch {
      // Wait for browser debugging endpoint to open.
    }
    await delay(retryMs);
  }
  assert(targets?.some(t => t.type === "page"), "Browser debugging endpoint did not start");

  const ws = new WebSocket(targets.find(t => t.type === "page").webSocketDebuggerUrl);
  await new Promise(resolve => ws.addEventListener("open", resolve, { once: true }));

  let seq = 0;
  const pending = new Map();
  const errors = [];
  ws.addEventListener("message", event => {
    const message = JSON.parse(event.data);
    if (message.method === "Runtime.exceptionThrown") {
      const detail = message.params?.exceptionDetails;
      errors.push(detail?.exception?.description || detail?.text || "Runtime exception");
    }
    if (message.method === "Runtime.consoleAPICalled" && message.params?.type === "error") {
      errors.push((message.params.args || []).map(arg => arg.value ?? arg.description ?? "").join(" ") || "Console error");
    }
    if (pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(message.error);
      else resolve(message.result);
    }
  });

  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async function evaluate(expression) {
    const result = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
      userGesture: true,
    });
    if (result.exceptionDetails) {
      throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    }
    return result.result?.value;
  }

  async function waitForGame(attempts = 100, intervalMs = 100) {
    for (let i = 0; i < attempts; i++) {
      if (await evaluate("!!globalThis.wildsGame")) return true;
      await delay(intervalMs);
    }
    throw new Error("Timed out waiting for wildsGame");
  }

  async function clickSelector(selector) {
    const point = await evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) throw Error("Missing target: " + ${JSON.stringify(selector)});
      el.scrollIntoView({ block: "nearest" });
      const rect = el.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    })()`);
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
    await send("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", clickCount: 1 });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", clickCount: 1 });
  }

  async function pressKey(code, key, extra = {}) {
    await send("Input.dispatchKeyEvent", { type: "keyDown", code, key, ...extra });
    await send("Input.dispatchKeyEvent", { type: "keyUp", code, key, ...extra });
  }

  async function screenshot(name, { prefix = "", clip } = {}) {
    const params = { format: "png" };
    if (clip) params.clip = clip;
    const shot = await send("Page.captureScreenshot", params);
    await writeFile(new URL(`../screenshots/${prefix}${name}.png`, import.meta.url), Buffer.from(shot.data, "base64"));
  }

  return {
    ws,
    errors,
    send,
    evaluate,
    waitForGame,
    clickSelector,
    pressKey,
    screenshot,
    close: () => ws.close(),
  };
}
