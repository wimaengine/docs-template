import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { projectRootDir } from "./project.ts";
import { mdnTypeLinks } from "../utils/mdn.ts";

type LinkMap = Record<string, string | null>;
interface LinkMaps {
  markdown: LinkMap;
  api: LinkMap;
}
export type LinkEntry = [alias: string, route: string | null];

const linkMapPath = path.join(projectRootDir, ".astro", "link-map.json");
const markdownContextPath = path.join(projectRootDir, ".astro", "markdown-context.json");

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
  writeMarkdownContext({});
}

export interface MarkdownSourceContext {
  version: string;
  alias: string;
}

type MarkdownContext = Record<string, MarkdownSourceContext>;
let markdownContextCache: MarkdownContext | undefined;
let markdownContextMtime = -1;

function writeMarkdownContext(context: MarkdownContext): void {
  mkdirSync(path.dirname(markdownContextPath), { recursive: true });
  const temporaryPath = `${markdownContextPath}.${process.pid}.tmp`;
  writeFileSync(temporaryPath, `${JSON.stringify(context, null, 2)}\n`, "utf8");
  renameSync(temporaryPath, markdownContextPath);
  markdownContextCache = context;
  markdownContextMtime = statSync(markdownContextPath).mtimeMs;
}

function readMarkdownContext(): MarkdownContext {
  try {
    const modified = statSync(markdownContextPath).mtimeMs;
    if (markdownContextCache && modified === markdownContextMtime) return markdownContextCache;
    markdownContextCache = JSON.parse(readFileSync(markdownContextPath, "utf8")) as MarkdownContext;
    markdownContextMtime = modified;
    return markdownContextCache;
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      markdownContextCache = {};
      markdownContextMtime = -1;
      return markdownContextCache;
    }
    throw error;
  }
}

export function addMarkdownSourceContexts(entries: Array<[filePath: string, context: MarkdownSourceContext]>): void {
  const context = readMarkdownContext();
  for (const [filePath, sourceContext] of entries) {
    context[path.resolve(filePath)] = sourceContext;
  }
  writeMarkdownContext(context);
}

export function getMarkdownSourceContext(sourcePath: string | URL | undefined): MarkdownSourceContext | undefined {
  if (!sourcePath) return undefined;
  const filePath = sourcePath instanceof URL ? fileURLToPath(sourcePath) : sourcePath;
  const context = readMarkdownContext();
  return context[path.resolve(filePath)];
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

  return alias === "." ? "" : alias;
}

function addEntries(target: LinkMap, entries: LinkEntry[], normalize = normalizeAlias): void {
  for (const [alias, route] of entries) {
    const key = normalize(alias);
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
