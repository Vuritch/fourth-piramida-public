import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parse } from "@babel/parser";

const root = path.resolve(import.meta.dirname, "..");
const methods = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);
const parseFile = (file) => parse(fs.readFileSync(file, "utf8"), { sourceType: "module", plugins: ["typescript", "jsx"] });
function visit(node, callback) {
  if (!node || typeof node !== "object") return;
  if (node.type) callback(node);
  for (const [key, value] of Object.entries(node)) if (!["loc", "start", "end", "tokens", "comments"].includes(key)) {
    if (Array.isArray(value)) value.forEach((item) => visit(item, callback));
    else if (value && typeof value === "object") visit(value, callback);
  }
}
function files(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((item) => {
    if (["node_modules", "dist", "generated"].includes(item.name) || item.name.startsWith(".next")) return [];
    const file = path.join(directory, item.name);
    return item.isDirectory() ? files(file) : /\.[cm]?[jt]sx?$/.test(item.name) ? [file] : [];
  });
}
function routeString(node) {
  if (node?.type === "StringLiteral") return node.value;
  if (node?.type === "TemplateLiteral") return node.quasis.map((part, index) => {
    const expression = node.expressions[index];
    const querySuffix = expression?.type === "MemberExpression" && expression.property.name === "search";
    return part.value.cooked + (expression && !querySuffix ? ":param" : "");
  }).join("");
  return null;
}
function normalize(value) { return value.split("?")[0].replace(/\/$/, "") || "/"; }
function matches(pattern, target) {
  const parts = normalize(pattern).split("/").map((part) => part.startsWith(":") || /^\[.+\]$/.test(part) ? "[^/]+" : part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`^${parts.join("/")}$`).test(normalize(target));
}
const relative = (file) => path.relative(root, file).replaceAll("\\", "/");
const app = parseFile(path.join(root, "apps/api/src/app.ts"));
const imports = new Map(); const mounts = [];
visit(app, (node) => {
  if (node.type === "ImportDeclaration" && node.source.value.startsWith("./")) {
    for (const specifier of node.specifiers) if (specifier.type === "ImportSpecifier") imports.set(specifier.local.name, {
      file: path.join(root, "apps/api/dist", node.source.value), name: specifier.imported.name,
    });
  }
  if (node.type === "CallExpression" && node.callee.type === "MemberExpression" && node.callee.object.name === "app" && node.callee.property.name === "use") {
    const prefix = routeString(node.arguments[0]);
    if (prefix && node.arguments[1]?.type === "Identifier") mounts.push({ prefix, router: node.arguments[1].name });
  }
});
const express = []; const unresolvedMounts = [];
try {
  for (const mount of mounts) {
    const imported = imports.get(mount.router);
    if (!imported) { unresolvedMounts.push(mount); continue; }
    const router = (await import(pathToFileURL(imported.file).href))[imported.name];
    function collectRoutes(stack, prefix, routerName) {
      for (const layer of stack ?? []) {
        if (layer.route) {
          for (const routePath of Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path]) {
            for (const [method, enabled] of Object.entries(layer.route.methods)) if (enabled) express.push({
              method: method.toUpperCase(), path: normalize(prefix + (routePath === "/" ? "" : routePath)), router: routerName,
            });
          }
        } else if (layer.handle?.stack) {
          collectRoutes(layer.handle.stack, prefix, routerName);
        }
      }
    }
    collectRoutes(router.stack, mount.prefix, mount.router);
  }
  const proxies = []; const upstream = []; const frontend = []; const unresolvedFetches = [];
  for (const file of files(path.join(root, "apps/web"))) {
    const ast = parseFile(file);
    if (relative(file).startsWith("apps/web/app/api/") && /route\.[jt]s$/.test(file)) {
      const route = "/api/" + path.relative(path.join(root, "apps/web/app/api"), path.dirname(file)).replaceAll("\\", "/").replace(/\[[^\]]+\]/g, ":param");
      const bindings = new Map();
      for (const node of ast.program.body) {
        if (node.type === "VariableDeclaration") {
          for (const declarator of node.declarations) {
            if (declarator.id?.name && declarator.init?.type === "CallExpression") {
              const target = routeString(declarator.init.arguments?.[0]);
              if (target) bindings.set(declarator.id.name, target);
            }
          }
        }
      }
      for (const node of ast.program.body) if (node.type === "ExportNamedDeclaration") {
        if (node.declaration) {
          const declaration = node.declaration;
          const names = declaration.id ? [declaration.id.name] : (declaration.declarations ?? []).map((item) => item.id.name);
          for (const method of names.filter((name) => methods.has(name))) {
            proxies.push({ method, path: normalize(route), file: relative(file) });
            visit(declaration, (item) => {
              const value = routeString(item);
              if (value?.startsWith("/api/") && value !== "/api/") upstream.push({ method, path: normalize(value), file: relative(file) });
            });
          }
        } else if (node.specifiers?.length) {
          for (const specifier of node.specifiers) {
            const method = specifier.exported?.name ?? specifier.exported?.value;
            if (methods.has(method)) {
              proxies.push({ method, path: normalize(route), file: relative(file) });
              const target = specifier.local?.name ? bindings.get(specifier.local.name) : null;
              if (target?.startsWith("/api/") && target !== "/api/") upstream.push({ method, path: normalize(target), file: relative(file) });
            }
          }
        }
      }
    } else if (!relative(file).includes("/app/api/")) visit(ast, (node) => {
      if (node.type !== "CallExpression" || node.callee.type !== "Identifier" || node.callee.name !== "fetch") return;
      const value = routeString(node.arguments[0]);
      if (!value?.startsWith("/api/")) { if (!value) unresolvedFetches.push({ file: relative(file), line: node.loc.start.line }); return; }
      const options = node.arguments[1]; const methodNode = options?.type === "ObjectExpression" ? options.properties.find((item) => (item.key?.name ?? item.key?.value) === "method")?.value : null;
      const method = methodNode ? routeString(methodNode) : "GET";
      frontend.push({ method: method?.toUpperCase() ?? "DYNAMIC", path: normalize(value), file: relative(file), line: node.loc.start.line });
    });
  }
  // Expressions in query suffixes and variable fetch URLs require manual review.
  const concrete = (row) => row.method !== "DYNAMIC";
  const frontendWithoutProxy = frontend.filter((row) => concrete(row) && !row.path.startsWith("/api/auth/") && !proxies.some((proxy) => proxy.method === row.method && matches(proxy.path, row.path)));
  const allowlistNextOnly = new Set(["/api/auth-capabilities"]);
  const proxyWithoutUpstream = upstream.filter((row) => !row.path.startsWith("/api/auth/") && !allowlistNextOnly.has(row.path) && !express.some((route) => route.method === row.method && matches(route.path, row.path)));
  const output = { generatedAt: new Date().toISOString(), counts: { express: express.length, next: proxies.length, frontend: frontend.length },
    frontendWithoutProxy, proxyWithoutUpstream, unresolvedMounts, unresolvedFetches, express, proxies, frontend,
    limitations: "Static frontend paths and runtime mounted Express routes are compared. Variable fetch URLs, conditional methods, query suffix templates, catch-all handlers, request/response schemas, and authorization require manual or integration review. Findings are candidates, not automatic proof of defects." };
  fs.writeFileSync(path.join(root, "docs/performance-results/api-contract-audit.json"), JSON.stringify(output, null, 2) + "\n");
  console.log(JSON.stringify({ ...output.counts, frontendCandidates: frontendWithoutProxy.length, upstreamCandidates: proxyWithoutUpstream.length, unresolvedMounts: unresolvedMounts.length, variableFetches: unresolvedFetches.length }));
} finally { const { database } = await import(pathToFileURL(path.join(root, "apps/api/dist/database.js")).href); await database.$disconnect(); }
