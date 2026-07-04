"""Flask application entry point for FactLens AI."""

import logging
import time
from typing import Any

from flask import Flask, jsonify, request, render_template
from werkzeug.exceptions import RequestEntityTooLarge

from config import Config, load_config
from services.exceptions import ConfigurationError, GeminiAPIError, ValidationError
from services.gemini_service import GeminiService
from services.risk_engine import calculate_risk
from services.validator import validate_analyze_request


logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)
logger = logging.getLogger(__name__)


def create_app() -> Flask:
    """Create and configure the Flask application."""
    config = load_config()
    app = Flask(__name__)
    app.config["MAX_CONTENT_LENGTH"] = config.max_content_length

    gemini_service = GeminiService(
        api_key=config.gemini_api_key,
        model=config.gemini_model,
    )

    register_routes(app, config, gemini_service)
    register_error_handlers(app)

    logger.info("FactLens AI server startup complete")
    return app


def register_routes(app: Flask, config: Config, gemini_service: GeminiService) -> None:
    """Register API routes for the Flask application."""

    @app.before_request
    def log_request() -> None:
        """Log incoming HTTP requests."""
        logger.info("Request received: %s %s", request.method, request.path)

    @app.get("/")
    def index():
        """Serve the FactLens frontend."""
        return render_template("index.html")

    @app.get("/health")
    def health() -> tuple[Any, int]:
        """Return application health status."""
        return jsonify({"status": "ok"}), 200

    @app.post("/api/analyze")
    def analyze() -> tuple[Any, int]:
        """Analyze submitted text and return a structured credibility report."""
        start_time = time.perf_counter()
        text = validate_analyze_request(
            request=request,
            min_input_chars=config.min_input_chars,
            max_input_chars=config.max_input_chars,
        )

        gemini_analysis = gemini_service.analyze_text(text)
        risk_report = calculate_risk(gemini_analysis["factor_scores"])

        duration_ms = round((time.perf_counter() - start_time) * 1000, 2)
        logger.info("Analysis completed in %.2f ms", duration_ms)

        return jsonify(
            {
                "input_length": len(text),
                "analysis": gemini_analysis,
                "risk": risk_report,
                "metadata": {
                    "model": config.gemini_model,
                    "analysis_duration_ms": duration_ms,
                },
            }
        ), 200


def register_error_handlers(app: Flask) -> None:
    """Register centralized JSON error handlers."""

    @app.errorhandler(ValidationError)
    def handle_validation_error(exc: ValidationError) -> tuple[Any, int]:
        """Return a JSON response for validation failures."""
        logger.warning("Validation failure: %s", exc)
        return jsonify({"error": "validation_error", "message": str(exc)}), 400

    @app.errorhandler(GeminiAPIError)
    def handle_gemini_error(exc: GeminiAPIError) -> tuple[Any, int]:
        """Return a JSON response for Gemini failures."""
        logger.error("Gemini failure: %s", exc)
        return jsonify({"error": "gemini_error", "message": str(exc)}), 502

    @app.errorhandler(ConfigurationError)
    def handle_configuration_error(exc: ConfigurationError) -> tuple[Any, int]:
        """Return a JSON response for configuration failures."""
        logger.critical("Configuration failure: %s", exc)
        return jsonify({"error": "configuration_error", "message": str(exc)}), 500

    @app.errorhandler(RequestEntityTooLarge)
    def handle_request_too_large(exc: RequestEntityTooLarge) -> tuple[Any, int]:
        """Return a JSON response for oversized requests rejected by Flask."""
        logger.warning("Request payload exceeded MAX_CONTENT_LENGTH")
        return jsonify({"error": "validation_error", "message": "Request payload is too large"}), 413

    @app.errorhandler(404)
    def handle_not_found(exc: Exception) -> tuple[Any, int]:
        """Return JSON for unknown routes."""
        return jsonify({"error": "not_found", "message": "Route not found"}), 404

    @app.errorhandler(Exception)
    def handle_unexpected_error(exc: Exception) -> tuple[Any, int]:
        """Return JSON for unexpected server errors."""
        logger.exception("Unexpected server error")
        return jsonify({"error": "server_error", "message": "Internal server error"}), 500


app = create_app()


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5001)
