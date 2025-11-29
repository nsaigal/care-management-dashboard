const API_URL = process.env.NEXT_PUBLIC_API_HOST || "http://localhost:8000";

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const { patientId, maxResults = 10 } = req.query;

  if (!patientId) {
    return res.status(400).json({ error: "Patient ID is required" });
  }

  try {
    const response = await fetch(
      `${API_URL}/patients/${patientId}/clinical-trials?max_results=${maxResults}`
    );

    if (!response.ok) {
      const errorData = await response.json();
      return res.status(response.status).json(errorData);
    }

    const data = await response.json();
    res.status(200).json(data);
  } catch (error) {
    console.error("Error fetching clinical trials:", error);
    res.status(500).json({ error: "Failed to fetch clinical trials" });
  }
}

