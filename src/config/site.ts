import path from "node:path";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { projectRootDir, rootPackageName } from "./project.ts";
import type { JSONOutput } from "typedoc";
import { getReflectionCategory, getReflectionKindSlug } from "../utils/typedoc.ts";

export interface WebsiteConfigOptions {
  minimumVersion?: string;
  seo?: WebsiteSeoOptions;
  guideRoute?: string;
  examplesRoute?: string;
  apiRoute?: string;
  sourceBranch?: string;
  theme?: WebsiteThemeOptions;
  apiEntryRoute?: ApiEntryRouteResolver;
  guideContentDir?: string;
  examplesContentDir?: string;
  apiSourceDir?: string;
  introContentPath?: string;
}

export interface WebsiteSeoImageOptions {
  src: string;
  alt?: string;
}

export interface WebsiteThemeLogoOptions {
  src: string;
  alt: string;
}

export interface WebsiteSeoOptions {
  siteName?: string;
  siteDescription?: string;
  locale?: string;
  twitterHandle?: string;
  socialImage?: WebsiteSeoImageOptions;
  manifest?: string;
}

export interface WebsiteThemeColors {
  background: `#${string}`;
  panel: `#${string}`;
  surface: `#${string}`;
  surfaceRaised: `#${string}`;
  text: `#${string}`;
  muted: `#${string}`;
  border: `#${string}`;
  borderStrong: `#${string}`;
  accent: `#${string}`;
  accentSecondary: `#${string}`;
  codeBackground: `#${string}`;
  codeText: `#${string}`;
}

export interface WebsiteThemeSchemeOptions {
  logo?: WebsiteThemeLogoOptions;
  favicon?: string;
  appleTouchIcon?: string;
  maskIcon?: string;
  maskIconColor?: string;
  colors?: Partial<WebsiteThemeColors>;
}

export interface WebsiteThemeOptions {
  default?: string;
  schemes?: Record<string, WebsiteThemeSchemeOptions>;
}

export interface WebsiteThemeScheme {
  logo?: WebsiteThemeLogoOptions;
  favicon?: string;
  appleTouchIcon?: string;
  maskIcon?: string;
  maskIconColor?: string;
  colors: WebsiteThemeColors;
}

export interface WebsiteTheme {
  default: string;
  schemes: Record<string, WebsiteThemeScheme>;
}

export interface ApiRouteEntry {
  id: string;
  data: JSONOutput.DeclarationReflection;
}

export interface ApiPackageRouteEntry {
  id: string;
  data?: {
    title?: string;
  };
  filePath?: string;
}

export interface ApiEntryRouteContext {
  path: string;
  reflection: JSONOutput.DeclarationReflection;
  category: string | undefined;
}

export type ApiEntryRouteResolver = (
  path: string,
  reflection: JSONOutput.DeclarationReflection,
  category: string | undefined
) => string;

export interface WebsiteConfig {
  minimumVersion?: string;
  seo: {
    siteName: string;
    siteDescription: string;
    locale: string;
    twitterHandle?: string;
    socialImage?: WebsiteSeoImageOptions;
    manifest?: string;
  };
  guideRoute: string;
  examplesRoute: string;
  apiRoute: string;
  sourceBranch: string;
  theme: WebsiteTheme;
  apiEntryRoute: ApiEntryRouteResolver;
  guideContentDir: string;
  examplesContentDir: string;
  apiSourceDir: string;
  introContentPath: string;
}

const websiteConfigRegistryKey = "__WIMA_DOCS_WEBSITE_CONFIG_REGISTRY__";

// Function-valued options cannot cross Astro's JSON config bridge. Keep the
// resolver in the shared process and bridge only the serializable settings.
function getWebsiteConfigRegistry(): Map<string, ApiEntryRouteResolver> | null {
  if (typeof process === "undefined") {
    return null;
  }

  type ProcessWithConfigRegistry = typeof process & {
    [websiteConfigRegistryKey]?: Map<string, ApiEntryRouteResolver>;
  };
  const runtimeProcess = process as ProcessWithConfigRegistry;

  if (!(runtimeProcess[websiteConfigRegistryKey] instanceof Map)) {
    runtimeProcess[websiteConfigRegistryKey] = new Map<string, ApiEntryRouteResolver>();
  }

  return runtimeProcess[websiteConfigRegistryKey] as Map<string, ApiEntryRouteResolver>;
}

