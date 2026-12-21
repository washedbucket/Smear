export type Accessor<T> = (() => T) & { peek(): T };
export interface Signal<T> extends Accessor<T> {
  set(value: T | ((previous: T) => T)): void;
}
export type MaybeAccessor<T> = T | (() => T);

export function signal<T>(initial: T, options?: { name?: string }): Signal<T>;
export function computed<T>(fn: () => T, options?: { name?: string }): Accessor<T>;
export function effect(fn: () => void): () => void;
export function batch<T>(fn: () => T): T;
export function untrack<T>(fn: () => T): T;
export function onCleanup(fn: () => void): void;
export function createRoot<T>(fn: (dispose: () => void) => T): T;
export function selector<T>(source: () => T): (key: T) => boolean;
export interface Context<T> {
  defaultValue: T;
}
export function createContext<T>(defaultValue: T): Context<T>;
export function provide<T, R>(context: Context<T>, value: T, fn: () => R): R;
export function useContext<T>(context: Context<T>): T;
export function catchError<T>(fn: () => T, handler: (error: unknown) => void): T | undefined;
export function getOwner(): unknown;
export function runWithOwner<T>(owner: unknown, fn: () => T): T;
export function onUncaughtError(fn: ((error: unknown) => void) | null): void;

export interface Resource<T> extends Accessor<T | undefined> {
  state: Accessor<"unresolved" | "pending" | "ready" | "refreshing" | "errored">;
  error: Accessor<unknown>;
  loading: Accessor<boolean>;
  latest: Accessor<T | undefined>;
  refetch(): void;
  mutate(value: T | undefined): void;
}
export function resource<T>(fetcher: (key: true, info: { signal?: AbortSignal; value: T | undefined; refetching: boolean }) => T | Promise<T>, options?: { initialValue?: T; key?: string }): Resource<T>;
export function resource<K, T>(source: () => K | false | null | undefined, fetcher: (key: K, info: { signal?: AbortSignal; value: T | undefined; refetching: boolean }) => T | Promise<T>, options?: { initialValue?: T; key?: string }): Resource<T>;
export function store<T extends object>(initial?: T): T;
export function unwrap<T>(value: T): T;

// A color: "#rgb", "#rrggbb", "#rrggbbaa", "rgb()", "rgba()", a name, 0xRRGGBB or [r, g, b, a?].
export type Color = string | number | [number, number, number] | [number, number, number, number];
export type Paint = Color | { angle?: number; stops: [number, Color][] };
// px, "50%" (a fraction of the parent) or "auto".
export type Length = number | `${number}%` | "auto";
export type Edges = number | [vertical: number, horizontal: number] | [top: number, right: number, bottom: number, left: number] | { top?: number; right?: number; bottom?: number; left?: number; x?: number; y?: number };
export type Curve = "linear" | "easeIn" | "easeOut" | "easeInOut" | "back" | [number, number, number, number] | { bezier: [number, number, number, number] } | { spring: { stiffness?: number; damping?: number } };
export interface TransitionSpec {
  duration?: number;
  delay?: number;
  curve?: Curve;
}
export type Align = "start" | "center" | "end" | "stretch";
export type Justify = "start" | "center" | "end" | "between" | "around" | "evenly";
export interface DragEvent {
  phase: "start" | "move" | "end";
  position: { x: number; y: number };
  start: { x: number; y: number };
  delta: { x: number; y: number };
  velocity: { x: number; y: number };
}

type R<T> = T | (() => T);

