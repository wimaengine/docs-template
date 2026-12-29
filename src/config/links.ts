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
import { addLink, addLinks, addMarkdownLinks, getLink, getMarkdownLink } from "./link-map.ts";
import { getReflectionMemberAnchor } from "../utils/typedoc.ts";

export { addLink, addLinks, addMarkdownLinks, getLink, getMarkdownLink };

function getContentAliases(filePath: string, version: string): string[] {
  const absolutePath = path.isAbsolute(filePath) ? filePath : path.resolve(projectRootDir, filePath);
  let projectRelativePath = path.relative(projectRootDir, absolutePath).split(path.sep).join("/");
  const projectRelative = projectRelativePath &&
    projectRelativePath !== ".." &&
    !projectRelativePath.startsWith("../") &&
    !path.isAbsolute(projectRelativePath);

  if (projectRelative) {
    if (projectRelativePath.startsWith(`${version}/`)) {
      projectRelativePath = projectRelativePath.slice(version.length + 1);
    }
    return [projectRelativePath];
  }
  return [absolutePath];
}

function getUnversionedRoute(route: string, version: string): string {
  const versionRoot = getSiteVersionRoute(version);
  if (route === versionRoot) return "/";
  return route.startsWith(`${versionRoot}/`) ? route.slice(versionRoot.length) : route;
}

function addContentLink(links: Array<[string, string]>, entry: ContentLinkEntry, route: string): void {
  if (!entry.filePath) return;
  const { version } = splitVersionedId(entry.id);
  const unversionedRoute = getUnversionedRoute(route, version);
  for (const alias of getContentAliases(entry.filePath, version)) {
    links.push([alias, unversionedRoute]);
  }
}

export function addIntroLinks(entries: ContentLinkEntry[]): void {
  const links: Array<[string, string]> = [];

  for (const entry of entries) {
    const { version } = splitVersionedId(entry.id);
    addContentLink(links, entry, getSiteVersionRoute(version));
  }

  addMarkdownLinks(links);
}

export function addGuideLinks(entries: ContentLinkEntry[]): void {
  const links: Array<[string, string]> = [];

  for (const entry of entries) {
    const route = getGuideEntryRoute(entry);
    addContentLink(links, entry, route);
  }

  addMarkdownLinks(links);
}

export function addExampleLinks(entries: ContentLinkEntry[]): void {
  const links: Array<[string, string]> = [];

  for (const entry of entries) {
    const route = getExampleEntryRoute(entry);
    addContentLink(links, entry, route);
  }

  addMarkdownLinks(links);
}

export function addApiPackageLinks(entries: ContentLinkEntry[]): void {
  const links: Array<[string, string]> = [];

  for (const entry of entries) {
    const route = getApiPackageRoute(entry);
    addContentLink(links, entry, route);
  }

  addMarkdownLinks(links);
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
