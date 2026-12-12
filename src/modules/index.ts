import type { ModuleLifecycle, ModuleName } from "../types/config";

type ModuleFactory = () => ModuleLifecycle;

const mounted = new Map<ModuleName, ModuleLifecycle>();
const factories = new Map<ModuleName, ModuleFactory>();

export function registerModule(name: ModuleName, factory: ModuleFactory): void {
  factories.set(name, factory);
}

export function getMountedModule<T extends ModuleLifecycle = ModuleLifecycle>(name: ModuleName): T | undefined {
  return mounted.get(name) as T | undefined;
}

export function isMounted(name: ModuleName): boolean {
  return mounted.has(name);
}

/** Mount one module; never throws into the host page and rolls back partial DOM on failure. */
export function mountModule(name: ModuleName): void {
  if (mounted.has(name)) return;
  const factory = factories.get(name);
  if (!factory) return;
  let instance: ModuleLifecycle | undefined;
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

export function unmountModule(name: ModuleName): void {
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

export function listMountedModules(): ModuleName[] {
  return Array.from(mounted.keys());
}
