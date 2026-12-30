import { defineCollection, z } from "astro:content";
import type { DataEntry } from "astro:content";
import {
  glob,
  type Loader,
  type LoaderContext
} from "astro/loaders";
import {
  Application,
  ReflectionKind,
  type JSONOutput,
  type ProjectReflection,
  type TypeDocOptions
} from "typedoc";
import { mkdir, mkdtemp, readdir, readFile, stat } from "node:fs/promises";
import { rmSync } from "node:fs";
import { execFile } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { projectRootDir } from "./config/project.ts";
import { versionSnapshotTempPrefix } from "./config/version-snapshots.ts";
import { addMarkdownSourceContexts } from "./config/link-map.ts";
import {
  addApiLinks,
  addApiPackageLinks,
  addExampleLinks,
  addGuideLinks,
  addIntroLinks
} from "./config/links.ts";
import { getApiSourceDir, getExamplesContentDir, getGuideContentDir, getIntroContentPath, getSiteTagName, getSiteVersions } from "./config/site.ts";

const runFile = promisify(execFile);

interface ApiLoaderEntry {
  id: string;
  data: JSONOutput.DeclarationReflection;
  filePath: string;
}

interface VersionedGlobLoaderOptions {
  getBase: () => string;
  getPattern: () => string;
  deferRender?: boolean;
  onEntries?: (entries: DataEntry[]) => void;
}

interface ExampleEntry {
  id: string;
  filePath: string;
  data: {
    title: string;
    filePath: string;
    source: string;
  };
}

const apiSourceExtensions = new Set([".cjs", ".js", ".jsx", ".mjs", ".ts", ".tsx"]);
const supportedApiKinds = new Set([
  ReflectionKind.Class,
  ReflectionKind.Enum,
  ReflectionKind.Function,
  ReflectionKind.Variable,
  ReflectionKind.Interface,
  ReflectionKind.TypeAlias
]);

function toTitle(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (match) => match.toUpperCase());
}

function createVersionedGlobLoader({ getBase, getPattern, deferRender = true, onEntries }: VersionedGlobLoaderOptions): Loader {
  return {
    name: "versioned-glob-loader",
    async load(context: LoaderContext): Promise<void> {
      context.store.clear();
      const entries: DataEntry[] = [];
      const sourceContexts: Array<[string, { version: string; alias: string }]> = [];
      for (const { version, root } of await getVersionSnapshots()) {
        const base = path.resolve(root, path.relative(projectRootDir, getBase()));
        try {
          await stat(base);
        } catch {
          continue;
        }

        const loader = glob({ pattern: getPattern(), base, deferRender });
        const store = new Proxy(context.store, {
          get(target, property, receiver) {
            if (property === "keys") {
              return () => [...target.keys()]
                .filter((id) => id.startsWith(`${version}/`))
                .map((id) => id.slice(version.length + 1));
            }
            if (property === "get") {
              return (id: string) => target.get(`${version}/${id}`);
            }
            if (property === "delete") {
              return (id: string) => target.delete(`${version}/${id}`);
            }
            if (property === "set") {
              return (entry: DataEntry) => {
                const versionedEntry = {
                  ...entry,
                  id: `${version}/${entry.id}`
                };
                const configRoot = context.config.root instanceof URL
                  ? fileURLToPath(context.config.root)
                  : String(context.config.root);
                const sourceFilePath = path.resolve(configRoot, entry.filePath ?? "");
                const sourceAlias = path.relative(root, sourceFilePath).split(path.sep).join("/");
                sourceContexts.push([sourceFilePath, { version, alias: sourceAlias }]);
                entries.push({
                  ...versionedEntry,
                  filePath: sourceAlias
                });
                return target.set(versionedEntry);
              };
            }
            return Reflect.get(target, property, receiver);
          }
        });
        await loader.load({ ...context, store });
      }
      addMarkdownSourceContexts(sourceContexts);
      onEntries?.(entries);
    }
  };
}

