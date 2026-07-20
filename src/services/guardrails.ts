import { openai, config } from "../config/openai";
import { DISCLAIMER, TOPIC_CLASSIFIER_INSTRUCTIONS } from "../prompts/system";

/**
 * Layer 1: Moderation API. Returns true when the input is safe to process.
 * Fails open (allows) on transient errors so the service stays available,
 * since the topic classifier and system instructions are additional barriers.
 */
export async function passesModeration(text: string): Promise<boolean> {
  try {
    const result = await openai.moderations.create({
      model: "omni-moderation-latest",
      input: text,
    });
    return !result.results[0]?.flagged;
  } catch (err) {
    console.warn("Moderation check failed, allowing by default:", err);
    return true;
  }
}

/**
 * Layer 2: Topic classifier. A cheap LLM call that decides whether the
 * message is a UAE-law question before we engage the main (more expensive)
 * model with file_search.
 */
export async function isUaeLegalTopic(message: string): Promise<boolean> {
  try {
    const response = await openai.responses.create({
      model: config.classifierModel,
      instructions: TOPIC_CLASSIFIER_INSTRUCTIONS,
      input: message,
    });
    const verdict = (response.output_text ?? "").trim().toUpperCase();
    return verdict.startsWith("YES");
  } catch (err) {
    // Fail open so transient classifier errors do not block legitimate UAE questions.
    console.warn("Topic classification failed, allowing by default:", err);
    return true;
  }
}

/**
 * Layer 4: Output post-check. Guarantees the legal disclaimer is present in
 * every answer, appending it if the model omitted it.
 */
export function ensureDisclaimer(answer: string): string {
  const normalized = answer.toLowerCase();
  if (normalized.includes("not legal advice") || normalized.includes("disclaimer")) {
    return answer;
  }
  return `${answer.trim()}\n\n${DISCLAIMER}`;
}

export const REFUSAL_OFF_TOPIC =
  "I can only help with legal questions related to the law of the United Arab Emirates " +
  "(federal, the emirates, or free zones such as DIFC and ADGM). " +
  "Please ask a UAE-law question and I will be glad to help.";

export const REFUSAL_MODERATION =
  "I cannot help with this request. Please rephrase your question, keeping it to " +
  "legal matters under the law of the United Arab Emirates.";
