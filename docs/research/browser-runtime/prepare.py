"""Fetch only pinned Pyodide wheels for the isolated browser exercise."""
from pathlib import Path
import json, hashlib, urllib.request

dist = Path("node_modules/pyodide")
lock = json.loads((dist / "pyodide-lock.json").read_text(encoding="utf-8"))
version = json.loads((dist / "package.json").read_text(encoding="utf-8"))["version"]
for key in ("fonttools", "brotli"):
    pkg = lock["packages"][key]
    assert not pkg["depends"]
    path = dist / pkg["file_name"]
    if not path.exists():
        url = f"https://cdn.jsdelivr.net/pyodide/v{version}/full/{path.name}"
        with urllib.request.urlopen(url, timeout=45) as resp:
            wheel = resp.read()
        assert hashlib.sha256(wheel).hexdigest() == pkg["sha256"]
        path.write_bytes(wheel)
    assert hashlib.sha256(path.read_bytes()).hexdigest() == pkg["sha256"]
    print(path.name, path.stat().st_size)
