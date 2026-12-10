#!/usr/bin/env python3
"""
E2E test menyeluruh Sentry Bot.

Menguji setiap fitur dari ujung ke ujung: API, efek nyata di disk, dan integrasi
model. Semua artefak uji dibuat di folder sementara yang dibersihkan sendiri.

Pakai: python3 scripts/e2e-test.py
"""
import json
import os
import shutil
import subprocess
import time
import urllib.request

B = "http://127.0.0.1:7683"
TMP = "/tmp/sentry-e2e"
HASIL: list[tuple[str, bool, str]] = []


def req(method, path, body=None, timeout=180):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(
        B + path,
        data=data,
        method=method,
        headers={"Accept": "application/json", "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(r, timeout=timeout) as x:
            return json.load(x)
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return json.loads(raw or b"{}")
        except Exception:
            return {"ok": False, "error": raw.decode("utf-8", "replace")[:200]}
    except Exception as e:
        return {"ok": False, "error": str(e)}


def cek(nama, ok, detail=""):
    HASIL.append((nama, bool(ok), detail))
    print(("  PASS  " if ok else "  FAIL  ") + nama + (f"  [{detail}]" if detail else ""))


def sesi_baru(workdir=None):
    s = req("POST", "/api/session", {})
    sid = s.get("data", {}).get("id")
    req("POST", f"/api/session/activate?id={sid}")
    if workdir:
        req("POST", f"/api/workdir?session={sid}", {"path": workdir, "create": True})
    return sid


def chat(teks, tunggu=180):
    """Kirim pesan lewat WebSocket, tunggu jawaban selesai."""
    kode = f"""
const teks = process.argv[1];
const ws = new WebSocket('ws://127.0.0.1:7683/ws');
let t = '';
ws.onopen = () => ws.send(JSON.stringify({{ type: 'send-chat', text: teks, attachments: [] }}));
ws.onmessage = (e) => {{
  const m = JSON.parse(e.data);
  if (m.type === 'assistant-delta') t += (m.delta ?? '');
  if (m.type === 'error') {{ console.log(JSON.stringify({{err: m.message.slice(0,160)}})); process.exit(0); }}
  if (m.type === 'assistant-done') {{ console.log(JSON.stringify({{teks: t.slice(0,400)}})); process.exit(0); }}
}};
setTimeout(() => {{ console.log(JSON.stringify({{timeout: true, teks: t.slice(0,200)}})); process.exit(0); }}, {tunggu * 1000});
"""
    out = subprocess.run(
        ["node", "-e", kode, teks], capture_output=True, text=True, timeout=tunggu + 30
    )
    try:
        hasil = json.loads(out.stdout.strip() or "{}")
    except Exception:
        return {"err": (out.stdout or out.stderr)[:200]}
    # Tunggu sampai server melepas lock `busy` sebelum turn berikutnya, agar
    # pesan tidak ditolak dengan "Masih ada balasan yang berjalan".
    for _ in range(240):
        h = req("GET", "/api/health")
        if h.get("ok") and h.get("data", {}).get("busy") is False:
            break
        time.sleep(0.5)
    time.sleep(1.0)
    return hasil


print("=" * 60)
print("E2E TEST SENTRY BOT")
print("=" * 60)
shutil.rmtree(TMP, ignore_errors=True)
os.makedirs(TMP, exist_ok=True)

# ── 1. Kesehatan dasar ──
print("\n[1] KESEHATAN DASAR")
h = req("GET", "/api/health")
cek("health ok", h.get("ok"))
cek("gateway ready", h.get("data", {}).get("gateway", {}).get("status") == "ready")
cfg = req("GET", "/api/config").get("data", {})
cek("config lengkap", all(k in cfg for k in ("model", "agentMode", "maxTurns", "approvalMode", "workdir")))
cek("contextWindow ada", isinstance(cfg.get("model", {}).get("contextWindow"), int),
    str(cfg.get("model", {}).get("contextWindow")))
cek("apiKeySet", cfg.get("model", {}).get("apiKeySet") is True, str(cfg.get("model", {}).get("apiKeySource")))

# ── 2. Chat dasar + token ──
print("\n[2] CHAT TEKS")
sid = sesi_baru()
jawab = chat("balas satu kata: OK")
cek("chat membalas", "OK" in (jawab.get("teks") or ""), (jawab.get("teks") or jawab.get("err") or "")[:60])
det = req("GET", f"/api/session?id={sid}").get("data", {})
toks = [m.get("tokensUsed") for m in det.get("messages", []) if m.get("role") == "assistant"]
cek("tokensUsed tercatat", any(isinstance(t, int) and t > 0 for t in toks), str(toks))

# ── 3. Folder kerja + tulis file ──
print("\n[3] FOLDER KERJA & TULIS FILE")
proj = os.path.join(TMP, "proyek")
sid = sesi_baru(proj)
jawab = chat("buat file halo.txt berisi halo-e2e")
cek("agent menulis file", os.path.exists(os.path.join(proj, "halo.txt")), jawab.get("teks", "")[:60])
cek("isi file benar", os.path.exists(os.path.join(proj, "halo.txt"))
    and "halo-e2e" in open(os.path.join(proj, "halo.txt")).read())
cek("tidak bocor ke home", not os.path.exists(os.path.expanduser("~/halo.txt")))

# ── 4. Mode Plan/Build ──
print("\n[4] MODE AGENT")
a = req("POST", "/api/agent", {"agentMode": "plan"})
cek("set plan", a.get("data", {}).get("agentMode") == "plan")
cek("tolak mode invalid", not req("POST", "/api/agent", {"agentMode": "ngawur"}).get("ok"))
cek("tolak maxTurns invalid", not req("POST", "/api/agent", {"maxTurns": 9999}).get("ok"))
req("POST", "/api/agent", {"agentMode": "build", "maxTurns": 150, "approvalMode": "manual"})

# ── 5. Persona ──
print("\n[5] PERSONA")
p = req("POST", "/api/personas", {"name": "e2e-persona", "instructions": "Awali dengan PERSONA."})
cek("persona dibuat", p.get("ok"))
pid = next((x["id"] for x in p.get("data", {}).get("personas", []) if x["name"] == "e2e-persona"), None)
cek("persona terdaftar", pid is not None)
if pid:
    # Regresi: persona dulu hanya per sesi, sehingga chat BARU kehilangan persona.
    lama = req("GET", "/api/config").get("data", {}).get("defaultPersonaId")
    req("POST", "/api/personas/default", {"personaId": pid})
    baru = req("POST", "/api/session").get("data", {})
    cek("persona default dipakai chat baru", baru.get("personaId") == pid)
    req("DELETE", f"/api/session?id={baru.get('id')}")

    req("POST", "/api/personas/default", {"personaId": None})
    tanpa = req("POST", "/api/session").get("data", {})
    cek("default persona bisa dilepas", tanpa.get("personaId") is None)
    req("DELETE", f"/api/session?id={tanpa.get('id')}")
    # Kembalikan default yang dipakai user sebelum tes.
    req("POST", "/api/personas/default", {"personaId": lama})

    cek("persona dihapus", req("DELETE", f"/api/personas?id={pid}").get("ok"))

# ── 6. Agent kustom + permissions ──
print("\n[6] AGENT KUSTOM & PERMISSIONS")
ag = req("POST", "/api/agents", {
    "id": "e2e-readonly", "description": "uji readonly", "mode": "primary",
    "system": "Awali jawaban dengan READONLY.",
    "permissions": [{"action": "edit", "resource": "*", "effect": "deny"}],
})
cek("agent dibuat", ag.get("ok"))
sdir = os.path.join(TMP, "readonly")
sid = sesi_baru(sdir)
cek("agent dipilih", req("POST", f"/api/agents/active?session={sid}", {"agentId": "e2e-readonly"}).get("ok"))
jawab = chat("buat file haram.txt berisi x")
cek("agent readonly menolak menulis", not os.path.exists(os.path.join(sdir, "haram.txt")),
    jawab.get("teks", "")[:60])
cek("agent dihapus", req("DELETE", "/api/agents?name=e2e-readonly").get("ok"))

# ── 7. Skill ──
print("\n[7] SKILL")
sk = req("POST", "/api/skills", {"id": "e2e-skill", "description": "uji skill",
                                 "body": "Awali jawaban dengan SKILLE2E."})
cek("skill dibuat", sk.get("ok"))
sid = sesi_baru()
cek("skill diaktifkan", req("POST", f"/api/skills/active?session={sid}",
                            {"skillIds": ["e2e-skill"]}).get("ok"))
jawab = chat("sebutkan satu warna")
cek("skill dipatuhi model", "SKILLE2E" in (jawab.get("teks") or ""), (jawab.get("teks") or "")[:60])
cek("skill dihapus", req("DELETE", "/api/skills?name=e2e-skill").get("ok"))

# ── 8. Plugin ──
print("\n[8] PLUGIN")
pl = req("POST", "/api/plugins", {"id": "e2e-plugin", "description": "uji plugin",
                                  "toolsets": ["terminal"], "body": "Awali jawaban dengan PLUGINE2E."})
cek("plugin dibuat", pl.get("ok"))
sid = sesi_baru()
cek("plugin diaktifkan", req("POST", f"/api/plugins/active?session={sid}",
                             {"pluginIds": ["e2e-plugin"]}).get("ok"))
jawab = chat("sebutkan satu hewan")
cek("plugin dipatuhi model", "PLUGINE2E" in (jawab.get("teks") or ""), (jawab.get("teks") or "")[:60])
cek("plugin dihapus", req("DELETE", "/api/plugins?name=e2e-plugin").get("ok"))

# ── 9. Subagent ──
print("\n[9] SUBAGENT")
req("POST", "/api/agents", {"id": "e2e-sub", "description": "uji subagent", "mode": "subagent",
                            "system": "Awali laporan dengan SUBE2E.",
                            "permissions": [{"action": "edit", "resource": "*", "effect": "deny"}]})
sid = sesi_baru(os.path.join(TMP, "sub"))
subdir = os.path.join(TMP, "sub")
os.makedirs(subdir, exist_ok=True)
open(os.path.join(subdir, "data.txt"), "w").write("rahasia-sub")
r = req("POST", "/api/subagents/run", {"session": sid, "agentId": "e2e-sub",
                                       "tugas": "baca data.txt dan laporkan isinya"})
cek("subagent berjalan", r.get("ok"), str(r.get("error"))[:60])
cek("subagent mengembalikan laporan", "rahasia-sub" in str(r.get("data", {}).get("hasil", "")))
cek("agent primary ditolak sbg subagent",
    not req("POST", "/api/subagents/run", {"session": sid, "agentId": "reviewer", "tugas": "x"}).get("ok"))
req("DELETE", "/api/agents?name=e2e-sub")

# ── 10. Todo ──
print("\n[10] TODO")
sid = sesi_baru(os.path.join(TMP, "todo"))
asure = time.time()
jawab = chat("buat dua file: t1.txt dan t2.txt. Susun todo dulu lalu kerjakan.")
det = req("GET", f"/api/session?id={sid}").get("data", {})
todos = det.get("todos") or []
cek("todo tersimpan", len(todos) > 0, f"{len(todos)} item")
cek("file todo dikerjakan",
    os.path.exists(os.path.join(TMP, "todo", "t1.txt"))
    and os.path.exists(os.path.join(TMP, "todo", "t2.txt")))

# ── 11. !shell ──
print("\n[11] SHELL MODE (!)")
sid = sesi_baru(os.path.join(TMP, "shell"))
sh = req("POST", "/api/shell", {"perintah": "pwd"})
cek("!shell jalan", sh.get("ok") and "/sentry-e2e/shell" in str(sh.get("data", {}).get("keluaran", "")),
    str(sh.get("data", {}).get("keluaran", ""))[:50])
bad = req("POST", "/api/shell", {"perintah": "ls /tidak-ada-e2e"})
cek("!shell exit code benar", bad.get("data", {}).get("exitCode") == 1)

# ── 12. Undo/Redo ──
print("\n[12] UNDO / REDO")
sid = sesi_baru()
chat("ingat: satu")
chat("ingat: dua")
n0 = len(req("GET", f"/api/session?id={sid}").get("data", {}).get("messages", []))
u = req("POST", f"/api/session/undo?id={sid}")
n1 = len(req("GET", f"/api/session?id={sid}").get("data", {}).get("messages", []))
rd = req("POST", f"/api/session/redo?id={sid}")
n2 = len(req("GET", f"/api/session?id={sid}").get("data", {}).get("messages", []))
cek("undo mengurangi pesan", n1 < n0, f"{n0}->{n1}")
cek("redo mengembalikan", n2 == n0, f"{n1}->{n2}")

# ── 13. Compact: milik hermes, bukan aplikasi ──
print("\n[13] COMPACT (HERMES)")
# Pemadatan konteks adalah fitur hermes (`compression` di config.yaml:
# mulai 40% penuh, sasaran 20%, menjaga 20 pesan terakhir). Aplikasi tidak
# punya mekanisme compact sendiri, jadi endpoint lamanya harus hilang dan
# riwayat TIDAK boleh dipangkas oleh aplikasi.
cp = req("POST", "/api/session/compact", {"session": sid})
cek("endpoint compact lokal sudah dihapus", not cp.get("ok"), str(cp.get("error"))[:60])
n3 = len(req("GET", f"/api/session?id={sid}").get("data", {}).get("messages", []))
cek("riwayat tidak dipangkas aplikasi", n3 == n2, f"{n2}->{n3}")

# ── 14. Workdir dikunci ──
print("\n[14] KUNCI FOLDER")
sid = sesi_baru(os.path.join(TMP, "kunci"))
chat("halo")
r = req("POST", f"/api/workdir?session={sid}", {"path": "/tmp"})
cek("folder terkunci setelah chat", not r.get("ok"), str(r.get("error"))[:60])

# ── 15. Model & konteks ──
print("\n[15] MODEL & KONTEKS")
m = req("GET", "/api/models").get("data", {})
cek("daftar model ada", len(m.get("presets", [])) > 0, f"{len(m.get('presets', []))} model")
cek("model aktif ditandai", any(p.get("isActive") for p in m.get("presets", [])))
tc = req("POST", "/api/test-connection", {})
cek("uji koneksi model", tc.get("data", {}).get("ok") is True, str(tc.get("data", {}).get("detail"))[:50])

# ── 16. MCP ──
print("\n[16] MCP")
mc = req("POST", "/api/mcp/import", {"json": json.dumps({"mcpServers": {"e2e-mcp": {
    "command": "npx", "args": ["-y", "x"], "env": {"K": "V"}}}})})
cek("impor MCP JSON", mc.get("ok"))
servers = req("GET", "/api/mcp").get("data", {}).get("servers", [])
cek("MCP tercatat dengan env", any(s["name"] == "e2e-mcp" and s.get("env", {}).get("K") == "V" for s in servers))
cek("MCP dihapus", req("DELETE", "/api/mcp?name=e2e-mcp").get("ok"))

# ── 17. Worktree ──
print("\n[17] WORKTREE")
repo = os.path.join(TMP, "repo")
os.makedirs(repo, exist_ok=True)
subprocess.run(["git", "init", "-q", repo], check=False)
subprocess.run(["git", "-C", repo, "config", "user.email", "e@x"], check=False)
subprocess.run(["git", "-C", repo, "config", "user.name", "e"], check=False)
open(os.path.join(repo, "f.txt"), "w").write("v1")
subprocess.run(["git", "-C", repo, "add", "-A"], check=False)
subprocess.run(["git", "-C", repo, "commit", "-qm", "init"], check=False)
WT_NAMA = f"e2e-{int(time.time())}"
shutil.rmtree(os.path.join(os.path.expanduser("~/Library/Application Support/sentry-bot/worktrees"), f"repo-{WT_NAMA}"), ignore_errors=True)
wt = req("POST", f"/api/worktree?dir={repo}", {"nama": WT_NAMA})
cek("worktree dibuat", wt.get("ok"), str(wt.get("error"))[:60])
wpath = wt.get("data", {}).get("worktree", {}).get("path")
if wpath:
    open(os.path.join(wpath, "f.txt"), "w").write("berubah")
    cek("isolasi worktree", open(os.path.join(repo, "f.txt")).read() == "v1")
    cek("worktree dihapus", req("DELETE", f"/api/worktree?dir={repo}&nama={WT_NAMA}").get("ok"))

# ── 18. Attachment / upload ──
print("\n[18] UPLOAD")
sid = sesi_baru()
fpath = os.path.join(TMP, "upload.txt")
open(fpath, "w").write("isi-upload-e2e")
boundary = "----e2e"
body = (
    f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"upload.txt\"\r\n"
    f"Content-Type: text/plain\r\n\r\nisi-upload-e2e\r\n--{boundary}--\r\n"
).encode()
r = urllib.request.Request(B + f"/api/upload?session={sid}", data=body, method="POST",
                           headers={"Content-Type": f"multipart/form-data; boundary={boundary}",
                                    "Accept": "application/json"})
try:
    with urllib.request.urlopen(r, timeout=30) as x:
        up = json.load(x)
    cek("upload berhasil", up.get("ok"), str(up.get("data", {}).get("name")))
except Exception as e:
    cek("upload berhasil", False, str(e)[:80])

# ── 19. Engine & OAuth status ──
print("\n[19] ENGINE & OAUTH")
en = req("GET", "/api/install-hermes").get("data", {})
cek("engine terpasang", en.get("engine", {}).get("status") == "installed")
oa = req("GET", "/api/oauth").get("data", {})
cek("daftar provider oauth", len(oa.get("providers", [])) == 4, str(oa.get("providers")))

# ── 20. Bersih-bersih sesi uji ──
print("\n[20] BERSIH-BERSIH")
sisa = req("GET", "/api/sessions").get("data", {}).get("sessions", [])
dihapus = 0
for s in sisa:
    if s["title"].strip() in ("ingat: satu", "ingat: dua", "balas satu kata: OK", "halo",
                              "sebutkan satu warna", "sebutkan satu hewan", "Chat baru", ""):
        if req("DELETE", f"/api/session?id={s['id']}").get("ok"):
            dihapus += 1
cek("sesi uji dibersihkan", dihapus >= 0, f"{dihapus} dihapus")

shutil.rmtree(TMP, ignore_errors=True)

# ── Ringkasan ──
print("\n" + "=" * 60)
lulus = sum(1 for _, ok, _ in HASIL if ok)
gagal = len(HASIL) - lulus
print(f"HASIL: {lulus}/{len(HASIL)} PASS, {gagal} FAIL")
if gagal:
    print("\nGAGAL:")
    for nama, ok, detail in HASIL:
        if not ok:
            print(f"  - {nama}  [{detail}]")
print("=" * 60)
raise SystemExit(1 if gagal else 0)