function getRegisteredApiEntryRoute(): ApiEntryRouteResolver | undefined {
  return getWebsiteConfigRegistry()?.get(projectRootDir);
}

function setRegisteredApiEntryRoute(routeResolver: ApiEntryRouteResolver): void {
  getWebsiteConfigRegistry()?.set(projectRootDir, routeResolver);
}

const defaultThemeColors: WebsiteThemeColors = Object.freeze({
  background: "#05070a",
  panel: "#0b1118",
  surface: "#101721",
  surfaceRaised: "#151d28",
  text: "#eef2f7",
  muted: "#a8b1bd",
  border: "#243043",
  borderStrong: "#314055",
  accent: "#7dd3fc",
  accentSecondary: "#cbeafe",
  codeBackground: "#090d13",
  codeText: "#f3f4f6"
}) as WebsiteThemeColors;

const defaultWebsiteTheme: WebsiteTheme = Object.freeze({
  default: "default",
  schemes: Object.freeze({
    default: Object.freeze({
      colors: defaultThemeColors
    })
  })
}) as WebsiteTheme;

const themeVariableNames: Record<keyof WebsiteThemeColors, string> = Object.freeze({
  background: "--bg",
  panel: "--panel",
  surface: "--surface-2",
  surfaceRaised: "--surface-3",
  text: "--text",
  muted: "--muted",
  border: "--border",
  borderStrong: "--border-strong",
  accent: "--accent",
  accentSecondary: "--accent-secondary",
  codeBackground: "--code-bg",
  codeText: "--code-text"
});

function defaultApiEntryRoute(_path: string, reflection: JSONOutput.DeclarationReflection): string {
  const kind = getReflectionKindSlug(reflection.kind);
  const name = reflection.name || "entry";
  return `${kind}/${name}`;
}

const defaultWebsiteConfig: Readonly<WebsiteConfig> = Object.freeze({
  minimumVersion: undefined,
  seo: {
    siteName: rootPackageName,
    siteDescription: `${rootPackageName} documentation`,
    locale: "en"
  },
  guideRoute: "/guide",
  examplesRoute: "/examples",
  apiRoute: "/api",
  sourceBranch: "main",
  theme: defaultWebsiteTheme,
  apiEntryRoute: defaultApiEntryRoute,
  guideContentDir: "content/guide",
  examplesContentDir: "examples",
  apiSourceDir: "src",
  introContentPath: "README.md"
});

const websiteConfigEnvironmentKey = "ASTRO_DOCS_WEBSITE_CONFIG";

function readEnvironmentWebsiteConfig() {
  if (typeof process === "undefined") {
    return null;
  }

  const raw = process.env[websiteConfigEnvironmentKey];

  if (!raw) {
    return null;
  }

  try {
    const payload = JSON.parse(raw) as {
      root: string;
      config: WebsiteConfigOptions;
    };

    if (payload.root !== projectRootDir) {
      return null;
    }

    return resolveWebsiteConfig(payload.config, {
      apiEntryRoute: getRegisteredApiEntryRoute()
    });
  } catch {
    return null;
  }
}

let websiteConfig = readEnvironmentWebsiteConfig() ?? resolveWebsiteConfig();

function normalizeRoutePath(value: string | undefined, fallback: string): string {
  const raw = value?.trim() || fallback;
  const prefixed = raw.startsWith("/") ? raw : `/${raw}`;
  const normalized = prefixed.replace(/\/+$/, "");
  return normalized === "" ? "/" : normalized;
}

function normalizeContentPath(value: string | undefined, fallback: string): string {
  const raw = value?.trim() || fallback;
  return path.isAbsolute(raw) ? path.normalize(raw) : path.resolve(projectRootDir, raw);
}

function normalizeSourceBranch(value: string | undefined, fallback: string): string {
  const raw = value?.trim() || fallback;
  return raw.replace(/^\/+|\/+$/g, "") || fallback;
}

