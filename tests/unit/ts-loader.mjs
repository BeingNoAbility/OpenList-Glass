import { existsSync } from "node:fs";
import * as nodeModule from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

function resolveTs(specifier, context, nextResolve) {
  if (
    (specifier.startsWith("./") || specifier.startsWith("../")) &&
    !path.extname(specifier) &&
    context.parentURL?.startsWith("file:")
  ) {
    const parentDir = path.dirname(fileURLToPath(context.parentURL));
    const candidate = path.resolve(parentDir, `${specifier}.ts`);
    if (existsSync(candidate)) {
      return { url: pathToFileURL(candidate).href, shortCircuit: true };
    }
    const indexCandidate = path.resolve(parentDir, specifier, "index.ts");
    if (existsSync(indexCandidate)) {
      return { url: pathToFileURL(indexCandidate).href, shortCircuit: true };
    }
  }
  return nextResolve(specifier, context);
}

if (typeof nodeModule.registerHooks === "function" && Boolean(process.features?.typescript)) {
  nodeModule.registerHooks({ resolve: resolveTs });
} else if (typeof nodeModule.register === "function") {
  // Node 22.0–22.14 fallback (before synchronous registerHooks landed in 22.15 / 24).
  const hookSource = `
    import { existsSync, readFileSync } from "node:fs";
    import path from "node:path";
    import { fileURLToPath, pathToFileURL } from "node:url";
    import ts from ${JSON.stringify(pathToFileURL(path.resolve("node_modules/typescript/lib/typescript.js")).href)};

    export async function resolve(specifier, context, nextResolve) {
      if (
        (specifier.startsWith("./") || specifier.startsWith("../")) &&
        !path.extname(specifier) &&
        context.parentURL?.startsWith("file:")
      ) {
        const parentDir = path.dirname(fileURLToPath(context.parentURL));
        const candidate = path.resolve(parentDir, specifier + ".ts");
        if (existsSync(candidate)) return { url: pathToFileURL(candidate).href, shortCircuit: true };
        const indexCandidate = path.resolve(parentDir, specifier, "index.ts");
        if (existsSync(indexCandidate)) return { url: pathToFileURL(indexCandidate).href, shortCircuit: true };
      }
      return nextResolve(specifier, context);
    }

    export async function load(url, context, nextLoad) {
      if (url.endsWith(".ts")) {
        const source = readFileSync(fileURLToPath(url), "utf8");
        const { outputText } = ts.transpileModule(source, {
          fileName: fileURLToPath(url),
          compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
        });
        return { format: "module", source: outputText, shortCircuit: true };
      }
      return nextLoad(url, context);
    }
  `;
  nodeModule.register(`data:text/javascript,${encodeURIComponent(hookSource)}`);
}
