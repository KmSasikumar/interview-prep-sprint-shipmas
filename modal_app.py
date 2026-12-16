"""Interview Prep Sprint on Modal.

I serve the same page and API as server.js, but the Nebius key lives in a
Modal secret (created from my local .env, never in this repo), so the live
Generate call works without the key ever touching chat or git.
"""
import asyncio
import json
import os
import time
import urllib.request

import modal

app = modal.App("interview-prep-sprint-shipmas")
image = modal.Image.debian_slim().add_local_file("index.html", "/root/index.html", copy=True)

_hits = {}  # ip -> [timestamps], simple abuse cap so my token budget survives

# Bake the page into the deployed function so page updates ship with the code
# (a mounted file kept serving the previous version from warm containers).
_INDEX = os.path.join(os.path.dirname(os.path.abspath(__file__)), "index.html")
_INDEX_BYTES = open(_INDEX, "rb").read() if os.path.exists(_INDEX) else None


def _rate_limited(ip):
    now = time.time()
    recent = [t for t in _hits.get(ip, []) if now - t < 3600]
    recent.append(now)
    _hits[ip] = recent
    return len(recent) > 30


def _call_nebius(role, topic):
    base = os.environ.get("NEBIUS_BASE_URL", "https://api.tokenfactory.nebius.com/v1")
    model = os.environ.get("NEBIUS_MODEL_ID", "Qwen/Qwen3-30B-A3B-Instruct-2507")
    body = json.dumps({
        "model": model,
        "messages": [
            {"role": "system", "content": "You are a concise interview coach. Never invent facts about the candidate. Give 3 rapid-fire questions with one-line answer hints."},
            {"role": "user", "content": f"Role: {role}. Topic: {topic}."},
        ],
        "max_tokens": 400,
    }).encode()
    req = urllib.request.Request(
        f"{base}/chat/completions",
        data=body,
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {os.environ['NEBIUS_API_KEY']}",
        },
        method="POST",
    )
    started = time.time()
    with urllib.request.urlopen(req, timeout=60) as res:
        data = json.loads(res.read())
    latency_ms = int((time.time() - started) * 1000)
    tokens = (data.get("usage") or {}).get("completion_tokens") or 0
    return {
        "text": (data.get("choices") or [{}])[0].get("message", {}).get("content", ""),
        "telemetry": {
            "model": data.get("model") or model,
            "latencyMs": latency_ms,
            "tokensPerSec": round(tokens / latency_ms * 1000) if latency_ms else 0,
        },
    }


async def _send(send, status, body, content_type):
    await send({"type": "http.response.start", "status": status,
                "headers": [[b"content-type", content_type.encode()]]})
    await send({"type": "http.response.body", "body": body})


@app.function(
    image=image,
    scaledown_window=10,
    secrets=[modal.Secret.from_name("interview-prep-nebius")],
    env={
        "NEBIUS_MODEL_ID": "Qwen/Qwen3-30B-A3B-Instruct-2507",
        "NEBIUS_BASE_URL": "https://api.tokenfactory.nebius.com/v1",
    },
)
@modal.asgi_app()
def web():
    async def asgi(scope, receive, send):
        path = scope.get("path", "/")
        method = scope.get("method", "GET")
        if path == "/api/health":
            return await _send(send, 200, b'{"ok":true}', "application/json")
        if path == "/api/prep" and method == "POST":
            headers = {k.decode().lower(): v.decode() for k, v in scope.get("headers", [])}
            ip = headers.get("x-forwarded-for", "unknown").split(",")[0].strip()
            if _rate_limited(ip):
                return await _send(send, 429, json.dumps(
                    {"error": "Easy there — I cap live generations per visitor each hour. Try again in a bit."}
                ).encode(), "application/json")
            raw = b""
            while True:
                msg = await receive()
                raw += msg.get("body", b"")
                if not msg.get("more_body"):
                    break
            try:
                payload = json.loads(raw or b"{}")
                role = str(payload.get("role", "")).strip()[:80]
                topic = str(payload.get("topic", "")).strip()[:120]
                if not role or not topic:
                    return await _send(send, 400, json.dumps(
                        {"error": "Give me both a role and a topic first — I will not burn a model call on empty fields."}
                    ).encode(), "application/json")
                out = await asyncio.to_thread(_call_nebius, role, topic)
                return await _send(send, 200, json.dumps(out).encode(), "application/json")
            except Exception:
                return await _send(send, 502, json.dumps(
                    {"error": "Live generation hiccuped — please try again in a bit."}
                ).encode(), "application/json")
        with open("/root/index.html", "rb") as f:
            return await _send(send, 200, f.read(), "text/html")

    return asgi
