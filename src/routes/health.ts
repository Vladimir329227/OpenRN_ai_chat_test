import { Router } from "express";
import { config, hasKnowledgeBase } from "../config/openai";

export const healthRouter = Router();

healthRouter.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    answerModel: config.answerModel,
    classifierModel: config.classifierModel,
    knowledgeBaseConnected: hasKnowledgeBase,
  });
});
