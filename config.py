"""Application configuration for FactLens AI."""

import os
from dataclasses import dataclass

from dotenv import load_dotenv

from services.exceptions import ConfigurationError


load_dotenv()


@dataclass(frozen=True)
class Config:
    """Environment-backed application settings."""

    gemini_api_key: str
    gemini_model: str
    max_input_chars: int
    min_input_chars: int
    max_content_length: int


def _get_required_env(name: str) -> str:
    """Return a required environment variable or raise a configuration error."""
    value = os.getenv(name)
    if not value:
        raise ConfigurationError(f"Missing required environment variable: {name}")
    return value


def _get_int_env(name: str) -> int:
    """Return a required positive integer environment variable."""
    raw_value = _get_required_env(name)
    try:
        value = int(raw_value)
    except ValueError as exc:
        raise ConfigurationError(f"{name} must be an integer") from exc

    if value <= 0:
        raise ConfigurationError(f"{name} must be greater than zero")
    return value


def load_config() -> Config:
    """Load and validate application configuration from environment variables."""
    min_input_chars = _get_int_env("MIN_INPUT_CHARS")
    max_input_chars = _get_int_env("MAX_INPUT_CHARS")

    if min_input_chars > max_input_chars:
        raise ConfigurationError("MIN_INPUT_CHARS cannot exceed MAX_INPUT_CHARS")

    # Allow enough room for JSON syntax around the configured text limit.
    max_content_length = max_input_chars + 1024

    return Config(
        gemini_api_key=_get_required_env("GEMINI_API_KEY"),
        gemini_model=_get_required_env("GEMINI_MODEL"),
        max_input_chars=max_input_chars,
        min_input_chars=min_input_chars,
        max_content_length=max_content_length,
    )
