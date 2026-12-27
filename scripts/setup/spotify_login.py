"""Connect Nexus to your own Spotify (NX-902). Optional; needs Spotify Premium.

    .\\.venv\\Scripts\\python.exe scripts\\setup\\spotify_login.py

Run it on the hub laptop, once, and again when Spotify signs Nexus out (after 180 days). It
opens Spotify's own page in your browser, where you sign in and say yes. Nexus never sees
your password. It keeps one token in your user folder, outside this repo.
"""

import secrets
import sys
import time
import webbrowser
from collections.abc import Callable
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))  # run as a plain script

import httpx

from hub.config import Settings, get_settings
from hub.spotify import SpotifyError, TokenFile
from hub.spotify.auth import TOKEN_URL, code_form, new_verifier, read_tokens, sign_in_url

WAIT_SECONDS = 300
STEPS = """Spotify is not set up yet. Do this once, it is free:

  1. Open https://developer.spotify.com/dashboard and sign in with your Spotify account
     (it must have Premium: Spotify allows remote control only there).
  2. Choose "Create app". Any name will do, for example Nexus.
  3. As Redirect URI put exactly:  {redirect_uri}
  4. Tick "Web API", then save.
  5. Copy the Client ID (not the secret, Nexus does not need it) into .env:
         SPOTIFY_CLIENT_ID=<the client id>
  6. Restart the hub, then run this script again.
"""


def read_callback(url: str, path: str, state: str) -> str | None:
    """The one-time code from Spotify's answer. None if this request is something else, such
    as the browser asking for an icon. Raises SpotifyError if the answer is not ours or "no"."""
    parts = urlsplit(url)
    if parts.path != path:
        return None
    query = {name: values[0] for name, values in parse_qs(parts.query).items()}
    if not secrets.compare_digest(query.get("state", ""), state):
        raise SpotifyError("That answer does not belong to this sign-in. Run the script again")
    if "code" not in query:
        raise SpotifyError(f"Spotify did not sign in: {query.get('error', 'no reason given')}")
    return query["code"]


def wait_for_code(redirect_uri: str, state: str, open_page: Callable[[], object]) -> str:
    """Listen on this laptop only, open the sign-in page, and wait for the browser to return."""
    where = urlsplit(redirect_uri)
    found: list[str | SpotifyError] = []

    class Callback(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            try:
                code = read_callback(self.path, where.path, state)
            except SpotifyError as exc:
                found.append(exc)
                text = str(exc)
            else:
                if code is None:
                    self.send_error(404)
                    return
                found.append(code)
                text = "Nexus is connected to Spotify. You can close this tab."
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.end_headers()
            self.wfile.write(text.encode())

        def log_message(self, *_args: object) -> None:
            """Silent: the address in the log would hold the one-time code."""

    with HTTPServer((where.hostname or "127.0.0.1", where.port or 80), Callback) as server:
        server.timeout = 1
        open_page()
        deadline = time.monotonic() + WAIT_SECONDS
        while not found and time.monotonic() < deadline:
            server.handle_request()
    if not found:
        raise SpotifyError("Nobody signed in within 5 minutes. Run the script again")
    if isinstance(found[0], SpotifyError):
        raise found[0]
    return found[0]


def sign_in(
    settings: Settings,
    open_url: Callable[[str], object] = webbrowser.open,
    transport: httpx.BaseTransport | None = None,  # tests put a pretend Spotify here
) -> None:
    verifier, state = new_verifier(), secrets.token_urlsafe(16)
    client_id, redirect_uri = settings.spotify_client_id, settings.spotify_redirect_uri
    url = sign_in_url(client_id, redirect_uri, verifier, state)
    print(f"Opening Spotify in your browser. If nothing opens, go to:\n{url}\n")
    code = wait_for_code(redirect_uri, state, lambda: open_url(url))
    try:
        with httpx.Client(timeout=15, transport=transport) as client:
            form = code_form(client_id, redirect_uri, verifier, code)
            tokens = read_tokens(client.post(TOKEN_URL, data=form))
    except httpx.HTTPError as exc:
        raise SpotifyError(f"Cannot reach Spotify ({type(exc).__name__})") from None
    if not tokens.refresh_token:
        raise SpotifyError("Spotify sent no lasting token. Run the script again")
    TokenFile(settings.spotify_token_file).write(tokens.refresh_token)


def main() -> int:
    settings = get_settings()
    if not settings.spotify_client_id:
        print(STEPS.format(redirect_uri=settings.spotify_redirect_uri))
        return 1
    try:
        sign_in(settings)
    except (SpotifyError, OSError) as exc:  # OSError: another program uses the port
        print(f"Not connected: {exc}", file=sys.stderr)
        return 1
    print('Connected. Open Spotify on this laptop, then tell Nexus: "play some music".')
    return 0


if __name__ == "__main__":
    sys.exit(main())
