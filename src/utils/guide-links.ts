import path from "node:path";
import { fileURLToPath } from "node:url";
import { getApiRoutePath, getExamplesRoutePath, getGuideRoutePath, getSiteVersionRoute, getSiteVersions } from "../config/site.ts";
import { getMarkdownLink } from "../config/link-map.ts";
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

function getSourceVersion(sourceFilePath: string): string | undefined {
  const segments = sourceFilePath.split(path.sep);
  const versions = getSiteVersions();
  const version = versions.find((candidate) => candidate !== "dev" && segments.includes(candidate));
  if (version) return version;

  const relativePath = path.relative(projectRootDir, sourceFilePath);
  return versions.includes("dev") &&
    relativePath !== "" &&
    !relativePath.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relativePath)
    ? "dev"
    : undefined;
}

function addSourceVersion(route: string, sourceFilePath: string): string {
  const version = getSourceVersion(sourceFilePath);
  if (!version) return route;

  const { hash, pathname, query } = splitLink(route);
  if (!pathname || pathname.startsWith("//")) return route;
  return appendLinkSuffix(getSiteVersionRoute(version, pathname), query, hash);
}

function resolveScopedSiteLink(value: string, sourceFilePath: string): string {
  if (!value.startsWith("/") || value.startsWith("//")) return resolveSiteLink(value);
  const version = getSourceVersion(sourceFilePath);
  if (!version) return resolveSiteLink(value);

  const { hash, pathname, query } = splitLink(value);
  if (pathname === "/") {
    return appendLinkSuffix(getSiteVersionRoute(version), query, hash);
  }

  const siteRoots = [getGuideRoutePath(), getExamplesRoutePath(), getApiRoutePath()];
  if (siteRoots.some((root) => pathname === root || pathname.startsWith(`${root}/`))) {
    return appendLinkSuffix(getSiteVersionRoute(version, pathname), query, hash);
  }
  return resolveSiteLink(value);
}

function resolveProjectLink(value: string, sourcePath: string | URL | undefined): string {
  if (!sourcePath || value === "" || value.startsWith("#")) {
    return resolveSiteLink(value);
  }

  const { hash, pathname, query } = splitLink(value);
  if (!pathname || pathname.startsWith("/")) {
    return resolveScopedSiteLink(value, resolveSourcePath(sourcePath));
  }

  const sourceFilePath = resolveSourcePath(sourcePath);
  const targetFilePath = path.resolve(path.dirname(sourceFilePath), decodeURIComponent(pathname));
  const targetPath = getProjectRelativePath(targetFilePath);
  const route = getMarkdownLink(targetFilePath) ?? (targetPath ? getMarkdownLink(targetPath) : undefined);

  if (route) {
    return appendLinkSuffix(addSourceVersion(route, sourceFilePath), query, hash);
  }

  return resolveSiteLink(value);
}

export function resolveGuideLink(value: string, sourcePath?: string | URL): string {
  return resolveProjectLink(value, sourcePath);
}