async function collectExampleFiles(dir: string, root: string): Promise<string[]> {
  const dirEntries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];

  for (const dirEntry of dirEntries) {
    const fullPath = path.join(dir, dirEntry.name);
    const relativePath = path.relative(root, fullPath).split(path.sep).join("/");

    if (dirEntry.isDirectory()) {
      if (relativePath === "addons" || relativePath.startsWith("addons/")) {
        continue;
      }
      files.push(...(await collectExampleFiles(fullPath, root)));
      continue;
    }

    if (dirEntry.isFile() && dirEntry.name.endsWith(".js")) {
      files.push(path.relative(root, fullPath));
    }
  }

  return files;
}

function isApiSourceFile(fileName: string): boolean {
  return apiSourceExtensions.has(path.extname(fileName).toLowerCase());
}

async function collectSourceFiles(dir: string, root: string): Promise<string[]> {
  const dirEntries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];

  for (const dirEntry of dirEntries) {
    const fullPath = path.join(dir, dirEntry.name);
    const relativePath = path.relative(root, fullPath).split(path.sep).join("/");

    if (dirEntry.isDirectory()) {
      if (
        dirEntry.name === "node_modules" ||
        dirEntry.name === "dist" ||
        dirEntry.name === "build" ||
        dirEntry.name === "types"
      ) {
        continue;
      }

      files.push(...(await collectSourceFiles(fullPath, root)));
      continue;
    }

    if (!dirEntry.isFile() || !isApiSourceFile(dirEntry.name)) {
      continue;
    }

    if (dirEntry.name.startsWith("content.config.")) {
      continue;
    }

    files.push(path.relative(root, fullPath));
  }

  return files;
}

function isSupportedReflection(
  reflection: JSONOutput.SomeReflection
): reflection is JSONOutput.DeclarationReflection {
  return reflection.variant === "declaration" && supportedApiKinds.has(reflection.kind);
}

function collectTopLevelReflections(
  reflections: JSONOutput.SomeReflection[] | undefined,
  output: JSONOutput.DeclarationReflection[] = []
): JSONOutput.DeclarationReflection[] {
  for (const reflection of reflections ?? []) {
    if (isSupportedReflection(reflection)) {
      output.push(reflection);
      continue;
    }

    if (reflection.kind === ReflectionKind.Module || reflection.kind === ReflectionKind.Namespace) {
      const children = "children" in reflection ? reflection.children : undefined;
      collectTopLevelReflections(children, output);
    }
  }

  return output;
}

function resolveReflectionSourcePath(
  reflection: JSONOutput.DeclarationReflection,
  sourceFiles: string[],
  apiRoot: string,
  reflectionSourcePaths: Map<number, string>
): string | null {
  const sourcePath = reflectionSourcePaths.get(reflection.id);

  if (sourcePath) {
    const sourceFile = sourceFiles.find((filePath) => path.resolve(filePath) === sourcePath);
    if (sourceFile) {
      return sourceFile;
    }
  }

  const source = reflection.sources?.[0];

  if (!source) {
    return null;
  }

  const sourceName = source.fileName.split(path.sep).join("/");
  const normalizedAbsoluteName = path.isAbsolute(sourceName) ? path.normalize(sourceName) : null;

  for (const filePath of sourceFiles) {
    const relativeToApi = path.relative(apiRoot, filePath).split(path.sep).join("/");
    const relativeToProject = path.relative(projectRootDir, filePath).split(path.sep).join("/");

    if (
      (normalizedAbsoluteName && path.normalize(filePath) === normalizedAbsoluteName) ||
      relativeToApi === sourceName ||
      relativeToProject === sourceName
    ) {
      return filePath;
    }
  }

  return null;
}

function collectReflectionSourcePaths(
  reflections: ProjectReflection["children"],
  sourcePaths = new Map<number, string>()
): Map<number, string> {
  for (const reflection of reflections ?? []) {
    const sources = "sources" in reflection ? reflection.sources : undefined;
    const sourcePath = sources?.[0]?.fullFileName;

    if (sourcePath) {
      sourcePaths.set(reflection.id, path.resolve(sourcePath));
    }

    if ("children" in reflection) {
      collectReflectionSourcePaths(reflection.children, sourcePaths);
    }
  }

  return sourcePaths;
}

