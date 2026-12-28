"""Logging setup with rotating log file inside SkyDesk app data directory."""

from __future__ import annotations

import logging
import sys
from logging.handlers import RotatingFileHandler

from skydesk.config import get_app_data_dir


def setup_logging(level: str = "INFO") -> logging.Logger:
    """Configure root logger for SkyDesk (safe when sys.stderr is None in windowed EXE)."""
    logger = logging.getLogger("skydesk")
    if logger.handlers:
        return logger

    numeric_level = getattr(logging, level.upper(), logging.INFO)
    logger.setLevel(numeric_level)

    fmt = logging.Formatter(
        fmt="%(asctime)s | %(levelname)-7s | %(name)s | %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )

    if sys.stderr is not None:
        console = logging.StreamHandler(sys.stderr)
        console.setFormatter(fmt)
        logger.addHandler(console)

    try:
        log_path = get_app_data_dir() / "skydesk.log"
        file_handler = RotatingFileHandler(
            log_path, maxBytes=2 * 1024 * 1024, backupCount=3, encoding="utf-8"
        )
        file_handler.setFormatter(fmt)
        logger.addHandler(file_handler)
    except OSError:
        pass

    return logger
