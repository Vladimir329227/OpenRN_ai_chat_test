import path from "path";
import express from "express";
import cors from "cors";
import { config } from "./config/openai";
import { healthRouter } from "./routes/health";
import { chatRouter } from "./routes/chat";
import { authRouter } from "./routes/auth";
import { filesRouter } from "./routes/files";
import { documentsRouter } from "./routes/documents";

const app = express();

app.use(cors());
app.use(express.json({ limit: "1mb" }));

app.use("/api", healthRouter);
app.use("/api", chatRouter);
app.use("/api", authRouter);
app.use("/api", filesRouter);
app.use("/api", documentsRouter);

app.use(express.static(path.join(process.cwd(), "public")));

app.listen(config.port, () => {
  console.log(`UAE Legal AI Consultant API running on http://localhost:${config.port}`);
  console.log(`Demo UI:    http://localhost:${config.port}/`);
  console.log(`Health:     http://localhost:${config.port}/api/health`);
});
