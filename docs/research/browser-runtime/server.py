"""Local synthetic services only. The app is static. The second port is a separate mock endpoint."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit
import collections, json, mimetypes, time

site, model = 43183, 43184
origin = f"http://127.0.0.1:{site}"
counts = collections.Counter()
static = {"index.html", "runner.js", "worker.js", "fonts.py", "other.html", "tab.html",
          ".generated/bundle.js", ".generated/font/demo.html", ".generated/font/style.css"}
static.update(".generated/font/fonts/test." + ext for ext in ("ttf","otf","woff","woff2"))
for folder, names in (("node_modules/pyodide", ("pyodide.js","pyodide.asm.mjs","pyodide.asm.wasm","pyodide-lock.json","python_stdlib.zip")),
                      ("node_modules/canvaskit-wasm/bin", ("canvaskit.js","canvaskit.wasm"))):
    static.update(folder + "/" + name for name in names)
static.update(str(p.as_posix()) for p in Path("node_modules/pyodide").glob("*.whl"))
types = {".mjs":"application/javascript", ".js":"application/javascript", ".wasm":"application/wasm", ".py":"text/plain"}
modes = {"text","tool","image","both","reject","noheader","redirect","late","badauth","unexpected"}

class Test(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    @property
    def mode(self):
        route=urlsplit(self.path).path
        return next((k for k in modes if route==f"/{k}/v1/chat/completions"),None)
    def reply(self, status, data=b'', typ="application/json",cors=False,redirect=False):
        self.send_response(status)
        if cors:
            self.send_header("Access-Control-Allow-Origin",origin)
            self.send_header("Access-Control-Allow-Methods","POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers","Authorization, Content-Type")
            self.send_header("Access-Control-Max-Age","0")
        if redirect:
            self.send_header("Location","/unexpected/v1/chat/completions")
        self.send_header("Content-Type",typ)
        self.send_header("Content-Length",str(len(data)))
        self.send_header("Referrer-Policy","no-referrer")
        self.send_header("X-Content-Type-Options","nosniff")
        self.end_headers()
        try: self.wfile.write(data)
        except (BrokenPipeError,ConnectionResetError,ConnectionAbortedError): pass
    def do_GET(self):
        if self.server.server_port!=site: return self.reply(404)
        name=urlsplit(self.path).path[1:] or "index.html"
        if name=="counts": return self.reply(200,json.dumps(dict(counts)).encode())
        if name not in static:return self.reply(404)
        p=Path(name)
        return self.reply(200,p.read_bytes(),types.get(p.suffix,mimetypes.guess_type(name)[0] or "application/octet-stream"))
    def allowed(self):
        return self.server.server_port==model and self.headers.get("Origin")==origin and self.mode
    def do_OPTIONS(self):
        if not self.allowed():return self.reply(403)
        counts["OPTIONS "+self.mode]+=1
        if self.mode=="reject":return self.reply(403)
        self.reply(204,cors=True)
    def do_POST(self):
        if not self.allowed():return self.reply(403)
        k=self.mode
        counts["POST "+k]+=1
        if self.headers.get("Authorization")!="Bearer synthetic-only" or k=="badauth":
            return self.reply(401,b'{"error":"sample"}',cors=True)
        if k=="redirect":return self.reply(307,cors=True,redirect=True)
        if k=="late":time.sleep(0.6)
        n=int(self.headers.get("Content-Length","0"))
        if not 0<n<50000:return self.reply(413)
        data=self.rfile.read(n)
        request=json.loads(data)
        messages=request["messages"]
        if b"synthetic-only" in data or self.headers.get("Cookie") or not messages:
            return self.reply(400,cors=True)
        def has_image(m):
            return m["role"]=="user" and isinstance(m.get("content"),list) and any(
                t["type"]=="image_url" and t["image_url"]["url"].startswith("data:image/png;base64,") for t in m["content"])
        tools=request.get("tools")
        msg={"role":"assistant","content":"sample accepted"}
        if k in ("tool","both"):
            if not tools:return self.reply(400,cors=True)
            if len(messages)==1:
                msg={"role":"assistant","content":None,"tool_calls":[{"id":"test-1","type":"function",
                     "function":{"name":"read_icon","arguments":json.dumps({"id":"sample-A"})}}]}
            elif not (messages[1].get("tool_calls") and messages[2].get("role")=="tool" and
                      messages[2].get("tool_call_id")=="test-1" and isinstance(messages[2]["content"],str) and
                      "<svg" in messages[2]["content"] and (k!="both" or has_image(messages[-1]))):
                return self.reply(422,cors=True)
        if k=="image" and not has_image(messages[0]):return self.reply(422,cors=True)
        ans={"choices":[{"index":0,"message":msg,"finish_reason":"tool_calls" if "tool_calls" in msg else "stop"}]}
        self.reply(200,json.dumps(ans).encode(),cors=k!="noheader")

if __name__=="__main__":
    mock=ThreadingHTTPServer(("127.0.0.1",model),Test)
    ui=ThreadingHTTPServer(("127.0.0.1",site),Test)
    Thread(target=mock.serve_forever,daemon=True).start()
    print(origin,flush=True)
    ui.serve_forever()
