/**
 * Ambient declarations for the runtime globals that OpenList-Frontend installs.
 * Verified against OpenList-Frontend v4.2.10 (`src/utils/plugin_engine.ts`, `src/utils/bus.ts`).
 */

export interface OpenListRuntimeConfig {
  cdn?: string;
  base_path?: string;
  api?: string;
  main_color?: string;
}

/** Raw `Obj` record returned by `/api/fs/list` and friends. */
export interface OpenListObj {
  name: string;
  size: number;
  is_dir: boolean;
  created: string;
  modified: string;
  sign: string;
  thumb: string;
  type: number;
}

export interface OpenListSearchNode {
  parent: string;
  name: string;
  is_dir: boolean;
  size: number;
  path: string;
  type: number;
}

export interface OpenListFsListResult {
  content: OpenListObj[] | null;
  total: number;
  readme: string;
  header: string;
  write: boolean;
  write_content_bypass: boolean;
  provider: string;
  direct_upload_tools: unknown[];
}

export type OpenListToolName =
  | "search"
  | "local_settings"
  | "upload"
  | "mkdir"
  | "new_file"
  | "refresh"
  | string;

export interface OpenListPluginFs {
  list(path: string, password?: string, page?: number, per_page?: number): Promise<OpenListFsListResult>;
  get?(path: string, password?: string): Promise<unknown>;
  dirs?(path: string, password?: string): Promise<OpenListObj[]>;
  search?(keywords: string, parent?: string, page?: number, per_page?: number): Promise<unknown>;
}

export interface OpenListPluginNotify {
  info(msg: string): void;
  success(msg: string): void;
  warning?(msg: string): void;
  error(msg: string): void;
}

export interface OpenListPluginBus {
  on(event: "pathname", cb: (pathname: string) => void): void;
  off?(event: "pathname", cb: (pathname: string) => void): void;
  emit(event: "to", path: string): void;
  emit(event: "tool", tool: OpenListToolName): void;
  emit(event: string, payload?: unknown): void;
}

export interface OpenListPluginApi {
  version?: string;
  bus: OpenListPluginBus;
  fs: OpenListPluginFs;
  notify: OpenListPluginNotify;
}

declare global {
  interface Window {
    OPENLIST_CONFIG?: OpenListRuntimeConfig;
    OPENLIST_PWA_CONFIG?: import("./config").OpenListPwaConfig;
    OpenListPlugin?: OpenListPluginApi;
    OpenListPWA?: { readonly version: string; destroy(): void };
    __OPENLIST_PWA_LOADED__?: boolean;
    __OL_PWA_DEFERRED_PROMPT__?: Event | null;
    __OL_PWA_CLEAR_BP__?: () => void;
    __dynamic_base__?: string;
  }
}

export {};
