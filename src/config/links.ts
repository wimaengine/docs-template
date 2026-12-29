import path from "node:path";
import {
  getApiEntryRoute,
  getApiPackageRoute,
  getExampleEntryRoute,
  getGuideEntryRoute,
  getSiteVersions,
  getSiteVersionRoute,
  splitVersionedId
} from "./site.ts";
import { projectRootDir } from "./project.ts";
import type { JSONOutput } from "typedoc";
import type { ContentLinkEntry } from "../types.ts";
import { addLink, addLinks, getLink } from "./link-map.ts";
import { getReflectionMemberAnchor } from "../utils/typedoc.ts";

export { addLink, addLinks, getLink };

function getContentAlias(filePath: string): string {
  return path.isAbsolute(filePath) ? filePath : path.resolve(projectRootDir, filePath);
}

export function addIntroLinks(entries: ContentLinkEntry[]): void {
  const links: Array<[string, string]> = [];

  for (const entry of entries) {
    const { version } = splitVersionedId(entry.id);
    links.push([getContentAlias(entry.filePath!), getSiteVersionRoute(version)]);
  }

  addLinks(links);
}

export function addGuideLinks(entries: ContentLinkEntry[]): void {
  const links: Array<[string, string]> = [];

  for (const entry of entries) {
    const route = getGuideEntryRoute(entry);
    links.push([getContentAlias(entry.filePath!), route]);
  }

  addLinks(links);
}

export function addExampleLinks(entries: ContentLinkEntry[]): void {
  const links: Array<[string, string]> = [];

  for (const entry of entries) {
    const route = getExampleEntryRoute(entry);
    links.push([getContentAlias(entry.filePath!), route]);
  }

  addLinks(links);
}

export function addApiPackageLinks(entries: ContentLinkEntry[]): void {
  const links: Array<[string, string]> = [];

  for (const entry of entries) {
    if (!entry.filePath) {
      continue;
    }

    const route = getApiPackageRoute(entry);
    links.push([getContentAlias(entry.filePath), route]);
  }

  addLinks(links);
}

function getReflectionChildren(reflection: JSONOutput.SomeReflection): JSONOutput.SomeReflection[] {
  if (!("children" in reflection)) {
    return [];
  }

  return reflection.children ?? [];
}

function getReflectionName(reflection: JSONOutput.SomeReflection): string {
  return reflection.name.trim();
}

function addReflectionLinks(
  links: Array<[string, string]>,
  reflection: JSONOutput.SomeReflection | undefined,
  route: string,
  parentNames: string[] = [],
  seenIds: Set<number> = new Set(),
  anchor?: string,
  separator = "#"
): void {
  if (!reflection) {
    return;
  }

  const hasId = Number.isFinite(reflection.id);
  if (hasId) {
    if (seenIds.has(reflection.id)) {
      return;
    }

    seenIds.add(reflection.id);
  }

  const name = getReflectionName(reflection);
  const targetRoute = anchor ? `${route}#${anchor}` : route;

  if (name && parentNames.length === 0) {
    links.push([name, targetRoute]);
  }

  if (name) {
    for (const parentName of parentNames) {
      links.push([`${parentName}${separator}${name}`, targetRoute]);
    }
  }

  const childParentNames = parentNames.length > 0 ? parentNames : name ? [name] : [];

  for (const child of getReflectionChildren(reflection)) {
    const childAnchor = anchor ?? getReflectionMemberAnchor(child);
    const childSeparator = child.flags?.isStatic ? "." : "#";
    addReflectionLinks(links, child, route, childParentNames, seenIds, childAnchor, childSeparator);
  }
}

export function addApiLinks(entries: Array<{ id: string; data: JSONOutput.SomeReflection }>): void {
  const linksByVersion = new Map<string, Map<string, string | null>>();

  for (const entry of entries) {
    const { version } = splitVersionedId(entry.id);
    let versionLinks = linksByVersion.get(version);
    if (!versionLinks) {
      versionLinks = new Map();
      linksByVersion.set(version, versionLinks);
    }

    const reflectionLinks: Array<[string, string]> = [];
    addReflectionLinks(reflectionLinks, entry.data, getApiEntryRoute(entry));
    for (const [alias, route] of reflectionLinks) {
      if (!versionLinks.has(alias)) {
        versionLinks.set(alias, route);
      } else if (versionLinks.get(alias) !== route) {
        versionLinks.set(alias, null);
      }
    }
  }

  const latestLinks = new Map<string, string | null>();
  for (const version of [...getSiteVersions()].reverse()) {
    for (const [alias, route] of linksByVersion.get(version) ?? []) {
      if (!latestLinks.has(alias)) latestLinks.set(alias, route);
    }
  }

  addLinks([...latestLinks]);
}

function splitLink(value: string): { hash: string; pathname: string; query: string } {
  const hashIndex = value.indexOf("#");
  const withoutHash = hashIndex === -1 ? value : value.slice(0, hashIndex);
  const hash = hashIndex === -1 ? "" : value.slice(hashIndex);
  const queryIndex = withoutHash.indexOf("?");

  return {
    hash,
    pathname: queryIndex === -1 ? withoutHash : withoutHash.slice(0, queryIndex),
    query: queryIndex === -1 ? "" : withoutHash.slice(queryIndex)
  };
}

function isExternalLink(value: string): boolean {
  return /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(value);
}

function appendLinkSuffix(route: string, query: string, hash: string): string {
  const hashIndex = route.indexOf("#");
  const routePath = hashIndex === -1 ? route : route.slice(0, hashIndex);
  const routeHash = hashIndex === -1 ? "" : route.slice(hashIndex);

  return `${routePath}${query}${hash || routeHash}`;
}

export function resolveSiteLink(value: string): string {
  if (value === "" || isExternalLink(value) || value.startsWith("#")) {
    return value;
  }

  const { hash, pathname, query } = splitLink(value);
  if (!pathname) {
    return value;
  }

  const route = getLink(pathname) ?? pathname;

  return appendLinkSuffix(route, query, hash);
}