export interface StyleProps {
  direction?: R<"row" | "column" | "stack" | "grid">;
  columns?: R<number>;
  span?: R<number>;
  padding?: R<Edges>;
  margin?: R<Edges>;
  gap?: R<number>;
  grow?: R<boolean | number>;
  noShrink?: R<boolean>;
  width?: R<Length>;
  height?: R<Length>;
  size?: R<[number, number] | number>;
  fill?: R<boolean>;
  minWidth?: R<number>;
  minHeight?: R<number>;
  maxWidth?: R<number>;
  maxHeight?: R<number>;
  alignItems?: R<Align>;
  alignSelf?: R<Align>;
  justify?: R<Justify>;
  absolute?: R<Edges>;
  fixed?: R<Edges>;
  background?: R<Paint>;
  hoverBackground?: R<Paint>;
  pressBackground?: R<Paint>;
  radius?: R<number>;
  border?: R<[number, Color] | { width: number; color: Color }>;
  focusBorder?: R<[number, Color] | { width: number; color: Color }>;
  shadow?: R<[number, Color] | { blur: number; color: Color }>;
  opacity?: R<number>;
  clip?: R<boolean>;
  scroll?: R<boolean>;
  pointer?: R<boolean>;
  layer?: R<boolean>;
  transition?: R<TransitionSpec | boolean>;
  appear?: R<boolean>;
}

export interface EventProps {
  onClick?: () => void;
  onHover?: (over: boolean) => void;
  onDrag?: (drag: DragEvent) => void;
  onKey?: (key: string) => boolean | void;
  onPinch?: (scale: number, center: { x: number; y: number }) => void;
  onValue?: (value: string) => void;
}

export type Bound<T> = { readonly __bound: Signal<T> };
export type Action<P = undefined> = (node: NodeHandle, param: P) => void | (() => void) | { update?(param: P): void; destroy?(): void };

export interface NodeHandle {
  id: number;
  kind: string;
  props: Record<string, unknown>;
}

export type Child = NodeHandle | string | number | boolean | null | undefined | Child[] | (() => Child);

export interface CommonProps extends StyleProps, EventProps {
  key?: string;
  role?: string;
  label?: string;
  tooltip?: string;
  modal?: R<boolean>;
  focusable?: R<boolean>;
  checked?: R<boolean>;
  selected?: R<boolean | number>;
  style?: StyleProps | (() => StyleProps);
  ref?: ((node: NodeHandle) => void) | Signal<NodeHandle | null>;
  use?: Action<any> | [Action<any>, unknown?] | [Action<any>, unknown?][];
  outro?: boolean | TransitionSpec;
  children?: Child;
}

export interface TextProps extends CommonProps {
  size?: R<number>;
  color?: R<Color>;
  bold?: R<boolean>;
  content?: R<string>;
}
export interface InputProps extends CommonProps {
  value?: R<string> | Bound<string>;
  "bind:value"?: Signal<string>;
  placeholder?: R<string>;
  size?: R<number>;
  rows?: number;
  look?: { background?: Color; text?: Color; placeholder?: Color; border?: Color; focus?: Color; radius?: number };
  onChange?: (value: string) => void;
  onSubmit?: (value: string) => void;
}
export interface CheckboxProps extends CommonProps {
  checked?: R<boolean> | Bound<boolean>;
  "bind:checked"?: Signal<boolean>;
  caption?: R<string>;
  onToggle?: (checked: boolean) => void;
}
export interface SwitchProps extends CommonProps {
  on?: R<boolean> | Bound<boolean>;
  "bind:on"?: Signal<boolean>;
  onToggle?: (on: boolean) => void;
}
export interface SliderProps extends CommonProps {
  value?: R<number> | Bound<number>;
  "bind:value"?: Signal<number>;
  min?: number;
  max?: number;
  onChange?: (value: number) => void;
}
export interface RadioProps<T = unknown> extends CommonProps {
  group?: Bound<T>;
  "bind:group"?: Signal<T>;
  value?: T;
  caption?: R<string>;
  onSelect?: () => void;
}
export interface SelectProps extends CommonProps {
  options: string[] | (() => string[]);
  selected?: R<number> | Bound<number>;
  "bind:selected"?: Signal<number>;
  onSelect?: (index: number) => void;
}
export interface TabsProps extends CommonProps {
  titles: string[] | (() => string[]);
  selected?: R<number> | Bound<number>;
  "bind:selected"?: Signal<number>;
  onSelect?: (index: number) => void;
}
export interface DialogProps extends CommonProps {
  title?: R<string>;
  onDismiss?: () => void;
}
export interface ImageProps extends CommonProps {
  src: unknown;
}
export interface IconProps extends CommonProps {
  path: string;
  size?: R<number>;
  color?: R<Color>;
  stroke?: R<number>;
  viewbox?: number;
}
export interface ListProps extends CommonProps {
  rowHeight?: number;
}

