import { useEffect, useMemo, useState, useId } from "react";
import { FaPhone } from "react-icons/fa";
import {
  classNames,
  getInitials,
  formatAddress,
  formatPhone,
  formatRiskTag,
  getRiskTone,
} from "../utils/formatters";

const CHART_WIDTH = 140;
const CHART_HEIGHT = 40;
const CHART_PADDING = 4;

export function WeightSparkline({ timeline }) {
  const uniqueId = useId().replace(/:/g, '');
  const gradientId = `weightGradient-${uniqueId}`;

  const chartData = useMemo(() => {
    if (!timeline || timeline.length === 0) {
      return null;
    }

    const parsed = timeline
      .filter((point) => point && point.weight != null && point.date)
      .map((point) => {
        const date = new Date(point.date);
        const weight = Number(point.weight);
        return {
          ...point,
          date,
          weight,
        };
      })
      .filter((point) => !Number.isNaN(point.weight) && !Number.isNaN(point.date.getTime()))
      .sort((a, b) => a.date - b.date);

    if (parsed.length === 0) {
      return null;
    }

    const times = parsed.map((point) => point.date.getTime());
    const weights = parsed.map((point) => point.weight);

    const minTime = Math.min(...times);
    const maxTime = Math.max(...times);
    const timeRange = Math.max(maxTime - minTime, 1);

    const minWeight = Math.min(...weights);
    const maxWeight = Math.max(...weights);
    const weightRange = Math.max(maxWeight - minWeight, 0.0001);

    const points = parsed.map((point) => {
      const x =
        CHART_PADDING +
        ((point.date.getTime() - minTime) / timeRange) * (CHART_WIDTH - CHART_PADDING * 2);

      const weightRatio =
        weightRange === 0 ? 0.5 : (point.weight - minWeight) / weightRange;

      const y =
        CHART_PADDING +
        (1 - weightRatio) * (CHART_HEIGHT - CHART_PADDING * 2);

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
      minWeight,
      maxWeight,
    };
  }, [timeline]);

  if (!chartData) {
    return (
      <div className="flex h-10 w-36 items-center justify-center text-xs text-slate-400">
        No data
      </div>
    );
  }

  const { parsed, points, linePath, areaPath, minWeight, maxWeight } = chartData;
  const lastPoint = parsed[parsed.length - 1];
  const firstPoint = parsed[0];
  const delta = lastPoint.weight - firstPoint.weight;
  const trendColor = Math.abs(delta) < 0.05 ? '#64748b' : delta > 0 ? '#10b981' : '#ef4444';

  return (
    <div className="flex items-center gap-3">
      <svg
        viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
        className="h-10 w-36"
        role="img"
        aria-label="Body weight trend"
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
            strokeWidth="2"
            fill="none"
          />
        )}
        {points.map((point, index) => (
          <circle
            key={`weight-point-${parsed[index].date.toISOString()}`}
            cx={point.x}
            cy={point.y}
            r={index === points.length - 1 ? 3 : 2}
            fill={trendColor}
            stroke="white"
            strokeWidth={1}
          />
        ))}
      </svg>
      <div className="flex flex-col">
        <span className="text-sm font-semibold text-slate-900">{lastPoint.weight.toFixed(1)} kg</span>
        <span className="text-xs text-slate-500">{parsed.length} readings</span>
      </div>
    </div>
  );
}

