"""Command-line interface for the one-shot chat retention job."""

import argparse
import asyncio
import logging
import os
from collections.abc import Sequence

from chat_retention.job import run_with_core_resources


def _positive_int(value: str, *, maximum: int, setting: str) -> int:
    try:
        result = int(value)
    except ValueError as error:
        raise argparse.ArgumentTypeError(f"{setting} must be an integer") from error
    if result < 1 or result > maximum:
        raise argparse.ArgumentTypeError(f"{setting} must be between 1 and {maximum}")
    return result


def _environment_default(name: str, fallback: int, *, maximum: int) -> int:
    value = os.getenv(name)
    if value is None:
        return fallback
    return _positive_int(value, maximum=maximum, setting=name)


def build_parser() -> argparse.ArgumentParser:
    """Create the validated CLI parser; deletion is opt-in via ``--apply``."""
    parser = argparse.ArgumentParser(
        description="Erase persisted conversations after their retention period."
    )
    try:
        months_default = _environment_default("CHAT_RETENTION_MONTHS", 6, maximum=1200)
        batch_size_default = _environment_default(
            "CHAT_RETENTION_BATCH_SIZE", 100, maximum=10_000
        )
    except argparse.ArgumentTypeError as error:
        parser.error(str(error))
    parser.add_argument(
        "--months",
        type=lambda value: _positive_int(value, maximum=1200, setting="--months"),
        default=months_default,
        help="calendar months of inactivity (default: 6 or CHAT_RETENTION_MONTHS)",
    )
    parser.add_argument(
        "--batch-size",
        type=lambda value: _positive_int(value, maximum=10_000, setting="--batch-size"),
        default=batch_size_default,
        help="maximum candidates fetched per page (default: 100 or CHAT_RETENTION_BATCH_SIZE)",
    )
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--apply",
        dest="dry_run",
        action="store_false",
        help="perform erasure; without this flag the command only reports a dry run",
    )
    mode.add_argument(
        "--dry-run",
        dest="dry_run",
        action="store_true",
        help="report candidates without erasing them (the default)",
    )
    parser.set_defaults(dry_run=True)
    return parser


def configure_retention_logging() -> logging.Logger:
    """Load the shared JSON logging config and set the retention log level."""
    level_name = os.getenv("CHAT_RETENTION_LOG_LEVEL", "INFO").upper()
    level = getattr(logging, level_name, None)
    if not isinstance(level, int):
        raise ValueError("CHAT_RETENTION_LOG_LEVEL must be a valid logging level")

    from core.logtools import getLogger

    logger = getLogger("mucgpt-core.retention")
    logger.setLevel(level)
    return logger


def main(argv: Sequence[str] | None = None) -> int:
    """Run once and return a process status suitable for a CronJob."""
    parser = build_parser()
    args = parser.parse_args(argv)
    logger = configure_retention_logging()
    try:
        counts = asyncio.run(
            run_with_core_resources(
                months=args.months,
                batch_size=args.batch_size,
                dry_run=args.dry_run,
            )
        )
    except Exception as error:
        logger.error(
            "Chat retention initialization or execution failed (error=%s)",
            type(error).__name__,
        )
        return 1
    return 1 if counts.failures else 0
