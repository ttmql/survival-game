# 悠然求生（Wild at Ease）

一款**零运行时依赖、无构建步骤**的 2D 程序化无限沙盒生存探索游戏：基于原生 HTML5 Canvas 2D、CSS 与浏览器 JavaScript 编写，可直接通过 `file://` 双击 [index.html](index.html) 游玩，也支持通过本地 HTTP 服务运行或打包为独立 Windows 桌面可执行程序。

---

## 快速开始

### 1. 直接游玩
- **浏览器直接打开**：双击根目录下的 [index.html](index.html)（完整兼容 `file://` 协议）。
- **本地启动脚本（Windows）**：运行根目录下的 [启动游戏.cmd](启动游戏.cmd)。
- **本地静态服务**：在项目根目录启动任意静态文件服务器（如 `npx serve .`）后访问对应端口。

### 2. 打包与版本管理（Windows）
- **生成桌面可执行程序**：
  ```powershell
  npm run build:exe
  ```
  调用 [packaging/build.ps1](packaging/build.ps1) 将游戏静态资源与 [packaging/Launcher.cs](packaging/Launcher.cs) 编译打包为 `dist/悠然求生.exe`（启动器会在用户数据目录按版本号解压资源并在空闲时清理旧版本目录）。
- **批量更新静态资源缓存版本号**：
  ```powershell
  npm run bump-version -- 20261214
  ```
  或自动使用当前日期执行 `npm run bump-version`，由 [packaging/bump-version.mjs](packaging/bump-version.mjs) 统一刷新 [index.html](index.html) 中 `css/style.css` 与全部 `js/*.js` 的 `?v=...` 查询参数。

---

## 游戏特色与核心玩法

- **双游戏模式**：
  - **生存模式**：管理生命值、氧气值与饱食度，从徒手采集逐步进阶到高级金属工具、兵器、饰品与地下探索。
  - **创造模式**：开放物品目录分类拣选与无限耐久/资源测试，支持按下 `F` 键开启 5 倍快速疾行。
- **校准式无限程序化世界**：
  - 每个 8 位十六进制种子在启动时自动完成采样校准，使地表地形稳定贴近 **岩石 30% / 草地 50% / 海洋 20%**。
  - 水域区分浅滩涉水与深海潜水，深海潜水持续消耗氧气；天气系统支持晴天、雨天与雷暴交替，搭配 5 分钟一个游戏日的连续昼夜光照。
- **三层地下矿洞与地牢**：
  - 按 `G` 键或使用入口进出至多 3 层地下洞穴；越深处矿物越丰富、稀有度越高（共 10 种矿物，支持铁/金/铂金/钻石装备锻造），并会出现岩浆池（可浇水熄灭生成黑曜石）、远古宝石以及刷怪笼地牢。
  - 每个层级独立维护地形状态、农田、掉落物、放置物、生物及已探索位图（`Wilds.LevelState`）。
- **建造、室内判定与农业熔炼**：
  - 墙、木板砖/白色大理石砖、木门、木栅栏/门与屋顶可构成闭合房屋；进入屋顶下方可自动淡化遮挡并获得遮雨避光与室内照明效果。
  - 支持锄地开垦、灌溉、种植小麦/水稻与植树、使用动物粪便催熟；熔炼炉消耗小煤块烧制食物、矿材或细沙玻璃。
- **战斗、饰品与主动技能体系**：
  - 生态包含小鱼、鲨鱼、羊、猪、算法鸡等中立/被动生物及僵尸、蜘蛛、野人射手、末影人、黑化卢锡安等敌对怪物。
  - 配备 **5 格首饰栏**（生命项链、翡翠护盾、复活甲、灯笼等）提供被动增益；配备黄金工具/黄金剑技能、水枪、卢锡安的圣枪、末影人的传送法阵与召唤师手环（含 9 种英雄联盟风格召唤师技能），可通过 `Tab` 打开可视化键盘面板自定义释放按键，部分位移类技能还支持直接在大地图上施放。
- **程序化音频与环境音景**：
  - 完全基于 Web Audio API 的 `Soundscape` + `AudioDirector` 实时合成场景背景音乐、洞穴/室内环境回响及挖掘、建造、战斗、采集音效，并可独立调节各音频总线音量。

---

## 操作控制

| 按键 / 操作 | 功能说明 |
| --- | --- |
| `W` `A` `S` `D` 或 方向键 | 八方向移动 |
| `Shift` | 按住加速奔跑 |
| `F` | 创造模式下切换快速疾行 |
| 鼠标左键长按 / 点按 | 挖掘地形/矿物、砍伐、近战攻击或远程瞄准射击 |
| 鼠标滚轮 | 切换装备栏当前手持槽位 |
| 点击背包按钮 / 画面设施 | 打开背包、创造目录或使用设施（工具台 / 储物箱 / 熔炼炉 / 石碑 / 床） |
| `G` | 在地表或洞穴入口附近进出地下矿洞 |
| `M` | 打开 / 关闭已探索世界大地图（支持鼠标拖拽与特定技能地图施法） |
| `Tab` | 打开技能键位配置面板（可拖拽技能图标重新绑定键位） |
| 数字键 / 自定义技能键 | 释放对应已装备物品的主动技能 |
| `Space` | 暂停 / 恢复游戏（停止主循环、游戏时钟与音频定时器） |
| `Escape` | 按层级顺序关闭当前打开的弹窗界面 |
| 点击右侧边栏“生成新世界”按钮 | 输入自定义 8 位种子或生成随机新世界 |

---

