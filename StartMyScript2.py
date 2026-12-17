"""Start the MyScript2 local game hub and open it in the default browser."""

import argparse
import threading
import webbrowser

from PlayerPresenceServer import PROJECT_ROOT, create_server


def main() -> None:
    parser = argparse.ArgumentParser(description="Start and open MyScript2.")
    parser.add_argument("--port", type=int, default=8765, help="Local server port (default: 8765)")
    parser.add_argument(
        "--no-browser",
        action="store_true",
        help="Start the server without opening a browser window.",
    )
    args = parser.parse_args()

    server = create_server(args.port, PROJECT_ROOT)
    host, port = server.server_address
    url = f"http://{host}:{port}/Htmls/Home.html"
    server_thread = threading.Thread(target=server.serve_forever, daemon=True)
    server_thread.start()

    print(f"MyScript2 is running at {url}")
    print("Player presence is local to this computer. Press Ctrl+C to stop.")
    if not args.no_browser:
        webbrowser.open(url)


def exec_module():
    main()
