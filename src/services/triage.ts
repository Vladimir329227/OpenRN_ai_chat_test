import { openai, config } from "../config/openai";
import { loadFaqs } from "./faqAnswer";

export type RouteKind = "simple" | "typical" | "complex";

export interface TriageResult {
  route: RouteKind;
  faqId?: string;
  reason?: string;
}

/**
 * Classify a UAE-law question into simple / typical (FAQ) / complex (lawyer intake).
 */
export async function routeMessage(message: string): Promise<TriageResult> {
  const faqs = loadFaqs();
  // Compact catalog for matching (ids + questions only)
  const catalog = faqs.map((f) => `${f.id}: ${f.question}`).join("\n");

  const instructions = `You route messages for a UAE legal AI consultant.

Routes:
- "typical": the user asks something substantially the same as one FAQ in the catalog (Wills/POA, company, property service FAQs). Pick the best faqId.
- "simple": a general UAE-law information question that is NOT a close match to a catalog FAQ; can be answered from knowledge base / general explanation.
- "complex": case-specific advice, disputes, "call/send a lawyer", drafting a Will for their situation, personal estate planning with their facts, multi-party conflicts, or anything needing a human lawyer + intake questionnaire.

Rules:
- Prefer "typical" when an FAQ is clearly the same question (even if wording differs).
- Prefer "complex" if they ask to prepare/register a Will for them personally, share family/asset details for planning, or request a lawyer.
- Greetings alone → "simple".
- Output JSON only: {"route":"simple"|"typical"|"complex","faqId":"A12"|null,"reason":"short"}`;

  try {
    const response = await openai.responses.create({
      model: config.classifierModel,
      instructions,
      input: `FAQ CATALOG:\n${catalog}\n\nUSER MESSAGE:\n${message}`,
    });
    const text = (response.output_text ?? "").trim();
    const match = text.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(match ? match[0] : text) as {
      route?: string;
      faqId?: string | null;
      reason?: string;
    };
    let route = (parsed.route || "simple").toLowerCase() as RouteKind;
    if (route !== "simple" && route !== "typical" && route !== "complex") {
      route = "simple";
    }
    let faqId = parsed.faqId || undefined;
    if (route === "typical") {
      if (!faqId || !faqs.some((f) => f.id.toLowerCase() === String(faqId).toLowerCase())) {
        // fallback: keep typical only with valid id, else simple
        route = "simple";
        faqId = undefined;
      }
    } else {
      faqId = undefined;
    }
    return { route, faqId: faqId || undefined, reason: parsed.reason };
  } catch (err) {
    console.warn("Triage failed, defaulting to simple:", err);
    return { route: "simple", reason: "triage_error" };
  }
}