## 目录结构

```text
game/
├── .editorconfig              # 统一缩进、字符集与 LF 行尾规范
├── .gitattributes             # 文本换行与二进制资产 Git 属性声明
├── .gitignore                 # 忽略 dist/、临时测试目录等产物
├── .nojekyll                  # GitHub Pages 静态部署标识
├── index.html                 # 主页面结构、HUD、弹窗 DOM 与 21 个顺序加载脚本
├── jsconfig.json              # VS Code / TypeScript 语言服务静态检查配置
├── package.json               # 项目元信息与 test / test:browser / bump-version / build:exe 脚本
├── 启动游戏.cmd                # Windows 快捷启动脚本
├── css/
│   └── style.css              # 全局样式、像素风控件与全部覆盖层 UI
├── js/                        # 按 index.html 顺序加载的无构建 IIFE 模块（挂载于 globalThis.Wilds）
│   ├── config.js              # 全局常量 CONFIG、地形/地貌枚举、矿物表与整型坐标压缩工具
│   ├── buildings.js           # 建筑规则、拓扑连通、门朝向与基于整型坐标的 RoomIndex
│   ├── time.js                # 5 分钟游戏日昼夜时钟与平滑光影曲线 GameClock
│   ├── world.js               # 有界 LRU 地形分块缓存、种子校准与 16×16 区块级水深缓存
│   ├── player.js              # 玩家移动、碰撞、涉水潜水氧气与中毒/减速状态机
│   ├── inventory.js           # 物品定义 ITEMS、合成配方 RECIPES、SVG 像素图标与背包模型 Inventory
│   ├── summoner.js            # 召唤师手环逻辑与 9 种召唤师技能 SUMMONER_SPELLS
│   ├── renderer.js            # 渲染核心调度与帧状态规范化 normalizeFrameState
│   ├── renderer-world.js      # 地表地形、矿脉、农田、洞口、掉落物与建筑渲染扩展
│   ├── renderer-entities.js   # 玩家、各类生物、投射物与传送门盘离屏精灵渲染扩展
│   ├── renderer-lighting.js   # 岩浆热浪离屏缓存、雨雪天气、室内外光照遮罩与光晕精灵缓存
│   ├── soundscape.js          # Web Audio 短音色库、总线混音与多声道合成器 Soundscape
│   ├── audio.js               # 场景音乐、环境音效调度与暂停挂起管理 AudioDirector
│   ├── test-map.js            # 固定村庄农田测试世界 Wilds.TestMap
│   ├── caves.js               # 三层矿洞/地牢生成、具名生成常数、LevelState 与 CaveTree
│   ├── game.js                # Game 核心生命周期、主循环、暂停唤醒、HUD 与地面挖掘交互
│   ├── game-farming.js        # FarmPlots 农田索引、世界耕作绑定及作物成长/浇水系统
│   ├── game-map.js            # 16×16 位图已探索区块 ExploredChunks、小地图与大地图离屏底图缓存
│   ├── game-mobs.js           # 生物 AI、自然/地牢刷怪、单趟统计调度、房间照明与弹幕战斗
│   ├── game-skills.js         # 统一技能时钟/冷却管理、黄金技、圣枪、水枪、首饰与传送门
│   └── game-ui.js             # 槽位脏检查渲染、创造目录、工具台、储物箱、熔炼炉与石碑 UI
├── types/
│   └── wilds.d.ts             # Wilds 命名空间与核心接口的零构建静态类型声明
├── assets/
│   └── blg-commemorative.png  # 纪念礼盒展示插画资源
├── Music/
│   └── chicken.wav            # 算法鸡专属音频素材
├── packaging/
│   ├── build.ps1              # 打包资源并编译 dist/悠然求生.exe 的 PowerShell 脚本
│   ├── bump-version.mjs       # index.html 静态资源 ?v= 版本号同步脚本
│   └── Launcher.cs            # .NET 桌面启动器（支持单实例数据目录解压与旧版本清理）
└── tests/
    ├── load-game.mjs          # 基于 vm 上下文的零构建无头 Game 测试加载器
    ├── cdp-helper.mjs         # 浏览器测试共用的 CDP 连接、等待与消息封装工具
    ├── run-browser-test.ps1   # 启动无头 Edge/Chrome 并保证退出及配置文件目录重试清理的运行器
    ├── browser-check.mjs      # 主界面综合浏览器冒烟检查
    ├── *.test.mjs             # 17 套 Node 原生断言单元测试（world/player/caves/farming/buildings 等）
    └── *-browser.mjs          # 15 套真实浏览器端到端回归脚本
```

---

## 测试与质量保障

### 1. 无头单元测试（Node 原生测试套件）
```powershell
npm test
```
运行 [tests/](tests/) 下的 17 套无头单元测试，覆盖世界校准、水深分块缓存、玩家碰撞、背包与熔炼、建筑房间拓扑、三层矿洞与 `LevelState` 切换、农田生长、传送门、模式切换、昼夜循环与关键算法性能预算。

### 2. 浏览器端到端回归测试（CDP）
```powershell
npm run test:browser
```
或运行指定场景测试脚本：
```powershell
powershell -ExecutionPolicy Bypass -File tests/run-browser-test.ps1 -CheckScript tests/caves-browser.mjs
```
通过 [tests/run-browser-test.ps1](tests/run-browser-test.ps1) 启动独立无头浏览器配置并在结束时可靠清理临时 `.chrome-cdp-*` 目录，验证实际 Canvas 渲染、鼠标键盘交互、音频不报错与性能帧表现。
