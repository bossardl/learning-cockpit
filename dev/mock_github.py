"""Imitation locale de l'API « contents » de GitHub, pour tester la synchronisation
sans jeton ni réseau. Elle sert un dossier comme s'il était un dépôt.

Usage : python dev/mock_github.py <dossier-du-faux-dépôt> [port]
Dans l'application : Réglages → Advanced → API address = http://localhost:8766,
utilisateur et dépôt quelconques, jeton quelconque (non vide).

Ce n'est PAS un serveur à exposer : outil de test uniquement.
"""
import base64
import hashlib
import http.server
import json
import os
import sys
import threading
from urllib.parse import urlparse, unquote

ROOT = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.abspath("mock-repo")
PORT = int(sys.argv[2]) if len(sys.argv) > 2 else 8766
LOCK = threading.Lock()
os.makedirs(ROOT, exist_ok=True)


def blob_sha(data: bytes) -> str:
    """Même calcul que git pour un blob."""
    return hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()


class Handler(http.server.BaseHTTPRequestHandler):
    def cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, PUT, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type, Accept, X-GitHub-Api-Version")

    def reply(self, code, body=None, raw=None, ctype="application/json"):
        self.send_response(code)
        self.cors()
        self.send_header("Cache-Control", "no-store")
        data = raw if raw is not None else json.dumps(body or {}).encode()
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self.send_response(204)
        self.cors()
        self.end_headers()

    def parse(self):
        parts = urlparse(self.path).path.strip("/").split("/")
        # repos/<owner>/<repo>[/contents/<path...>]
        if len(parts) < 3 or parts[0] != "repos":
            return None, None
        if len(parts) == 3:
            return "repo", None
        if parts[3] != "contents":
            return None, None
        rel = unquote("/".join(parts[4:]))
        full = os.path.abspath(os.path.join(ROOT, rel))
        if not full.startswith(ROOT):
            return None, None
        return "file", (rel, full)

    def authorized(self):
        if not self.headers.get("Authorization", "").startswith("Bearer ") or len(self.headers["Authorization"]) < 9:
            self.reply(401, {"message": "Bad credentials"})
            return False
        return True

    def do_GET(self):
        kind, target = self.parse()
        if not kind:
            return self.reply(404, {"message": "Not Found"})
        if not self.authorized():
            return
        if kind == "repo":
            return self.reply(200, {"private": True, "permissions": {"push": True}, "default_branch": "main"})
        rel, full = target
        if not os.path.isfile(full):
            return self.reply(404, {"message": "Not Found"})
        with open(full, "rb") as f:
            data = f.read()
        if "raw" in self.headers.get("Accept", ""):
            return self.reply(200, raw=data, ctype="application/octet-stream")
        self.reply(200, {
            "type": "file", "path": rel, "size": len(data), "sha": blob_sha(data),
            "encoding": "base64", "content": base64.encodebytes(data).decode(),
        })

    def do_PUT(self):
        kind, target = self.parse()
        if kind != "file":
            return self.reply(404, {"message": "Not Found"})
        if not self.authorized():
            return
        rel, full = target
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
        with LOCK:
            exists = os.path.isfile(full)
            if exists:
                with open(full, "rb") as f:
                    current = blob_sha(f.read())
                if "sha" not in body:
                    return self.reply(422, {"message": "Invalid request. \"sha\" wasn't supplied."})
                if body["sha"] != current:
                    return self.reply(409, {"message": f"{rel} does not match {body['sha']}"})
            data = base64.b64decode(body.get("content", ""))
            os.makedirs(os.path.dirname(full), exist_ok=True)
            with open(full, "wb") as f:
                f.write(data)
        sys.stderr.write(f"[mock] PUT {rel} ({len(data)} bytes) — {body.get('message', '')}\n")
        self.reply(201 if not exists else 200, {"content": {"path": rel, "sha": blob_sha(data)}})

    def log_message(self, fmt, *args):
        if "PUT" not in fmt % args:
            sys.stderr.write("[mock] " + fmt % args + "\n")


if __name__ == "__main__":
    print(f"Mock GitHub API on http://localhost:{PORT}, repository folder: {ROOT}", flush=True)
    http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