function normalizeOptionalText(value: string | undefined): string | undefined {
  const normalized = value?.trim();
  return normalized || undefined;
}

function normalizeMinimumVersion(value: string | undefined): string | undefined {
  const normalized = value?.trim().replace(/^v/, "");
  if (!normalized) return undefined;
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(normalized)) {
    throw new Error(`minimumVersion must be a semantic version such as "0.3.0"; received "${value}".`);
  }
  return normalized;
}

function compareVersions(left: string, right: string): number {
  const parse = (version: string) => {
    const [, major, minor, patch, prerelease = ""] = version.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/)!;
    return { numbers: [Number(major), Number(minor), Number(patch)], prerelease };
  };
  const a = parse(left);
  const b = parse(right);

  for (let index = 0; index < a.numbers.length; index += 1) {
    const difference = a.numbers[index] - b.numbers[index];
    if (difference !== 0) return difference;
  }

  if (!a.prerelease || !b.prerelease) {
    return a.prerelease ? -1 : b.prerelease ? 1 : 0;
  }

  const aParts = a.prerelease.split(".");
  const bParts = b.prerelease.split(".");
  for (let index = 0; index < Math.max(aParts.length, bParts.length); index += 1) {
    const aPart = aParts[index];
    const bPart = bParts[index];
    if (aPart === undefined) return -1;
    if (bPart === undefined) return 1;
    if (aPart === bPart) continue;
    const aNumeric = /^\d+$/.test(aPart);
    const bNumeric = /^\d+$/.test(bPart);
    if (aNumeric && bNumeric) return Number(aPart) - Number(bPart);
    if (aNumeric !== bNumeric) return aNumeric ? -1 : 1;
    return aPart < bPart ? -1 : 1;
  }
  return 0;
}

function resolveSeo(options: WebsiteSeoOptions = {}): WebsiteConfig["seo"] {
  return {
    siteName: options.siteName?.trim() || defaultWebsiteConfig.seo.siteName,
    siteDescription: options.siteDescription?.trim() || defaultWebsiteConfig.seo.siteDescription,
    locale: options.locale?.trim() || defaultWebsiteConfig.seo.locale,
    twitterHandle: normalizeOptionalText(options.twitterHandle),
    socialImage: options.socialImage
      ? {
          src: options.socialImage.src.trim(),
          alt: normalizeOptionalText(options.socialImage.alt)
        }
      : undefined,
    manifest: normalizeOptionalText(options.manifest)
  };
}

function resolveApiEntryRoute(
  options: WebsiteConfigOptions,
  registeredApiEntryRoute?: ApiEntryRouteResolver
): ApiEntryRouteResolver {
  return options.apiEntryRoute ?? registeredApiEntryRoute ?? defaultWebsiteConfig.apiEntryRoute;
}

function resolveTheme(options: WebsiteThemeOptions = {}): WebsiteTheme {
  const themeOptions = options.theme ?? {};
  const schemeOptions = themeOptions.schemes ?? {};
  const schemeNames = Object.keys(schemeOptions);
  const names = schemeNames.length > 0 ? schemeNames : Object.keys(defaultWebsiteTheme.schemes);
  const schemes: Record<string, WebsiteThemeScheme> = {};

  for (const name of names) {
    const baseScheme = defaultWebsiteTheme.schemes.default;
    const scheme = schemeOptions[name] ?? {};

    schemes[name] = Object.freeze({
      logo: scheme.logo
        ? {
            src: scheme.logo.src.trim(),
            alt: scheme.logo.alt.trim()
          }
        : undefined,
      favicon: normalizeOptionalText(scheme.favicon),
      appleTouchIcon: normalizeOptionalText(scheme.appleTouchIcon),
      maskIcon: normalizeOptionalText(scheme.maskIcon),
      maskIconColor: normalizeOptionalText(scheme.maskIconColor),
      colors: Object.freeze({
        ...baseScheme.colors,
        ...(scheme.colors ?? {})
      }) as WebsiteThemeColors
    }) as WebsiteThemeScheme;
  }

  const requestedDefault = themeOptions.default ?? defaultWebsiteTheme.default;
  const supportsSystemTheme = names.includes("dark") && names.includes("light");
  const defaultScheme = requestedDefault === "auto" && supportsSystemTheme
    ? "auto"
    : schemes[requestedDefault]
      ? requestedDefault
      : names[0] ?? defaultWebsiteTheme.default;

  return Object.freeze({
    default: defaultScheme,
    schemes: Object.freeze(schemes)
  });
}

