import hmac
import json
import logging
import os
from pathlib import Path
from typing import Literal

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, Query
from pydantic import BaseModel, Field, ValidationError

logger = logging.getLogger("chat-agent")
logging.basicConfig(level=logging.INFO)

# --- Config (env vars) ---
SERVICE_API_KEY = os.environ.get("SERVICE_API_KEY", "")  # key the backend must send
LLM_BASE_URL = os.environ.get("LLM_BASE_URL", "http://localhost:11434/v1")
LLM_API_KEY = os.environ.get("LLM_API_KEY", "")
LLM_MODEL = os.environ.get("LLM_MODEL", "llama3")
LLM_TIMEOUT = float(os.environ.get("LLM_TIMEOUT", "120"))
SYSTEM_PROMPT = os.environ.get("SYSTEM_PROMPT", "You are a helpful assistant.")
# The chat's shortcut buttons. Read on every request, so edits show up without a restart.
SHORTCUTS_FILE = Path(os.environ.get("SHORTCUTS_FILE", Path(__file__).parent / "shortcuts.json"))

app = FastAPI(title="Chat Agent Service")


# --- Schemas ---
class Turn(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class ChatRequest(BaseModel):
    conversation_id: str | None = None
    message: str = Field(min_length=1)
    history: list[Turn] = []


class ChatResponse(BaseModel):
    conversation_id: str | None = None
    reply: str


Language = Literal["en", "ar"]


class ShortcutEntry(BaseModel):
    """One button as stored in SHORTCUTS_FILE."""
    id: str = Field(min_length=1)
    label: dict[Language, str]


class Shortcut(BaseModel):
    id: str
    label: str


class ShortcutsResponse(BaseModel):
    language: Language
    shortcuts: list[Shortcut]


# --- Auth ---
def verify_api_key(x_api_key: str = Header(default="")):
    if not SERVICE_API_KEY:
        raise HTTPException(status_code=500, detail="SERVICE_API_KEY not configured")
    if not hmac.compare_digest(x_api_key, SERVICE_API_KEY):
        raise HTTPException(status_code=401, detail="Invalid API key")


# --- Agent ---
async def run_agent(message: str, history: list[Turn]) -> str:
    """Call the local LLM (OpenAI-compatible). Swap this out for your agent logic."""
    messages = [{"role": "system", "content": SYSTEM_PROMPT}]
    messages += [t.model_dump() for t in history]
    messages.append({"role": "user", "content": message})

    headers = {"Authorization": f"Bearer {LLM_API_KEY}"} if LLM_API_KEY else {}
    async with httpx.AsyncClient(timeout=LLM_TIMEOUT) as client:
        resp = await client.post(
            f"{LLM_BASE_URL}/chat/completions",
            headers=headers,
            json={"model": LLM_MODEL, "messages": messages, "stream": False},
        )
        resp.raise_for_status()
    return resp.json()["choices"][0]["message"]["content"]


# --- Routes ---
@app.post("/chat", response_model=ChatResponse, dependencies=[Depends(verify_api_key)])
async def chat(req: ChatRequest):
    try:
        reply = await run_agent(req.message, req.history)
    except httpx.TimeoutException:
        raise HTTPException(status_code=504, detail="Agent timed out")
    except httpx.HTTPError as e:
        logger.exception("Agent call failed (conversation_id=%s)", req.conversation_id)
        raise HTTPException(status_code=502, detail=f"Agent error: {e}")
    return ChatResponse(conversation_id=req.conversation_id, reply=reply)


@app.get("/shortcuts", response_model=ShortcutsResponse, dependencies=[Depends(verify_api_key)])
async def shortcuts(lang: Language = Query(default="en")):
    try:
        entries = [ShortcutEntry.model_validate(e) for e in json.loads(SHORTCUTS_FILE.read_text(encoding="utf-8"))]
    except (OSError, ValueError, TypeError, ValidationError):
        logger.exception("Could not load shortcuts from %s", SHORTCUTS_FILE)
        raise HTTPException(status_code=500, detail="Shortcuts not available")
    # A button without a label in the requested language falls back to English, then is left out.
    items = [Shortcut(id=e.id, label=e.label.get(lang) or e.label.get("en", "")) for e in entries]
    return ShortcutsResponse(language=lang, shortcuts=[i for i in items if i.label])


@app.get("/health")
async def health():
    return {"status": "ok"}
