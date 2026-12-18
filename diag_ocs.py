import json, os, urllib.request, re
U, K = os.environ["SUPABASE_URL"].rstrip("/"), os.environ["SUPABASE_SERVICE_KEY"]
def get(p, raw=False):
    r = urllib.request.urlopen(urllib.request.Request(U + p, headers={"apikey": K, "Authorization": "Bearer " + K}), timeout=60).read()
    return r if raw else json.loads(r)
cols = "oc_id,numero,fornecedor,acao,criada_em,aprovacao_mc,resposta,respondido_em,robo_situacao,robo_msg,visto_em,cancelada"
try: l = get("/rest/v1/oc_conferencia?select=*&numero=eq.10090")
except Exception as e: l = str(e)
print("DIAG 10090:", json.dumps(l, ensure_ascii=False)[:1500])
l = get("/rest/v1/oc_conferencia?select=numero,fornecedor,acao,resposta,robo_situacao,criada_em&order=numero.desc&limit=5000")
fs = {}
for x in l: fs.setdefault((x["fornecedor"], x["acao"]), []).append(x["numero"])
for k, v in fs.items(): print("DIAG forn:", k, len(v), "ex:", v[:8])
try:
    s = get("/rest/v1/oc_solicitacao?select=*&limit=3")
    print("DIAG sol cols:", list(s[0].keys()) if s else s)
except Exception as e: print("DIAG sol erro", e)
try:
    b = get("/storage/v1/object/analise/robos/escritorio.json", raw=True).decode("utf-8", "replace")
    for m in re.finditer(r".{0,220}(10090|IDEIA|Ideia|SEGURAR|Segurar|antigas da Serralheria|histórico de OCs).{0,260}", b): print("DIAG log:", m.group(0).replace("\\n", " | ")[:480])
except Exception as e: print("DIAG esc erro", e)
