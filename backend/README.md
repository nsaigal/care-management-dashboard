# Readmission Dashboard Backend

A pragmatic FastAPI backend for hospital readmission risk prediction and patient care management.

## Design Philosophy

This backend was designed as a **prototype with production-ready patterns**, following these principles:

1. **Simple, Direct Data Access**: Uses file-based FHIR bundles (JSON) instead of a database. Perfect for prototyping and demos, trivial to swap for a database later.

2. **Minimal Abstraction**: No ORMs, no complex dependency injection, no over-engineered patterns. Just straightforward Python functions that do exactly what they say.

3. **Performance Where It Matters**: Smart caching for expensive operations (ML predictions) with simple in-memory storage. Patient file indexing for fast lookups.

4. **Standard Healthcare Data**: Built on FHIR (Fast Healthcare Interoperability Resources) for maximum compatibility and realistic clinical scenarios.

5. **ML Without the Hype**: Pre-trained XGBoost model loaded once at startup. No real-time training, no MLOps complexity—just predictions.

6. **Fail Gracefully**: Invalid FHIR bundles get skipped, not crashed. Missing model? Return defaults. Keep the system running.

## Quick Start

```bash
# Install dependencies
pip install -r requirements.txt

# Set up environment (optional, for OpenAI features)
echo "OPENAI_API_KEY=your_key_here" > .env

# Start the server
uvicorn api:app --reload --host 0.0.0.0 --port 8000

# Health check
curl http://localhost:8000/health
```

The API will be available at `http://localhost:8000`

## Architecture

### Core Components

```
backend/
├── api.py                     # FastAPI app, endpoints, CORS
├── predict.py                 # ML model & readmission risk calculation
├── extract_chart_info.py      # FHIR bundle parsing utilities
├── summary.py                 # OpenAI-powered chart summarization
├── clinical_matching.py       # ClinicalTrials.gov integration
├── oai.py                     # OpenAI client configuration
├── transcript_to_fhir.py      # PhenoML integration: transcript → FHIR resources
├── test_phenoml.py            # Sanity check for PhenoML credentials + API
├── readmission_model.json     # Pre-trained XGBoost model
├── requirements.txt           # Python dependencies
└── fhir/                      # FHIR bundle JSON files (1000+ patients)
```

### How It Works

1. **Startup**: Lazily builds an in-memory index of `patient_id → file_path` for O(1) patient lookups
2. **Request**: Frontend hits endpoint (e.g., `/patients?limit=10`)
3. **Load**: Reads relevant FHIR bundles from disk (with error handling)
4. **Extract**: Parses clinical data (meds, vitals, conditions, encounters) from FHIR resources
5. **Predict**: Runs XGBoost model to calculate readmission risk for each patient
6. **Cache**: Stores predictions in memory (1-hour TTL) to avoid recomputation
7. **Return**: Sends enriched patient data as JSON

### The ML Model

- **Type**: XGBoost binary classifier
- **Features**: Age, gender, race, encounter history, conditions (diabetes, hypertension, heart disease), length of stay, vitals
- **Output**: Probability (0-100%) that patient will be readmitted within 30 days
- **Training**: Pre-trained on synthetic FHIR data (see `../readmission-ml/`)
- **Fallback**: Returns `50` (medium risk) if model can't load or prediction fails

### FHIR Data Model

The system expects FHIR R4 bundles with these resources:
- **Patient**: Demographics, name, DOB, gender, address
- **Encounter**: Hospital visits with start/end dates
- **Condition**: Diagnoses (ICD-10 codes)
- **Observation**: Vitals (BP, weight, height), labs (glucose, HbA1c, creatinine)
- **Procedure**: Surgical/clinical procedures
- **MedicationRequest**: Active prescriptions
- **DiagnosticReport**: Lab results and notes
- **DocumentReference**: Clinical notes

## API Endpoints

### Core Endpoints

#### `GET /health`
Healthcheck endpoint for monitoring.

```bash
curl http://localhost:8000/health
# {"status": "ok"}
```

#### `GET /patients?limit=10`
Returns a list of patients with computed readmission risk, sorted by risk (highest first).

**Parameters:**
- `limit` (query, optional, default=10, max=200): Number of patients to return

**Response:** Array of patient objects with:
- Basic demographics (name, DOB, address, phone)
- Readmission risk score (0-100) and timeline
- Clinical data (conditions, medications, vitals, labs, procedures)
- Encounter history

Example:

