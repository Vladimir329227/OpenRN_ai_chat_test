"""Remove the obsolete placeholder file from the Vector Store and File storage.

Deletes the known placeholder sample that was ingested during initial testing,
so the knowledge base contains only the curated legal documents.

Usage:
    python scripts/cleanup_vector_store.py
"""

from pathlib import Path

from openai import OpenAI

PLACEHOLDER_FILE_ID = "file-QhxUTeqdCBg94htkQSjwSW"


def load_env(path: Path) -> dict:
    env = {}
    if path.exists():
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
    client = OpenAI(api_key=env["OPENAI_API_KEY"])
    vector_store_id = env["OPENAI_VECTOR_STORE_ID"]

    try:
        client.vector_stores.files.delete(PLACEHOLDER_FILE_ID, vector_store_id=vector_store_id)
        print(f"Removed {PLACEHOLDER_FILE_ID} from vector store {vector_store_id}")
    except Exception as err:  # noqa: BLE001
        print(f"Vector store file delete skipped: {err}")

    try:
        client.files.delete(PLACEHOLDER_FILE_ID)
        print(f"Deleted underlying file {PLACEHOLDER_FILE_ID}")
    except Exception as err:  # noqa: BLE001
        print(f"File delete skipped: {err}")


if __name__ == "__main__":
    main()
