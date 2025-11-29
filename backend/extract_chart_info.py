from typing import Any, Dict, List, Optional


def get_med_list(bundle: Dict[str, Any]) -> List[str]:
    """Extract unique active medication names from MedicationRequest resources."""
    try:
        med_list: List[str] = []
        seen = set()

        for entry in bundle.get("entry", []):
            resource = entry.get("resource") or {}
            if resource.get("resourceType") != "MedicationRequest":
                continue

            if (resource.get("status") or "").lower() != "active":
                continue

            med_name = (
                resource.get("medicationCodeableConcept", {})
                .get("text", "")
                .strip()
            )
            if med_name and med_name not in seen:
                med_list.append(med_name)
                seen.add(med_name)

        return med_list
    except Exception as exc:
        print(f"Error extracting med list: {exc}")
        return []


def get_body_weights(bundle: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Return structured body weights sorted by timestamp."""
    try:
        body_weights: List[Dict[str, Any]] = []
        for entry in bundle.get("entry", []):
            resource = entry.get("resource") or {}
            if resource.get("resourceType") != "Observation":
                continue

            code = resource.get("code") or {}
            code_text = code.get("text") or next(
                (
                    coding.get("display")
                    for coding in code.get("coding", [])
                    if coding.get("display")
                ),
                "",
            )
            if code_text != "Body Weight":
                continue

            date = resource.get("effectiveDateTime") or resource.get("issued")
            value_quantity = resource.get("valueQuantity") or {}
            weight = value_quantity.get("value")

            if not date or weight is None:
                continue

            body_weights.append({"date": date, "weight": weight})

        body_weights.sort(key=lambda entry: entry["date"])
        return body_weights
    except Exception as exc:
        print(f"Error extracting body weights: {exc}")
        return []


def get_height(bundle: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Extract most recent height observation."""
    try:
        heights = []
        for entry in bundle.get("entry", []):
            resource = entry.get("resource") or {}
            if resource.get("resourceType") != "Observation":
                continue
            
            code = resource.get("code") or {}
            code_text = code.get("text", "")
            
            if "Body Height" not in code_text:
                continue
            
            date = resource.get("effectiveDateTime") or resource.get("issued")
            value_quantity = resource.get("valueQuantity") or {}
            value = value_quantity.get("value")
            
            if date and value:
                heights.append({
                    "date": date,
                    "value": value,
                    "unit": value_quantity.get("unit", "cm")
                })
        
        if heights:
            heights.sort(key=lambda x: x["date"], reverse=True)
            return heights[0]
        return None
    except Exception as exc:
        print(f"Error extracting height: {exc}")
        return None


def get_blood_pressure(bundle: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Extract blood pressure readings with systolic/diastolic."""
    try:
        bp_readings = []
        for entry in bundle.get("entry", []):
            resource = entry.get("resource") or {}
            if resource.get("resourceType") != "Observation":
                continue
            
            code = resource.get("code") or {}
            code_text = code.get("text", "")
            
            if "Blood Pressure" not in code_text:
                continue
            
            date = resource.get("effectiveDateTime") or resource.get("issued")
            components = resource.get("component", [])
            
            systolic = None
            diastolic = None
            
            for comp in components:
                comp_code = comp.get("code", {}).get("text", "")
                value = comp.get("valueQuantity", {}).get("value")
                
                if "Systolic" in comp_code:
                    systolic = value
                elif "Diastolic" in comp_code:
                    diastolic = value
            
            if date and (systolic or diastolic):
                bp_readings.append({
                    "date": date,
                    "systolic": systolic,
                    "diastolic": diastolic,
                    "unit": "mm[Hg]"
                })
        
        bp_readings.sort(key=lambda x: x["date"], reverse=True)
        return bp_readings[:10]  # Last 10 readings
    except Exception as exc:
        print(f"Error extracting blood pressure: {exc}")
        return []


def get_conditions(bundle: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Extract all conditions/diagnoses with their current status.
    
    If the same condition appears multiple times, returns only the most recent status.
    Includes both active and resolved conditions with status indicators.
    """
    try:
        # Collect all conditions with their timestamps
        all_conditions = {}
        
        for entry in bundle.get("entry", []):
            resource = entry.get("resource") or {}
            if resource.get("resourceType") != "Condition":
                continue
            
            clinical_status = resource.get("clinicalStatus", {}).get("coding", [{}])[0].get("code", "")
            code = resource.get("code") or {}
            snomed_code = ""
            
            for coding in code.get("coding", []):
                if "snomed" in coding.get("system", "").lower():
                    snomed_code = coding.get("code", "")
                    break
            
            # Use SNOMED code as key, or fall back to description
            key = snomed_code or code.get("text", "")
            if not key:
                continue
            
            recorded_date = resource.get("recordedDate", "")
            onset_date = resource.get("onsetDateTime", "")
            abatement_date = resource.get("abatementDateTime", "")
            
            # Keep the most recent entry for each condition (by recordedDate)
            if key not in all_conditions or recorded_date > all_conditions[key]["recorded_date"]:
                all_conditions[key] = {
                    "description": code.get("text", "Unknown condition"),
                    "code": snomed_code,
                    "clinical_status": clinical_status,
                    "onset_date": onset_date,
                    "recorded_date": recorded_date,
                    "abatement_date": abatement_date
                }
        
        # Return all conditions with their status
        conditions_list = []
        for key, condition in all_conditions.items():
            conditions_list.append({
                "description": condition["description"],
                "code": condition["code"],
                "clinical_status": condition["clinical_status"],
                "onset_date": condition["onset_date"],
                "abatement_date": condition["abatement_date"],
                "recorded_date": condition["recorded_date"]
            })
        
        # Sort by onset date (most recent first)
        conditions_list.sort(key=lambda x: x["onset_date"] or "", reverse=True)
        
        return conditions_list
    except Exception as exc:
        print(f"Error extracting conditions: {exc}")
        return []


def get_lab_value(bundle: Dict[str, Any], lab_name: str) -> List[Dict[str, Any]]:
    """Extract specific lab values by name."""
    try:
        lab_values = []
        for entry in bundle.get("entry", []):
            resource = entry.get("resource") or {}
            if resource.get("resourceType") != "Observation":
                continue
            
            category = resource.get("category", [{}])[0].get("coding", [{}])[0].get("code", "")
            if category != "laboratory":
                continue
            
            code = resource.get("code") or {}
            code_text = code.get("text", "")
            
            if lab_name.lower() not in code_text.lower():
                continue
            
            date = resource.get("effectiveDateTime") or resource.get("issued")
            value_quantity = resource.get("valueQuantity") or {}
            value = value_quantity.get("value")
            
            if date and value is not None:
                lab_values.append({
                    "date": date,
                    "value": value,
                    "unit": value_quantity.get("unit", "")
                })
        
        lab_values.sort(key=lambda x: x["date"], reverse=True)
        return lab_values[:10]  # Last 10 values
    except Exception as exc:
        print(f"Error extracting {lab_name}: {exc}")
        return []


def get_vital_sign(bundle: Dict[str, Any], vital_name: str) -> List[Dict[str, Any]]:
    """Extract specific vital signs by name."""
    try:
        vitals = []
        for entry in bundle.get("entry", []):
            resource = entry.get("resource") or {}
            if resource.get("resourceType") != "Observation":
                continue
            
            category = resource.get("category", [{}])[0].get("coding", [{}])[0].get("code", "")
            if category != "vital-signs":
                continue
            
            code = resource.get("code") or {}
            code_text = code.get("text", "")
            
            if vital_name.lower() not in code_text.lower():
                continue
            
            date = resource.get("effectiveDateTime") or resource.get("issued")
            value_quantity = resource.get("valueQuantity") or {}
            value = value_quantity.get("value")
            
            if date and value is not None:
                vitals.append({
                    "date": date,
                    "value": value,
                    "unit": value_quantity.get("unit", "")
                })
        
        vitals.sort(key=lambda x: x["date"], reverse=True)
        return vitals[:10]
    except Exception as exc:
        print(f"Error extracting {vital_name}: {exc}")
        return []


def get_smoking_status(bundle: Dict[str, Any]) -> Optional[str]:
    """Extract most recent smoking status."""
    try:
        for entry in bundle.get("entry", []):
            resource = entry.get("resource") or {}
            if resource.get("resourceType") != "Observation":
                continue
            
            code = resource.get("code") or {}
            code_text = code.get("text", "")
            
            if "Tobacco smoking status" in code_text:
                value_concept = resource.get("valueCodeableConcept") or {}
                return value_concept.get("text", "Unknown")
        
        return None
    except Exception as exc:
        print(f"Error extracting smoking status: {exc}")
        return None


def get_procedures(bundle: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Extract completed procedures."""
    try:
        procedures = []
        for entry in bundle.get("entry", []):
            resource = entry.get("resource") or {}
            if resource.get("resourceType") != "Procedure":
                continue
            
            if resource.get("status") != "completed":
                continue
            
            code = resource.get("code") or {}
            performed_period = resource.get("performedPeriod") or {}
            
            procedures.append({
                "description": code.get("text", "Unknown procedure"),
                "date": performed_period.get("start", "")
            })
        
        procedures.sort(key=lambda x: x["date"], reverse=True)
        return procedures
    except Exception as exc:
        print(f"Error extracting procedures: {exc}")
        return []


def calculate_bmi(weight_kg: float, height_cm: float) -> Optional[float]:
    """Calculate BMI from weight and height."""
    try:
        if height_cm <= 0:
            return None
        height_m = height_cm / 100
        return round(weight_kg / (height_m ** 2), 1)
    except Exception:
        return None


def get_encounters(bundle: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Extract encounter history with length of stay calculated."""
    try:
        from datetime import datetime
        
        encounters = []
        for entry in bundle.get("entry", []):
            resource = entry.get("resource") or {}
            if resource.get("resourceType") != "Encounter":
                continue
            
            # Get encounter details
            status = resource.get("status", "")
            encounter_class = resource.get("class", {}).get("code", "")
            encounter_class_display = resource.get("class", {}).get("display", "")
            
            # Get encounter type
            encounter_types = resource.get("type", [])
            encounter_type = ""
            if encounter_types:
                encounter_type = encounter_types[0].get("text", "")
            
            # Get period (start and end times)
            period = resource.get("period", {})
            start = period.get("start", "")
            end = period.get("end", "")
            
            # Calculate length of stay in hours
            length_of_stay_hours = None
            length_of_stay_days = None
            if start and end:
                try:
                    start_dt = datetime.fromisoformat(start.replace("Z", "+00:00"))
                    end_dt = datetime.fromisoformat(end.replace("Z", "+00:00"))
                    duration = end_dt - start_dt
                    length_of_stay_hours = round(duration.total_seconds() / 3600, 1)
                    length_of_stay_days = round(duration.total_seconds() / 86400, 1)
                except Exception:
                    pass
            
            # Map encounter class codes to readable names
            class_mapping = {
                "AMB": "Ambulatory",
                "EMER": "Emergency",
                "IMP": "Inpatient",
                "ACUTE": "Inpatient Acute",
                "NONAC": "Inpatient Non-Acute",
                "OBSENC": "Observation",
                "PRENC": "Pre-Admission",
                "SS": "Short Stay",
                "VR": "Virtual"
            }
            
            encounters.append({
                "encounter_id": resource.get("id", ""),
                "status": status,
                "class": encounter_class,
                "class_display": class_mapping.get(encounter_class, encounter_class_display or encounter_class),
                "type": encounter_type,
                "start": start,
                "end": end,
                "length_of_stay_hours": length_of_stay_hours,
                "length_of_stay_days": length_of_stay_days
            })
        
        # Sort by start date (most recent first)
        encounters.sort(key=lambda x: x["start"], reverse=True)
        
        return encounters
    except Exception as exc:
        print(f"Error extracting encounters: {exc}")
        return []


def get_patient_demographics(bundle: Dict[str, Any]) -> Dict[str, Any]:
    """Extract SDOH-relevant demographics from Patient resource."""
    try:
        patient = None
        for entry in bundle.get("entry", []):
            resource = entry.get("resource") or {}
            if resource.get("resourceType") == "Patient":
                patient = resource
                break
        
        if not patient:
            return {}
        
        # Race
        race = None
        for ext in patient.get("extension", []):
            if "us-core-race" in ext.get("url", ""):
                for race_ext in ext.get("extension", []):
                    if race_ext.get("url") == "ombCategory":
                        race = race_ext.get("valueCoding", {}).get("display")
                        break
        
        # Ethnicity
        ethnicity = None
        for ext in patient.get("extension", []):
            if "us-core-ethnicity" in ext.get("url", ""):
                for eth_ext in ext.get("extension", []):
                    if eth_ext.get("url") == "ombCategory":
                        ethnicity = eth_ext.get("valueCoding", {}).get("display")
                        break
        
        # Birth Sex
        birth_sex = None
        for ext in patient.get("extension", []):
            if "us-core-birthsex" in ext.get("url", ""):
                birth_sex = ext.get("valueCode")
        
        # Marital Status
        marital_status = patient.get("maritalStatus", {}).get("text", "")
        
        # Language
        language = None
        comms = patient.get("communication", [])
        if comms:
            language = comms[0].get("language", {}).get("text", "")
        
        # Birth Date
        birth_date = patient.get("birthDate", "")
        
        # Geolocation from address
        lat = None
        lon = None
        addresses = patient.get("address", [])
        if addresses:
            address_ext = addresses[0].get("extension", [])
            for ext in address_ext:
                if "geolocation" in ext.get("url", ""):
                    for geo_ext in ext.get("extension", []):
                        if geo_ext.get("url") == "latitude":
                            lat = geo_ext.get("valueDecimal")
                        elif geo_ext.get("url") == "longitude":
                            lon = geo_ext.get("valueDecimal")
        
        return {
            "race": race,
            "ethnicity": ethnicity,
            "birth_sex": birth_sex,
            "marital_status": marital_status,
            "language": language,
            "birth_date": birth_date,
            "geolocation": {"latitude": lat, "longitude": lon} if lat and lon else None
        }
    except Exception as exc:
        print(f"Error extracting demographics: {exc}")
        return {}


if __name__ == "__main__":
    import json

    bundle = json.load(open('backend/fhir/Crysta430_Herzog843_6b08cf9b-3c6c-4c71-a502-1b8f9ab37ed3.json'))
    print(get_med_list(bundle))
    print(get_body_weights(bundle))