export interface Elements {
  div: CommonProps;
  row: CommonProps;
  column: CommonProps;
  stack: CommonProps;
  grid: CommonProps;
  text: TextProps;
  button: CommonProps;
  input: InputProps;
  textarea: InputProps;
  image: ImageProps;
  icon: IconProps;
  checkbox: CheckboxProps;
  switch: SwitchProps;
  slider: SliderProps;
  radio: RadioProps;
  select: SelectProps;
  tabs: TabsProps;
  dialog: DialogProps;
  list: ListProps;
}
export const KINDS: Record<keyof Elements, unknown>;

export type Component<P = {}> = (props: P & { children?: Child }) => Child;

export function h<K extends keyof Elements>(type: K, props?: Elements[K] | null, ...children: Child[]): NodeHandle;
export function h<P>(type: Component<P>, props: P | null, ...children: Child[]): Child;
export function htmlToNrl(tag: string, props?: Record<string, unknown> | null): { kind: keyof Elements; props: Record<string, unknown> };
export function cssToNrl(style: string | Record<string, unknown>): Record<string, unknown>;
export function isHtmlTag(tag: string): boolean;
export function Fragment(props: { children?: Child }): Child;
export function bind<T>(source: Signal<T>): Bound<T>;
export function elementCompiled(kind: keyof Elements, wire: Readonly<Record<string, unknown>> | null, props: Record<string, unknown> | null, children: Child[]): NodeHandle;

type Factory<P> = {
  (props?: P | null, ...children: Child[]): NodeHandle;
  (...children: Child[]): NodeHandle;
};
export const div: Factory<CommonProps>;
export const row: Factory<CommonProps>;
export const column: Factory<CommonProps>;
export const stack: Factory<CommonProps>;
export const grid: Factory<CommonProps>;
export const text: Factory<TextProps>;
export const button: Factory<CommonProps>;
export const input: Factory<InputProps>;
export const textarea: Factory<InputProps>;
export const image: Factory<ImageProps>;
export const icon: Factory<IconProps>;
export const checkbox: Factory<CheckboxProps>;
export const switch_: Factory<SwitchProps>;
export const slider: Factory<SliderProps>;
export const radio: Factory<RadioProps>;
export const select: Factory<SelectProps>;
export const tabs: Factory<TabsProps>;
export const dialog: Factory<DialogProps>;
export const list: Factory<ListProps>;
export const deferred: Factory<CommonProps>;

export type Op = ["c", number, string] | ["s", number, string, unknown] | ["i", number, number, number] | ["r", number] | ["l", number, string, 0 | 1];
export interface HostOptions {
  sink?: (ops: Op[]) => void;
  clock?: Clock;
  record?: boolean;
}
export class Host {
  constructor(options?: HostOptions);
  root: NodeHandle;
  nodes: Map<number, NodeHandle>;
  ops: Op[] | null;
  dispatch(target: number | NodeHandle, event: string, ...args: unknown[]): unknown;
  flush(): void;
  snapshot(): SnapshotNode;
}
export function createHost(options?: HostOptions): Host;
export interface SnapshotNode {
  id: number;
  kind: string;
  props: Record<string, unknown>;
  events?: string[];
  children: SnapshotNode[];
}

export interface Mounted {
  host: Host;
  dispose(): void;
}
export function mount(app: Component<any> | Child, options?: HostOptions & { host?: Host; target?: NodeHandle; props?: object }): Mounted;

