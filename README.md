## Care Management Dashboard

> A full‑stack care management prototype for monitoring 30‑day hospital readmission risk on real **FHIR R4** patient data.  
> It includes ranked risk scores from trained ML models, detailed patient views, voice‑AI powered outreach with live transcription, clinical trial matching, and LLM‑powered chart summaries.  
> Built with **Next.js**, **FastAPI**, **XGBoost**, and FHIR R4 JSON bundles.

![System diagram](./system.png)

## Project Context

This project is designed for:
- quick demos to health systems
- prototyping care management workflows  
- evaluating how ML + FHIR + voice AI stack together  
- teaching engineers how to build healthcare apps without drowning in architecture

---

## System Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│ Frontend Layer                                                  │
│ Next.js + React + Tailwind                                      │
│                                                                 │
│ • Patient dashboard with risk flags                             │
│ • SVG sparklines for vitals                                     │
│ • Voice AI (Vapi) with live transcription                       │
│ • localStorage to track follow ups                              │
└─────────────────────────┬───────────────────────────────────────┘
                          │ REST API
┌─────────────────────────▼───────────────────────────────────────┐
│ Backend Layer                                                   │
│ FastAPI + Python                                                │
│                                                                 │
│ • FHIR parsing and feature extraction                           │
│ • XGBoost inference with in memory caching                      │
│ • Optional OpenAI chart summarization                           │
│ • ClinicalTrials.gov integration                                │
└─────────────────────────┬───────────────────────────────────────┘
                          │
┌─────────────────────────▼───────────────────────────────────────┐
│ Data Layer                                                      │
│                                                                 │
│ • 1180+ FHIR R4 bundles                                         │
│ • Pre trained XGBoost model                                     │
│ • Demographics, vitals, meds, conditions, encounters            │
└─────────────────────────────────────────────────────────────────┘
```

---

## What You Can Do in the App

- **See ranked readmission risk** for each patient  
- **Drill into detail**: meds, conditions, encounters, vitals, chart summary  
- **Place a call**: built in voice agent with live transcription  
- **Match clinical trials** based on patient conditions  
- **Generate FHIR** from call transcripts for downstream systems  

---

## Key Features

### 1. Predictive Risk
XGBoost assigns a probability score (0 to 100 percent) and categorizes the patient into low, medium, or high risk tiers.

<img src="./dashboard.png" alt="Risk score dashboard" width="900" />

### 2. Patient Dashboard
Searchable, sortable, visually dense. Every medication, condition, observation, and encounter comes from real FHIR R4 bundles.

<img src="./patient.png" alt="Patient detail view" width="900" />

### 3. Voice AI Outreach (via Vapi)
Call patients directly through the dashboard. See real time transcription.  
Useful for follow up calls, post discharge checks, and simple assessments.

<img src="./active_call.png" alt="Active call view with live transcription" width="900" />

### 4. Clinical Trial Matching
Surfaces relevant trials from ClinicalTrials.gov scoped to a patient’s conditions.

<img src="./clinical_trials.png" alt="Matching clinical trials modal" width="900" />

### 5. Transcript to FHIR (via PhenoML)
Send transcripts to PhenoML to produce structured FHIR resources for downstream EHR ingestion and care documentation.

---

## Machine Learning Model

The XGBoost model uses features derived from:
- demographics  
- chronic conditions  
- vitals and labs  
- encounter history  
- length of stay  
- procedure counts  

Returns a probability. The frontend converts that into tiers clinicians can act on. For the full training pipeline, refer to the `readmission-ml` repository.

## Design Principles

### Keep the Surface Area Small
- No ORM, no global state library, no backend frameworks hiding magic  
- File based FHIR bundles instead of spinning up databases  
- Direct fetch calls instead of client side abstractions

### Optimize Where Clinicians Notice
- Custom SVG sparklines that load instantly  
- Cached XGBoost predictions  
- Client side filtering for zero latency search  
- Lazy indexes for quick lookup on large bundles  

### Respect Clinical Standards
- Full **FHIR R4** structure for realistic integration work  
- Real coding systems: RxNorm, SNOMED, LOINC  
- Feature extraction mirrors what real health systems already collect

### Progressive Disclosure
- **Table to Detail** pattern: see everything at a glance, drill only when needed  
- Inline visuals that add clarity instead of noise  
- Contextual actions that show up only when relevant  
- Embedded **voice AI** for outreach and follow up

## Component Documentation

- `frontend/README.md` - UI architecture, sparklines, voice AI integration  
- `backend/README.md` - endpoints, prediction pipeline, FHIR parsing, transcript to FHIR  

---

## Quick Start

Get to a working demo in under five minutes.

**Backend**
```bash
cd backend
pip install -r requirements.txt
uvicorn api:app --reload --port 8000
```

**Frontend**
```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:3000