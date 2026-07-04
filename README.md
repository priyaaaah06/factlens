# FactLens AI V1 Backend

FactLens AI is a Flask backend that analyzes a block of text and returns a structured credibility assessment. It uses Gemini for credibility-signal extraction and a separate Python risk engine for deterministic risk scoring.

## Architecture

Request flow:

1. User submits JSON text to `POST /api/analyze`.
2. `services/validator.py` validates JSON, input size, and text length.
3. `services/gemini_service.py` asks Gemini to analyze credibility signals without deciding whether claims are true or false.
4. Pydantic validates and normalizes Gemini's JSON output.
5. `services/risk_engine.py` computes weighted `risk_score` and `risk_level`.
6. Flask returns a JSON report.

Gemini and the risk engine are intentionally independent. Gemini provides factor scores; Python owns the final risk calculation.

## Project Structure

```text
factlens/
├── app.py
├── config.py
├── requirements.txt
├── README.md
├── .env.example
├── LICENSE
├── .gitignore
├── services/
│   ├── gemini_service.py
│   ├── risk_engine.py
│   ├── validator.py
│   └── exceptions.py
```

## Setup

Create and activate a virtual environment:

```bash
python3.12 -m venv .venv
source .venv/bin/activate
```

Install dependencies:

```bash
pip install -r requirements.txt
```

Create your environment file:

```bash
cp .env.example .env
```

Update `.env` with your Gemini API key:

```text
GEMINI_API_KEY=your_gemini_api_key_here
GEMINI_MODEL=gemini-2.0-flash
MAX_INPUT_CHARS=5000
MIN_INPUT_CHARS=20
```

## Run

```bash
python app.py
```

The server runs at:

```text
http://localhost:5000
```

## Endpoints

### GET `/`

Response:

```json
{
  "message": "FactLens AI Backend Running"
}
```

### GET `/health`

Response:

```json
{
  "status": "ok"
}
```

### POST `/api/analyze`

Request:

```json
{
  "text": "A claim, article excerpt, headline, or social media post to analyze."
}
```

Response shape:

```json
{
  "input_length": 72,
  "analysis": {
    "confidence_score": 0,
    "analysis_summary": "",
    "extracted_claims": [],
    "misinformation_indicators": [],
    "bias_indicators": [],
    "credibility_signals": [],
    "evidence_quality": "",
    "verification_suggestions": [],
    "factor_scores": {
      "fear_language": 0,
      "sensational_language": 0,
      "missing_evidence": 0,
      "anonymous_sources": 0,
      "conspiracy_framing": 0,
      "extraordinary_claims": 0
    }
  },
  "risk": {
    "risk_score": 0,
    "risk_level": "Low",
    "factor_breakdown": {}
  },
  "metadata": {
    "model": "gemini-2.0-flash",
    "analysis_duration_ms": 0
  }
}
```

## Example Request

```bash
curl -X POST http://localhost:5000/api/analyze \
  -H "Content-Type: application/json" \
  -d '{"text":"BREAKING: Anonymous insiders claim a secret group is hiding a miracle cure from the public, and everyone must act now before it is too late."}'
```

## Notes

- FactLens AI does not determine whether claims are true or false.
- It does not analyze URLs, images, OCR, accounts, or documents.
- It does not include a database or authentication.
- Risk levels are computed locally from weighted factor scores:
  - `0-34`: Low
  - `35-69`: Medium
  - `70-100`: High
