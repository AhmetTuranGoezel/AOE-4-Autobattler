"""Stage and verify the entire static release before replacing published files."""
import argparse
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from bundle import bundle
from update import APP, DATA, read, update, write


def refresh(upstream):
    last = read(DATA/"status.json")
    with tempfile.TemporaryDirectory() as temp:
        stage = Path(temp)
        try:
            update(upstream, stage)
            subprocess.run(["node",str(APP/"tools/regression.cjs"),str(stage/"catalog.json")],check=True)
            bundle(stage,stage/"index.html")
        except Exception as err:
            warning = "Game-data update failed. Using CL "+str(last["cl"])+". "+str(err)[:700]
            write(DATA/"status.json",dict(last,warning=warning))
            bundle(DATA,APP/"index.html")
            print(warning,file=sys.stderr)
            return 1
        for name in ("catalog.json","status.json","pictures.json"):
            shutil.copyfile(stage/name,DATA/name)
        shutil.copyfile(stage/"index.html",APP/"index.html")
        status = read(DATA/"status.json")
        report = [f"Validated CL {status['cl']} at {status['revision']}."]
        if status["revision"] != last["revision"]:
            for kind, changes in status["changes"].items():
                for action, ids in changes.items():
                    if ids:
                        report.append(f"{kind} {action}: "+", ".join(ids))
        print("\n".join(report))
        if os.environ.get("GITHUB_STEP_SUMMARY"):
            with open(os.environ["GITHUB_STEP_SUMMARY"],"a",encoding="utf8") as stream:
                stream.write("\n\n".join(report)+"\n")
        return 0


if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("upstream",type=Path)
    sys.exit(refresh(parser.parse_args().upstream))