function resolveWebsiteConfig(
  options: WebsiteConfigOptions = {},
  { apiEntryRoute: registeredApiEntryRoute }: { apiEntryRoute?: ApiEntryRouteResolver } = {}
): WebsiteConfig {
  const config = {
    minimumVersion: normalizeMinimumVersion(options.minimumVersion),
    seo: resolveSeo(options.seo),
    guideRoute: normalizeRoutePath(options.guideRoute, defaultWebsiteConfig.guideRoute),
    examplesRoute: normalizeRoutePath(options.examplesRoute, defaultWebsiteConfig.examplesRoute),
    apiRoute: normalizeRoutePath(options.apiRoute, defaultWebsiteConfig.apiRoute),
    sourceBranch: normalizeSourceBranch(options.sourceBranch, defaultWebsiteConfig.sourceBranch),
    theme: resolveTheme(options),
    apiEntryRoute: resolveApiEntryRoute(options, registeredApiEntryRoute),
    guideContentDir: normalizeContentPath(options.guideContentDir, defaultWebsiteConfig.guideContentDir),
    examplesContentDir: normalizeContentPath(options.examplesContentDir, defaultWebsiteConfig.examplesContentDir),
    apiSourceDir: normalizeContentPath(options.apiSourceDir, defaultWebsiteConfig.apiSourceDir),
    introContentPath: normalizeContentPath(options.introContentPath, defaultWebsiteConfig.introContentPath)
  };

  if (config.guideRoute === "/" || config.examplesRoute === "/" || config.apiRoute === "/") {
    throw new Error("guideRoute, examplesRoute, and apiRoute must not point at the site root");
  }

  if (config.guideRoute === config.examplesRoute || config.guideRoute === config.apiRoute || config.examplesRoute === config.apiRoute) {
    throw new Error("guideRoute, examplesRoute, and apiRoute must be different");
  }

  return Object.freeze(config);
}

function getThemeRule(selector: string, scheme: WebsiteThemeScheme, indent = ""): string {
  const variables = (Object.entries(scheme.colors) as Array<[
    keyof WebsiteThemeColors,
    WebsiteThemeColors[keyof WebsiteThemeColors]
  ]>)
    .map(([colorName, value]) => (
      `${indent}  ${themeVariableNames[colorName]}: ${value};`
    ))
    .join("\n");

  return `${indent}${selector} {\n${variables}\n${indent}}`;
}

function getWebsiteThemeStyles(theme: WebsiteTheme): string {
  const darkScheme = theme.schemes.dark;
  const lightScheme = theme.schemes.light;
  const supportsSystemTheme = theme.default === "auto" &&
    darkScheme !== undefined &&
    lightScheme !== undefined;
  const fallbackSchemeName = supportsSystemTheme ? "dark" : theme.default;
  const schemeStyles = Object.entries(theme.schemes).map(([name, scheme]) => {
    const selector = name === fallbackSchemeName
      ? `:root,\n:root[data-theme="${name}"]`
      : `:root[data-theme="${name}"]`;

    return getThemeRule(selector, scheme);
  });

  if (!supportsSystemTheme) {
    return schemeStyles.join("\n\n");
  }

  schemeStyles.push(
    `@media (prefers-color-scheme: dark) {\n${getThemeRule(':root[data-theme="auto"]', darkScheme, "  ")}\n}`,
    `@media (prefers-color-scheme: light) {\n${getThemeRule(':root[data-theme="auto"]', lightScheme, "  ")}\n}`
  );

  return schemeStyles.join("\n\n");
}

function joinRoutePath(...segments: string[]): string {
  const parts: string[] = [];

  for (const segment of segments) {
    if (segment.trim() === "") {
      continue;
    }

    parts.push(...segment.split("/").filter(Boolean));
  }

  return `/${parts.join("/")}`;
}

function routeToParam(value: string): string {
  return normalizeRoutePath(value, "/").replace(/^\/+/, "");
}

