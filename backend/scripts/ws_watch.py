"""Prints your live events, to try the realtime API by hand.

Run from the backend folder, with the API running:
    python scripts/ws_watch.py you@example.com
It asks for your password, logs in, opens the WebSocket and prints every event.
Stop it with Ctrl+C.
"""

import asyncio
import getpass
import json
import sys

import httpx
import websockets

HOST = "127.0.0.1:8000"


async def watch(email: str, password: str) -> None:
    async with httpx.AsyncClient(base_url=f"http://{HOST}") as http:
        response = await http.post(
            "/api/v1/auth/login", json={"email": email, "password": password}
        )
        response.raise_for_status()
        token = response.json()["access_token"]

    async with websockets.connect(f"ws://{HOST}/api/v1/ws") as socket:
        await socket.send(json.dumps({"type": "auth", "token": token}))
        print("Connected. Waiting for events (Ctrl+C to stop)...")
        try:
            async for message in socket:
                print(message)
        except websockets.ConnectionClosed as closed:
            code = closed.rcvd.code if closed.rcvd else None
            print(f"Connection closed (code {code}).")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: python scripts/ws_watch.py you@example.com")
    try:
        asyncio.run(watch(sys.argv[1], getpass.getpass("Password: ")))
    except KeyboardInterrupt:
        pass
