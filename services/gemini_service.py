"""Gemini-powered credibility signal analysis service."""

import json
import logging
from typing import Any

from google import genai
from pydantic import BaseModel, Field, ValidationError as PydanticValidationError

from services.exceptions import GeminiAPIError


logger = logging.getLogger(__name__)


class FactorScores(BaseModel):
    """Risk factor scores produced by Gemini before Python risk calculation."""

    fear_language: int = Field(default=0, ge=0, le=100)
    sensational_language: int = Field(default=0, ge=0, le=100)
    missing_evidence: int = Field(default=0, ge=0, le=100)
    anonymous_sources: int = Field(default=0, ge=0, le=100)
    conspiracy_framing: int = Field(default=0, ge=0, le=100)
    extraordinary_claims: int = Field(default=0, ge=0, le=100)


class GeminiAnalysis(BaseModel):
    """Strict schema for Gemini credibility analysis output."""

    confidence_score: int = Field(default=0, ge=0, le=100)
    analysis_summary: str = ""
    extracted_claims: list[str] = Field(default_factory=list)
    misinformation_indicators: list[str] = Field(default_factory=list)
    bias_indicators: list[str] = Field(default_factory=list)
    credibility_signals: list[str] = Field(default_factory=list)
    evidence_quality: str = ""
    verification_suggestions: list[str] = Field(default_factory=list)
    factor_scores: FactorScores = Field(default_factory=FactorScores)


class GeminiService:
    """Service wrapper for Gemini API calls and response normalization."""

    def __init__(self, api_key: str, model: str) -> None:
        """Initialize the Gemini client with configured credentials."""
        self.model = model
        self.client = genai.Client(api_key=api_key)

    def analyze_text(self, text: str) -> dict[str, Any]:
        """Analyze text for credibility signals and return normalized JSON."""
        prompt = self._build_prompt(text)

        try:
            response = self.client.models.generate_content(
                model=self.model,
                contents=prompt,
            )
        except Exception as exc:
            logger.exception("Gemini API request failed: %s", exc)
            raise GeminiAPIError(f"Gemini API request failed: {exc}") from exc

        raw_text = getattr(response, "text", None)
        if not raw_text:
            raise GeminiAPIError("Gemini returned an empty response")

        parsed_json = self._parse_json(raw_text)
        return self._normalize_response(parsed_json)

    def _build_prompt(self, text: str) -> str:
        """Build a constrained prompt for credibility-signal analysis."""
        return f"""
You are FactLens AI, a credibility analysis assistant.

Analyze the user's text for credibility signals only. Do not claim that any
statement is true or false. Do not make final factual determinations. Identify
signals such as unsupported claims, emotionally manipulative language, missing
evidence, anonymous sourcing, bias indicators, conspiracy framing, and useful
verification steps.

Return only valid JSON. Do not include markdown, explanations outside JSON, or
extra keys. Use integer scores from 0 to 100.

Required JSON schema:
{{
  "confidence_score": 0,
  "analysis_summary": "",
  "extracted_claims": [],
  "misinformation_indicators": [],
  "bias_indicators": [],
  "credibility_signals": [],
  "evidence_quality": "",
  "verification_suggestions": [],
  "factor_scores": {{
    "fear_language": 0,
    "sensational_language": 0,
    "missing_evidence": 0,
    "anonymous_sources": 0,
    "conspiracy_framing": 0,
    "extraordinary_claims": 0
  }}
}}

Text to analyze:
\"\"\"{text}\"\"\"
""".strip()

    def _parse_json(self, raw_text: str) -> dict[str, Any]:
        """Parse Gemini text into JSON, tolerating fenced JSON responses."""
        cleaned_text = raw_text.strip()
        if cleaned_text.startswith("```"):
            cleaned_text = cleaned_text.removeprefix("```json").removeprefix("```")
            cleaned_text = cleaned_text.removesuffix("```").strip()

        try:
            parsed = json.loads(cleaned_text)
        except json.JSONDecodeError as exc:
            logger.exception("Gemini returned invalid JSON")
            raise GeminiAPIError("Gemini returned invalid JSON") from exc

        if not isinstance(parsed, dict):
            raise GeminiAPIError("Gemini response must be a JSON object")

        return parsed

    def _normalize_response(self, parsed_json: dict[str, Any]) -> dict[str, Any]:
        """Validate Gemini JSON against the schema and return normalized data."""
        try:
            analysis = GeminiAnalysis.model_validate(parsed_json)
        except PydanticValidationError as exc:
            logger.exception("Gemini response failed schema validation")
            raise GeminiAPIError("Gemini response failed schema validation") from exc

        return analysis.model_dump()