function getWebsiteConfig(): WebsiteConfig {
  // Astro evaluates astro.config.* and src/content.config.* in separate
  // module contexts. Re-read the integration config through the process
  // environment so both contexts observe the same paths.
  websiteConfig = readEnvironmentWebsiteConfig() ?? websiteConfig;
  return websiteConfig;
}

function setWebsiteConfig(options: WebsiteConfigOptions = {}): WebsiteConfig {
  websiteConfig = resolveWebsiteConfig(options);
  setRegisteredApiEntryRoute(websiteConfig.apiEntryRoute);

  if (typeof process !== "undefined") {
    const { apiEntryRoute: _apiEntryRoute, ...serializableConfig } = websiteConfig;
    process.env[websiteConfigEnvironmentKey] = JSON.stringify({
      root: projectRootDir,
      config: serializableConfig
    });
  }

  return websiteConfig;
}

function getGuideRoutePath(...segments: string[]): string {
  return joinRoutePath(getWebsiteConfig().guideRoute, ...segments);
}

function stripGuideOrderPrefix(value: string): string {
  const stripped = value.replace(/^\d+(?:[.)_-]|\s)+/, "");
  return stripped || value;
}

function getGuideEntryRoute(entry: { id: string; slug?: string }): string {
  const { version, id } = splitVersionedId(entry.id);
  const rawSlug = entry.slug ?? id;
  const raw = rawSlug.startsWith(`${version}/`) ? rawSlug.slice(version.length + 1) : rawSlug;
  const cleaned = raw.replace(/\.[^/.]+$/, "");

  if (cleaned === "index") {
    return getSiteVersionRoute(version, getWebsiteConfig().guideRoute);
  }

  const segments = cleaned
    .split("/")
    .filter(Boolean)
    .map(stripGuideOrderPrefix);

  return getSiteVersionRoute(version, getWebsiteConfig().guideRoute, ...segments);
}

function getExamplesRoutePath(...segments: string[]): string {
  return joinRoutePath(getWebsiteConfig().examplesRoute, ...segments);
}

function getExampleEntryRoute(entry: { id: string }): string {
  return joinRoutePath(getWebsiteConfig().examplesRoute, entry.id);
}

function getExampleSampleRoute(entry: { id: string }): string {
  return joinRoutePath(getExampleEntryRoute(entry), "example.html");
}

function getApiRoutePath(...segments: string[]): string {
  return joinRoutePath(getWebsiteConfig().apiRoute, ...segments);
}

function getSiteVersionRoute(version: string, ...segments: string[]): string {
  return joinRoutePath(version, ...segments);
}

function splitVersionedId(id: string): { version: string; id: string } {
  const [version, ...segments] = id.split("/");
  if (version !== "dev" && !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
    throw new Error(`Versioned content entry "${id}" is missing a version prefix.`);
  }
  return { version, id: segments.join("/") };
}

interface GitReference {
  objectId: string;
  peeledId?: string;
}

function getGitDirectory(): string | undefined {
  let gitDirectory = path.join(projectRootDir, ".git");
  if (!existsSync(gitDirectory) || !readdirSync(projectRootDir).includes(".git")) return undefined;

  try {
    if (!existsSync(path.join(gitDirectory, "refs"))) {
      const gitFile = readFileSync(gitDirectory, "utf8");
      const match = gitFile.match(/^gitdir:\s*(.+)$/m);
      if (!match) return undefined;
      gitDirectory = path.resolve(projectRootDir, match[1].trim());
    }
    return gitDirectory;
  } catch {
    return undefined;
  }
}

