#!/usr/bin/env python3
"""Static file server for local use: like `python3 -m http.server`, but it tells
the browser to check for changes on every load, so a reload never mixes old
cached modules with new ones.

    python3 tools/serve.py [port] [directory]
"""
import functools
import http.server
import sys


class NoCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()


port = int(sys.argv[1]) if len(sys.argv) > 1 else 8070
directory = sys.argv[2] if len(sys.argv) > 2 else "."
handler = functools.partial(NoCache, directory=directory)
print(f"Serving {directory} on http://localhost:{port}", flush=True)
http.server.ThreadingHTTPServer(("127.0.0.1", port), handler).serve_forever()
