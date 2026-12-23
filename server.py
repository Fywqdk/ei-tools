#!/usr/bin/env python3
"""Server for EI Tools: the static pages, and the few calls they can't make themselves.

The browser can't call the Egg, Inc. API directly (CORS), so three API calls are
forwarded to auxbrain.com. The contract list, custom eggs and drop data are
fetched from GitHub and cached, so they stay current without a restart.

Uses only the standard library:  python3 server.py [port] [host]

Settings (environment variables, the command line wins):
  PORT         port to listen on (default 8000)
  HOST         address to listen on (default 127.0.0.1; use 0.0.0.0 in a container)
  TRUST_PROXY  number of reverse proxies in front that add X-Forwarded-For
               (default 0). Set it to 1 behind Pangolin/Traefik so rate limits
               apply per visitor rather than to the proxy.
"""
import collections
import gzip
import hashlib
import ipaddress
import json
import os
import re
import socket
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
AUXBRAIN = "https://www.auxbrain.com"
ALLOWED_API = {"/ei/bot_first_contact", "/ei_ctx/get_contracts_archive", "/ei/coop_status"}
TRUST_PROXY = int(os.environ.get("TRUST_PROXY", "0"))

# Every file that can be served. Anything else is a 404.
STATIC = {
    "/": "index.html",
    "/shared/nav.css": "shared/nav.css",
    "/shared/protobuf.min.js": "shared/protobuf.min.js",
    "/shared/ei.proto": "shared/ei.proto",
    "/contracts/": "contracts/index.html",
    "/contracts/app.js": "contracts/app.js",
    "/contracts/demo-snapshot.json": "contracts/demo-snapshot.json",
    "/materials/": "materials/index.html",
    "/materials/app.js": "materials/app.js",
    "/soul-eggs/": "soul-eggs/index.html",
    "/soul-eggs/app.js": "soul-eggs/app.js",
    "/soul-eggs/sim.js": "soul-eggs/sim.js",
    "/soul-eggs/data/game.json": "soul-eggs/data/game.json",
}
CONTENT_TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json"}
REDIRECTS = {"/contracts": "/contracts/", "/materials": "/materials/", "/soul-eggs": "/soul-eggs/"}

# path -> (URL, seconds to keep it, bundled copy used until the URL has answered)
PERIODICALS = "https://raw.githubusercontent.com/wasmegg-carpet/egg/main/periodicals/data/"
REMOTE = {
    "/data/contracts.json": (PERIODICALS + "contracts.json", 15 * 60, None),
    "/data/customeggs.json": (PERIODICALS + "customeggs.json", 15 * 60, None),
    "/data/seasons.json": (PERIODICALS + "contractseasons.json", 15 * 60, None),
    "/materials/data/materials.json": (
        "https://raw.githubusercontent.com/Fywqdk/ei-tools/main/materials/data/materials.json", 6 * 3600, "materials/data/materials.json"),
}
RETRY_AFTER_FAILURE = 60  # seconds before a failed GitHub fetch is tried again

MAX_BODY = 8 * 1024  # the pages' requests are a few hundred bytes
MAX_ANSWER = 32 * 1024 * 1024
API_BODY = re.compile(rb"data=(?:[A-Za-z0-9+/=_-]|%[0-9A-Fa-f]{2})+")

MAX_CONNECTIONS = 128  # open at once; when full, the slowest visitor is dropped for the new one
READ_DEADLINE = 10  # seconds to send the whole request
MAX_API_CALLS = 32  # forwarded at once, so a slow game server can't take every connection

# Rate limits for the Egg, Inc. API, so the server can't be used to flood
# auxbrain.com from this IP. A contracts lookup is 2 calls plus one per active
# co-op; the other two pages use one call.
RATE_WINDOW = 10 * 60
RATE_PER_CLIENT = 60
RATE_TOTAL = 600

SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Permissions-Policy": "camera=(), geolocation=(), microphone=(), payment=(), usb=()",
    # protobufjs builds its decoders with new Function(), hence 'unsafe-eval'.
    # Scripts can only come from this server.
    "Content-Security-Policy": "default-src 'none'; script-src 'self' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data: https://eggincassets.pages.dev; connect-src 'self'; "
    "frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
}
if TRUST_PROXY:  # browsers ignore this unless the page came over HTTPS
    SECURITY_HEADERS["Strict-Transport-Security"] = "max-age=31536000"


class Page:
    """A file ready to send: plain, compressed and with a tag for browser caching."""

    def __init__(self, body: bytes, ctype: str) -> None:
        self.body = body
        self.ctype = ctype
        self.gz = gzip.compress(body, 6)
        self.etag = '"' + hashlib.sha256(body).hexdigest()[:32] + '"'


PAGES = {url: Page((ROOT / f).read_bytes(), CONTENT_TYPES.get(Path(f).suffix, "text/plain; charset=utf-8")) for url, f in STATIC.items()}


