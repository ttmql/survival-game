/* Zero-build static type declarations for Wilds global namespace. */

declare namespace Wilds {
  export interface ItemDefinition {
    id: string;
    name: string;
    kind: "equipment" | "material" | string;
    description: string;
    icon: string;
    maxStack?: number;
    maxDurability?: number;
    unbreakable?: boolean;
    toolType?: string;
    weaponType?: string;
    speedMultiplier?: number;
    tier?: number;
    attackBonus?: number;
    attackDamage?: number;
    volleySize?: number;
    placeType?: string;
    footprint?: Array<[number, number]>;
    worldUse?: string;
    plant?: string;
    throwable?: string;
    skill?: string;
    passive?: "health" | "light" | "shield" | "revive";
    healthBonus?: number;
    furnaceFuel?: number;
    smeltsTo?: string;
    edible?: Record<string, any>;
  }

  export interface InventoryStack {
    itemId: string;
    count: number;
    durability?: number;
    skillReadyAt?: number;
  }

  export interface PlacedObject {
    id: number;
    type: string;
    itemId: string;
    tx: number;
    ty: number;
    tiles: Array<{ tx: number; ty: number }>;
    open: boolean;
    storage: Array<InventoryStack | null> | null;
    fuel: number | null;
    storageKey?: string;
    active?: boolean;
    activatedAt?: number;
  }

  export interface MobEntity {
    id: number;
    type: string;
    name: string;
    monster: boolean;
    aquatic: boolean;
    provoked: boolean;
    maxHealth: number;
    health: number;
    speed: number;
    x: number;
    y: number;
    lastSafeX: number;
    lastSafeY: number;
    dirX: number;
    dirY: number;
    aggro: boolean;
    dying: boolean;
    portalFrozen: boolean;
    portalOwner: number | null;
    oxygen: number;
    maxOxygen: number;
    fromCage?: number;
    summonerIgnite?: { next: number; ticks: number } | null;
    summonerWeakUntil?: number;
  }

  export interface ExploredLike {
    readonly size: number;
    has(key: string): boolean;
    add(key: string): this;
    delete(key: string): boolean;
    clear(): void;
    hasTile?(tx: number, ty: number): boolean;
    addTile?(tx: number, ty: number): boolean;
    readonly version?: number;
    [Symbol.iterator](): IterableIterator<string>;
  }

  export interface WorldLike {
    seed: number;
    depth?: number;
    terrainAt(tx: number, ty: number): number;
    featureAt(tx: number, ty: number): number;
    waterDepthAt(tx: number, ty: number): number;
    isDug(tx: number, ty: number): boolean;
    removeFeatureAt?(tx: number, ty: number): void;
    markDug?(tx: number, ty: number): void;
    quench?(tx: number, ty: number): boolean;
    entranceAt?(tx: number, ty: number): { tx: number; ty: number; to: number; debug?: boolean } | null;
    lava?: Map<unknown, { x: number; y: number; radius: number; strength?: number }>;
    dungeon?: Record<string, any> | null;
    entrance?: { tx: number; ty: number; to: number };
    quietUntil?: number;
    kills?: number;
    goldSlash?: { x: number; y: number; dx: number; dy: number; start: number };
  }

  export interface LightingState {
    darkness: number;
    warm: number;
    warmColor?: string;
  }

  export interface RenderFrameState {
    player: any;
    time: number;
    lighting: LightingState;
    drops: any[];
    target: any;
    placedObjects: Map<any, any>;
    mobs: MobEntity[];
    projectiles: any[];
    roomIndex?: any;
    giftEffects?: any[];
    farm?: Map<any, any>;
    waterEffects?: any[];
    portalEffects?: any[];
    summoner?: any;
    summonerTarget?: any;
    weather?: "clear" | "rain" | "storm";
    waterJet?: { x: number; y: number; endX: number; endY: number; life: number } | null;
    lantern?: boolean;
  }

  export interface LevelState {
    world: WorldLike;
    farm: Map<any, any>;
    farmVisited: Set<any>;
    farmTrees: Set<any>;
    lastRiceScan: { tx: number; ty: number } | null;
    waterEffects: any[];
    placedObjects: Map<string, PlacedObject>;
    placedObjectTiles: Map<string, Set<PlacedObject> | PlacedObject>;
    activeRespawnSteles: Set<PlacedObject>;
    explored: ExploredLike;
    lastExploredTileX: number | null;
    lastExploredTileY: number | null;
    lastExploredRadius: number | null;
    drops: any[];
    mobs: MobEntity[];
    projectiles: any[];
    giftEffects: any[];
    mobSpawnTimer: number;
  }

  export interface CaveNode {
    seed?: number;
    debug?: boolean;
    depth: number;
    parent?: CaveNode;
    returnDoor?: { tx: number; ty: number; to?: number };
    children: Map<string, CaveNode>;
    state?: Partial<LevelState>;
    hour?: number;
    left?: number;
    skillTime?: number;
  }

  export const CONFIG: Readonly<Record<string, number>>;
  export const TERRAIN: Readonly<Record<string, number>>;
  export const FEATURE: Readonly<Record<string, number>>;
  export const ITEMS: Readonly<Record<string, ItemDefinition>>;
  export const LevelState: {
    readonly FIELDS: ReadonlyArray<keyof LevelState>;
    create(world: WorldLike): LevelState;
    capture(game: any): LevelState;
    apply<T extends Record<string, any>>(game: T, state: LevelState): T;
  };
  export const Game: new () => any;
  export const Renderer: new (canvas: HTMLCanvasElement) => any;
}
