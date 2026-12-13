/**
 * Tier manifests — exactly what each paid tier ships (KAN-279, KAN-349).
 *
 * The manifest is the single source of truth for a bundle. The provisioner
 * copies these paths out of the source repo (default: sdachary/narad) into the
 * customer's private repo, so a tier can never drift from the code it claims to
 * ship: there is only one copy of the code, and the manifest names it.
 *
 * Binary and large assets are not copied — the embeddings model is 128 MiB and
 * belongs in a release, not in a git tree. `downloads` says where the customer
 * gets it instead.
 *
 * Guardrails (KAN-349): Enterprise tier includes the narad guardrail contract
 * (config/narad.json + daemon/gitops.py + daemon/immutable_core.py +
 * daemon/checkwatch.py + rules/guardrails.md) — the same architecture
 * enforcement that protects Vaya Labs facilities. Pro and Starter do not
 * include the daemon source, so guardrails are not shipped at those tiers.
 */

export const TIERS = ["starter", "pro", "enterprise"];

/** Paths never copied into a customer bundle, whatever the tier says. */
export const ALWAYS_EXCLUDED = [
  "__pycache__",
  ".git",
  ".venv",
  "node_modules",
  ".pytest_cache",
  "finance-embeddings",
];

/**
 * Files inside an excluded directory that still ship. The model itself is
 * excluded (128 MiB, and it is a release download), but the Dockerfile copies
 * the directory, so the directory has to exist in the build context — a
 * fresh clone has only the README.
 */
export const EXCEPTION_FILES = ["finance-embeddings/README.md"];

/**
 * Docs every customer bundle gets, source path -> path inside the bundle.
 * SETUP.md sits at the root because that is where a buyer looks first.
 */
export const CUSTOMER_DOCS = {
  "docs/SETUP.md": "SETUP.md",
  "docs/TEMPLATE_AUTHORING.md": "docs/TEMPLATE_AUTHORING.md",
  "docs/SECURITY.md": "docs/SECURITY.md",
};

const STARTER_DIRS = ["daemon/plugins/notion_templates", "daemon/plugins/notion_export"];
const STARTER_FILES = ["daemon/plugins/notion_exporter.py"];

export const TIER_MANIFEST = {
  starter: {
    title: "Starter",
    price_inr: 9999,
    price_usd: 119,
    period_days: 365,
    summary: "Notion exporter + 3 templates + deployment guide",
    dirs: STARTER_DIRS,
    files: STARTER_FILES,
    downloads: [],
    notes: [
      "The Notion exporter plugin, three templates with their JSON schemas, and the PDF preview renderer.",
      "Runs on the narad runtime image; drop the plugin directory into it.",
      "Templates: finance_dashboard, gst_compliance, career_tracker.",
    ],
  },
  pro: {
    title: "Pro",
    price_inr: 29999,
    price_usd: 359,
    period_days: 365,
    summary: "Starter + finance embeddings model + sampada integration pattern",
    dirs: STARTER_DIRS,
    files: [...STARTER_FILES, "daemon/plugins/finance_embeddings.py", "docs/EMBEDDINGS.md"],
    downloads: [
      {
        name: "finance-embeddings-v1",
        what: "model.onnx + tokenizer.json (128 MiB, ONNX CPU inference)",
        url: "https://github.com/sdachary/finance-embeddings/releases/tag/finance-embeddings@v1",
      },
    ],
    notes: [
      "Everything in Starter, plus the finance embeddings plugin and its model.",
      "The model is downloaded from the release, not committed to the bundle.",
      "The sampada integration pattern (semantic transaction search) lives in sampada PR #204.",
    ],
  },
  enterprise: {
    title: "Enterprise",
    price_inr: 99999,
    price_usd: 1199,
    period_days: 365,
    summary: "Pro + narad daemon + nisha workflows + white-label rights + architecture guardrails",
    dirs: [...STARTER_DIRS, "daemon", "config", "web", "observer_rs"],
    files: [
      ...STARTER_FILES,
      "daemon/plugins/finance_embeddings.py",
      "docs/EMBEDDINGS.md",
      "Dockerfile",
      "docker-compose.yml",
      "requirements.txt",
      "pyproject.toml",
      ".env.example",
      // The Dockerfile copies this directory, so the directory has to be in
      // the bundle. The model itself is not — it is a release download.
      "finance-embeddings/README.md",
      // Guardrail contract (KAN-349)
      "config/narad.json",
      "daemon/gitops.py",
      "daemon/immutable_core.py",
      "daemon/checkwatch.py",
      "rules/guardrails.md",
    ],
    downloads: [
      {
        name: "finance-embeddings-v1",
        what: "model.onnx + tokenizer.json (128 MiB, ONNX CPU inference)",
        url: "https://github.com/sdachary/finance-embeddings/releases/tag/finance-embeddings@v1",
      },
    ],
    notes: [
      "Everything in Pro, plus the narad daemon source, its config, the dashboard shell and the nisha workflows.",
      "Architecture guardrails: the config/narad.json contract (merge tiers, blast-radius caps, protected paths, cost class) ships with this tier.",
      "White-label rights: rename the product in your deployment.",
      "The embeddings model is still a release download, not a committed file.",
      "Architecture guardrails (KAN-349): the same contract that protects Vaya Labs facilities — config/narad.json (merge_tiers A/B/C, caps, model_allowlist, protected_paths/files), enforced by daemon/gitops.py (merge windows, blast-radius caps, protected-path gate), daemon/immutable_core.py (pre-push diff rejection on core paths), daemon/checkwatch.py (auto-merge watch for Tier A repos), and rules/guardrails.md (never/always/self-improve). Enterprise customers receive the full contract and enforcement code; Pro and Starter do not ship the daemon source.",
    ],
  },
};

