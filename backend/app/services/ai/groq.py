"""A small Groq client. Groq speaks the OpenAI chat-completions format, so plain httpx is enough.

The model name comes from GROQ_MODEL (names change over time, so it is never hardcoded).
Errors from the provider are logged without secrets and shown to users as one safe message.
"""

import logging
from typing import Protocol

import httpx

from app.core.config import settings
from app.core.errors import AppError

logger = logging.getLogger(__name__)

GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"
TIMEOUT_SECONDS = 20.0


class LLM(Protocol):
    async def complete(self, system: str, user: str, max_tokens: int = 400) -> str: ...


def _ai_error() -> AppError:
    return AppError(502, "ai_error", "The AI service could not answer right now. Try again later.")


class GroqClient:
    def __init__(
        self, api_key: str, model: str, transport: httpx.AsyncBaseTransport | None = None
    ) -> None:
        self._api_key = api_key
        self._model = model
        self._transport = transport  # tests pass a fake transport; real runs pass None

    async def complete(self, system: str, user: str, max_tokens: int = 400) -> str:
        body = {
            "model": self._model,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            "max_tokens": max_tokens,
            "temperature": 0.2,  # low: we want plain facts, not creativity
        }
        headers = {"Authorization": f"Bearer {self._api_key}"}
        try:
            async with httpx.AsyncClient(timeout=TIMEOUT_SECONDS, transport=self._transport) as c:
                response = await c.post(GROQ_URL, json=body, headers=headers)
        except httpx.HTTPError as error:
            # type(error).__name__ only: the message could contain the request details.
            logger.warning("Groq request failed: %s", type(error).__name__)
            raise _ai_error() from None

        if response.status_code != 200:
            # Log the status only. Never the response body (it may echo our prompt).
            logger.warning("Groq returned HTTP %s", response.status_code)
            raise _ai_error()

        try:
            text = response.json()["choices"][0]["message"]["content"]
        except (ValueError, KeyError, IndexError, TypeError):
            logger.warning("Groq returned an unexpected response shape")
            raise _ai_error() from None
        if not isinstance(text, str) or not text.strip():
            raise _ai_error()
        return text


_llm: LLM | None = None


def get_llm() -> LLM | None:
    """The configured model client, or None when AI is switched off (no key or no model)."""
    if _llm is not None:
        return _llm
    if settings.groq_api_key and settings.groq_model:
        return GroqClient(settings.groq_api_key, settings.groq_model)
    return None


def set_llm(llm: LLM | None) -> None:
    """For tests: use this fake model from now on."""
    global _llm
    _llm = llm


def require_llm() -> LLM:
    llm = get_llm()
    if llm is None:
        raise AppError(503, "ai_unavailable", "AI features are not configured.")
    return llm
