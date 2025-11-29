# Readmission Dashboard Frontend

A clinical decision support interface for monitoring 30-day hospital readmission risk. Built with Next.js, React, and Tailwind CSS.

## Design Philosophy

This prototype demonstrates a **workflow-first approach** to clinical applications:

### 1. Data Density Without Clutter
- **Inline visualizations**: SVG sparklines for weight trends embedded directly in table rows
- **Risk stratification**: Color-coded badges with percentage scores for quick scanning
- **Compact cards**: Medications, conditions, and vitals presented in scannable pill format
- No heavy charting libraries—custom SVG paths keep the bundle small and rendering fast

### 2. Progressive Disclosure
- **Table → Detail pattern**: Start with high-level patient list, drill down for clinical context
- **Contextual actions**: Call button appears only when patient has a phone number
- **Smart filtering**: Sidebar filters (All, Scheduled, High Priority, Followed) with live counts
- Real-time search across patient names and UIDs without leaving the main view

### 3. Embedded Voice Integration
- **Vapi SDK integration**: Voice AI assistant for patient outreach directly in the UI
- **Live transcription**: Real-time conversation display with role indicators (patient vs assistant)
- **Call state management**: Active call indicator, end call controls, transcript history
- Patient context automatically passed to voice assistant (name, address, phone)

### 4. Clinical Standards
- **FHIR compatibility**: Designed to consume FHIR R4 patient bundles from backend
- **Realistic data**: Displays medications (RxNorm codes), conditions (SNOMED), vitals (LOINC)
- **Time-series handling**: Body weight trends calculated from observation resources

### 5. Minimal Abstraction
- **No state management libraries**: Local storage + React state for followed patients
- **Direct API integration**: Simple fetch calls to backend, no complex client setup
- **Standard Next.js patterns**: Pages Router, API routes for backend proxy
- **Tailwind-first styling**: Utility classes, no CSS-in-JS or component library bloat

## Tech Stack

| Layer | Technology | Purpose |
|-------|-----------|---------|
| **Framework** | Next.js 15 (Pages Router) | Server-side rendering, routing, API proxy |
| **UI Library** | React 19 | Component architecture, hooks for state |
| **Styling** | Tailwind CSS v3 | Utility-first CSS, responsive design |
| **Voice AI** | Vapi Web SDK | Real-time voice calls and transcription |
| **Icons** | React Icons | Lightweight icon components (FA icons) |
| **Data Format** | FHIR R4 JSON | Patient demographics, observations, medications |

## Key Features

### Patient Table
- Sortable, searchable list of all patients
- Risk score badges (high/medium/low) with percentage values
- Inline weight trend sparklines (custom SVG rendering)
- Medication list preview (first 3 meds + count)
- One-click calling for patients with phone numbers
- Click-through to detailed patient view

### Patient Detail View
- **Demographics**: Name, DOB, age, gender, address, phone
- **Clinical Summary**: Active conditions, recent encounters, length of stay
- **Medications**: Full list with dosage and frequency
- **Vitals History**: Body weight, blood pressure, heart rate with timestamps
- **Risk Assessment**: Readmission probability with clinical context
- **Follow Toggle**: Mark patients for follow-up (persisted to localStorage)

### Voice Calling
- **Call initiation**: Click "Call" button to start voice conversation
- **Live transcript**: Real-time display of patient and AI responses
- **Call controls**: End call, dismiss transcript after completion
- **Multi-patient support**: Stop current call before dialing next patient
- **Context passing**: Patient details automatically sent to AI assistant

### Filtering & Search
- **All Patients**: Default view of entire patient list
- **Scheduled Calls**: Patients with valid phone numbers
- **High Priority**: Patients with high readmission risk (>60%)
- **Followed**: User-marked patients for ongoing monitoring
- **Text Search**: Filter by patient name or UID in real-time

## Project Structure

```
frontend/
├── pages/
│   ├── _app.js              # Global app wrapper, styles
│   ├── _document.js         # HTML document structure
│   ├── index.js             # Main dashboard page (table + call interface)
│   └── api/
│       └── patients.js      # Backend API proxy for patient data
├── components/
│   ├── PatientTable.js      # Patient list with sparklines and filtering
│   └── PatientDetail.js     # Detailed patient view with full clinical data
├── styles/
│   └── globals.css          # Tailwind directives and custom styles
├── public/                  # Static assets (favicon, etc.)
├── tailwind.config.js       # Tailwind CSS configuration
├── postcss.config.js        # PostCSS configuration for Tailwind
├── next.config.mjs          # Next.js configuration
└── package.json             # Dependencies and scripts
```

## Getting Started

### Prerequisites
- Node.js 18+ and npm
- Backend API running on `http://localhost:8000` (see `backend/README.md` for endpoints)
- Add .env file in frontend directory with the following variables:
  - VAPI_PUBLIC_KEY=your_public_key
  - VAPI_ASSISTANT_ID=your_assistant_id

### Installation

```bash
cd frontend
npm install
```

### Development

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### Production Build

```bash
npm run build
npm start
```

## API Integration

The frontend talks to the backend at `http://localhost:8000` and relies on these endpoints (see `backend/README.md` for full details):

- **GET `/patients?limit=100`** – populate the main patient table (risk scores, medications, conditions, vitals).
- **GET `/patients/{patient_id}/summary`** – fetch an AI-generated chart summary for a selected patient.
- **GET `/patients/{patient_id}/clinical-trials`** – fetch matching clinical trials for a selected patient.
- **POST `/transcript-to-fhir`** – convert a completed call transcript into FHIR resources (used by the FHIR viewer modal).

All calls are made with simple `fetch` from the browser or via the `pages/api` proxy where needed.

## Voice AI Configuration

The Vapi SDK is initialized in `pages/index.js`. You should wire your credentials from the `.env` variables into the config, for example:

```javascript
const vapiConfig = {
  assistantId: process.env.VAPI_ASSISTANT_ID ?? "YOUR_ASSISTANT_ID",
  publicKey: process.env.VAPI_PUBLIC_KEY ?? "YOUR_PUBLIC_KEY",
};
```

The assistant receives patient context via `variableValues`:
- `patientName`: Full name for personalized greeting
- `patientAddress`: For appointment confirmation
- `patientPhone`: For callback reference

## Future Improvements

Potential enhancements for production deployment:

1. **Authentication**: Add role-based access control (clinician vs admin)
2. **Real-time updates**: WebSocket integration for live risk score changes
3. **Backend pagination**: Load patients incrementally instead of all at once
4. **Persistent follow-ups**: Store followed patients in database
5. **Export functionality**: Download patient lists as CSV for reporting
6. **Mobile optimization**: Touch-friendly controls for tablets

---

Built as a prototype to demonstrate clinical workflow integration with ML-powered readmission prediction.