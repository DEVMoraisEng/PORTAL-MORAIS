import json, os, urllib.request
U, K = os.environ["SUPABASE_URL"].rstrip("/"), os.environ["SUPABASE_SERVICE_KEY"]
def get(p, oa=False):
    return json.loads(urllib.request.urlopen(urllib.request.Request(U + p, headers={"apikey": K, "Authorization": "Bearer " + K, "Accept": "application/openapi+json" if oa else "application/json"}), timeout=60).read())
api = get("/rest/v1/", True)
for t, d in (api.get("definitions") or {}).items():
    for c, p in (d.get("properties") or {}).items():
        if p.get("type") != "string" or p.get("format") not in ("text", "character varying", None): continue
        if not any(w in c.lower() for w in ("nome", "pessoa", "razao", "descr", "hist", "fant", "beneficiario", "empresa")): continue
        try:
            l = get("/rest/v1/%s?select=%s&%s=ilike.*segurar*&limit=10" % (t, c, c))
            if l: print("DIAG", t, c, sorted({str(x[c])[:90] for x in l})[:6])
        except Exception as e: pass
print("DIAG fim")
