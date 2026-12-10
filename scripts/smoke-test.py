#!/usr/bin/env python3
"""Smoke test API Sentry Bot (jalankan saat server hidup).

Uji tanpa merusak data: hanya membuat/menghapus sesi uji, persona uji, dan
server MCP uji. TIDAK mengubah provider/model sehingga kunci tetap aman.

Pakai: python3 scripts/smoke-test.py
"""
import json, urllib.request, time, os
B="http://127.0.0.1:7683"
R=[]
def req(m,p,b=None):
    d=json.dumps(b).encode() if b is not None else None
    r=urllib.request.Request(B+p,data=d,method=m,headers={"Accept":"application/json","Content-Type":"application/json"})
    try:
        with urllib.request.urlopen(r,timeout=120) as x: return json.load(x)
    except urllib.error.HTTPError as e:
        try: return json.loads(e.read() or b"{}")
        except: return {"ok":False,"error":"bukan json"}
    except Exception as e: return {"ok":False,"error":str(e)}
def cek(n,ok,info=""): R.append((n,bool(ok),info))

# 1 CONFIG
c=req("GET","/api/config")
cek("GET config", c.get("ok"))
cek("config punya agentMode/maxTurns/approvalMode",
    all(k in c.get("data",{}) for k in ("agentMode","maxTurns","approvalMode")))
cek("config punya apiKeySource", "apiKeySource" in c.get("data",{}).get("model",{}))

# 2 AGENT SETTINGS
a=req("POST","/api/agent",{"agentMode":"plan","maxTurns":40,"approvalMode":"smart"})
cek("set agent plan/40/smart", a.get("ok") and a["data"]["agentMode"]=="plan" and a["data"]["maxTurns"]==40)
bad=req("POST","/api/agent",{"maxTurns":9999}); cek("tolak maxTurns di luar batas", not bad.get("ok"))
bad2=req("POST","/api/agent",{"agentMode":"ngawur"}); cek("tolak mode agent tidak dikenal", not bad2.get("ok"))
cek("kembalikan ke build", req("POST","/api/agent",{"agentMode":"build","approvalMode":"manual","maxTurns":50}).get("ok"))

# 3 SESSIONS
s=req("POST","/api/session"); sid=s["data"]["id"]; cek("buat sesi", bool(sid))
cek("detail sesi", req("GET",f"/api/session?id={sid}").get("ok"))

# 4 WORKDIR
w=req("POST",f"/api/workdir?session={sid}",{"path":"/tmp"})
cek("set workdir", w.get("ok") and w["data"]["workdir"]=="/tmp")
cek("tolak workdir invalid", not req("POST",f"/api/workdir?session={sid}",{"path":"/tidak/ada"}).get("ok"))
lst=req("GET","/api/sessions")["data"]["sessions"]
cek("workdir tampil di daftar sesi", any(x.get("workdir")=="/tmp" for x in lst))

# 5 SKILL (milik hermes)
# Skills dikelola hermes, bukan disimpan aplikasi. Yang diuji: endpoint
# pembacanya mengembalikan daftar dari hermes.
sk = req("GET", "/api/hermes/skills")
cek("daftar skill dari hermes", sk.get("ok"))
cek("skill terbaca", isinstance(sk.get("data", {}).get("skills"), list))
cek("persona lokal sudah dihapus", not req("GET", "/api/personas").get("ok"))

# 6 MCP
m=req("POST","/api/mcp",{"name":"uji-suite-mcp","transport":"stdio","command":"npx","args":["-y","x"],"trust":"untrusted"})
cek("tambah MCP", m.get("ok"))
cek("hapus MCP", req("DELETE","/api/mcp?name=uji-suite-mcp").get("ok"))

# 7 ENGINE (cache)
t0=time.time(); req("GET","/api/install-hermes"); d1=time.time()-t0
t0=time.time(); req("GET","/api/install-hermes"); d2=time.time()-t0
cek(f"cache engine (call2={d2:.2f}s < 0.6)", d2<0.6)

# 8 DELETE SESSION (file hilang)
cek("hapus sesi", req("DELETE",f"/api/session?id={sid}")["data"]["removed"] is True)
cek("file sesi hilang", not os.path.exists(os.path.expanduser(f"~/Library/Application Support/sentry-bot/sessions/{sid}.json")))

# 9 API KEY status
k=req("GET","/api/api-key")
cek("status key + sumber", k.get("ok") and "source" in k["data"])

for n,o,i in R: print(("  PASS  " if o else "  FAIL  ")+n+(" "+i if i else ""))
print(f"\npass={sum(1 for _,o,_ in R if o)} fail={sum(1 for _,o,_ in R if not o)}")
