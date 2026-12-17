#!/usr/bin/env python3
"""
AuthServer.py

Run a resilient HTTP/Auth server and keep it alive until stopped.
"""

import argparse
import hashlib
import json
import os
import secrets
import signal
import socket
import sys
import threading
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit


LOCK = threading.Lock()
USERS: dict[str, dict[str, str]] = {}
TOKENS: dict[str, dict[str, object]] = {}


def _hash_password(password: str, salt: str) -> str:
    return hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt.encode("utf-8"),
        100_000,
    ).hex()


class ThreadingAuthHTTPServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


class AuthAndFileRequestHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, quiet: bool = True, **kwargs):
        self._quiet = quiet
        super().__init__(*args, **kwargs)

    def log_message(self, format, *args):
        if not self._quiet:
            super().log_message(format, *args)

    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        super().end_headers()

    def _send_json(self, status: int, payload: dict[str, object]) -> None:
        raw = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _read_json(self) -> dict[str, object]:
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length < 1 or length > 8192:
            raise ValueError("Invalid request size.")
        data = json.loads(self.rfile.read(length).decode("utf-8"))
        if not isinstance(data, dict):
            raise ValueError("Request body must be a JSON object.")
        return data

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        path = urlsplit(self.path).path
        if path in {"/health", "/api/auth/health"}:
            self._send_json(200, {"ok": True, "service": "auth"})
            return
        super().do_GET()

    def do_POST(self):
        path = urlsplit(self.path).path
        try:
            payload = self._read_json()
        except Exception as exc:
            self._send_json(400, {"error": str(exc)})
            return

        if path in {"/api/auth/register", "/api/register"}:
            username = str(payload.get("username") or "").strip()[:32]
            password = str(payload.get("password") or "")
            if len(username) < 2 or len(password) < 4:
                self._send_json(400, {"error": "Username (>=2) and password (>=4) required."})
                return
            with LOCK:
                if username in USERS:
                    self._send_json(409, {"error": "Username already exists."})
                    return
                salt = secrets.token_hex(16)
                USERS[username] = {"salt": salt, "hash": _hash_password(password, salt)}
                token = secrets.token_urlsafe(24)
                TOKENS[token] = {"username": username, "expires": time.time() + 86400}
            self._send_json(200, {"ok": True, "username": username, "token": token})
            return

        if path in {"/api/auth/login", "/api/login"}:
            username = str(payload.get("username") or "").strip()[:32]
            password = str(payload.get("password") or "")
            if not username:
                self._send_json(400, {"error": "Username required."})
                return
            with LOCK:
                user = USERS.get(username)
                if user:
                    if _hash_password(password, user["salt"]) != user["hash"]:
                        self._send_json(401, {"error": "Invalid credentials."})
                        return
                else:
                    salt = secrets.token_hex(16)
                    USERS[username] = {"salt": salt, "hash": _hash_password(password or "guest", salt)}
                token = secrets.token_urlsafe(24)
                TOKENS[token] = {"username": username, "expires": time.time() + 86400}
            self._send_json(200, {"ok": True, "username": username, "token": token})
            return

        if path in {"/api/auth/verify", "/api/verify"}:
            token = str(payload.get("token") or "").strip()
            with LOCK:
                session = TOKENS.get(token)
                if not session or float(session["expires"]) < time.time():
                    self._send_json(401, {"ok": False, "error": "Invalid or expired token."})
                    return
                self._send_json(200, {"ok": True, "username": session["username"]})
            return

        self._send_json(404, {"error": "Unknown auth endpoint."})


def find_available_port(host: str, start_port: int, max_attempts: int = 20) -> int:
    for port in range(start_port, start_port + max_attempts):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                sock.bind((host, port))
                return port
            except OSError:
                continue
    raise RuntimeError(f"Could not find an available port from {start_port} to {start_port + max_attempts - 1}")


def print_server_info(host: str, port: int, directory: Path) -> None:
    print("AuthServer is running and will stay alive until stopped.")
    print(f"Serving directory: {directory}")
    print(f"Listening on: http://{host}:{port}")
    print("Press Ctrl+C to stop.")


def run_http_server(host: str, port: int, directory: Path, quiet: bool) -> None:
    handler = partial(AuthAndFileRequestHandler, directory=str(directory), quiet=quiet)
    with ThreadingAuthHTTPServer((host, port), handler) as httpd:
        print_server_info(host, port, directory)
        httpd.serve_forever()


def handle_exit_signal(signum, frame):
    print("\nReceived stop signal. Exiting...")
    sys.exit(0)


def parse_arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Run an always-on HTTP & Auth server.")
    parser.add_argument("--host", type=str, default=os.environ.get("AUTH_HOST", "0.0.0.0"), help="Bind address (default: 0.0.0.0)")
    parser.add_argument("--port", type=int, default=int(os.environ.get("AUTH_PORT", "8000")), help="Start port to bind (default: 8000)")
    parser.add_argument("--directory", type=str, default=os.getcwd(), help="Directory to serve (default: current working directory)")
    parser.add_argument("--no-quiet", action="store_true", help="Show access logs in the console")
    return parser.parse_args()


def main() -> None:
    signal.signal(signal.SIGINT, handle_exit_signal)
    signal.signal(signal.SIGTERM, handle_exit_signal)

    args = parse_arguments()
    serve_dir = Path(args.directory).expanduser().resolve()

    if not serve_dir.exists() or not serve_dir.is_dir():
        print(f"Error: Directory not found: {serve_dir}", file=sys.stderr)
        sys.exit(1)

    try:
        port = find_available_port(args.host, args.port)
    except RuntimeError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        sys.exit(1)

    while True:
        try:
            run_http_server(host=args.host, port=port, directory=serve_dir, quiet=not args.no_quiet)
            break
        except KeyboardInterrupt:
            break
        except Exception as exc:
            print(f"Server error: {exc}", file=sys.stderr)
            print("Restarting server in 5 seconds...", file=sys.stderr)
            time.sleep(5)


if __name__ == "__main__":
    main()