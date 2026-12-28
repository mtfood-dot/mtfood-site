/* Saisie du code e-mail demandé à la connexion Google (réponse « verify_required »).
   Le serveur envoie le code ; cette fenêtre le fait saisir (action clientVerifyEmail). */
(function () {
  var TXT = {
    fr: { title: "Code de vérification", sent: "Un code à 6 chiffres a été envoyé à {e}. Regarde aussi dans les indésirables.",
          consent: "J'accepte que mon mot de passe actuel soit suspendu. Je me connecterai avec Google (ou « Mot de passe oublié »).",
          ok: "Valider", cancel: "Annuler", bad: "Saisis les 6 chiffres.", needConsent: "Coche la case pour continuer.", net: "Problème de connexion, réessaie." },
    ar: { title: "رمز التحقق", sent: "أرسلنا رمزا من 6 أرقام إلى {e}. تحقق أيضا من البريد غير المرغوب.",
          consent: "أوافق على تعليق كلمة المرور الحالية، وسأدخل عبر Google (أو « نسيت كلمة المرور »).",
          ok: "تأكيد", cancel: "إلغاء", bad: "أدخل الأرقام الستة.", needConsent: "ضع علامة في الخانة للمتابعة.", net: "مشكلة في الاتصال، أعد المحاولة." }
  };
  function key(email) { return "mtv_" + String(email || "").toLowerCase(); }
  function el(tag, css, text) { var n = document.createElement(tag); n.style.cssText = css || ""; if (text) n.textContent = text; return n; }

  /* Résout true si l'e-mail est vérifié, false si annulé, null s'il n'y a pas de code à saisir. */
  function ask(data, api) {
    var email = data.email, vsid = data.vsid || "";
    try { if (vsid) sessionStorage.setItem(key(email), vsid); else vsid = sessionStorage.getItem(key(email)) || ""; } catch (e) {}
    if (!email || !vsid) return Promise.resolve(null);
    var ar = document.documentElement.lang === "ar", T = TXT[ar ? "ar" : "fr"], reclaim = data.objet === "reclaim";
    return new Promise(function (resolve) {
      var back = el("div", "position:fixed;inset:0;background:rgba(38,50,56,.6);display:flex;align-items:center;justify-content:center;padding:16px;z-index:9999;");
      back.id = "mtCodeBox"; back.dir = ar ? "rtl" : "ltr";
      var box = el("div", "background:#fff;color:#263238;border-radius:16px;padding:20px;width:100%;max-width:360px;box-sizing:border-box;max-height:100%;overflow:auto;");
      box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-label", T.title);
      var input = el("input", "width:100%;box-sizing:border-box;font-size:24px;letter-spacing:6px;text-align:center;padding:12px;border:1px solid #cfd8e3;border-radius:10px;margin:12px 0;direction:ltr;");
      input.id = "mtCode"; input.type = "text"; input.inputMode = "numeric"; input.autocomplete = "one-time-code"; input.maxLength = 6; input.setAttribute("aria-label", T.title);
      var check = el("input", "margin-top:3px;"); check.type = "checkbox"; check.id = "mtCodeConsent";
      var label = el("label", "display:flex;gap:8px;align-items:flex-start;font-size:13px;margin-bottom:12px;"); label.appendChild(check); label.appendChild(el("span", "", T.consent));
      var err = el("div", "color:#b3261e;font-size:13px;min-height:18px;margin-bottom:8px;"); err.id = "mtCodeErr";
      var ok = el("button", "width:100%;padding:13px;border:0;border-radius:10px;background:#F7B500;color:#263238;font-weight:800;font-size:16px;", T.ok); ok.type = "button"; ok.id = "mtCodeOk";
      var no = el("button", "width:100%;padding:10px;border:0;background:none;color:#1553A4;margin-top:6px;font-size:14px;", T.cancel); no.type = "button";
      box.appendChild(el("div", "font-size:19px;font-weight:800;margin-bottom:6px;", T.title));
      box.appendChild(el("div", "font-size:14px;color:#55616B;", T.sent.replace("{e}", email)));
      box.appendChild(input); if (reclaim) box.appendChild(label);
      box.appendChild(err); box.appendChild(ok); box.appendChild(no); back.appendChild(box); document.body.appendChild(back);
      function close(v) { back.remove(); resolve(v); }
      no.onclick = function () { close(false); };
      async function submit() {
        var code = input.value.replace(/\s/g, "");
        if (!/^\d{6}$/.test(code)) { err.textContent = T.bad; return; }
        if (reclaim && !check.checked) { err.textContent = T.needConsent; return; }
        ok.disabled = true; err.textContent = "";
        try {
          var r = await api({ action: "clientVerifyEmail", identifiant: email, code: code, vsid: vsid, consent: reclaim ? "1" : "" });
          if (r && r.success) { try { sessionStorage.removeItem(key(email)); } catch (e) {} close(true); return; }
          err.textContent = (r && r.error) || T.net;
        } catch (e) { err.textContent = T.net; }
        ok.disabled = false;
      }
      ok.onclick = submit;
      input.addEventListener("keyup", function (e) { if (e.key === "Enter") submit(); });
      input.focus();
    });
  }

  /* Connexion Google : si le serveur demande un code, le faire saisir puis rejouer la connexion. */
  async function login(credential, api) {
    var data = await api({ action: "clientLoginGoogle", credential: credential });
    if (data && data.code === "verify_required") {
      var done = await ask(data, api);
      if (done) data = await api({ action: "clientLoginGoogle", credential: credential });
    }
    return data;
  }
  window.MTVerify = { ask: ask, login: login };
})();
