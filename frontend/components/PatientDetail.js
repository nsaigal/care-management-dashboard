import { FaPhone, FaArrowLeft, FaStar } from "react-icons/fa";
import { useState, useEffect, useMemo, useId } from "react";
import { WeightSparkline } from "./PatientTable";
import {
  formatAddress,
  formatPhone,
  formatRiskTag,
  formatDate,
  formatDateTime,
  calculateAge,
  getInitials,
  getRiskTone,
  READMISSION_TONES,
} from "../utils/formatters";

const CHART_WIDTH = 200;
const CHART_HEIGHT = 60;
const CHART_PADDING = 8;

function ReadmissionRiskSparkline({ timeline }) {
  const uniqueId = useId().replace(/:/g, '');
  const gradientId = `riskGradient-${uniqueId}`;

  const chartData = useMemo(() => {
    if (!timeline || timeline.length === 0) {
      return null;
    }

    const parsed = timeline
      .filter((point) => point && point.readmission_risk != null && point.date)
      .map((point) => {
        const date = new Date(point.date);
        const risk = Number(point.readmission_risk);
        return {
          ...point,
          date,
          risk,
        };
      })
      .filter((point) => !Number.isNaN(point.risk) && !Number.isNaN(point.date.getTime()))
      .sort((a, b) => a.date - b.date);

    if (parsed.length === 0) {
      return null;
    }

    const times = parsed.map((point) => point.date.getTime());
    const risks = parsed.map((point) => point.risk);

    const minTime = Math.min(...times);
    const maxTime = Math.max(...times);
    const timeRange = Math.max(maxTime - minTime, 1);

    const minRisk = 0; // Fixed scale from 0 to 100
    const maxRisk = 100;
    const riskRange = maxRisk - minRisk;

    const points = parsed.map((point) => {
      const x =
        CHART_PADDING +
        ((point.date.getTime() - minTime) / timeRange) * (CHART_WIDTH - CHART_PADDING * 2);

      const riskRatio = (point.risk - minRisk) / riskRange;

      const y =
        CHART_PADDING +
        (1 - riskRatio) * (CHART_HEIGHT - CHART_PADDING * 2);

      return { x, y };
    });

    const linePath = points
      .map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
      .join(' ');

    const baseY = CHART_HEIGHT - CHART_PADDING;

    const areaPath =
      points.length > 1
        ? `${linePath} L ${points[points.length - 1].x.toFixed(2)} ${baseY} L ${points[0].x.toFixed(2)} ${baseY} Z`
        : null;

    return {
      parsed,
      points,
      linePath,
      areaPath,
      minRisk,
      maxRisk,
    };
  }, [timeline]);

  if (!chartData) {
    return null;
  }

  const { parsed, points, linePath, areaPath } = chartData;
  const lastPoint = parsed[parsed.length - 1];
  
  // Color based on current risk level
  const getRiskColor = (risk) => {
    if (risk >= 50) return '#ef4444'; // red
    if (risk >= 30) return '#f59e0b'; // amber
    return '#10b981'; // green
  };

  const trendColor = getRiskColor(lastPoint.risk);

  return (
    <div className="space-y-3">
      <svg
        viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
        className="h-16 w-full"
        role="img"
        aria-label="Readmission risk trend"
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={trendColor} stopOpacity="0.2" />
            <stop offset="100%" stopColor={trendColor} stopOpacity="0.05" />
          </linearGradient>
        </defs>
        {areaPath && (
          <path
            d={areaPath}
            fill={`url(#${gradientId})`}
          />
        )}
        {linePath && (
          <path
            d={linePath}
            stroke={trendColor}
            strokeWidth="2.5"
            fill="none"
          />
        )}
        {points.map((point, index) => (
          <circle
            key={`risk-point-${parsed[index].date.toISOString()}`}
            cx={point.x}
            cy={point.y}
            r={index === points.length - 1 ? 4 : 3}
            fill={getRiskColor(parsed[index].risk)}
            stroke="white"
            strokeWidth={1.5}
          />
        ))}
      </svg>
      <div className="flex items-center justify-between text-xs text-slate-500">
        <span>{formatDate(parsed[0].date)}</span>
        <span>{parsed.length} encounter{parsed.length !== 1 ? 's' : ''}</span>
        <span>{formatDate(lastPoint.date)}</span>
      </div>
    </div>
  );
}


