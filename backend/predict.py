import logging
from datetime import datetime
from numbers import Number
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import pandas as pd
import xgboost as xgb

logger = logging.getLogger(__name__)

BASE_DIR = Path(__file__).resolve().parent
MODEL_PATH = BASE_DIR / "readmission_model.json"
DEFAULT_RISK_SCORE = 50
NON_PREDICTOR_FIELDS = {
    "patient_id",
    "encounter_id",
    "patient_name",
    "index_start",
    "index_end",
    "readmission",
}

model: Optional[xgb.Booster]
model_feature_names: List[str]
try:
    model = xgb.Booster()
    model.load_model(str(MODEL_PATH))
    model_feature_names = model.feature_names or []
except Exception as exc:
    logger.warning("Unable to load readmission model at %s: %s", MODEL_PATH, exc)
    model = None
    model_feature_names = []


def _parse_date(date_str: Optional[str]) -> Optional[datetime]:
    """Parse YYYY-MM-DD or YYYY-MM-DDThh:mm:ss dates to datetime.date."""
    try:
        if not date_str:
            return None
        if 'T' in date_str:
            date_str = date_str.split('T')[0]
        return datetime.strptime(date_str, '%Y-%m-%d')
    except Exception:
        return None

def calculate_age(patient: Dict[str, Any]) -> int:
    """Calculate age from birth date"""
    try:
        birth_date = patient.get('birthDate', '')
        if birth_date:
            if 'T' in birth_date:
                birth_date = birth_date.split('T')[0]
            birth = datetime.strptime(birth_date, '%Y-%m-%d')
            today = datetime.now()
            return today.year - birth.year - ((today.month, today.day) < (birth.month, birth.day))
    except:
        return 50

def extract_encounter_snapshots(bundle: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Return a list of encounter-level rows (one per discharge/ended encounter)."""
    try:
        patient = None
        encounters = []
        conditions = []
        procedures = []
        observations = []

        for entry in bundle.get('entry', []):
            resource = entry.get('resource', {})
            r_type = resource.get('resourceType')
            if r_type == 'Patient':
                patient = resource
            elif r_type == 'Encounter':
                encounters.append(resource)
            elif r_type == 'Condition':
                conditions.append(resource)
            elif r_type == 'Procedure':
                procedures.append(resource)
            elif r_type == 'Observation':
                observations.append(resource)

        if not patient:
            return []

        # Build encounter records with parsed dates; keep only those with an end (discharge)
        enc_records = []  # (resource, start_dt, end_dt)
        for enc in encounters:
            period = enc.get('period', {})
            start_dt = _parse_date(period.get('start'))
            end_dt = _parse_date(period.get('end'))
            if start_dt and end_dt:
                enc_records.append((enc, start_dt, end_dt))

        if not enc_records:
            return []

        # Sort by start date to find subsequent encounters
        enc_records.sort(key=lambda t: t[1])

        rows = []
        for idx, (enc, start_dt, end_dt) in enumerate(enc_records):
            # Determine 30-day readmission: first subsequent encounter start within 30 days
            readmit = 0
            for enc2, start2, _ in enc_records:
                if start2 > end_dt:
                    if (start2 - end_dt).days <= 30:
                        readmit = 1
                    break

            # Simple, bundle-level features (kept minimal and straightforward)
            row = {
                'patient_id': patient.get('id'),
                'encounter_id': enc.get('id'),
                'index_start': start_dt.strftime('%Y-%m-%d'),
                'index_end': end_dt.strftime('%Y-%m-%d'),
                'age': calculate_age(patient),
                'gender': 1 if patient.get('gender') == 'male' else 0,
                'race_white': 1 if 'White' in str(patient) else 0,
                'race_black': 1 if 'Black' in str(patient) else 0,
                'race_hispanic': 1 if 'Hispanic' in str(patient) else 0,
                'num_conditions': len(conditions),
                'num_procedures': len(procedures),
                'num_observations': len(observations),
                'index_los': (end_dt - start_dt).days,
                'has_diabetes': 1 if any('diabetes' in str(c).lower() for c in conditions) else 0,
                'has_hypertension': 1 if any('hypertension' in str(c).lower() for c in conditions) else 0,
                'has_heart_disease': 1 if any('heart' in str(c).lower() for c in conditions) else 0,
                'readmission': readmit,
            }

            try:
                row['patient_name'] = patient.get('name', [{}])[0].get('given', [''])[0] + ' ' + patient.get('name', [{}])[0].get('family', '')
            except:
                row['patient_name'] = None
                
            rows.append(row)

        return rows
    except Exception as e:
        print(f"Error extracting encounter snapshots: {e}")
        return []

def _build_feature_vector(last_encounter: pd.Series) -> Optional[Tuple[List[str], List[float]]]:
    """Return ordered feature names and values, or None if we cannot form a vector."""
    feature_order: List[str]
    if model_feature_names:
        feature_order = model_feature_names
    else:
        feature_order = [
            name
            for name, value in last_encounter.items()
            if name not in NON_PREDICTOR_FIELDS and isinstance(value, Number)
        ]

    if not feature_order:
        return None

    values: List[float] = []
    for name in feature_order:
        value = last_encounter.get(name, 0.0)
        if isinstance(value, Number):
            values.append(float(value))
        else:
            values.append(0.0)

    return feature_order, values


def predict_readmission_timeline(patient: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Return readmission risk predictions for all encounters with dates."""
    if model is None:
        logger.warning("Prediction requested but model is unavailable, returning empty timeline.")
        return []

    try:
        patient_data = extract_encounter_snapshots(patient)

        if not patient_data:
            return []

        df = pd.DataFrame(patient_data)

        if df.empty:
            return []

        timeline = []
        for _, encounter in df.iterrows():
            feature_info = _build_feature_vector(encounter)
            if not feature_info:
                continue

            feature_names, feature_values = feature_info
            dtest = xgb.DMatrix([feature_values], feature_names=feature_names)
            prediction_proba = model.predict(dtest)[0]

            timeline.append({
                'date': encounter.get('index_end'),  # Use encounter end date
                'readmission_risk': int(prediction_proba * 100),
                'encounter_id': encounter.get('encounter_id')
            })

        return timeline

    except Exception as e:
        logger.error(f"Error in predict_readmission_timeline: {e}")
        return []


def predict_readmission(patient: Dict[str, Any]) -> int:
    """Return readmission risk for the most recent encounter."""
    if model is None:
        logger.warning("Prediction requested but model is unavailable, returning default risk.")
        return DEFAULT_RISK_SCORE

    try:
        patient_data = extract_encounter_snapshots(patient)

        if not patient_data:
            return DEFAULT_RISK_SCORE  # Default risk if no encounter data

        df = pd.DataFrame(patient_data)

        if df.empty:
            return DEFAULT_RISK_SCORE  # Default risk if empty DataFrame

        last_encounter = df.iloc[-1]  # Get the last encounter

        feature_info = _build_feature_vector(last_encounter)
        if not feature_info:
            return DEFAULT_RISK_SCORE

        feature_names, feature_values = feature_info

        dtest = xgb.DMatrix([feature_values], feature_names=feature_names)
        prediction_proba = model.predict(dtest)[0]

        # Convert probability to percentage (0-100)
        return int(prediction_proba * 100)

    except Exception as e:
        logger.error(f"Error in predict_readmission: {e}")
        return DEFAULT_RISK_SCORE  # Default risk on error