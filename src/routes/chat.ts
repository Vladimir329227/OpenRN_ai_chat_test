import { Router } from "express";
import { consult } from "../services/consultant";
import { mapCitationsToSources } from "../services/citations";
import {
  passesModeration,
  isUaeLegalTopic,
  ensureDisclaimer,
  REFUSAL_OFF_TOPIC,
  REFUSAL_MODERATION,
} from "../services/guardrails";
import { DISCLAIMER } from "../prompts/system";

export const chatRouter = Router();

chatRouter.post("/chat", async (req, res) => {
  const { message, conversationId } = req.body ?? {};

  if (typeof message !== "string" || message.trim().length === 0) {
    return res.status(400).json({ error: "Field 'message' is required and must be a non-empty string." });
  }
  if (message.length > 4000) {
    return res.status(400).json({ error: "Field 'message' is too long (max 4000 characters)." });
  }

  try {
    // Layer 1: moderation
    if (!(await passesModeration(message))) {
      return res.json({ answer: REFUSAL_MODERATION, sources: [], refused: true });
    }

    // Layer 2: topic guardrail
    if (!(await isUaeLegalTopic(message))) {
      return res.json({ answer: REFUSAL_OFF_TOPIC, sources: [], refused: true });
    }

    // RAG-grounded answer (Layer 3 guardrails live in the system instructions)
    const result = await consult(message, conversationId);

    // Layer 4: ensure the disclaimer is always present
    const answer = ensureDisclaimer(result.answer);
    const sources = mapCitationsToSources(result.citations);

    return res.json({
      answer,
      sources,
      refused: false,
      conversationId: result.responseId,
    });
  } catch (err) {
    console.error("Chat request failed:", err);
    return res.status(500).json({
      error: "An internal error occurred while processing your request.",
      disclaimer: DISCLAIMER,
    });
  }
});