/** Every path a tier ships, dirs and files together. */
export function tierPaths(tier) {
  const spec = TIER_MANIFEST[tier];
  if (!spec) return [];
  return [...spec.dirs, ...spec.files];
}

/** True when a source path belongs to the tier bundle. */
export function inTier(path, tier) {
  const spec = TIER_MANIFEST[tier];
  if (!spec) return false;
  if (excluded(path)) return false;
  if (spec.files.includes(path)) return true;
  return spec.dirs.some((dir) => path === dir || path.startsWith(`${dir}/`));
}

/** Paths that are never copied into a customer bundle, whatever the tier says. */
export function excluded(path) {
  if (EXCEPTION_FILES.includes(path)) return false;
  return ALWAYS_EXCLUDED.some(
    (part) => path === part || path.startsWith(`${part}/`) || path.includes(`/${part}/`),
  );
}

/**
 * MANIFEST.md — the manifest as the customer reads it: every file the bundle
 * contains, the tier it was bought at, and what else the tier needs.
 */
export function manifestMarkdown(tier, shipped) {
  const spec = TIER_MANIFEST[tier];
  const lines = [
    `# Narad ${spec.title} — what is in this repo`,
    "",
    `Tier: **${spec.title}** ($${spec.price_usd}) — ${spec.summary}`,
    "",
    "This file is generated from the tier manifest, so it cannot drift from what",
    "was actually copied. Every path below is in the repo.",
    "",
    "## Contents",
    "",
  ];
  for (const path of shipped) lines.push(`- \`${path}\``);
  lines.push("", "## Also in this repo", "");
  lines.push("- `SETUP.md` — install and first publish.");
  lines.push("- `LICENSE_KEY.txt` — your licence key and token.");
  lines.push("- `MANIFEST.md` — this file.");
  lines.push("- `LICENSE` — the source-available licence these files are under.");
  lines.push("- `docs/TEMPLATE_AUTHORING.md` — add your own template.");
  lines.push("- `docs/SECURITY.md` — what the code guarantees.");
  if (spec.downloads.length) {
    lines.push("", "## Downloads (not in the repo)", "");
    for (const item of spec.downloads) {
      lines.push(`- **${item.name}** — ${item.what}`);
      lines.push(`  - ${item.url}`);
    }
  }
  if (spec.notes.length) {
    lines.push("", "## Notes", "");
    for (const note of spec.notes) lines.push(`- ${note}`);
  }
  return `${lines.join("\n")}\n`;
}