from pathlib import Path
import gzip
py = Path("node_modules/pyodide")
assets=[py/name for name in ["python_stdlib.zip","pyodide.js","pyodide.asm.mjs","pyodide.asm.wasm","pyodide-lock.json"]]
assets.extend(py.glob("*.whl"))
assets.append(Path("node_modules/canvaskit-wasm/bin/canvaskit.wasm"))
assets.extend([Path(p) for p in (".generated/bundle.js","fonts.py","worker.js")])
data=[p.read_bytes() for p in assets]
print("Raw bytes",sum(map(len,data)), "gzip estimate",sum(len(gzip.compress(d,compresslevel=6)) for d in data))
