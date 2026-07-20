/**
 * Import Dubai Courts judgment .txt files from openRN_data into Open RN
 * data/documents/ + data/documents.json (local citation URLs).
 *
 * Usage: npx tsx scripts/import_dubai_courts.ts
 */
import fs from "fs";
import path from "path";
import type { DocumentMeta } from "../src/services/citations";

const OPENRN_DATA = process.env.OPENRN_DATA_ROOT
  || path.join(process.env.USERPROFILE || process.env.HOME || "", "Desktop", "openRN_data");

const DATASET_ROOT = path.join(OPENRN_DATA, "dataset");
const DOCUMENTS_DIR = path.join(process.cwd(), "data", "documents");
const DOCUMENTS_JSON = path.join(process.cwd(), "data", "documents.json");

/** Only topics with usable judgment .txt on disk. */
const TOPIC_MAP: Record<
  string,
  { topic: string; topicLabel: string; note: string; namePrefix: string }
> = {
  "01_family_law": {
    topic: "family-capacity-proxy",
    topicLabel: "family-capacity-proxy",
    note:
      "Personal-status judgments are not published on Dubai Courts; this folder is a مدني + أهلية (legal capacity) proxy, not أحوال شخصية.",
    namePrefix: "civil",
  },
  "06_real_estate_purchase": {
    topic: "real-estate",
    topicLabel: "real-estate",
    note: "Dubai Courts real-estate (عقاري) judgments filtered by keyword بيع (sale).",
    namePrefix: "re",
  },
};

interface DecisionMeta {
  case_year?: string;
  case_subtype_code?: string;
  case_serial_number?: string;
  decision_number?: string;
  url?: string;
  topic_id?: string;
}

function loadDocumentsJson(): DocumentMeta[] {
  if (!fs.existsSync(DOCUMENTS_JSON)) return [];
  return JSON.parse(fs.readFileSync(DOCUMENTS_JSON, "utf-8")) as DocumentMeta[];
}

function saveDocumentsJson(docs: DocumentMeta[]): void {
  fs.writeFileSync(DOCUMENTS_JSON, JSON.stringify(docs, null, 2) + "\n", "utf-8");
}

function buildHeader(cfg: (typeof TOPIC_MAP)[string], meta: DecisionMeta): string {
  const year = meta.case_year || "?";
  const subtype = meta.case_subtype_code || "?";
  const serial = meta.case_serial_number || "?";
  const decision = meta.decision_number || "?";
  return [
    `TOPIC: ${cfg.topicLabel}`,
    `JURISDICTION: Dubai Courts`,
    `CASE: ${year} / ${subtype} / ${serial}`,
    `DECISION: ${decision}`,
    `LANGUAGE: ar`,
    `SOURCE_ID: dc.gov.ae VerdictPreview (offline)`,
    `NOTE: ${cfg.note}`,
    "",
  ].join("\n");
}

function outFilename(cfg: (typeof TOPIC_MAP)[string], meta: DecisionMeta): string {
  const year = meta.case_year || "0000";
  const subtype = meta.case_subtype_code || "0";
  const serial = meta.case_serial_number || "0";
  const decision = meta.decision_number || "0";
  return `dc-${year}-${cfg.namePrefix}-${subtype}-${serial}-d${decision}.txt`;
}

function titleFor(cfg: (typeof TOPIC_MAP)[string], meta: DecisionMeta): string {
  const year = meta.case_year || "?";
  const subtype = meta.case_subtype_code || "?";
  const serial = meta.case_serial_number || "?";
  const decision = meta.decision_number || "?";
  if (cfg.topic === "family-capacity-proxy") {
    return `Dubai Courts judgment ${year}/${subtype}/${serial} decision ${decision} (civil / legal capacity أهلية — not personal status)`;
  }
  return `Dubai Courts real-estate judgment ${year}/${subtype}/${serial} decision ${decision}`;
}

