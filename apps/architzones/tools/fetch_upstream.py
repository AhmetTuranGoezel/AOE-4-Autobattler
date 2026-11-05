"""Fetch the pinned evidence snapshot and browser dependencies; verify Git blob hashes."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import time
from urllib.parse import quote
from urllib.request import Request, urlopen
from arc_registry import ARCS

APP = Path(__file__).resolve().parents[1]
REPOSITORY = "Teralix42/ArcRaidersAssets"
COMMIT = "21d92d55cba888658b4751547029cc4947f60733"


def request(url):
    for attempt in range(4):
        try:
            with urlopen(Request(url, headers={"User-Agent": "Owl-ARC-Importer"}), timeout=120) as response:
                return response.read()
        except Exception:
            if attempt == 3:
                raise
            time.sleep(attempt + 1)


def blob_hash(data):
    return hashlib.sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--arc", choices=ARCS, action="append")
    args = parser.parse_args()
    arcs = args.arc or ARCS
    cache = APP / ".cache/upstream"
    cache.mkdir(parents=True, exist_ok=True)
    tree_file = cache / "tree.json"
    if not tree_file.exists():
        tree_file.write_bytes(request(f"https://api.github.com/repos/{REPOSITORY}/git/trees/{COMMIT}?recursive=1"))
    tree = json.loads(tree_file.read_text())
    assert not tree["truncated"]
    entries = [entry for entry in tree["tree"] if entry["type"] == "blob" and (
        entry["path"] == "README.md" or
        (entry["path"].startswith("Stats/") and not any(s in entry["path"] for s in ("/Models/", "/Renders/"))) or
        any(entry["path"] == f"Stats/ARC/Models/{arc}.blend" for arc in arcs) or
        any(entry["path"] == f"Stats/ARC/Renders/{arc}/01_Original_Materials_A.png" for arc in arcs))]

    def fetch(entry):
        path = cache / entry["path"]
        if not path.exists() or blob_hash(path.read_bytes()) != entry["sha"]:
            data = request(f"https://raw.githubusercontent.com/{REPOSITORY}/{COMMIT}/" + quote(entry["path"]))
            if blob_hash(data) != entry["sha"]:
                raise ValueError(f"Git blob mismatch: {entry['path']}")
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
        return entry

    with ThreadPoolExecutor(max_workers=12) as pool:
        for index, _ in enumerate(pool.map(fetch, entries), 1):
            if index % 100 == 0:
                print(f"Verified {index}/{len(entries)} upstream files", flush=True)
    lock = {"repository": REPOSITORY, "commit": COMMIT, "gameVersion": "2.4.0 Steam", "changelist": "1438640",
            "versionCaveat": "Upstream states some collections/models can come from different versions; individual binary versions are not stamped.",
            "files": [{"path": e["path"], "gitBlob": e["sha"], "bytes": e["size"]} for e in entries]}
    (APP / "data").mkdir(exist_ok=True)
    (APP / "data/upstream-lock.json").write_text(json.dumps(lock, indent=2) + "\n")

    vendor = APP / "vendor/three"
    dependencies = {"three.core.js": "build/three.core.js", "three.module.js": "build/three.module.js",
                    "OrbitControls.js": "examples/jsm/controls/OrbitControls.js",
                    "GLTFLoader.js": "examples/jsm/loaders/GLTFLoader.js",
                    "BufferGeometryUtils.js": "examples/jsm/utils/BufferGeometryUtils.js", "LICENSE": "LICENSE"}
    for target, source in dependencies.items():
        path = vendor / target
        if not path.exists():
            path.parent.mkdir(parents=True, exist_ok=True)
            content = request(f"https://unpkg.com/three@0.180.0/{source}")
            if target == "GLTFLoader.js":
                content = content.replace(b"../utils/BufferGeometryUtils.js", b"./BufferGeometryUtils.js")
            path.write_bytes(content)
    print(f"Pinned {len(entries)} files at {COMMIT}; Three.js 0.180.0 vendored.", flush=True)


if __name__ == "__main__":
    main()
