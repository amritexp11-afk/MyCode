"""Serve MyScript2's HTML games and player presence/chat APIs."""

import argparse
import json
import math
import os
import re
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit


PROJECT_ROOT = Path(__file__).resolve().parent
PRESENCE_TTL_SECONDS = 45
ALLOWED_STATIC_ROOTS = {"Htmls", "assets", "src"}
_PLAYER_ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{8,80}$")
_GAME_PATTERN = re.compile(r"^[A-Za-z0-9_-]{1,48}$")
_AVATAR_COLOR_PATTERN = re.compile(r"^#[0-9A-Fa-f]{6}$")


def _validated_avatar(value: object) -> dict[str, object] | None:
    if value is None:
        return None
    if (
        not isinstance(value, dict)
        or isinstance(value.get("version"), bool)
        or not isinstance(value.get("version"), int)
        or value.get("version") != 1
    ):
        raise ValueError("Avatar must use version 1.")
    parts = value.get("parts")
    if not isinstance(parts, list) or not 1 <= len(parts) <= 20:
        raise ValueError("Avatar must contain 1-20 parts.")

    validated_parts: list[dict[str, object]] = []
    for part in parts:
        if (
            not isinstance(part, dict)
            or not isinstance(part.get("shape"), str)
            or part["shape"] not in {"box", "cylinder"}
        ):
            raise ValueError("Avatar parts must be boxes or cylinders.")
        vector_keys = ("position", "rotation", "scale")
        vectors: dict[str, list[float]] = {}
        for key in vector_keys:
            vector = part.get(key)
            if (
                not isinstance(vector, list)
                or len(vector) != 3
                or any(
                    isinstance(number, bool)
                    or not isinstance(number, (int, float))
                    or not math.isfinite(number)
                    or abs(number) > 10
                    for number in vector
                )
            ):
                raise ValueError(f"Invalid avatar {key}.")
            vectors[key] = [float(number) for number in vector]
        if any(not 0.05 <= number <= 5 for number in vectors["scale"]):
            raise ValueError("Avatar part scale must be between 0.05 and 5.")

        size = part.get("size")
        expected_size = 3
        if (
            not isinstance(size, list)
            or len(size) != expected_size
            or any(
                isinstance(number, bool)
                or not isinstance(number, (int, float))
                or not math.isfinite(number)
                or not 0 < number <= 8
                for number in size
            )
        ):
            raise ValueError("Invalid avatar part size.")
        color = part.get("color")
        if not isinstance(color, str) or not _AVATAR_COLOR_PATTERN.fullmatch(color):
            raise ValueError("Invalid avatar part color.")

        clean_part: dict[str, object] = {
            "shape": part["shape"],
            **vectors,
            "size": [float(number) for number in size],
            "color": color.lower(),
        }
        if part["shape"] == "cylinder":
            segments = part.get("radialSegments")
            if isinstance(segments, bool) or not isinstance(segments, int) or not 3 <= segments <= 32:
                raise ValueError("Cylinder radialSegments must be between 3 and 32.")
            clean_part["radialSegments"] = segments
        validated_parts.append(clean_part)
    return {"version": 1, "parts": validated_parts}


class PresenceStore:
    def __init__(self):
        self._players: dict[str, dict[str, object]] = {}
        self._lock = threading.Lock()

    def heartbeat(
        self,
        player_id: str,
        name: str,
        game: str,
        position: dict[str, float] | None,
        avatar: dict[str, object] | None,
    ) -> None:
        now = time.monotonic()
        with self._lock:
            self._remove_expired(now)
            self._players[player_id] = {
                "id": player_id,
                "name": name,
                "game": game,
                "position": position,
                "avatar": avatar,
                "last_seen": now,
            }

    def leave(self, player_id: str) -> None:
        with self._lock:
            self._players.pop(player_id, None)

    def players(self, game: str | None = None) -> list[dict[str, object]]:
        now = time.monotonic()
        with self._lock:
            self._remove_expired(now)
            return [
                {
                    "id": str(player["id"]),
                    "name": str(player["name"]),
                    "game": str(player["game"]),
                    "position": player["position"],
                    "avatar": player["avatar"],
                }
                for player in self._players.values()
                if game is None or player["game"] == game
            ]

    def _remove_expired(self, now: float) -> None:
        expired_ids = [
            player_id
            for player_id, player in self._players.items()
            if now - float(player["last_seen"]) > PRESENCE_TTL_SECONDS
        ]
        for player_id in expired_ids:
            del self._players[player_id]


