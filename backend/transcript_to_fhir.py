"""
Transcript to FHIR conversion using PhenoML.
"""
import os
import logging
import requests
from typing import Dict, Any, Optional
from dotenv import load_dotenv

# Load environment variables
load_dotenv()

logger = logging.getLogger(__name__)

# PhenoML configuration
PHENOML_AUTH_TOKEN = os.getenv("PHENOML_AUTH_TOKEN")
PHENOML_BASE_URL = os.getenv("PHENOML_BASE_URL", "https://experiment.app.pheno.ml")

# Token cache
_token_cache: Optional[str] = None


def get_auth_token() -> str:
    """Get authentication token from PhenoML API."""
    global _token_cache
    
    if not PHENOML_AUTH_TOKEN:
        raise ValueError("PHENOML_AUTH_TOKEN not configured in environment")
    
    # Return cached token if available
    if _token_cache:
        return _token_cache
    
    try:
        response = requests.post(
            f"{PHENOML_BASE_URL}/auth/token",
            headers={
                "accept": "application/json",
                "authorization": f"Basic {PHENOML_AUTH_TOKEN}"
            }
        )
        response.raise_for_status()
        
        token_data = response.json()
        # PhenoML returns 'token' not 'access_token'
        _token_cache = token_data.get("token") or token_data.get("access_token")
        
        if not _token_cache:
            raise ValueError(f"No token in response. Got: {token_data}")
        
        logger.info("Successfully obtained PhenoML auth token")
        return _token_cache
        
    except Exception as e:
        logger.error(f"Error getting auth token: {e}")
        raise


def transcript_to_fhir(transcript_text: str) -> Dict[str, Any]:
    """
    Convert transcript text to FHIR resources using PhenoML.
    
    Args:
        transcript_text: Clinical conversation transcript
        
    Returns:
        Dictionary containing generated FHIR resources
    """
    if not transcript_text or not transcript_text.strip():
        raise ValueError("Transcript text is required")
    
    try:
        # Get authentication token
        token = get_auth_token()
        
        # Prepare request payload
        # Use PlanDefinition as it's good for care plans/conversations
        # Other options: MedicationRequest, Condition, Observation
        payload = {
            "text": transcript_text,
            "resource": "PlanDefinition",
            "version": "R4"
        }
        
        logger.info(f"Sending request to PhenoML with text length: {len(transcript_text)}")
        logger.info(f"Using resource type: PlanDefinition")
        logger.debug(f"Request payload: {payload}")
        
        # Call PhenoML lang2fhir API
        response = requests.post(
            f"{PHENOML_BASE_URL}/lang2fhir/create",
            headers={
                "accept": "application/json",
                "authorization": f"Bearer {token}",
                "content-type": "application/json"
            },
            json=payload
        )
        response.raise_for_status()
        
        fhir_resource = response.json()
        logger.info(f"Successfully generated FHIR resource: {fhir_resource.get('resourceType', 'Unknown')}")
        
        return fhir_resource
        
    except requests.exceptions.HTTPError as e:
        logger.error(f"HTTP error generating FHIR resources: {e}")
        if e.response is not None:
            logger.error(f"Response status: {e.response.status_code}")
            logger.error(f"Response headers: {dict(e.response.headers)}")
            try:
                logger.error(f"Response body: {e.response.text}")
                logger.error(f"Response JSON: {e.response.json()}")
            except:
                logger.error(f"Response text: {e.response.text}")
        raise
    except Exception as e:
        logger.error(f"Error generating FHIR resources: {e}")
        raise

