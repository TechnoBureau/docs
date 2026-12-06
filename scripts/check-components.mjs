/**
 * Validate the articles against the components each platform supports.
 *
 * The articles are written in the Documentation.AI / Mintlify dialect, which
 * both of those platforms read directly. Fern reads the generated tree.
 * A component that one platform does not know about renders as nothing (or
 * as a build error), so the component names in the source are checked here
 * before they reach a platform.
 *
 * Run with: node scripts/check-components.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Directories scanned for article sources. */
const SOURCE_DIRS = ["devops", "kubernetes", "linux", "career"];

/** Single article files at the repository root. */
const SOURCE_FILES = ["README.mdx"];

/** The generated Fern tree. */
const FERN_DIR = "fern/docs";

/**
 * Components each platform understands.
 *
 * Documentation.AI and Mintlify read the article sources directly, so the
 * source has to satisfy both. Fern reads the generated tree.
 */
const SUPPORTED = {
  "documentation-ai": new Set([
    "Board",
    "Callout",
    "Card",
    "CodeBlock",
    "CodeGroup",
    "CollectionContent",
    "CollectionList",
    "Columns",
    "Expandable",
    "ExpandableGroup",
    "Files",
    "Icon",
    "Iframe",
    "Image",
    "Math",
    "Mermaid",
    "ParamField",
    "Request",
    "RequestExample",
    "Response",
    "ResponseExample",
    "ResponseField",
    "Step",
    "Steps",
    "Tab",
    "Tabs",
    "Update",
    "Video",
  ]),
  "mintlify": new Set([
    "Accordion",
    "AccordionGroup",
    "Callout",
    "Card",
    "CardGroup",
    "CodeGroup",
    "Columns",
    "Expandable",
    "Frame",
    "Note",
    "ParamField",
    "Request",
    "RequestExample",
    "Response",
    "ResponseExample",
    "ResponseField",
    "Step",
    "Steps",
    "Tab",
    "Tabs",
    "Tip",
    "Warning",
    "Check",
    "Info",
  ]),
  "fern": new Set([
    "Accordion",
    "AccordionGroup",
    "Aside",
    "Badge",
    "Button",
    "Callout",
    "Card",
    "CardGroup",
    "CodeBlock",
    "CodeBlocks",
    "EndpointRequest",
    "EndpointResponse",
    "EndpointSchema",
    "Files",
    "Frame",
    "Icon",
    "Note",
    "ParamField",
    "Prompt",
    "Schema",
    "Step",
    "Steps",
    "Tab",
    "Tabs",
    "Tip",
    "Warning",
    "Info",
    "Success",
    "Error",
    "Check",
    "Launch",
  ]),
};

/** Components that are only valid inside a fenced code block. */
const IGNORED = new Set(["KEY", "YOUR", "PUT", "NodePort", "NodeIP", "NFS", "br"]);

/**
 * Allowed values for enumerated attributes, per platform.
 *
 * A component can exist on a platform and still fail to build when one of
 * its enumerated attributes carries a value the platform does not know.
 * Documentation.AI, for example, accepts `<Callout kind="...">` but only
 * for a fixed set of kinds.
 */
const ENUM_ATTRS = {
  "documentation-ai": {
    Callout: { kind: ["info", "tip", "success", "alert", "danger"] },
  },
  "mintlify": {
    Callout: { kind: ["info", "tip", "success", "alert", "danger", "note", "warning"] },
  },
  "fern": {
    Callout: {
      intent: [
        "info",
        "note",
        "tip",
        "success",
        "check",
        "warning",
        "error",
        "launch",
      ],
    },
  },
};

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
      if (["node_modules", ".git", ".preview"].includes(entry.name)) continue;
      collect(path.join(target, entry.name), found);
    } else if (entry.name.endsWith(".mdx")) {
      found.push(path.join(ROOT, target, entry.name));
    }
  }
  return found;
}

/** Return the component names used in a file, ignoring fenced and inline code. */
function componentsIn(source) {
  const names = new Set();
  const lines = source.split("\n");
  let inFence = false;
  for (const line of lines) {
    const stripped = line.trim();
    if (stripped.startsWith("```") || stripped.startsWith("~~~")) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    // Inline code spans document component names; they are not components.
    const withoutInlineCode = line.replace(/`[^`]*`/g, "");
    for (const match of withoutInlineCode.matchAll(/<\/?([A-Z][A-Za-z0-9]*)/g)) {
      names.add(match[1]);
    }
  }
  return names;
}

const sources = [];
for (const dir of SOURCE_DIRS) collect(dir, sources);
for (const file of SOURCE_FILES) {
  const absolute = path.join(ROOT, file);
  if (fs.existsSync(absolute)) sources.push(absolute);
}
const fernFiles = collect(FERN_DIR);

let failures = 0;

/** Check a set of files against one platform's component list. */
function check(files, platform, label) {
  const supported = SUPPORTED[platform];
  const enums = ENUM_ATTRS[platform] ?? {};
  for (const file of files) {
    const source = fs.readFileSync(file, "utf8");
    for (const name of componentsIn(source)) {
      if (IGNORED.has(name) || supported.has(name)) continue;
      failures += 1;
      console.error(`FAIL ${label}: <${name}> is not supported in ${path.relative(ROOT, file)}`);
    }
    checkAttrValues(source, file, enums, label);
  }
}

/** Check the enumerated attribute values used in a file. */
function checkAttrValues(source, file, enums, label) {
  const lines = source.split("\n");
  let inFence = false;
  for (const line of lines) {
    const stripped = line.trim();
    if (stripped.startsWith("```") || stripped.startsWith("~~~")) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    for (const match of line.matchAll(/<([A-Z][A-Za-z0-9]*)((?:\s+[a-zA-Z-]+(?:=(?:"[^"]*"|'[^']*'|\{[^}]*\}))?)*)\s*\/?>/g)) {
      const [, name, attrs] = match;
      const rules = enums[name];
      if (!rules) continue;
      for (const [attr, allowed] of Object.entries(rules)) {
        const valueMatch = attrs.match(new RegExp(`\\b${attr}\\s*=\\s*"([^"]*)"`));
        if (!valueMatch) continue;
        if (allowed.includes(valueMatch[1])) continue;
        failures += 1;
        console.error(
          `FAIL ${label}: <${name} ${attr}="${valueMatch[1]}"> is not valid in ` +
            `${path.relative(ROOT, file)} (expected one of: ${allowed.join(", ")})`,
        );
      }
    }
  }
}

// The article sources must satisfy Documentation.AI and Mintlify, which both
// read them directly.
check(sources, "documentation-ai", "documentation.ai");
check(sources, "mintlify", "mintlify");

// The generated tree must satisfy Fern.
check(fernFiles, "fern", "fern");

console.log(
  failures === 0
    ? `components: ${sources.length} source pages and ${fernFiles.length} Fern pages use only supported components`
    : `components: ${failures} unsupported component(s)`,
);
process.exit(failures > 0 ? 1 : 0);
