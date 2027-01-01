import path from "node:path";
import { fileURLToPath } from "node:url";
import { getApiRoutePath, getExamplesRoutePath, getGuideRoutePath, getSiteVersionRoute } from "../config/site.ts";
import { getMarkdownLink, getMarkdownSourceContext } from "../config/link-map.ts";
import { projectRootDir } from "../config/project.ts";
import { resolveSiteLink } from "../config/links.ts";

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

function appendLinkSuffix(route: string, query: string, hash: string): string {
  const hashIndex = route.indexOf("#");
  const routePath = hashIndex === -1 ? route : route.slice(0, hashIndex);
  const routeHash = hashIndex === -1 ? "" : route.slice(hashIndex);

  return `${routePath}${query}${hash || routeHash}`;
}

function resolveSourcePath(sourcePath: string | URL): string {
  if (sourcePath instanceof URL) {
    return fileURLToPath(sourcePath);
  }

  return path.isAbsolute(sourcePath)
    ? path.normalize(sourcePath)
    : path.resolve(projectRootDir, sourcePath);
}

function getProjectRelativePath(filePath: string): string | undefined {
  const relativePath = path.relative(projectRootDir, filePath);

  if (
    relativePath === "" ||
    relativePath.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relativePath)
  ) {
    return undefined;
  }

  return relativePath.split(path.sep).join("/");
}

function addSourceVersion(route: string, version: string | undefined): string {
  if (!version) return route;

  const { hash, pathname, query } = splitLink(route);
  if (!pathname || pathname.startsWith("//")) return route;
  const examplesRoot = getExamplesRoutePath();
  if (pathname === examplesRoot || pathname.startsWith(`${examplesRoot}/`)) {
    return route;
  }
  return appendLinkSuffix(getSiteVersionRoute(version, pathname), query, hash);
}

function resolveScopedSiteLink(value: string, version: string | undefined): string {
  if (!value.startsWith("/") || value.startsWith("//")) return resolveSiteLink(value);
  if (!version) return resolveSiteLink(value);

  const { hash, pathname, query } = splitLink(value);
  if (pathname === "/") {
    return appendLinkSuffix(getSiteVersionRoute(version), query, hash);
  }

  const siteRoots = [getGuideRoutePath(), getApiRoutePath()];
  if (siteRoots.some((root) => pathname === root || pathname.startsWith(`${root}/`))) {
    return appendLinkSuffix(getSiteVersionRoute(version, pathname), query, hash);
  }
  return resolveSiteLink(value);
}

function resolveProjectLink(value: string, sourcePath: string | URL | undefined): string {
  if (!sourcePath || value === "" || value.startsWith("#")) {
    return resolveSiteLink(value);
  }

  const sourceContext = getMarkdownSourceContext(sourcePath);
  const { hash, pathname, query } = splitLink(value);
  if (!pathname || pathname.startsWith("/")) {
    return resolveScopedSiteLink(value, sourceContext?.version);
  }

  const targetAlias = sourceContext
    ? path.posix.normalize(path.posix.join(path.posix.dirname(sourceContext.alias), decodeURIComponent(pathname)))
    : getProjectRelativePath(path.resolve(path.dirname(resolveSourcePath(sourcePath)), decodeURIComponent(pathname)));
  const route = targetAlias ? getMarkdownLink(targetAlias) : undefined;

  if (route) {
    return appendLinkSuffix(addSourceVersion(route, sourceContext?.version), query, hash);
  }

  return resolveSiteLink(value);
}

export function resolveGuideLink(value: string, sourcePath?: string | URL): string {
  return resolveProjectLink(value, sourcePath);
}
