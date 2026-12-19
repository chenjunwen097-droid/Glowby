"""Launch the local API and verify it through the loopback interface."""
import asyncio
import os
import webbrowser

import httpx
import uvicorn


class LocalServer(uvicorn.Server):
    healthy = False

    async def startup(self, sockets=None):
        await super().startup(sockets=sockets)
        if not self.started:
            return
        self.probe = asyncio.create_task(self.verify())

    async def verify(self):
        url = f"http://127.0.0.1:{self.config.port}/api/v1/health"
        try:
            async with httpx.AsyncClient(trust_env=False, timeout=5) as client:
                response = await client.get(url)
                response.raise_for_status()
                if response.json().get("status") != "ok":
                    raise ValueError("Unexpected health response")
        except Exception as error:
            print(f"Health check failed at {url}: {error}", flush=True)
            self.should_exit = True
            return
        self.healthy = True
        print(f"TimeMate ready — {url}", flush=True)
        await asyncio.to_thread(webbrowser.open, url)


if __name__ == "__main__":
    config = uvicorn.Config("app.main:app", host="127.0.0.1",
                            port=int(os.getenv("TIMEMATE_PORT", "8001")),
                            workers=1, access_log=False,
                            ws_ping_interval=25, ws_ping_timeout=10)
    server = LocalServer(config)
    server.run()
    if not server.healthy:
        raise SystemExit(1)