PRESENCE = PresenceStore()


class ChatStore:
    def __init__(self):
        self._messages: list[dict[str, object]] = []
        self._next_sequence = 1
        self._lock = threading.Lock()

    def add(self, player_id: str, name: str, game: str, text: str, kind: str) -> dict[str, object]:
        with self._lock:
            message = {
                "sequence": self._next_sequence,
                "playerId": player_id,
                "name": name,
                "game": game,
                "text": text,
                "kind": kind,
                "timestamp": time.time(),
            }
            self._next_sequence += 1
            self._messages.append(message)
            if len(self._messages) > 500:
                del self._messages[:-500]
            return dict(message)

    def messages(self, game: str, after: int) -> list[dict[str, object]]:
        with self._lock:
            return [
                dict(message)
                for message in self._messages
                if message["game"] == game and int(message["sequence"]) > after
            ]


CHAT = ChatStore()


class GameRequestHandler(SimpleHTTPRequestHandler):
    server_version = "MyScript2Server/1.1"

    def __init__(self, *args, directory=None, **kwargs):
        self.project_root = Path(directory or PROJECT_ROOT).resolve()
        super().__init__(*args, directory=str(self.project_root), **kwargs)

    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        request_path = urlsplit(self.path)
        if request_path.path in {"/_presence/health", "/health"}:
            self._send_json(200, {"ok": True, "service": "presence"})
            return
        if request_path.path in {"/api/players", "/_presence/players"}:
            query = parse_qs(request_path.query)
            game = query.get("game", [None])[0]
            if game is not None and not _GAME_PATTERN.fullmatch(game):
                self._send_json(400, {"error": "Invalid game id."})
                return
            self._send_json(200, {"players": PRESENCE.players(game)})
            return
        if request_path.path == "/api/chat":
            query = parse_qs(request_path.query)
            game = query.get("game", ["3d-world"])[0]
            try:
                after = int(query.get("after", ["0"])[0])
            except ValueError:
                self._send_json(400, {"error": "Invalid chat cursor."})
                return
            if not _GAME_PATTERN.fullmatch(game) or after < 0:
                self._send_json(400, {"error": "Invalid chat query."})
                return
            self._send_json(200, {"messages": CHAT.messages(game, after)})
            return

        if request_path.path == "/":
            self.path = "/Htmls/Home.html"
        super().do_GET()

    def do_POST(self):
        request_path = urlsplit(self.path).path
        if request_path not in {
            "/api/players",
            "/api/chat",
            "/_presence/heartbeat",
            "/_presence/leave",
        }:
            self._send_json(404, {"error": "Unknown API endpoint."})
            return

        try:
            payload = self._read_json()
        except (ValueError, UnicodeDecodeError, json.JSONDecodeError) as error:
            self._send_json(400, {"error": f"Invalid request: {error}"})
            return

        if request_path == "/api/chat":
            self._post_chat_message(payload)
            return

        action = payload.get("action", "heartbeat")
        player_id = payload.get("id")
        if not isinstance(player_id, str) or not _PLAYER_ID_PATTERN.fullmatch(player_id):
            self._send_json(400, {"error": "Invalid player id."})
            return

        if action == "leave" or request_path == "/_presence/leave":
            PRESENCE.leave(player_id)
            self._send_json(200, {"ok": True})
            return
        if action != "heartbeat":
            self._send_json(400, {"error": "Action must be heartbeat or leave."})
            return

        name = payload.get("name")
        game = payload.get("game")
        if not isinstance(name, str) or not name.strip() or len(name) > 40:
            self._send_json(400, {"error": "Player name must contain 1-40 characters."})
            return
        if not isinstance(game, str) or not _GAME_PATTERN.fullmatch(game):
            self._send_json(400, {"error": "Invalid game id."})
            return

        clean_name = "".join(character for character in name.strip() if character.isprintable())
        if not clean_name:
            self._send_json(400, {"error": "Player name cannot be empty."})
            return
        position = payload.get("position")
        if position is not None:
            if game != "3d-world" or not isinstance(position, dict):
                self._send_json(400, {"error": "Position is only supported for the 3D World."})
                return
            coordinates: dict[str, float] = {}
            for axis in ("x", "y", "z"):
                value = position.get(axis)
                if (
                    isinstance(value, bool)
                    or not isinstance(value, (int, float))
                    or not math.isfinite(value)
                    or abs(value) > 1_000_000
                ):
                    self._send_json(400, {"error": f"Invalid position coordinate: {axis}."})
                    return
                coordinates[axis] = float(value)
            position = coordinates
        try:
            avatar = _validated_avatar(payload.get("avatar"))
        except ValueError as error:
            self._send_json(400, {"error": str(error)})
            return
        PRESENCE.heartbeat(player_id, clean_name[:40], game, position, avatar)
        self._send_json(200, {"ok": True})

    def _post_chat_message(self, payload: dict[str, object]) -> None:
        player_id = payload.get("id")
        name = payload.get("name")
        game = payload.get("game")
        text = payload.get("text")
        kind = payload.get("kind", "chat")
        if not isinstance(player_id, str) or not _PLAYER_ID_PATTERN.fullmatch(player_id):
            self._send_json(400, {"error": "Invalid player id."})
            return
        if not isinstance(name, str) or not name.strip() or len(name) > 40:
            self._send_json(400, {"error": "Player name must contain 1-40 characters."})
            return
        if not isinstance(game, str) or not _GAME_PATTERN.fullmatch(game):
            self._send_json(400, {"error": "Invalid game id."})
            return
        if not isinstance(text, str) or not text.strip() or len(text) > 240:
            self._send_json(400, {"error": "Chat message must contain 1-240 characters."})
            return
        if not isinstance(kind, str) or kind not in {"chat", "death"}:
            self._send_json(400, {"error": "Invalid chat message type."})
            return

        clean_name = "".join(character for character in name.strip() if character.isprintable())[:40]
        clean_text = "".join(character for character in text.strip() if character.isprintable())[:240]
        if not clean_name or not clean_text:
            self._send_json(400, {"error": "Chat message cannot be empty."})
            return
        message = CHAT.add(player_id, clean_name, game, clean_text, str(kind))
        self._send_json(200, {"message": message})

    def _read_json(self) -> dict[str, object]:
        content_length = int(self.headers.get("Content-Length", "0"))
        if content_length < 1 or content_length > 8192:
            raise ValueError("Request body size is invalid.")
        body = self.rfile.read(content_length).decode("utf-8")
        payload = json.loads(body)
        if not isinstance(payload, dict):
            raise ValueError("Request body must be a JSON object.")
        return payload

    def _send_json(self, status: int, payload: dict[str, object]) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def translate_path(self, path: str) -> str:
        request_path = urlsplit(path).path
        relative_path = Path(unquote(request_path.lstrip("/")))
        if not relative_path.parts:
            relative_path = Path("Htmls") / "Home.html"
        if relative_path.parts[0] not in ALLOWED_STATIC_ROOTS:
            return str(self.project_root / "__not_found__")

        resolved = (self.project_root / relative_path).resolve()
        if self.project_root not in resolved.parents and resolved != self.project_root:
            return str(self.project_root / "__not_found__")
        return str(resolved)

    def log_message(self, format, *args):
        print(f"{self.log_date_time_string()} {self.address_string()} {format % args}")


def create_server(
    port: int = 8765,
    directory: Path = PROJECT_ROOT,
    host: str = "0.0.0.0",
) -> ThreadingHTTPServer:
    handler = lambda *args, **kwargs: GameRequestHandler(  # noqa: E731
        *args, directory=directory, **kwargs
    )
    return ThreadingHTTPServer((host, port), handler)


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Serve MyScript2 games and player presence/chat."
    )
    parser.add_argument("--host", type=str, default=os.environ.get("PRESENCE_HOST", "0.0.0.0"), help="Bind address (default: 0.0.0.0)")
    parser.add_argument("--port", type=int, default=int(os.environ.get("PRESENCE_PORT", "8765")), help="HTTP port (default: 8765)")
    args = parser.parse_args()

    server = create_server(args.port, PROJECT_ROOT, args.host)
    host, port = server.server_address
    print(f"MyScript2 server: http://{host}:{port}/Htmls/Home.html")
    print("Press Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping MyScript2 server.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()