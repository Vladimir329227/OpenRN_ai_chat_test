/**
 * Evaluate FAQ answers vs JLC gold standard (1–10).
 *
 * Usage:
 *   npx tsx scripts/eval_jlc_faq.ts --phase baseline
 *   npx tsx scripts/eval_jlc_faq.ts --phase after
 *   npx tsx scripts/eval_jlc_faq.ts --phase report
 */
import fs from "fs";
import path from "path";
import { openai, config } from "../src/config/openai";
import { consult } from "../src/services/consultant";
import { isUaeLegalTopic, ensureDisclaimer } from "../src/services/guardrails";
import { sanitizeAnswerText } from "../src/services/citations";

const ROOT = path.join(process.cwd(), "data", "jlc");
const SAMPLE_PATH = path.join(ROOT, "eval_sample.json");

interface FaqItem {
  id: string;
  section: string;
  question: string;
  answer: string;
}

interface EvalRow {
  id: string;
  question: string;
  gold: string;
  answer: string;
  refused: boolean;
  route?: string;
  score?: number;
  judgeNote?: string;
}

function loadSample(): FaqItem[] {
  return JSON.parse(fs.readFileSync(SAMPLE_PATH, "utf-8")) as FaqItem[];
}

async function runBaseline(sample: FaqItem[]): Promise<EvalRow[]> {
  const rows: EvalRow[] = [];
  for (const item of sample) {
    console.log(`[baseline] ${item.id}: ${item.question.slice(0, 70)}...`);
    const onTopic = await isUaeLegalTopic(item.question);
    if (!onTopic) {
      rows.push({
        id: item.id,
        question: item.question,
        gold: item.answer,
        answer: "(REFUSED as off-topic by classifier)",
        refused: true,
        route: "refused",
      });
      continue;
    }
    const result = await consult(item.question);
    const answer = ensureDisclaimer(sanitizeAnswerText(result.answer));
    rows.push({
      id: item.id,
      question: item.question,
      gold: item.answer,
      answer,
      refused: false,
      route: "simple_consult",
    });
  }
  return rows;
}

async function runAfter(sample: FaqItem[]): Promise<EvalRow[]> {
  const { routeMessage } = await import("../src/services/triage");
  const { answerTypicalFaq } = await import("../src/services/faqAnswer");
  const { handleIntakeTurn, startIntake } = await import("../src/store/intake");

  const rows: EvalRow[] = [];
  for (const item of sample) {
    console.log(`[after] ${item.id}: ${item.question.slice(0, 70)}...`);
    const onTopic = await isUaeLegalTopic(item.question);
    if (!onTopic) {
      rows.push({
        id: item.id,
        question: item.question,
        gold: item.answer,
        answer: "(REFUSED as off-topic by classifier)",
        refused: true,
        route: "refused",
      });
      continue;
    }

    const triage = await routeMessage(item.question);
    let answer = "";
    if (triage.route === "typical" && triage.faqId) {
      answer = await answerTypicalFaq(item.question, triage.faqId);
    } else if (triage.route === "complex") {
      const conv = `eval-${item.id}`;
      startIntake(conv);
      const turn = handleIntakeTurn(conv, item.question);
      answer = turn.answer;
    } else {
      const result = await consult(item.question);
      answer = ensureDisclaimer(sanitizeAnswerText(result.answer));
    }
    rows.push({
      id: item.id,
      question: item.question,
      gold: item.answer,
      answer,
      refused: false,
      route: triage.route,
    });
  }
  return rows;
}

async function scoreRow(row: EvalRow): Promise<EvalRow> {
  if (row.refused) {
    return { ...row, score: 1, judgeNote: "Refused / no substantive answer" };
  }
  const prompt = `You grade an AI legal FAQ answer against a gold-standard firm answer.

Gold answer:
"""
${row.gold}
"""

AI answer:
"""
${row.answer}
"""

Score 1-10 for factual alignment with the gold answer (key facts, timelines, fees if any, yes/no conclusions). Language may differ. Penalize invented facts, missing critical points, or contradictions. Do not reward verbose unrelated law lectures.

Reply with JSON only: {"score": <1-10>, "note": "<one short sentence>"}`;

  const response = await openai.responses.create({
    model: config.classifierModel,
    instructions: "You are a strict factual grader. Output JSON only.",
    input: prompt,
  });
  const text = (response.output_text ?? "").trim();
  try {
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : text) as {
      score: number;
      note: string;
    };
    return {
      ...row,
      score: Math.max(1, Math.min(10, Number(parsed.score) || 1)),
      judgeNote: parsed.note || "",
    };
  } catch {
    return { ...row, score: 1, judgeNote: `Judge parse failed: ${text.slice(0, 120)}` };
  }
}

