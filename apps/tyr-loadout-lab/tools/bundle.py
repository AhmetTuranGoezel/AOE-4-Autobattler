"""Build the deployable single file, also used by the portable HTML export."""
import argparse
import json
from pathlib import Path

APP = Path(__file__).resolve().parents[1]


def bundle(data, output):
    template = (APP/"template.html").read_text(encoding="utf8")
    css = "\n".join((APP/file).read_text(encoding="utf-8-sig") for file in ("base.css","planner.css"))
    blocks = []
    for key, path in (("catalog",data/"catalog.json"),("publication",data/"status.json"),
                      ("legacy",APP/"data/legacy-40062.json"),("pictures",data/"pictures.json")):
        payload = json.dumps(json.loads(path.read_text("utf8")), ensure_ascii=False, separators=(",",":")).replace("<",r"\u003c")
        blocks.append(f'<script id="{key}" type="application/json">{payload}</script>')
    blocks.append('<script id="saved" type="application/json">{}</script>')
    blocks.append('<script id="notices" type="text/plain">'+(APP/"data/notices.txt").read_text("utf8")+'</script>')
    for file in ("engine.js","storage.js","advanced.js","tech-tree.js","match.js","components.js","compare.js","game-code.js","planner.js"):
        blocks.append("<script>\n"+(APP/file).read_text(encoding="utf-8-sig")+"\n</script>")
    output.write_text(template.replace("__CSS__",css).replace("__BLOCKS__","\n".join(blocks)),encoding="utf8",newline="\n")


if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--data",type=Path,default=APP/"data")
    parser.add_argument("--output",type=Path,default=APP/"index.html")
    args=parser.parse_args()
    bundle(args.data,args.output)

