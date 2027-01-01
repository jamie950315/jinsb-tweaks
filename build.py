"""重新產生 packages/*.json 與 repo.json：python3 build.py"""
import hashlib, json, pathlib
root = pathlib.Path(__file__).resolve().parent
(root / "packages").mkdir(exist_ok=True)
entries = []
for d in sorted((root / "source/tweaks").iterdir()):
    p = json.loads((d / "package.json").read_text("utf-8"))
    p["script"] = (d / "tweak.js").read_text("utf-8")
    data = json.dumps(p, ensure_ascii=False, indent=1).encode("utf-8")
    name = f"packages/{p['id']}-{p['version']}.json"
    (root / name).write_bytes(data)
    entries.append({**{k: p[k] for k in ("id", "name", "version", "author", "description", "section", "app") if k in p},
                    "file": name, "sha256": hashlib.sha256(data).hexdigest()})
repo = {"name": "Jamie tweaks", "description": "擋廣告和好玩的 iOS 27 tweak", "packages": entries}
(root / "repo.json").write_text(json.dumps(repo, ensure_ascii=False, indent=1), "utf-8")
print(*[e["file"] for e in entries], sep="\n")
