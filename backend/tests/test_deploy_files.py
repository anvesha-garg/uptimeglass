"""Guards for the production files. Docker itself is not needed: these only read the files."""

from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[2]

# The app settings (locked list) plus the few values only docker compose reads.
APP_SETTINGS = {
    "ENV", "DATABASE_URL", "REDIS_URL", "JWT_SECRET", "ACCESS_TOKEN_MINUTES",
    "REFRESH_TOKEN_DAYS", "FRONTEND_ORIGIN", "RUN_EMBEDDED_WORKER", "GROQ_API_KEY",
    "GROQ_MODEL", "TELEGRAM_BOT_TOKEN", "SMTP_HOST", "SMTP_PORT", "SMTP_USER",
    "SMTP_PASSWORD", "SMTP_FROM",
}  # fmt: skip
COMPOSE_ONLY = {"POSTGRES_PASSWORD", "SITE_ADDRESS", "HTTP_PORT", "HTTPS_PORT", "IMAGE_TAG"}
SECRETS = ["POSTGRES_PASSWORD", "JWT_SECRET", "GROQ_API_KEY", "TELEGRAM_BOT_TOKEN", "SMTP_PASSWORD"]


def read(relative: str) -> str:
    return (ROOT / relative).read_text(encoding="utf-8")


def env_example() -> dict[str, str]:
    values = {}
    for line in read(".env.production.example").splitlines():
        line = line.strip()
        if line and not line.startswith("#"):
            key, _, value = line.partition("=")
            values[key] = value
    return values


@pytest.fixture(scope="module")
def compose() -> dict:
    return yaml.safe_load(read("docker-compose.prod.yml"))


# ---- the example settings file ----


def test_example_uses_only_known_names():
    assert set(env_example()) <= APP_SETTINGS | COMPOSE_ONLY


def test_example_has_no_secrets():
    values = env_example()
    for name in SECRETS:
        assert values[name] == "", f"{name} must stay blank in the example file"


def test_example_does_not_set_values_that_compose_sets():
    # Compose decides these. A second value in the file would only confuse people.
    for name in ("ENV", "DATABASE_URL", "REDIS_URL", "RUN_EMBEDDED_WORKER"):
        assert name not in env_example()


def test_real_production_file_is_ignored_but_the_example_is_not():
    rules = read(".gitignore").splitlines()
    assert ".env.*" in rules
    assert "!.env.production.example" in rules


# ---- the compose file ----


def test_only_the_web_service_is_reachable_from_outside(compose):
    published = [name for name, svc in compose["services"].items() if "ports" in svc]
    assert published == ["web"]


def test_prod_is_a_separate_project_from_dev(compose):
    assert compose["name"] != "uptimeglass"


def test_api_is_forced_into_production_mode(compose):
    environment = compose["services"]["api"]["environment"]
    assert environment["ENV"] == "production"
    assert environment["RUN_EMBEDDED_WORKER"] == "true"
    assert "@db:5432" in environment["DATABASE_URL"]  # the private network, not the internet


def test_required_values_fail_loudly_when_missing(compose):
    text = read("docker-compose.prod.yml")
    for name in ("POSTGRES_PASSWORD", "JWT_SECRET", "FRONTEND_ORIGIN"):
        assert f"${{{name}:?" in text


def test_every_service_restarts_and_has_capped_logs(compose):
    for name, service in compose["services"].items():
        assert service["restart"] == "unless-stopped", name
        assert service["logging"]["options"]["max-size"] == "10m", name


def test_databases_use_pinned_major_versions(compose):
    assert compose["services"]["db"]["image"] == "postgres:16-alpine"
    assert compose["services"]["redis"]["image"] == "redis:7-alpine"


def test_api_waits_for_healthy_dependencies_and_web_for_the_api(compose):
    depends = compose["services"]["api"]["depends_on"]
    assert {k: v["condition"] for k, v in depends.items()} == {
        "db": "service_healthy",
        "redis": "service_healthy",
    }
    assert compose["services"]["web"]["depends_on"]["api"]["condition"] == "service_healthy"


def test_the_trusted_proxy_range_matches_the_network(compose):
    subnet = compose["networks"]["default"]["ipam"]["config"][0]["subnet"]
    assert f"--forwarded-allow-ips {subnet}" in read("backend/Dockerfile")


# ---- the Dockerfiles and Caddyfile ----


def test_api_image_runs_migrations_then_a_proxy_aware_server_as_non_root():
    dockerfile = read("backend/Dockerfile")
    assert "USER appuser" in dockerfile
    assert dockerfile.index("alembic upgrade head") < dockerfile.index("uvicorn app.main:app")
    assert "--proxy-headers" in dockerfile
    assert "--reload" not in dockerfile
    assert "HEALTHCHECK" in dockerfile


def test_images_never_contain_secret_files_or_dev_tools():
    for ignore in ("backend/.dockerignore", "frontend/.dockerignore"):
        lines = read(ignore).splitlines()
        assert ".env" in lines and ".env.*" in lines, ignore
    assert ".venv/" in read("backend/.dockerignore").splitlines()
    assert "node_modules/" in read("frontend/.dockerignore").splitlines()


def test_caddy_serves_the_spa_and_forwards_the_api():
    caddyfile = read("frontend/Caddyfile")
    assert "try_files {path} /index.html" in caddyfile  # deep links like /status/acme
    assert "handle /api/*" in caddyfile
    assert "reverse_proxy api:8000" in caddyfile
    assert "admin off" in caddyfile
    assert "script-src 'self';" in caddyfile  # no inline scripts


def test_index_html_has_no_inline_script():
    html = read("frontend/index.html")
    assert "<script>" not in html
    assert (ROOT / "frontend/public/theme-init.js").exists()
