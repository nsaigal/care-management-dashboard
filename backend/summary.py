# summarize all unstructured notes from the patient fhir bundle

import json
import os
import sys
from typing import Dict, List, Tuple, Optional

from dotenv import load_dotenv
load_dotenv()

from openai import OpenAI

client = OpenAI(
    # This is the default and can be omitted
    api_key=os.environ.get("OPENAI_API_KEY"),
)

NOTE_RESOURCE_TYPES = {
    # Common FHIR resources carrying narrative/unstructured text
    'DiagnosticReport',
    'DocumentReference',
    'Observation',
    'Procedure',
    'Condition',
    'Encounter',
    'AllergyIntolerance',
    'ClinicalImpression',
    'CarePlan',
    'CareTeam',
}


def _safe_get_text(resource: Dict) -> List[Tuple[str, str]]:
    """Extract candidate unstructured text fields from a FHIR resource.

    Returns a list of (classifier, text), e.g., ("Observation.note", "...")
    """
    items: List[Tuple[str, str]] = []

    r_type = resource.get('resourceType') or 'Resource'

    # Most resources can contain `text.div` (FHIR narrative XHTML)
    text_block = resource.get('text', {})
    if isinstance(text_block, dict):
        div = text_block.get('div')
        if isinstance(div, str) and div.strip():
            items.append((f"{r_type}.text.div", _strip_html(div)))

    # Resource-specific common text fields
    if r_type == 'Observation':
        value_string = resource.get('valueString')
        if isinstance(value_string, str) and value_string.strip():
            items.append(("Observation.valueString", value_string.strip()))
        for note in resource.get('note', []) or []:
            if isinstance(note, dict):
                note_text = note.get('text')
                if isinstance(note_text, str) and note_text.strip():
                    items.append(("Observation.note", note_text.strip()))

    if r_type == 'Condition':
        for note in resource.get('note', []) or []:
            if isinstance(note, dict):
                note_text = note.get('text')
                if isinstance(note_text, str) and note_text.strip():
                    items.append(("Condition.note", note_text.strip()))

    if r_type == 'Procedure':
        for note in resource.get('note', []) or []:
            if isinstance(note, dict):
                note_text = note.get('text')
                if isinstance(note_text, str) and note_text.strip():
                    items.append(("Procedure.note", note_text.strip()))

    if r_type == 'Encounter':
        # diagnosis[].condition.display, reasonCode[].text, note[].text
        for diag in resource.get('diagnosis', []) or []:
            if isinstance(diag, dict):
                condition = diag.get('condition')
                if isinstance(condition, dict):
                    display = condition.get('display')
                    if isinstance(display, str) and display.strip():
                        items.append(("Encounter.diagnosis.display", display.strip()))
        for reason in resource.get('reasonCode', []) or []:
            if isinstance(reason, dict):
                reason_text = reason.get('text')
                if isinstance(reason_text, str) and reason_text.strip():
                    items.append(("Encounter.reasonCode.text", reason_text.strip()))
        for note in resource.get('note', []) or []:
            if isinstance(note, dict):
                note_text = note.get('text')
                if isinstance(note_text, str) and note_text.strip():
                    items.append(("Encounter.note", note_text.strip()))

    if r_type == 'DiagnosticReport':
        conclusion = resource.get('conclusion')
        if isinstance(conclusion, str) and conclusion.strip():
            items.append(("DiagnosticReport.conclusion", conclusion.strip()))
        for code in resource.get('conclusionCode', []) or []:
            if isinstance(code, dict):
                code_text = code.get('text')
                if isinstance(code_text, str) and code_text.strip():
                    items.append(("DiagnosticReport.conclusionCode.text", code_text.strip()))

    if r_type == 'DocumentReference':
        description = resource.get('description')
        if isinstance(description, str) and description.strip():
            items.append(("DocumentReference.description", description.strip()))
        for content in resource.get('content', []) or []:
            if isinstance(content, dict):
                attachment = content.get('attachment')
                if isinstance(attachment, dict):
                    title = attachment.get('title')
                    if isinstance(title, str) and title.strip():
                        items.append(("DocumentReference.attachment.title", title.strip()))

    if r_type == 'ClinicalImpression':
        summary = resource.get('summary')
        if isinstance(summary, str) and summary.strip():
            items.append(("ClinicalImpression.summary", summary.strip()))

    if r_type == 'CarePlan':
        for note in resource.get('note', []) or []:
            if isinstance(note, dict):
                note_text = note.get('text')
                if isinstance(note_text, str) and note_text.strip():
                    items.append(("CarePlan.note", note_text.strip()))

    if r_type == 'AllergyIntolerance':
        for note in resource.get('note', []) or []:
            if isinstance(note, dict):
                note_text = note.get('text')
                if isinstance(note_text, str) and note_text.strip():
                    items.append(("AllergyIntolerance.note", note_text.strip()))

    if r_type == 'CareTeam':
        name = resource.get('name')
        if isinstance(name, str) and name.strip():
            items.append(("CareTeam.name", name.strip()))

    # Deduplicate, keep order
    dedup: List[Tuple[str, str]] = []
    seen = set()
    for cls, t in items:
        key = (cls, t.strip())
        if key[1] and key not in seen:
            dedup.append((cls, key[1]))
            seen.add(key)
    return dedup


