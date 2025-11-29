import Head from "next/head";
import { useState, useEffect, useRef } from "react";
import Vapi from "@vapi-ai/web";
import PatientTable from "../components/PatientTable";
import PatientDetail from "../components/PatientDetail";
import FhirResourceViewer from "../components/FhirResourceViewer";
import { FaPhone, FaTimes } from "react-icons/fa";

function formatPhoneNumber(rawPhone) {
  if (!rawPhone || rawPhone === "No phone") {
    return null;
  }

  const digits = String(rawPhone).replace(/[^\d]/g, "");
  if (digits.length === 10) {
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  }

  if (digits.length === 11 && digits.startsWith("1")) {
    return `+1 (${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`;
  }

  return rawPhone;
}

function formatCallAddress(address) {
  if (!address) {
    return "Address not available";
  }

  if (typeof address === "string") {
    return address;
  }

  const { line, city, state, postal_code: postalCode } = address;
  const fragments = [];
  if (line) fragments.push(line);
  if (city) fragments.push(city);
  const stateZip = [state, postalCode].filter(Boolean).join(" ");
  if (stateZip) fragments.push(stateZip.trim());

  return fragments.length ? fragments.join(", ") : "Address not available";
}

export default function Home() {
  const [callStatus, setCallStatus] = useState("idle");
  const [transcript, setTranscript] = useState([]);
  const [currentPatient, setCurrentPatient] = useState(null);
  const [selectedPatient, setSelectedPatient] = useState(null);
  const [activeFilter, setActiveFilter] = useState("all");
  const [filterCounts, setFilterCounts] = useState({
    all: 0,
    scheduled: 0,
    'high-priority': 0,
    followed: 0,
  });
  const [vapi, setVapi] = useState(null);
  const [showFhirViewer, setShowFhirViewer] = useState(false);
  const transcriptRef = useRef([]);

  const vapiConfig = {
    assistantId: process.env.NEXT_PUBLIC_VAPI_ASSISTANT_ID,
    publicKey: process.env.NEXT_PUBLIC_VAPI_PUBLIC_KEY,
  };

  // Initialize Vapi instance once
  useEffect(() => {
    const vapiInstance = new Vapi(vapiConfig.publicKey);

    vapiInstance.on("call-start", () => {
      console.log("Call started");
      setCallStatus("calling");
      setTranscript([]);
      transcriptRef.current = [];
    });

    vapiInstance.on("call-end", () => {
      console.log("Call ended");
      console.log("Transcript at call end:", transcriptRef.current);
      setCallStatus("ended");
      // Don't clear transcript - keep it for FHIR generation
    });

    vapiInstance.on("message", (message) => {
      if (message.type === "transcript") {
        console.log(`${message.role}: ${message.transcript}`, message);
        setTranscript((prev) => {
          // Use ref to get the most current transcript state
          transcriptRef.current = prev;
          const currentTranscript = transcriptRef.current;
          const lastEntry = currentTranscript[currentTranscript.length - 1];
          
          // Check if message has an isFinal property (Vapi might send this)
          const isFinal = message.isFinal === true || message.final === true;
          
          // If there's a last entry from the same role, check if this is an update
          if (lastEntry && lastEntry.role === message.role) {
            const prevText = lastEntry.text.trim();
            const newText = message.transcript.trim();
            
            // If new text starts with previous text and is longer, it's an incremental update
            if (newText.startsWith(prevText) && newText.length >= prevText.length) {
              // Update the last entry
              const updated = [
                ...currentTranscript.slice(0, -1),
                {
                  ...lastEntry,
                  text: message.transcript,
                  timestamp: new Date().toLocaleTimeString(),
                },
              ];
              transcriptRef.current = updated;
              return updated;
            }
            
            // Handle case where new text is similar but might have slight differences
            // Check if they share a common prefix (at least 5 characters)
            if (prevText.length >= 5 && newText.length >= 5) {
              const commonPrefix = Math.min(prevText.length, newText.length);
              let prefixMatch = 0;
              for (let i = 0; i < commonPrefix; i++) {
                if (prevText[i] === newText[i]) {
                  prefixMatch++;
                } else {
                  break;
                }
              }
              
              // If they share at least 80% of the shorter message as prefix, it's likely an update
              if (prefixMatch >= Math.min(prevText.length, newText.length) * 0.8 && 
                  newText.length >= prevText.length * 0.9) {
                const updated = [
                  ...currentTranscript.slice(0, -1),
                  {
                    ...lastEntry,
                    text: message.transcript,
                    timestamp: new Date().toLocaleTimeString(),
                  },
                ];
                transcriptRef.current = updated;
                return updated;
              }
            }
          }
          
          // Add new entry (either different role or completely new message)
          const updated = [
            ...currentTranscript,
            {
              id: Date.now() + Math.random(),
              role: message.role,
              text: message.transcript,
              timestamp: new Date().toLocaleTimeString(),
            },
          ];
          transcriptRef.current = updated;
          return updated;
        });
      }
    });

    vapiInstance.on("error", (error) => {
      console.error("Vapi error:", error);
    });

    setVapi(vapiInstance);

    // Cleanup on unmount
    return () => {
      try {
        vapiInstance.stop();
      } catch (e) {
        console.log("Cleanup: no active call to stop");
      }
    };
  }, []);

  const handleCallPatient = async (patient) => {
    if (!vapi) {
      console.error("Vapi not initialized");
      return;
    }

    // If there's an active call, stop it first and wait
    if (callStatus === "calling" || callStatus === "ended") {
      try {
        console.log("Stopping previous call before starting new one");
        vapi.stop();
        // Wait a bit for the call to fully end
        await new Promise(resolve => setTimeout(resolve, 500));
      } catch (e) {
        console.log("Error stopping previous call:", e);
      }
    }

    const displayName =
      patient?.name ||
      [patient?.given, patient?.family].filter(Boolean).join(" ").trim() ||
      "Patient";

    const safeAddress = formatCallAddress(patient?.address);
    const safePhone = patient?.phone && patient.phone !== "No phone" ? patient.phone : "";

    // Reset state before starting new call
    setCallStatus("idle");
    setTranscript([]);
    setCurrentPatient({
      ...patient,
      name: displayName,
      address: safeAddress,
      phone: safePhone,
    });
    
    try {
      vapi.start(vapiConfig.assistantId, {
        variableValues: {
          patientName: displayName,
          patientAddress: safeAddress,
          patientPhone: safePhone,
        },
      });

      console.log(`Starting voice interface for ${displayName}`);
    } catch (error) {
      console.error("Error starting voice interface:", error);
      alert(`Failed to start voice interface for ${displayName}. Please try again.`);
      setCallStatus("idle");
      setCurrentPatient(null);
    }
  };

  const endCall = () => {
    if (!vapi) return;
    
    try {
      vapi.stop();
      // Note: Don't clear transcript here - it stays for FHIR generation
      console.log("Ending call, transcript preserved:", transcript.length, "messages");
    } catch (error) {
      console.error("Error stopping call:", error);
    }
  };

  const currentPatientName =
    currentPatient?.name ||
    [currentPatient?.given, currentPatient?.family].filter(Boolean).join(" ").trim() ||
    "No patient selected";
  const currentPatientPhone = currentPatient ? formatPhoneNumber(currentPatient.phone) || "Not available" : "Not available";

  // Convert transcript array to single text string for FHIR generation
  const getTranscriptText = () => {
    return transcript.map(entry => `${entry.role === "user" ? "Patient" : "Assistant"}: ${entry.text}`).join("\n");
  };

  return (
    <>
      <Head>
        <title>Readmission Dashboard</title>
        <meta name="description" content="Healthcare patient monitoring dashboard" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="icon" href="/favicon.ico" />
      </Head>

      <div className="flex min-h-screen bg-slate-50">
        {/* Left Sidebar */}
        <aside className="hidden w-64 border-r border-slate-300 bg-white lg:block">
          <div className="border-b border-slate-300 bg-white px-4 py-4">
            <h1 className="text-base font-semibold text-slate-900">Readmission Dashboard</h1>
            <p className="mt-0.5 text-xs text-slate-600">Patient Monitoring</p>
          </div>

          <nav className="p-3">
            <div className="mb-4">
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Filters
              </h2>
              <div className="space-y-0.5">
                <button
                  onClick={() => setActiveFilter("all")}
                  className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm transition-colors ${
                    activeFilter === "all"
                      ? "border-l-2 border-blue-600 bg-blue-50 font-medium text-slate-900"
                      : "border-l-2 border-transparent text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <span>All Patients</span>
                </button>

                <button
                  onClick={() => setActiveFilter("scheduled")}
                  className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm transition-colors ${
                    activeFilter === "scheduled"
                      ? "border-l-2 border-blue-600 bg-blue-50 font-medium text-slate-900"
                      : "border-l-2 border-transparent text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <span>Scheduled Calls</span>
                  <span className="text-xs text-slate-600">{filterCounts.scheduled}</span>
                </button>

                <button
                  onClick={() => setActiveFilter("high-priority")}
                  className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm transition-colors ${
                    activeFilter === "high-priority"
                      ? "border-l-2 border-blue-600 bg-blue-50 font-medium text-slate-900"
                      : "border-l-2 border-transparent text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <span>High Priority</span>
                  <span className="text-xs text-slate-600">{filterCounts['high-priority']}</span>
                </button>

                <button
                  onClick={() => setActiveFilter("followed")}
                  className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm transition-colors ${
                    activeFilter === "followed"
                      ? "border-l-2 border-blue-600 bg-blue-50 font-medium text-slate-900"
                      : "border-l-2 border-transparent text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <span>Followed</span>
                  <span className="text-xs text-slate-600">{filterCounts.followed}</span>
                </button>
              </div>
            </div>

            <div className="mt-6 border-t border-slate-300 pt-4">
              <p className="text-xs text-slate-500">
                {activeFilter === "all" && "Showing all patients"}
                {activeFilter === "scheduled" && "Patients ready for calls"}
                {activeFilter === "high-priority" && "High risk patients"}
                {activeFilter === "followed" && "Followed patients"}
              </p>
            </div>
          </nav>
        </aside>

        {/* Main Content */}
        <main className="flex-1 bg-white">
          <div className="mx-auto max-w-7xl p-6">
            {selectedPatient ? (
              <PatientDetail
                patient={selectedPatient}
                onBack={() => setSelectedPatient(null)}
                onCallPatient={handleCallPatient}
                onFollowChange={() => {
                  // Force re-render to update filter counts
                  setFilterCounts(prev => ({ ...prev }));
                }}
                callStatus={callStatus}
                currentPatient={currentPatient}
              />
            ) : (
              <>
                <div className="mb-6">
                  <h1 className="text-xl font-semibold text-slate-900">Patient Dashboard</h1>
                  <p className="mt-1 text-sm text-slate-600">Monitor readmission risk and initiate follow-up calls</p>
                </div>

                <PatientTable
                  onCallPatient={handleCallPatient}
                  onRowClick={setSelectedPatient}
                  activeFilter={activeFilter}
                  onFilterCountsChange={setFilterCounts}
                  callStatus={callStatus}
                  currentPatient={currentPatient}
                />
              </>
            )}
          </div>
        </main>

        {/* Call Console Drawer - appears when call is active */}
        {(callStatus === "calling" || callStatus === "ended") && (
          <div className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l border-slate-300 bg-white lg:relative">
            <div className="flex items-center justify-between border-b border-slate-300 bg-white px-4 py-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  {callStatus === "calling" ? "Active Call" : "Call Ended"}
                </h2>
                <p className="text-sm text-slate-600">{currentPatientName}</p>
              </div>
              <div className="flex items-center gap-2">
                {callStatus === "calling" && (
                  <button
                    onClick={endCall}
                    className="flex items-center gap-2 border border-red-600 bg-white px-3 py-1.5 text-sm font-medium text-red-600 hover:bg-red-50"
                  >
                    <FaTimes className="h-3 w-3" />
                    End
                  </button>
                )}
                {callStatus === "ended" && (
                  <>
                    <button
                      onClick={() => {
                        console.log("Opening FHIR viewer with transcript:", transcript.length, "messages");
                        setShowFhirViewer(true);
                      }}
                      disabled={transcript.length === 0}
                      className="flex items-center gap-2 border border-blue-600 bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
                      title={transcript.length === 0 ? "No transcript available" : `Generate FHIR from ${transcript.length} messages`}
                    >
                      Generate Documentation
                    </button>
                    <button
                      onClick={() => {
                        console.log("Dismissing call console, clearing state");
                        setCallStatus("idle");
                        setCurrentPatient(null);
                        setTranscript([]);
                        transcriptRef.current = [];
                      }}
                      className="flex items-center gap-2 border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <FaTimes className="h-3 w-3" />
                      Dismiss
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="border-b border-slate-300 bg-white px-4 py-4">
              <div className="grid gap-3">
                <div>
                  <p className="text-xs font-medium text-slate-500">Patient</p>
                  <p className="mt-0.5 text-sm font-medium text-slate-900">{currentPatientName}</p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <p className="text-xs font-medium text-slate-500">Phone</p>
                    <p className="mt-0.5 font-mono text-sm text-slate-900">{currentPatientPhone}</p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-slate-500">Status</p>
                    <div className="mt-0.5 flex items-center gap-1.5">
                      {callStatus === "calling" ? (
                        <>
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
                          <span className="text-sm text-emerald-700">Connected</span>
                        </>
                      ) : (
                        <>
                          <span className="h-1.5 w-1.5 rounded-full bg-slate-400"></span>
                          <span className="text-sm text-slate-600">Ended</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-hidden px-4 py-4">
              <div className="mb-3 flex items-center justify-between border-b border-slate-200 pb-2">
                <h3 className="text-sm font-semibold text-slate-900">Transcript</h3>
                <span className="text-xs text-slate-500">{transcript.length} messages</span>
              </div>
              <div className="h-full space-y-2 overflow-y-auto pb-20">
                {transcript.length === 0 ? (
                  <div className="flex h-64 items-center justify-center text-center">
                    <div>
                      <p className="text-sm text-slate-600">Waiting for conversation</p>
                      <p className="mt-1 text-xs text-slate-500">Transcript will appear here</p>
                    </div>
                  </div>
                ) : (
                  transcript.map((entry) => (
                    <div
                      key={entry.id}
                      className={`flex ${entry.role === "user" ? "justify-end" : "justify-start"}`}
                    >
                      <div
                        className={`max-w-[85%] border px-3 py-2 ${
                          entry.role === "user"
                            ? "border-blue-600 bg-blue-50 text-slate-900"
                            : "border-slate-300 bg-white text-slate-900"
                        }`}
                      >
                        <div className={`mb-1 text-xs ${entry.role === "user" ? "text-blue-700" : "text-slate-500"}`}>
                          {entry.role === "user" ? "Patient" : "Assistant"} • {entry.timestamp}
                        </div>
                        <div className="text-sm">{entry.text}</div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* FHIR Resource Viewer Modal */}
        {showFhirViewer && (
          <FhirResourceViewer
            transcript={getTranscriptText()}
            onClose={() => setShowFhirViewer(false)}
          />
        )}
      </div>
    </>
  );
}
