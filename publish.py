import base64, json, os, subprocess, urllib.request, urllib.error
out = subprocess.run(["/.sprite/bin/sprite-env", "connectors", "find", "github"], capture_output=True, text=True, timeout=30)
base = json.loads(out.stdout)["connector"]["gateway_base_url"].rstrip("/")
def call(method, path, payload=None):
    req = urllib.request.Request(base + path, method=method,
        data=json.dumps(payload).encode() if payload is not None else None,
        headers={"Accept": "application/vnd.github+json", "Content-Type": "application/json", "User-Agent": "prism-arena-3d-publisher"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.status, json.loads(r.read().decode() or "{}")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read().decode() or "{}")
owner, repo = "kavirostudio-create", "prism-arena-3d"
st, r = call("POST", "/user/repos", {"name": repo,
    "description": "Prism Arena 3D — race an AI rival in 3D: bend light through RGB gems to light the crystal. Meshy AI assets (CC BY 4.0), Three.js.",
    "homepage": "https://kavirostudio-create.github.io/prism-arena-3d/", "private": False, "auto_init": False})
print("create:", st, r.get("full_name") or r.get("message"))
files = ["index.html", "arena.js", "README.md", "tests/test_arena.js",
         "assets/crystal.glb", "assets/prism.glb", "assets/island.glb", "assets/gem.glb"]
for rel in files:
    content = base64.b64encode(open(os.path.join("/tmp/prism-arena-3d", rel), "rb").read()).decode()
    st, ex = call("GET", f"/repos/{owner}/{repo}/contents/{rel}")
    payload = {"message": f"Add {rel}" if st != 200 else f"Update {rel}", "content": content}
    if st == 200 and isinstance(ex, dict) and ex.get("sha"):
        payload["sha"] = ex["sha"]
    st, resp = call("PUT", f"/repos/{owner}/{repo}/contents/{rel}", payload)
    print(rel, st, resp.get("message", ""))
    if st not in (200, 201):
        raise SystemExit(1)
st, resp = call("POST", f"/repos/{owner}/{repo}/pages", {"source": {"branch": "main", "path": "/"}})
print("pages:", st, resp.get("html_url") or resp.get("message"))
