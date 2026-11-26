"""Zip the extension/ folder for Chrome Web Store upload. Run: python tools/package.py"""
import json
import os
import zipfile

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
SRC = os.path.join(ROOT, "extension")
version = json.load(open(os.path.join(SRC, "manifest.json"), encoding="utf8"))["version"]
os.makedirs(os.path.join(ROOT, "dist"), exist_ok=True)
out = os.path.join(ROOT, "dist", f"primestockfinder-tracker-{version}.zip")

with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for base, _, files in os.walk(SRC):
        for f in files:
            if f.startswith(".") or f.endswith((".map", ".md")):
                continue
            p = os.path.join(base, f)
            z.write(p, os.path.relpath(p, SRC).replace(os.sep, "/"))
print("wrote", out)
