# Chat Agent Service

FastAPI service that receives a chat message plus history from the backend and returns the LLM's reply. See `API.md` for the endpoint contract.

## Setup

1. Create `.env` from the template and fill in the values:
   ```bash
   cp .env.example .env
   ```

   | Variable          | Description                                           |
   |-------------------|-------------------------------------------------------|
   | `SERVICE_API_KEY` | Secret the backend sends in `X-API-Key`               |
   | `LLM_BASE_URL`    | OpenAI-compatible base URL, ending in `/v1`           |
   | `LLM_API_KEY`     | Key for the LLM                                       |
   | `LLM_MODEL`       | Model name                                            |
   | `LLM_TIMEOUT`     | Seconds to wait for the LLM (default 120)             |
   | `SYSTEM_PROMPT`   | System prompt (quote it if it has spaces)             |
   | `SHORTCUTS_FILE`  | Chat shortcut buttons (default `shortcuts.json` here) |

   Generate a service key with:
   ```bash
   python3 -c "import secrets; print(secrets.token_urlsafe(32))"
   ```

2. Never commit `.env`.

## Run

```bash
set -a; source .env; set +a
uv run --no-project --with fastapi --with httpx --with "uvicorn[standard]" \
  uvicorn main:app --host 0.0.0.0 --port 8000
```

Without uv: `pip install -r requirements.txt`, then `uvicorn main:app --host 0.0.0.0 --port 8000`.

## Test

```bash
curl localhost:8000/health

curl -X POST localhost:8000/chat \
  -H "X-API-Key: $SERVICE_API_KEY" -H "Content-Type: application/json" \
  -d '{"message":"Hello","history":[]}'

curl "localhost:8000/shortcuts?lang=en" -H "X-API-Key: $SERVICE_API_KEY"
```

Interactive docs: http://localhost:8000/docs

## Troubleshooting

- **401:** wrong or missing `X-API-Key`.
- **500 "SERVICE_API_KEY not configured":** the env vars weren't loaded in the terminal that started the server.
- **502:** can't reach the LLM or it rejected the request. Check `LLM_BASE_URL`, `LLM_API_KEY` and `LLM_MODEL`.
- **504:** the LLM was too slow. Raise `LLM_TIMEOUT`.
- **`Command 'are' not found` when sourcing `.env`:** quote values that contain spaces.
