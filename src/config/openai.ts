import OpenAI from "openai";
import dotenv from "dotenv";

dotenv.config();

const apiKey = process.env.OPENAI_API_KEY;

if (!apiKey) {
  throw new Error(
    "OPENAI_API_KEY is not set. Copy .env.example to .env and add your OpenAI API key."
  );
}

export const openai = new OpenAI({ apiKey });

export const config = {
  answerModel: process.env.OPENAI_ANSWER_MODEL || "gpt-4o",
  classifierModel: process.env.OPENAI_CLASSIFIER_MODEL || "gpt-4o-mini",
  vectorStoreId: process.env.OPENAI_VECTOR_STORE_ID || "",
  port: parseInt(process.env.PORT || "3000", 10),
};

export const hasKnowledgeBase = Boolean(config.vectorStoreId);
