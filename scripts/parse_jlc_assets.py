"""Parse JLC Response Guide + build will intake schema into data/jlc/."""
from __future__ import annotations

import json
import re
from pathlib import Path

GUIDE = Path(r"C:\Users\vaNov\Desktop\openRN_data\new\JLC Response Guide.txt")
OUT = Path(__file__).resolve().parents[1] / "data" / "jlc"
DOCS = Path(__file__).resolve().parents[1] / "data" / "documents"


def parse_faqs(text: str) -> list[dict]:
    text = text.replace("\r\n", "\n")
    section_pat = re.compile(r"\n([A-C])\.\s+([^\n]+)\n", re.M)
    parts = section_pat.split(text)
    faqs: list[dict] = []
    i = 1
    while i + 2 < len(parts):
        letter, title, body = parts[i], parts[i + 1].strip(), parts[i + 2]
        q_starts = list(re.finditer(r"(?m)^(\d+)\.\s+", body))
        for idx, m in enumerate(q_starts):
            num = int(m.group(1))
            start = m.end()
            end = q_starts[idx + 1].start() if idx + 1 < len(q_starts) else len(body)
            chunk = body[start:end].strip()
            qm = re.search(r"\?", chunk)
            if qm:
                question = re.sub(r"\s+", " ", chunk[: qm.end()].replace("\n", " ")).strip()
                answer = chunk[qm.end() :].strip()
            else:
                lines = chunk.split("\n")
                question = lines[0].strip()
                answer = "\n".join(lines[1:]).strip()
            answer = re.sub(r"[ \t]+\n", "\n", answer)
            answer = re.sub(r"\n{3,}", "\n\n", answer)
            answer = re.sub(r"[ \t]{2,}", " ", answer).strip()
            if not answer:
                continue
            faqs.append(
                {
                    "id": f"{letter}{num}",
                    "section": letter,
                    "sectionTitle": title,
                    "number": num,
                    "question": question,
                    "answer": answer,
                }
            )
        i += 3
    return faqs


def pick_sample(faqs: list[dict]) -> list[dict]:
    sample_ids: list[str] = []
    for sec, n in [("A", 10), ("B", 3), ("C", 2)]:
        sec_faqs = [f for f in faqs if f["section"] == sec]
        step = max(1, len(sec_faqs) // n)
        picked: list[str] = []
        for i in range(0, len(sec_faqs), step):
            if len(picked) >= n:
                break
            picked.append(sec_faqs[i]["id"])
        for f in sec_faqs:
            if len(picked) >= n:
                break
            if f["id"] not in picked:
                picked.append(f["id"])
        sample_ids.extend(picked[:n])
    by_id = {f["id"]: f for f in faqs}
    return [by_id[i] for i in sample_ids if i in by_id]


def will_intake() -> dict:
    return {
        "id": "will_questionnaire",
        "title": "UAE Will / estate planning intake",
        "handoffMessage": (
            "A qualified lawyer will take over your matter shortly. "
            "To prepare their review, please answer a few questions first."
        ),
        "completeMessage": (
            "Thank you. Your answers have been collected and will be passed "
            "to a qualified lawyer for review."
        ),
        "steps": [
            {
                "id": "client_info",
                "prompt": (
                    "Please share your details (and your spouse/partner if a Mirror Will): "
                    "full name, date of birth, nationality, country of domicile, religion, "
                    "phone, email, address, sex, and marital status."
                ),
                "fields": [
                    "surname",
                    "firstName",
                    "birthdate",
                    "nationality",
                    "countryOfDomicile",
                    "religion",
                    "phone",
                    "email",
                    "address",
                    "sex",
                    "maritalStatus",
                ],
            },
            {
                "id": "children",
                "prompt": (
                    "Do you have children? If yes, for each child please provide full name, "
                    "date of birth, and nationality. If none, say none."
                ),
                "fields": ["children"],
            },
            {
                "id": "executors",
                "prompt": (
                    "Who should be your executors/trustees? Please list primary and alternative "
                    "appointments (full name, DOB, nationality, relationship). It is recommended "
                    "to appoint a primary executor and two alternatives."
                ),
                "fields": ["executors"],
            },
            {
                "id": "specific_bequests",
                "prompt": (
                    "Are there any specific gifts/bequests (particular assets to particular people)? "
                    "If yes, describe each gift and the beneficiary (name, DOB, nationality, "
                    "relationship). If none, say none."
                ),
                "fields": ["specificBequests"],
            },
            {
                "id": "estate_distribution",
                "prompt": (
                    "How should the remainder of your estate be distributed? List beneficiaries "
                    "with relationship, percentage share, and age to inherit if relevant."
                ),
                "fields": ["estateDistribution"],
            },
            {
                "id": "guardians",
                "prompt": (
                    "If you have children under 21, who should be interim and permanent guardians "
                    "(name, DOB, nationality, relationship, and alternatives)? If not applicable, say N/A."
                ),
                "fields": ["interimGuardians", "permanentGuardians"],
            },
            {
                "id": "services_documents",
                "prompt": (
                    "Which services do you need (Single/Mirror UAE Will, Home Country Will, "
                    "Offshore Will, POA, Hiba if Abu Dhabi, attestations)? Which documents can you "
                    "provide (passport copies, Emirates ID, title deeds, proof of address)?"
                ),
                "fields": ["servicesRequired", "documentsAvailable"],
            },
        ],
    }


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    DOCS.mkdir(parents=True, exist_ok=True)
    faqs = parse_faqs(GUIDE.read_text(encoding="utf-8"))
    print(f"parsed faqs: {len(faqs)}")
    for sec in "ABC":
        print(f"  {sec}: {sum(1 for f in faqs if f['section'] == sec)}")

    (OUT / "faq.json").write_text(json.dumps(faqs, ensure_ascii=False, indent=2), encoding="utf-8")
    sample = pick_sample(faqs)
    (OUT / "eval_sample.json").write_text(
        json.dumps(sample, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print("sample:", [f["id"] for f in sample])

    header = (
        "TOPIC: jlc-response-guide\n"
        "JURISDICTION: UAE / Just Legal Consultancy FAQ\n"
        "LANGUAGE: en\n"
        "SOURCE: JLC Response Guide (firm FAQ for Wills, company, property)\n"
        "NOTE: Use as reference for typical client questions about Wills, POA, "
        "company incorporation, and UAE property services.\n\n"
    )
    parts = [header]
    for f in faqs:
        parts.append(f"Q ({f['id']}): {f['question']}\nA: {f['answer']}\n")
    guide_path = DOCS / "jlc-response-guide-en.txt"
    guide_path.write_text("\n".join(parts), encoding="utf-8")
    print(f"wrote {guide_path} ({guide_path.stat().st_size} bytes)")

    (OUT / "will_intake.json").write_text(
        json.dumps(will_intake(), ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print("wrote will_intake.json")


if __name__ == "__main__":
    main()
