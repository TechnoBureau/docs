/**
 * Compile every MDX page in the repository.
 *
 * The articles are written once and published to Fern, Mintlify and
 * Documentation.AI. Each platform compiles MDX slightly differently, so
 * this check catches constructs that one platform accepts and another
 * rejects -- for example an HTML comment, which MDX rejects outright.
 *
 * Run with: node scripts/check-mdx.mjs
 */
import { compile } from "@mdx-js/mdx";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Directories that are scanned for MDX pages. */
const TARGETS = [
  "fern/docs",
  "devops",
  "kubernetes",
  "linux",
  "career",
];

/** Single MDX files at the repository root. */
const ROOT_FILES = ["README.mdx"];

const SKIP_DIRS = new Set(["node_modules", ".git", ".preview", "dist", "build"]);

function collect(target, found = []) {
  const absolute = path.join(ROOT, target);
  if (!fs.existsSync(absolute)) return found;

  const stat = fs.statSync(absolute);
  if (stat.isFile()) {
    if (absolute.endsWith(".mdx")) found.push(absolute);
    return found;
  }

  for (const entry of fs.readdirSync(absolute, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      collect(path.join(target, entry.name), found);
    } else if (entry.name.endsWith(".mdx")) {
      found.push(path.join(ROOT, target, entry.name));
    }
  }
  return found;
}

const files = [];
for (const target of TARGETS) collect(target, files);
for (const file of ROOT_FILES) {
  const absolute = path.join(ROOT, file);
  if (fs.existsSync(absolute)) files.push(absolute);
}

let failures = 0;

for (const file of files) {
  const source = fs.readFileSync(file, "utf8");
  try {
    await compile(source, { jsx: true });
  } catch (error) {
    failures += 1;
    console.error(`FAIL ${path.relative(ROOT, file)}`);
    console.error(`     ${String(error.message).split("\n")[0]}`);
  }
}

console.log(`MDX: ${files.length - failures}/${files.length} pages compile`);
process.exit(failures > 0 ? 1 : 0);
