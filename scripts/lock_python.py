"""Produce the Linux CPython 3.12 amd64 lock from pip-downloaded wheels."""
import hashlib
from email.parser import Parser
from pathlib import Path
import sys
import zipfile

wheel_dir = Path(sys.argv[1] if len(sys.argv) > 1 else "outputs/security/wheels")
items = {}
for file in sorted(wheel_dir.glob("*.whl")):
    with zipfile.ZipFile(file) as archive:
        metadata = [p for p in archive.namelist() if p.endswith(".dist-info/METADATA")]
        if len(metadata) != 1:
            raise RuntimeError("Wheel metadata missing")
        message = Parser().parsestr(archive.read(metadata[0]).decode("utf-8"))
    name = message["Name"].lower().replace("_", "-")
    version = message["Version"]
    if name in items and items[name][0] != version:
        raise RuntimeError("Multiple versions: " + name)
    digest = hashlib.sha256(file.read_bytes()).hexdigest()
    items[name] = (version, digest)
if not {"numpy", "pandas", "quantdash", "requests", "httpx", "openpyxl"}.issubset(items):
    raise RuntimeError("Missing required wheels")
text = "# Generated from PyPI wheels for CPython 3.12 / Linux amd64 (manylinux >= 2.28).\n"
text += "# Rebuild using scripts/lock_python.py; do not edit hashes manually.\n"
text += "\n".join(name + "==" + version + " --hash=sha256:" + digest
                  for name, (version, digest) in sorted(items.items())) + "\n"
Path("python_sandbox/requirements.lock").write_text(text, encoding="utf-8")
print("Locked", len(items), "Python packages with SHA-256 hashes")
