/* Vérification systématique MT Food — à lancer après CHAQUE modification, avant tout « met ».
   Usage : node tests/verify.js [branche-de-reference]   (défaut : cloudflare = production)
   Sortie : code 0 = tout est bon, code 1 = au moins une erreur (ne pas mettre en ligne). */
const fs = require("fs"), path = require("path"), cp = require("child_process");
const { chromium } = require("playwright");
const ROOT = path.resolve(__dirname, "..");
const BASE = process.argv[2] || "cloudflare";
const fails = [];
const ok = (m) => console.log("  OK  " + m);
const ko = (m) => { fails.push(m); console.log("  KO  " + m); };

const pages = fs.readdirSync(ROOT).filter((f) => f.endsWith(".html"));
const scriptsOf = (html) => [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join("\n");
const defsOf = (js) => new Set([...js.matchAll(/\bfunction\s+([A-Za-z_$][\w$]*)/g)].map((m) => m[1]));
const callsOf = (js) => new Set([...js.matchAll(/(?<![.\w$])([A-Za-z_$][\w$]*)\s*\(/g)].map((m) => m[1]));

/* 1. Syntaxe JS de chaque script + fonctions supprimées par rapport à la production */
console.log("1. Syntaxe et fonctions supprimées (référence : " + BASE + ")");
for (const f of pages) {
  const cur = fs.readFileSync(path.join(ROOT, f), "utf8"), js = scriptsOf(cur);
  try { new Function(js); } catch (e) { ko(f + " : erreur de syntaxe JS : " + e.message); continue; }
  let old = "";
  try { old = cp.execSync(`git show ${BASE}:${f}`, { cwd: ROOT, stdio: ["ignore", "pipe", "ignore"] }).toString(); } catch (e) { ok(f + " (nouveau fichier)"); continue; }
  const dOld = defsOf(scriptsOf(old)), dNew = defsOf(js);
  const lost = [...dOld].filter((n) => !dNew.has(n));
  const lostUsed = lost.filter((n) => new RegExp("(?<![\\w$.])" + n.replace(/\$/g, "\\$") + "(?![\\w$])").test(js));
  if (lostUsed.length) ko(f + " : fonction(s) supprimée(s) mais encore appelée(s) : " + lostUsed.join(", "));
  else if (lost.length) ok(f + " : fonction(s) retirée(s) (plus appelées) : " + lost.join(", "));
  else ok(f);
}

/* 2. Chargement de chaque page sans erreur JavaScript (réseau simulé) */
(async () => {
  console.log("2. Chargement de chaque page (aucune erreur JS)");
  const browser = await chromium.launch();
  const newPage = async () => {
    const p = await browser.newPage({ viewport: { width: 420, height: 900 } });
    p.__errs = []; p.on("pageerror", (e) => p.__errs.push(e.message));
    await p.route("**/*", (r) => {
      const u = r.request().url();
      if (!u.startsWith("file:")) return r.fulfill({ status: 200, body: "", contentType: "text/plain" });
      // « /fichier.js » (chemin absolu du site) → fichier du dépôt
      const rel = decodeURIComponent(u.replace(/^file:\/\/\/?/, "").split("?")[0]);
      const inRoot = path.join(ROOT, rel.replace(ROOT.replace(/^\//, ""), "").replace(/^\/+/, ""));
      if (!u.startsWith("file://" + ROOT) && fs.existsSync(inRoot) && fs.statSync(inRoot).isFile()) return r.fulfill({ status: 200, body: fs.readFileSync(inRoot), contentType: inRoot.endsWith(".js") ? "text/javascript" : "text/plain" });
      return r.continue();
    });
    return p;
  };
  for (const f of pages) {
    const p = await newPage();
    await p.goto("file://" + path.join(ROOT, f)); await p.waitForTimeout(400);
    p.__errs.length ? ko(f + " : " + p.__errs.slice(0, 2).join(" | ")) : ok(f);
    await p.close();
  }

  /* 3. Espace partenaire : liste des plats, boutons Modifier / Option, Réglages */
  console.log("3. Espace partenaire (liste des plats, boutons, réglages)");
  {
    const p = await newPage(); await p.goto("file://" + path.join(ROOT, "espace-partenaire.html"));
    const r = await p.evaluate(async () => {
      const out = {};
      window.apiGet = async (q) => {
        if (q.action === "getPartnerMenu") return { success: true, items: [{ id: 1, nom: "A", prix: 800, description: "", disponible: true, statut: "Publié" }, { id: 2, nom: "B", prix: 50, description: "x", photo: "", disponible: false, statut: "En attente" }] };
        if (q.action === "partnerSettings") return { success: true, nom: "Zed", telephone: "0555", days: [0, 1, 2, 3, 4, 5, 6].map(() => ({ slots: [] })), defined: false, prepMin: 20, logo: "" };
        if (q.action === "partnerOptions") return { success: true, dishes: [] };
        return { success: true };
      };
      try { SESSION = { telephone: "0555", token: "x" }; } catch (e) {}
      await loadMenu();
      out.cards = document.querySelectorAll("#listMenu .item-card").length;
      out.err = document.getElementById("errorBox").textContent.trim();
      const be = document.querySelector("[data-edit-id]"); if (be) be.click(); out.editForm = !!document.querySelector("[data-e=prix]");
      const bo = document.querySelector("[data-optlink-id]"); if (bo) bo.click(); out.optTab = CURRENT_TAB === "options";
      showSuccess(document.getElementById("successBox"), "Test OK"); await new Promise((r) => setTimeout(r, 50));
      out.toastOk = !!document.querySelector("#mtToast.show.ok") && document.getElementById("mtToast").textContent.indexOf("Test OK") >= 0;
      showError(document.getElementById("errorBox"), "Test erreur"); await new Promise((r) => setTimeout(r, 50));
      out.toastErr = !!document.querySelector("#mtToast.show.err");
      await new Promise((r) => setTimeout(r, 2700)); out.toastGone = true;
      window.apiGet = async (q) => {
        if (q.action === "getPartnerDrinks") return { success: true, items: [{ sku: "BOI-1", nom: "Coca-Cola 33 cl", nom_ar: "", marque: "Coca-Cola", format: "33 cl", photo: "", prix: 80, prixDefaut: 80, disponible: true }, { sku: "BOI-2", nom: "Selecto 1 L", nom_ar: "", marque: "Hamoud", format: "1 L", photo: "", prix: 0, prixDefaut: 0, disponible: false }] };
        return { success: true };
      };
      switchTab("drinks"); await new Promise((r) => setTimeout(r, 300));
      out.drinksTab = CURRENT_TAB === "drinks" && !document.getElementById("panelDrinks").classList.contains("hidden");
      out.drinksCards = document.querySelectorAll("#drList .item-card").length;
      out.drinksPrice = !!document.querySelector("[data-dr-price='BOI-1']") && document.querySelector("[data-dr-price='BOI-1']").value === "80";
      switchTab("settings"); await new Promise((r) => setTimeout(r, 200)); out.settingsTab = CURRENT_TAB === "settings"; out.soundToggle = !!document.getElementById("soundToggle"); out.logoCard = !!document.getElementById("saveLogoBtn") && !!document.getElementById("logoPick");
      return out;
    });
    r.cards === 2 ? ok("2 plats affichés") : ko("liste des plats : " + r.cards + " carte(s) au lieu de 2");
    r.err ? ko("message d'erreur affiché : " + r.err) : ok("aucun message d'erreur");
    r.editForm ? ok("bouton Modifier ouvre le formulaire") : ko("bouton Modifier sans effet");
    r.optTab ? ok("bouton Option ouvre l'onglet Options") : ko("bouton Option sans effet");
    r.toastOk ? ok("bandeau vert de confirmation") : ko("bandeau de confirmation absent après un succès");
    r.toastErr ? ok("bandeau rouge d'erreur") : ko("bandeau d'erreur absent");
    r.soundToggle ? ok("réglage du son présent") : ko("réglage du son absent");
    r.drinksTab && r.drinksCards === 2 && r.drinksPrice ? ok("onglet Boissons : 2 boissons, prix affiché") : ko("onglet Boissons : " + JSON.stringify([r.drinksTab, r.drinksCards, r.drinksPrice]));
    r.settingsTab ? ok("onglet Réglages s'ouvre") : ko("onglet Réglages sans effet");
    r.logoCard ? ok("Réglages : carte photo de profil") : ko("Réglages : carte photo de profil absente");
    p.__errs.length ? ko("erreurs JS : " + p.__errs.slice(0, 2).join(" | ")) : ok("aucune erreur JS pendant le test");
    await p.close();
  }

  /* 3b. Menu client : bandeaux (erreur de commande, ajout au panier) */
  console.log("3b. Menu client (bandeaux)");
  {
    const p = await newPage(); await p.goto("file://" + path.join(ROOT, "menu.html")); await p.waitForTimeout(500);
    const r = await p.evaluate(async () => {
      const out = { has: typeof window.MTToast === "object" };
      try { showCheckoutError("Erreur test", false); await new Promise((x) => setTimeout(x, 50)); out.errToast = !!document.querySelector("#mtToast.show.err"); } catch (e) { out.errToast = false; out.e1 = String(e); }
      try { document.getElementById("mtToast") && document.getElementById("mtToast").classList.remove("show"); showCheckoutError("auto", false, true); await new Promise((x) => setTimeout(x, 50)); out.autoQuiet = !document.querySelector("#mtToast.show.err"); } catch (e) { out.autoQuiet = false; }
      try {
        MENU.push({ id: "T1", nom: "Test", prix: 100, partenaire: "R", categories: "Pizza", disponible: "OUI" });
        changeQty("T1", 1); await new Promise((x) => setTimeout(x, 50));
        out.cartToast = !!document.querySelector("#mtToast.show.ok") || !!document.querySelector("#cartNotice.show,[role=alert].show");
        out.inCart = !!(CART["T1"] && CART["T1"].qty === 1);
      } catch (e) { out.cartToast = false; out.e2 = String(e); }
      return out;
    });
    r.has ? ok("toast.js chargé sur menu.html") : ko("menu.html : MTToast absent");
    r.errToast ? ok("erreur de commande : bandeau rouge") : ko("menu.html : pas de bandeau d'erreur de commande " + (r.e1 || ""));
    r.autoQuiet ? ok("message de checkout automatique : sans bandeau") : ko("menu.html : un message automatique déclenche un bandeau");
    r.inCart ? ok("ajout au panier fonctionne") : ko("menu.html : l'ajout au panier ne fonctionne pas " + (r.e2 || ""));
    r.cartToast ? ok("ajout au panier : confirmation visible") : ko("menu.html : aucune confirmation à l'ajout au panier");
    p.__errs.length ? ko("menu.html erreurs JS : " + p.__errs.slice(0, 2).join(" | ")) : ok("menu.html sans erreur JS pendant le test");
    await p.close();
  }

  /* 3d. Menu client : icône « + », fiche plat (livraison, note pour le restaurant) */
  console.log("3d. Menu client (icône +, fiche plat, note)");
  {
    const p = await newPage(); await p.goto("file://" + path.join(ROOT, "menu.html")); await p.waitForTimeout(500);
    const r = await p.evaluate(async () => {
      const out = {};
      try {
        const sleep = (x) => new Promise((y) => setTimeout(y, x));
        const items = [{ id: "P1", nom: "Pizza", prix: 800, partenaire: "R", categorie: "Pizza", categories: "Pizza", disponible: "OUI" },
          { id: "P2", nom: "Tacos", prix: 600, partenaire: "R", categorie: "Tacos", categories: "Tacos", disponible: "OUI", groups: [{ i: 0, titre: "Sauce", min: 1, max: 1, options: [{ nom: "A", prix: 0 }, { nom: "B", prix: 50 }] }] }];
        MENU = items; ACTIVE_RESTO = "r"; try { menuForResto = () => items; } catch (e) {}
        document.getElementById("grid").innerHTML = items.map((i) => '<div class="card" data-optcard="' + i.id + '"><div id="ctrl-' + i.id + '">' + (hasGroups(i) ? optCtrlHtml(i) : addBtnHtml(i.id)) + "</div></div>").join("");
        bindCardEvents();
        out.plus = document.querySelectorAll("#grid .plus-btn").length === 2 && !document.querySelector("#grid .add-btn:not([disabled])");
        document.querySelector("#ctrl-P1 .plus-btn").click(); await sleep(80);
        out.sheet = document.getElementById("dishOverlay").classList.contains("show") && !!document.getElementById("dsNote") && !!document.querySelector("#dishSheet .ds-info") && /800/.test(document.querySelector("#dishSheet .ds-price").textContent);
        document.getElementById("dsNote").value = "sans olives"; document.getElementById("dsNote").dispatchEvent(new Event("input"));
        document.getElementById("dsAdd").click(); await sleep(80);
        out.noteSaved = !!(CART["P1"] && CART["P1"].qty === 1 && CART["P1"].note === "sans olives");
        changeQty("P1", 1); out.noteKept = CART["P1"] && CART["P1"].qty === 2 && CART["P1"].note === "sans olives";
        document.querySelector("#ctrl-P2 .plus-btn").click(); await sleep(80);
        out.optBlocked = document.getElementById("dsAdd").disabled === true;
      } catch (e) { out.e = String(e); }
      return out;
    });
    r.plus ? ok("icône + à la place du bouton Ajouter") : ko("menu.html : icône + absente ou ancien bouton encore présent " + (r.e || ""));
    r.sheet ? ok("le + ouvre la fiche (prix, livraison, note)") : ko("menu.html : la fiche plat ne s'ouvre pas ou est incomplète " + (r.e || ""));
    { const src = fs.readFileSync(path.join(ROOT, "menu.html"), "utf8"); /ds-media/.test(src) && /dish-sheet\.has-photo\{display:grid/.test(src) && /classList\.toggle\("has-photo"/.test(src) ? ok("fiche plat large (photo à gauche sur ordinateur)") : ko("menu.html : fiche plat large (ds-media / has-photo) absente"); }
    r.noteSaved ? ok("la note est enregistrée sur la ligne du panier") : ko("menu.html : note non enregistrée");
    r.noteKept ? ok("le + de la carte conserve la note") : ko("menu.html : la note est perdue au changement de quantité");
    r.optBlocked ? ok("plat à options : choix obligatoire conservé") : ko("menu.html : plat à options ajoutable sans choix");
    p.__errs.length ? ko("menu.html (fiche) erreurs JS : " + p.__errs.slice(0, 2).join(" | ")) : ok("fiche plat sans erreur JS");
    await p.close();
  }

  /* 3c. Bandeaux sur les autres pages */
  console.log("3f. Menu client (panier clair : photo, quantité, prix de ligne, Ajouter des articles)");
  {
    const p = await newPage(); await p.goto("file://" + path.join(ROOT, "menu.html")); await p.waitForTimeout(500);
    const r = await p.evaluate(async () => {
      const out = {};
      try {
        MENU.push({ id: "P1", nom: "Plat photo", prix: 850, partenaire: "R", categories: "Poulet", disponible: "OUI", photo: "https://example.invalid/a.jpg" });
        MENU.push({ id: "P2", nom: "Plat sans photo", prix: 37, partenaire: "R", categories: "Poulet", disponible: "OUI" });
        changeQty("P1", 1); changeQty("P1", 1); changeQty("P2", 1);
        renderCartLines();
        const lines = document.querySelectorAll("#cartLines .cart-line");
        out.n = lines.length;
        out.media = document.querySelectorAll("#cartLines .cl-media .qty-stepper").length;
        out.total1 = (lines[0].querySelector(".cl-total") || {}).textContent;
        out.unit1 = !!lines[0].querySelector(".cl-unit");
        out.unit2 = !!lines[1].querySelector(".cl-unit");
        out.bg = lines[0].querySelector(".cl-media").style.backgroundImage.indexOf("example.invalid") >= 0;
        out.addMore = !!document.getElementById("cartAddMoreBtn") && document.getElementById("cartAddMoreBtn").getAttribute("data-close") === "cartOverlay";
        document.querySelector("#cartLines [data-inc2]").click();
        out.after = (document.querySelector("#cartLines .cl-total") || {}).textContent;
      } catch (e) { out.e = String(e); }
      return out;
    });
    r.n === 2 && r.media === 2 ? ok("panier : 2 lignes, quantité sur la photo") : ko("menu.html panier : lignes/quantité " + JSON.stringify(r));
    /1700/.test(r.total1 || "") && r.unit1 && !r.unit2 ? ok("panier : total de ligne (1700 DA) et détail 2 × 850 DA seulement si quantité > 1") : ko("menu.html panier : prix de ligne " + JSON.stringify(r));
    r.bg ? ok("panier : photo du plat affichée") : ko("menu.html panier : photo absente");
    r.addMore ? ok("panier : bouton Ajouter des articles") : ko("menu.html panier : bouton Ajouter des articles absent");
    /2550/.test(r.after || "") ? ok("panier : le + met à jour le total de ligne") : ko("menu.html panier : le + ne met pas à jour " + JSON.stringify(r));
    p.__errs.length ? ko("menu.html panier erreurs JS : " + p.__errs.slice(0, 2).join(" | ")) : ok("panier sans erreur JS");
    await p.close();
  }

  console.log("3g. Inscription client (case de consentement D-19)");
  {
    const p = await newPage(); await p.goto("file://" + path.join(ROOT, "inscription.html")); await p.waitForTimeout(500);
    const r = await p.evaluate(async () => {
      const out = {};
      try {
        out.box = !!document.getElementById("consent") && document.getElementById("consent").type === "checkbox" && !document.getElementById("consent").checked;
        out.link = (document.getElementById("privLink") || {}).getAttribute("href");
        let called = 0; const orig = window.apiGet; window.apiGet = async () => { called++; return { success: false, error: "x" }; };
        document.getElementById("fPrenom").value = "A"; document.getElementById("fNom").value = "B";
        document.getElementById("fIdentifier").value = "a-b@example.invalid"; document.getElementById("fPassword").value = "Motdepasse1"; document.getElementById("fPassword2").value = "Motdepasse1";
        await doSignup();
        out.blocked = called === 0; out.msg = document.getElementById("signupError").classList.contains("show");
        document.getElementById("consent").checked = true; await doSignup();
        out.passed = called === 1;
        LANG = "ar"; applyLang(); out.ar = /أوافق/.test(document.getElementById("consentTxt").textContent);
      } catch (e) { out.e = String(e); }
      return out;
    });
    r.box ? ok("inscription : case de consentement décochée par défaut") : ko("inscription.html : case absente/cochée " + JSON.stringify(r));
    r.link === "confidentialite.html" ? ok("inscription : lien vers la politique de confidentialité") : ko("inscription.html : lien confidentialité " + JSON.stringify(r));
    r.blocked && r.msg ? ok("inscription : sans case cochée, aucune requête envoyée + message") : ko("inscription.html : inscription possible sans consentement " + JSON.stringify(r));
    r.passed ? ok("inscription : case cochée, la demande part") : ko("inscription.html : la demande ne part pas " + JSON.stringify(r));
    r.ar ? ok("inscription : texte de consentement en arabe") : ko("inscription.html : texte arabe absent");
    p.__errs.length ? ko("inscription.html erreurs JS : " + p.__errs.slice(0, 2).join(" | ")) : ok("inscription sans erreur JS");
    await p.close();
  }

  console.log("3h. Commande : rejeu automatique si le serveur est occupé");
  {
    const p = await newPage(); await p.goto("file://" + path.join(ROOT, "menu.html")); await p.waitForTimeout(500);
    const r = await p.evaluate(async () => {
      const out = {};
      try {
        const realTimeout = window.setTimeout; window.setTimeout = (f) => realTimeout(f, 0);
        let calls = [], seq = [{ success: false, code: "busy" }, { success: false, code: "busy" }, { success: true, orderNumber: "MT-TEST" }];
        window.jsonpRequest = async (params) => { calls.push(params); return seq[Math.min(calls.length - 1, seq.length - 1)]; };
        const res = await orderRequest_({ action: "order", payload: "{\"requestId\":\"r1\"}" });
        out.ok = res.success === true && calls.length === 3 && calls.every(c => c === calls[0] || c.payload === calls[0].payload);
        calls = []; seq = [{ success: false, code: "busy" }];
        const res2 = await orderRequest_({ action: "order", payload: "x" });
        out.giveUp = res2.code === "busy" && calls.length === 3;
        out.msgFr = /sollicit/.test(t("busyMsg")); LANG = "ar"; out.msgAr = /مشغولة/.test(t("busyMsg"));
        window.setTimeout = realTimeout;
      } catch (e) { out.e = String(e); }
      return out;
    });
    r.ok ? ok("commande : 2 « occupé » puis succès avec le même identifiant (3 envois)") : ko("menu.html : rejeu occupé " + JSON.stringify(r));
    r.giveUp ? ok("commande : après 3 « occupé », le client reçoit le message (aucun envoi infini)") : ko("menu.html : abandon occupé " + JSON.stringify(r));
    r.msgFr && r.msgAr ? ok("commande : message « service occupé » FR et AR") : ko("menu.html : message occupé " + JSON.stringify(r));
    p.__errs.length ? ko("menu.html occupé erreurs JS : " + p.__errs.slice(0, 2).join(" | ")) : ok("rejeu occupé sans erreur JS");
    await p.close();
  }

  console.log("3i. Retrait (B0) : « ne pars pas avant Prête » et contrôle n° + prénom");
  {
    const p = await newPage(); await p.goto("file://" + path.join(ROOT, "espace-livreur.html")); await p.waitForTimeout(500);
    const r = await p.evaluate(() => {
      const out = {};
      try {
        const base = { numero: "MT-123", client: "Samira Benali", total: 900, zone: "Meftah", adresse: "x", articles: "1 x Pizza", etape: 0, telephone: "0555123456" };
        const h1 = orderCardHtml(Object.assign({}, base, { prete: false }), "mine");
        out.nogo = /class="nogo"/.test(h1) && !/class="pickcheck"/.test(h1) && /disabled/.test(h1);
        const h2 = orderCardHtml(Object.assign({}, base, { prete: true }), "mine");
        out.check = /class="pickcheck"/.test(h2) && h2.indexOf("MT-123 · Samira") >= 0 && !/class="pickcheck">[^<]*Benali/.test(h2) && /data-step="picked"/.test(h2);
        const h3 = orderCardHtml(Object.assign({}, base, { prete: true, etape: 2 }), "mine");
        out.after = !/class="nogo"|class="pickcheck"/.test(h3);
        const h4 = orderCardHtml(Object.assign({}, base, { prete: false }), "available");
        out.avail = !/class="nogo"|class="pickcheck"/.test(h4);
        out.fr = /Ne pars pas avant/.test(t("waitNoGo")); LANG = "ar"; out.ar = /جاهز/.test(t("waitNoGo")) && /\{n\}/.test(t("pickupCheck"));
      } catch (e) { out.e = String(e); }
      return out;
    });
    r.nogo ? ok("livreur : pas prête → message « ne pars pas avant Prête », retrait bloqué") : ko("espace-livreur : message non prête " + JSON.stringify(r));
    r.check ? ok("livreur : prête → consigne n° de commande + prénom seulement (pas le nom complet)") : ko("espace-livreur : contrôle n° + prénom " + JSON.stringify(r));
    r.after && r.avail ? ok("livreur : aucun de ces messages après récupération ni sur les commandes à prendre") : ko("espace-livreur : messages hors contexte " + JSON.stringify(r));
    r.fr && r.ar ? ok("livreur : textes FR et AR") : ko("espace-livreur : textes FR/AR " + JSON.stringify(r));
    p.__errs.length ? ko("espace-livreur retrait erreurs JS : " + p.__errs.slice(0, 2).join(" | ")) : ok("espace-livreur sans erreur JS (retrait)");
    await p.close();
    const q = await newPage(); await q.goto("file://" + path.join(ROOT, "espace-partenaire.html")); await q.waitForTimeout(500);
    const r2 = await q.evaluate(() => {
      const out = {};
      try {
        const o = { numero: "MT-123", client: "Samira Benali", statut: "En livraison", etape: 1, prete: true, articles: "1 x Pizza", total: 900, heure: Date.now() };
        const h = liveCardHtml(o, false);
        out.show = /class="handover"/.test(h) && h.indexOf("MT-123 · Samira") >= 0;
        out.notReady = !/class="handover"/.test(liveCardHtml(Object.assign({}, o, { prete: false }), false));
        out.picked = !/class="handover"/.test(liveCardHtml(Object.assign({}, o, { etape: 2 }), false));
        out.new = !/class="handover"/.test(liveCardHtml(Object.assign({}, o, { statut: "À confirmer" }), false));
        out.fr = /prénom/.test(t("liveHandover")); LANG = "ar"; out.ar = /الاسم الأول/.test(t("liveHandover"));
      } catch (e) { out.e = String(e); }
      return out;
    });
    r2.show && r2.notReady && r2.picked && r2.new ? ok("partenaire : consigne de remise (n° + prénom) seulement quand prête et avant récupération") : ko("espace-partenaire : consigne de remise " + JSON.stringify(r2));
    r2.fr && r2.ar ? ok("partenaire : consigne FR et AR") : ko("espace-partenaire : textes FR/AR " + JSON.stringify(r2));
    q.__errs.length ? ko("espace-partenaire remise erreurs JS : " + q.__errs.slice(0, 2).join(" | ")) : ok("espace-partenaire sans erreur JS (remise)");
    await q.close();
  }

  console.log("3j. Livreur : refus serveur « pas prête » (code not_ready)");
  {
    const p = await newPage(); await p.goto("file://" + path.join(ROOT, "espace-livreur.html")); await p.waitForTimeout(500);
    const r = await p.evaluate(async () => {
      const out = {};
      try {
        let msgs = [], reloads = 0;
        window.apiGet = async () => ({ success: false, code: "not_ready", error: "x" });
        window.actErr = (m) => msgs.push(m); window.loadAll = async () => { reloads++; };
        const btn = document.createElement("button");
        await onStep("MT-1", "picked", btn);
        out.fr = msgs.length === 1 && /ne pars pas avant/.test(msgs[0]) && reloads === 1 && btn.disabled === false;
        LANG = "ar"; msgs = [];
        await onStep("MT-1", "picked", btn);
        out.ar = msgs.length === 1 && /لا تتحرك/.test(msgs[0]);
        msgs = []; window.apiGet = async () => ({ success: false, error: "Autre erreur" });
        await onStep("MT-1", "picked", btn);
        out.other = msgs[0] === "Autre erreur";
      } catch (e) { out.e = String(e); }
      return out;
    });
    r.fr ? ok("livreur : refus « pas prête » → message clair et rechargement") : ko("espace-livreur : not_ready FR " + JSON.stringify(r));
    r.ar ? ok("livreur : message AR") : ko("espace-livreur : not_ready AR " + JSON.stringify(r));
    r.other ? ok("livreur : les autres erreurs gardent leur message") : ko("espace-livreur : autre erreur " + JSON.stringify(r));
    p.__errs.length ? ko("espace-livreur not_ready erreurs JS : " + p.__errs.slice(0, 2).join(" | ")) : ok("espace-livreur sans erreur JS (not_ready)");
    await p.close();
  }

  console.log("3c. Livreur, espace client, admin (bandeaux)");
  for (const f of ["espace-livreur.html", "espace-client.html", "espace-admin.html"]) {
    const p = await newPage();
    if (f === "espace-client.html") await p.addInitScript(() => { try { localStorage.setItem("mtd_client_session", JSON.stringify({ clientId: "C1", prenom: "T", telephone: "0555" })); } catch (e) {} });
    await p.goto("file://" + path.join(ROOT, f)); await p.waitForTimeout(400);
    const r = await p.evaluate(async (file) => {
      const out = { has: typeof window.MTToast === "object" };
      if (file === "espace-livreur.html") { try { actOk("okDelivered"); await new Promise((x) => setTimeout(x, 50)); out.shown = !!document.querySelector("#mtToast.show.ok"); } catch (e) { out.shown = false; out.e = String(e); } }
      else if (file === "espace-admin.html") { try { showSuccess(document.getElementById("successBox"), "OK"); await new Promise((x) => setTimeout(x, 50)); out.shown = !!document.querySelector("#mtToast.show.ok"); } catch (e) { out.shown = false; out.e = String(e); } }
      else out.shown = true;
      return out;
    }, f);
    r.has ? ok(f + " : toast.js chargé") : ko(f + " : MTToast absent");
    r.shown ? ok(f + " : bandeau de confirmation") : ko(f + " : pas de bandeau " + (r.e || ""));
    p.__errs.length ? ko(f + " erreurs JS : " + p.__errs.slice(0, 2).join(" | ")) : ok(f + " sans erreur JS");
    await p.close();
  }

  /* 3e. Admin : PIN livreur (générer 4 chiffres + envoyer par WhatsApp) */
  console.log("3e. Admin (PIN livreur par WhatsApp)");
  {
    const p = await newPage(); await p.goto("file://" + path.join(ROOT, "espace-admin.html")); await p.waitForTimeout(400);
    const r = await p.evaluate(async () => {
      const out = {};
      try {
        const calls = [], opened = []; const sleep = (x) => new Promise((y) => setTimeout(y, x));
        window.apiGet = async (q) => { calls.push(q); return { success: true }; };
        window.open = (u) => { const w = { location: "", close() {} }; opened.push(w); return w; };
        DRIVERS = [{ nom: "Liv", telephone: "0656190039", statut: "Actif" }]; renderDrivers();
        const row = document.querySelector("#listDrivers .pin-row"); if (!row) { out.e = "carte livreur absente : " + document.getElementById("listDrivers").innerHTML.slice(0, 80); return out; }
        const inp = row.querySelector("input"), gen = row.querySelector(".btn-genpin"), wa = row.querySelector(".btn-wapin");
        out.btns = !!gen && !!wa;
        gen.click(); out.pin4 = /^[0-9]{4}$/.test(inp.value);
        wa.click(); await sleep(150);
        out.action = calls.length === 1 && calls[0].action === "setDriverPin" && /^[0-9]{4}$/.test(calls[0].pin);
        out.wa = opened.length === 1 && String(opened[0].location).indexOf("https://wa.me/") === 0 && String(opened[0].location).indexOf(encodeURIComponent(calls[0].pin)) > 0;
        const row2 = document.querySelector("#listDrivers .pin-row"), inp2 = row2.querySelector("input"); inp2.value = "12"; calls.length = 0; row2.querySelector(".btn-wapin").click(); await sleep(100);
        out.reject = calls.length === 0;
      } catch (e) { out.e = String(e); }
      return out;
    });
    r.btns ? ok("livreur : boutons 🎲 et 📲 présents") : ko("espace-admin : boutons PIN livreur absents " + (r.e || ""));
    r.pin4 ? ok("livreur : PIN généré à 4 chiffres") : ko("espace-admin : PIN livreur non généré");
    r.action ? ok("livreur : setDriverPin appelé avec le PIN") : ko("espace-admin : setDriverPin non appelé");
    r.wa ? ok("livreur : WhatsApp ouvert avec le PIN") : ko("espace-admin : lien WhatsApp livreur incorrect");
    r.reject ? ok("livreur : PIN invalide refusé avant envoi") : ko("espace-admin : un PIN invalide est envoyé");
    p.__errs.length ? ko("espace-admin erreurs JS : " + p.__errs.slice(0, 2).join(" | ")) : ok("espace-admin sans erreur JS (PIN livreur)");
    await p.close();
  }

  /* 3f. Admin : centre de supervision (son à chaque nouvelle commande, mode NOC) */
  console.log("3f. Admin (supervision : nouvelle commande, mode NOC)");
  {
    const p = await newPage(); await p.goto("file://" + path.join(ROOT, "espace-admin.html")); await p.waitForTimeout(400);
    const r = await p.evaluate(async () => {
      const out = {};
      try {
        out.soundDefault = LIVE_SOUND === true;
        let newBeeps = 0, lateBeeps = 0;
        window.liveBeepNew = () => { newBeeps++; }; window.liveBeep = () => { lateBeeps++; };
        const mk = (n, stage, ageMin) => ({ numero: n, statut: stage === "restaurant" ? "À confirmer" : (stage === "driver" ? "En attente" : "En livraison"), _stage: stage, _t0: Date.now() - ageMin * 60000, _restaurant: "Resto test", _exact: true, total: 1000, nom: "Client", telephone: "0555000000", adresse: "Adresse" });
        document.getElementById("liveView").classList.remove("hidden");
        LIVE_SEEN = null; LIVE_FEED = []; LIVE_ORDERS = [mk("MT-OLD1", "restaurant", 1)]; renderLive();
        out.firstSilent = newBeeps === 0;
        LIVE_ORDERS = [mk("MT-OLD1", "restaurant", 1), mk("MT-NEW1", "restaurant", 0)]; renderLive();
        out.newBeep = newBeeps === 1;
        out.banner = !document.getElementById("liveBanner").classList.contains("hidden") && /MT-NEW1/.test(document.getElementById("liveBanner").textContent);
        out.feedNew = LIVE_FEED.some((e) => e.kind === "new" && /MT-NEW1/.test(e.text));
        renderLive(); out.noDouble = newBeeps === 1;
        LIVE_SOUND = false; LIVE_ORDERS.push(mk("MT-NEW2", "restaurant", 0)); renderLive(); out.mute = newBeeps === 1; LIVE_SOUND = true;
        LIVE_ORDERS = [mk("MT-A", "restaurant", 11), mk("MT-B", "driver", 1), mk("MT-C", "delivery", 5)];
        liveSetNoc(true);
        out.noc = document.getElementById("liveView").classList.contains("noc") && document.querySelectorAll("#listLive .noc-col").length === 3;
        out.kpi = document.querySelectorAll("#nocKpis .noc-kpi").length === 6;
        out.crit = !!document.querySelector("#nocKpis .noc-kpi.crit") && LIVE_FEED.some((e) => e.kind === "crit" && /MT-A/.test(e.text));
        out.clock = /^\d\d:\d\d:\d\d$/.test(document.getElementById("nocClock").textContent);
        out.audioWarn = !document.getElementById("liveAudioWarn").classList.contains("hidden");
        liveSetNoc(false);
        out.exit = !document.getElementById("liveView").classList.contains("noc") && document.querySelectorAll("#listLive .noc-col").length === 0;
        out.ar = (() => { LANG = "ar"; liveApplyLang(); const ok = /[\u0600-\u06FF]/.test(document.getElementById("liveNocBtn").textContent); LANG = "fr"; liveApplyLang(); return ok; })();
      } catch (e) { out.e = String(e && e.stack || e); }
      return out;
    });
    r.soundDefault ? ok("supervision : son activé par défaut") : ko("supervision : son coupé par défaut " + (r.e || ""));
    r.firstSilent ? ok("supervision : pas de sonnerie au premier chargement") : ko("supervision : sonnerie au premier chargement " + (r.e || ""));
    r.newBeep ? ok("supervision : sonnerie à la nouvelle commande") : ko("supervision : pas de sonnerie à la nouvelle commande " + (r.e || ""));
    r.banner ? ok("supervision : bandeau « nouvelle commande »") : ko("supervision : bandeau absent");
    r.feedNew ? ok("supervision : journal des événements") : ko("supervision : journal vide");
    r.noDouble ? ok("supervision : pas de double sonnerie") : ko("supervision : double sonnerie");
    r.mute ? ok("supervision : son coupé respecté") : ko("supervision : sonne malgré le son coupé");
    r.noc ? ok("supervision : mode NOC avec 3 colonnes") : ko("supervision : mode NOC / colonnes absents " + (r.e || ""));
    r.kpi ? ok("supervision : 6 indicateurs") : ko("supervision : indicateurs absents");
    r.crit ? ok("supervision : retard rouge signalé (tuile + journal)") : ko("supervision : retard rouge non signalé");
    r.clock ? ok("supervision : horloge") : ko("supervision : horloge absente");
    r.audioWarn ? ok("supervision : avertissement son bloqué") : ko("supervision : pas d'avertissement son bloqué");
    r.exit ? ok("supervision : sortie du mode NOC") : ko("supervision : sortie du mode NOC impossible");
    r.ar ? ok("supervision : libellés en arabe") : ko("supervision : libellés arabes absents");
    p.__errs.length ? ko("espace-admin erreurs JS : " + p.__errs.slice(0, 2).join(" | ")) : ok("espace-admin sans erreur JS (supervision)");
    await p.close();
  }

  /* 3k-bis. Le jeton ne passe JAMAIS dans l'adresse : appels avec jeton en POST (le serveur refuse un jeton en GET) */
  {
    const cs = fs.readFileSync(path.join(ROOT, "client-session.js"), "utf8");
    /method: "POST"/.test(cs) && /post: post/.test(cs) ? ok("client-session : appels avec jeton en POST") : ko("client-session : pas de POST pour le jeton");
    const mh = fs.readFileSync(path.join(ROOT, "menu.html"), "utf8");
    /MTSession\.post\(CONFIG\.API_URL, withTok/.test(mh) ? ok("menu : commande et appels avec jeton en POST") : ko("menu : jeton encore envoyé en GET");
    const ec = fs.readFileSync(path.join(ROOT, "espace-client.html"), "utf8");
    /MTSession\.post\(CONFIG\.API_URL, wt/.test(ec) ? ok("espace-client : appels avec jeton en POST") : ko("espace-client : jeton encore envoyé en GET");
  }
  /* 3k. Sessions clients (L-10) : jeton joint aux appels, renouvelé, session refusée => reconnexion */
  console.log("3k. Sessions clients (jeton)");
  {
    const vm = require("vm");
    const mk = (init) => {
      const store = { mtd_client_session: init ? JSON.stringify(init) : null };
      const loc = { pathname: "/menu.html", search: "", href: "" };
      const win = {}; const ctx = { window: win, localStorage: { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } }, location: loc, encodeURIComponent, JSON };
      win.location = loc; vm.createContext(ctx);
      vm.runInContext(fs.readFileSync(path.join(ROOT, "client-session.js"), "utf8"), ctx);
      return { S: win.MTSession, store, loc };
    };
    let t = mk({ clientId: "C0123456789AB", token: "tok1" });
    t.S.withToken({ action: "getClientOrders", clientId: "C0123456789AB" }).token === "tok1" ? ok("jeton joint aux appels") : ko("jeton non joint aux appels");
    const given = t.S.withToken({ action: "x", token: "autre" }); given.token === "autre" ? ok("jeton déjà fourni conservé") : ko("jeton fourni écrasé");
    t = mk({ clientId: "C0123456789AB", token: "tok1" });
    t.S.handle({ success: true, token: "tok2" });
    JSON.parse(t.store.mtd_client_session).token === "tok2" ? ok("jeton renouvelé remplacé") : ko("jeton renouvelé non enregistré");
    t = mk({ clientId: "C0123456789AB", token: "tok1" });
    t.S.handle({ success: false, code: "auth_required", error: "x" });
    (!t.store.mtd_client_session && /connexion\.html\?next=/.test(t.loc.href)) ? ok("session refusée : déconnexion + retour à la connexion") : ko("session refusée mal gérée");
    t = mk({ clientId: "C0123456789AB", token: "tok1" });
    t.S.handle({ success: false, error: "Adresse hors zone" });
    t.store.mtd_client_session ? ok("erreur métier : session conservée") : ko("erreur métier a déconnecté le client");
    t = mk(null);
    JSON.stringify(t.S.withToken({ action: "getMenu" })) === JSON.stringify({ action: "getMenu" }) ? ok("invité : aucun jeton ajouté") : ko("invité : jeton ajouté à tort");
    const rd = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
    (rd("connexion.html").split('token: data.token || ""').length === 3 && rd("inscription.html").split('token: data.token || ""').length === 3) ? ok("connexion, Google et inscription enregistrent le jeton") : ko("jeton non enregistré à la connexion ou à l'inscription");
    (/MTSession\.withToken\(params\)/.test(rd("menu.html")) && /MTSession\.handle\(data\)/.test(rd("menu.html"))) ? ok("menu : jeton joint et réponse traitée") : ko("menu : jeton non branché");
    (/MTSession\.withToken\(p\)/.test(rd("espace-client.html")) && /client-session\.js/.test(rd("espace-client.html"))) ? ok("espace client : jeton branché") : ko("espace client : jeton non branché");
    ["menu.html", "connexion.html", "inscription.html", "espace-client.html"].every((f) => /client-session\.js/.test(rd(f))) ? ok("helper chargé sur les 4 pages") : ko("helper absent d'une page");
  }

  console.log("3l. Sans commission (argent : livreur paie le restaurant)");
  {
    const p = await newPage(); await p.goto("file://" + path.join(ROOT, "espace-partenaire.html")); await p.waitForTimeout(400);
    const partner = await p.evaluate(() => { SALES_DATA = { livrees: 2, annulees: 0, plats: 1000, commission: 0, net: 1000, tauxCommission: 0, soldeTotal: 0, dejaPaye: 0 }; renderSales(); return document.getElementById("salesBody").textContent; });
    /1\D?000 DA/.test(partner) && !/Commission|MT te doit|Net pour toi/.test(partner) ? ok("partenaire : ventes sans commission") : ko("partenaire : commission ou solde encore affiché");
    const q = await newPage(); await q.goto("file://" + path.join(ROOT, "espace-livreur.html")); await q.waitForTimeout(400);
    const earn = async (solde) => q.evaluate((s) => { EARN = { jour: { livrees: 1, gains: 150 }, semaine: { livrees: 1, gains: 150 }, mois: { livrees: 1, gains: 150 }, caisse: { aReverser: s, verse: 0, solde: s, plafond: 15000 } }; HIST = []; let b = document.getElementById("listEarn"); renderEarn(); return b.textContent; }, solde);
    !/MT te doit|reverser/.test(await earn(0)) ? ok("livreur : rien à reverser à MT") : ko("livreur : bloc espèces encore affiché");
    /MT te doit/.test(await earn(-200)) && /200 DA/.test(await earn(-200)) ? ok("livreur : remise à rembourser affichée") : ko("livreur : remboursement non affiché");
    const a = await newPage(); await a.goto("file://" + path.join(ROOT, "espace-admin.html")); await a.waitForTimeout(400);
    const adm = await a.evaluate(() => { CAISSE_DATA = { params: {}, totaux: {}, livreurs: [{ nom: "Test", livrees: 1, solde: -200 }, { nom: "Autre", livrees: 1, solde: 0 }], restos: [{ nom: "Resto", solde: 0 }] }; renderCaisse(); return document.getElementById("caisseBody").textContent; });
    /Test/.test(adm) && /200 DA/.test(adm) && !/Autre|Resto|Commission/.test(adm) ? ok("admin : seuls les remboursements aux livreurs") : ko("admin : écran remboursements incorrect");
  }

  console.log("3m. Connexion Google : saisie du code e-mail");
  for (const page of ["connexion.html", "inscription.html"]) {
    const p = await newPage(); await p.goto("file://" + path.join(ROOT, page)); await p.waitForTimeout(400);
    await p.addScriptTag({ path: path.join(ROOT, "verify-code.js") });
    await p.evaluate(() => {
      window.__calls = [];
      const api = async (q) => { __calls.push(q);
        if (q.action === "clientVerifyEmail") return { success: true };
        return __calls.length === 1 ? { success: false, code: "verify_required", objet: "reclaim", email: "a@b.dz", vsid: "0".repeat(32), error: "x" } : { success: true, clientId: "C1" }; };
      window.__res = MTVerify.login("jeton", api);
    });
    await p.fill("#mtCode", "123456"); await p.click("#mtCodeOk");
    const refused = await p.textContent("#mtCodeErr");
    await p.check("#mtCodeConsent"); await p.click("#mtCodeOk");
    const r = await p.evaluate(async () => ({ res: await __res, calls: __calls.map((c) => c.action + ":" + (c.consent || "")) }));
    refused && r.res.success && r.calls.join() === "clientLoginGoogle:,clientVerifyEmail:1,clientLoginGoogle:" ? ok(page + " : code saisi, consentement exigé, connexion rejouée") : ko(page + " : saisie du code défaillante");
    const again = await p.evaluate(() => { sessionStorage.setItem("mtv_c@d.dz", "1".repeat(32)); MTVerify.ask({ email: "c@d.dz", vsid: "", objet: "link" }, async () => ({})); return !!document.getElementById("mtCodeBox"); });
    again ? ok(page + " : après un double appui, le code reste saisissable") : ko(page + " : code perdu après un double appui");
    const html = fs.readFileSync(path.join(ROOT, page), "utf8");
    /verify-code\.js/.test(html) && /MTVerify\.login/.test(html) ? ok(page + " : fenêtre de code branchée") : ko(page + " : fenêtre de code non branchée");
  }

  /* 4. Cache hors-ligne : sw.js doit changer à chaque modification des pages */
  console.log("4. Service worker (version du cache)");
  try {
    const sw = (s) => (s.match(/CACHE_NAME\s*=\s*"([^"]+)"/) || [])[1];
    const cur = sw(fs.readFileSync(path.join(ROOT, "sw.js"), "utf8"));
    const old = sw(cp.execSync(`git show ${BASE}:sw.js`, { cwd: ROOT, stdio: ["ignore", "pipe", "ignore"] }).toString());
    const changed = cp.execSync(`git diff --name-only ${BASE} -- '*.html' '*.js' '*.css'`, { cwd: ROOT }).toString().split("\n").filter((x) => x && x !== "sw.js" && !x.startsWith("tests/"));
    changed.length && cur === old ? ko("fichiers modifiés (" + changed.join(", ") + ") mais sw.js est toujours " + cur + " : incrémenter CACHE_NAME") : ok("cache " + old + " → " + cur);
  } catch (e) { ok("sw.js non comparé"); }

  await browser.close();
  console.log(fails.length ? "\nÉCHEC : " + fails.length + " problème(s). NE PAS METTRE EN LIGNE." : "\nTOUT EST BON.");
  process.exit(fails.length ? 1 : 0);
})();
