import type { ModuleName } from "../types/config";

export type InternalModuleId = ModuleName | "favoritesSheet" | "desktopDock" | "contextMenuFix";

export interface ManagedModuleLifecycle {
  readonly id: InternalModuleId;
  mount(): void;
  unmount(): void;
}

type ModuleFactory = () => ManagedModuleLifecycle;

const mounted = new Map<InternalModuleId, ManagedModuleLifecycle>();
const factories = new Map<InternalModuleId, ModuleFactory>();

export function registerModule(name: InternalModuleId, factory: ModuleFactory): void {
  factories.set(name, factory);
}

export function getMountedModule<T extends ManagedModuleLifecycle = ManagedModuleLifecycle>(
  name: InternalModuleId,
): T | undefined {
  return mounted.get(name) as T | undefined;
}

export function isMounted(name: InternalModuleId): boolean {
  return mounted.has(name);
}

/** Mount one module; never throws into the host page and rolls back partial DOM on failure. */
export function mountModule(name: InternalModuleId): void {
  if (mounted.has(name)) return;
  const factory = factories.get(name);
  if (!factory) return;
  let instance: ManagedModuleLifecycle | undefined;
  try {
    instance = factory();
    instance.mount();
    mounted.set(name, instance);
  } catch (err) {
    try {
      instance?.unmount();
    } catch {
      /* ignore rollback error */
    }
    console.error(`[ol-pwa] module "${name}" failed to mount`, err);
  }
}

export function unmountModule(name: InternalModuleId): void {
  const instance = mounted.get(name);
  if (!instance) return;
  try {
    instance.unmount();
  } catch (err) {
    console.error(`[ol-pwa] module "${name}" failed to unmount`, err);
  } finally {
    mounted.delete(name);
  }
}

export function unmountAllModules(): void {
  for (const name of Array.from(mounted.keys()).reverse()) {
    unmountModule(name);
  }
  factories.clear();
}

export function listMountedModules(): InternalModuleId[] {
  return Array.from(mounted.keys());
}
