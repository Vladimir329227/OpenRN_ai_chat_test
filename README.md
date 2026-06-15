# UAE Legal AI Consultant

Backend API for an AI legal consultant focused on the law of the United Arab Emirates.
Built on the **OpenAI Responses API** with cloud **RAG** (File Search + Vector Stores),
multi-layer guardrails that keep the assistant on-topic, and source links to the official
legal documents it cites.

The frontend is intended to be built separately; this repo ships a minimal demo page
(`public/index.html`) to verify the flow end to end.

## How it works

```
User -> POST /api/chat
        -> Layer 1: Moderation API (block harmful input)
        -> Layer 2: Topic classifier (cheap model: is this a UAE-law question?)
        -> Responses API + file_search over the Vector Store (RAG)
        -> Layer 3: developer instructions (grounding, refusals, prompt-injection)
        -> Layer 4: ensure legal disclaimer is present
        -> map file citations to official source links
   <- { answer, sources, refused, conversationId }
```

Why these choices:

- **Responses API**, not the Assistants API (Assistants is deprecated, sunset 26 Aug 2026).
- **File Search + Vector Stores** is OpenAI's managed/cloud RAG: it chunks, embeds, indexes,
  and searches your documents and returns citations, so no separate vector database is needed.

## Project structure

```
src/
  config/openai.ts       OpenAI client + configuration
  prompts/system.ts      Developer instructions, classifier prompt, disclaimer
  services/
    guardrails.ts        Moderation, topic classifier, disclaimer post-check
    consultant.ts        Responses API call with file_search + citation extraction
    citations.ts         Maps file_id annotations -> source links
  routes/
    chat.ts              POST /api/chat
    health.ts            GET /api/health
  server.ts              Express app
scripts/ingest.ts        Upload documents -> Vector Store
data/
  documents/             Put the legal source documents here (PDF/TXT)
  documents.json         Document metadata (title, official URL, jurisdiction, file_id)
public/index.html        Demo chat UI (stub)
```

## Setup

Requires Node.js 18+ and an OpenAI API key (pay-as-you-go billing; no ChatGPT subscription needed).

```bash
npm install
cp .env.example .env   # then edit .env and set OPENAI_API_KEY
```

## Build the knowledge base (RAG)

1. Add the official legal documents into `data/documents/` and list each one in
   `data/documents.json` with its `filename`, `title`, official `url`, and `jurisdiction`.
   A placeholder sample document is included so you can test the flow immediately.
   Recommended official sources:
   - Federal: https://uaelegislation.gov.ae
   - Dubai: https://dlp.dubai.gov.ae
   - Abu Dhabi: https://www.adjd.gov.ae
   - DIFC: https://www.difc.com/business/laws-and-regulations/legal-database
   - ADGM: https://www.adgm.com/legal-framework

2. Run the ingestion. It uploads the files, creates a Vector Store, indexes them,
   and writes the `fileId` of each document back into `data/documents.json`:

```bash
npm run ingest
```

3. Copy the printed `OPENAI_VECTOR_STORE_ID=vs_...` line into your `.env`.

> Re-run `npm run ingest` whenever laws are amended or you add documents, and update the
> metadata dates. The vector store ID is reused if it is already set in `.env`.

## Run

```bash
npm run dev      # development with auto-reload
# or
npm run build && npm start
```

- Demo UI: http://localhost:3000/
- Health:  http://localhost:3000/api/health

## API

`POST /api/chat`

Request:

```json
{ "message": "What are the standard working hours under UAE labour law?", "conversationId": "optional-previous-response-id" }
```

Response:

```json
{
  "answer": "…answer text including a disclaimer…",
  "sources": [{ "title": "Federal Decree-Law No. 33 of 2021…", "url": "https://…", "jurisdiction": "Federal" }],
  "refused": false,
  "conversationId": "resp_…"
}
```

Pass the returned `conversationId` back on the next request to keep conversation context
(it maps to the Responses API `previous_response_id`).

## Demo UI (public/index.html)

The demo page is a self-contained client. Notable features:

- Sign-in modal on first visit: Continue with Google, Continue with email, or
  Continue without an account (guest). The choice is saved in `localStorage`; use the
  user card (bottom-left) to sign out.
- Conversation history ("Recents") is stored client-side in `localStorage`, namespaced
  per signed-in email (guests share a `guest` bucket). Click an item to reopen it, or the
  "x" to delete it. For production, move this to a backend database keyed to the user.
- Google sign-in: set `GOOGLE_CLIENT_ID` near the top of the `<script>` in
  `public/index.html` to your OAuth Web Client ID from the Google Cloud Console. Without it,
  the Google button shows a hint and you can use email/guest. The demo decodes the Google
  JWT client-side; for production, verify the token on the server.

### Prefilled question via GET request

You can deep-link a question into the chat using a query parameter. After the user has
chosen how to sign in, the question is placed in the composer and sent automatically:

```
http://localhost:3000/?q=What%20are%20the%20standard%20working%20hours%20under%20UAE%20labour%20law%3F
```

- `q` (or `question`): the text to ask.
- `send=0`: optional, only prefills the input without auto-sending, e.g. `?q=...&send=0`.

The URL is cleaned after reading so a page refresh does not resend the question.

## Cost notes

OpenAI is usage-based (no subscription). Main cost drivers: model tokens, the topic
classifier (a cheap model), File Search tool calls (~$2.50 / 1k calls), and vector store
storage ($0.10/GB/day, first 1 GB free). Moderation is free.

## Important

- Keep your API key only in `.env` (git-ignored). Never commit it.
- This assistant provides general legal information, not legal advice. Every answer includes
  a disclaimer. The Arabic original of a UAE law prevails over English translations.