async function scoreAll(rows: EvalRow[]): Promise<EvalRow[]> {
  const out: EvalRow[] = [];
  for (const row of rows) {
    const scored = await scoreRow(row);
    console.log(`  ${row.id} -> ${scored.score}/10 (${scored.judgeNote})`);
    out.push(scored);
  }
  return out;
}

function avg(rows: EvalRow[]): number {
  const scores = rows.map((r) => r.score ?? 0);
  return scores.reduce((a, b) => a + b, 0) / (scores.length || 1);
}

function writeReport(baseline: EvalRow[], after: EvalRow[]): void {
  const byIdB = new Map(baseline.map((r) => [r.id, r]));
  const byIdA = new Map(after.map((r) => [r.id, r]));
  const ids = baseline.map((r) => r.id);

  let md = `# JLC FAQ evaluation report\n\n`;
  md += `Sample size: ${ids.length}\n\n`;
  md += `| ID | Baseline | After | Delta | Route(after) | Note(after) |\n`;
  md += `|----|----------|-------|-------|--------------|-------------|\n`;
  for (const id of ids) {
    const b = byIdB.get(id)!;
    const a = byIdA.get(id)!;
    const bs = b.score ?? 0;
    const as = a.score ?? 0;
    md += `| ${id} | ${bs} | ${as} | ${as - bs >= 0 ? "+" : ""}${as - bs} | ${a.route || ""} | ${(a.judgeNote || "").replace(/\|/g, "/")} |\n`;
  }
  md += `\n**Average baseline:** ${avg(baseline).toFixed(2)}\n`;
  md += `**Average after:** ${avg(after).toFixed(2)}\n`;
  md += `**Average delta:** ${(avg(after) - avg(baseline)).toFixed(2)}\n`;

  fs.writeFileSync(path.join(ROOT, "eval_report.md"), md, "utf-8");
  fs.writeFileSync(
    path.join(ROOT, "eval_scored.json"),
    JSON.stringify({ baseline, after }, null, 2),
    "utf-8"
  );
  console.log("\n" + md);
}

async function main(): Promise<void> {
  const phase = process.argv.includes("--phase")
    ? process.argv[process.argv.indexOf("--phase") + 1]
    : "baseline";

  const sample = loadSample();
  if (phase === "baseline") {
    const rows = await runBaseline(sample);
    const scored = await scoreAll(rows);
    fs.writeFileSync(path.join(ROOT, "eval_baseline.json"), JSON.stringify(scored, null, 2));
    console.log(`Baseline avg: ${avg(scored).toFixed(2)}`);
    return;
  }

  if (phase === "after") {
    const rows = await runAfter(sample);
    const scored = await scoreAll(rows);
    fs.writeFileSync(path.join(ROOT, "eval_after.json"), JSON.stringify(scored, null, 2));
    console.log(`After avg: ${avg(scored).toFixed(2)}`);
    const baselinePath = path.join(ROOT, "eval_baseline.json");
    if (fs.existsSync(baselinePath)) {
      const baseline = JSON.parse(fs.readFileSync(baselinePath, "utf-8")) as EvalRow[];
      writeReport(baseline, scored);
    }
    return;
  }

  if (phase === "report") {
    const baseline = JSON.parse(
      fs.readFileSync(path.join(ROOT, "eval_baseline.json"), "utf-8")
    ) as EvalRow[];
    const after = JSON.parse(
      fs.readFileSync(path.join(ROOT, "eval_after.json"), "utf-8")
    ) as EvalRow[];
    writeReport(baseline, after);
    return;
  }

  console.error("Unknown phase. Use --phase baseline|after|report");
  process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
