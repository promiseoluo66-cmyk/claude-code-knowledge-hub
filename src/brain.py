"""Minimal OpenAI-compatible GonkaRouter client.

This is a provider smoke-test utility, not an autonomous agent.
Credentials are read only from environment variables.
"""
from __future__ import annotations

import argparse
import os
import sys
from dataclasses import dataclass
from typing import Optional

from openai import OpenAI


@dataclass(frozen=True)
class Settings:
    api_key: str
    base_url: str
    model: str

    @classmethod
    def from_env(cls) -> "Settings":
        return cls(
            api_key=os.getenv("GONKA_API_KEY", "").strip(),
            base_url=os.getenv(
                "GONKA_BASE_URL", "https://api.gonkarouter.io/v1"
            ).strip().rstrip("/"),
            model=os.getenv("GONKA_MODEL", "").strip(),
        )


def build_client(settings: Settings) -> OpenAI:
    if not settings.api_key:
        raise ValueError("GONKA_API_KEY is not set.")
    if not settings.base_url.startswith("https://"):
        raise ValueError("GONKA_BASE_URL must use HTTPS.")
    return OpenAI(
        api_key=settings.api_key,
        base_url=settings.base_url,
        timeout=30.0,
        max_retries=1,
    )


def list_models(settings: Settings) -> list[str]:
    client = build_client(settings)
    response = client.models.list()
    return sorted(model.id for model in response.data)


def ask(settings: Settings, prompt: str) -> str:
    if not settings.model:
        raise ValueError(
            "GONKA_MODEL is not set. Run --list-models and set an exact model ID."
        )
    if not prompt.strip():
        raise ValueError("Prompt cannot be empty.")
    client = build_client(settings)
    response = client.chat.completions.create(
        model=settings.model,
        messages=[{"role": "user", "content": prompt}],
        max_tokens=256,
        temperature=0.2,
    )
    if not response.choices:
        raise RuntimeError("The provider returned no completion choices.")
    return response.choices[0].message.content or ""


def main(argv: Optional[list[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="GonkaRouter model smoke test")
    parser.add_argument("--list-models", action="store_true")
    parser.add_argument("--prompt", help="Send one prompt to the configured model")
    args = parser.parse_args(argv)
    settings = Settings.from_env()

    try:
        if args.list_models:
            for model_id in list_models(settings):
                print(model_id)
            return 0
        if args.prompt:
            print(ask(settings, args.prompt))
            return 0
        parser.error("Choose --list-models or --prompt.")
    except Exception as exc:  # Keep provider errors readable without printing secrets.
        print(f"Provider check failed: {type(exc).__name__}: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
