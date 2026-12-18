import json, os, urllib.request, urllib.parse
U, K = os.environ["SUPABASE_URL"].rstrip("/"), os.environ["SUPABASE_SERVICE_KEY"]
def get(p):
    return json.loads(urllib.request.urlopen(urllib.request.Request(U + p, headers={"apikey": K, "Authorization": "Bearer " + K, "Accept": "application/openapi+json" if p == "/rest/v1/" else "application/json"}), timeout=60).read())
api = get("/rest/v1/")
for t, d in (api.get("definitions") or {}).items():
    for c in (d.get("properties") or {}):
        if any(w in c.lower() for w in ("fornecedor", "favorecido", "credor", "supplier")):
            try:
                l = get("/rest/v1/%s?select=%s&%s=ilike.*segur*&limit=20" % (t, c, c))
                print("DIAG", t, c, sorted({str(x[c]) for x in l})[:10])
            except Exception as e: print("DIAG", t, c, "erro", str(e)[:80])
