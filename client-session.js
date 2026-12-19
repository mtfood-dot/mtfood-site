/* Session client : jeton signé renvoyé par le serveur (connexion, inscription, Google).
   Le jeton est joint automatiquement aux appels ; un jeton renouvelé remplace l'ancien ;
   une session expirée ou refusée ramène le client à la connexion. */
(function () {
  var KEY = "mtd_client_session";
  function get() { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { return null; } }
  function set(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {} }
  function clear() { try { localStorage.removeItem(KEY); } catch (e) {} }
  function withToken(params) {
    var s = get();
    if (!s || !s.token || !params || params.token) return params;
    var p = {}; for (var k in params) p[k] = params[k];
    p.token = s.token;
    return p;
  }
  function expired(res) { return !!res && res.success === false && (res.code === "auth" || res.code === "auth_required"); }
  function handle(res) {
    if (!res || typeof res !== "object") return res;
    var s = get();
    if (res.success && res.token && s && s.clientId) { s.token = res.token; set(s); }
    if (expired(res) && s && s.clientId) {
      clear();
      try {
        var next = encodeURIComponent((location.pathname.split("/").pop() || "menu.html") + location.search);
        if (!/connexion\.html/.test(location.pathname)) location.href = "connexion.html?next=" + next;
      } catch (e) {}
    }
    return res;
  }
  window.MTSession = { get: get, set: set, clear: clear, withToken: withToken, handle: handle, expired: expired };
})();
