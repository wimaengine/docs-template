import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { projectRootDir } from "./project.ts";
import { versionSnapshotTempPrefix } from "./version-snapshots.ts";
import { mdnTypeLinks } from "../utils/mdn.ts";

type LinkMap = Record<string, string | null>;
interface LinkMaps {
  markdown: LinkMap;
  api: LinkMap;
}
export type LinkEntry = [alias: string, route: string | null];

const linkMapPath = path.join(projectRootDir, ".astro", "link-map.json");

function createLinkMap(): LinkMap {
  return { __proto__: null } as LinkMap;
}

function createLinks(): LinkMaps {
  return { markdown: createLinkMap(), api: createLinkMap() };
}

function readLinks(): LinkMaps {
  try {
    const links = JSON.parse(readFileSync(linkMapPath, "utf8")) as LinkMaps;
    return {
      markdown: Object.assign(createLinkMap(), links.markdown),
      api: Object.assign(createLinkMap(), links.api)
    };
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      return createLinks();
    }

    throw error;
  }
}

function writeLinks(links: LinkMaps): void {
  mkdirSync(path.dirname(linkMapPath), { recursive: true });
  const temporaryPath = `${linkMapPath}.${process.pid}.tmp`;
  writeFileSync(temporaryPath, `${JSON.stringify(links, null, 2)}\n`, "utf8");
  renameSync(temporaryPath, linkMapPath);
}

export function clearLinks(): void {
  writeLinks(createLinks());
}

function normalizeSlashes(value: string): string {
  return value.replace(/\\/g, "/");
}

function getProjectRelativePath(value: string): string {
  if (!path.isAbsolute(value)) {
    return value;
  }

  const relative = path.relative(projectRootDir, value);
  if (relative === "" || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    return value;
  }

  return relative;
}

function normalizeAlias(value: string): string {
  let alias = normalizeSlashes(value.trim());
  if (!alias) {
    return "";
  }

  alias = normalizeSlashes(getProjectRelativePath(path.normalize(alias)));
  alias = alias
    .replace(/^\.\/+/, "")
    .replace(/^\/+/, "")
    .replace(/\/+/g, "/")
    .replace(/\/+$/, "");

  const segments = alias.split("/");
  const snapshotRootIndex = segments.findIndex((segment) => segment.startsWith(versionSnapshotTempPrefix) && segment.length > versionSnapshotTempPrefix.length);
  const snapshotVersion = segments[snapshotRootIndex + 1] ?? "";
  if (snapshotRootIndex >= 0 && (snapshotVersion === "dev" || /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(snapshotVersion))) {
    alias = segments.slice(snapshotRootIndex + 2).join("/");
  }

  return alias === "." ? "" : alias;
}

function addEntries(target: LinkMap, entries: LinkEntry[]): void {
  for (const [alias, route] of entries) {
    const key = normalizeAlias(alias);
    if (!key) continue;

    if (!Object.prototype.hasOwnProperty.call(target, key)) {
      target[key] = route;
      continue;
    }

    const previous = target[key];
    if (previous !== route && previous !== null) target[key] = null;
  }
}

export function addLinks(entries: LinkEntry[] = []): void {
  const links = readLinks();
  addEntries(links.api, entries);
  writeLinks(links);
}

export function addMarkdownLinks(entries: LinkEntry[] = []): void {
  const links = readLinks();
  addEntries(links.markdown, entries);
  writeLinks(links);
}

export function addLink(alias: string, route: string): void {
  addLinks([[alias, route]]);
}

function getRegisteredLink(alias: string, links: LinkMap): string | undefined {
  const key = normalizeAlias(alias);
  if (!key || !Object.prototype.hasOwnProperty.call(links, key)) {
    return undefined;
  }

  const route = links[key];
  return route === null ? undefined : route;
}

export function getLink(alias: string): string | undefined {
  const links = readLinks();
  const route = getRegisteredLink(alias, links.api);
  return route ?? mdnTypeLinks[alias];
}

export function getMarkdownLink(alias: string): string | undefined {
  return getRegisteredLink(alias, readLinks().markdown);
}
