# - They pull structured patient data from the FHIR record (demographics, conditions, medications, observations).
# - A Medplum bot summarizes the patient and uses an LLM to query the ClinicalTrials.gov API.
# - The LLM maps inclusion/exclusion criteria to the patient's codes and filters trials; results are written back as Tasks linked to the patient for follow-up.

import requests

def pull_from_fhir(bundle):
    """
    Pull structured patient data from the FHIR record (demographics, conditions, medications, observations).
    """
    pass

def search_clinical_trials(condition=None, location=None, phase=None, status=None, max_results=10):
    """
    Search ClinicalTrials.gov Data API for trials matching the given parameters.
    
    Args:
        condition (str): Medical condition to search for
        location (str): Geographic location (e.g., "United States")
        phase (str): Trial phases (e.g., "PHASE2,PHASE3")
        status (str): Recruitment status (e.g., "RECRUITING")
        max_results (int): Maximum number of results to return
    
    Returns:
        dict: API response containing matching clinical trials
    """
    base_url = "https://clinicaltrials.gov/api/v2/studies"
    
    # Build query parameters
    params = {
        "format": "json",
        "pageSize": max_results
    }
    
    # Add optional parameters if provided (using correct v2 API parameter names)
    if condition:
        params["query.cond"] = condition
    if location:
        params["query.locn"] = location
    if phase:
        params["filter.phase"] = phase
    if status:
        params["filter.overallStatus"] = status
    
    try:
        response = requests.get(base_url, params=params)
        response.raise_for_status()
        return response.json()
    except requests.exceptions.RequestException as e:
        print(f"Error calling ClinicalTrials.gov API: {e}")
        return None

def get_trial_details(nct_id):
    """
    Get detailed information for a specific clinical trial by NCT ID.
    
    Args:
        nct_id (str): NCT identifier (e.g., "NCT12345678")
    
    Returns:
        dict: Detailed trial information
    """
    base_url = f"https://clinicaltrials.gov/api/v2/studies/{nct_id}"
    
    try:
        response = requests.get(base_url, params={"format": "json"})
        response.raise_for_status()
        return response.json()
    except requests.exceptions.RequestException as e:
        print(f"Error fetching trial details for {nct_id}: {e}")
        return None

# Example usage:
if __name__ == "__main__":
    # Search for diabetes trials
    trials = search_clinical_trials(
        condition="glaucoma",
        # location="United States", 
        # phase="PHASE2,PHASE3",
        status="RECRUITING",
        max_results=5
    )
    
    if trials:
        print(f"Found {trials.get('totalCount', 0)} trials")
        for study in trials.get('studies', [])[:3]:
            nct_id = study.get('protocolSection', {}).get('identificationModule', {}).get('nctId', 'N/A')
            title = study.get('protocolSection', {}).get('identificationModule', {}).get('briefTitle', 'N/A')
            print(f"- {nct_id}: {title}")
            
            # Get detailed information for first trial
            if nct_id != 'N/A':
                details = get_trial_details(nct_id)
                if details:
                    print(f"  Status: {details.get('protocolSection', {}).get('statusModule', {}).get('overallStatus', 'N/A')}")
    else:
        print("No trials found or error occurred")