function readGitReferences(gitDirectory: string): Map<string, GitReference> {
  const references = new Map<string, GitReference>();
  const refsDirectory = path.join(gitDirectory, "refs");

  function collect(directory: string, prefix: string): void {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const name = `${prefix}/${entry.name}`;
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        collect(fullPath, name);
      } else {
        const objectId = readFileSync(fullPath, "utf8").trim().split(/\s+/)[0];
        if (/^[0-9a-f]{40,64}$/i.test(objectId)) references.set(name, { objectId });
      }
    }
  }
  if (existsSync(refsDirectory)) collect(refsDirectory, "refs");

  const packedRefs = path.join(gitDirectory, "packed-refs");
  if (existsSync(packedRefs)) {
    let previousRef: string | undefined;
    for (const line of readFileSync(packedRefs, "utf8").split(/\r?\n/)) {
      const refMatch = line.match(/^([0-9a-f]{40,64}) (refs\/\S+)$/i);
      const peeledMatch = line.match(/^\^([0-9a-f]{40,64})$/i);
      if (refMatch) {
        references.set(refMatch[2], { objectId: refMatch[1] });
        previousRef = refMatch[2];
      } else if (peeledMatch && previousRef) {
        const reference = references.get(previousRef);
        if (reference) references.set(previousRef, { ...reference, peeledId: peeledMatch[1] });
      } else if (line && !line.startsWith("#")) {
        previousRef = undefined;
      }
    }
  }

  return references;
}

function getGitTagNames(): string[] {
  const gitDirectory = getGitDirectory();
  if (!gitDirectory) return [];
  try {
    return [...readGitReferences(gitDirectory).keys()]
      .filter((reference) => reference.startsWith("refs/tags/"))
      .map((reference) => reference.slice("refs/tags/".length));
  } catch {
    return [];
  }
}

function getCommitForObject(gitDirectory: string, initialObjectId: string): string | undefined {
  let objectId = initialObjectId;
  const seen = new Set<string>();
  while (!seen.has(objectId)) {
    seen.add(objectId);
    const objectPath = path.join(gitDirectory, "objects", objectId.slice(0, 2), objectId.slice(2));
    if (!existsSync(objectPath)) return objectId;
    let object: string;
    try {
      object = inflateSync(readFileSync(objectPath)).toString("utf8");
    } catch {
      return objectId;
    }
    const headerEnd = object.indexOf("\0");
    const type = object.slice(0, headerEnd).split(" ")[0];
    if (type === "commit") return objectId;
    if (type !== "tag") return undefined;
    const target = object.slice(headerEnd + 1).match(/^object ([0-9a-f]{40,64})$/m)?.[1];
    if (!target) return undefined;
    objectId = target;
  }

  return undefined;
}

function getCommitForReference(gitDirectory: string, references: Map<string, GitReference>, refName: string): string | undefined {
  const reference = references.get(refName);
  if (!reference) return undefined;
  return reference.peeledId ?? getCommitForObject(gitDirectory, reference.objectId);
}

function getHeadCommit(gitDirectory: string, references: Map<string, GitReference>): string | undefined {
  const head = readFileSync(path.join(gitDirectory, "HEAD"), "utf8").trim();
  if (head.startsWith("ref: ")) {
    return getCommitForReference(gitDirectory, references, head.slice("ref: ".length));
  }
  return /^[0-9a-f]{40,64}$/i.test(head) ? getCommitForObject(gitDirectory, head) : undefined;
}

let devVersionCache: boolean | undefined;

function hasDevelopmentVersion(): boolean {
  if (devVersionCache !== undefined) return devVersionCache;

  const latestTag = siteVersionTagsCache?.at(-1);
  if (!latestTag) {
    devVersionCache = true;
    return true;
  }

  const gitDirectory = getGitDirectory();
  if (!gitDirectory) {
    devVersionCache = false;
    return false;
  }

  try {
    const references = readGitReferences(gitDirectory);
    const tagCommit = getCommitForReference(gitDirectory, references, `refs/tags/${latestTag.tag}`);
    const headCommit = getHeadCommit(gitDirectory, references);
    devVersionCache = Boolean(tagCommit && headCommit && tagCommit !== headCommit);
    return devVersionCache;
  } catch {
    devVersionCache = false;
    return false;
  }
}

let siteVersionTagsCache: Array<{ version: string; tag: string }> | undefined;

function getSiteVersionTags(): Array<{ version: string; tag: string }> {
  if (!siteVersionTagsCache) {
    const versions = getGitTagNames()
      .map((tag) => ({ version: tag.replace(/^v/, ""), tag }))
      .filter(({ version }) => /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version));
    const byVersion = new Map(versions.map((item) => [item.version, item]));
    siteVersionTagsCache = [...byVersion.values()].sort((a, b) => compareVersions(a.version, b.version));
  }
  const minimumVersion = getWebsiteConfig().minimumVersion;
  return minimumVersion
    ? siteVersionTagsCache.filter(({ version }) => compareVersions(version, minimumVersion) >= 0)
    : siteVersionTagsCache;
}