def _strip_html(html: str) -> str:
    """Very small helper to strip HTML tags from FHIR narrative. Keeps text simple."""
    out = []
    in_tag = False
    for ch in html:
        if ch == '<':
            in_tag = True
            continue
        if ch == '>':
            in_tag = False
            continue
        if not in_tag:
            out.append(ch)
    return ''.join(out).replace('\n', ' ').replace('\t', ' ').strip()


def extract_notes_from_bundle(bundle: Dict) -> List[Tuple[str, str]]:
    """Return list of (classifier, text) for entries with unstructured text."""
    notes: List[Tuple[str, str]] = []
    for entry in bundle.get('entry', []) or []:
        resource = entry.get('resource') or {}
        # Extract for all resources; helper will pick relevant fields
        items = _safe_get_text(resource)
        if items:
            notes.extend(items)
    return notes


def concatenate_notes(notes: List[Tuple[str, str]], max_chars: Optional[int] = 20000) -> str:
    """Join notes as classifier + text pairs:

    <classifier>\n
    <text>\n
    """
    lines: List[str] = []
    for classifier, text in notes:
        lines.append(f"<{classifier}>")
        lines.append(text)
        lines.append("")
    combined = "\n".join(lines).strip()
    if max_chars is not None and len(combined) > max_chars:
        return combined[:max_chars]
    return combined


def summarize(text: str) -> str:
    """Generate a concise clinical summary from patient chart notes.
    
    Uses OpenAI's API to create a structured summary highlighting:
    - Key medical history
    - Active conditions
    - Recent procedures/encounters
    - Relevant medications
    """
    if not text or len(text.strip()) < 10:
        return "Insufficient chart notes to generate summary."
    
    prompt = """You are a clinical documentation assistant. Summarize the following patient chart notes into a concise, structured clinical summary.

Focus on:
1. Active medical conditions and diagnoses
2. Significant medical history (chronic conditions, major procedures)
3. Recent healthcare encounters
4. Notable medications or treatments
5. Any risk factors or complications

Format the summary as a brief narrative paragraph (3-5 sentences). Be concise, accurate, and clinically relevant. Avoid repeating information.

Patient Chart Notes:
"""
    
    response = client.responses.create(
        model="gpt-5-nano",
        instructions=prompt,
        input=text,
    )

    print(response.output_text)
    return response.output_text

def embed(text: str) -> List[float]:
    response = client.embeddings.create(
        model="text-embedding-3-small",
        input=text,
    )
    return response.data[0].embedding

def _read_json_file(path: str) -> Dict:
    with open(path, 'r') as f:
        return json.load(f)


def _iter_bundle_paths(path: str) -> List[str]:
    if os.path.isdir(path):
        return [os.path.join(path, p) for p in os.listdir(path) if p.endswith('.json')]
    return [path]

def get_all_notes(bundle: Dict) -> str:
    all_notes: List[Tuple[str, str]] = []
    notes = extract_notes_from_bundle(bundle)
    if notes:
        all_notes.extend(notes)
    return concatenate_notes(all_notes)

def summarize_chart_note(bundle: Dict) -> Tuple[str, str]:
    big_text = get_all_notes(bundle)
    return big_text, summarize(big_text)