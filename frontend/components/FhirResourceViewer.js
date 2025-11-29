import { useState } from "react";

export default function FhirResourceViewer({ transcript, onClose }) {
  const [loading, setLoading] = useState(false);
  const [fhirResources, setFhirResources] = useState(null);
  const [error, setError] = useState(null);

  const generateFhirResources = async () => {
    setLoading(true);
    setError(null);

    const apiUrl = process.env.NEXT_PUBLIC_API_HOST || "http://localhost:8000";

    try {
      const response = await fetch(`${apiUrl}/transcript-to-fhir`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ transcript }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.detail || "Failed to generate FHIR resources");
      }

      const data = await response.json();
      setFhirResources(data.fhir_resources);
    } catch (err) {
      console.error("Error generating FHIR resources:", err);
      setError(err.message || "Failed to generate FHIR resources");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50">
      <div className="max-h-[90vh] w-full max-w-4xl overflow-hidden bg-white shadow-lg">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-300 px-6 py-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Generate FHIR Resources
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Convert call transcript to structured FHIR resources
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600"
          >
            <svg
              className="h-6 w-6"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>

        {/* Content */}
        <div className="max-h-[calc(90vh-140px)] overflow-y-auto p-6">
          {/* Transcript Section */}
          <div className="mb-6">
            <h3 className="mb-2 text-sm font-semibold text-slate-900">
              Call Transcript
            </h3>
            <div className="border border-slate-300 bg-slate-50 p-4">
              <p className="whitespace-pre-wrap text-sm text-slate-700">
                {transcript}
              </p>
            </div>
          </div>

          {/* Generate Button */}
          {!fhirResources && !loading && (
            <div className="flex justify-center">
              <button
                onClick={generateFhirResources}
                className="border border-blue-600 bg-blue-600 px-6 py-2 text-sm font-medium text-white hover:bg-blue-700"
              >
                Generate FHIR Resources
              </button>
            </div>
          )}

          {/* Loading State */}
          {loading && (
            <div className="flex flex-col items-center justify-center py-12">
              <div className="h-12 w-12 animate-spin rounded-full border-4 border-blue-600 border-t-transparent"></div>
              <p className="mt-4 text-sm text-slate-600">
                Generating FHIR resources...
              </p>
            </div>
          )}

          {/* Error State */}
          {error && (
            <div className="border border-red-300 bg-red-50 p-4">
              <p className="text-sm font-medium text-red-800">Error</p>
              <p className="mt-1 text-sm text-red-700">{error}</p>
              <button
                onClick={generateFhirResources}
                className="mt-3 border border-red-600 bg-white px-4 py-1.5 text-sm font-medium text-red-600 hover:bg-red-50"
              >
                Try Again
              </button>
            </div>
          )}

          {/* FHIR Resources Display */}
          {fhirResources && (
            <div>
              <h3 className="mb-2 text-sm font-semibold text-slate-900">
                Generated FHIR Resources
              </h3>
              <div className="border border-slate-300 bg-slate-900 p-4">
                <pre className="overflow-x-auto text-xs text-green-400">
                  {JSON.stringify(fhirResources, null, 2)}
                </pre>
              </div>
              
              {/* Resource Summary */}
              <div className="mt-4 border border-slate-300 bg-blue-50 p-4">
                <p className="text-xs font-medium text-blue-900">
                  Resource Type: {fhirResources?.resourceType || "Unknown"}
                </p>
                {fhirResources?.id && (
                  <p className="mt-1 text-xs text-blue-800">
                    ID: {fhirResources.id}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex justify-end gap-3 border-t border-slate-300 px-6 py-4">
          <button
            onClick={onClose}
            className="border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}