function parseCaseDir(dirName: string): { year: string; subtype: string; serial: string } | null {
  // e.g. 2026_11_1011 or 2026_18_10
  const m = /^(\d{4})_(\d+)_(\d+)$/.exec(dirName);
  if (!m) return null;
  return { year: m[1], subtype: m[2], serial: m[3] };
}

function importTopic(topicId: string, cfg: (typeof TOPIC_MAP)[string]): DocumentMeta[] {
  const topicRoot = path.join(DATASET_ROOT, topicId);
  if (!fs.existsSync(topicRoot)) {
    console.warn(`Skip ${topicId}: folder not found at ${topicRoot}`);
    return [];
  }

  const imported: DocumentMeta[] = [];
  const caseDirs = fs
    .readdirSync(topicRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);

  for (const caseDir of caseDirs) {
    const casePath = path.join(topicRoot, caseDir);
    const parsed = parseCaseDir(caseDir);
    const txtFiles = fs
      .readdirSync(casePath)
      .filter((f) => /^decision_\d+\.txt$/i.test(f));

    if (txtFiles.length === 0) continue; // stub folder

    for (const txtName of txtFiles) {
      const decisionNum = txtName.replace(/^decision_/i, "").replace(/\.txt$/i, "");
      const jsonPath = path.join(casePath, `decision_${decisionNum}.json`);
      let meta: DecisionMeta = {};
      if (fs.existsSync(jsonPath)) {
        try {
          meta = JSON.parse(fs.readFileSync(jsonPath, "utf-8")) as DecisionMeta;
        } catch {
          meta = {};
        }
      }
      if (!meta.case_year && parsed) {
        meta.case_year = parsed.year;
        meta.case_subtype_code = parsed.subtype;
        meta.case_serial_number = parsed.serial;
      }
      meta.decision_number = meta.decision_number || decisionNum;

      const body = fs.readFileSync(path.join(casePath, txtName), "utf-8").trim();
      if (body.length < 200) {
        console.warn(`  skip short/empty ${caseDir}/${txtName}`);
        continue;
      }

      const filename = outFilename(cfg, meta);
      const header = buildHeader(cfg, meta);
      const outPath = path.join(DOCUMENTS_DIR, filename);
      fs.writeFileSync(outPath, header + body + "\n", "utf-8");

      imported.push({
        filename,
        title: titleFor(cfg, meta),
        url: `/api/documents/${encodeURIComponent(filename)}`,
        jurisdiction: "Dubai",
        language: "ar",
        topic: cfg.topic,
      });
      console.log(`  + ${filename}`);
    }
  }

  return imported;
}

function main(): void {
  console.log(`Source: ${DATASET_ROOT}`);
  console.log(`Target: ${DOCUMENTS_DIR}\n`);

  if (!fs.existsSync(DATASET_ROOT)) {
    console.error(`Dataset root not found: ${DATASET_ROOT}`);
    console.error("Set OPENRN_DATA_ROOT to your openRN_data folder.");
    process.exit(1);
  }

  fs.mkdirSync(DOCUMENTS_DIR, { recursive: true });

  const existing = loadDocumentsJson();
  // Remove previous Dubai Courts imports (re-import cleanly)
  const kept = existing.filter((d) => !d.filename.startsWith("dc-"));
  const removed = existing.length - kept.length;
  if (removed > 0) {
    console.log(`Removed ${removed} previous dc-* entries from documents.json`);
    for (const d of existing) {
      if (!d.filename.startsWith("dc-")) continue;
      const p = path.join(DOCUMENTS_DIR, d.filename);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
  }

  const allNew: DocumentMeta[] = [];
  for (const [topicId, cfg] of Object.entries(TOPIC_MAP)) {
    console.log(`Importing ${topicId}...`);
    allNew.push(...importTopic(topicId, cfg));
  }

  const merged = [...kept, ...allNew];
  saveDocumentsJson(merged);

  console.log(`\nDone: imported ${allNew.length} judgments.`);
  console.log(`documents.json now has ${merged.length} entries.`);
  console.log(`Next: npm run ingest`);
}

main();
