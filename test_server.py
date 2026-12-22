"""Checks of server.py without any calls to the game or GitHub:  python3 -m unittest"""
import http.client
import os
import socket
import threading
import time
import unittest

os.environ["TRUST_PROXY"] = "1"
import server  # noqa: E402

API = "/api/ei/bot_first_contact"
FORM = {"Content-Type": "application/x-www-form-urlencoded"}


class ServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server.Handler.log_message = lambda *a: None
        server.Handler._forward = lambda self, endpoint, body: (200, b"answer")
        for f in server.REMOTE_FILES.values():
            f._fetch = lambda: None
        cls.srv = server.Server(("127.0.0.1", 0), server.Handler)
        cls.port = cls.srv.server_address[1]
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()
        cls.srv.server_close()

    def setUp(self):
        server.LIMITER.__init__()

    def ask(self, method, path, body=None, headers=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        try:
            c.request(method, path, body, headers or {})
            r = c.getresponse()
            return r.status, r.read(), r.headers
        finally:
            c.close()

    def test_pages(self):
        for path in server.STATIC:
            status, body, h = self.ask("GET", path)
            self.assertEqual((status, bool(body)), (200, True), path)
            self.assertNotIn("jsdelivr", h["Content-Security-Policy"])
            self.assertEqual(h["X-Content-Type-Options"], "nosniff")
        self.assertEqual(self.ask("GET", "/materials/data/materials.json")[0], 200)  # the bundled copy
        self.assertEqual(self.ask("GET", "/contracts")[2]["Location"], "/contracts/")
        self.assertEqual(self.ask("HEAD", "/")[:2], (200, b""))

    def test_caching(self):
        _, _, h = self.ask("GET", "/")
        self.assertEqual(self.ask("GET", "/", headers={"If-None-Match": h["ETag"]})[0], 304)
        self.assertEqual(self.ask("GET", "/", headers={"Accept-Encoding": "gzip"})[2]["Content-Encoding"], "gzip")

    def test_no_other_files(self):
        for path in ("/server.py", "/../server.py", "/contracts/../server.py", "/%2e%2e/etc/passwd", "//etc/passwd", "/.git/config", "/shared/", "/README.md", "/data/x"):
            self.assertEqual(self.ask("GET", path)[0], 404, path)

    def test_api(self):
        self.assertEqual(self.ask("POST", API, "data=QUJD%3D", FORM)[:2], (200, b"answer"))
        for body in ("", "x=1", "data=", "data=<script>", "data=a&more=b"):
            self.assertEqual(self.ask("POST", API, body, FORM)[0], 400, body)
        self.assertEqual(self.ask("POST", API, "data=" + "A" * 9000, FORM)[0], 413)
        self.assertEqual(self.ask("POST", "/api/ei/save_backup", "data=A", FORM)[0], 404)
        self.assertEqual(self.ask("POST", "/api@evil.example/ei/bot_first_contact", "data=A", FORM)[0], 404)
        self.assertEqual(self.ask("POST", API, "data=A", {**FORM, "Sec-Fetch-Site": "cross-site"})[0], 403)
        self.assertEqual(self.ask("PUT", "/", "x")[0], 501)

    def test_rate_limit(self):
        def call(forwarded):
            return self.ask("POST", API, "data=A", {**FORM, "X-Forwarded-For": forwarded})[0]
        codes = [call(f"10.9.9.{i}, 203.0.113.5") for i in range(server.RATE_PER_CLIENT + 1)]  # faking the first address doesn't help
        self.assertEqual((codes[-2], codes[-1]), (200, 429))
        self.assertEqual(call("203.0.113.6"), 200)
        codes = [call(f"2001:db8::{i:x}") for i in range(server.RATE_PER_CLIENT + 1)]
        self.assertEqual(codes[-1], 429)

    def test_idle_connections_do_not_block(self):
        idle = [socket.create_connection(("127.0.0.1", self.port)) for _ in range(server.MAX_CONNECTIONS + 50)]
        try:
            time.sleep(0.5)
            for _ in range(20):
                self.assertEqual(self.ask("GET", "/")[0], 200)
        finally:
            for s in idle:
                s.close()

    def test_read_deadline(self):
        old, server.READ_DEADLINE = server.READ_DEADLINE, 1
        try:
            s = socket.create_connection(("127.0.0.1", self.port), 5)
            start = time.monotonic()
            with self.assertRaises(OSError):
                while time.monotonic() - start < 5:  # one byte at a time never finishes
                    s.sendall(b"G")
                    time.sleep(0.2)
            self.assertLess(time.monotonic() - start, 4)
            s.close()
        finally:
            server.READ_DEADLINE = old
        time.sleep(0.2)
        self.assertEqual(self.srv.open, {})


if __name__ == "__main__":
    unittest.main()