```json
[
  {
    "id": "patient-123",
    "given": "John",
    "family": "Doe",
    "address": {
      "line": "123 Main St",
      "city": "Boston",
      "state": "MA",
      "postal_code": "02101"
    },
    "phone": "555-1234",
    "readmission_risk": 75,
    "readmission_risk_tag": "high",
    "readmission_timeline": [...],
    "med_list": [...],
    "body_weight_timeline": [...],
    "bmi": 24.5,
    "conditions": [...],
    "labs": {...},
    "procedures": [...],
    "encounters": [...]
  }
]
```

**Performance:** 
- First request: ~1-2s (builds index + computes predictions)
- Cached requests: ~100-200ms (uses cached predictions)

---

### Advanced Endpoints

#### `GET /patients/{patient_id}/summary`
AI-generated summary of all chart notes for a patient.

**Features:**
- Extracts notes from FHIR DiagnosticReports, DocumentReferences, Observations, Procedures, Conditions
- Uses OpenAI GPT to create a concise clinical summary
- Returns raw notes preview for debugging

**Requirements:** `OPENAI_API_KEY` environment variable

Example response:

```json
{
  "patient_id": "patient-123",
  "summary": "Patient has multiple chronic conditions including...",
  "raw_notes": "Patient presented with...",
  "notes_length": 1500
}
```

#### `GET /patients/{patient_id}/clinical-trials`
Finds matching clinical trials from ClinicalTrials.gov based on patient conditions.

**Parameters:**
- `max_results` (query, optional, default=10): Max trials to return
- `status` (query, optional, default="RECRUITING"): Trial recruitment status

**Features:**
- Automatically selects the most relevant patient condition
- Prioritizes active conditions over resolved ones
- Returns trial details including eligibility criteria, phase, summary

**Requirements:** None (public ClinicalTrials.gov API)

Example response:

```json
{
  "patient_id": "patient-123",
  "conditions": [...],
  "search_condition": "Diabetes Mellitus",
  "total_count": 5,
  "trials": [
    {
      "nct_id": "NCT12345678",
      "title": "Study of Diabetes Management",
      "official_title": "A Randomized Controlled Trial...",
      "status": "RECRUITING",
      "phase": "Phase 3",
      "brief_summary": "This study aims to...",
      "criteria": "Inclusion: Adults with Type 2 Diabetes...",
      "minimum_age": "18 Years",
      "maximum_age": "75 Years",
      "sex": "ALL"
    }
  ]
}
```

#### `POST /transcript-to-fhir`
Converts a **call transcript** into one or more FHIR R4 resources using PhenoML.

- **Body**: JSON with a single `transcript` string
- **Response**: JSON containing the original transcript and generated FHIR resource(s)
- **Typical use**: Called by the frontend after a voice call ends to turn the conversation into structured data

Error responses (representative):

- `400 Bad Request` – missing or empty transcript (`{"detail": "Transcript text is required"}`)
- `503 Service Unavailable` – PhenoML credentials not configured (`PHENOML_AUTH_TOKEN` / `PHENOML_BASE_URL`)
- `500 Internal Server Error` – unexpected error from PhenoML or network issues

---

## Configuration

### Environment Variables

```bash
# Optional: For OpenAI chart summarization
OPENAI_API_KEY=sk-...

# Optional: Override CORS origin (default: http://localhost:3000)
FRONTEND_URL=http://localhost:3000
```

### Adjustable Parameters (in `api.py`)

```python
MAX_PATIENT_LIMIT = 200         # Max patients returned per request
CACHE_TTL = timedelta(hours=1)  # Prediction cache lifetime
DEFAULT_RISK_SCORE = 50         # Fallback risk when model fails
```

## Dependencies

Core stack:
- **FastAPI** (0.110+): Modern async web framework
- **Uvicorn**: ASGI server
- **XGBoost** (2.0+): ML predictions
- **Pandas** (2.0+): Data manipulation
- **OpenAI** (1.50+): Chart summarization
- **Requests**: ClinicalTrials.gov API calls

All pinned in `requirements.txt` for reproducibility.

## Transcript → FHIR Feature

The backend exposes an end-to-end feature that converts **phone call transcripts** into structured **FHIR R4** resources using PhenoML’s `lang2fhir` API.

### Overview

High-level user flow:

1. User makes a call to a patient in the frontend (Vapi-powered voice assistant)
2. Conversation is transcribed in real time
3. When the call ends, the transcript is saved client-side
4. Frontend calls `POST /transcript-to-fhir` with the transcript text
5. Backend exchanges your PhenoML credentials for an access token
6. Backend calls PhenoML `lang2fhir`
7. Generated FHIR resources are returned to the frontend and rendered in a modal

### Backend Setup

1. **Install dependencies** (already covered by normal backend setup):

```bash
cd backend
pip install -r requirements.txt
```

2. **Configure PhenoML credentials** in `backend/.env`:

```bash
PHENOML_AUTH_TOKEN=your_base64_encoded_token   # base64(clientId:clientSecret)
PHENOML_BASE_URL=https://experiment.app.pheno.ml
```

