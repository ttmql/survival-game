/* =========================================================
   Inventory data, recipes, equipment durability and slot rules.

   The equipment bar (8 slots) and backpack (4 × 8 slots) are the
   same kind of slot. Items stack to 64; durability-consuming tools occupy one slot each.
   ========================================================= */

(function () {
  "use strict";

  const EQUIPMENT_SLOT_COUNT = 8;
  const BACKPACK_COLUMNS = 8;
  const BACKPACK_ROWS = 4;
  const BACKPACK_SLOT_COUNT = BACKPACK_COLUMNS * BACKPACK_ROWS;
  const MATERIAL_MAX_STACK = 64;

  // ---------------------------------------------------------------------
  // Inline SVG icons. Everything is drawn as crisp-edged 16×16 pixel art so
  // the game never needs to load external sprite files.
  // ---------------------------------------------------------------------

  const EQUIPMENT_ICON = [
    '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">',
    '<path fill="#9aa39d" d="M4 12 10 6l2 2-6 6z"/>',
    '<path fill="#c9cdbd" d="m10 3 3 3-1 2-2-2-2-2z"/>',
    '<path fill="#5d4631" d="m3 13 2-1 1 1-2 1z"/>',
    "</svg>",
  ].join("");

  const MATERIAL_ICONS = Object.freeze({
    coal: [
      '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">',
      '<path fill="#050a0b" d="M2 7 4 4 8 3 13 6 14 10 10 14 4 13 1 9Z"/>',
      '<path fill="#152125" d="M3 7 5 5 8 4 12 6 12 9 9 12 5 11 2 9Z"/>',
      '<path fill="#2d4347" d="M5 7 7 6 9 7 7 9 5 9Z"/>',
      '<path fill="#73979a" d="M7 5 9 4 11 6 9 6Z"/>',
      '<path fill="#b1ccc8" d="M9 5 10 5 11 6 10 6Z"/>',
      '<path fill="#070b0c" d="M12 10 14 9 15 12 13 15 10 13Z"/>',
      '<path fill="#2b3c3f" d="M12 11 13 10 14 12 12 13Z"/>',
      "</svg>",
    ].join(""),
    wood: [
      '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">',
      '<rect x="2" y="3" width="12" height="5" fill="#24160d"/>',
      '<rect x="3" y="4" width="9" height="3" fill="#704120"/>',
      '<rect x="3" y="4" width="8" height="1" fill="#a06431"/>',
      '<rect x="11" y="4" width="2" height="3" fill="#dfa45a"/>',
      '<rect x="12" y="5" width="1" height="1" fill="#8d5628"/>',
      '<rect x="2" y="9" width="12" height="5" fill="#24160d"/>',
      '<rect x="3" y="10" width="9" height="3" fill="#815029"/>',
      '<rect x="3" y="10" width="8" height="1" fill="#ad6f38"/>',
      '<rect x="11" y="10" width="2" height="3" fill="#e8ad62"/>',
      '<rect x="12" y="11" width="1" height="1" fill="#8d5628"/>',
      '<rect x="5" y="5" width="2" height="1" fill="#5a321a"/>',
      '<rect x="5" y="11" width="2" height="1" fill="#663b1f"/>',
      "</svg>",
    ].join(""),
    dirt: [
      '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">',
      '<path fill="#281a0e" d="M2 8 4 5 8 4 13 6 15 11 10 14 4 13 1 10Z"/>',
      '<path fill="#704a27" d="M3 8 5 6 8 5 12 7 13 10 9 12 4 11 2 9Z"/>',
      '<path fill="#966439" d="M4 7 8 6 11 7 8 9 5 9Z"/>',
      '<path fill="#b8814a" d="M6 6 8 6 9 7 7 7Z"/>',
      '<path fill="#4e341d" d="M5 10 7 9 9 11 7 12Z"/>',
      '<rect x="7" y="1" width="1" height="4" fill="#5d963f"/>',
      '<rect x="5" y="2" width="2" height="1" fill="#7fb057"/>',
      '<rect x="9" y="3" width="2" height="1" fill="#6da24c"/>',
      '<rect x="8" y="2" width="1" height="2" fill="#8fc063"/>',
      "</svg>",
    ].join(""),
    rock: [
      '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">',
      '<path fill="#222522" d="M2 10 5 4 10 3 14 6 13 11 8 14 4 13Z"/>',
      '<path fill="#72756a" d="M4 9 6 5 10 4 13 6 12 10 8 12 5 12Z"/>',
      '<path fill="#9c9d8d" d="M6 5 10 4 12 6 8 7 6 7Z"/>',
      '<path fill="#c2c0a9" d="M7 5 9 5 8 6Z"/>',
      '<path fill="#4a4d45" d="M5 12 8 10 12 10 8 12Z"/>',
      '<path fill="#343730" d="M9 7 10 8 9 11 8 10Z"/>',
      "</svg>",
    ].join(""),
  });

  // Tool icons share one painter with a wood / stone palette.
  function makeToolIcon(toolType, style) {
    const palette = style === "stone"
      ? {
        head: "#94968a",
        light: "#cbc9b6",
        dark: "#5f6259",
        edge: "#2a2d28",
      }
      : {
        head: "#c18a4c",
        light: "#e4b471",
        dark: "#87602f",
        edge: "#2d2115",
      };
    const handle = "#744a29";
    const handleEdge = "#2c1b10";

    const parts = [
      '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">',
    ];

    if (toolType === "axe") {
      parts.push(
        `<rect x="2" y="12" width="2" height="2" fill="${handleEdge}"/>`,
        `<rect x="3" y="12" width="1" height="1" fill="${handle}"/>`,
        `<rect x="4" y="10" width="2" height="2" fill="${handleEdge}"/>`,
        `<rect x="5" y="10" width="1" height="1" fill="${handle}"/>`,
        `<rect x="6" y="8" width="2" height="2" fill="${handleEdge}"/>`,
        `<rect x="7" y="8" width="1" height="1" fill="${handle}"/>`,
        `<rect x="8" y="6" width="2" height="2" fill="${handleEdge}"/>`,
        `<rect x="9" y="6" width="1" height="1" fill="${handle}"/>`,
        `<path fill="${palette.edge}" d="M7 2h6v2h2v4h-3v2H9V8H7V4z"/>`,
        `<path fill="${palette.head}" d="M8 3h4v2h2v2h-3v2H9V7H8z"/>`,
        `<rect x="8" y="3" width="3" height="1" fill="${palette.light}"/>`,
        `<rect x="11" y="6" width="2" height="1" fill="${palette.dark}"/>`
      );
    } else if (toolType === "hoe") {
      parts.push(`<path stroke="${handleEdge}" stroke-width="3" d="M4 14 10 3"/><path stroke="${handle}" stroke-width="1.5" d="M4 14 10 3"/>`,
        `<path fill="${palette.head}" stroke="${palette.edge}" d="m9 3 5 2-1 5-4-2Z"/><path stroke="${palette.light}" d="m10 4 3 1"/>`);
    } else if (toolType === "pickaxe") {
      parts.push(
        `<rect x="7" y="5" width="2" height="10" fill="${handleEdge}"/>`,
        `<rect x="8" y="5" width="1" height="9" fill="${handle}"/>`,
        `<path fill="${palette.edge}" d="M2 4h12v2h-2v2H9V7H7v1H4V6H2z"/>`,
        `<path fill="${palette.head}" d="M3 5h10v1h-1v1H4V6H3z"/>`,
        `<rect x="3" y="5" width="2" height="1" fill="${palette.light}"/>`,
        `<rect x="11" y="5" width="2" height="1" fill="${palette.light}"/>`
      );
    } else if (toolType === "shovel") {
      parts.push(
        `<rect x="7" y="2" width="2" height="9" fill="${handleEdge}"/>`,
        `<rect x="8" y="2" width="1" height="8" fill="${handle}"/>`,
        `<path fill="${palette.edge}" d="M5 9h6v3l-1 1v2H6v-2l-1-1z"/>`,
        `<path fill="${palette.head}" d="M6 10h4v2l-1 1H7l-1-1z"/>`,
        `<rect x="6" y="10" width="4" height="1" fill="${palette.light}"/>`,
        `<rect x="8" y="11" width="1" height="2" fill="${palette.dark}"/>`
      );
    } else if (toolType === "sword") {
      parts.push(
        `<rect x="7" y="1" width="2" height="9" fill="${palette.edge}"/>`,
        `<rect x="8" y="2" width="1" height="7" fill="${palette.light}"/>`,
        `<rect x="7" y="2" width="1" height="7" fill="${palette.head}"/>`,
        `<rect x="4" y="10" width="8" height="2" fill="${handleEdge}"/>`,
        `<rect x="5" y="10" width="6" height="1" fill="${palette.head}"/>`,
        `<rect x="7" y="12" width="2" height="3" fill="${handleEdge}"/>`,
        `<rect x="8" y="12" width="1" height="2" fill="${handle}"/>`,
        `<rect x="6" y="14" width="4" height="1" fill="${palette.dark}"/>`
      );
    }

    parts.push("</svg>");
    return parts.join("");
  }

  function makeWorkbenchIcon() {
    return [
      '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">',
      '<rect x="1" y="6" width="14" height="3" fill="#2b1c0f"/>',
      '<rect x="2" y="6" width="12" height="2" fill="#9c6a3c"/>',
      '<rect x="2" y="5" width="12" height="1" fill="#c6935a"/>',
      '<rect x="3" y="9" width="2" height="5" fill="#2b1c0f"/>',
      '<rect x="11" y="9" width="2" height="5" fill="#2b1c0f"/>',
      '<rect x="4" y="10" width="1" height="3" fill="#6e492a"/>',
      '<rect x="11" y="10" width="1" height="3" fill="#6e492a"/>',
      '<rect x="9" y="2" width="4" height="2" fill="#d0cdb9"/>',
      '<rect x="10" y="2" width="2" height="1" fill="#f0ebd2"/>',
      '<rect x="8" y="3" width="1" height="1" fill="#7d5130"/>',
      "</svg>",
    ].join("");
  }

  function makeTorchIcon() {
    return [
      '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">',
      '<rect x="7" y="7" width="2" height="8" fill="#2b1a0e"/>',
      '<rect x="8" y="7" width="1" height="7" fill="#8a5932"/>',
      '<rect x="6" y="9" width="1" height="2" fill="#6b4327"/>',
      '<rect x="9" y="9" width="1" height="2" fill="#6b4327"/>',
      '<path fill="#d65c24" d="M6 5h4v2h1v2H5V7H6z"/>',
      '<path fill="#f0a33b" d="M7 3h2v4H7z"/>',
      '<rect x="7" y="1" width="1" height="3" fill="#ffe18b"/>',
      "</svg>",
    ].join("");
  }

  function makeSteleIcon() {
    return [
      '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">',
      '<path fill="#242722" d="M4 2h8v11h2v2H2v-2h2z"/>',
      '<path fill="#73766a" d="M5 3h6v10H5z"/>',
      '<rect x="6" y="2" width="4" height="11" fill="#8f9183"/>',
      '<rect x="6" y="4" width="4" height="1" fill="#c0bea8"/>',
      '<rect x="6" y="6" width="3" height="1" fill="#4e5148"/>',
      '<rect x="7" y="8" width="3" height="1" fill="#4e5148"/>',
      '<rect x="6" y="10" width="2" height="1" fill="#4e5148"/>',
      '<rect x="3" y="13" width="10" height="2" fill="#4c4f45"/>',
      "</svg>",
    ].join("");
  }

  function makeRespawnSteleIcon() {
    return [
      '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">',
      '<rect x="3" y="13" width="10" height="2" fill="#292d24"/>',
      '<rect x="4" y="12" width="8" height="1" fill="#8c8e7d"/>',
      '<path fill="#252a24" d="M5 2h6v10H5z"/>',
      '<path fill="#727a6d" d="M6 2h4v10H6z"/>',
      '<rect x="5" y="2" width="2" height="9" fill="#a5aa98"/>',
      '<rect x="7" y="5" width="2" height="4" fill="#2d6b61"/>',
      '<rect x="8" y="4" width="1" height="1" fill="#85d3b7"/>',
      '<rect x="6" y="6" width="1" height="1" fill="#67b49d"/>',
      '<rect x="8" y="9" width="1" height="1" fill="#67b49d"/>',
      '<rect x="2" y="12" width="2" height="1" fill="#4f5a46"/>',
      '<rect x="12" y="12" width="2" height="1" fill="#4f5a46"/>',
      "</svg>",
    ].join("");
  }

  function makeWoolIcon() {
    return '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><rect x="2" y="5" width="12" height="8" fill="#d9d7cc"/><rect x="3" y="4" width="10" height="2" fill="#f0eee3"/><rect x="4" y="7" width="2" height="1" fill="#aaa89f"/><rect x="8" y="9" width="3" height="1" fill="#bdbab0"/><rect x="3" y="11" width="10" height="1" fill="#aaa89f"/></svg>';
  }

  function makeMuttonIcon() {
    return '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><rect x="4" y="5" width="9" height="7" fill="#a65b4d"/><rect x="5" y="4" width="7" height="2" fill="#c77863"/><rect x="2" y="9" width="4" height="2" fill="#e7ddc8"/><rect x="5" y="11" width="7" height="2" fill="#c77863"/><rect x="7" y="6" width="2" height="1" fill="#e0a28d"/></svg>';
  }

  function makeChickenLegIcon() {
    return '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><rect x="3" y="5" width="7" height="6" fill="#d7b26a"/><rect x="4" y="4" width="5" height="2" fill="#efd393"/><rect x="10" y="8" width="3" height="2" fill="#d8d5c7"/><rect x="12" y="10" width="2" height="2" fill="#eeeadd"/><rect x="6" y="7" width="2" height="1" fill="#a47a39"/></svg>';
  }

  function makeElbowIcon() {
    return '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><rect x="3" y="5" width="8" height="7" fill="#687b4f"/><rect x="4" y="4" width="6" height="2" fill="#829665"/><rect x="10" y="8" width="3" height="2" fill="#d9d1bd"/><rect x="5" y="7" width="3" height="1" fill="#4b5a39"/></svg>';
  }

  function makeSilkIcon() {
    return '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><rect x="3" y="3" width="10" height="10" fill="#d7d2e0"/><rect x="4" y="4" width="8" height="8" fill="#eee9f4"/><rect x="5" y="5" width="6" height="1" fill="#b7aec9"/><rect x="7" y="7" width="1" height="4" fill="#b7aec9"/><rect x="5" y="10" width="6" height="1" fill="#b7aec9"/></svg>';
  }

  function makeBedIcon() {
    return '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><rect x="1" y="7" width="14" height="3" fill="#3b2718"/><rect x="2" y="6" width="12" height="2" fill="#e4e0d0"/><rect x="2" y="8" width="12" height="3" fill="#b5483d"/><rect x="2" y="4" width="4" height="3" fill="#f2eee0"/><rect x="12" y="10" width="2" height="4" fill="#5a3b25"/><rect x="2" y="11" width="2" height="3" fill="#5a3b25"/></svg>';
  }

  function makeBowIcon() {
    return '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><path fill="#6e4729" d="M3 2h2v2h2v1h1v6H6v1H4v2H2v-2h1V5H2V3h1z"/><path fill="#c9c6b6" d="M3 4h1v8H3z"/><rect x="9" y="7" width="5" height="1" fill="#e7ddc0"/><rect x="13" y="6" width="1" height="3" fill="#9e9680"/></svg>';
  }

  function makeScrollIcon() {
    return '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><rect x="2" y="4" width="12" height="9" fill="#d7bc7b"/><rect x="3" y="5" width="10" height="7" fill="#efe0b6"/><rect x="2" y="3" width="12" height="2" fill="#8d6235"/><rect x="2" y="13" width="12" height="1" fill="#8d6235"/><rect x="5" y="7" width="6" height="1" fill="#8b6e3d"/><rect x="5" y="9" width="4" height="1" fill="#a88a56"/><rect x="12" y="2" width="2" height="2" fill="#d8bc7c"/></svg>';
  }

  function makeChestIcon() {
    return '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><rect x="2" y="5" width="12" height="8" fill="#6b4629"/><rect x="2" y="4" width="12" height="3" fill="#8b6037"/><rect x="3" y="7" width="10" height="1" fill="#c49a5c"/><rect x="7" y="3" width="2" height="9" fill="#c9a25b"/><rect x="7" y="8" width="2" height="3" fill="#e2c47b"/></svg>';
  }

  function makeFurnaceIcon() {
    return '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><rect x="3" y="3" width="10" height="11" fill="#6e6c61"/><rect x="4" y="4" width="8" height="9" fill="#8b897b"/><rect x="5" y="8" width="6" height="4" fill="#2b241d"/><rect x="6" y="9" width="4" height="2" fill="#e28745"/><rect x="7" y="1" width="2" height="3" fill="#7b786c"/></svg>';
  }

  function makeCookedMuttonIcon() {
    return '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><rect x="4" y="5" width="9" height="7" fill="#8f4e35"/><rect x="5" y="4" width="7" height="2" fill="#b66a46"/><rect x="2" y="9" width="4" height="2" fill="#f0e4c8"/><rect x="7" y="6" width="1" height="1" fill="#6f3927"/><rect x="9" y="8" width="1" height="1" fill="#6f3927"/></svg>';
  }

  function makeCookedChickenIcon() {
    return '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><rect x="3" y="5" width="7" height="6" fill="#b87b3d"/><rect x="4" y="4" width="5" height="2" fill="#d39c55"/><rect x="10" y="8" width="3" height="2" fill="#e4e0d1"/><rect x="12" y="10" width="2" height="2" fill="#f0ece0"/><rect x="6" y="7" width="2" height="1" fill="#7d4d26"/></svg>';
  }

  function makeWasteIcon() {
    return '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><path fill="#6a6745" d="M3 10h2V8h3V6h3v3h2v4H8v2H5v-2H3z"/><rect x="5" y="9" width="2" height="1" fill="#8a855e"/><rect x="9" y="11" width="2" height="1" fill="#4c4a32"/></svg>';
  }

  function buildingIcon(type) {
    const shapes = {
      wall: '<path fill="#777971" d="M1 3h14v11H1z"/><path fill="#b5b5a5" d="M1 1h14v3H1z"/><path stroke="#52574f" d="M1 7h14M1 11h14M6 4v3m4 0v4m-4 0v3"/>',
      wood_floor: '<path fill="#ba8b52" d="M1 3h14v10H1z"/><path stroke="#795232" d="M1 6h14M1 10h14M6 3v3m4 0v4m-4 0v3"/>',
      roof: '<path fill="#795248" d="M0 0h16v16H0z"/><path fill="#a97660" d="M0 0h16v3H0zm0 8h16v3H0z"/><path fill="#a16f5c" d="M0 4h16v3H0zm0 8h16v3H0z"/><path stroke="#b88a70" d="M0 .5h16M0 4.5h16M0 8.5h16M0 12.5h16"/><path stroke="#634b43" d="M0 3.5h16M0 7.5h16M0 11.5h16M0 15.5h16M8 1v2M4 5v2m8-2v2M8 9v2M4 13v2m8-2v2"/>',
      wood_door: '<path fill="#5d402a" d="M3 1h10v14H3z"/><path fill="#ba8547" d="M4 2h8v12H4z"/><path stroke="#785331" d="M7 2v12M4 6h8m-8 5h8"/><path fill="#ead295" d="M10 8h2v2h-2z"/>',
      wood_fence: '<path fill="#986b3b" d="M1 5h14v2H1zm0 5h14v2H1z"/><path fill="#c39557" d="M2 2h3v13H2zm9 0h3v13h-3z"/>',
      fence_gate: '<path fill="#b08249" d="M1 2h3v13H1zm11 0h3v13h-3zM4 5h8v2H4zm0 5h8v2H4z"/><path fill="#e4c47c" d="M7 7h2v3H7z"/>',
    };
    return '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">' + shapes[type] + '</svg>';
  }

  // Long in-game inscription shown on the stele panel.
  const STELE_TEXT = [
    "蓝星神秘大陆中永远的神，别人写算法，是在时间复杂度里挣扎；斌神写算法，是在给复杂度重新立法。我们对着 O(n²) 苦苦优化，他把下标一换，直接降到 O(n)；我们为一组边界条件熬到凌晨三点，他看完题意，只说一句“这是单调栈”，然后 AC。",
    "他手里的数据结构是活的。线段树到了他手里，会自己下放懒标记；并查集见到他，会主动路径压缩；连网络流的残量网络，都愿意为他多让出一条增广路。图论、数论、动态规划、计算几何，在他那里不是四门功课，而是四种方言，他随口一句，就是标准答案。",
    "传说他刷题像散步，一天三百道，收题速度快过评测机出数据的速度；也有人说他根本不刷题，他只是把题目重新想了一遍，题目就自己投降了，交出了 AC。更早的传说里，他在机房用自动补全写完了整场模拟赛，队友看见他敲下的第一行 `#include`，就知道这场比赛已经结束了。",
    "最要命的是他讲题。推导像水银泻地，一步不断；写到第三行，你已经忘了自己原本想问什么，只想点头。他调参像老道炼丹，别人 grid search 三天三夜，他改一个学习率，loss 就乖乖收敛。论文审稿人看到他的 idea，先拍桌子，再签字。",
    "他是在替这个宇宙维护正确性。",
  ].join("\n\n");

  // ---------------------------------------------------------------------
  // Item catalogue. Each entry is frozen; `placeType` marks placeable items,
  // `edible` marks food, `toolType`/`weaponType` mark tools/weapons.
  // ---------------------------------------------------------------------
  const BASE_ITEMS = Object.freeze({
    blg_gift_box:Object.freeze({id:"blg_gift_box",name:"S16世界赛冠军BLG限定纪念礼盒",kind:"material",maxStack:MATERIAL_MAX_STACK,description:"以此纪念BLG战队在S16世界赛的优秀表现",throwable:"blg",icon:'<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><path fill="#129ba9" d="M2 6h12v9H2z"/><path fill="#10c3cf" d="M1 4h14v3H1z"/><path fill="#ed4e7a" d="M7 4h2v11H7zM4 1h3v3H4zm5 0h3v3H9z"/><path fill="#ecf8dc" d="M4 9h2v1H4zm6 0h2v1h-2z"/></svg>'}),
    raw_fish:Object.freeze({id:"raw_fish",smeltsTo:"cooked_fish",name:"生鱼",kind:"material",maxStack:MATERIAL_MAX_STACK,description:"海里捕捞到的鱼类",edible:Object.freeze({satiety:20}),icon:'<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><path fill="#8ac8cc" d="M1 5l4 3-4 3V5zm4 0h7v2h3v3h-3v2H5z"/><rect x="11" y="7" width="1" height="1" fill="#243c43"/></svg>'}),
    cooked_fish:Object.freeze({id:"cooked_fish",name:"熟鱼",kind:"material",maxStack:MATERIAL_MAX_STACK,description:"香喷喷可口的鱼",edible:Object.freeze({satiety:40}),icon:'<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><path fill="#c58c50" d="M1 5l4 3-4 3V5zm4 0h7v2h3v3h-3v2H5z"/><rect x="11" y="7" width="1" height="1" fill="#243c43"/></svg>'}),
    deep_sea_gills:Object.freeze({id:"deep_sea_gills",name:"深海鱼鳃",kind:"material",maxStack:MATERIAL_MAX_STACK,description:"击败鲨鱼获得的战利品",icon:'<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><path fill="#703e55" d="M4 2h6v2h2v9h-2v2H4v-2H2V5h2z"/><path fill="#ce8390" d="M5 3h4v2h2v7H9v2H5v-2H3V6h2z"/><path fill="#793f59" d="M5 5h5v1H5zm-1 3h7v1H4zm1 3h5v1H5z"/><path fill="#efd0be" d="M4 4h1v8H4z"/></svg>'}),

    fine_sand: Object.freeze({id:"fine_sand",caveIcon:true,smeltsTo:"glass",name:"细沙块",kind:"material",maxStack:MATERIAL_MAX_STACK,description:"亮黄细腻的沙漠细沙块，在熔炉烧制可得玻璃，盖房子前记得别被风吹跑",icon:'<svg viewBox="0 0 32 32" aria-hidden="true"><path fill="#6d4b12" d="M16 3 28 9v14l-12 6L4 23V9Z"/><path fill="#f6d878" d="M16 4 27 9.5 16 15 5 9.5Z"/><path fill="#d8a238" d="M5 9.5 16 15v13L5 22.5Z"/><path fill="#b47b21" d="M27 9.5 16 15v13l11-5.5Z"/><path fill="#fff3b5" d="M16 5.4 23.8 9.4 16 13.3 8.2 9.4Z" opacity=".72"/><path fill="#fff0ad" d="M9 11h3v1H9zm11-2h2v1h-2zm-4 1.5h2.5v1H16z"/><path fill="#f0c85c" d="M8 15h3v1.5H8zm4 4h2v1.5h-2zm-3 3h4v1H9z" opacity=".8"/><path fill="#8e5e18" d="M19 19h3v1.5h-3zm2 4h3v1h-3z" opacity=".65"/><path fill="none" stroke="#ffeaa0" stroke-width=".9" d="M16 15 5 9.5M16 15 27 9.5M16 15v13" opacity=".65"/></svg>'}),
    silica: Object.freeze({id:"silica",name:"硅石",kind:"material",maxStack:MATERIAL_MAX_STACK,description:"海洋底部较常见的矿物",icon:'<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><path fill="#b4e2df" d="M2 5h3V3h7v3h2v8H2z"/><path fill="#f0e8c9" d="M4 6h6v2H4z"/></svg>'}),
    glass: Object.freeze({id:"glass",name:"玻璃",kind:"material",maxStack:MATERIAL_MAX_STACK,description:"耗材，可以制作玻璃制品",icon:'<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><path fill="#a0e2dc" d="M2 5h3V3h7v3h2v8H2z"/><path fill="#f0e8c9" d="M4 6h6v2H4z"/></svg>'}),
    glass_bottle: Object.freeze({id:"glass_bottle",worldUse:"fillWater",name:"玻璃瓶",kind:"material",maxStack:MATERIAL_MAX_STACK,description:"在水面上点击，可以用来装水",icon:'<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><path fill="#c2efdf" stroke="#536d63" d="M5 1h6v3H9v2l4 3v6H3V9l4-3V4H5z"/><path fill="#efffe8" d="M5 10h1v3H5z"/></svg>'}),
    water_bottle: Object.freeze({id:"water_bottle",worldUse:"waterSoil",name:"装水玻璃瓶",kind:"material",maxStack:MATERIAL_MAX_STACK,description:"可以用来灌溉开垦后的土地",icon:'<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><path fill="#57b9dc" stroke="#536d63" d="M5 1h6v3H9v2l4 3v6H3V9l4-3V4H5z"/><path fill="#efffe8" d="M5 10h1v3H5z"/></svg>'}),
    driftwood: Object.freeze({id:"driftwood",name:"浮木",kind:"material",maxStack:MATERIAL_MAX_STACK,description:"可以放在水中作为支撑物",placeType:"driftwood",icon:'<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><path fill="#a67e50" d="M1 1h14v14H1z"/><path stroke="#5a3c28" d="M4 1v14m4-14v14m4-14v14"/><path fill="#ddc695" d="M1 3h14v2H1zm0 8h14v2H1z"/></svg>'}),

    wall: Object.freeze({ id: "wall", name: "墙", kind: "material", maxStack: MATERIAL_MAX_STACK, placeType: "wall", description: "坚固结实的混凝土，可以作为房屋的墙使用", icon: buildingIcon("wall") }),
    wood_floor: Object.freeze({ id: "wood_floor", name: "木板砖", kind: "material", maxStack: MATERIAL_MAX_STACK, placeType: "wood_floor", description: "可以作为你房子的地板", icon: buildingIcon("wood_floor") }),
    roof: Object.freeze({ id: "roof", name: "屋顶", kind: "material", maxStack: MATERIAL_MAX_STACK, placeType: "roof", description: "可以作为你房子的屋顶", icon: buildingIcon("roof") }),
    wood_door: Object.freeze({ id: "wood_door", name: "木门", kind: "material", maxStack: MATERIAL_MAX_STACK, placeType: "wood_door", description: "可以作为你房子的门", icon: buildingIcon("wood_door") }),
    wood_fence: Object.freeze({ id: "wood_fence", name: "木栅栏", kind: "material", maxStack: MATERIAL_MAX_STACK, placeType: "wood_fence", description: "围栅栏不觉得很有乐趣吗", icon: buildingIcon("wood_fence") }),
    fence_gate: Object.freeze({ id: "fence_gate", name: "木栅栏门", kind: "material", maxStack: MATERIAL_MAX_STACK, placeType: "fence_gate", description: "搭配木栅栏的门", icon: buildingIcon("fence_gate") }),

    coal: Object.freeze({
      id: "coal",
      furnaceFuel: 1,
      name: "小煤块",
      kind: "material",
      maxStack: MATERIAL_MAX_STACK,
      description: "小煤块，材料，在岩石地随处可见",
      icon: MATERIAL_ICONS.coal,
    }),
    wood: Object.freeze({
      id: "wood",
      name: "木块",
      kind: "material",
      maxStack: MATERIAL_MAX_STACK,
      description: "木块，材料，砍伐树木后掉落",
      icon: MATERIAL_ICONS.wood,
    }),
    dirt: Object.freeze({
      id: "dirt",
      name: "土块",
      kind: "material",
      maxStack: MATERIAL_MAX_STACK,
      description: "土块，材料，挖掘脚下的草地获得",
      icon: MATERIAL_ICONS.dirt,
    }),
    rock: Object.freeze({
      id: "rock",
      name: "岩石块",
      kind: "material",
      maxStack: MATERIAL_MAX_STACK,
      description: "岩石块，材料，挖掘脚下的岩石获得",
      icon: MATERIAL_ICONS.rock,
    }),
    enderman_portal_fragment: Object.freeze({
      id: "enderman_portal_fragment", name: "末影人的传送法阵碎片", kind: "material", maxStack: MATERIAL_MAX_STACK,
      description: "可以合成末影人的传送法阵",
      icon: '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="#10182f" stroke="#3656a4" d="m3 3 7-2 4 5-3 8-7-2Z"/><path fill="#28467b" d="m4 4 5-2 2 4-4 5-3-1Z"/><path fill="none" stroke="#71baff" d="m5 4 3 3-2 3m4-6 1 2-2 4"/><path stroke="#bddfff" d="m4 3 3-1m4 7-1 3"/></svg>',
    }),
    enderman_portal: Object.freeze({
      id: "enderman_portal", name: "末影人的传送法阵", kind: "equipment", maxStack: 1, maxDurability: 15, skill: "portal",
      description: "末影人的传送法阵，按对应键释放技能，按 Tab 更改键位。可以在你原地和指定位置生成两个虫洞，交换虫洞之间的移动单位。生存模式冷却8秒",
      icon: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="#020719" stroke="#0f2b76" stroke-width="2"/><path fill="none" stroke="#1b419a" stroke-width="1.5" d="M8 1a7 7 0 0 1 7 7"/></svg>',
    }),
    summoner_bracelet: Object.freeze({
      id: "summoner_bracelet", name: "召唤师手环", kind: "equipment", maxStack: 1, maxDurability: 25, skill: "summoner",
      description: "召唤师手环，你可以选择英雄联盟的一个召唤师技能使用，按tab键更改其键位",
      icon: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3 8 1 13 3 15 8 13 13 8 15 3 13 1 8Z" fill="#816037" stroke="#3a2920"/><path d="M5 5 8 4 11 5 12 8 11 11 8 12 5 11 4 8Z" fill="#162a2d" stroke="#f0c972"/><path d="m8 2 3 2-3 4-3-4z" fill="#76e2d8" stroke="#345e60"/><path d="M3 11h2m6 0h2" stroke="#d7a756"/></svg>',
    }),
    workbench: Object.freeze({
      id: "workbench",
      name: "工具台",
      kind: "material",
      maxStack: MATERIAL_MAX_STACK,
      description: "创造一切吧",
      placeType: "workbench",
      icon: makeWorkbenchIcon(),
    }),
    sapling: Object.freeze({id:"sapling",name:"橡树树苗",kind:"material",maxStack:MATERIAL_MAX_STACK,description:"一棵励志成为参天大橡树的小苗子！种在耕地上等它慢慢长大吧",icon:'<svg viewBox="0 0 16 16" aria-hidden="true"><path stroke="#704528" stroke-width="1.5" d="M8 14V6m0 4L4 6m4 2 4-4"/><path fill="#346638" d="M2 3Q7 2 7 7Q2 8 2 3M9 3Q11 0 14 2Q15 7 9 7Z"/><path fill="#79ad4d" d="M3 3Q6 3 6 6M10 4Q11 2 13 3" stroke="#79ad4d"/><path fill="#64452f" d="m8 12-4 3h8z"/></svg>',plant:"sapling"}),
    wheat_seed: Object.freeze({id:"wheat_seed",name:"小麦种子",kind:"material",maxStack:MATERIAL_MAX_STACK,description:"可以在耕地上生长",icon:'<svg viewBox="0 0 16 16" aria-hidden="true"><g fill="#d8a348" stroke="#835725" stroke-width=".5"><ellipse cx="5" cy="5" rx="2" ry="3" transform="rotate(-30 5 5)"/><ellipse cx="11" cy="6" rx="2" ry="3" transform="rotate(35 11 6)"/><ellipse cx="7" cy="12" rx="2" ry="3" transform="rotate(65 7 12)"/></g><path stroke="#f7d68a" d="m4 3 2 4m6-3-2 4m-5 5 4-2"/></svg>',plant:"wheat"}),
    rice_seed: Object.freeze({id:"rice_seed",name:"水稻种子",kind:"material",maxStack:MATERIAL_MAX_STACK,description:"可以在浅水区生长",icon:'<svg viewBox="0 0 16 16" aria-hidden="true"><g fill="#c8b177" stroke="#8c774b" stroke-width=".5"><path d="M2 3Q5 1 6 8Q3 10 2 3M10 2Q14 3 11 9Q8 8 10 2M7 9Q11 8 13 14Q9 16 7 9"/></g><path stroke="#f1de9b" d="m3 4 2 3m6-4-1 4m-2 3 3 3"/></svg>',plant:"rice"}),
    wheat: Object.freeze({id:"wheat",name:"小麦",kind:"material",maxStack:MATERIAL_MAX_STACK,description:"在工具箱以提供食物的原材料",icon:'<svg viewBox="0 0 16 16" aria-hidden="true"><path stroke="#9c742c" d="M7 15V3m-3 12L3 6m7 9 3-9"/><g fill="#e7bd53" stroke="#b48b38" stroke-width=".4"><path d="M7 4 4 2v3l3 2 3-2V2ZM7 8 4 6v3l3 2 3-2V6ZM7 12 4 10v2l3 2 3-2v-2ZM3 8 1 6v3l3 2ZM12 8l3-3v4l-4 3Z"/></g><path stroke="#efda89" d="M7 1v3M4 0v3m6-3v3"/></svg>',}),
    rice: Object.freeze({id:"rice",name:"水稻",kind:"material",maxStack:MATERIAL_MAX_STACK,description:"在工具箱以提供食物的原材料",icon:'<svg viewBox="0 0 16 16" aria-hidden="true"><path stroke="#64853d" d="M5 15Q8 7 8 2Q13 1 14 7M5 15Q2 7 1 5m4 10 5-9" fill="none"/><g fill="#d7c27a"><ellipse cx="10" cy="4" rx="1" ry="2"/><ellipse cx="12" cy="5" rx="1" ry="2"/><ellipse cx="14" cy="8" rx="1" ry="2"/><ellipse cx="9" cy="8" rx="1" ry="2"/><ellipse cx="11" cy="10" rx="1" ry="2"/></g></svg>',}),
    wood_bowl: Object.freeze({id:"wood_bowl",name:"小木碗",kind:"material",maxStack:MATERIAL_MAX_STACK,description:"可以用来盛饭的餐具",icon:'<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="#82502d" stroke="#51311f" d="M1 6h14l-2 6q-5 4-10 0Z"/><ellipse cx="8" cy="6" rx="7" ry="3" fill="#c18b54" stroke="#634027"/><ellipse cx="8" cy="6" rx="5" ry="1.8" fill="#684129"/><path stroke="#b88049" fill="none" d="M4 11q4 3 8 0"/></svg>',}),
    raw_rice: Object.freeze({id:"raw_rice",smeltsTo:"cooked_rice",name:"生米饭",kind:"material",maxStack:MATERIAL_MAX_STACK,description:"在熔炼炉烧制可获得熟米饭",icon:'<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="#986239" stroke="#573922" d="M1 7h14l-2 6H3Z"/><ellipse cx="8" cy="7" rx="7" ry="3" fill="#c89a65"/><ellipse cx="8" cy="7" rx="5" ry="2" fill="#a78e62"/><path stroke="#e9d7a6" stroke-width="1.2" d="m4 7 2-1m1 2 1-2m2 1 2 1m-2-3 2 1"/></svg>',}),
    bread: Object.freeze({id:"bread",name:"面包",kind:"material",maxStack:MATERIAL_MAX_STACK,description:"味道看起来不错的干粮",icon:'<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="#ae652d" stroke="#714025" d="M1 10Q0 4 6 3q6-3 9 3v6Q8 16 1 13Z"/><path fill="#d89b4c" d="M2 10Q1 5 7 4q5-2 7 3v3Q8 13 2 12Z"/><path stroke="#f5d28a" stroke-width="1.5" d="m5 5-2 3m6-4L6 8m6-3-2 3"/></svg>',edible:Object.freeze({satiety:50})}),
    cooked_rice: Object.freeze({id:"cooked_rice",name:"熟米饭",kind:"material",maxStack:MATERIAL_MAX_STACK,description:"好香啊这米饭，迫不及待想吃了啊啊啊啊啊啊啊啊啊啊啊啊啊啊啊啊啊啊啊啊啊啊啊",icon:'<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="#986239" stroke="#573922" d="M1 8h14l-2 5H3Z"/><ellipse cx="8" cy="8" rx="7" ry="2.5" fill="#c89a65"/><path fill="#fff4db" stroke="#d9d5bd" stroke-width=".5" d="M2 8Q2 5 5 5Q5 2 8 4Q11 2 12 5Q15 5 14 8Z"/><path stroke="#d6d9ce" d="m5 6 1 1m2-2 1 1m2 0 1 1"/><path fill="none" stroke="#d9e5da" stroke-width=".6" d="M5 3Q3 2 5 0m5 3q-2-1 0-3"/></svg>',edible:Object.freeze({satiety:70,returnItem:"wood_bowl"})}),
    lucian_holy_gun:Object.freeze({id:"lucian_holy_gun",name:"卢锡安的圣枪",kind:"equipment",maxStack:1,maxDurability:5,skill:"culling",description:"卢锡安的圣枪，超级强大的武器，按对应键释放技能，按 Tab 更改键位。7秒内发射200颗子弹，每颗子弹伤害10，生存模式冷却20秒",icon:'<svg viewBox="0 0 16 16"><path fill="#243448" stroke="#101d2b" d="M2 2h12v4H9v8H5V6H2z"/><path fill="#c4d5df" d="M2 2h12v2H2zm4 5h2v6H6z"/><path fill="#58cfff" d="M11 3h4v2h-4z"/><path fill="#7795ad" d="M3 5h7v2H3z"/></svg>'}),
    wood_hoe:Object.freeze({id:"wood_hoe",name:"木锄头",kind:"equipment",maxStack:1,maxDurability:30,toolType:"hoe",speedMultiplier:1,attackBonus:0,description:"农具，点击草地，可以将其开垦化，以种植作物",icon:makeToolIcon("hoe","wood")}),
    stone_hoe:Object.freeze({id:"stone_hoe",name:"石锄头",kind:"equipment",maxStack:1,maxDurability:60,toolType:"hoe",speedMultiplier:1,attackBonus:0,description:"结实一点的农具，点击草地，可以将其开垦化，以种植作物",icon:makeToolIcon("hoe","stone")}),
    wood_axe: Object.freeze({
      id: "wood_axe",
      name: "木斧头",
      kind: "equipment",
      maxStack: 1,
      maxDurability: 30,
      toolType: "axe",
      speedMultiplier: 1,
      attackBonus: 0,
      description: "装备，对树木使用，可以加快砍伐速度",
      icon: makeToolIcon("axe", "wood"),
    }),
    stone_axe: Object.freeze({
      id: "stone_axe",
      name: "石斧头",
      kind: "equipment",
      maxStack: 1,
      maxDurability: 60,
      toolType: "axe",
      speedMultiplier: 1.5,
      attackBonus: 0,
      description: "结实一点的装备，对树木使用，可以加快砍伐速度",
      icon: makeToolIcon("axe", "stone"),
    }),
    wood_pickaxe: Object.freeze({
      id: "wood_pickaxe",
      name: "木镐子",
      kind: "equipment",
      maxStack: 1,
      maxDurability: 30,
      toolType: "pickaxe",
      speedMultiplier: 1,
      attackBonus: 0,
      description: "装备，对岩石使用，可以加快挖掘速度",
      icon: makeToolIcon("pickaxe", "wood"),
    }),
    stone_pickaxe: Object.freeze({
      id: "stone_pickaxe",
      name: "石镐子",
      kind: "equipment",
      maxStack: 1,
      maxDurability: 60,
      toolType: "pickaxe",
      speedMultiplier: 1.5,
      attackBonus: 0,
      description: "结实一点的装备，对岩石使用，可以加快挖掘速度",
      icon: makeToolIcon("pickaxe", "stone"),
    }),
    wood_shovel: Object.freeze({
      id: "wood_shovel",
      name: "木铲子",
      kind: "equipment",
      maxStack: 1,
      maxDurability: 30,
      toolType: "shovel",
      speedMultiplier: 1,
      attackBonus: 0,
      description: "装备，对草地使用，可以加快挖掘速度",
      icon: makeToolIcon("shovel", "wood"),
    }),
    stone_shovel: Object.freeze({
      id: "stone_shovel",
      name: "石铲子",
      kind: "equipment",
      maxStack: 1,
      maxDurability: 60,
      toolType: "shovel",
      speedMultiplier: 1.5,
      attackBonus: 0,
      description: "结实一点的装备，对草地使用，可以加快挖掘速度",
      icon: makeToolIcon("shovel", "stone"),
    }),
    torch: Object.freeze({
      id: "torch",
      name: "火把",
      kind: "material",
      maxStack: MATERIAL_MAX_STACK,
      description: "材料，怕黑不老铁",
      placeType: "torch",
      icon: makeTorchIcon(),
    }),
    wood_sword: Object.freeze({
      id: "wood_sword",
      name: "木剑",
      kind: "equipment",
      maxStack: 1,
      maxDurability: 60,
      attackBonus: 10,
      description: "装备，可以自保的武器",
      icon: makeToolIcon("sword", "wood"),
    }),
    stone_sword: Object.freeze({
      id: "stone_sword",
      name: "石剑",
      kind: "equipment",
      maxStack: 1,
      maxDurability: 120,
      attackBonus: 15,
      description: "结实一点的装备，你过来呀啊啊啊啊啊啊啊啊啊啊啊啊啊啊啊啊啊啊啊啊啊啊啊啊啊啊啊",
      icon: makeToolIcon("sword", "stone"),
    }),
    stele: Object.freeze({
      id: "stele",
      name: "夸赞斌神的石碑",
      kind: "material",
      maxStack: MATERIAL_MAX_STACK,
      description: "斌神的强大震古烁今",
      placeType: "stele",
      steleText: STELE_TEXT,
      icon: makeSteleIcon(),
    }),
    respawn_stele: Object.freeze({
      id: "respawn_stele",
      name: "复活石碑",
      kind: "material",
      maxStack: MATERIAL_MAX_STACK,
      description: "复活吧我的爱人",
      placeType: "respawn_stele",
      icon: makeRespawnSteleIcon(),
    }),
    wool: Object.freeze({
      id: "wool",
      name: "羊毛",
      kind: "material",
      maxStack: MATERIAL_MAX_STACK,
      description: "从羊身上获取的毛发",
      icon: makeWoolIcon(),
    }),
    raw_pork: Object.freeze({
      id: "raw_pork", smeltsTo: "cooked_pork", name: "生猪肉", kind: "material", maxStack: MATERIAL_MAX_STACK,
      description: "看起来可以吃，小心食物中毒",
      edible: Object.freeze({ satiety: 30, poisonChance: 0.7, slowFactor: 0.5, slowHours: 2, indigestion: true }),
      icon: '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><path fill="#d68489" d="M3 4h9v2h2v6H3z"/><path fill="#f4c4b9" d="M4 5h7v2H6v4H4z"/><rect x="8" y="8" width="4" height="2" fill="#b45f6b"/></svg>',
    }),
    cooked_pork: Object.freeze({
      id: "cooked_pork", name: "熟猪肉", kind: "material", maxStack: MATERIAL_MAX_STACK,
      description: "香喷喷美味可口",
      edible: Object.freeze({ satiety: 60, poisonChance: 0 }),
      icon: '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><path fill="#a65e38" d="M3 4h9v2h2v6H3z"/><path fill="#d69b60" d="M4 5h7v2H6v4H4z"/><path fill="#603622" d="M8 7h1v4H8zm3 0h1v4h-1z"/></svg>',
    }),
    cow_leather: Object.freeze({
      id: "cow_leather", name: "皮革", kind: "material", maxStack: MATERIAL_MAX_STACK,
      description: "手感扎实的高档真皮，牛和狼都愿意贡献一份力，暂时还做不了奢侈品包包",
      icon: '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><path fill="#382213" d="M2 3h4l1 1h2l1-1h4v3l-1 1v4l1 2H9l-1-1H6l-1 1H2l1-2V6z"/><path fill="#875431" d="M3 4h3l1 1h2l1-1h3v2l-1 1v4l1 1H9l-1-1H6l-1 1H3l1-1V6z"/><path fill="#b7794a" d="M4 5h2v1h4V5h2v2h-1v3H5V7H4z"/></svg>',
    }),
    raw_beef: Object.freeze({
      id: "raw_beef", smeltsTo: "cooked_beef", name: "生牛排", kind: "material", maxStack: MATERIAL_MAX_STACK,
      description: "零分熟雪花牛排，咬起来居然不会拉肚子，但丢熔炉里烤一烤才对得起这头牛",
      edible: Object.freeze({ satiety: 20, poisonChance: 0 }),
      icon: '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><path fill="#45191c" d="M2 5h10v2h2v5H3v-2H2z"/><path fill="#a33339" d="M3 6h9v2h1v3H4V9H3z"/><path fill="#d24c4f" d="M4 7h6v1H8v2H5V9H4z"/><path fill="#f7e6de" d="M6 7h2v1H6zm4 2h2v1h-2zm-5 1h1v1H5z"/></svg>',
    }),
    cooked_beef: Object.freeze({
      id: "cooked_beef", name: "熟牛排", kind: "material", maxStack: MATERIAL_MAX_STACK,
      description: "滋滋冒油的七分熟大牛排，米其林三星看了都得连夜来你家蹭饭",
      edible: Object.freeze({ satiety: 50, poisonChance: 0 }),
      icon: '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><path fill="#2d1911" d="M2 5h10v2h2v5H3v-2H2z"/><path fill="#6d3a24" d="M3 6h9v2h1v3H4V9H3z"/><path fill="#9c5a35" d="M4 7h7v1H8v2H5V9H4z"/><path fill="#381d13" d="M5 7h1v3H5zm3 0h1v4H8zm3 1h1v2h-1z"/><rect x="6" y="7" width="1" height="1" fill="#f3c57c"/></svg>',
    }),
    lollipop: Object.freeze({
      id: "lollipop", name: "棒棒糖", kind: "material", maxStack: MATERIAL_MAX_STACK,
      description: "从奶龙嘴里抢来的彩虹棒棒糖，又甜又回血，就是吃完容易产生幻觉连东南西北都分不清——我才是奶龙！",
      edible: Object.freeze({ satiety: 20, healthRestore: 20, hallucinationHours: 1, poisonChance: 0 }),
      icon: '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><rect x="7" y="9" width="2" height="6" fill="#d9dedd"/><path fill="#4a1d39" d="M4 2h8v2h1v5h-1v1H4V9H3V4h1z"/><path fill="#ff6aa8" d="M5 3h6v1h1v4h-1v1H5V8H4V4h1z"/><path fill="#ffdf65" d="M5 4h5v3H6V6h3V5H5z"/><path fill="#62d9ff" d="M6 5h2v2H6z"/><rect x="5" y="4" width="1" height="1" fill="#fff7fb"/></svg>',
    }),
    animal_manure: Object.freeze({
      id: "animal_manure", worldUse: "fertilize", name: "动物粪便", kind: "material", maxStack: MATERIAL_MAX_STACK,
      description: "可以加速作物生长",
      edible: Object.freeze({satiety:10,manureDietHours:24}),
      icon: '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><path fill="#725039" d="M2 10h2V7h3V4h3v3h2v3h2v3H2z"/><path fill="#a07b4a" d="M5 8h5v1H5zm-1 3h7v1H4z"/></svg>',
    }),
    spider_leg: Object.freeze({
      id: "spider_leg", name: "蜘蛛腿", kind: "material", maxStack: MATERIAL_MAX_STACK,
      description: "看起来似乎可以吃？",
      edible: Object.freeze({ satiety: 0, healthDamage: 30 }),
      icon: '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><path fill="#51444f" d="M2 3h3v3h3v3h3v5H9v-4H6V7H3z"/><path fill="#94727f" d="M3 3h1v3H3zm4 4h1v2H7zm3 3h1v3h-1z"/></svg>',
    }),
    raw_mutton: Object.freeze({
      id: "raw_mutton",
      smeltsTo: "cooked_mutton",
      name: "生羊腿",
      kind: "material",
      maxStack: MATERIAL_MAX_STACK,
      description: "吃生肉小心食物中毒，长按鼠标左键食用",
      edible: Object.freeze({ satiety: 30, poisonChance: 0.5, poisonDamage: 50, poisonHours: 1 }),
      icon: makeMuttonIcon(),
    }),
    algorithm_chicken_leg: Object.freeze({
      id: "algorithm_chicken_leg",
      smeltsTo: "cooked_algorithm_chicken_leg",
      name: "斌神培育的算法鸡腿",
      kind: "material",
      maxStack: MATERIAL_MAX_STACK,
      description: "吃生肉小心食物中毒，长按鼠标左键食用",
      edible: Object.freeze({ satiety: 20, poisonChance: 0.5, poisonDamage: 30, poisonHours: 1 }),
      icon: makeChickenLegIcon(),
    }),
    zombie_elbow: Object.freeze({
      id: "zombie_elbow",
      name: "僵尸肘子",
      kind: "material",
      maxStack: MATERIAL_MAX_STACK,
      description: "奇怪的肘子，真的可以吃吗",
      edible: Object.freeze({ satiety: 20, poisonChance: 1, slowFactor: 0.3, slowHours: 1 }),
      icon: makeElbowIcon(),
    }),
    silk: Object.freeze({
      id: "silk",
      name: "丝线",
      kind: "material",
      maxStack: MATERIAL_MAX_STACK,
      description: "野人猎手身上搜刮到的奇怪物品",
      icon: makeSilkIcon(),
    }),
    comfortable_bed: Object.freeze({
      id: "comfortable_bed",
      name: "舒服的床",
      kind: "material",
      maxStack: MATERIAL_MAX_STACK,
      description: "帮你熬过晚上，睡觉把",
      placeType: "bed",
      icon: makeBedIcon(),
    }),
    wood_bow: Object.freeze({
      id: "wood_bow",
      name: "木弓",
      kind: "equipment",
      maxStack: 1,
      maxDurability: 30,
      weaponType: "bow",
      attackDamage: 40,
      attackBonus: 0,
      description: "装备，远程攻击，单次伤害40",
      icon: makeBowIcon(),
    }),
    creation_scroll: Object.freeze({
      id: "creation_scroll",
      worldUse: "creationScroll",
      name: "创世卷轴",
      kind: "equipment",
      maxStack: MATERIAL_MAX_STACK,
      unbreakable: true,
      description: "学习部重要成员张嘉颂开发的卷轴，可以助你合成工具台，拿在手上右键点击",
      icon: makeScrollIcon(),
    }),
    storage_chest: Object.freeze({
      id: "storage_chest",
      name: "储物箱",
      kind: "material",
      maxStack: MATERIAL_MAX_STACK,
      description: "可以容纳物品的箱子",
      placeType: "storage_chest",
      icon: makeChestIcon(),
    }),
    furnace: Object.freeze({
      id: "furnace",
      name: "熔炼炉",
      kind: "material",
      maxStack: MATERIAL_MAX_STACK,
      description: "没有什么是不可以烧的哈哈哈哈哈哈哈哈哈",
      placeType: "furnace",
      icon: makeFurnaceIcon(),
    }),
    cooked_mutton: Object.freeze({
      id: "cooked_mutton",
      name: "熟羊腿",
      kind: "material",
      maxStack: MATERIAL_MAX_STACK,
      description: "美味可口",
      edible: Object.freeze({ satiety: 60, poisonChance: 0 }),
      icon: makeCookedMuttonIcon(),
    }),
    cooked_algorithm_chicken_leg: Object.freeze({
      id: "cooked_algorithm_chicken_leg",
      name: "熟斌神培育的算法鸡腿",
      kind: "material",
      maxStack: MATERIAL_MAX_STACK,
      description: "美味可口",
      edible: Object.freeze({ satiety: 40, poisonChance: 0 }),
      icon: makeCookedChickenIcon(),
    }),
    strange_waste: Object.freeze({
      id: "strange_waste",
      name: "奇怪废料",
      kind: "material",
      maxStack: MATERIAL_MAX_STACK,
      description: "真的可以吃吗",
      edible: Object.freeze({ satiety: 0, poisonChance: 0, kills: true }),
      icon: makeWasteIcon(),
    }),
  });

  // Crafting recipes. `costs` maps itemId → required count.
  const additions = {};
  const recipes = [];
  function addItem(id, name, description, art, properties = {}, costs) {
    const icon = art.startsWith("<svg") ? art : '<svg viewBox="0 0 16 16">' + art + '</svg>';
    additions[id] = Object.freeze({id,name,description,icon,caveIcon:true,
      kind:properties.maxDurability ? "equipment" : "material",maxStack:properties.maxDurability ? 1 : 64,...properties});
    if (costs) recipes.push(Object.freeze({id:"recipe_"+id,output:id,count:1,costs:Object.freeze(costs)}));
  }
  for (const mineral of Wilds.MINERALS) {
    const {id,name,color,tier}=mineral;
    addItem(id,name,"至少需要"+({2:"石",3:"铁",6:"钻石"})[tier]+"镐开采",
      '<path stroke="#151426" fill="'+color+'" d="'+mineral.cut[0]+'"/><path fill="#eefaffaa" d="'+mineral.cut[1]+'"/>');
  }
  const tools = {
    pickaxe:["镐","挖掘3×3范围内的岩石或矿物",3],
    axe:["斧头","砍伐3×3范围内的树木",3],
    shovel:["铲子","挖掘5×5范围内的土块或沙子",1],
    hoe:["锄头","开垦3×3范围内的草地",2],
  };
  const toolFlavor = {
    iron: {
      pickaxe: "铁镐结实耐用，凿起矿来叮当响。",
      axe: "斧刃锋利，斧柄也耐用。砍柴前先想好木料往哪儿堆。",
      shovel: "铲头厚实，挖土掘沙都很顺手，也挺耐用。",
      hoe: "趁手又耐用，开垦完菜地，腰倒是先酸了。",
    },
    gold: {
      pickaxe: "凿矿飞快，镐尖却磨得让人心疼。",
      axe: "树倒得快，斧刃钝得也快。",
      shovel: "挖沙快得像赶潮，金铲头可经不起久磨。",
      hoe: "开荒是把快手，就是有点娇贵。",
    },
    platinum: {
      pickaxe: "镐尖坚硬，很耐磨。矿灯换了好几盏，它还在叮当响。",
      axe: "砍柴利落，格外耐用。木屋盖好了，斧刃还泛着银光。",
      shovel: "铲起砂土来干净利落，久经磨砺的铲面还能照出人影。",
      hoe: "开垦省力，十分耐用。锄过一季又一季，刃口依旧雪亮。",
    },
    diamond: {
      pickaxe: "晶蓝镐尖极其耐磨，连黑曜石也凿得动。",
      axe: "伐木如切瓜，锋刃经久不钝。眨个眼，又多了一堆木料。",
      shovel: "掘土如飞，极其耐磨。铲头还没磨花，背包先装满了。",
      hoe: "开垦飞快，极其耐用。地都翻完了，种子还够吗？",
    },
  };
  for(const [metal,label,tier,life,speed] of [
    ["iron","铁",3,2,1.5],["gold","金",4,.5,3],["platinum","铂金",5,4,1.5],["diamond","钻石",6,6,3]
  ]) {
    const blade=BASE_ITEMS.stone_sword;
    const goldBlade=metal==="gold";
    const damage=({iron:30,gold:60,platinum:40,diamond:40})[metal];
    const tint=Wilds.MINERALS.find(m=>m.id===metal).color;
    const swordArt=blade.icon.replaceAll("#94968a",tint).replaceAll("#cbc9b6","#f6ffff").replaceAll("#5f6259",tint);
    const flavor={iron:"锻打成形的铁刃，轻巧耐用。",gold:"鎏金剑锋，锐利却易损。",
      platinum:"铂金长剑，锋刃经久不钝。",diamond:"晶蓝剑刃，适合长途探险。"};
    const skillText=goldBlade?"按对应键释放金光斩，对面前宽3格、长5格内的所有生物和怪物造成50点伤害，消耗5耐久，冷却8秒。按Tab更改键位。":"";
    addItem(metal+"_sword",label+"剑",flavor[metal]+"普通攻击造成"+damage+"点伤害。"+skillText,swordArt,
      {toolType:"sword",maxDurability:blade.maxDurability*life,attackBonus:damage-5,skill:goldBlade?"goldSlash":undefined},
      {wood:2,[metal]:4});
    for(const [type,[suffix,action,cost]] of Object.entries(tools)) {
      const base=BASE_ITEMS["stone_"+type], gold=metal==="gold";
      const color=Wilds.MINERALS.find(m=>m.id===metal).color;
      const art=base.icon.replaceAll("#94968a",color).replaceAll("#cbc9b6","#fffde5").replaceAll("#5f6259",color+"99");
      const description = toolFlavor[metal][type] + (gold
        ? "按对应键立即"+action+"，消耗5耐久，冷却10秒。按Tab更改键位。"
        : "");
      addItem(metal+"_"+type,label+suffix,description,art,{toolType:type,tier,
        speedMultiplier:base.speedMultiplier*speed,maxDurability:base.maxDurability*life,
        attackBonus:base.attackBonus||0,skill:gold?"harvest":undefined},{wood:2,[metal]:cost});
    }
  }
  addItem("ancient_gem","远古宝石","连接其他星球的神秘宝石",
    `<svg class="ancient-gem" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#18092f" stroke="#ad79ff" stroke-width="1.6" d="M25 2 40 14 38 32 23 46 8 34 9 16Z"/>
      <path fill="#45207d" d="M25 3 19 16 10 17Z"/>
      <path fill="#8e55ec" d="M25 3 27 11 19 16Z"/>
      <path fill="#32105c" d="M25 3 39 14 31 18 27 11Z"/>
      <path fill="#552592" d="M10 17 19 16 14 29 9 33Z"/>
      <path fill="#270c47" d="M39 14 37 32 31 28 31 18Z"/>
      <path fill="#6c2cc0" d="M37 32 23 45 31 28Z"/>
      <path fill="#401274" d="M9 33 14 29 23 45Z"/>
      <path fill="#250945" d="M19 16 27 11 31 18 31 28 23 39 14 29Z"/>
      <path fill="none" stroke="#9352ec" stroke-width="1.2" d="M10 17 19 16 25 3M39 14 31 18 27 11M37 32 31 28 23 40 14 29 9 33"/>
      <g class="gem-light">
        <circle cx="23" cy="24" r="11" fill="#7f21ff" opacity=".22"/>
        <circle cx="23" cy="24" r="7" fill="#ae43ff" opacity=".36"/>
        <path fill="#bf68ff" d="M27 10 27 20 37 20 27 26 21 39 20 28 11 27 20 22Z"/>
        <path fill="#f4dfff" d="M27 12 25 22 34 21 25 25 21 35 22 26 13 27 21 23Z"/>
        <circle cx="23.5" cy="24" r="2.1" fill="#fff"/>
      </g>
      <path fill="none" stroke="#e2c8ff" stroke-width="1.6" d="M10 22 10 17 19 9M37 28 37 32 31 37"/>
      <path fill="#f4dfff" d="M40 2 41 6 45 7 41 8 40 12 39 8 35 7 39 6ZM5 25 6 28 9 29 6 30 5 33 4 30 1 29 4 28Z"/>
    </svg>`);
  addItem("dungeon_wall","地牢墙","地牢中雕刻着古老纹饰的石墙",
    '<path fill="#40364f" stroke="#937f99" d="M1 2H15V14H1Z"/><path stroke="#e9af66" fill="none" d="M8 3L12 8L8 13L4 8Z"/>',{placeType:"dungeon_wall"});
  addItem("monster_cage","刷怪笼","地牢中召唤怪物的牢笼，破坏后不会掉落",
    '<path fill="#19142e" stroke="#77637f" d="M1 2H15V14H1Z"/><circle cx="8" cy="8" r="4" fill="#d751ff"/><path stroke="#998999" d="M4 2V14M8 2V14M12 2V14"/>',{placeType:"monster_cage"});
  addItem("life_necklace","生命项链","佩戴后生命上限增加30，耐久10个游戏日。",
    '<path fill="none" stroke="#ffd27a" d="M2 1Q1 9 8 10Q15 9 14 1"/><path fill="#1fcb90" stroke="#f6d284" d="M8 7L12 10L8 15L4 10Z"/><path fill="#bcffe4" d="M8 8L6 10L8 12Z"/>',
    {passive:"health",maxDurability:3000,healthBonus:30},{malachite:3,gold:2});
  addItem("jade_shield","翡翠护盾","佩戴后受到的攻击伤害降低50%，可抵挡150次攻击。",
    '<path fill="#166b58" stroke="#ffd484" d="M8 1L15 4L13 11L8 15L3 11L1 4Z"/><path fill="#54edba" d="M8 3L13 5L11 10L8 13Z"/><path fill="#e0ffda" d="M8 4L10 8L8 11L6 8Z"/>',
    {passive:"shield",maxDurability:150},{malachite:5,carbide:3});
  addItem("revival_armor","复活甲","佩戴后死亡时化为十字架，3秒后原地满血复活，保留物品。可触发20次，冷却1个游戏日。冷却期间死亡正常掉落。",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#252c33" d="M8 5l3.5-1.5h9L24 5l4.2 3.2-1.8 5.2-3-.8V21l1.8 4.4-2.2 2.4-7 1.4-7-1.4-2.2-2.4L8.6 21v-8.4l-3 .8L3.8 8.2Z"/>
      <path fill="#c7923f" d="M9.6 5.2 12 4.6h8l2.4.6-2 3.4h-8.8Z"/>
      <path fill="#ebd08b" d="M11.6 4.9h8.8l-.8 1.2h-7.2Z"/>
      <path fill="#677985" d="M5.4 8.7 8.4 6.4l1.2 1.8-.9 3.6-2.2.6Zm21.2 0-3-2.3-1.2 1.8.9 3.6 2.2.6Z"/>
      <path fill="#9eb1be" d="M6 8.8 8.2 7.1l.4.8-1.6 1.5Z"/>
      <path fill="#b88437" d="M5.6 11.4 8.9 10.6l-.2 1.1-2.6.8Zm20.8 0-3.3-.8.2 1.1 2.6.8Z"/>
      <path fill="#677985" d="M9.8 8.8h12.4v10.4L16 21.8 9.8 19.2Z"/>
      <path fill="#9eb1be" d="M9.8 8.8H16v13l-6.2-2.6Z"/>
      <path fill="#3d4a54" d="M16 8.8h6.2v10.4L16 21.8Z"/>
      <path fill="none" stroke="#c7923f" stroke-width="1.2" d="M10.2 8.8h11.6M10.1 19.1 16 21.5l5.9-2.4"/>
      <path fill="#5c422a" d="M9.6 19.4 16 21.9l6.4-2.5.4 1.6L16 23.6l-6.8-2.6Z"/>
      <path fill="#677985" d="M9.2 21.4 16 23.8l6.8-2.4 1 2.3L16 26.2 8.2 23.7Z"/>
      <path fill="#3d4a54" d="M16 23.8l6.8-2.4 1 2.3L16 26.2Z"/>
      <path fill="#536470" d="M8.6 24.1 16 26.4l7.4-2.3.5 1.8L16 28.1 8.1 25.9Z"/>
      <path fill="#3d4a54" d="M16 26.4l7.4-2.3.5 1.8L16 28.1Z"/>
      <path fill="none" stroke="#c7923f" stroke-width=".9" d="M8.5 23.8 16 26.2l7.5-2.4"/>
      <path fill="#4b3520" d="M10.4 9.1h1.5v2.3h-1.5zm9.7 0h1.5v2.3h-1.5z"/>
      <path fill="#a36e2c" d="M14.6 9.8h2.8v3.1h2.9v2.8h-2.9v4.1h-2.8v-4.1h-2.9v-2.8h2.9Z"/>
      <path fill="#e3be70" d="M15.1 10.2h1.8v3.1h2.9v1.8h-2.9v4.1h-1.8v-4.1h-2.9v-1.8h2.9Z"/>
      <path fill="#fff0c2" d="M15.1 10.2H16v9h-.9zm-2.9 3.1H16v.9h-3.8z" opacity=".55"/>
      <path fill="#1f8f6f" stroke="#5a4320" stroke-width=".6" d="M16 11.7l2.5 2.5-2.5 2.5-2.5-2.5Z"/>
      <path fill="#5ad9ab" d="M16 12.4l1.7 1.8L16 16l-1.7-1.8Z"/>
      <path fill="#e3fff4" d="M16 12.5v1.7h-1.6Z"/>
      <circle cx="11.2" cy="18.2" r=".7" fill="#ebd08b"/>
      <circle cx="20.8" cy="18.2" r=".7" fill="#ebd08b"/>
      <circle cx="16" cy="22.8" r=".75" fill="#ebd08b"/>
      <circle cx="10.2" cy="24.2" r=".6" fill="#d9c698"/>
      <circle cx="21.8" cy="24.2" r=".6" fill="#d9c698"/>
    </svg>`,
    {passive:"revive",maxDurability:20},{malachite:5,diamond:2,iron:10,wood:10});
  addItem("marble_floor","白色大理石砖","高级装饰地板",
    '<path fill="#879397" d="M1 2H15V15H1Z"/><path fill="#f6f5eb" d="M1 1H15V13H1Z"/><path stroke="#c0cbd2" fill="none" d="M1 10L7 7L9 3L14 1M7 7L12 9L15 7"/>',
    {placeType:"wood_floor"},{calcium:2,rock:1});
  addItem("lantern","灯笼","放在首饰栏可照亮周围，耐久3个游戏日，睡眠跳过的时间不消耗耐久。",
    '<path stroke="#e69a41" fill="none" d="M5 5V2H11V5"/><path fill="#79412c" stroke="#34202a" d="M3 5H13V14H3Z"/><path fill="#ff9d22" d="M4 6H12V13H4Z"/><path fill="#fff6a0" d="M6 7H10V12H6Z"/><path stroke="#ffd270" d="M2 5H14M2 14H14"/>',
    {passive:"light",maxDurability:900},{sulfur:2,wood:2});
  addItem("yuanrong_crossbow","元戎精械弩","极其强大的远程武器",
    '<path fill="#784125" stroke="#321e18" d="M6 5H10V15H6Z"/><path d="M1 7L3 4H13L15 7L10 6H6Z" fill="#edb34f" stroke="#603721"/><path stroke="#c7d8e4" d="M1 8L8 12L15 8M5 1V8M8 1V10M11 1V8"/><path fill="#ffe08e" d="M6 10H10V12H6Z"/>',
    {maxDurability:60,weaponType:"bow",volleySize:3,attackDamage:60,attackBonus:0},
    {sulfur:4,carbide:4,brass:3,iron:10});
  addItem("water_gun","水枪","可以呲水的玩具，具体用途玩家自行实验",
    '<path fill="#17c4ef" stroke="#125788" d="M1 5H13V9H8L6 14H3L4 9H1Z"/><path fill="#ff943d" d="M12 5H16V8H12ZM2 2H9V5H2Z"/><path stroke="#c7ffff" d="M3 7H10"/>',
    {maxDurability:100,skill:"waterJet"},{iron:5,brass:3,carbide:3,rock:8});

  addItem("desert_stone","沙漠密石","晒了千年太阳居然还没烤化的黄色密石沙砖，做墙做门自带防晒气质",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#5a3a0f" d="M16 2 29 8.5v15L16 30 3 23.5v-15Z"/>
      <path fill="#f7d574" d="M16 3.5 27.4 9.2 16 14.8 4.6 9.2Z"/>
      <path fill="#dca235" d="M4.6 9.2 16 14.8v13.6L4.6 22.7Z"/>
      <path fill="#aa731e" d="M27.4 9.2 16 14.8v13.6l11.4-5.7Z"/>
      <path fill="none" stroke="#855613" stroke-width="1.2" d="M4.6 15.8 16 21.4l11.4-5.6M10.2 12.1v6.6M21.8 12.1v6.5M10.2 18.6v6.8M21.8 18.6v6.8"/>
      <path fill="#fff0ad" d="M16 5.1 24.4 9.2 16 13.1 7.6 9.2Z" opacity=".62"/>
      <path fill="#ffefb2" d="M7 11.4 13.5 14.6v1.4L7 12.8Z" opacity=".35"/>
      <path fill="none" stroke="#ffe591" stroke-width=".9" d="M16 14.8 4.6 9.2M16 14.8 27.4 9.2M16 14.8v13.6" opacity=".6"/>
    </svg>`);
  addItem("cactus","仙人掌","浑身长刺的高冷绿植，站太近它会热情地给你扎一针，塞工具台榨汁倒是很上头",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <ellipse cx="16" cy="27.5" rx="9" ry="2.6" fill="#2c2410" opacity=".45"/>
      <path fill="#17381b" d="M11.5 6.5Q16 2.5 20.5 6.5V27h-9Z"/>
      <path fill="#17381b" d="M4.5 13.5Q4.5 10.5 7.5 10.5T10.5 13.5V19h3v4.5h-6q-3 0-3-3Z"/>
      <path fill="#17381b" d="M27.5 15.5q0-3-3-3t-3 3v3h-3v4.5h6q3 0 3-3Z"/>
      <path fill="#2d7637" d="M12.5 7.3Q16 3.8 19.5 7.3V26.2h-7Z"/>
      <path fill="#3ea14a" d="M13.6 7.5Q16 5 17.5 7.5V26h-3.9Z"/>
      <path fill="#70cb6b" d="M14.4 7.8Q15.2 6.4 16 7.8V25.5h-1.6Z"/>
      <path fill="#389444" d="M5.6 13.6Q5.6 11.6 7.5 11.6t1.9 2v6.6h3v2.2H7.5q-1.9 0-1.9-1.9Z"/>
      <path fill="#30843c" d="M26.4 15.6q0-2-1.9-2t-1.9 2v4.6h-3v2.2h4.9q1.9 0 1.9-1.9Z"/>
      <path fill="#ff6f7d" d="M16 2.2 17.6 5.2 20.2 5.6 17.8 7 16 5.8 14.2 7 11.8 5.6 14.4 5.2Z"/>
      <circle cx="16" cy="5.2" r="1.4" fill="#ffe66b"/>
      <path stroke="#f7f4c2" stroke-width="1" stroke-linecap="round" d="M11 10l-1.5-.8m11.5 2 1.5-.8M11 15l-1.5-.6m11.5 2 1.5-.6m-11.5 5-1.5-.5m11.5 2 1.5-.5M4.5 15l-1.4-.5m24.4 2.5 1.4-.5"/>
    </svg>`);
  addItem("cactus_juice","仙人掌液","喝一口瞬间清凉加血50、移速提升30%还贴心退你空瓶；喂给骆驼或鸵鸟还能让它们认你当大哥（或回血）！长按鼠标左键饮用",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <defs><linearGradient id="cjLiq" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8aff97"/><stop offset="1" stop-color="#1ca858"/></linearGradient></defs>
      <path fill="#1b3324" d="M11.5 3.5h9v3.8l-2 1.6v3.2L24.5 19a7.5 7.5 0 0 1-1.5 9.2 9.5 9.5 0 0 1-14 0A7.5 7.5 0 0 1 7.5 19l6-6.9V8.9l-2-1.6Z"/>
      <path fill="#bfead6" d="M12.6 5.2h6.8v1.5l-2 1.6v4.3l6.1 7a6.3 6.3 0 0 1-1.2 7.8 8.3 8.3 0 0 1-12.6 0 6.3 6.3 0 0 1-1.2-7.8l6.1-7V8.3l-2-1.6Z"/>
      <path fill="url(#cjLiq)" d="M9.6 19.6Q16 17.5 22.4 19.6l1.3 1.4a5.4 5.4 0 0 1-1 6.1 7.5 7.5 0 0 1-13.4 0 5.4 5.4 0 0 1-1-6.1Z"/>
      <path fill="#b8ffd0" d="M10.2 19.9Q16 18.2 21.8 19.9q-5.8 1.4-11.6 0Z" opacity=".88"/>
      <circle cx="13.5" cy="24" r="1.4" fill="#d8ffdf" opacity=".85"/>
      <circle cx="19" cy="22.4" r=".95" fill="#e9ffed" opacity=".9"/>
      <path fill="#d9a156" stroke="#6b4418" stroke-width=".9" d="M12.5 2.4h7v3.2h-7z"/>
      <path fill="#fff8d1" d="M13.5 3.1h5v1h-5z" opacity=".6"/>
      <path fill="#ffffff" d="M10.5 20.5Q9.4 23 11 26.2q.5.4 1.1-.1-.9-2.5-.2-5.1Z" opacity=".55"/>
    </svg>`,
    {edible:Object.freeze({satiety:0,healthRestore:50,speedBoostFactor:1.3,speedBoostHours:1,returnItem:"glass_bottle"})},{cactus:2,glass_bottle:1});
  addItem("scorpion_stinger","蝎子毒刺","沙漠蝎子脾气爆起来甩出的尾针，蛰谁谁腿软一半，造毒枪的硬通货",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#200d24" d="M4.5 25Q10.5 22 14.5 14.5Q18.5 7 27.5 3.5Q25.5 12 20 18.5Q14.5 25.5 6.5 28Z"/>
      <path fill="#6d2d66" d="M6.2 24.4Q11.8 21.5 15.6 14.8Q19.2 8.4 25.8 5.2Q23.5 12.2 18.6 17.8Q13.6 23.6 7.4 26.2Z"/>
      <path fill="#a35197" d="M8.5 22.8Q13.4 19.6 16.8 14Q19.8 9.2 24 6.6Q18.8 10.6 14.8 16.6Z"/>
      <path stroke="#351332" stroke-width="1.2" fill="none" d="M9.8 24.6 8.2 21.8M14 21.5 11.4 18.6M18 17.4 15.2 14.6M21.4 12.8 18.8 10.4"/>
      <path fill="#65f750" stroke="#1e5e14" stroke-width=".9" d="M24.2 5.4Q28 3.2 29.4 2.6Q28.6 6.2 26.4 8.2Q24.2 7.2 24.2 5.4Z"/>
      <path fill="#ddffaa" d="M25.2 5.4 27.8 3.8 26.4 6.6Z"/>
      <circle cx="27.2" cy="11" r="2" fill="#73ff57" stroke="#226e15" stroke-width=".7"/>
      <circle cx="26.6" cy="10.3" r=".7" fill="#efffcc"/>
    </svg>`);
  addItem("camel_hump","驼峰","沙漠骆驼自带的移动能量宝库，吃一口恢复50饱食度，还能获得12小时饱腹保证，彻底告别饿肚子",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <ellipse cx="16" cy="26.5" rx="12.5" ry="2.6" fill="#2a1c0c" opacity=".42"/>
      <path fill="#45270e" d="M3 24Q5 14 10 9Q14 4.5 18 7Q23 9.5 27.5 17Q29.5 21 28.5 24.5Q16 28 3 24Z"/>
      <path fill="#b97b38" d="M4.8 23.2Q6.8 14.8 11 10.2Q14.5 6.4 17.6 8.4Q22 10.8 26.2 17.5Q27.5 20.5 26.9 23.4Q16 26.2 4.8 23.2Z"/>
      <path fill="#e3ab62" d="M6.8 20.4Q9.4 12.6 13.5 9.2Q16 7.4 18.4 9.5Q21.2 12 22.8 16.5Q16 14 6.8 20.4Z"/>
      <path fill="#fae0aa" d="M10.5 12.6Q13.5 9.4 16.4 10Q14.4 12.4 11.4 15.2Z" opacity=".82"/>
      <path fill="#7a441a" d="M6 21.8Q16 24.6 26.4 21.6l.5 1.8Q16 26.2 4.8 23.2Z"/>
      <path fill="#fff0c8" d="M14 14.5 16 12.5 18.2 14.5 16 16.5Z" opacity=".72"/>
    </svg>`,
    {edible:Object.freeze({satiety:50,satietyLockHours:12})});
  addItem("desert_core_fragment","沙漠核心碎片","沙漠水井暗河尽头捞出的神秘金片，凑齐10片再配3颗蛇灵之心，就能在工具台拼出完整的沙漠核心",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="10.5" fill="#ffba33" opacity=".16"/>
      <path fill="#5e3206" stroke="#ffe88c" stroke-width="1.2" d="M15.5 2.5 26.5 9.5 24 23 14.5 29.5 5 22 6.8 9Z"/>
      <path fill="#cf7c10" d="M15.5 4.2 25 10.2 22.8 22 14.6 27.6 6.6 21.2 8 10Z"/>
      <path fill="#ffb929" d="M15.5 4.2 19.6 15.4 6.6 21.2 8 10Z"/>
      <path fill="#ffe47a" d="M15.5 4.2 18 11.5 10.8 14.4 8 10Z"/>
      <path fill="#fff9d6" d="M15.5 6.4 17 11.2 12.4 12.8Z"/>
      <path fill="none" stroke="#fff3ba" stroke-width="1" d="M15.5 4.2 19.6 15.4 22.8 22M19.6 15.4 6.6 21.2" opacity=".75"/>
      <path fill="#fff9de" d="M25.2 4l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2L22.2 7l2.2-.8Z"/>
    </svg>`);
  addItem("snake_heart","蛇灵之心","响尾蛇胸腔里还在微微发烫的毒火心脏！凑齐3颗配10片沙漠核心碎片和1把沙漠密钥，就能在工具台合成沙漠核心",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="17" r="10.5" fill="#d93b2f" opacity=".2"/>
      <path fill="#451018" d="M16 28C8 22 4.5 16 5.5 10.5 6.4 5.8 12.4 4.8 16 9.5 19.6 4.8 25.6 5.8 26.5 10.5 27.5 16 24 22 16 28Z"/>
      <path fill="#c42b37" d="M16 25.8C9.8 20.8 6.8 15.6 7.5 11.2 8.2 7.5 12.8 6.8 16 11.2 19.2 6.8 23.8 7.5 24.5 11.2 25.2 15.6 22.2 20.8 16 25.8Z"/>
      <path fill="#ff6652" d="M11 9.5Q13 8.8 15 11.5Q12.2 12.8 9.8 15.2Q8.6 12 11 9.5Z"/>
      <path fill="#8ef768" stroke="#1d5910" stroke-width=".9" d="M16 12.8l3.2 4.2-3.2 4.8-3.2-4.8Z"/>
      <path fill="#eaffd6" d="M16 14.4l1.5 2.4-1.5 2.2Z"/>
      <path fill="none" stroke="#ffd885" stroke-width="1" d="M12 7l1.5-2.6M20 7l-1.5-2.6" opacity=".8"/>
    </svg>`);
  addItem("desert_key","沙漠密钥","击败沙漠密室里的沙漠领主才能掉落的古老黄金钥匙，齿纹里还嵌着沙粒。合成沙漠核心时必须带上它，没有钥匙核心可不认账",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="13" fill="#ffc62e" opacity=".16"/>
      <path fill="#4a2a05" d="M10.5 3.5a7 7 0 0 1 6.6 9.4L28 23.8v3.4l-3.4.3-1.1-1.4-2 .3-.2-2.2-2.2-.1-.2-2.3-3.7-3.7A7 7 0 1 1 10.5 3.5Z"/>
      <path fill="#e8a91c" d="M10.5 5.3a5.2 5.2 0 0 1 5 7.2l11 11v1.1l-1.4.1-.8-1.1-2.3.3-.3-2.4-2.3-.1-.2-2.5-4-4a5.2 5.2 0 1 1-4.7-9.6Z"/>
      <path fill="#ffe58a" d="M8 6.5a3.8 3.8 0 0 1 4.4-.9 4.9 4.9 0 0 0-3.8 3.1c-.6 1.2-.9 2.600-.6 3.800A3.800 3.800 0 0 1 8 6.500Z"/>
      <circle cx="10.5" cy="10.5" r="2" fill="#4a2a05"/>
      <circle cx="10.5" cy="10.5" r="1" fill="#fff3bd"/>
    </svg>`);
  addItem("desert_core","沙漠核心","10片沙漠核心碎片、3颗蛇灵之心与1把沙漠密钥融为一炉的沙海之心，带它去沙漠正中心的祭坛点击图腾试试看",
    `<svg viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="24" r="21" fill="#ffaa1c" opacity=".18"/>
      <circle cx="24" cy="24" r="17.5" fill="#4f2905" stroke="#ffd86e" stroke-width="2"/>
      <path fill="#8e520e" stroke="#ffdf7a" stroke-width="1.2" d="M24 2.5 29 10.5 39 9 37.5 19 45.5 24 37.5 29 39 39 29 37.5 24 45.5 19 37.5 9 39 10.5 29 2.5 24 10.5 19 9 9 19 10.5Z"/>
      <circle cx="24" cy="24" r="12.5" fill="#3a1c03" stroke="#ffea99" stroke-width="1.5"/>
      <path fill="#d4720a" d="M24 12.5 34.5 24 24 35.5 13.5 24Z"/>
      <path fill="#ffb729" d="M24 13.8 32.2 24 24 34.2 15.8 24Z"/>
      <path fill="#ffe887" d="M24 14.5 29 24 24 26 19 24Z"/>
      <circle cx="24" cy="24" r="4.8" fill="#fff7d1"/>
      <circle cx="24" cy="24" r="2.6" fill="#ffffff"/>
      <path fill="none" stroke="#ffefb0" stroke-width="1.3" d="M24 6v4m0 28v4M6 24h4m28 0h4" opacity=".85"/>
    </svg>`,
    {},{desert_core_fragment:10,snake_heart:3,desert_key:1});
  addItem("mount_saddle","坐骑鞍","可装在驯服的骆驼或鸵鸟上骑乘疾驰，也可直接套在牛身上将其驯服并原地待命（牛配犁耙能边走边耕地）",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#2d170b" d="M4 13Q7 8 11.5 9.5Q16 11.5 20.5 9.5Q25 8 28 13l-1 10H22l-.5-4.5h-11L10 23H5Z"/>
      <path fill="#9c4824" d="M5.5 13.2Q8 9.6 11.8 11Q16 12.8 20.2 11Q24 9.6 26.5 13.2l-.8 8.4H22.8l-.6-4.8H9.8L9.2 21.6H6.3Z"/>
      <path fill="#c46635" d="M7 13Q9 10.6 12.2 11.8Q16 13.6 19.8 11.8Q23 10.6 25 13l-.3 3.4H7.3Z"/>
      <path fill="#e8ba4d" stroke="#613b10" stroke-width=".9" d="M12.5 12h7v5.5h-7Z"/>
      <path fill="#fff0ad" d="M13.5 13h5v1.6h-5Z"/>
      <path stroke="#f0c457" stroke-width="1.8" fill="none" d="M9.5 18.5v5.5a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-1m8-4.5v5.5a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-1"/>
      <path stroke="#592813" stroke-width="1" fill="none" d="M8 15.5h4.2m7.6 0H24" opacity=".8"/>
      <circle cx="9.6" cy="24.2" r="1.2" fill="#ffe487"/><circle cx="22.4" cy="24.2" r="1.2" fill="#ffe487"/>
    </svg>`);

  addItem("desert_wall","沙漠密石墙","用沙漠密石和细沙块夯成的黄色高墙，防晒隔热，还能优雅地把苦力怕拦在门外",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#5d3d10" d="M3 5h26v23H3Z"/>
      <path fill="#f7da7d" d="M4 4h24v6H4Z"/>
      <path fill="#e3ad42" d="M4 10h24v17H4Z"/>
      <path fill="#c48a28" d="M4 21h24v6H4Z"/>
      <path stroke="#7c5216" stroke-width="1.4" d="M4 10h24M4 16h24M4 22h24M12 10v6M22 10v6M8 16v6M18 16v6M13 22v5M24 22v5"/>
      <path fill="#fff0ad" d="M5 5h22v2H5Z" opacity=".78"/>
      <path stroke="#ffe394" stroke-width=".9" d="M4 10h24M4 16.6h24" opacity=".5"/>
      <path fill="#9c6a1f" d="M25 10h3v17h-3Z" opacity=".35"/>
    </svg>`,
    {placeType:"desert_wall"},{desert_stone:2,fine_sand:1});
  addItem("desert_roof","沙漠密石天花板","沙漠密石配木梁的砂岩屋顶，封顶成一个房间后再大的沙尘暴也糊不到脸",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#5c3a12" d="M2 3h28v26H2Z"/>
      <path fill="#f0c158" d="M3 4h26v5.5H3Z"/>
      <path fill="#d89f36" d="M3 10.5h26v5.5H3Z"/>
      <path fill="#eab84b" d="M3 17h26v5.5H3Z"/>
      <path fill="#c98e2c" d="M3 23.5h26V28H3Z"/>
      <path fill="#804c24" d="M3 3h4v26H3zm22 0h4v26h-4z"/>
      <path fill="#fff0b0" d="M7 4h18v1.4H7zm0 13h18v1.4H7z" opacity=".72"/>
      <path stroke="#7d5216" stroke-width="1.2" d="M7 9.8h18M7 16.3h18M7 22.8h18M15 4v6M11 10.5V16m9-5.5V16M16 17v5.5m-4 1V28m8-4.5V28"/>
    </svg>`,
    {placeType:"desert_roof"},{desert_stone:2,wood:1});
  addItem("desert_floor","沙漠密石地板","明晃晃的砂岩密石地砖，踩在上面自带异域宫廷滤镜，顺便防沙防尘",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#6d4813" d="M2 7h28v19H2Z"/>
      <path fill="#f4cf6a" d="M3 8h26v16H3Z"/>
      <path fill="#dca238" d="M4 9h11.5v7H4zm12.5 7H28v7H16.5Z"/>
      <path fill="none" stroke="#8f611b" stroke-width="1.2" d="M3 16h26M16 8v16M5.5 10.5h8v3.5h-8zm13 8h8v3.5h-8z"/>
      <path fill="#fff2b5" d="M3 8h26v1.6H3zm0 0h1.6v16H3z" opacity=".72"/>
      <circle cx="5.5" cy="10.5" r=".9" fill="#ffe98e"/><circle cx="26.5" cy="10.5" r=".9" fill="#ffe98e"/>
      <circle cx="5.5" cy="21.5" r=".9" fill="#ffe98e"/><circle cx="26.5" cy="21.5" r=".9" fill="#ffe98e"/>
    </svg>`,
    {placeType:"desert_floor"},{desert_stone:1,fine_sand:1});
  addItem("desert_door","沙漠密石门","厚实沉重的砂岩镶木大门，进出记得关好，不然屋里能扫出二斤沙子",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#52350f" d="M6 2h20v28H6Z"/>
      <path fill="#9d6d22" d="M7.5 3.5h17v25.5h-17Z"/>
      <path fill="#e8b64c" d="M9.5 5.5h13v22.5h-13Z"/>
      <path fill="#c48a28" d="M11 7.5h4.2v7.5H11zm5.8 0H21v7.5h-4.2zM11 17h4.2v8.5H11zm5.8 0H21v8.5h-4.2z"/>
      <path fill="#fff0ad" d="M9.5 5.5h13v1.5h-13z" opacity=".78"/>
      <path stroke="#6e4814" stroke-width="1.2" d="M16 5.5v22.5M9.5 16h13"/>
      <circle cx="19.8" cy="16.5" r="2.2" fill="#ffe073" stroke="#59350b" stroke-width=".9"/>
      <path fill="#fff8d4" d="M6 2h20v2H6z" opacity=".45"/>
    </svg>`,
    {placeType:"desert_door"},{desert_stone:3,wood:2});

  addItem("desert_pillar","沙漠石柱","刻有古沙图纹的砂岩石柱，岁月吹不垮它，你的镐子也不行",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#59390f" d="M6 2h20v5h-3v18h3v5H6v-5h3V7H6Z"/>
      <path fill="#f7da7c" d="M7.5 3.2h17v2.8h-17zm0 23h17v2.8h-17z"/>
      <path fill="#dca53a" d="M10.2 7h11.6v18H10.2Z"/>
      <path fill="#f7d572" d="M11.4 7h3.2v18h-3.2Z"/>
      <path fill="#9d6b1b" d="M18.6 7h2.4v18h-2.4Z"/>
      <path stroke="#754e13" stroke-width="1" d="M14.8 7.5v17M18.4 7.5v17"/>
      <path fill="#ffe98e" stroke="#6d4711" stroke-width=".8" d="M9.6 10.5h12.8v2H9.6zm0 9h12.8v2H9.6z"/>
      <path fill="#fff8d1" d="M8.5 3.6h15v1h-15z" opacity=".8"/>
    </svg>`,
    {placeType:"desert_pillar"});
  addItem("desert_totem","沙漠图腾","沙漠中心祭坛上的远古金纹图腾，手捧沙漠核心靠近点按即可唤醒它的光芒",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="9" r="7" fill="#ffd957" opacity=".24"/>
      <path fill="#54360d" d="M7 25h18v5H7zm2-3h14v3H9zm2.5-15L16 2l4.5 5 1 15h-11Z"/>
      <path fill="#e3ae3f" d="M12.5 7.6 16 3.6l3.5 4 .8 14.4h-8.6Z"/>
      <path fill="#fae18a" d="M12.9 7.8 16 4.2v17.4h-3.6Z"/>
      <path fill="#fff3b5" stroke="#855613" stroke-width=".9" d="M16 7.5 18.8 11 16 14.5 13.2 11Z"/>
      <path fill="#ffb929" d="M16 9 17.5 11 16 13 14.5 11Z"/>
      <path stroke="#8a5a14" stroke-width="1.2" d="M13 16.5h6m-5.5 2.5h5"/>
      <path fill="#f5cb66" d="M8 26h16v1.6H8zm2-3h12v1.2H10z"/>
      <path stroke="#fff7c4" stroke-width=".9" d="M8 11l3-1m13 1-3-1M16 1v2.2"/>
    </svg>`,
    {placeType:"desert_totem"});

  addItem("scorpion_venom_gun","蝎子毒枪","塞进了黄铜、电石、铂金、碳酸钙和蝎子毒刺的豪华毒镖枪！射程远且击中怪物可令其移速暴降50%",
    `<svg viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="38" cy="19" r="6" fill="#6bf74d" opacity=".28"/>
      <path fill="#2d190e" stroke="#180c06" stroke-width="1.4" d="M5 24 14 23 13 38 7 37 8 28 4 27Z"/>
      <path fill="#7a4c28" d="M7.5 24.5h5l-.8 11.5h-3.6Z"/>
      <path fill="#5c3e16" stroke="#241608" stroke-width="1.4" d="M11 17h21l2 1.5h10v4H34l-2 2H11Z"/>
      <path fill="#d9a441" d="M12.5 18.2h18.5v4.8H12.5Z"/>
      <path fill="#ffe48f" d="M13 18.8h17.5v1.5H13Z"/>
      <path fill="#c8dceb" stroke="#364e66" stroke-width="1.1" d="M31.5 19.2H43v3H31.5Z"/>
      <path fill="#f2fbff" d="M32 19.7h10v.9H32Z"/>
      <rect x="17" y="13" width="9" height="5.5" rx="2.5" fill="#2c1638" stroke="#dfbdff" stroke-width="1.2"/>
      <rect x="18.6" y="14.4" width="5.8" height="2.8" rx="1.2" fill="#82ff59"/>
      <path fill="#e3ffcf" d="M19.5 14.9h4v.9h-4Z"/>
      <path fill="#b768f0" stroke="#3a194d" stroke-width=".8" d="M21 20.6l2.4-1.8 2.4 1.8-2.4 2.2Z"/>
      <path fill="#74ff52" stroke="#1b5910" stroke-width="1" d="M41.5 18 46.5 20.7 41.5 23.4Z"/>
      <circle cx="45" cy="20.7" r="1.2" fill="#e9ffcf"/>
    </svg>`,
    {maxDurability:80,weaponType:"bow",projectileType:"venom_bolt",attackDamage:35,attackBonus:0},
    {brass:3,scorpion_stinger:4,carbide:3,platinum:2,calcium:2});
  addItem("charge_hammer","冲锋神锤","从沙漠领主手里抢来的传家宝重锤！普攻伤害30，按技能键可朝目标方向霸道冲锋（冲锋期间无敌），对沿途单位造成2秒眩晕与20点伤害（按Tab更改键位）",
    `<svg viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="14" r="13" fill="#ffcf4a" opacity=".2"/>
      <path fill="#3b2310" stroke="#1d1106" stroke-width="1.4" d="M21.2 19h5.6v24.5h-5.6Z"/>
      <path fill="#7b4b22" d="M22.5 20h3v22.5h-3Z"/>
      <path fill="#f2c44d" d="M20.4 39.5h7.2v3.6h-7.2zm0-11h7.2v2.4h-7.2zm0-6.5h7.2v2.4h-7.2z"/>
      <path fill="#5c350a" stroke="#ffe47d" stroke-width="1.6" d="M7 7l7-2h20l7 2 2 7-2 7-7 2H14l-7-2-2-7Z"/>
      <path fill="#e3a629" d="M9 8.5 14.5 7h19L39 8.5 41 14l-2 5.5-5.5 1.5h-19L9 19.5 7 14Z"/>
      <path fill="#ffdf75" d="M9.5 8.8 14.5 7.4h19L38.5 8.8 39 11.8H9Z"/>
      <path fill="#fff6c7" d="M14 8h20v1.6H14Z"/>
      <path fill="#d42b33" stroke="#fff2b5" stroke-width="1.3" d="M24 8.5 29.5 14 24 19.5 18.5 14Z"/>
      <path fill="#ff8f85" d="M24 10.6 26.8 14 24 16.5Z"/>
      <path fill="none" stroke="#854f0f" stroke-width="1.5" d="M13 8v12m22-12v12"/>
    </svg>`,
    {maxDurability:150,attackBonus:25,skill:"hammerCharge"});
  addItem("animal_bone","兽骨","啃得干干净净的大棒骨。拿去点狼有50%概率驯服成忠犬狗子，也可以用来给狗回血（每根恢复40点血量），或者敲碎成骨粉催熟庄稼",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <ellipse cx="16" cy="27.5" rx="9" ry="2" fill="#231a12" opacity=".32"/>
      <path fill="#4a4033" d="M7.5 19.5a4 4 0 1 1-1.5 6.8 4 4 0 1 1 5.6-4.1l8.7-8.7a4 4 0 1 1 4.1-5.6 4 4 0 1 1-6.8 1.5l-8.7 8.7Z"/>
      <path fill="#efe9da" d="M8.6 19.8a2.7 2.7 0 1 1-1 5 2.7 2.7 0 1 1 3.7-2.6l9.6-9.6a2.7 2.7 0 1 1 2.6-3.7 2.7 2.7 0 1 1-5 1l-9.6 9.6Z"/>
      <path fill="#fffdf7" d="M9.6 18.6l8.9-8.9 1.6 1.6-8.9 8.9Z"/>
      <circle cx="8" cy="23.8" r="1.4" fill="#fffdf7"/><circle cx="24" cy="8.2" r="1.4" fill="#fffdf7"/>
    </svg>`);
  addItem("bone_meal","骨粉","把兽骨磨成的精细白粉，撒在作物上照样催熟如飞，和动物粪便功效一样，区别是这玩意儿纯钙不含味且绝对不能吃",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <ellipse cx="16" cy="25.5" rx="12" ry="3.2" fill="#3a332a" opacity=".4"/>
      <path fill="#8e867a" d="M4.5 23.5Q9 12 16 10q7 2 11.5 13.5Q16 27.8 4.5 23.5Z"/>
      <path fill="#e7e1d4" d="M6.2 22.8Q10.5 13 16 11.4q5.5 1.6 9.8 11.4Q16 26.2 6.2 22.8Z"/>
      <path fill="#fffdf7" d="M9.5 19.5Q12.5 13.2 16 12.2q2.5.8 4.5 4.8-5.5 1.2-11 2.5Z"/>
      <circle cx="11.5" cy="9.5" r="1.4" fill="#f7f3ea"/><circle cx="21.5" cy="11" r="1.1" fill="#fffdf7"/><circle cx="16.5" cy="6.8" r="1.2" fill="#efe9dc"/>
      <path stroke="#98e06c" stroke-width="1.3" stroke-linecap="round" d="M23 5l.8 2.2L26 8l-2.2.8-.8 2.2-.8-2.2L20 8l2.2-.8Z"/>
    </svg>`,
    {worldUse:"fertilize"},{animal_bone:1});
  addItem("stone_plow","犁耙","纯石打造的复古耕田神器，装到已驯服的牛背上，骑着老牛慢悠悠晃一圈，沿途草地自动翻成整整齐齐的耕地",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#3f3b35" d="M4 13h24v4H23l-1 10h-2.6l-1.4-8-1.4 8h-2.6l-1-10h-1.8l-1 10H7.6L6.6 17H4Z"/>
      <path fill="#8e8a80" d="M5.2 14h21.6v2.2H5.2Z"/>
      <path fill="#b8b2a6" d="M6 14.3h20v.9H6Z"/>
      <path fill="#757068" d="M8.5 16.5h2l-.7 9h-.7zm6 0h2l-.7 9h-.7zm6 0h2l-.7 9h-.7z"/>
      <path fill="#6d4723" stroke="#36210e" stroke-width="1" d="M14 5h4v9h-4Z"/>
      <path fill="#9d6b3b" d="M15 6h2v7.2h-2Z"/>
      <path fill="#a36e3b" stroke="#3d240f" stroke-width=".9" d="M10.5 4.2h11v3h-11Z"/>
    </svg>`,
    {},{rock:6});
  addItem("acupressure_mat","指压板","综艺同款铁刺指压板！与地板同生态位互斥但可叠墙和火把，谁敢站上去不管人是怪每秒都享10点酸爽伤害",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <rect x="2.5" y="7" width="27" height="18" rx="2.5" fill="#324732" stroke="#182618" stroke-width="1.4"/>
      <rect x="4" y="8.5" width="24" height="15" rx="1.6" fill="#4f9952"/>
      <path fill="#97d688" d="M5 9.5h22v1.6H5z" opacity=".55"/>
      <g fill="#d9e4ea" stroke="#4d5c66" stroke-width=".6">
        <path d="M8 10l1.8 4.2H6.2zM14 10l1.8 4.2h-3.6zM20 10l1.8 4.2h-3.6zM25 11l1.5 3.6h-3z"/>
        <path d="M7.5 16.5l1.9 4.5H5.6zM13.5 16.5l1.9 4.5h-3.8zM19.5 16.5l1.9 4.5h-3.8zM24.8 17l1.7 4h-3.4z"/>
      </g>
      <circle cx="8" cy="10.4" r=".7" fill="#fff"/><circle cx="14" cy="10.4" r=".7" fill="#fff"/><circle cx="20" cy="10.4" r=".7" fill="#fff"/>
    </svg>`,
    {placeType:"acupressure_mat"},{cactus:2,iron:2});
  addItem("raw_ostrich_leg","生鸵鸟腿","跑得比风还快的沙漠大长腿！直接生啃容易腹泻减速，丢熔炉里烤成脆皮腿才够排面",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#453c30" d="M5 24a2.8 2.8 0 1 1 2.2 3.2l4.8-4.5-2.6-2.6Z"/>
      <path fill="#f0eadb" d="M6.4 23.8l4-3.7 1.4 1.4-4 3.7a1.6 1.6 0 1 1-1.4-1.4Z"/>
      <path fill="#4f181f" d="M9.8 18.8Q12.5 8.5 22.5 6.2Q28 5.2 27.5 12Q26.5 20.5 15.8 23.2Z"/>
      <path fill="#be3d48" d="M11.6 18.4Q14 10 22.2 7.8Q26.2 7 25.8 12.2Q25 19 16 21.4Z"/>
      <path fill="#e36d73" d="M13.5 16Q15.8 10.6 21.6 9.2q1.2 1.2 0 2.8Q18 13.8 15 17.5Z"/>
      <path fill="#fae3de" d="M19.8 12.4l2.4-1.2-1 2.2zm-3.8 3.2l2-1.2-.8 2z" opacity=".82"/>
    </svg>`,
    {smeltsTo:"cooked_ostrich_leg",edible:Object.freeze({satiety:20,poisonChance:0.65,slowFactor:0.5,slowHours:2,indigestion:true})});
  addItem("cooked_ostrich_leg","熟鸵鸟腿","外酥里嫩的焦香大鸵鸟腿，咬一口恢复55饱食度，感觉自己也能在沙漠飙到时速七十",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#453a2d" d="M5 24a2.8 2.8 0 1 1 2.2 3.2l4.8-4.5-2.6-2.6Z"/>
      <path fill="#f0eadb" d="M6.4 23.8l4-3.7 1.4 1.4-4 3.7a1.6 1.6 0 1 1-1.4-1.4Z"/>
      <path fill="#401e0e" d="M9.8 18.8Q12.5 8.5 22.5 6.2Q28 5.2 27.5 12Q26.5 20.5 15.8 23.2Z"/>
      <path fill="#a35121" d="M11.6 18.4Q14 10 22.2 7.8Q26.2 7 25.8 12.2Q25 19 16 21.4Z"/>
      <path fill="#db8539" d="M13.5 16Q15.8 10.6 21.6 9.2q1.2 1.2 0 2.8Q18 13.8 15 17.5Z"/>
      <path fill="#ffe09e" d="M17.2 10.6l3.2-.8-.8 1.5z" opacity=".88"/>
      <path stroke="#59260f" stroke-width="1.3" stroke-linecap="round" d="M15.6 12.4l3 4.8m1.2-6.8l2.5 4"/>
    </svg>`,
    {edible:Object.freeze({satiety:55,poisonChance:0})});
  addItem("hyena_fang","齣狗牙","沙漠齣狗笑容里最值钱的尖锐犬齿，凑齐5颗就能串一条让人眼花缭乱的幻觉项链",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#3a2f24" d="M10.5 4.5Q20 4.5 24 12.5Q25.8 21.5 15.5 28.5Q12 22 10.5 14.5Q8.5 9.5 10.5 4.5Z"/>
      <path fill="#efe7d2" d="M12.2 6.2Q18.8 6.5 22 13Q23.5 20.5 15.8 26.2Q13.5 20.5 12.2 14.2Q10.8 10 12.2 6.2Z"/>
      <path fill="#fffef7" d="M13.2 7.2Q16.2 8 18.2 13.8Q19 19 15.8 24.4Q14.6 18.6 13.2 7.2Z"/>
      <path fill="#a34b42" d="M11.6 6.2Q16.2 5.4 20.4 7.8Q16.8 9.2 12 8.2Z"/>
    </svg>`);
  addItem("illusion_necklace","幻觉项链","5颗齣狗牙串成的诡秘吊坠，耐久5个游戏日。戴进首饰栏后点它就能变身成任意生物或怪物外形！仅继承建模，不招怪物仇恨，但离野人射手太近会被当场识破",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="18" r="10.5" fill="#9f5eff" opacity=".2"/>
      <path fill="none" stroke="#d9b86c" stroke-width="1.8" d="M6.5 4.5Q5 16 16 18.5Q27 16 25.5 4.5"/>
      <path fill="#f7f0dc" stroke="#5b4328" stroke-width=".7" d="M9.5 14.2l1.8 4.2-2.6-2.8zm13 0l-1.8 4.2 2.6-2.8zM12.2 16.6l1.3 4.5-2.2-3.4zm7.6 0l-1.3 4.5 2.2-3.4z"/>
      <path fill="#3a165e" stroke="#f0d98f" stroke-width="1.2" d="M16 14.2l5.8 6.4L16 28l-5.8-7.4Z"/>
      <path fill="#b26bff" d="M16 16.2l4 4.4L16 25.8l-4-5.2Z"/>
      <path fill="#f2d9ff" d="M16 16.8l2.4 3.4L16 21.8l-2.4-1.6Z"/>
      <circle cx="16" cy="20.6" r="1.4" fill="#fff"/>
    </svg>`,
    {passive:"illusion",maxDurability:1500},{hyena_fang:5});
  addItem("turtle_shell","海龟壳","坚硬得像老铁锅的青绿龟甲，凑齐3块配黄铜金矿就能架起龟壳占卜天气预报器",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <ellipse cx="16" cy="25.5" rx="11.5" ry="2.6" fill="#182a20" opacity=".4"/>
      <path fill="#1e3828" d="M4 21Q4 7 16 6.5Q28 7 28 21Q16 25.5 4 21Z"/>
      <path fill="#3f7d52" d="M6 19.8Q6.4 9.2 16 8.6Q25.6 9.2 26 19.8Q16 23.4 6 19.8Z"/>
      <path fill="#5ea36e" d="M16 10.2l5.2 3v5.4L16 21.4l-5.2-2.8v-5.4Z"/>
      <path fill="none" stroke="#24472e" stroke-width="1.3" d="M16 10.2v-1.6M21.2 13.2l3.8-1.4M21.2 18.6l3.6 1.2M10.8 13.2L7 11.8M10.8 18.6l-3.6 1.2M16 21.4v2"/>
      <path fill="#9de09d" d="M12.5 13l3.5-1.8 3.2 1.8-3.2 1.6Z" opacity=".68"/>
      <path fill="#d4bf7e" d="M5.5 20.5Q16 24.4 26.5 20.5l-.6 1.8Q16 26.2 6.1 22.3Z"/>
    </svg>`);
  addItem("turtle_head","龟头","刚从海龟身上缴获的神秘食材，生啃有概率拉肚子中毒！强烈建议丢进熔炉烤熟再下嘴",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#1e3324" d="M5 18Q6 9 15 8.5Q26 8.5 28 16.5Q28 23.5 17 24Q8 24 5 18Z"/>
      <path fill="#4b8759" d="M7 17.5Q8 10.6 15.2 10.2Q24.4 10.2 26 16.4Q26 21.6 16.8 22.2Q9.2 22.2 7 17.5Z"/>
      <path fill="#7ec482" d="M10 12.2Q15.5 10.6 22 12.8Q16 13.8 10 14.2Z" opacity=".72"/>
      <circle cx="21" cy="14.6" r="2.2" fill="#f0ecd8"/>
      <circle cx="21.5" cy="14.6" r="1.1" fill="#18241b"/>
      <path fill="#2d4f33" d="M23.5 18.8l3.5-.6-.8 1.5z"/>
      <path fill="#6d9c6d" d="M5 17l3.2-1.2.8 4.8L6 20.8Z"/>
    </svg>`,
    {smeltsTo:"cooked_turtle_head",edible:Object.freeze({satiety:15,poisonChance:0.6,poisonDamage:20,poisonHours:2})});
  addItem("cooked_turtle_head","熟龟头","经熔炉慢火炙烤的香酥熟龟头，彻底去除土腥与毒性，咬一口稳稳恢复45饱食度，安心吃不闹肚子",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#381d0e" d="M5 18Q6 9 15 8.5Q26 8.5 28 16.5Q28 23.5 17 24Q8 24 5 18Z"/>
      <path fill="#a35b2a" d="M7 17.5Q8 10.6 15.2 10.2Q24.4 10.2 26 16.4Q26 21.6 16.8 22.2Q9.2 22.2 7 17.5Z"/>
      <path fill="#d9944c" d="M10 12.2Q15.5 10.6 22 12.8Q16 13.8 10 14.2Z" opacity=".82"/>
      <path stroke="#59280e" stroke-width="1.4" stroke-linecap="round" d="M11 15l3 4m2.5-5.5l2.5 4.2"/>
      <circle cx="21.2" cy="14.6" r="1.4" fill="#3a2010"/>
      <path fill="#c47d3d" d="M5 17l3.2-1.2.8 4.8L6 20.8Z"/>
    </svg>`,
    {edible:Object.freeze({satiety:45,poisonChance:0})});
  addItem("weather_forecaster","天气预报器","把3块海龟壳架上黄铜金盘，古法龟壳占卜直连九天云层！摆在地上即可直接显示第二天天气图标（晴天太阳、雨天雨云、雷雨闪电），点按还能查看卦象",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#3e2c14" d="M8 25h16l2 4H6Z"/>
      <path fill="#d4a03f" d="M10 23h12l1.5 3h-15Z"/>
      <rect x="14.2" y="16" width="3.6" height="8" fill="#8f6520"/>
      <circle cx="16" cy="11.5" r="9.5" fill="#4f3612" stroke="#f5cb66" stroke-width="1.5"/>
      <circle cx="16" cy="11.5" r="7.4" fill="#173a4d"/>
      <circle cx="13.5" cy="9.5" r="2.7" fill="#ffd94d"/>
      <path fill="#d8e7f0" d="M13 13.5a2.6 2.6 0 0 1 2.4-2.5 2.8 2.8 0 0 1 5.2 1.2 2 2 0 0 1-.2 4H13.5a2 2 0 0 1-.5-2.7Z"/>
      <path fill="#ffe866" d="M17.5 14.2l-1.4 2.4h1.3l-.9 2 2.2-2.6h-1.3l.9-1.8Z"/>
    </svg>`,
    {placeType:"weather_forecaster"},{turtle_shell:3,brass:3,gold:2});
  addItem("oxygen_pack","氧气背包","由深海鱼鳃、电石、铂金与硫磺矿打造的黑科技供氧背囊！戴进首饰栏即可畅享无限氧气，深海摸鱼永不憋气，耐久2个游戏日",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <rect x="6" y="7" width="8.5" height="21" rx="4" fill="#1a3d52" stroke="#b9d6e8" stroke-width="1.4"/>
      <rect x="17.5" y="7" width="8.5" height="21" rx="4" fill="#1a3d52" stroke="#b9d6e8" stroke-width="1.4"/>
      <rect x="7.8" y="10" width="2.4" height="14" rx="1" fill="#63e2ff" opacity=".82"/>
      <rect x="19.3" y="10" width="2.4" height="14" rx="1" fill="#63e2ff" opacity=".82"/>
      <path fill="#e3a83e" stroke="#4f330d" stroke-width="1" d="M8 5.5h5v3H8zm11 0h5v3h-5zM9 14h14v3.2H9z"/>
      <path fill="none" stroke="#c88fff" stroke-width="1.8" d="M10.5 5.5Q16 1 21.5 5.5"/>
      <circle cx="16" cy="15.6" r="2.2" fill="#e8ff85" stroke="#364217" stroke-width=".8"/>
      <circle cx="16" cy="15.6" r="1" fill="#ffffff"/>
    </svg>`,
    {passive:"oxygen",maxDurability:600},{deep_sea_gills:2,carbide:5,platinum:3,sulfur:5});
  addItem("birch_sapling","白桦树苗","自带黑白斑马纹贵族气质的白桦幼苗，种在耕地上三天就能长成亮晶晶的大白桦树",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#614a35" d="M10 27l6-5 6 5H10Z"/>
      <rect x="14.5" y="13" width="3" height="12" fill="#e8e5d8" stroke="#36322b" stroke-width="1"/>
      <rect x="15" y="17" width="2" height="1.2" fill="#3a362f"/><rect x="14.6" y="21" width="1.6" height="1" fill="#3a362f"/>
      <path fill="#2d4c24" d="M16 3C22 3 25 8 24 13C23 16 19 17 16 17C13 17 9 16 8 13C7 8 10 3 16 3Z"/>
      <path fill="#9cd454" d="M16 4.8C20.8 4.8 23.2 8.4 22.3 12.2C21.5 14.6 18.6 15.5 16 15.5C13.4 15.5 10.5 14.6 9.7 12.2C8.8 8.4 11.2 4.8 16 4.8Z"/>
      <path fill="#dcf79c" d="M13 7.5C14.8 6 17.5 6.2 18.6 8C16.8 8.5 14.6 9.2 13 7.5Z"/>
    </svg>`,
    {plant:"birch_sapling"});
  addItem("pinecone","松果","松树掉落的硬核松果，磕一口恢复5饱食度和5血量，舍不得吃也可以种进耕地里长成松树",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#382214" d="M16 3.5c3.5 0 6.5 3.5 7.5 8.5 1 5.5-.5 12-7.5 16.5C9 24 7.5 17.5 8.5 12 9.5 7 12.5 3.5 16 3.5Z"/>
      <path fill="#6d4323" d="M16 5.5c2.6 0 4.9 2.7 5.7 6.8.8 4.5-.5 9.8-5.7 13.7-5.2-3.9-6.5-9.2-5.7-13.7.8-4.1 3.1-6.8 5.7-6.8Z"/>
      <path fill="#9d6436" d="M12.5 9l3.5 2.5L19.5 9l-3.5 5.2zm-1.6 5.2L16 17l5.1-2.8L16 20zm1.3 5l3.8 2.4 3.8-2.4-3.8 4.6z"/>
      <path fill="#d49557" d="M13.5 9.5l2.5 1.5 1.8-1-1.8-.6zm-1.4 5l3.9 1.9 2.2-1.2-2.2-.3z" opacity=".8"/>
      <rect x="15" y="2" width="2" height="3.2" fill="#4f321c"/>
    </svg>`,
    {plant:"pine_tree",edible:Object.freeze({satiety:5,healthRestore:5,poisonChance:0})});
  addItem("apple","苹果","一天一苹果，怪物远离我（并不）。吃下恢复20点血量，或者种进耕地三天后收获一棵苹果树",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#4a2c15" d="M15.2 4.5Q16.2 2 18.8 2.5l-.5 2.1Q17 4.2 16.5 6.8Z"/>
      <path fill="#4c9c3a" d="M17.2 5.4Q21.2 2.4 24.4 5.2Q21.4 8.5 17.2 6.8Z"/>
      <path fill="#521218" d="M16 7.5C19.8 5.4 26 8 26 15.2C26 22.8 21.4 28 17.4 28C16.6 28 16.3 27.6 16 27.2C15.7 27.6 15.4 28 14.6 28C10.6 28 6 22.8 6 15.2C6 8 12.2 5.4 16 7.5Z"/>
      <path fill="#d9323d" d="M16 9.1C19.2 7.2 24.2 9.4 24.2 15.4C24.2 21.8 20.4 26.2 17.3 26.2C16.7 26.2 16.2 25.8 16 25.5C15.8 25.8 15.3 26.2 14.7 26.2C11.6 26.2 7.8 21.8 7.8 15.4C7.8 9.4 12.8 7.2 16 9.1Z"/>
      <path fill="#ff7378" d="M11 11.4Q12.8 9.8 14.4 10.6Q12.5 12.2 11.4 15.2Q10.3 14.2 11 11.4Z"/>
      <circle cx="11.6" cy="12" r="1.2" fill="#ffe6e6"/>
    </svg>`,
    {plant:"apple_tree",edible:Object.freeze({satiety:0,healthRestore:20,poisonChance:0})});
  addItem("wild_mushroom","野生蘑菇","红伞伞白杆杆，野外采到的鲜艳蘑菇，直接生吃小心食物中毒，丢进熔炉烤熟更安心",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#524132" d="M12.2 16h7.6l1.4 11.2Q16 29.2 10.8 27.2Z"/>
      <path fill="#f0e4cd" d="M13.5 16h5l1.1 10.2Q16 27.6 12.4 26.2Z"/>
      <path fill="#fffaf0" d="M14.2 16.5h2.2l.4 9.2h-1.8z"/>
      <path fill="#4a1219" d="M4.5 16.8C4.8 8.2 10.2 4.2 16 4.2C21.8 4.2 27.2 8.2 27.5 16.8C23.5 18.6 8.5 18.6 4.5 16.8Z"/>
      <path fill="#d9323e" d="M6.4 15.6C6.8 9.3 11.1 6 16 6C20.9 6 25.2 9.3 25.6 15.6C22.2 17 9.8 17 6.4 15.6Z"/>
      <ellipse cx="11.2" cy="11.2" rx="2.3" ry="1.8" fill="#fff7ec"/>
      <ellipse cx="18.8" cy="9.4" rx="2" ry="1.6" fill="#fff7ec"/>
      <ellipse cx="21.6" cy="13.8" rx="1.6" ry="1.3" fill="#fff7ec"/>
      <circle cx="14.8" cy="14" r="1.2" fill="#fff7ec"/>
    </svg>`,
    {smeltsTo:"roasted_mushroom",edible:Object.freeze({satiety:10,mushroomHallucinationHours:1,poisonChance:0})});
  addItem("roasted_mushroom","烤蘑菇","经熔炉慢火炙烤的焦香蘑菇，稳稳恢复25饱食度和10血量，这下可以放心大口吃了",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#382315" d="M12.5 16h7l1.3 10.8Q16 28.6 11.2 26.8Z"/>
      <path fill="#c89458" d="M13.8 16h4.4l1 9.6Q16 26.8 12.8 25.6Z"/>
      <path fill="#361c10" d="M4.8 16.8C5.2 8.8 10.5 4.8 16 4.8C21.5 4.8 26.8 8.8 27.2 16.8C23.4 18.4 8.6 18.4 4.8 16.8Z"/>
      <path fill="#a35b2a" d="M6.8 15.6C7.2 9.6 11.4 6.6 16 6.6C20.6 6.6 24.8 9.6 25.2 15.6C22 17 10 17 6.8 15.6Z"/>
      <path fill="#e39d4c" d="M9.8 11.6Q13.5 8 19.6 9.8Q15 11.8 9.8 11.6Z" opacity=".82"/>
      <path stroke="#542812" stroke-width="1.3" stroke-linecap="round" d="M11 12.2l4 3m2.2-5l3.6 3.2"/>
    </svg>`,
    {edible:Object.freeze({satiety:25,healthRestore:10,poisonChance:0})});
  addItem("cactus_fruit","仙人掌果","开花仙人掌的宝藏红果！直接吃恢复15饱食度和15血量，也能直接丢沙漠沙子上种（免开垦免浇水，三天长出仙人掌）",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#2d4d25" d="M14.2 26h3.6l1.2-3h-6z"/>
      <path fill="#45152b" d="M16 4.5C21.5 5 25 10.5 24 16.5C23 22 19.8 25.5 16 25.5C12.2 25.5 9 22 8 16.5C7 10.5 10.5 5 16 4.5Z"/>
      <path fill="#d43572" d="M16 6.4C20.2 6.8 23 11.4 22.2 16.4C21.4 20.8 18.8 23.6 16 23.6C13.2 23.6 10.6 20.8 9.8 16.4C9 11.4 11.8 6.8 16 6.4Z"/>
      <path fill="#ff78ad" d="M12.2 10.2Q14.5 7.8 17 8.8Q14.2 11.4 12.8 15Q11.4 13.6 12.2 10.2Z"/>
      <circle cx="17.5" cy="14" r="1" fill="#ffe694"/><circle cx="14.2" cy="18.2" r="1" fill="#ffe694"/><circle cx="18.8" cy="19" r=".9" fill="#ffe694"/>
      <path fill="#f7c852" d="M13 5.2l1.8-2.2 1.2 1.8 1.2-1.8 1.8 2.2-3 1.4Z"/>
    </svg>`,
    {plant:"cactus",sandPlant:true,edible:Object.freeze({satiety:15,healthRestore:15,poisonChance:0})});
  addItem("date_fruit","椰枣","绿洲椰枣树结出的蜜甜琥珀干果，嚼一颗恢复25饱食度，还能直接埋进沙漠沙子（免开垦免浇水）种出椰枣树",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#3d210f" d="M11 7.5C15.5 4.8 22.5 8 24.2 14.2C25.8 20.2 22.4 26 17.5 27.2C12.8 28.4 7.8 24.2 7.2 18C6.6 12.6 8.2 9.2 11 7.5Z"/>
      <path fill="#9c511f" d="M12.4 9.2C16 7 21.2 9.8 22.6 14.8C24 19.6 21 24.4 17.1 25.4C13.4 26.4 9.5 22.8 9 17.8C8.6 13.6 9.8 10.8 12.4 9.2Z"/>
      <path fill="#d88236" d="M12.2 11.4Q16 9.4 19.2 12.8Q15.2 13.6 12.6 18Q10.8 15.2 12.2 11.4Z"/>
      <path fill="#ffd391" d="M12.8 12Q14.8 10.8 16.5 11.8Q14.2 12.8 13.2 14.6Z" opacity=".85"/>
      <path fill="#5c3618" d="M14.5 6.2l3.4-1.2.4 2.2-3.4.8Z"/>
    </svg>`,
    {plant:"date_palm",sandPlant:true,edible:Object.freeze({satiety:25,poisonChance:0})});
  addItem("aloe_leaf","芦荟叶","沙漠里的万能草药凝胶！咬一口恢复5饱食度，瞬间清除中毒、减速、幻觉、异食等全部负面状态",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#1b3d24" d="M7 25.5C9.5 17 15.2 9.2 25.5 4.8C24 14.8 19.2 22.5 10.8 27.5Z"/>
      <path fill="#3ea162" d="M9 24.4C11.2 17.2 16 10.6 24.1 6.8C22.8 15.2 18.6 21.4 11.4 25.6Z"/>
      <path fill="#7ee098" d="M12.2 21.8C14.2 16.4 17.6 11.8 22.4 8.8C19.6 14 16.6 18.4 12.2 21.8Z" opacity=".85"/>
      <path fill="#d8fff0" d="M10.4 16.5l1.6-1.4m3.4-4l1.6-1.4m3 9.2l1.6-1.4m-5.6 5.2l1.6-1.4" stroke="#eafff6" stroke-width="1.2" stroke-linecap="round"/>
      <path fill="#c4ffe3" d="M7.5 25l3.2 2.2-.8-3.2Z"/>
    </svg>`,
    {edible:Object.freeze({satiety:5,clearNegative:true,poisonChance:0})});
  addItem("aloe_seed","芦荟种子","耐旱力满分的沙漠芦荟种子，直接撒在沙漠沙子上就行，不用锄头也不用浇水，三天长出新鲜芦荟",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <ellipse cx="16" cy="25" rx="9" ry="2.2" fill="#2a1f10" opacity=".32"/>
      <path fill="#2d4728" d="M10.5 11.5C13 9.5 16.2 12 15.5 16.5C14.8 20.5 11.5 22.5 9.2 20.5C7 18.5 8 13.5 10.5 11.5Z"/>
      <path fill="#2d4728" d="M21 10.2C23.6 11 24.8 15.2 23 19.2C21.2 23 17.8 23.6 16.4 20.8C15 18 18.4 9.4 21 10.2Z"/>
      <path fill="#5ea361" d="M11 13.2C12.6 11.8 14.5 13.4 14 16.6C13.6 19 11.4 20.2 10.2 19C9 17.8 9.6 14.4 11 13.2Z"/>
      <path fill="#75bf72" d="M20.6 11.8C22.2 12.2 23 15.2 21.8 18C20.5 20.8 18.4 21 17.6 19.2C16.8 17.4 19 11.4 20.6 11.8Z"/>
      <path fill="#1e3820" d="M15.8 7.2C18.2 7.2 19.8 10.4 19 14.2C18.2 18 15.8 20 14.2 18.2C12.6 16.4 13.4 7.2 15.8 7.2Z"/>
      <path fill="#95e68c" d="M15.8 8.8C17.2 8.8 18.2 11.2 17.6 14C17 16.8 15.6 17.8 14.8 16.6C14 15.4 14.4 8.8 15.8 8.8Z"/>
      <circle cx="15.2" cy="11.2" r=".9" fill="#e6ffe0"/><circle cx="11.6" cy="15.2" r=".8" fill="#e6ffe0"/><circle cx="20.4" cy="14" r=".8" fill="#e6ffe0"/>
    </svg>`,
    {plant:"desert_aloe",sandPlant:true});

  // ---- Ocean biome expansion items ----
  addItem("pufferfish_meat","河豚肉","带刺鼓球卸妆后的肥嫩鱼肉，生吃百分百中剧毒直接掉50血！劝你别跟自己过不去，先塞熔炉烤熟再说",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#3f3320" d="M5 17Q7 9 16 8.5Q25.5 9 27.5 17Q25.5 24 16 24.5Q7 24 5 17Z"/>
      <path fill="#e8cfa0" d="M7 16.8Q8.8 11 16 10.6Q23.8 11 25.4 16.8Q23.6 22 16 22.4Q8.8 22 7 16.8Z"/>
      <path fill="#fff3d9" d="M9.5 14Q14 11.4 20.5 12.8Q15.5 15 10.5 16.5Z"/>
      <path fill="#7a42c4" d="M21 15a2.3 2.3 0 1 1-4.6 0 2.3 2.3 0 0 1 4.6 0Z" opacity=".75"/>
      <circle cx="19" cy="14.2" r="1.2" fill="#b7ff4a"/>
      <circle cx="24" cy="19.5" r="1.3" fill="#99ff4a" opacity=".85"/>
    </svg>`,
    {smeltsTo:"cooked_pufferfish_meat",edible:Object.freeze({satiety:10,poisonChance:1,poisonDamage:50,poisonHours:1})});
  addItem("cooked_pufferfish_meat","烤河豚肉","熔炉慢火逼净了毒素的金黄河豚排，一口鲜掉眉毛！稳稳恢复30饱食度和50血量，这波拼死吃河豚赚翻了",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#452712" d="M5 17.5Q7 9.5 16 9Q25.5 9.5 27.5 17.5Q25.5 24.5 16 24.8Q7 24.5 5 17.5Z"/>
      <path fill="#cc7d33" d="M7 17Q8.8 11.2 16 10.8Q23.8 11.2 25.4 17Q23.6 22.2 16 22.6Q8.8 22.2 7 17Z"/>
      <path fill="#f5b967" d="M9.5 14Q15 11.4 21.8 13Q16.2 15.2 10.2 17Z"/>
      <path stroke="#59260d" stroke-width="1.4" stroke-linecap="round" d="M11 13.8l4 6.4m4-7l3.6 6"/>
      <path fill="#fff3c4" d="M14 12.2l2.5-.6-.5 1.4z" opacity=".85"/>
    </svg>`,
    {edible:Object.freeze({satiety:30,healthRestore:50,poisonChance:0})});
  addItem("rich_fish_fillet","肥美鱼排","从深海飞鱼剑鱼身上切下的厚实刺身！生吃鲜甜不中毒，直接回25饱食度和15血量，煎熟更香",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#45191f" d="M4.5 19.5Q7 10 18 8.5Q27 8.5 28 15Q27.5 23.5 15 24.5Q7 24 4.5 19.5Z"/>
      <path fill="#d45660" d="M6.6 18.8Q9 11.6 18 10.6Q25.2 10.6 26 15.2Q25.4 21.6 14.8 22.6Q8.8 22.2 6.6 18.8Z"/>
      <path fill="#f79da2" d="M9 17.5Q12 12.6 20 12.2Q16 14.8 10.5 19.2Z"/>
      <path stroke="#ffe8e8" stroke-width="1.3" fill="none" opacity=".78" d="M10.5 13.5l3 8m4-9.2l2.6 8.6m3-8l1.6 6.2"/>
    </svg>`,
    {smeltsTo:"cooked_rich_fish_fillet",edible:Object.freeze({satiety:25,healthRestore:15,poisonChance:0})});
  addItem("cooked_rich_fish_fillet","香煎鱼排","滋滋冒油的顶级香煎剑鱼排，咬一口恢复55饱食度、25血量，还让你像剑鱼一样移速飙升25%持续1小时",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#381a0c" d="M4.5 19.5Q7 10 18 8.5Q27 8.5 28 15Q27.5 23.5 15 24.5Q7 24 4.5 19.5Z"/>
      <path fill="#b86026" d="M6.6 18.8Q9 11.6 18 10.6Q25.2 10.6 26 15.2Q25.4 21.6 14.8 22.6Q8.8 22.2 6.6 18.8Z"/>
      <path fill="#ebb059" d="M9 17.5Q12 12.6 20.5 12.2Q16.2 15 10.5 19.2Z"/>
      <path stroke="#54230c" stroke-width="1.5" stroke-linecap="round" d="M10.5 13.8l2.8 7.6m4.2-8.8l2.4 7.8m3-7l1.5 5.4"/>
      <path fill="#7bc94b" d="M16 9l2.5-2.2 1.2 2.4-2.2 1.2Z"/>
    </svg>`,
    {edible:Object.freeze({satiety:55,healthRestore:25,speedBoostFactor:1.25,speedBoostHours:1,poisonChance:0})});
  addItem("swordfish_tail","剑鱼尾巴","刚从剑鱼身上扯下来的硬核鱼尾刃！无需锻造拿起来就能砍，总攻击30、耐久50，海鲜味十足的冷兵器",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#1b3042" d="M5 27.5l2.5-6 3.5 1 11-11.5-2.5-5.5L27 3l-2.5 8.5L27 15l-5.5-1.5L10.5 24l1 3.5Z"/>
      <path fill="#4c8db0" d="M8.5 22.5l12.5-13L25.5 4.8l-1.8 6.8 1.5 2-4.6-1.3L10 23Z"/>
      <path fill="#b8ebff" d="M9.6 21.8L20.8 10.2 24.4 6.2l-2.6 6.2Z"/>
      <path fill="#6d4728" stroke="#362210" stroke-width=".9" d="M5.2 26.8l3.5-4 1.8 1.8-4 3.5Z"/>
      <path fill="#d9f7ff" d="M23 5.5l1.5-.8-.8 1.8z"/>
    </svg>`,
    {kind:"equipment",maxStack:1,toolType:"sword",maxDurability:50,attackBonus:25});
  addItem("manta_wing","魔鬼鱼翅","宽厚弹牙的魔鬼鱼翅边，生啃有40%概率闹肚子中毒，扔熔炉烤熟既香又能提速",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#1d2f45" d="M4 22Q9 9 27.5 6.5Q25 18.5 16 25Q8.5 26 4 22Z"/>
      <path fill="#3e6b8f" d="M6.4 20.8Q10.8 11.4 25.5 8.6Q23 17.5 15.8 22.8Q9.6 23.6 6.4 20.8Z"/>
      <path fill="#a3d2e8" d="M8.5 19.6Q12.5 14 21.5 12Q16 17.8 11.2 21.2Z"/>
      <path stroke="#d9f3ff" stroke-width="1" fill="none" opacity=".7" d="M10 18.8Q14 14 19 12.6"/>
    </svg>`,
    {smeltsTo:"cooked_manta_wing",edible:Object.freeze({satiety:15,poisonChance:0.4,poisonDamage:15,poisonHours:1.5})});
  addItem("cooked_manta_wing","烤魔鬼鱼翅","炭烤后软糯弹滑的魔鬼鱼翅，恢复45饱食度、20血量并提速20%持续1小时，绝不中毒",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#3b2010" d="M4 22Q9 9 27.5 6.5Q25 18.5 16 25Q8.5 26 4 22Z"/>
      <path fill="#a65a28" d="M6.4 20.8Q10.8 11.4 25.5 8.6Q23 17.5 15.8 22.8Q9.6 23.6 6.4 20.8Z"/>
      <path fill="#ebb05b" d="M8.5 19.6Q12.5 14 21.5 12Q16 17.8 11.2 21.2Z"/>
      <path stroke="#54230c" stroke-width="1.3" stroke-linecap="round" d="M11 15l4.2 5m2-7.4l3.5 4.5"/>
    </svg>`,
    {edible:Object.freeze({satiety:45,healthRestore:20,speedBoostFactor:1.2,speedBoostHours:1,poisonChance:0})});
  addItem("jellyfish_gel","荧光水母胶","Q弹得像发光果冻的荧光水母胶质，咬下去冰凉清甜，恢复15饱食度和15血量且不会中毒",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="10.5" fill="#7be8ff" opacity=".2"/>
      <path fill="#2d4c73" d="M16 5C23 5 26.5 12.5 25.5 20C24 25.5 19.8 27 16 27C12.2 27 8 25.5 6.5 20C5.5 12.5 9 5 16 5Z"/>
      <path fill="#7be8ff" d="M16 7C21.5 7 24.4 13.4 23.6 19.4C22.2 23.6 19 25 16 25C13 25 9.8 23.6 8.4 19.4C7.6 13.4 10.5 7 16 7Z"/>
      <path fill="#c29eff" d="M16 10.5c3.5 0 5.5 3.6 5 7.2-.8 2.8-2.8 4.2-5 4.2s-4.2-1.4-5-4.2c-.5-3.6 1.5-7.2 5-7.2Z" opacity=".78"/>
      <path fill="#fff" d="M12.5 11.2Q14.5 9.2 17 10.2Q14.2 12.2 13 15.2Z" opacity=".82"/>
    </svg>`,
    {edible:Object.freeze({satiety:15,healthRestore:15,poisonChance:0})});
  addItem("luminous_sac","荧光灯囊","从灯笼鱼头顶摘下的天然发光灯囊，不用充电就能幽幽放光，配木头和铁就能造出摆地上的荧光灯笼",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="17" r="10.5" fill="#ffd95e" opacity=".25"/>
      <path fill="#5c4314" d="M13 5h6v4l-1.2 1.2C22 11.5 24 14.8 24 18.6 24 23.8 20.4 27 16 27s-8-3.2-8-8.4c0-3.8 2-7.1 6.2-8.4L13 9Z"/>
      <path fill="#ffd54d" d="M16 11.8c3.6 0 6.2 2.8 6.2 6.8 0 3.8-2.6 6.4-6.2 6.4s-6.2-2.6-6.2-6.4c0-4 2.6-6.8 6.2-6.8Z"/>
      <path fill="#fff7b8" d="M16 13.4c2 0 3.6 1.8 3.6 4.4s-1.6 4.4-3.6 4.4-3.6-1.8-3.6-4.4 1.6-4.4 3.6-4.4Z"/>
      <circle cx="14.6" cy="15.8" r="1.4" fill="#fff"/>
    </svg>`);
  addItem("floor_lantern","荧光灯笼","用灯笼鱼的荧光灯囊配木头与铁锻造的落地灯笼，摆在地面作为阻碍固定物，昼夜常亮还能把怪物挡在光圈外",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="11" fill="#ffdf75" opacity=".2"/>
      <path fill="#473019" d="M8 26h16l1.5 3.5h-19Z"/>
      <path fill="#6d4726" d="M10 24.5h12v2H10Z"/>
      <path fill="#2d3840" d="M9 8.5h14l2 2.5H7ZM10 22h12l1 2.5H9ZM10 10.5h2v12h-2zm10 0h2v12h-2zm-4.8-6h1.6v4.5h-1.6z"/>
      <rect x="12" y="11" width="8" height="11" fill="#ffd95a"/>
      <rect x="13.5" y="12.5" width="5" height="8" fill="#fff8c4"/>
      <path fill="#6d4726" d="M13 6h6v2.5h-6Z"/>
      <path stroke="#b9c6cf" stroke-width="1.2" fill="none" d="M12.5 5.8Q16 1.5 19.5 5.8"/>
    </svg>`,
    {placeType:"floor_lantern"},{luminous_sac:1,wood:3,iron:2});
  addItem("crab_claw","大蟹钳","海边横行霸道的螃蟹贡献出的大钳子！直接生啃容易拉肚子，放熔炉烤红后鲜甜弹牙",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#521614" d="M6 25.5L11 18Q10 9 19 6Q27 5 26 12L19 14.5L26.5 16.5Q26 23 18 22.5L13 24.5L9.5 28Z"/>
      <path fill="#cc3d2e" d="M8.5 24.5l4-5.8Q11.8 11 19 8.2Q24.8 7.5 24 11.6L16.5 14.5L24.2 17Q23.5 21.2 17.5 20.6L12 22.8Z"/>
      <path fill="#f28466" d="M13.5 14.5Q14.5 10.5 20.5 9.2Q18 12.2 14.5 15Z"/>
      <path fill="#fff0e3" d="M21 15.8l2 .8-2 .6zm-1.5-4.4l2-.4-1.5 1.4z"/>
    </svg>`,
    {smeltsTo:"cooked_crab_claw",edible:Object.freeze({satiety:15,poisonChance:0.45,poisonDamage:15,poisonHours:1.5})});
  addItem("cooked_crab_claw","香烤大蟹钳","烤得通红冒热气的饱满大蟹钳！掰开全是紧实蟹肉，恢复50饱食度和20血量，吃着完全不闹肚子",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <path fill="#45140d" d="M6 25.5L11 18Q10 9 19 6Q27 5 26 12L19 14.5L26.5 16.5Q26 23 18 22.5L13 24.5L9.5 28Z"/>
      <path fill="#de5228" d="M8.5 24.5l4-5.8Q11.8 11 19 8.2Q24.8 7.5 24 11.6L16.5 14.5L24.2 17Q23.5 21.2 17.5 20.6L12 22.8Z"/>
      <path fill="#ffb266" d="M13.5 14.5Q14.5 10.5 20.5 9.2Q18 12.2 14.5 15Z"/>
      <path stroke="#591c0d" stroke-width="1.2" stroke-linecap="round" d="M15 16.5l3 3.2m.5-7l2 2.4"/>
    </svg>`,
    {edible:Object.freeze({satiety:50,healthRestore:20,poisonChance:0})});
  addItem("medium_seagrass","中型水草","深水区随波摇曳的青碧水草，采下后可自由摆在浅水或深水区。会乖乖躲在浮木下面，不过直接游过去会被轻轻绊慢一点（0.85倍移速）",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <ellipse cx="16" cy="26.5" rx="8.5" ry="2.2" fill="#173e47" opacity=".45"/>
      <path fill="#1e5c4c" d="M12 27C10 21 7 17 8.5 11.5C9.4 8.5 11.5 9.8 11.2 13C11 16.5 13.5 21 14 27Z"/>
      <path fill="#2d8a68" d="M11.6 26.5C10.2 21.5 8 17 9.4 12.6C10.2 14.8 11.8 20.5 13.2 26.5Z"/>
      <path fill="#184d40" d="M19.5 27C21.5 21.5 24 18 22.8 12.5C22.1 9.6 20.1 10.6 20.3 13.8C20.5 17 18.2 21.5 17.8 27Z"/>
      <path fill="#38a678" d="M19.4 26.5C20.8 21.8 22.8 17.8 21.8 13.5C20.8 15.8 19.6 20.8 18.4 26.5Z"/>
      <path fill="#1b5946" d="M15.4 27.5C14.2 21 13.6 15.2 15.6 8C16.9 3.6 18.6 6.2 17.4 11.4C16.4 16 17.2 22 17 27.5Z"/>
      <path fill="#52c98e" d="M15.8 26.8C15 21.2 14.6 15.6 16.2 9.4C16.8 11.8 16.6 19.5 16.5 26.8Z"/>
      <circle cx="15.2" cy="14" r="1.2" fill="#8df0b8"/><circle cx="10.2" cy="16.5" r="1" fill="#7be6ae"/><circle cx="21.4" cy="17.5" r="1" fill="#7be6ae"/>
    </svg>`,
    {placeType:"medium_seagrass"});
  addItem("large_seagrass","大型水草","仅在广袤海洋深水区摇曳的巨型海藻！可种植在浅水或深水区，同样贴心让位于浮木之下，游过时会被它缠脚减速（0.75倍移速）",
    `<svg viewBox="0 0 32 32" aria-hidden="true">
      <ellipse cx="16" cy="27.5" rx="10.5" ry="2.6" fill="#0d2c38" opacity=".55"/>
      <path fill="#113d3b" d="M9 28C6.5 21 4.2 15 6.8 7.5C8 4 10.6 5.5 9.8 10C9.2 14 11.5 20 11.8 28Z"/>
      <path fill="#227a66" d="M9.4 27.2C7.4 20.8 5.6 15.2 7.8 8.8C8.6 12.2 10.2 19.5 11 27.2Z"/>
      <path fill="#103838" d="M22.8 28C25.2 21 27.5 14.5 24.8 7C23.5 3.6 21 5.2 21.8 9.8C22.4 13.8 20.2 20 20 28Z"/>
      <path fill="#268770" d="M22.2 27.2C24.2 20.8 25.8 14.8 23.8 8.4C23 12 21.6 19.2 20.8 27.2Z"/>
      <path fill="#0f423a" d="M14.2 28.5C12.2 20.5 11.8 12.8 14.8 4.2C16.2 0.8 18.8 2.8 17.6 8.2C16.4 13.8 19.2 20.5 17.8 28.5Z"/>
      <path fill="#38b88a" d="M15 27.5C13.6 20.2 13.2 13.2 15.6 5.6C16.4 9 16.8 18.6 16.8 27.5Z"/>
      <circle cx="13.8" cy="12" r="1.7" fill="#7be8be"/><circle cx="17.8" cy="16.5" r="1.5" fill="#9ef7d0"/><circle cx="8.2" cy="14" r="1.4" fill="#6ad6ae"/><circle cx="23.6" cy="13.5" r="1.4" fill="#6ad6ae"/>
      <circle cx="15.8" cy="7.5" r="1.1" fill="#c8ffe8"/>
    </svg>`,
    {placeType:"large_seagrass"});
  const ITEMS=Object.freeze({...BASE_ITEMS,...additions});
  const RECIPES = Object.freeze([
    Object.freeze({ id: "recipe_enderman_portal", output: "enderman_portal", count: 1, costs: Object.freeze({ enderman_portal_fragment: 4 }) }),
Object.freeze({id:"recipe_wood_hoe",output:"wood_hoe",count:1,costs:Object.freeze({wood:5})}),
Object.freeze({id:"recipe_stone_hoe",output:"stone_hoe",count:1,costs:Object.freeze({wood:2,rock:2})}),
Object.freeze({id:"recipe_bread",output:"bread",count:1,costs:Object.freeze({wheat:2})}),
Object.freeze({id:"recipe_wood_bowl",output:"wood_bowl",count:1,costs:Object.freeze({wood:3})}),
Object.freeze({id:"recipe_raw_rice",output:"raw_rice",count:1,costs:Object.freeze({wood_bowl:1,rice:2})}),

    Object.freeze({id:"recipe_blg_gift_box",output:"blg_gift_box",count:1,costs:Object.freeze({silica:2,wood:2})}),
    Object.freeze({id:"recipe_glass_bottle",output:"glass_bottle",count:1,costs:Object.freeze({glass:2,silica:1,wood:1})}),
    Object.freeze({id:"recipe_driftwood",output:"driftwood",count:1,costs:Object.freeze({silica:1,wood:1})}),
    Object.freeze({ id: "recipe_wall", output: "wall", count: 1, costs: Object.freeze({"dirt": 1, "rock": 1}) }),
    Object.freeze({ id: "recipe_wood_floor", output: "wood_floor", count: 1, costs: Object.freeze({"wood": 1}) }),
    Object.freeze({ id: "recipe_roof", output: "roof", count: 1, costs: Object.freeze({"wood": 1, "rock": 1}) }),
    Object.freeze({ id: "recipe_wood_door", output: "wood_door", count: 1, costs: Object.freeze({"wood": 4}) }),
    Object.freeze({ id: "recipe_wood_fence", output: "wood_fence", count: 1, costs: Object.freeze({"wood": 1}) }),
    Object.freeze({ id: "recipe_fence_gate", output: "fence_gate", count: 1, costs: Object.freeze({"wood": 6}) }),

    Object.freeze({ id: "recipe_wood_axe", output: "wood_axe", count: 1, costs: Object.freeze({ wood: 5 }) }),
    Object.freeze({ id: "recipe_stone_axe", output: "stone_axe", count: 1, costs: Object.freeze({ wood: 2, rock: 3 }) }),
    Object.freeze({ id: "recipe_wood_pickaxe", output: "wood_pickaxe", count: 1, costs: Object.freeze({ wood: 5 }) }),
    Object.freeze({ id: "recipe_stone_pickaxe", output: "stone_pickaxe", count: 1, costs: Object.freeze({ wood: 2, rock: 3 }) }),
    Object.freeze({ id: "recipe_wood_shovel", output: "wood_shovel", count: 1, costs: Object.freeze({ wood: 5 }) }),
    Object.freeze({ id: "recipe_stone_shovel", output: "stone_shovel", count: 1, costs: Object.freeze({ wood: 2, rock: 3 }) }),
    Object.freeze({ id: "recipe_torch", output: "torch", count: 1, costs: Object.freeze({ wood: 2, coal: 1 }) }),
    Object.freeze({ id: "recipe_wood_sword", output: "wood_sword", count: 1, costs: Object.freeze({ wood: 7 }) }),
    Object.freeze({ id: "recipe_stone_sword", output: "stone_sword", count: 1, costs: Object.freeze({ wood: 3, rock: 5 }) }),
    Object.freeze({ id: "recipe_stele", output: "stele", count: 1, costs: Object.freeze({ wood: 2, rock: 3, coal: 3, dirt: 3 }) }),
    Object.freeze({ id: "recipe_respawn_stele", output: "respawn_stele", count: 1, costs: Object.freeze({ rock: 8 }) }),
    Object.freeze({ id: "recipe_bed", output: "comfortable_bed", count: 1, costs: Object.freeze({ wool: 1, wood: 5, rock: 2 }) }),
    Object.freeze({ id: "recipe_wood_bow", output: "wood_bow", count: 1, costs: Object.freeze({ silk: 2, wood: 8 }) }),
    Object.freeze({ id: "recipe_storage_chest", output: "storage_chest", count: 1, costs: Object.freeze({ wood: 8 }) }),
    Object.freeze({ id: "recipe_furnace", output: "furnace", count: 1, costs: Object.freeze({ rock: 8 }) }),
    ...recipes,  ]);

  function itemTypeLabel(item) {
    return item.kind === "equipment" ? "装备" : "材料";
  }

  function itemIcon(item) {
    return item.icon || EQUIPMENT_ICON;
  }

  // Shallow-copy a slot array (used for crafting rollback).
  function copySlots(slots) {
    return slots.map((stack) => (stack ? { ...stack } : null));
  }

  /**
   * Owns the two slot areas and all stack/durability/crafting rules.
   * Slot objects look like `{ itemId, count, durability? }`.
   */
  class Inventory {
    constructor(itemDefinitions) {
      this.items = itemDefinitions || ITEMS;
      this.equipment = new Array(EQUIPMENT_SLOT_COUNT).fill(null);
      this.accessories = new Array(5).fill(null);
      this.backpack = new Array(BACKPACK_SLOT_COUNT).fill(null);
    }

    getSlots(area) {
      if (area === "equipment") return this.equipment;
      if (area === "accessories") return this.accessories;
      if (area === "backpack") return this.backpack;
      return null;
    }

    getSlot(area, index) {
      const slots = this.getSlots(area);
      if (!slots || index < 0 || index >= slots.length) return null;
      return slots[index];
    }

    setSlot(area, index, stack) {
      const slots = this.getSlots(area);
      if (!slots || index < 0 || index >= slots.length) return false;
      if(area==="accessories" && stack && !this.validAccessory(stack,index)) return false;
      slots[index] = stack;
      return true;
    }

    removeSlot(area, index) {
      return this.setSlot(area, index, null);
    }

    validAccessory(stack,index,other=-1) {
      return !stack || (this.itemDefinition(stack.itemId)?.passive && !this.accessories.some(
        (s,i)=>i!==index && i!==other && s?.itemId===stack.itemId));
    }

    swap(from, to) {
      if (!from || !to) return false;
      if (from.area === to.area && from.index === to.index) return false;

      const a = this.getSlot(from.area, from.index);
      const b = this.getSlot(to.area, to.index);
      const src=this.getSlots(from.area), dst=this.getSlots(to.area);
      if(!src || !dst || !(from.index in src) || !(to.index in dst)) return false;
      if(from.area==="accessories" && !this.validAccessory(b,from.index,src===dst?to.index:-1)) return false;
      if(to.area==="accessories" && !this.validAccessory(a,to.index,src===dst?from.index:-1)) return false;
      src[from.index]=b;
      dst[to.index]=a;
      return true;
    }

    itemDefinition(itemId) {
      return this.items[itemId] || null;
    }

    maxStackFor(itemId) {
      const item = this.itemDefinition(itemId);
      if (!item) return 0;
      return item.maxDurability > 0 && !item.unbreakable ? 1 : MATERIAL_MAX_STACK;
    }

    canAccept(itemId, amount = 1) {
      const item = this.itemDefinition(itemId);
      const maxStack = this.maxStackFor(itemId);
      if (!item || maxStack <= 0 || Math.floor(Number(amount) || 0) <= 0) return false;
      for (const area of ["equipment", "backpack"]) {
        const slots = this.getSlots(area);
        for (const stack of slots) {
          if (!stack) return true;
          if (maxStack > 1 && stack.itemId === itemId && stack.count < maxStack) return true;
        }
      }
      return false;
    }

    addEquipment(itemId, durability, skillReadyAt = 0) {
      const item = this.itemDefinition(itemId);
      if (!item || item.kind !== "equipment") return false;

      if (this.maxStackFor(itemId) > 1) return this.addItem(itemId,1) === 1;
      const maxDurability = item.maxDurability || 1;
      const value = Number.isFinite(durability)
        ? Math.max(0, Math.min(maxDurability, durability))
        : maxDurability;
      if (value <= 0) return false;

      for (const area of ["equipment", "backpack"]) {
        const slots = this.getSlots(area);
        for (let i = 0; i < slots.length; i += 1) {
          if (slots[i]) continue;
          slots[i] = { itemId, count: 1, durability: value, ...(skillReadyAt ? {skillReadyAt} : {}) };
          return true;
        }
      }

      return false;
    }

    /**
     * Add a material/equipment stack using Minecraft-like priority:
     * merge into an existing matching stack first, then use empty
     * equipment slots before empty backpack slots.
     *
     * Returns the number of units actually accepted.
     */
    addItem(itemId, amount) {
      const item = this.itemDefinition(itemId);
      if (!item) return 0;

      let remaining = Math.max(0, Math.floor(Number(amount) || 0));
      if (remaining === 0) return 0;

      if (item.kind === "equipment" && this.maxStackFor(itemId) === 1) {
        let accepted = 0;
        while (accepted < remaining && this.addEquipment(itemId, item.maxDurability)) {
          accepted += 1;
        }
        return accepted;
      }

      const maxStack = this.maxStackFor(itemId);
      const areas = ["equipment", "backpack"];

      for (const area of areas) {
        const slots = this.getSlots(area);
        for (let i = 0; i < slots.length && remaining > 0; i += 1) {
          const stack = slots[i];
          if (!stack || stack.itemId !== itemId || stack.count >= maxStack) continue;
          const moved = Math.min(maxStack - stack.count, remaining);
          stack.count += moved;
          remaining -= moved;
        }
      }

      for (const area of areas) {
        const slots = this.getSlots(area);
        for (let i = 0; i < slots.length && remaining > 0; i += 1) {
          if (slots[i]) continue;
          const moved = Math.min(maxStack, remaining);
          slots[i] = { itemId, count: moved };
          remaining -= moved;
        }
      }

      return Math.max(0, Math.floor(Number(amount) || 0)) - remaining;
    }

    sortBackpack() {
      const groups = new Map();
      for (const stack of this.backpack) {
        if (!stack) continue;
        if (!groups.has(stack.itemId)) groups.set(stack.itemId, []);
        const group = groups.get(stack.itemId), max = this.maxStackFor(stack.itemId);
        if (max <= 1) { group.push({ ...stack }); continue; }
        let remaining = stack.count;
        while (remaining > 0) {
          let target = group[group.length - 1];
          if (!target || target.count >= max) { target = { itemId: stack.itemId, count: 0 }; group.push(target); }
          const count = Math.min(remaining,max-target.count);target.count+=count;remaining-=count;
        }
      }
      const sorted = [...groups.values()].flat();
      if (sorted.length > this.backpack.length) return false;
      this.backpack = sorted.concat(new Array(this.backpack.length-sorted.length).fill(null));
      return true;
    }

    removeItem(itemId, amount) {
      let remaining = Math.max(0, Math.floor(Number(amount) || 0));
      const requested = remaining;

      for (const area of ["equipment", "backpack"]) {
        const slots = this.getSlots(area);
        for (let i = 0; i < slots.length && remaining > 0; i += 1) {
          const stack = slots[i];
          if (!stack || stack.itemId !== itemId) continue;
          const taken = Math.min(stack.count, remaining);
          stack.count -= taken;
          remaining -= taken;
          if (stack.count <= 0) slots[i] = null;
        }
      }

      return requested - remaining;
    }

    countItem(itemId) {
      let total = 0;
      for (const area of ["equipment", "backpack"]) {
        const slots = this.getSlots(area);
        for (const stack of slots) {
          if (stack && stack.itemId === itemId) total += stack.count;
        }
      }
      return total;
    }

    hasMaterials(costs) {
      for (const [itemId, count] of Object.entries(costs)) {
        if (this.countItem(itemId) < count) return false;
      }
      return true;
    }

    craft(recipe) {
      const output = this.itemDefinition(recipe.output);
      if (!output || !this.hasMaterials(recipe.costs)) {
        return { ok: false, reason: "materials" };
      }

      const equipmentBackup = copySlots(this.equipment);
      const backpackBackup = copySlots(this.backpack);

      for (const [itemId, count] of Object.entries(recipe.costs)) {
        this.removeItem(itemId, count);
      }

      let accepted = 0;
      if (output.kind === "equipment") {
        for (let i = 0; i < recipe.count; i += 1) {
          if (!this.addEquipment(recipe.output, output.maxDurability)) break;
          accepted += 1;
        }
      } else {
        accepted = this.addItem(recipe.output, recipe.count);
      }

      if (accepted < recipe.count) {
        this.equipment = equipmentBackup;
        this.backpack = backpackBackup;
        return { ok: false, reason: "space" };
      }

      return { ok: true };
    }
  }

  globalThis.Wilds = Object.assign(globalThis.Wilds || {}, {
    ITEMS,
    RECIPES,
    STELE_TEXT,
    Inventory,
    ITEM_ICONS: Object.freeze({
      equipment: EQUIPMENT_ICON,
    }),
    INVENTORY_LAYOUT: Object.freeze({
      accessories: 5,
      equipment: EQUIPMENT_SLOT_COUNT,
      backpackColumns: BACKPACK_COLUMNS,
      backpackRows: BACKPACK_ROWS,
      backpack: BACKPACK_SLOT_COUNT,
    }),
    itemTypeLabel,
    itemIcon,
  });
})();
