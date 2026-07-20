import { openai, config, hasKnowledgeBase } from "../config/openai";
import { SYSTEM_INSTRUCTIONS } from "../prompts/system";

export interface FileCitation {
  fileId?: string;
  filename?: string;
}

export interface ConsultResult {
  answer: string;
  responseId: string;
  citations: FileCitation[];
}

export interface ConsultOptions {
  /** Extra vector store ids to search in addition to the legal knowledge base. */
  vectorStoreIds?: string[];
  /** OpenAI file ids of images attached to this question (vision input). */
  imageFileIds?: string[];
  /** OpenAI file ids of documents attached to this question (input_file). */
  docFileIds?: string[];
}

/**
 * Calls the Responses API with the file_search tool so the model answers
 * grounded in the legal knowledge base (and the user's vector store), and
 * supports per-question attachments (images and documents).
 */
export async function consult(
  message: string,
  previousResponseId?: string,
  opts: ConsultOptions = {}
): Promise<ConsultResult> {
  const vectorStoreIds = [
    ...(hasKnowledgeBase ? [config.vectorStoreId] : []),
    ...(opts.vectorStoreIds ?? []),
  ].filter(Boolean);

  const tools =
    vectorStoreIds.length > 0
      ? [{ type: "file_search" as const, vector_store_ids: vectorStoreIds }]
      : [];

  // Build a multimodal user message: text + any image/document attachments.
  const content: any[] = [{ type: "input_text", text: message }];
  for (const fileId of opts.imageFileIds ?? []) {
    content.push({ type: "input_image", file_id: fileId });
  }
  for (const fileId of opts.docFileIds ?? []) {
    content.push({ type: "input_file", file_id: fileId });
  }

  const input =
    content.length > 1 ? [{ role: "user" as const, content }] : message;

  const response = await openai.responses.create({
    model: config.answerModel,
    instructions: SYSTEM_INSTRUCTIONS,
    input: input as any,
    tools,
    ...(previousResponseId ? { previous_response_id: previousResponseId } : {}),
  });

  return {
    answer: response.output_text ?? "",
    responseId: response.id,
    citations: extractCitations(response),
  };
}

/**
 * Pulls file_citation annotations out of the Responses API output so we can
 * map them to human-readable source links later.
 */
function extractCitations(response: any): FileCitation[] {
  const citations: FileCitation[] = [];
  const seen = new Set<string>();

  const add = (fileId?: string, filename?: string) => {
    const key = fileId || filename;
    if (!key || seen.has(key)) return;
    seen.add(key);
    citations.push({ fileId, filename });
  };

  for (const item of response.output ?? []) {
    if (item.type === "file_search_call") {
      for (const result of item.results ?? item.search_results ?? []) {
        add(result.file_id ?? result.fileId, result.filename ?? result.name);
      }
      continue;
    }

    if (item.type !== "message") continue;
    for (const content of item.content ?? []) {
      if (content.type !== "output_text") continue;
      for (const annotation of content.annotations ?? []) {
        if (annotation.type === "file_citation") {
          add(annotation.file_id, annotation.filename);
        }
      }
    }
  }

  return citations;
}
