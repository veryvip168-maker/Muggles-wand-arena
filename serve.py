#!/usr/bin/env python3
"""Magic Defense MVP 本地靜態伺服器（零依賴）。

重點：所有回應加上 no-store 快取標頭。
Python 內建 `http.server` 不帶 Cache-Control，瀏覽器會依 Last-Modified 做啟發式快取；
開發期間 JS 模組檔案更新後，瀏覽器可能混用舊快取模組導致 ES Module 載入失敗、畫面空白。
本伺服器強制每次重新取得最新檔案，避免此問題。
"""
import http.server
import os
import socketserver
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
os.chdir(ROOT)
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8080


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    # HTTP/1.1 keep-alive：瀏覽器同時載入數十個 ES Module 時可重用連線，避免大量短連線造成連線被拒
    protocol_version = "HTTP/1.1"
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript; charset=utf-8",
        ".mjs": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".html": "text/html; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".svg": "image/svg+xml",
        ".wav": "audio/wav",
        ".png": "image/png",
    }

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def log_message(self, fmt, *args):
        # 即時輸出請求紀錄，方便確認瀏覽器是否真的有連到伺服器
        print("[Magic Defense] %s - %s" % (self.address_string(), fmt % args), flush=True)


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True
    # Python 預設 backlog 只有 5；瀏覽器一次併發載入多個模組時容易超出而被拒連線
    request_queue_size = 128

    def handle_error(self, request, client_address):
        # 瀏覽器重新整理／關閉分頁時可能主動中斷連線（WinError 10053/10054），不需印出堆疊
        exc = sys.exc_info()[1]
        if isinstance(exc, (ConnectionAbortedError, ConnectionResetError, BrokenPipeError)):
            return
        super().handle_error(request, client_address)


if __name__ == "__main__":
    with Server(("", PORT), NoCacheHandler) as httpd:
        print(f"[Magic Defense] Serving {ROOT}", flush=True)
        print(f"[Magic Defense] http://127.0.0.1:{PORT}/  (Cache-Control: no-store)", flush=True)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass
