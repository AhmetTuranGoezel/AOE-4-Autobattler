"""Run the rigid-part exporter for the catalog in one Blender process."""
import argparse
import json
from pathlib import Path
import runpy
import sys
import traceback

TOOLS = Path(__file__).resolve().parent
sys.path.insert(0, str(TOOLS))
from arc_registry import ARCS

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--remaining", action="store_true", help="Only export models not already present")
parser.add_argument("--arc", choices=ARCS, action="append")
args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
results = []
for arc in args.arc or ARCS:
    output = TOOLS.parent / f"assets/models/{arc.lower()}.mapping.json"
    if args.remaining and output.exists():
        continue
    print(f"EXPORT START: {arc}", flush=True)
    try:
        sys.argv = [str(TOOLS / "export_model.py"), "--", arc]
        runpy.run_path(str(TOOLS / "export_model.py"), run_name="__main__")
        results.append({"arc": arc, "status": "exported"})
    except Exception as error:
        traceback.print_exc()
        results.append({"arc": arc, "status": "failed", "error": str(error)})
    print(f"EXPORT RESULT: {json.dumps(results[-1])}", flush=True)
log = TOOLS.parent / ".cache/export/catalog-results.json"
log.parent.mkdir(parents=True, exist_ok=True)
log.write_text(json.dumps(results, indent=2) + "\n")
if any(result["status"] == "failed" for result in results):
    raise RuntimeError("Some model exports failed; see .cache/export/catalog-results.json")
