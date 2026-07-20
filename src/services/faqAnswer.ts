import fs from "fs";
import path from "path";
import { openai, config } from "../config/openai";
import { ensureDisclaimer } from "./guardrails";

export interface FaqItem {
  id: string;
  section: string;
  sectionTitle?: string;
  number?: number;
  question: string;
  answer: string;
}

let faqCache: FaqItem[] | null = null;

export function loadFaqs(): FaqItem[] {
  if (faqCache) return faqCache;
  const p = path.join(process.cwd(), "data", "jlc", "faq.json");
  faqCache = JSON.parse(fs.readFileSync(p, "utf-8")) as FaqItem[];
  return faqCache;
}

export function getFaqById(id: string): FaqItem | undefined {
  return loadFaqs().find((f) => f.id.toLowerCase() === id.toLowerCase());
}

/**
 * Answer in the user's language using the gold FAQ text as the sole factual source.
 */
export async function answerTypicalFaq(userQuestion: string, faqId: string): Promise<string> {
  const faq = getFaqById(faqId);
  if (!faq) {
    return ensureDisclaimer(
      "I found a related topic but could not load the firm FAQ entry. Please rephrase your question or ask a lawyer for a tailored review."
    );
  }

  const response = await openai.responses.create({
    model: config.answerModel,
    instructions: `You answer client FAQs for a UAE legal consultancy.
Use ONLY the REFERENCE ANSWER below for facts, fees, timelines, and conclusions.
Rewrite clearly in the same language as the user's question.
Do not invent laws, article numbers, or prices not present in the reference.
Do not mention internal FAQ ids or that you are reading a script.
Keep the meaning faithful to the reference.
End with a brief general-information disclaimer (not legal advice).`,
    input: [
      {
        role: "user",
        content: [
          {
            type: "input_text",
            text: `USER QUESTION:\n${userQuestion}\n\nREFERENCE ANSWER:\n${faq.answer}`,
          },
        ],
      },
    ],
  });

  return ensureDisclaimer((response.output_text ?? "").trim() || faq.answer);
}
