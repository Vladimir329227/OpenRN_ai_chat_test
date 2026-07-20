import fs from "fs";
import path from "path";
import { Router } from "express";
import { loadDocuments } from "../services/citations";

export const documentsRouter = Router();

const documentsDir = path.join(process.cwd(), "data", "documents");

/**
 * Serve knowledge-base document text for local citations (Dubai Courts judgments
 * and other offline sources). Only filenames registered in documents.json are exposed.
 */
documentsRouter.get("/documents/:filename", (req, res) => {
  const raw = req.params.filename || "";
  const filename = path.basename(decodeURIComponent(raw));
  if (!filename || filename !== path.basename(filename) || filename.includes("..")) {
    return res.status(400).json({ error: "Invalid filename." });
  }

  const docs = loadDocuments();
  const meta = docs.find((d) => d.filename.toLowerCase() === filename.toLowerCase());
  if (!meta) {
    return res.status(404).json({ error: "Document not in knowledge base catalog." });
  }

  const filePath = path.join(documentsDir, meta.filename);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: "Document file missing on disk." });
  }

  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Content-Disposition", `inline; filename="${meta.filename}"`);
  if (meta.title) res.setHeader("X-Document-Title", encodeURIComponent(meta.title));
  return res.sendFile(path.resolve(filePath));
});