function getSiteVersions(): string[] {
  const versions = getSiteVersionTags().map(({ version }) => version);
  if (hasDevelopmentVersion()) versions.push("dev");
  return versions;
}

function getLatestSiteVersion(): string | undefined {
  return getSiteVersions().at(-1);
}

function getSiteTagName(version: string): string | undefined {
  return getSiteVersionTags().find((item) => item.version === version)?.tag;
}

function getApiPackageId(entry: { id: string }): string {
  const raw = entry.id
    .replace(/\.(?:md|mdx)$/i, "")
    .replace(/\/README$/i, "");

  return raw.split("/").filter(Boolean).join("/");
}

function getApiPackageRoute(entry: { id: string }): string {
  const { version, id } = splitVersionedId(entry.id);
  const packageId = getApiPackageId({ id });

  if (!packageId) {
    throw new Error(`API package entry "${entry.id}" did not produce a package route.`);
  }

  return getSiteVersionRoute(version, getWebsiteConfig().apiRoute, packageId);
}

function getApiEntryRouteContext(entry: ApiRouteEntry): ApiEntryRouteContext {
  return {
    path: splitVersionedId(entry.id).id,
    reflection: entry.data,
    category: getReflectionCategory(entry.data)
  };
}

function getApiEntryRoute(entry: ApiRouteEntry): string {
  const { version } = splitVersionedId(entry.id);
  const { path: routeEntryPath, reflection, category } = getApiEntryRouteContext(entry);
  const relativePath = getWebsiteConfig().apiEntryRoute(routeEntryPath, reflection, category);

  const normalizedPath = relativePath.trim();
  const pathSegments = normalizedPath.split("/").filter(Boolean);

  if (
    normalizedPath.startsWith("/") ||
    /^[a-z][a-z\d+.-]*:/i.test(normalizedPath) ||
    normalizedPath.includes("?") ||
    normalizedPath.includes("#") ||
    pathSegments.some((segment) => segment === "." || segment === "..")
  ) {
    throw new Error("apiEntryRoute must return a relative path without a scheme, query, hash, or dot segments");
  }

  return getSiteVersionRoute(version, getWebsiteConfig().apiRoute, normalizedPath);
}

function assertUniqueApiEntryRoutes(entries: ApiRouteEntry[]): void {
  const routes = new Map<string, ApiRouteEntry>();

  for (const entry of entries) {
    const route = getApiEntryRoute(entry);
    const previous = routes.get(route);

    if (previous) {
      throw new Error(
        `API route collision: "${route}" is used by "${previous.id}" and "${entry.id}".`
      );
    }

    routes.set(route, entry);
  }
}

function getGuideContentDir(): string {
  return getWebsiteConfig().guideContentDir;
}

function getExamplesContentDir(): string {
  return getWebsiteConfig().examplesContentDir;
}

function getApiSourceDir(): string {
  return getWebsiteConfig().apiSourceDir;
}

function getIntroContentPath(): string {
  return getWebsiteConfig().introContentPath;
}

export {
  defaultWebsiteConfig,
  assertUniqueApiEntryRoutes,
  getApiPackageId,
  getApiPackageRoute,
  getApiRoutePath,
  getSiteVersions,
  getLatestSiteVersion,
  getSiteTagName,
  getApiEntryRoute,
  getApiEntryRouteContext,
  getExampleEntryRoute,
  getExampleSampleRoute,
  getApiSourceDir,
  getSiteVersionRoute,
  getExamplesContentDir,
  getExamplesRoutePath,
  getGuideEntryRoute,
  splitVersionedId,
  getGuideContentDir,
  getGuideRoutePath,
  getIntroContentPath,
  getWebsiteConfig,
  getWebsiteThemeStyles,
  joinRoutePath,
  resolveWebsiteConfig,
  routeToParam,
  setWebsiteConfig
};
