import path from "node:path";
import { fileURLToPath } from "node:url";
import { getApiRoutePath, getExamplesRoutePath, getGuideContentDir, getGuideRoutePath, getIntroContentPath, getSiteVersionRoute, getSiteVersions } from "../config/site.ts";
import { getLink } from "../config/link-map.ts";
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

function isInsideDirectory(directory: string, value: string): boolean {
  const relative = path.relative(directory, value);
  return relative !== "" && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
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
  return getSiteVersions().find((version) => segments.includes(version));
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

function getGuideRouteTargetPath(pathname: string, sourceFilePath: string): string {
  const guideDirectory = path.resolve(getGuideContentDir());
  const directTargetPath = path.resolve(path.dirname(sourceFilePath), decodeURIComponent(pathname));

  if (isInsideDirectory(guideDirectory, directTargetPath)) {
    return directTargetPath;
  }

  const routePrefix = getGuideRoutePath().replace(/^\/+|\/+$/g, "");
  const normalizedPathname = decodeURIComponent(pathname)
    .replace(/\\/g, "/")
    .replace(/^\.\/+/, "");

  if (
    routePrefix &&
    (normalizedPathname === routePrefix || normalizedPathname.startsWith(`${routePrefix}/`))
  ) {
    const relativePath = normalizedPathname.slice(routePrefix.length).replace(/^\/+/, "");
    return path.resolve(guideDirectory, relativePath);
  }

  return directTargetPath;
}

function getIntroTargetRoute(targetFilePath: string): string | undefined {
  const targetPath = getProjectRelativePath(targetFilePath);
  return targetPath ? getLink(targetPath) : undefined;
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
  const route = getLink(targetFilePath) ?? (targetPath ? getLink(targetPath) : undefined);

  return route ? appendLinkSuffix(route, query, hash) : resolveSiteLink(value);
}

function resolveIntroLink(value: string, sourcePath: string | URL | undefined): string {
  if (!sourcePath || value === "" || value.startsWith("#")) {
    return resolveSiteLink(value);
  }

  const { hash, pathname, query } = splitLink(value);
  if (!pathname || pathname.startsWith("/")) {
    return resolveScopedSiteLink(value, resolveSourcePath(sourcePath));
  }

  const sourceFilePath = resolveSourcePath(sourcePath);
  const introFilePath = path.resolve(getIntroContentPath());

  if (sourceFilePath !== introFilePath) {
    return resolveProjectLink(value, sourcePath);
  }

  const targetFilePath = getGuideRouteTargetPath(pathname, sourceFilePath);
  const route = getIntroTargetRoute(targetFilePath) ?? getLink(targetFilePath);

  return route ? appendLinkSuffix(route, query, hash) : resolveProjectLink(value, sourcePath);
}

export function resolveGuideLink(value: string, sourcePath?: string | URL): string {
  if (!sourcePath || value === "" || value.startsWith("#")) {
    return resolveSiteLink(value);
  }

  const { hash, pathname, query } = splitLink(value);
  if (!pathname || pathname.startsWith("/")) {
    return resolveScopedSiteLink(value, resolveSourcePath(sourcePath));
  }

  const guideDirectory = path.resolve(getGuideContentDir());
  const sourceFilePath = resolveSourcePath(sourcePath);
  const targetFilePath = path.resolve(path.dirname(sourceFilePath), decodeURIComponent(pathname));

  if (!isInsideDirectory(guideDirectory, sourceFilePath) || !isInsideDirectory(guideDirectory, targetFilePath)) {
    return resolveIntroLink(value, sourcePath);
  }

  const targetPath = getProjectRelativePath(targetFilePath);
  const exactRoute = getLink(targetFilePath) ?? (targetPath ? getLink(targetPath) : undefined);

  if (exactRoute) {
    return appendLinkSuffix(exactRoute, query, hash);
  }

  return resolveSiteLink(value);
}
