import json
import logging

import httpx
import pytest

from app.core.config import settings
from app.core.errors import AppError
from app.services.ai import groq
from app.services.ai.groq import GroqClient, get_llm, require_llm, set_llm

SECRET = "gsk_super_secret_key"


def make_client(handler) -> GroqClient:
    return GroqClient(SECRET, "some-model", transport=httpx.MockTransport(handler))


def ok(text="Hello"):
    return httpx.Response(200, json={"choices": [{"message": {"content": text}}]})


@pytest.fixture(autouse=True)
def reset_llm():
    set_llm(None)
    yield
    set_llm(None)


async def test_sends_the_openai_style_request_and_returns_the_text():
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["auth"] = request.headers["authorization"]
        seen["body"] = json.loads(request.content)
        return ok("Answer.")

    text = await make_client(handler).complete("sys", "usr", 123)
    assert text == "Answer."
    assert seen["url"] == groq.GROQ_URL
    assert seen["auth"] == f"Bearer {SECRET}"
    assert seen["body"]["model"] == "some-model"
    assert seen["body"]["max_tokens"] == 123
    assert seen["body"]["messages"] == [
        {"role": "system", "content": "sys"},
        {"role": "user", "content": "usr"},
    ]


@pytest.mark.parametrize("status", [400, 401, 429, 500, 503])
async def test_provider_errors_become_one_safe_error(status, caplog):
    def handler(request):
        return httpx.Response(status, text=f"provider says no, key {SECRET}")

    with caplog.at_level(logging.WARNING), pytest.raises(AppError) as info:
        await make_client(handler).complete("s", "u")
    assert info.value.status_code == 502
    assert info.value.code == "ai_error"
    # Neither the user-facing message nor the logs may contain the key or the provider body.
    assert SECRET not in info.value.message
    assert SECRET not in caplog.text


async def test_timeout_and_network_errors_are_mapped():
    def timeout(request):
        raise httpx.ReadTimeout("slow", request=request)

    def refused(request):
        raise httpx.ConnectError("refused", request=request)

    for handler in (timeout, refused):
        with pytest.raises(AppError) as info:
            await make_client(handler).complete("s", "u")
        assert info.value.code == "ai_error"


@pytest.mark.parametrize(
    "response",
    [
        httpx.Response(200, text="not json"),
        httpx.Response(200, json={"choices": []}),
        httpx.Response(200, json={"nope": 1}),
        httpx.Response(200, json={"choices": [{"message": {"content": "   "}}]}),
        httpx.Response(200, json={"choices": [{"message": {"content": None}}]}),
    ],
)
async def test_unexpected_response_shapes_are_errors(response):
    with pytest.raises(AppError) as info:
        await make_client(lambda request: response).complete("s", "u")
    assert info.value.code == "ai_error"


def test_ai_is_off_without_key_or_model(monkeypatch):
    monkeypatch.setattr(settings, "groq_api_key", "")
    monkeypatch.setattr(settings, "groq_model", "")
    assert get_llm() is None
    with pytest.raises(AppError) as info:
        require_llm()
    assert (info.value.status_code, info.value.code) == (503, "ai_unavailable")

    monkeypatch.setattr(settings, "groq_api_key", "key")
    assert get_llm() is None  # a key alone is not enough: the model name is needed too


def test_ai_is_on_with_key_and_model(monkeypatch):
    monkeypatch.setattr(settings, "groq_api_key", "key")
    monkeypatch.setattr(settings, "groq_model", "model")
    assert isinstance(get_llm(), GroqClient)