class RemoteFile:
    """A JSON file from GitHub. An old copy is served while a new one is fetched or if that fails."""

    def __init__(self, url: str, ttl: int, bundled: str | None) -> None:
        self.url, self.ttl = url, ttl
        self.page = Page((ROOT / bundled).read_bytes(), "application/json") if bundled else None
        self.next_fetch = 0.0
        self.lock = threading.Lock()

    def get(self) -> Page | None:
        if time.monotonic() >= self.next_fetch and self.lock.acquire(timeout=-1 if self.page is None else 0):
            try:
                if time.monotonic() >= self.next_fetch:
                    self._fetch()
            finally:
                self.lock.release()
        return self.page

    def _fetch(self) -> None:
        try:
            with urllib.request.urlopen(self.url, timeout=10) as r:
                body = r.read(MAX_ANSWER + 1)
            if len(body) > MAX_ANSWER:
                raise ValueError("file too large")
            json.loads(body)
            self.page = Page(body, "application/json")
            self.next_fetch = time.monotonic() + self.ttl
        except Exception as e:  # noqa: BLE001
            print(f"Could not fetch {self.url}: {e!r}", file=sys.stderr, flush=True)
            self.next_fetch = time.monotonic() + RETRY_AFTER_FAILURE


REMOTE_FILES = {path: RemoteFile(*spec) for path, spec in REMOTE.items()}


class RateLimiter:
    """Sliding-window limits per client and in total."""

    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.calls: dict[str, collections.deque] = {}
        self.total: collections.deque = collections.deque()

    def check(self, client: str) -> int:
        """Record a call; return 0 if allowed, else seconds until the next one is."""
        now = time.monotonic()
        with self.lock:
            if len(self.calls) > 5_000:  # forget idle clients
                self.calls = {k: v for k, v in self.calls.items() if v and now - v[-1] <= RATE_WINDOW}
            q = self.calls.setdefault(client, collections.deque())
            for d in (q, self.total):
                while d and now - d[0] > RATE_WINDOW:
                    d.popleft()
            for d, limit in ((q, RATE_PER_CLIENT), (self.total, RATE_TOTAL)):
                if len(d) >= limit:
                    return int(RATE_WINDOW - (now - d[0])) + 1
            q.append(now)
            self.total.append(now)
            return 0


LIMITER = RateLimiter()
API_SLOTS = threading.BoundedSemaphore(MAX_API_CALLS)