function slugify(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/[_\s]+/g, "-")
    .replace(/[^a-z0-9-]/gi, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

function normalizeApiId(relativePath: string): string {
  const normalizedPath = relativePath.split(path.sep).join("/");
  const withoutExt = normalizedPath.replace(/\.(?:cjs|js|jsx|mjs|ts|tsx)$/, "");

  if (withoutExt.endsWith("/index")) {
    return withoutExt.slice(0, -"/index".length);
  }

  return withoutExt;
}

function getReflectionKindSlug(kind: number): string {
  const kindName = ReflectionKind[kind];
  return typeof kindName === "string"
    ? kindName.replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase()
    : `kind-${kind}`;
}

function getApiEntryId(relativePath: string, reflection: JSONOutput.DeclarationReflection): string {
  const baseId = normalizeApiId(relativePath);
  const entrySlug = `${getReflectionKindSlug(reflection.kind)}-${slugify(reflection.name || "entry")}`;

  if (!baseId || baseId === "index") {
    return entrySlug;
  }

  return `${baseId}/${entrySlug}`;
}

function getJsDocComment(source: string, line: number | undefined): string {
  if (!source || !Number.isInteger(line) || line < 1) {
    return "";
  }

  const lines = source.split(/\r?\n/);
  let end = line - 2;

  if (end >= lines.length) {
    return "";
  }

  while (end >= 0 && lines[end]?.trim() === "") {
    end -= 1;
  }

  if (end < 0 || !lines[end]?.trim().endsWith("*/")) {
    return "";
  }

  let start = end;
  while (start >= 0 && !lines[start]?.includes("/**")) {
    start -= 1;
  }

  return start >= 0 ? lines.slice(start, end + 1).join("\n") : "";
}

function getJsDocRelationTypes(
  source: string,
  line: number | undefined,
  tagName: string
): JSONOutput.SomeType[] {
  const comment = getJsDocComment(source, line);
  if (!comment) {
    return [];
  }

  const pattern = new RegExp(`@${tagName}\\s+(?:\\{([^}]+)\\}|([^\\s*]+))`, "g");
  const types: JSONOutput.SomeType[] = [];

  for (const match of comment.matchAll(pattern)) {
    const name = (match[1] ?? match[2] ?? "").trim();
    if (!name) {
      continue;
    }

    types.push({
      type: "reference",
      name,
      qualifiedName: name,
      target: -1 as JSONOutput.ReflectionId,
      typeArguments: []
    } as Extract<JSONOutput.SomeType, { type: "reference" }>);
  }

  return types;
}

async function getSourceText(filePath: string, sourceCache: Map<string, string>): Promise<string> {
  if (!sourceCache.has(filePath)) {
    sourceCache.set(filePath, await readFile(filePath, "utf8"));
  }

  return sourceCache.get(filePath)!;
}

async function getApiTsConfigPath(rootDir = projectRootDir): Promise<string | undefined> {
  const candidates = [
    path.resolve(rootDir, ".configs/tsconfig.lib.json"),
    path.resolve(rootDir, "tsconfig.json")
  ];

  for (const candidate of candidates) {
    try {
      await stat(candidate);
      return candidate;
    } catch {
      continue;
    }
  }

  return undefined;
}

async function createApiProject(entryPoints: string[], rootDir = projectRootDir, strategy: TypeDocOptions["entryPointStrategy"] = "resolve"): Promise<{ app: Application; project: ProjectReflection } | null> {
  const options: TypeDocOptions = {
    entryPoints,
    entryPointStrategy: strategy,
    excludeExternals: true,
    compilerOptions: { allowJs: true, checkJs: false },
    logLevel: "Error",
    skipErrorChecking: true
  };
  const tsconfig = await getApiTsConfigPath(rootDir);

  if (tsconfig) {
    options.tsconfig = tsconfig;
  }

  const app = await Application.bootstrap(options);
  const project = await app.convert();

  return project ? { app, project } : null;
}

async function loadApiEntries(apiRoot: string, rootDir: string, version: string): Promise<ApiLoaderEntry[]> {
  const relativePaths = (await collectSourceFiles(apiRoot, apiRoot))
    .map((relativePath) => relativePath.split(path.sep).join("/"))
    .sort((a, b) => a.localeCompare(b));

  if (relativePaths.length === 0) {
    return [];
  }

  const filePaths = relativePaths.map((relativePath) => path.join(apiRoot, relativePath));
  const rootEntryPoint = filePaths.find((filePath) => {
    const relativePath = path.relative(apiRoot, filePath).split(path.sep).join("/");
    return /^(?:index)\.(?:cjs|js|jsx|mjs|ts|tsx)$/.test(relativePath);
  });
  const moduleEntryPoints = filePaths.filter((filePath) => /(?:^|\/)index\.(?:cjs|js|jsx|mjs|ts|tsx)$/.test(filePath));
  const entryPoints = rootEntryPoint ? [rootEntryPoint] : moduleEntryPoints.length > 0 ? moduleEntryPoints : filePaths;
  const strategy = rootEntryPoint || await getApiTsConfigPath(rootDir) ? "resolve" : "expand";
  const result = await createApiProject(entryPoints, rootDir, strategy);

  if (!result) {
    throw new Error(`TypeDoc could not create an API reflection model for ${version} from ${apiRoot}`);
  }

  const sourceFiles = [...new Set(filePaths)];
  const reflectionSourcePaths = collectReflectionSourcePaths(result.project.children);
  const serializedProject = result.app.serializer.projectToObject(result.project, rootDir);
  const reflections = collectTopLevelReflections(serializedProject.children);
  const entries = new Map<string, ApiLoaderEntry>();
  const sourceCache = new Map<string, string>();

  for (const reflection of reflections) {
    const filePath = resolveReflectionSourcePath(reflection, sourceFiles, apiRoot, reflectionSourcePaths);

    if (!filePath) {
      continue;
    }

    if (reflection.kind === ReflectionKind.Class) {
      const source = await getSourceText(filePath, sourceCache);
      const sourceLine = reflection.sources?.[0]?.line;

      if (!reflection.extendedTypes?.length) {
        const extendedTypes = getJsDocRelationTypes(source, sourceLine, "extends");
        if (extendedTypes.length > 0) {
          reflection.extendedTypes = extendedTypes;
        }
      }

      if (!reflection.implementedTypes?.length) {
        const implementedTypes = getJsDocRelationTypes(source, sourceLine, "implements");
        if (implementedTypes.length > 0) {
          reflection.implementedTypes = implementedTypes;
        }
      }
    }

    const relativePath = path.relative(apiRoot, filePath).split(path.sep).join("/");
    const entryId = getApiEntryId(relativePath, reflection);
    const id = `${version}/${entryId}`;

    if (!entries.has(id)) {
      entries.set(id, {
        id,
        data: reflection,
        filePath
      });
    }
  }

  return [...entries.values()].sort((a, b) => a.id.localeCompare(b.id));
}

interface VersionSnapshot {
  version: string;
  root: string;
}

let versionSnapshotsPromise: Promise<VersionSnapshot[]> | undefined;

function getVersionSnapshots(): Promise<VersionSnapshot[]> {
  versionSnapshotsPromise ??= (async () => {
    const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), versionSnapshotTempPrefix));
    process.once("exit", () => rmSync(temporaryRoot, { recursive: true, force: true }));
    const snapshots: VersionSnapshot[] = [];

    for (const version of getSiteVersions()) {
      if (version === "dev") {
        snapshots.push({ version, root: projectRootDir });
        continue;
      }

      const tag = getSiteTagName(version);
      if (!tag) continue;
      const versionRoot = path.join(temporaryRoot, version);
      const archivePath = path.join(temporaryRoot, `${version}.tar`);
      await mkdir(versionRoot, { recursive: true });
      try {
        await runFile("git", ["archive", "--format=tar", `--output=${archivePath}`, tag], {
          cwd: projectRootDir
        });
        await runFile("tar", ["-xf", archivePath, "-C", versionRoot], { cwd: projectRootDir });
        snapshots.push({ version, root: versionRoot });
      } catch (error) {
        console.warn(`Skipping Git tag ${tag}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    return snapshots;
  })();
  return versionSnapshotsPromise;
}

async function loadVersionedApiEntries(): Promise<ApiLoaderEntry[]> {
  const output: ApiLoaderEntry[] = [];
  for (const { version, root } of await getVersionSnapshots()) {
    const configuredApiRoot = path.resolve(root, path.relative(projectRootDir, getApiSourceDir()));
    let apiRoot = configuredApiRoot;
    try {
      await stat(configuredApiRoot);
    } catch {
      const historicalApiRoot = path.resolve(root, "src");
      try {
        await stat(historicalApiRoot);
        apiRoot = historicalApiRoot;
      } catch {
        continue;
      }
    }
    try {
      const entries = await loadApiEntries(apiRoot, root, version);
      output.push(...entries.map((entry) => ({
        ...entry,
        filePath: path.relative(root, entry.filePath).split(path.sep).join("/")
      })));
    } catch (error) {
      console.warn(`Skipping API version ${version}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  return output;
}

const examples = defineCollection({
  loader: {
    name: "versioned-examples-loader",
    async load({ store, parseData }) {
      store.clear();
      const entries: ExampleEntry[] = [];
      for (const { version, root } of await getVersionSnapshots()) {
        const examplesRoot = path.resolve(root, path.relative(projectRootDir, getExamplesContentDir()));
        try {
          await stat(examplesRoot);
        } catch {
          continue;
        }
        const relativePaths = (await collectExampleFiles(examplesRoot, examplesRoot)).sort((a, b) => a.localeCompare(b));
        for (const relativePath of relativePaths) {
          const normalizedPath = relativePath.split(path.sep).join("/");
          const id = `${version}/${normalizedPath.replace(/\.js$/, "")}`;
          const fileName = normalizedPath.split("/").at(-1)?.replace(/\.js$/, "") || "example";
          const absoluteFilePath = path.join(examplesRoot, relativePath);
          const source = await readFile(absoluteFilePath, "utf8");
          entries.push({
            id,
            filePath: path.relative(
              projectRootDir,
              path.resolve(getExamplesContentDir(), normalizedPath)
            ).split(path.sep).join("/"),
            data: {
              title: toTitle(fileName),
              filePath: `/${path.relative(root, absoluteFilePath).split(path.sep).join("/")}`,
              source
            }
          });
        }
      }
      addExampleLinks(entries);
      for (const entry of entries) {
        store.set({
          id: entry.id,
          filePath: entry.filePath,
          data: await parseData({ id: entry.id, data: entry.data, filePath: path.resolve(projectRootDir, entry.filePath) })
        });
      }
    }
  },
  schema: z.object({
    title: z.string(),
    filePath: z.string(),
    source: z.string()
  })
});

const api = defineCollection({
  loader: {
    name: "api-loader",
    async load({ store, parseData }) {
      const entries = await loadVersionedApiEntries();

      store.clear();
      addApiLinks(entries);

      for (const entry of entries) {
        store.set({
          id: entry.id,
          data: await parseData({
            id: entry.id,
            data: entry.data,
            filePath: path.resolve(projectRootDir, entry.filePath)
          }),
          filePath: entry.filePath
        });
      }
    }
  },
  schema: z.object({
    id: z.number(),
    name: z.string(),
    kind: z.number()
  }).passthrough()
});

const guide = defineCollection({
  loader: createVersionedGlobLoader({
    getBase: getGuideContentDir,
    getPattern: () => "**/*.md",
    onEntries: addGuideLinks
  }),
  schema: z.object({
    title: z.string(),
    description: z.string().optional(),
    ogImage: z.string().optional(),
    noindex: z.boolean().optional()
  })
});

const apiPackages = defineCollection({
  loader: createVersionedGlobLoader({
    getBase: getApiSourceDir,
    getPattern: () => "*/README.md",
    onEntries: addApiPackageLinks
  }),
  schema: z.object({
    title: z.string(),
    description: z.string().optional(),
    ogImage: z.string().optional(),
    noindex: z.boolean().optional()
  })
});

const intro = defineCollection({
  loader: createVersionedGlobLoader({
    getBase: () => path.dirname(getIntroContentPath()),
    getPattern: () => path.basename(getIntroContentPath()),
    onEntries: addIntroLinks
  }),
  schema: z.object({
    title: z.string().optional(),
    description: z.string().optional(),
    ogImage: z.string().optional(),
    noindex: z.boolean().optional()
  })
});

export const collections = {
  intro,
  examples,
  guide,
  api,
  apiPackages
};
