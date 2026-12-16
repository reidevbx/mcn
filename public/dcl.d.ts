export type Direction =
  | 'leftUp' | 'up' | 'rightUp'
  | 'left'          | 'right'
  | 'leftDown' | 'down' | 'rightDown';

export type Normalization = 'center' | 'zscore' | 'none';
export type SelectionStrategy = 'weighted' | 'uniform';

export interface CardBase {
  id: string | number;
  vector?: number[];
  [key: string]: unknown;
}

export interface NavigationOptions<T extends CardBase = CardBase> {
  mode?: 'compass';
  vectorize?: (card: T) => number[];
  normalization?: Normalization;
  axes?: [number[], number[]];
  lenses?: [number[], number[]][];
  momentum?: number;
  decay?: number;
  cohesion?: number;
  temperature?: number;
  recentSize?: number;
  recentPenalty?: number;
  localK?: number;
  topM?: number;
  strategy?: SelectionStrategy;
  selection?: {
    strategy?: SelectionStrategy;
    temperature?: number;
  };
}

export interface CreateOptions<T extends CardBase = CardBase> extends NavigationOptions<T> {
  cards: T[];
  startIndex?: number;
  navigation?: NavigationOptions<T>;
  filters?: string[];
  search?: string[];
}

export interface VectorData {
  vector: number[];
  coordinates: [number, number];
  lensIndex: number;
  lensCount: number;
}

export interface EngineState<T extends CardBase = CardBase> {
  cur: T;
  momentum: [number, number];
  lensIndex: number;
  lensCount: number;
  filterMap?: Record<string, unknown>;
  readonly allMatches: T[];
}

export interface NavigateResult<T extends CardBase = CardBase> {
  card: T;
  candidates: T[];
  readonly allMatches: T[];
  momentum: [number, number];
  lensIndex: number;
  undone?: boolean;
  redone?: boolean;
}

export interface PeekResult<T extends CardBase = CardBase> {
  card: T;
  type: 'navigate' | 'undo' | 'redo';
}

export interface MemoryPluginOptions {
  autoUndo?: boolean;
}

export interface Engine<T extends CardBase = CardBase> {
  cards: T[];
  navigate(dir: Direction, targetId?: T['id']): NavigateResult<T> | null;
  reset(): void;
  getState(): EngineState<T>;
  setLens(lensIndexOrPair: number | [number[], number[]]): EngineState<T>;
  getVectorData(cardOrId?: T | T['id']): VectorData | null;
  setFilter?(key: string, value: unknown): EngineState<T> | null;
  clearFilter?(key?: string): EngineState<T>;
  jumpTo?(query: Record<string, unknown>): EngineState<T> | null;
}

export interface MemoryEngine<T extends CardBase = CardBase> extends Engine<T> {
  undo(): NavigateResult<T> | null;
  redo(): NavigateResult<T> | null;
  canUndo(): boolean;
  canRedo(): boolean;
  peek(dir: Direction): PeekResult<T> | null;
  peekAll(): Record<Direction, PeekResult<T> | null>;
}

export const DIRS: readonly Direction[];
export function create<T extends CardBase = CardBase>(opts: CreateOptions<T>): Engine<T>;
export function register(name: string, installer: (engine: Engine<any>, priv: Record<string, any>, opts?: any) => void): void;
export function use<T extends CardBase = CardBase>(engine: Engine<T>, name: 'memory', opts?: MemoryPluginOptions): MemoryEngine<T>;
export function use<T extends CardBase = CardBase>(engine: Engine<T>, name: string, opts?: Record<string, unknown>): Engine<T>;

declare const DCL: {
  DIRS: typeof DIRS;
  create: typeof create;
  register: typeof register;
  use: typeof use;
};

export default DCL;
