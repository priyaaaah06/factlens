"""Request validation helpers for FactLens AI."""

from typing import Any

from flask import Request

from services.exceptions import ValidationError


def validate_analyze_request(
    request: Request,
    min_input_chars: int,
    max_input_chars: int,
) -> str:
    """Validate an analysis request and return sanitized input text."""
    if request.content_length and request.content_length > max_input_chars + 1024:
        raise ValidationError("Request payload is too large")

    if not request.is_json:
        raise ValidationError("Request body must be valid JSON")

    payload: Any = request.get_json(silent=True)
    if payload is None:
        raise ValidationError("Invalid JSON payload")

    if not isinstance(payload, dict):
        raise ValidationError("JSON payload must be an object")

    text = payload.get("text")
    if text is None:
        raise ValidationError("Missing required field: text")

    if not isinstance(text, str):
        raise ValidationError("Field 'text' must be a string")

    sanitized_text = text.strip()
    if not sanitized_text:
        raise ValidationError("Text cannot be empty")

    if len(sanitized_text) < min_input_chars:
        raise ValidationError(f"Text must be at least {min_input_chars} characters")

    if len(sanitized_text) > max_input_chars:
        raise ValidationError(f"Text cannot exceed {max_input_chars} characters")

    return sanitized_text
