"""Inspect the OpenAI Vector Store (RAG knowledge base) configured in .env.

Reads OPENAI_API_KEY and OPENAI_VECTOR_STORE_ID from the project's .env file,
then prints the vector store details, the files it contains, and a sample
semantic search to show what content is actually retrievable.

Usage:
    python scripts/inspect_rag.py
    python scripts/inspect_rag.py "your search query"
"""

import os
import sys
from pathlib import Path

from openai import OpenAI


def load_env(path: Path) -> dict:
    """Minimal .env parser (no extra dependencies)."""
    env = {}
    if not path.exists():
        return env
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        env[key.strip()] = value.strip().strip('"').strip("'")
    return env


def main() -> None:
    root = Path(__file__).resolve().parent.parent
    env = load_env(root / ".env")

    api_key = env.get("OPENAI_API_KEY") or os.environ.get("OPENAI_API_KEY")
    vector_store_id = env.get("OPENAI_VECTOR_STORE_ID") or os.environ.get("OPENAI_VECTOR_STORE_ID")

    if not api_key:
        sys.exit("OPENAI_API_KEY not found in .env")
    if not vector_store_id:
        sys.exit("OPENAI_VECTOR_STORE_ID not found in .env")

    client = OpenAI(api_key=api_key)

    print(f"Vector Store ID: {vector_store_id}\n")

    store = client.vector_stores.retrieve(vector_store_id)
    print("=== Vector Store ===")
    print(f"  name:        {store.name}")
    print(f"  status:      {store.status}")
    print(f"  file_counts: {store.file_counts}")
    print(f"  usage_bytes: {store.usage_bytes}")
    print()

    print("=== Files in the knowledge base ===")
    files = list(client.vector_stores.files.list(vector_store_id=vector_store_id))
    if not files:
        print("  (empty)")
    for i, vf in enumerate(files, 1):
        filename = "?"
        created = ""
        try:
            meta = client.files.retrieve(vf.id)
            filename = meta.filename
        except Exception as err:  # noqa: BLE001
            filename = f"<could not load name: {err}>"
        print(f"  {i}. {filename}")
        print(f"     file_id: {vf.id}")
        print(f"     status:  {vf.status}   usage_bytes: {getattr(vf, 'usage_bytes', '?')}")
    print()

    query = sys.argv[1] if len(sys.argv) > 1 else "working hours under UAE labour law"
    print(f'=== Sample semantic search: "{query}" ===')
    try:
        results = client.vector_stores.search(vector_store_id=vector_store_id, query=query)
        data = getattr(results, "data", []) or []
        if not data:
            print("  (no results)")
        for i, r in enumerate(data, 1):
            score = getattr(r, "score", None)
            fname = getattr(r, "filename", "?")
            print(f"\n  Result {i}  (score={score})  from {fname}")
            for part in getattr(r, "content", []) or []:
                text = getattr(part, "text", "")
                snippet = text.strip().replace("\n", " ")
                print(f"    {snippet[:300]}{'...' if len(snippet) > 300 else ''}")
    except Exception as err:  # noqa: BLE001
        print(f"  search not available: {err}")


if __name__ == "__main__":
    main()