export default function PatientTable({ onCallPatient, onRowClick, activeFilter = "all", onFilterCountsChange, callStatus = "idle", currentPatient = null }) {
  const [patients, setPatients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [followedPatients, setFollowedPatients] = useState(() => {
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem('followedPatients');
      return stored ? JSON.parse(stored) : [];
    }
    return [];
  });

  useEffect(() => {
    loadPatientCharts();
  }, []);

  // Listen for storage changes to update followed patients
  useEffect(() => {
    const handleStorageChange = () => {
      if (typeof window !== 'undefined') {
        const stored = localStorage.getItem('followedPatients');
        setFollowedPatients(stored ? JSON.parse(stored) : []);
      }
    };

    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('followedPatients', JSON.stringify(followedPatients));
    }
  }, [followedPatients]);

  const loadPatientCharts = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/patients');
      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }
      const data = await response.json();
      setPatients(data);

    } catch (err) {
      setError(err.message);
      console.error('Error loading patient charts:', err);
    } finally {
      setLoading(false);
    }
  };

  const filterPatients = useMemo(() => {
    let filtered = patients;

    // Apply active filter
    switch (activeFilter) {
      case "scheduled":
        // Patients with phone numbers (ready for calls)
        filtered = patients.filter(patient => 
          patient.phone && patient.phone !== 'No phone'
        );
        break;
      case "high-priority":
        // High risk patients
        filtered = patients.filter(patient => 
          patient.readmission_risk_tag === 'high'
        );
        break;
      case "followed":
        // Followed patients (stored in localStorage)
        filtered = patients.filter(patient => 
          followedPatients.includes(patient.id)
        );
        break;
      case "all":
      default:
        filtered = patients;
        break;
    }

    return filtered;
  }, [patients, activeFilter, followedPatients]);

  const filteredPatients = useMemo(() => {
    if (!searchQuery.trim()) return filterPatients;
    
    const query = searchQuery.toLowerCase();
    return filterPatients.filter(patient => {
      const name = [patient.given, patient.family].filter(Boolean).join(' ').toLowerCase();
      const id = patient.id ? String(patient.id).toLowerCase() : '';
      return name.includes(query) || id.includes(query);
    });
  }, [filterPatients, searchQuery]);

  // Calculate filter counts
  const filterCounts = useMemo(() => {
    return {
      all: patients.length,
      scheduled: patients.filter(p => p.phone && p.phone !== 'No phone').length,
      'high-priority': patients.filter(p => p.readmission_risk_tag === 'high').length,
      followed: followedPatients.length,
    };
  }, [patients, followedPatients]);

  // Notify parent of filter counts changes
  useEffect(() => {
    if (onFilterCountsChange) {
      onFilterCountsChange(filterCounts);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterCounts]);

  const patientCount = filteredPatients.length;
  const hasPatients = patientCount > 0;

  return (
    <div className="space-y-3">
      {/* Header with Search */}
      <div className="border border-slate-300 bg-white p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Patient Data</h2>
            <p className="mt-0.5 text-xs text-slate-600">
              {patientCount} of {patients.length} patients
              {searchQuery && " matching search"}
            </p>
          </div>
          <div className="relative">
            <input
              type="text"
              placeholder="Search by UID or patient name..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full border border-slate-300 bg-white px-3 py-1.5 pl-8 text-sm text-slate-900 placeholder-slate-400 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600 sm:w-72"
            />
            <svg
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            {searchQuery && (
              <button
                onClick={() => setSearchQuery("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
              >
                <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Patient Table */}
      <div className="overflow-hidden border border-slate-300 bg-white">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200">
            <thead className="bg-slate-50">
              <tr>
                <th scope="col" className="border-b border-slate-300 px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-slate-700">
                  Patient UID
                </th>
                <th scope="col" className="border-b border-slate-300 px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-slate-700">
                  Patient Name
                </th>
                <th scope="col" className="border-b border-slate-300 px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-slate-700">
                  Risk Score
                </th>
                <th scope="col" className="border-b border-slate-300 px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-slate-700">
                  Weight Trend
                </th>
                <th scope="col" className="border-b border-slate-300 px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-slate-700">
                  Medications
                </th>
                <th scope="col" className="border-b border-slate-300 px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-slate-700">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-6 py-12 text-center text-sm text-slate-500">
                    Loading patients...
                  </td>
                </tr>
              ) : error ? (
                <tr>
                  <td colSpan={6} className="px-6 py-12 text-center text-sm text-red-500">
                    Error loading patients: {error}
                  </td>
                </tr>
              ) : !hasPatients ? (
                <tr>
                  <td colSpan={6} className="px-6 py-12 text-center text-sm text-slate-500">
                    {searchQuery ? 'No patients match your search' : 'No patients found'}
                  </td>
                </tr>
              ) : (
                filteredPatients.map((patient, patientIdx) => {
                  const displayName = [patient.given, patient.family].filter(Boolean).join(' ') || 'Unnamed patient';
                  const patientInitials = getInitials(patient.given, patient.family);
                  const formattedAddress = formatAddress(patient.address);
                  const formattedPhone = formatPhone(patient.phone);
                  const riskTone = getRiskTone(patient.readmission_risk_tag);
                  const riskLabel = formatRiskTag(patient.readmission_risk_tag);
                  const patientUid = patient.id ? String(patient.id).slice(-9) : 'N/A';
                  const hasDialablePhone = patient.phone && patient.phone !== 'No phone';
                  const callPayload = {
                    ...patient,
                    name: displayName,
                    address: formattedAddress,
                    phone: hasDialablePhone ? patient.phone : '',
                  };
                  const isCurrentPatient = currentPatient && (
                    currentPatient.id === patient.id ||
                    (currentPatient.given === patient.given && currentPatient.family === patient.family)
                  );
                  const isCallActive = callStatus === "calling";
                  const canCall = hasDialablePhone && onCallPatient && (!isCallActive || isCurrentPatient);
                  
                  const handleCall = (e) => {
                    e.stopPropagation();
                    if (!canCall) return;
                    onCallPatient(callPayload);
                  };
                  const handleRowClick = () => {
                    if (onRowClick) {
                      onRowClick(patient);
                    }
                  };
                  return (
                    <tr
                      key={patient.id ?? patientIdx}
                      onClick={handleRowClick}
                      className={classNames(
                        "cursor-pointer transition-colors hover:bg-slate-50",
                        isCurrentPatient && isCallActive && "bg-blue-50"
                      )}
                    >
                      <td className="whitespace-nowrap border-b border-slate-200 px-4 py-3">
                        <span className="font-mono text-sm text-slate-900">{patientUid}</span>
                      </td>
                      <td className="whitespace-nowrap border-b border-slate-200 px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center bg-slate-200 text-xs font-medium text-slate-700">
                            {patientInitials}
                          </div>
                          <div>
                            <div className="text-sm font-medium text-slate-900">{displayName}</div>
                            {formattedPhone && (
                              <div className="text-xs text-slate-500">{formattedPhone}</div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="border-b border-slate-200 px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className={`inline-flex items-center gap-1 border px-2 py-0.5 text-xs font-medium ${riskTone.badge}`}>
                            <span className={`h-1 w-1 ${riskTone.dot}`} />
                            {riskLabel}
                          </span>
                          {patient.readmission_risk && patient.readmission_risk !== 'unknown' && (
                            <span className="text-xs text-slate-600">
                              {patient.readmission_risk}%
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="border-b border-slate-200 px-4 py-3">
                        <WeightSparkline timeline={patient.body_weight_timeline} />
                      </td>
                      <td className="border-b border-slate-200 px-4 py-3">
                        {Array.isArray(patient.med_list) && patient.med_list.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {patient.med_list.slice(0, 3).map((med) => (
                              <span
                                key={med}
                                className="inline-flex items-center bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700"
                              >
                                {med}
                              </span>
                            ))}
                            {patient.med_list.length > 3 && (
                              <span className="inline-flex items-center bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700">
                                +{patient.med_list.length - 3}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">None</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap border-b border-slate-200 px-4 py-3">
                        <button
                          type="button"
                          onClick={handleCall}
                          disabled={!canCall}
                          className={classNames(
                            'inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-medium focus:outline-none focus:ring-1 focus:ring-blue-600',
                            isCurrentPatient && isCallActive
                              ? 'border-emerald-600 bg-emerald-50 text-emerald-700 cursor-default'
                              : canCall
                              ? 'border-blue-600 bg-white text-blue-600 hover:bg-blue-50'
                              : 'cursor-not-allowed border-slate-300 bg-slate-50 text-slate-400'
                          )}
                        >
                          <FaPhone className="h-3 w-3" />
                          {isCurrentPatient && isCallActive ? 'Calling...' : 'Call'}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
