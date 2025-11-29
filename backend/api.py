import json
import logging
import os
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import requests
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from extract_chart_info import (
    get_body_weights,
    get_med_list,
    get_height,
    get_blood_pressure,
    get_conditions,
    get_lab_value,
    get_smoking_status,
    get_procedures,
    calculate_bmi,
    get_patient_demographics,
    get_encounters,
)
from predict import predict_readmission, predict_readmission_timeline
from summary import summarize_chart_note, get_all_notes
from clinical_matching import search_clinical_trials, get_trial_details
from transcript_to_fhir import transcript_to_fhir

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

BASE_DIR = Path(__file__).resolve().parent
FHIR_DIR = BASE_DIR / "fhir"
MAX_PATIENT_LIMIT = 200

# Simple in-memory cache for predictions
_prediction_cache: Dict[str, Tuple[datetime, int, List[Dict[str, Any]]]] = {}
CACHE_TTL = timedelta(hours=1)

# Patient file index: patient_id -> file_path for fast lookups
_patient_file_index: Dict[str, Path] = {}

app = FastAPI()

# Add CORS middleware to allow frontend requests
app.add_middleware(
    CORSMiddleware,
    allow_origins=[os.getenv("FRONTEND_URL", "http://localhost:3000")],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

def _load_bundle(file_path: Path) -> Optional[Dict[str, Any]]:
    """Best-effort JSON loader that skips unreadable bundles."""
    try:
        with open(file_path, "r", encoding="utf-8") as file:
            return json.load(file)
    except json.JSONDecodeError as exc:
        logger.warning("Skipping %s due to JSON error: %s", file_path.name, exc)
    except OSError as exc:
        logger.warning("Skipping %s due to IO error: %s", file_path.name, exc)
    return None


def _extract_patient_entry(bundle: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Return the Patient resource for a bundle, if present."""
    return next(
        (
            entry.get("resource")
            for entry in bundle.get("entry", [])
            if entry.get("resource", {}).get("resourceType") == "Patient"
        ),
        None,
    )


def _build_patient_index() -> None:
    """Build index of patient_id -> file_path on startup for fast lookups."""
    if _patient_file_index:
        return  # Already built
    
    if not FHIR_DIR.exists():
        return
    
    logger.info("Building patient file index...")
    for file_path in FHIR_DIR.glob("*.json"):
        bundle = _load_bundle(file_path)
        if bundle:
            patient = _extract_patient_entry(bundle)
            if patient and patient.get("id"):
                _patient_file_index[patient["id"]] = file_path
    
    logger.info(f"Patient index built: {len(_patient_file_index)} patients indexed")


def _find_bundle_by_patient_id(patient_id: str) -> Optional[Dict[str, Any]]:
    """Load the FHIR bundle for a specific patient ID using the index."""
    _build_patient_index()  # Lazy load index on first use
    
    file_path = _patient_file_index.get(patient_id)
    if file_path:
        return _load_bundle(file_path)
    return None


def get_cached_prediction(patient_id: str) -> Tuple[Optional[int], Optional[List[Dict[str, Any]]]]:
    """Get cached prediction if available and not expired."""
    if patient_id in _prediction_cache:
        timestamp, risk, timeline = _prediction_cache[patient_id]
        if datetime.now() - timestamp < CACHE_TTL:
            return risk, timeline
    return None, None


def cache_prediction(patient_id: str, risk: int, timeline: List[Dict[str, Any]]) -> None:
    """Cache prediction with current timestamp."""
    _prediction_cache[patient_id] = (datetime.now(), risk, timeline)


@app.get("/health")
async def healthcheck() -> Dict[str, str]:
    """Lightweight readiness probe for orchestrators and local dev."""
    return {"status": "ok"}


@app.get("/patients")
async def get_patients(limit: int = 10) -> List[Dict[str, Any]]:
    """Read FHIR bundles and emit flattened patient data for the UI."""
    try:
        if not FHIR_DIR.exists():
            raise HTTPException(status_code=404, detail="FHIR directory not found")

        safe_limit = max(1, min(limit, MAX_PATIENT_LIMIT))
        bundles: List[Dict[str, Any]] = []
        for file_path in sorted(FHIR_DIR.glob("*.json"))[:safe_limit]:
            bundle = _load_bundle(file_path)
            if bundle:
                bundles.append(bundle)

        if not bundles:
            return []

        patient_data: List[Dict[str, Any]] = []
        for bundle in bundles:
            patient = _extract_patient_entry(bundle)
            if not patient:
                continue

            names = patient.get("name") or [{}]
            name = names[0] if names else {}
            address_list = patient.get("address") or [{}]
            address = address_list[0] if address_list else {}

            # Try to get cached predictions first
            patient_id = patient.get("id")
            cached_risk, cached_timeline = get_cached_prediction(patient_id)
            if cached_risk is not None:
                readmission_risk = cached_risk
                readmission_timeline = cached_timeline
            else:
                # Compute and cache predictions
                readmission_risk = predict_readmission(bundle)
                readmission_timeline = predict_readmission_timeline(bundle)
                cache_prediction(patient_id, readmission_risk, readmission_timeline)

            given = "".join(
                filter(
                    lambda x: not x.isdigit(),
                    (name.get("given") or [""])[0],
                )
            ).strip()
            family = "".join(
                filter(lambda x: not x.isdigit(), name.get("family") or "")
            ).strip()

            med_list = get_med_list(bundle)
            body_weights = get_body_weights(bundle)

            # Extract additional clinical data
            height = get_height(bundle)
            blood_pressure = get_blood_pressure(bundle)
            conditions = get_conditions(bundle)
            glucose = get_lab_value(bundle, "Glucose")
            creatinine = get_lab_value(bundle, "Creatinine")
            hba1c = get_lab_value(bundle, "Hemoglobin A1c")
            smoking_status = get_smoking_status(bundle)
            procedures = get_procedures(bundle)
            demographics = get_patient_demographics(bundle)
            encounters = get_encounters(bundle)

            # Calculate BMI if we have weight and height
            bmi = None
            if body_weights and height:
                latest_weight = body_weights[-1]["weight"]
                bmi = calculate_bmi(latest_weight, height["value"])

            address_payload: Any = "Address not available"
            address_has_fields = any(
                address.get(field)
                for field in ("line", "city", "state", "postalCode")
            )
            if address_has_fields:
                address_payload = {
                    "line": (address.get("line") or [""])[0] if address.get("line") else "",
                    "city": address.get("city", "") or "",
                    "state": address.get("state", "") or "",
                    "postal_code": address.get("postalCode", "") or "",
                }

            patient_data.append(
                {
                    "id": patient.get("id"),
                    "given": given or "Unknown",
                    "family": family or "Unknown",
                    "address": address_payload,
                    "phone": next(
                        (
                            t.get("value")
                            for t in patient.get("telecom", [])
                            if t.get("system") == "phone"
                        ),
                        "No phone",
                    ),
                    "readmission_risk": readmission_risk,
                    "readmission_risk_tag": "low" if readmission_risk < 50 else "high",
                    "readmission_timeline": readmission_timeline,
                    "med_list": med_list,
                    "chart_note_summary": "unknown",
                    "body_weight_timeline": body_weights,
                    "height": height,
                    "bmi": bmi,
                    "blood_pressure": blood_pressure,
                    "conditions": conditions,
                    "labs": {
                        "glucose": glucose,
                        "creatinine": creatinine,
                        "hba1c": hba1c,
                    },
                    "smoking_status": smoking_status,
                    "procedures": procedures,
                    "demographics": demographics,
                    "encounters": encounters,
                }
            )

        patient_data.sort(key=lambda p: p["readmission_risk"], reverse=True)
        return patient_data

    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Error reading FHIR files")
        raise HTTPException(status_code=500, detail="Error reading patient data") from exc


@app.get("/patients/{patient_id}/summary")
async def get_patient_chart_summary(patient_id: str) -> Dict[str, Any]:
    """Generate and return chart summary for a specific patient."""
    try:
        bundle = _find_bundle_by_patient_id(patient_id)
        if not bundle:
            raise HTTPException(status_code=404, detail=f"Patient {patient_id} not found")
        
        # Get the raw notes text
        raw_notes = get_all_notes(bundle)
        
        if not raw_notes or not raw_notes.strip():
            return {
                "patient_id": patient_id,
                "summary": "No chart notes available for this patient.",
                "raw_notes": "",
                "notes_length": 0
            }
        
        # Generate summary using OpenAI
        try:
            _, summary = summarize_chart_note(bundle)
        except Exception as summary_exc:
            logger.warning(f"Error generating summary: {summary_exc}")
            summary = "Summary generation failed. Please try again later."
        
        return {
            "patient_id": patient_id,
            "summary": summary,
            "raw_notes": raw_notes[:1000] + "..." if len(raw_notes) > 1000 else raw_notes,
            "notes_length": len(raw_notes)
        }
    
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception(f"Error generating summary for patient {patient_id}")
        raise HTTPException(
            status_code=500,
            detail="Error generating patient summary"
        ) from exc


class TranscriptRequest(BaseModel):
    """Request model for transcript to FHIR conversion."""
    transcript: str


@app.post("/transcript-to-fhir")
async def convert_transcript_to_fhir(request: TranscriptRequest) -> Dict[str, Any]:
    """
    Convert a call transcript to FHIR resources using PhenoML.
    
    Args:
        request: TranscriptRequest containing the transcript text
        
    Returns:
        Dictionary containing generated FHIR resources
    """
    try:
        if not request.transcript or not request.transcript.strip():
            raise HTTPException(status_code=400, detail="Transcript text is required")
        
        # Generate FHIR resources from transcript
        fhir_resources = transcript_to_fhir(request.transcript)
        
        return {
            "success": True,
            "transcript": request.transcript,
            "fhir_resources": fhir_resources
        }
    
    except ValueError as ve:
        logger.warning(f"Configuration error: {ve}")
        raise HTTPException(status_code=503, detail=str(ve))
    except requests.exceptions.HTTPError as he:
        logger.warning(f"PhenoML API error: {he}")
        raise HTTPException(
            status_code=502,
            detail=f"PhenoML API error: {str(he)}"
        ) from he
    except Exception as exc:
        logger.exception("Error converting transcript to FHIR")
        raise HTTPException(
            status_code=500,
            detail=f"Error converting transcript to FHIR: {str(exc)}"
        ) from exc


@app.get("/patients/{patient_id}/clinical-trials")
async def get_patient_clinical_trials(
    patient_id: str,
    max_results: int = 10,
    status: str = "RECRUITING"
) -> Dict[str, Any]:
    """Find matching clinical trials for a specific patient based on their conditions."""
    try:
        bundle = _find_bundle_by_patient_id(patient_id)
        if not bundle:
            raise HTTPException(status_code=404, detail=f"Patient {patient_id} not found")
        
        # Get patient conditions
        conditions = get_conditions(bundle)
        
        if not conditions:
            return {
                "patient_id": patient_id,
                "conditions": [],
                "trials": [],
                "message": "No conditions found for this patient."
            }
        
        # Filter out unknown conditions and prioritize active conditions
        real_conditions = [
            c for c in conditions 
            if c.get("description") not in ["Unknown condition", "Unknown", "Normal pregnancy"]
        ]
        
        # Prioritize active conditions over resolved ones
        active_conditions = [c for c in real_conditions if c.get("clinical_status") == "active"]
        search_conditions = active_conditions if active_conditions else real_conditions
        
        if not search_conditions:
            return {
                "patient_id": patient_id,
                "conditions": conditions,
                "trials": [],
                "message": "No suitable conditions found for clinical trial search."
            }
        
        # Extract primary condition (first active or first available)
        primary_condition = search_conditions[0].get("description")
        
        # Search for clinical trials
        trials_response = search_clinical_trials(
            condition=primary_condition,
            status=status,
            max_results=max_results
        )
        
        if not trials_response:
            return {
                "patient_id": patient_id,
                "conditions": conditions,
                "trials": [],
                "message": "Error querying ClinicalTrials.gov API."
            }
        
        # Parse and format trial results
        trials = []
        for study in trials_response.get("studies", []):
            protocol = study.get("protocolSection", {})
            identification = protocol.get("identificationModule", {})
            status_module = protocol.get("statusModule", {})
            description = protocol.get("descriptionModule", {})
            eligibility = protocol.get("eligibilityModule", {})
            
            trial_info = {
                "nct_id": identification.get("nctId", "N/A"),
                "title": identification.get("briefTitle", "N/A"),
                "official_title": identification.get("officialTitle"),
                "status": status_module.get("overallStatus", "N/A"),
                "phase": status_module.get("phase"),
                "brief_summary": description.get("briefSummary"),
                "criteria": eligibility.get("eligibilityCriteria"),
                "minimum_age": eligibility.get("minimumAge"),
                "maximum_age": eligibility.get("maximumAge"),
                "sex": eligibility.get("sex"),
            }
            trials.append(trial_info)
        
        return {
            "patient_id": patient_id,
            "conditions": conditions,
            "search_condition": primary_condition,
            "total_count": len(trials),  # Use actual count of trials returned
            "trials": trials
        }
    
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception(f"Error finding clinical trials for patient {patient_id}")
        raise HTTPException(
            status_code=500,
            detail="Error finding clinical trials"
        ) from exc

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