export default function PatientDetail({ patient, onBack, onCallPatient, onFollowChange, callStatus = "idle", currentPatient = null }) {
  if (!patient) return null;

  const [isFollowed, setIsFollowed] = useState(() => {
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem('followedPatients');
      const followed = stored ? JSON.parse(stored) : [];
      return followed.includes(patient.id);
    }
    return false;
  });

  const [chartSummary, setChartSummary] = useState(null);
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [summaryError, setSummaryError] = useState(null);

  const [clinicalTrials, setClinicalTrials] = useState(null);
  const [loadingTrials, setLoadingTrials] = useState(false);
  const [trialsError, setTrialsError] = useState(null);
  const [showTrialsModal, setShowTrialsModal] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem('followedPatients');
      const followed = stored ? JSON.parse(stored) : [];
      setIsFollowed(followed.includes(patient.id));
    }
  }, [patient.id]);

  const fetchChartSummary = async () => {
    setLoadingSummary(true);
    setSummaryError(null);
    try {
      const response = await fetch(`/api/patient-summary?patientId=${patient.id}`);
      if (!response.ok) {
        throw new Error(`Failed to fetch summary: ${response.statusText}`);
      }
      const data = await response.json();
      setChartSummary(data);
    } catch (error) {
      console.error('Error fetching chart summary:', error);
      setSummaryError(error.message);
    } finally {
      setLoadingSummary(false);
    }
  };

  const fetchClinicalTrials = async () => {
    setLoadingTrials(true);
    setTrialsError(null);
    try {
      const response = await fetch(`/api/clinical-trials?patientId=${patient.id}&maxResults=10`);
      if (!response.ok) {
        throw new Error(`Failed to fetch trials: ${response.statusText}`);
      }
      const data = await response.json();
      setClinicalTrials(data);
      setShowTrialsModal(true);
    } catch (error) {
      console.error('Error fetching clinical trials:', error);
      setTrialsError(error.message);
      setShowTrialsModal(true);
    } finally {
      setLoadingTrials(false);
    }
  };

  const displayName = [patient.given, patient.family].filter(Boolean).join(' ') || 'Unnamed patient';
  const patientInitials = getInitials(patient.given, patient.family);
  const formattedAddress = formatAddress(patient.address);
  const formattedPhone = formatPhone(patient.phone);
  const riskTone = getRiskTone(patient.readmission_risk_tag);
  const riskLabel = formatRiskTag(patient.readmission_risk_tag);
  const patientUid = patient.id ? String(patient.id).slice(-9) : 'N/A';
  const hasDialablePhone = patient.phone && patient.phone !== 'No phone';
  
  const isCurrentPatient = currentPatient && (
    currentPatient.id === patient.id ||
    (currentPatient.given === patient.given && currentPatient.family === patient.family)
  );
  const isCallActive = callStatus === "calling";
  const canCall = hasDialablePhone && onCallPatient && (!isCallActive || isCurrentPatient);

  const handleCall = () => {
    if (!canCall) return;
    const callPayload = {
      ...patient,
      name: displayName,
      address: formattedAddress,
      phone: hasDialablePhone ? patient.phone : '',
    };
    onCallPatient(callPayload);
  };

  const handleFollowToggle = () => {
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem('followedPatients');
      const followed = stored ? JSON.parse(stored) : [];
      
      if (isFollowed) {
        const updated = followed.filter(id => id !== patient.id);
        localStorage.setItem('followedPatients', JSON.stringify(updated));
        setIsFollowed(false);
      } else {
        const updated = [...followed, patient.id];
        localStorage.setItem('followedPatients', JSON.stringify(updated));
        setIsFollowed(true);
      }
      
      // Trigger a storage event to notify other components
      window.dispatchEvent(new Event('storage'));
      
      if (onFollowChange) {
        onFollowChange();
      }
    }
  };

  return (
    <div className="space-y-4">
      {/* Clinical Trials Modal */}
      {showTrialsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50" onClick={() => setShowTrialsModal(false)}>
          <div className="relative max-h-[90vh] w-full max-w-4xl overflow-y-auto border border-slate-300 bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between border-b border-slate-200 pb-4">
              <h2 className="text-lg font-semibold text-slate-900">Matching Clinical Trials</h2>
              <button
                onClick={() => setShowTrialsModal(false)}
                className="flex h-8 w-8 items-center justify-center border border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
              >
                ✕
              </button>
            </div>
            
            {trialsError && (
              <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 text-sm">
                Error: {trialsError}
              </div>
            )}
            
            {loadingTrials && (
              <div className="flex items-center justify-center py-12">
                <div className="text-sm text-slate-500">Searching ClinicalTrials.gov...</div>
              </div>
            )}
            
            {clinicalTrials && !trialsError && !loadingTrials && (
              <div className="space-y-4">
                {clinicalTrials.trials && clinicalTrials.trials.length > 0 ? (
                  <>
                    <div className="p-3 bg-blue-50 border border-blue-200">
                      <p className="text-sm text-slate-900">
                        Found <strong>{clinicalTrials.total_count}</strong> trials for: <strong>{clinicalTrials.search_condition}</strong>
                      </p>
                    </div>
                    
                    <div className="space-y-3">
                      {clinicalTrials.trials.map((trial, idx) => (
                        <div key={idx} className="border border-slate-200 p-4 hover:bg-slate-50 transition-colors">
                          <div className="flex items-start justify-between gap-3 mb-2">
                            <div>
                              <h3 className="text-sm font-semibold text-slate-900">{trial.title}</h3>
                              <p className="text-xs text-blue-600 mt-1">{trial.nct_id}</p>
                            </div>
                            <div className="flex gap-2">
                              {trial.phase && (
                                <span className="inline-flex items-center px-2 py-0.5 text-xs font-medium bg-purple-50 text-purple-700 border border-purple-200 whitespace-nowrap">
                                  {trial.phase}
                                </span>
                              )}
                              <span className={`inline-flex items-center px-2 py-0.5 text-xs font-medium whitespace-nowrap ${
                                trial.status === 'RECRUITING' 
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-slate-100 text-slate-600 border border-slate-200'
                              }`}>
                                {trial.status}
                              </span>
                            </div>
                          </div>
                          
                          {trial.brief_summary && (
                            <p className="text-xs text-slate-600 mb-3">{trial.brief_summary}</p>
                          )}
                          
                          {trial.criteria && (
                            <div className="mb-3 p-2 bg-slate-50 border border-slate-200">
                              <p className="text-xs font-semibold text-slate-700 mb-1">Eligibility Criteria:</p>
                              <p className="text-xs text-slate-600 line-clamp-3">{trial.criteria}</p>
                            </div>
                          )}
                          
                          <div className="flex items-center justify-between">
                            <div className="flex gap-4 text-xs text-slate-500">
                              {trial.sex && <span>Sex: {trial.sex}</span>}
                              {trial.minimum_age && <span>Age: {trial.minimum_age}+</span>}
                            </div>
                            
                            <a
                              href={`https://clinicaltrials.gov/study/${trial.nct_id}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800 hover:underline font-medium"
                            >
                              View Details →
                            </a>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="p-4 bg-slate-50 border border-slate-200">
                    <p className="text-sm text-slate-600">{clinicalTrials.message || 'No trials found for this patient\'s conditions.'}</p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Header */}
      <div className="border border-slate-300 bg-white p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={onBack}
              className="flex items-center justify-center border border-slate-300 bg-white p-1.5 hover:bg-slate-50"
            >
              <FaArrowLeft className="h-3.5 w-3.5 text-slate-600" />
            </button>
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center bg-slate-200 text-sm font-medium text-slate-700">
                {patientInitials}
              </div>
              <div>
                <h1 className="text-lg font-semibold text-slate-900">{displayName}</h1>
                <p className="text-xs text-slate-500">UID: {patientUid}</p>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleFollowToggle}
              className={`flex items-center gap-1.5 border px-3 py-1.5 text-xs font-medium transition-colors ${
                isFollowed
                  ? 'border-amber-600 bg-amber-50 text-amber-700 hover:bg-amber-100'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <FaStar className={`h-3 w-3 ${isFollowed ? 'fill-amber-600' : ''}`} />
              {isFollowed ? 'Followed' : 'Follow'}
            </button>
            <button
              onClick={fetchClinicalTrials}
              disabled={loadingTrials}
              className={`flex items-center gap-1.5 border px-3 py-1.5 text-xs font-medium transition-colors ${
                loadingTrials
                  ? 'border-slate-300 bg-slate-50 text-slate-400 cursor-not-allowed'
                  : 'border-purple-600 bg-white text-purple-600 hover:bg-purple-50'
              }`}
            >
              {loadingTrials ? 'Searching...' : 'Find Clinical Trials'}
            </button>
            {hasDialablePhone && (
              <button
                onClick={handleCall}
                disabled={!canCall}
                className={`flex items-center gap-1.5 border px-3 py-1.5 text-xs font-medium transition-colors ${
                  isCurrentPatient && isCallActive
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-700 cursor-default'
                    : canCall
                    ? 'border-blue-600 bg-white text-blue-600 hover:bg-blue-50'
                    : 'cursor-not-allowed border-slate-300 bg-slate-50 text-slate-400'
                }`}
              >
                <FaPhone className="h-3 w-3" />
                {isCurrentPatient && isCallActive ? 'Calling...' : 'Call Patient'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Patient Information */}
      <div className="grid gap-4 md:grid-cols-2">
        {/* Demographics */}
        <div className="border border-slate-300 bg-white p-4">
          <h2 className="mb-3 text-sm font-semibold text-slate-900">Demographics</h2>
          <div className="space-y-2 text-sm">
            <div>
              <span className="text-slate-500">Name:</span>
              <span className="ml-2 font-medium text-slate-900">{displayName}</span>
            </div>
            {patient.demographics?.birth_date && (
              <div>
                <span className="text-slate-500">Birth Date:</span>
                <span className="ml-2 text-slate-900">
                  {formatDate(patient.demographics.birth_date)}
                  {calculateAge(patient.demographics.birth_date) !== null && (
                    <span className="text-slate-500"> ({calculateAge(patient.demographics.birth_date)} years old)</span>
                  )}
                </span>
              </div>
            )}
            {patient.demographics?.birth_sex && (
              <div>
                <span className="text-slate-500">Sex:</span>
                <span className="ml-2 text-slate-900">{patient.demographics.birth_sex}</span>
              </div>
            )}
            {patient.demographics?.race && (
              <div>
                <span className="text-slate-500">Race:</span>
                <span className="ml-2 text-slate-900">{patient.demographics.race}</span>
              </div>
            )}
            {patient.demographics?.marital_status && (
              <div>
                <span className="text-slate-500">Marital Status:</span>
                <span className="ml-2 text-slate-900">{patient.demographics.marital_status}</span>
              </div>
            )}
            {patient.demographics?.language && (
              <div>
                <span className="text-slate-500">Language:</span>
                <span className="ml-2 text-slate-900">{patient.demographics.language}</span>
              </div>
            )}
            {formattedAddress && (
              <div>
                <span className="text-slate-500">Address:</span>
                <span className="ml-2 text-slate-900">{formattedAddress}</span>
              </div>
            )}
            {formattedPhone ? (
              <div>
                <span className="text-slate-500">Phone:</span>
                <span className="ml-2 text-slate-900">{formattedPhone}</span>
              </div>
            ) : (
              <div>
                <span className="text-slate-500">Phone:</span>
                <span className="ml-2 text-slate-400">Not available</span>
              </div>
            )}
          </div>
        </div>

        {/* Readmission Risk */}
        <div className="border border-slate-300 bg-white p-4">
          <h2 className="mb-3 text-sm font-semibold text-slate-900">Readmission Risk</h2>
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <span className={`inline-flex items-center gap-1 border px-2 py-1 text-xs font-medium ${riskTone.badge}`}>
                <span className={`h-1 w-1 ${riskTone.dot}`} />
                {riskLabel}
              </span>
              {patient.readmission_risk && patient.readmission_risk !== 'unknown' && (
                <span className="text-sm font-semibold text-slate-900">
                  {patient.readmission_risk}% probability
                </span>
              )}
            </div>
            {patient.readmission_risk && patient.readmission_risk !== 'unknown' ? (
              <p className="text-xs text-slate-600">
                Based on clinical data analysis, this patient has a {patient.readmission_risk}% probability of readmission within 30 days.
              </p>
            ) : (
              <p className="text-xs text-slate-500">Risk assessment pending</p>
            )}
            {patient.readmission_timeline && patient.readmission_timeline.length > 0 && (
              <div className="mt-3 border-t border-slate-200 pt-3">
                <h3 className="mb-2 text-xs font-semibold text-slate-700">Risk Over Time</h3>
                <ReadmissionRiskSparkline timeline={patient.readmission_timeline} />
              </div>
            )}
          </div>
        </div>

        {/* AI Chart Summary */}
        <div className="border border-slate-300 bg-white p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-slate-900">AI Chart Summary</h2>
            <button
              onClick={fetchChartSummary}
              disabled={loadingSummary}
              className={`px-2.5 py-1 text-xs font-medium border transition-colors ${
                loadingSummary
                  ? 'border-slate-300 bg-slate-50 text-slate-400 cursor-not-allowed'
                  : 'border-blue-600 bg-white text-blue-600 hover:bg-blue-50'
              }`}
            >
              {loadingSummary ? 'Loading...' : chartSummary ? 'Refresh' : 'Generate'}
            </button>
          </div>
          
          {summaryError && (
            <div className="p-2 bg-red-50 border border-red-200 text-red-700 text-xs">
              Error: {summaryError}
            </div>
          )}
          
          {chartSummary && !summaryError && (
            <div className="space-y-2">
              <div className="p-2.5 bg-blue-50 border border-blue-200">
                <p className="text-xs leading-relaxed text-slate-900">{chartSummary.summary}</p>
              </div>
              <div className="text-xs text-slate-500">
                <span className="italic">
                  Note: This summary was AI-generated and should be verified against the original medical records.
                </span>
              </div>
            </div>
          )}
          
          {!chartSummary && !loadingSummary && !summaryError && (
            <p className="text-xs text-slate-400">Click "Generate" to create an AI summary of chart notes.</p>
          )}
        </div>

        {/* Anthropometrics */}
        <div className="border border-slate-300 bg-white p-4">
          <h2 className="mb-3 text-sm font-semibold text-slate-900">Anthropometrics</h2>
          <div className="space-y-2 text-sm">
            {patient.height && (
              <div>
                <span className="text-slate-500">Height:</span>
                <span className="ml-2 font-medium text-slate-900">
                  {Math.round(patient.height.value)} {patient.height.unit}
                </span>
                <span className="ml-2 text-xs text-slate-400">
                  ({formatDate(patient.height.date)})
                </span>
              </div>
            )}
            {patient.bmi && (
              <div>
                <span className="text-slate-500">BMI:</span>
                <span className="ml-2 font-medium text-slate-900">{Math.round(patient.bmi * 10) / 10}</span>
              </div>
            )}
            {!patient.height && !patient.bmi && (
              <p className="text-sm text-slate-400">No anthropometric data available</p>
            )}
          </div>
        </div>

        {/* Body Weight Timeline */}
        <div className="border border-slate-300 bg-white p-4">
          <h2 className="mb-3 text-sm font-semibold text-slate-900">Body Weight Timeline</h2>
          <WeightSparkline timeline={patient.body_weight_timeline} />
        </div>

        {/* Social History */}
        {patient.smoking_status && (
          <div className="border border-slate-300 bg-white p-4">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Social History</h2>
            <div className="space-y-2 text-sm">
              <div>
                <span className="text-slate-500">Smoking Status:</span>
                <span className="ml-2 font-medium text-slate-900">{patient.smoking_status}</span>
              </div>
            </div>
          </div>
        )}

        {/* Blood Pressure */}
        {Array.isArray(patient.blood_pressure) && patient.blood_pressure.length > 0 && (
          <div className="border border-slate-300 bg-white p-4 md:col-span-2">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Blood Pressure History</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200">
                    <th className="pb-2 text-left font-semibold text-slate-700">Date</th>
                    <th className="pb-2 text-left font-semibold text-slate-700">Systolic</th>
                    <th className="pb-2 text-left font-semibold text-slate-700">Diastolic</th>
                  </tr>
                </thead>
                <tbody>
                  {patient.blood_pressure.slice(0, 5).map((bp, idx) => (
                    <tr key={idx} className="border-b border-slate-100 last:border-0">
                      <td className="py-2 text-slate-600">{formatDate(bp.date)}</td>
                      <td className="py-2 text-slate-900">
                        {bp.systolic !== null ? `${Math.round(bp.systolic)} ${bp.unit}` : 'N/A'}
                      </td>
                      <td className="py-2 text-slate-900">
                        {bp.diastolic !== null ? `${Math.round(bp.diastolic)} ${bp.unit}` : 'N/A'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Laboratory Values */}
        {patient.labs && (patient.labs.glucose?.length > 0 || patient.labs.creatinine?.length > 0 || patient.labs.hba1c?.length > 0) && (
          <div className="border border-slate-300 bg-white p-4 md:col-span-2">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Laboratory Values</h2>
            <div className="grid gap-4 md:grid-cols-3">
              {/* Glucose */}
              {patient.labs.glucose && patient.labs.glucose.length > 0 && (
                <div>
                  <h3 className="mb-2 text-xs font-semibold text-slate-700">Glucose</h3>
                  <div className="space-y-1">
                    {patient.labs.glucose.slice(0, 3).map((lab, idx) => (
                      <div key={idx} className="flex justify-between text-xs">
                        <span className="text-slate-500">{formatDate(lab.date)}</span>
                        <span className="font-medium text-slate-900">{Math.round(lab.value)} {lab.unit}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              
              {/* Creatinine */}
              {patient.labs.creatinine && patient.labs.creatinine.length > 0 && (
                <div>
                  <h3 className="mb-2 text-xs font-semibold text-slate-700">Creatinine</h3>
                  <div className="space-y-1">
                    {patient.labs.creatinine.slice(0, 3).map((lab, idx) => (
                      <div key={idx} className="flex justify-between text-xs">
                        <span className="text-slate-500">{formatDate(lab.date)}</span>
                        <span className="font-medium text-slate-900">{Math.round(lab.value * 100) / 100} {lab.unit}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              
              {/* HbA1c */}
              {patient.labs.hba1c && patient.labs.hba1c.length > 0 && (
                <div>
                  <h3 className="mb-2 text-xs font-semibold text-slate-700">HbA1c</h3>
                  <div className="space-y-1">
                    {patient.labs.hba1c.slice(0, 3).map((lab, idx) => (
                      <div key={idx} className="flex justify-between text-xs">
                        <span className="text-slate-500">{formatDate(lab.date)}</span>
                        <span className="font-medium text-slate-900">{Math.round(lab.value * 10) / 10} {lab.unit}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Conditions */}
        {Array.isArray(patient.conditions) && patient.conditions.length > 0 && (
          <div className="border border-slate-300 bg-white p-4 md:col-span-2">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Conditions</h2>
            <div className="space-y-3">
              {patient.conditions.map((condition, idx) => (
                <div key={idx} className="flex items-start justify-between border-b border-slate-100 pb-3 last:border-0">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <p className="text-sm font-medium text-slate-900">{condition.description}</p>
                      <span className={`inline-flex items-center px-2 py-0.5 text-xs font-medium ${
                        condition.clinical_status === 'active' 
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-slate-100 text-slate-600 border border-slate-200'
                      }`}>
                        {condition.clinical_status || 'unknown'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500">Code: {condition.code}</p>
                  </div>
                  <div className="ml-4 text-right">
                    <p className="text-xs text-slate-500">Onset: {formatDate(condition.onset_date)}</p>
                    {condition.abatement_date && (
                      <p className="text-xs text-slate-500">Resolved: {formatDate(condition.abatement_date)}</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Active Medications */}
        <div className="border border-slate-300 bg-white p-4 md:col-span-2">
          <h2 className="mb-3 text-sm font-semibold text-slate-900">Active Medications</h2>
          {Array.isArray(patient.med_list) && patient.med_list.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {patient.med_list.map((med, idx) => (
                <span
                  key={idx}
                  className="inline-flex items-center bg-slate-100 px-2 py-1 text-xs text-slate-700"
                >
                  {med}
                </span>
              ))}
            </div>
          ) : (
            <p className="text-sm text-slate-400">No active medications recorded</p>
          )}
        </div>

        {/* Procedures */}
        {Array.isArray(patient.procedures) && patient.procedures.length > 0 && (
          <div className="border border-slate-300 bg-white p-4 md:col-span-2">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Recent Procedures</h2>
            <div className="space-y-2">
              {patient.procedures.slice(0, 10).map((procedure, idx) => (
                <div key={idx} className="flex items-start justify-between border-b border-slate-100 pb-2 last:border-0">
                  <p className="flex-1 text-sm text-slate-900">{procedure.description}</p>
                  <p className="ml-4 text-xs text-slate-500">{formatDate(procedure.date)}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Encounters */}
        {Array.isArray(patient.encounters) && patient.encounters.length > 0 && (
          <div className="border border-slate-300 bg-white p-4 md:col-span-2">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Encounter History</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200">
                    <th className="pb-2 text-left font-semibold text-slate-700">Date</th>
                    <th className="pb-2 text-left font-semibold text-slate-700">Type</th>
                    <th className="pb-2 text-left font-semibold text-slate-700">Class</th>
                    <th className="pb-2 text-left font-semibold text-slate-700">Status</th>
                    <th className="pb-2 text-right font-semibold text-slate-700">Length of Stay</th>
                  </tr>
                </thead>
                <tbody>
                  {patient.encounters.slice(0, 10).map((encounter, idx) => (
                    <tr key={idx} className="border-b border-slate-100 last:border-0">
                      <td className="py-2 text-slate-600">{formatDate(encounter.start)}</td>
                      <td className="py-2 text-slate-900">{encounter.type || 'N/A'}</td>
                      <td className="py-2">
                        <span className="inline-flex items-center px-2 py-0.5 text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200">
                          {encounter.class_display}
                        </span>
                      </td>
                      <td className="py-2 text-slate-600">{encounter.status}</td>
                      <td className="py-2 text-right text-slate-900">
                        {encounter.length_of_stay_days !== null && encounter.length_of_stay_days > 0 ? (
                          `${encounter.length_of_stay_days} days`
                        ) : encounter.length_of_stay_hours !== null ? (
                          `${encounter.length_of_stay_hours} hrs`
                        ) : (
                          'N/A'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Chart Note Summary */}
        {patient.chart_note_summary && patient.chart_note_summary !== 'unknown' && (
          <div className="border border-slate-300 bg-white p-4 md:col-span-2">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Chart Note Summary</h2>
            <p className="text-sm leading-relaxed text-slate-700">{patient.chart_note_summary}</p>
          </div>
        )}
      </div>
    </div>
  );
}

