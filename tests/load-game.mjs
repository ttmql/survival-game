import { readFileSync } from "node:fs";
import vm from "node:vm";

const MODULE_GROUPS = {
  renderer: ["renderer", "renderer-world", "renderer-entities", "renderer-lighting"],
  game: ["game", "game-farming", "game-map", "game-mobs", "game-desert", "game-skills", "game-ui"],
};

export function loadScripts(context, names) {
  context.WILDS_NO_BOOT = true;
  for (const name of names) {
    const files = MODULE_GROUPS[name] || [name];
    for (const file of files) {
      const source = readFileSync(new URL(`../js/${file}.js`, import.meta.url), "utf8");
      vm.runInContext(source, context, { filename: `js/${file}.js` });
    }
  }
  return context.Wilds;
}