To generate the token yourself:

```bash
echo -n "your_client_id:your_client_secret" | base64
```

3. **Sanity-check your configuration** with the included test script:

```bash
cd backend
python test_phenoml.py
```

You should see authentication succeed and a sample FHIR resource (e.g. a `Condition`) printed to the console.

### API Usage (Backend Perspective)

The core logic lives in `transcript_to_fhir.py` and follows this pattern:

```python
import requests

# Step 1: Get auth token
response = requests.post(
    f"{PHENOML_BASE_URL}/auth/token",
    headers={
        "accept": "application/json",
        "authorization": f"Basic {PHENOML_AUTH_TOKEN}",
    },
)
access_token = response.json()["access_token"]

# Step 2: Generate FHIR resource(s) from transcript text
response = requests.post(
    f"{PHENOML_BASE_URL}/lang2fhir",
    headers={
        "accept": "application/json",
        "authorization": f"Bearer {access_token}",
        "content-type": "application/json",
    },
    json={
        "text": transcript_text,
        "resource": "auto",  # Let PhenoML infer appropriate resource type(s)
        "version": "R4",
    },
)
fhir_resource = response.json()
```

The FastAPI endpoint `POST /transcript-to-fhir` wraps this and returns a JSON payload with:

- `success`: boolean
- `transcript`: original text
- `fhir_resources`: the generated FHIR resource or bundle

### Frontend Flow (How It’s Used)

On the UI side (see the main dashboard page and `FhirResourceViewer` component in the frontend):

1. User ends a call → transcript is visible in the UI
2. User clicks **“Generate FHIR”**
3. Frontend sends the transcript to `/transcript-to-fhir`
4. While waiting, a loading state is shown
5. Once complete, the modal shows:
   - The original transcript
   - The generated FHIR resources, nicely formatted as JSON

If PhenoML isn’t configured or the request fails, the endpoint returns a clear error and the UI surfaces a friendly message instead of crashing.

### Supported Resource Types (via PhenoML)

PhenoML will infer resource types from the transcript content, commonly including:

- **Condition** – diagnoses and problems
- **Observation** – vitals, labs, measurements
- **Procedure** – procedures and interventions
- **MedicationStatement** – medication usage
- **AllergyIntolerance** – allergies and intolerances

This should be enough context to run, debug, or extend the transcript → FHIR feature without needing separate implementation docs.

## Development

### Adding New Endpoints

1. Add handler function in `api.py` with `@app.get()` or `@app.post()`
2. Use `_find_bundle_by_patient_id(patient_id)` to load patient data
3. Extract features with functions from `extract_chart_info.py`
4. Return structured JSON (FastAPI handles serialization)

### Adding New FHIR Extractors

1. Add function to `extract_chart_info.py`
2. Follow the pattern: `get_<resource_name>(bundle: Dict) -> List[Dict]`
3. Handle missing/malformed data gracefully (return empty list/None)
4. Call from `api.py` endpoint as needed

### Testing

```bash
# Test with a known patient ID
curl http://localhost:8000/patients/5cbc121b-cd71-4428-b8b7-31e53eba8184/summary

# Load test the main endpoint
curl "http://localhost:8000/patients?limit=50"

# Test transcript → FHIR conversion
curl -X POST http://localhost:8000/transcript-to-fhir \
  -H "Content-Type: application/json" \
  -d '{"transcript": "Patient has severe asthma with acute exacerbation"}'
```

For detailed testing scripts, see the test files in the repo.

## Common Issues

**Model not loading?**
- Check that `readmission_model.json` exists in the backend directory
- Check logs for XGBoost version mismatch warnings
- System will fall back to `DEFAULT_RISK_SCORE = 50` automatically

**FHIR files not found?**
- Ensure `fhir/` directory exists with `.json` files
- Check file permissions

**CORS errors from frontend?**
- Set `FRONTEND_URL` environment variable to match your frontend origin
- Default is `http://localhost:3000`

**Slow initial load?**
- First request builds the patient index (~1-2s for 1000+ patients)
- Subsequent requests use the cached index
- Consider pre-warming with a health check + initial query

## Future Improvements

- Database integration (PostgreSQL with FHIR storage)
- Redis/Memcached for distributed caching
- Multi-condition clinical trial matching
- Geospatial filtering for trials
- More sophisticated ML models (time-series, deep learning)
- Real-time model updates with MLOps pipeline

## Related Projects

- **Frontend**: `../frontend/` - Next.js UI for patient dashboard
- **ML Pipeline**: `../readmission-ml/` - Model training and experimentation

---

Built with pragmatism, not perfection. Ship it. 🚀

