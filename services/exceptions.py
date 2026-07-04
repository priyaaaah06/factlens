"""Custom exceptions used across FactLens AI services."""


class FactLensError(Exception):
    """Base exception for all application-specific errors."""


class GeminiAPIError(FactLensError):
    """Raised when Gemini analysis fails or returns unusable data."""


class ValidationError(FactLensError):
    """Raised when request validation fails."""


class ConfigurationError(FactLensError):
    """Raised when application configuration is missing or invalid."""