export function when(test: MaybeAccessor<unknown>, then: Child | (() => Child), otherwise?: Child | (() => Child)): () => Child;
export function match<T>(source: MaybeAccessor<T>, cases: Record<string, Child | (() => Child)> | [T | ((value: T) => boolean), Child | (() => Child)][], fallback?: Child | (() => Child)): () => Child;
export function each<T, K = unknown>(list: MaybeAccessor<readonly T[] | null | undefined>, key: ((item: T, index: number) => K) | null, render: (item: Accessor<T>, index: Accessor<number>) => Child, fallback?: Child | (() => Child)): () => Child;
export function awaitBlock<T>(source: Promise<T> | (() => Promise<T>), blocks?: { pending?: Child | (() => Child); then?: (value: T) => Child; catch?: (error: unknown) => Child }): () => Child;
export function errorBoundary(render: () => Child, fallback: Child | ((error: unknown, reset: () => void) => Child)): () => Child;
export function suspense(render: () => Child, fallback?: Child | (() => Child)): Child;
export function portal(render: Child | (() => Child), props?: CommonProps): NodeHandle;
export function transition(render: Child | (() => Child), spec?: TransitionSpec & { appear?: boolean; outro?: boolean }): NodeHandle[];

export function onMount(fn: () => void | (() => void)): void;
export const onDestroy: typeof onCleanup;
export function tick(): Promise<void>;
export function watch(fn: () => void | (() => void)): () => void;

export function read<T>(value: T | (() => T)): T;
export function slot<A extends unknown[]>(value: Child | ((...args: A) => Child), ...args: A): Child;
export function snippet<F extends (...args: any[]) => Child>(fn: F): F;
export function mergeProps<A extends object, B extends object>(a: A, b: B): A & B;
export function splitProps<P extends object, K extends keyof P>(props: P, keys: K[]): [Pick<P, K>, Omit<P, K>];

export interface Readable<T> {
  subscribe(run: (value: T) => void): () => void;
}
export interface Writable<T> extends Readable<T> {
  set(value: T): void;
  update(fn: (value: T) => T): void;
}
export function writable<T>(value: T, start?: (set: (value: T) => void, update: (fn: (value: T) => T) => void) => void | (() => void)): Writable<T>;
export function readable<T>(value: T, start?: (set: (value: T) => void, update: (fn: (value: T) => T) => void) => void | (() => void)): Readable<T>;
export function derived<S extends Readable<any> | Readable<any>[], T>(stores: S, fn: (values: any) => T, initial?: T): Readable<T>;
export function get<T>(store: Readable<T>): T;
export function fromStore<T>(store: Readable<T> | Writable<T>): Accessor<T> & { set?(value: T | ((previous: T) => T)): void };
export function toStore<T>(source: Accessor<T> | Signal<T>): Readable<T> & { set?(value: T): void };

export interface Clock {
  now(): number;
  frame(fn: () => void): unknown;
  timeout(fn: () => void, ms: number): unknown;
}
export function tween<T extends number | number[]>(source: () => T, options?: TransitionSpec & { clock?: Clock }): Accessor<T>;
export function spring(source: () => number, options?: { stiffness?: number; damping?: number; mass?: number; precision?: number; clock?: Clock }): Accessor<number>;
export const curves: Record<"linear" | "easeIn" | "easeOut" | "easeInOut" | "back", (t: number) => number>;
export function setClock(clock: Clock | null): void;
export function manualClock(start?: number): Clock & { advance(seconds: number, step?: number): void };

export interface NrlBridge {
  apply(opsJson: string): void;
  onEvent(handler: (id: number, name: string, ...args: unknown[]) => void): void;
  clock?: Clock;
}
export const REQUIRED_NRL_API: string[];
export function connectNrl(bridge: NrlBridge, options?: { clock?: Clock }): Host;
export function mountNrl(app: Component<any> | Child, bridge: NrlBridge, options?: object): Mounted;

export interface Snapshot {
  host: Host;
  tree: SnapshotNode;
  ops: Op[];
  dispose(): void;
}
export function renderSnapshot(app: Component<any> | Child, options?: { props?: object }): Snapshot;
export function renderPixmap(app: Component<any> | Child, options: { width?: number; height?: number; scale?: number; background?: number; props?: object; renderer: (scene: { tree: SnapshotNode; width: number; height: number; scale: number; background: number }) => Uint8Array | Promise<Uint8Array> }): Promise<Uint8Array>;
export function dump(host: Host): string;

export function setDev(on: boolean): void;
export function onWarn(fn: ((message: string) => void) | null): void;
