import { Router } from "express";
import { consult, type ConsultOptions } from "../services/consultant";
import { mapCitationsToSources, sanitizeAnswerText } from "../services/citations";
import {
  passesModeration,
  isUaeLegalTopic,
  ensureDisclaimer,
  REFUSAL_OFF_TOPIC,
  REFUSAL_MODERATION,
} from "../services/guardrails";
import { DISCLAIMER } from "../prompts/system";
import { optionalAuth } from "../middleware/auth";
import { findFile, getUserVectorStoreId } from "../store/userFiles";
import { routeMessage } from "../services/triage";
import { answerTypicalFaq } from "../services/faqAnswer";
import { isIntakeActive, intakeHandoffOpener, handleIntakeTurn } from "../store/intake";

export const chatRouter = Router();

chatRouter.post("/chat", optionalAuth, async (req, res) => {
  const { message, conversationId, attachments } = req.body ?? {};

  if (typeof message !== "string" || message.trim().length === 0) {
    return res.status(400).json({ error: "Field 'message' is required and must be a non-empty string." });
  }
  if (message.length > 4000) {
    return res.status(400).json({ error: "Field 'message' is too long (max 4000 characters)." });
  }

  // Resolve attachments (only for authenticated users; ids must belong to them).
  const opts: ConsultOptions = {};
  let hasAttachments = false;
  if (req.user && Array.isArray(attachments) && attachments.length > 0) {
    const imageFileIds: string[] = [];
    const docFileIds: string[] = [];
    for (const id of attachments) {
      if (typeof id !== "string") continue;
      const f = findFile(req.user.email, id);
      if (!f) continue;
      if (f.kind === "image") imageFileIds.push(f.id);
      else docFileIds.push(f.id);
    }
    if (imageFileIds.length) opts.imageFileIds = imageFileIds;
    if (docFileIds.length) opts.docFileIds = docFileIds;
    hasAttachments = imageFileIds.length + docFileIds.length > 0;
  }

  // Always search the user's personal library too, if they have one.
  if (req.user) {
    const userStore = getUserVectorStoreId(req.user.email);
    if (userStore) opts.vectorStoreIds = [userStore];
  }

  try {
    // Layer 1: moderation
    if (!(await passesModeration(message))) {
      return res.json({ answer: REFUSAL_MODERATION, sources: [], refused: true });
    }

    const intakeActive = isIntakeActive(conversationId);

    // Continue Will intake if already in progress (preserve conversation flow).
    if (intakeActive) {
      const turn = handleIntakeTurn(conversationId, message);
      return res.json({
        answer: ensureDisclaimer(turn.answer),
        sources: [],
        refused: false,
        conversationId: turn.conversationId,
      });
    }

    // With attachments: keep prior behaviour — always consult with vision/docs + stores.
    if (hasAttachments) {
      const result = await consult(message, conversationId, opts);
      const sources = mapCitationsToSources(result.citations);
      const answer = ensureDisclaimer(sanitizeAnswerText(result.answer));
      return res.json({
        answer,
        sources,
        refused: false,
        conversationId: result.responseId,
      });
    }

    // Layer 2+3: topic check, then triage. If topic classifier is too strict but the
    // message matches a firm FAQ, still answer (typical) instead of refusing.
    const onTopic = await isUaeLegalTopic(message);
    const triage = await routeMessage(message);

    if (!onTopic && !(triage.route === "typical" && triage.faqId)) {
      return res.json({ answer: REFUSAL_OFF_TOPIC, sources: [], refused: true });
    }

    if (triage.route === "typical" && triage.faqId) {
      const answer = await answerTypicalFaq(message, triage.faqId);
      return res.json({
        answer,
        sources: [],
        refused: false,
        conversationId: conversationId || undefined,
      });
    }

    if (triage.route === "complex") {
      const handoff = intakeHandoffOpener(conversationId, message);
      return res.json({
        answer: ensureDisclaimer(handoff.answer),
        sources: [],
        refused: false,
        conversationId: handoff.conversationId,
      });
    }

    // simple → RAG consult (KB citations when the model finds them useful)
    const result = await consult(message, conversationId, opts);
    const sources = mapCitationsToSources(result.citations);
    const answer = ensureDisclaimer(sanitizeAnswerText(result.answer));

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
