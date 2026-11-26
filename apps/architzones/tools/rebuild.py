"""Reproduce the ARC data/model build and focused checks from pinned inputs."""
import argparse
from pathlib import Path
import shutil
import subprocess
import sys
from arc_registry import ARCS

APP = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline", action="store_true", help="Use already verified .cache/upstream inputs")
    parser.add_argument("--blender", default=shutil.which("blender") or r"C:\Program Files\Blender Foundation\Blender 5.2\blender.exe")
    parser.add_argument("--browser", action="store_true", help="Also run Playwright checks and recreate screenshots")
    args = parser.parse_args()
    if not Path(args.blender).is_file():
        parser.error("Blender 5.2+ is required; pass --blender with its executable path")
    if not args.offline:
        subprocess.run([sys.executable, str(APP / "tools/fetch_upstream.py")], check=True)
    subprocess.run([args.blender, "--background", "--factory-startup", "--python-exit-code", "1",
                    "--python", str(APP / "tools/audit_models.py")], check=True)
    subprocess.run([args.blender, "--background", "--factory-startup", "--python-exit-code", "1",
                    "--python", str(APP / "tools/export_catalog.py")], check=True)
    subprocess.run([sys.executable, str(APP / "tools/build_data.py")], check=True)
    subprocess.run([args.blender, "--background", "--factory-startup", "--python-exit-code", "1",
                    "--python", str(APP / "tools/audit_spatial.py")], check=True)
    subprocess.run([sys.executable, str(APP / "tools/test_import.py")], check=True)
    subprocess.run(["node", "--test", str(APP / "tools/combat.test.mjs"), str(APP / "tools/shot-tooltip.test.mjs"), str(APP / "tools/damage-guide.test.mjs"), str(APP / "tools/part-card.test.mjs"), str(APP / "tools/spatial-combat.test.mjs")], check=True)
    if args.browser:
        subprocess.run([sys.executable, str(APP / "tools/browser_check.py")], check=True)


if __name__ == "__main__":
    main()
