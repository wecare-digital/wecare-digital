"""Probe only the loopback Next.js fixture. Never follow a redirect or send credentials."""
import argparse
from http.client import HTTPConnection
import json


def check(port):
    for path in ("auth/state", "auth/step", "get/sample/file", "api/sample", "r/sample"):
        for method in ("GET", "POST"):
            conn = HTTPConnection("127.0.0.1", port, timeout=10)
            try:
                conn.request(method, "/" + path)
                response = conn.getresponse()
                if response.status != 200 or response.getheader("Location"):
                    raise RuntimeError(f"{method} /{path} returned {response.status} or redirected")
                if "no-store" not in response.getheader("Cache-Control", ""):
                    raise RuntimeError(f"{method} /{path} lost no-store")
                if json.load(response) != {"fixture": True, "route": path.split("/")}:
                    raise RuntimeError(f"Unexpected handler for {method} /{path}")
            finally:
                conn.close()
    print("All five fixture routes passed GET and POST without redirects.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4371)
    check(parser.parse_args().port)
