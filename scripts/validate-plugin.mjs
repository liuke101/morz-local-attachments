#!/usr/bin/env node
// Validate a native Morz plugin folder before loading it into Morz.
import { readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";

const dir = resolve(process.argv[2] ?? ".");
const errors = [];
const warnings = [];
const fail = message => errors.push(message);
const warn = message => warnings.push(message);

const manifestPath = join(dir, "manifest.json");
if (!existsSync(manifestPath)) {
  fail("manifest.json is missing");
} else {
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch (error) {
    fail(`manifest.json is not valid JSON: ${error.message}`);
  }
  if (manifest) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(manifest.id ?? "")) fail("id must be lowercase letters, numbers and hyphens");
    if (manifest.sdk !== 1) fail("sdk must be 1 for a native plugin");
    if (!manifest.name) fail("name is required");
    if (!manifest.version) fail("version is required");
    const main = manifest.main || "main.js";
    if (!existsSync(join(dir, main))) fail(`main entry is missing: ${main}`);
    const allowed = new Set(["vault:read", "vault:write", "workspace", "editor:insert", "editor:highlight", "editor:direct", "views", "settings", "http"]);
    for (const permission of manifest.permissions ?? []) {
      if (!allowed.has(permission)) fail(`unknown permission: ${permission}`);
    }
    if ((manifest.permissions ?? []).includes("http") && !Array.isArray(manifest.network)) {
      warn("http permission without network allowlist; the host may deny requests");
    }
    if (manifest.styles && !existsSync(join(dir, manifest.styles))) fail(`styles file is missing: ${manifest.styles}`);
  }
}

for (const file of ["main.js"]) {
  const path = join(dir, file);
  if (!existsSync(path)) continue;
  const text = readFileSync(path, "utf8");
  if (/^\s*import\s/m.test(text)) fail("main.js uses ES imports; bundle to CommonJS/IIFE");
  if (/require\(\s*["']obsidian["']\s*\)/.test(text)) fail("main.js imports the Obsidian compatibility layer; use ctx.* instead");
  if (/\bwindow\.app\b/.test(text)) fail("main.js uses window.app; use ctx.* instead");
  if (/\bdocument\.body\.append/.test(text)) warn("main.js appends to document.body; mount UI in a panel instead");
}

for (const message of warnings) console.warn(`WARN  ${message}`);
for (const message of errors) console.error(`FAIL  ${message}`);
if (errors.length) process.exit(1);
console.log("OK    plugin manifest and entry look valid");