class Handler(BaseHTTPRequestHandler):
    timeout = 30  # seconds a single read or write may take

    def version_string(self) -> str:
        return "ei-tools"

    def client_ip(self) -> str:
        if TRUST_PROXY and getattr(self, "headers", None):
            hops = [h.strip() for h in ",".join(self.headers.get_all("X-Forwarded-For", [])).split(",") if h.strip()]
            if len(hops) >= TRUST_PROXY:
                try:  # added by our own proxy, not by the client
                    return str(ipaddress.ip_address(hops[-TRUST_PROXY]))
                except ValueError:
                    pass
        return self.client_address[0]

    def rate_key(self) -> str:
        ip = ipaddress.ip_address(self.client_ip().split("%")[0])
        return str(ipaddress.ip_network((ip, 64), strict=False)) if ip.version == 6 else str(ip)  # one home has a whole /64

    def address_string(self) -> str:  # used in the access log
        return self.client_ip()

    def log_request(self, code="-", size="-") -> None:
        if getattr(self, "path", "") != "/healthz":
            super().log_request(code, size)

    def send_error(self, code, message=None, explain=None) -> None:  # malformed requests, unknown methods
        self.close_connection = True
        self._text(code, "Bad request")

    def _send(self, code: int, body: bytes, ctype: str, headers: dict | None = None) -> None:
        self.server.phase(self.connection, "writing")
        self.send_response(code)
        if code != 304:
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
        for k, v in {"Cache-Control": "no-store", **SECURITY_HEADERS, **(headers or {})}.items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD" and code != 304:
            self.wfile.write(body)

    def _text(self, code: int, msg: str, headers: dict | None = None) -> None:
        self._send(code, msg.encode(), "text/plain; charset=utf-8", headers)

    def _page(self, page: Page) -> None:
        headers = {"Cache-Control": "no-cache", "ETag": page.etag, "Vary": "Accept-Encoding"}  # no-cache = ask if it changed
        if page.etag in self.headers.get("If-None-Match", ""):
            return self._send(304, b"", page.ctype, headers)
        if "gzip" in self.headers.get("Accept-Encoding", ""):
            return self._send(200, page.gz, page.ctype, {**headers, "Content-Encoding": "gzip"})
        self._send(200, page.body, page.ctype, headers)

    def do_GET(self) -> None:
        path = self.path.split("?", 1)[0]
        if path == "/healthz":
            return self._text(200, "ok")
        if path in REDIRECTS:
            return self._text(308, "", {"Location": REDIRECTS[path]})
        if path in PAGES:
            return self._page(PAGES[path])
        if path in REMOTE_FILES:
            self.server.phase(self.connection, "busy")
            page = REMOTE_FILES[path].get()
            return self._page(page) if page else self._text(502, "Could not fetch the contract data – try again later.")
        self._text(404, "Not found")

    do_HEAD = do_GET  # _send leaves out the body

    def do_POST(self) -> None:
        endpoint = self.path.removeprefix("/api")
        if not self.path.startswith("/api/") or endpoint not in ALLOWED_API:
            return self._text(404, "Not found")
        if self.headers.get("Sec-Fetch-Site", "same-origin") != "same-origin":  # another website using our visitors
            return self._text(403, "Forbidden")
        length = self.headers.get("Content-Length", "")
        if not re.fullmatch(r"[0-9]{1,12}", length):
            return self._text(411, "Content-Length required")
        if int(length) > MAX_BODY:
            return self._text(413, "Request too large")
        body = self.rfile.read(int(length))
        if len(body) != int(length) or not API_BODY.fullmatch(body):
            return self._text(400, "Bad request")
        wait = LIMITER.check(self.rate_key())
        if wait:
            return self._text(429, f"Too many lookups – try again in {max(1, round(wait / 60))} min.", {"Retry-After": str(wait)})
        if not API_SLOTS.acquire(blocking=False):
            return self._text(503, "Busy – try again in a moment.", {"Retry-After": "10"})
        self.server.phase(self.connection, "busy")
        try:
            code, answer = self._forward(endpoint, body)
        finally:
            API_SLOTS.release()
        self._send(code, answer, "text/plain; charset=utf-8")

    def _forward(self, endpoint: str, body: bytes) -> tuple[int, bytes]:
        req = urllib.request.Request(AUXBRAIN + endpoint, data=body, headers={"Content-Type": "application/x-www-form-urlencoded"}, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                answer = r.read(MAX_ANSWER + 1)
            if len(answer) > MAX_ANSWER:
                raise ValueError("answer too large")
            return 200, answer
        except urllib.error.HTTPError as e:
            self.log_error("api %s: HTTP %s", endpoint, e.code)
            return (e.code if 400 <= e.code < 600 else 502), f"Egg, Inc. server answered HTTP {e.code}".encode()
        except Exception as e:  # noqa: BLE001
            self.log_error("api %s: %r", endpoint, e)
            return 502, "Could not reach the Egg, Inc. server – try again later.".encode()


class Server(ThreadingHTTPServer):
    """Threaded server where slow or idle connections can't lock others out.

    Each connection is reading (its request), busy (waiting for another server)
    or writing. Reading has a deadline, and when every slot is taken the oldest
    connection that isn't busy is closed to make room for the new one.
    """

    daemon_threads = True
    request_queue_size = 128

    def __init__(self, *args) -> None:
        self.slots = threading.BoundedSemaphore(MAX_CONNECTIONS)
        self.open: dict[socket.socket, list] = {}  # socket -> [opened at, phase], oldest first
        self.open_lock = threading.Lock()
        super().__init__(*args)

    def phase(self, sock: socket.socket, name: str) -> None:
        with self.open_lock:
            if sock in self.open:
                self.open[sock][1] = name

    def _close(self, sock: socket.socket) -> None:
        """Wake the thread that owns this connection; it then ends by itself. Needs open_lock."""
        self.open[sock][1] = "closing"
        try:
            sock.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass

    def service_actions(self) -> None:  # called about twice a second
        limit = time.monotonic() - READ_DEADLINE
        with self.open_lock:
            for sock, (opened, phase) in list(self.open.items()):
                if phase == "reading" and opened < limit:
                    self._close(sock)

    def process_request(self, request, client_address) -> None:
        if not self.slots.acquire(blocking=False):
            with self.open_lock:
                for name in ("reading", "writing"):
                    victim = next((s for s, (_, phase) in self.open.items() if phase == name), None)
                    if victim:
                        self._close(victim)
                        break
            if not self.slots.acquire(timeout=1):
                return self.shutdown_request(request)
        with self.open_lock:
            self.open[request] = [time.monotonic(), "reading"]
        try:
            super().process_request(request, client_address)
        except Exception:
            self._done(request)
            raise

    def process_request_thread(self, request, client_address) -> None:
        try:
            super().process_request_thread(request, client_address)
        finally:
            self._done(request)

    def _done(self, request) -> None:
        with self.open_lock:
            known = self.open.pop(request, None)
        if known:
            self.slots.release()

    def handle_error(self, request, client_address) -> None:
        if not isinstance(sys.exc_info()[1], (ConnectionError, TimeoutError)):  # the visitor went away
            super().handle_error(request, client_address)


if __name__ == "__main__":
    port = int(sys.argv[1] if len(sys.argv) > 1 else os.environ.get("PORT", "8000"))
    host = sys.argv[2] if len(sys.argv) > 2 else os.environ.get("HOST", "127.0.0.1")
    print(f"Listening on {host}:{port} – open http://localhost:{port}", flush=True)
    Server((host, port), Handler).serve_forever()
