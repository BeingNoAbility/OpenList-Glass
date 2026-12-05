import { svgIcon } from "./dom-root";

/** Stroke path data for the inline icon set — zero external icon dependencies. */
const PATHS = {
  home: "M3 10.5 12 3l9 7.5M5.5 9.5V20h13V9.5",
  back: "M15 5l-7 7 7 7",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4.2-4.2",
  media: "M4 5.5h16v13H4zM10 9.5l5 2.5-5 2.5z",
  palette:
    "M12 3a9 9 0 0 0 0 18h1.5a1.8 1.8 0 0 0 0-3.6h-.9a1.6 1.6 0 0 1 0-3.2H15a6 6 0 0 0 0-12zM7.5 9.5h.01M10.5 6.5h.01M15 6.8h.01",
  install: "M12 3v10m0 0 3.5-3.5M12 13 8.5 9.5M4.5 16v3a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3",
  sidebar: "M4 5.5h16v13H4zM10 5.5v13",
  refresh: "M20 12a8 8 0 1 1-2.6-5.9M20 4.5V10h-5.5",
  sun: "M12 6.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4",
  moon: "M20 13.5A8 8 0 1 1 10.5 4a6.5 6.5 0 0 0 9.5 9.5z",
  keyboard:
    "M3.5 6.5h17v11h-17zM7 10h.01M10 10h.01M13 10h.01M16 10h.01M7.5 13.5h9",
  close: "M6 6l12 12M18 6L6 18",
  folder: "M3.5 6.5h5l2 2.5h10v9h-17z",
  check: "M5 12.5l4.5 4.5L19 7",
  more: "M6 12h.01M12 12h.01M18 12h.01",
  tools:
    "M14.5 6.5a3.5 3.5 0 1 0 4.6 4.6L21 13l-8 8-2-2 1.9-1.9a3.5 3.5 0 0 1-4.6-4.6L6.5 14l-2-2 8-8z",
  chevronRight: "M9.5 5.5l6 6.5-6 6.5",
  chevronDown: "M5.5 9.5l6.5 6 6.5-6",
  clock: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 7.5V12l3 2",
  density: "M4 6.5h16M4 12h16M4 17.5h16",
  reset: "M4 12a8 8 0 1 0 2.6-5.9M4 4.5V10h5.5",
  phone: "M8 3.5h8v17H8zM11 17.5h2",
  share: "M12 15V4m0 0L8.5 7.5M12 4l3.5 3.5M5 13v5.5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V13",
  arrowUp: "M12 20V5m0 0-6 6m6-6 6 6",
  desktop: "M3.5 5.5h17v10h-17zM9 20h6M12 15.5V20",
  star: "M12 3.5l2.7 5.5 6 .9-4.3 4.2 1 6-5.4-2.8-5.4 2.8 1-6-4.3-4.2 6-.9z",
  chevronLeft: "M14.5 5.5l-6 6.5 6 6.5",
  externalLink: "M14 4.5h5.5V10M19.5 4.5 11 13M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10",
  zoomIn: "M11 4.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM20 20l-4-4M11 8v6M8 11h6",
} as const;

export type IconName = keyof typeof PATHS;

export function icon(name: IconName): SVGSVGElement {
  return svgIcon(PATHS[name]);
}
