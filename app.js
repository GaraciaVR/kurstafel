/* Kurstafel. Bewusst in älterem JavaScript, damit sie ab iOS 12 läuft. */
(function () {
  "use strict";
  var CFG = KURSTAFEL, COINS = CFG.coins, SIGN = { eur: "€", usd: "$" };
  var REST = "https://api.coingecko.com/api/v3/", WS_URL = "wss://ws.kraken.com/v2";
  function $(id) { return document.getElementById(id); }
  function load(k, d) { try { var v = JSON.parse(localStorage.getItem("kt_" + k)); return v === null ? d : v; } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem("kt_" + k, JSON.stringify(v)); } catch (e) {} }

  var bySym = {}, byKraken = {};
  var ALL = { krypto: CFG.coins, aktien: CFG.aktien || [] };
  ALL.krypto.forEach(function (c) { c.id = c.kuerzel; });
  ALL.aktien.forEach(function (c) { c.id = "A_" + c.kuerzel; c.stock = true; });
  ALL.krypto.concat(ALL.aktien).forEach(function (c) { bySym[c.id] = c; if (c.kraken) byKraken[c.kraken] = c; });
  var group = load("group", "krypto"); if (!ALL[group] || !ALL[group].length) group = "krypto";
  var picked = { krypto: load("coin", CFG.startCoin), aktien: load("aktie", "A_" + CFG.startAktie) }, sel;
  function useGroup() {
    COINS = ALL[group]; sel = picked[group];
    if (!bySym[sel] || COINS.indexOf(bySym[sel]) < 0) sel = COINS[0].id;
  }
  useGroup();
  var eurusd = load("eurusd", 0);           // Dollar je Euro, für Aktien in Euro
  var cur = load("cur", CFG.startWaehrung); if (!SIGN[cur]) cur = "eur";
  var days = load("days", 1), chartMode = load("chart", false);
  var prices = load("prices", {});          // prices[BTC].eur = {p, chg, t, live}
  var charts = {}, failed = {}, busy = {}, cursor = null;
  var liveOK = false;
  var alarms = load("alarms", []);          // {id, cur, v, up}
  var favs = load("favs", {}), rotating = load("rotate", false);
  // Titel einer Liste, für die Kurse gebraucht werden: alle der offenen Liste, sonst nur die mit Alarm
  function wanted(g) {
    return g === group ? ALL[g] : ALL[g].filter(function (c) { return alarms.some(function (a) { return a.id === c.id; }); });
  }

  /* ---------- Zahlen ---------- */
  function digits(p) {
    if (p >= 10000) return 0;
    if (p >= 1) return 2;
    if (p <= 0) return 2;
    return Math.min(8, 3 - Math.floor(Math.log(p) / Math.LN10));
  }
  function num(p, d) { return p.toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d }); }
  function money(p, c) { return num(p, digits(p)) + "\u00a0" + SIGN[c]; }
  function pct(v) { return (v > 0 ? "+" : v < 0 ? "−" : "") + num(Math.abs(v), 2) + "\u00a0%"; }
  function two(n) { return (n < 10 ? "0" : "") + n; }
  function clock(t) { var d = new Date(t); return two(d.getHours()) + ":" + two(d.getMinutes()); }
  function get(sym, c) { return prices[sym] && prices[sym][c]; }
  function put(sym, c, p, chg, live) {
    if (!(p > 0)) return;
    if (!prices[sym]) prices[sym] = {};
    prices[sym][c] = { p: p, chg: chg, t: Date.now(), live: live };
    checkAlarms(sym, c, p);
    queue();
  }

  function putStock(c, last, bid, ask, chg) {
    // Bei selten gehandelten Titeln liegt der letzte Kurs oft daneben: auf die aktuelle Spanne begrenzen
    var before = chg == null ? null : last / (1 + chg / 100), p = last;
    if (bid > 0 && ask > bid && ask / bid < 1.03) p = Math.min(ask, Math.max(bid, last));
    var g = before ? (p / before - 1) * 100 : null;
    put(c.id, "usd", p, g, liveOK);
    if (eurusd) put(c.id, "eur", p / eurusd, g, liveOK);
  }

  /* ---------- Echtzeit: Kraken ---------- */
  var ws = null, wsLast = 0, wsWait = 2000, wsTimer = null;
  function connect() {
    clearTimeout(wsTimer);
    if (ws) { ws.onclose = ws.onmessage = ws.onerror = null; try { ws.close(); } catch (e) {} }
    liveOK = false;
    var list = [], stocks = [];
    wanted("krypto").forEach(function (c) { if (c.kraken) list.push(c.kraken + "/EUR", c.kraken + "/USD"); });
    wanted("aktien").forEach(function (c) { stocks.push(c.kraken + "/USD"); });
    if (!list.length && !stocks.length) return;
    wsLast = Date.now();
    try { ws = new WebSocket(WS_URL); } catch (e) { return retry(); }
    ws.onopen = function () {
      function sub(s, how) { ws.send(JSON.stringify({ method: "subscribe", params: { channel: "ticker", symbol: s, event_trigger: how } })); }
      if (stocks.length) { sub(["EUR/USD"], "trades"); sub(stocks, "bbo"); }
      if (list.length) sub(list, "trades");
    };
    ws.onmessage = function (e) {
      wsLast = Date.now();
      var m; try { m = JSON.parse(e.data); } catch (x) { return; }
      if (m.channel === "ohlc" && m.type === "snapshot" && m.data && ohlcWait) return ohlcWait(m.data);
      if (m.channel !== "ticker" || !m.data) return;
      if (m.data[0] && m.data[0].symbol === "EUR/USD") { eurusd = m.data[0].last; save("eurusd", eurusd); return; }
      liveOK = true; wsWait = 2000;
      m.data.forEach(function (d) {
        var s = d.symbol.split("/"), c = byKraken[s[0]], k = s[1].toLowerCase();
        if (c && c.stock) putStock(c, d.last, d.bid, d.ask, d.change_pct);
        else if (c && SIGN[k]) put(c.id, k, d.last, d.change_pct, true);
      });
    };
    ws.onclose = retry;
  }
  function retry() {
    liveOK = false; queue();
    clearTimeout(wsTimer);
    wsTimer = setTimeout(connect, wsWait);
    wsWait = Math.min(60000, wsWait * 2);
  }
  setInterval(function () { if (Date.now() - wsLast > 20000 && ws && ws.readyState < 2) { ws.onclose = null; retry(); } }, 5000);

  /* ---------- Minutenkurse und Charts: CoinGecko ---------- */
  function getJSON(url, ok, bad) {
    var x = new XMLHttpRequest();
    x.open("GET", url); x.timeout = 15000;
    x.onload = function () {
      var j; if (x.status !== 200) return bad();
      try { j = JSON.parse(x.responseText); } catch (e) { return bad(); }
      ok(j);
    };
    x.onerror = x.ontimeout = bad;
    x.send();
  }
  // Aktien ohne Live-Verbindung: Kurse direkt abfragen
  function pollStocks() {
    if (document.hidden || !wanted("aktien").length || liveOK) return;
    getJSON("https://api.kraken.com/0/public/Ticker?pair=EURUSD", function (j) {
      for (var n in j.result) { eurusd = +j.result[n].c[0]; save("eurusd", eurusd); }
    }, function () {});
    getJSON("https://api.kraken.com/0/public/Ticker?asset_class=tokenized_asset&pair=" + ALL.aktien.map(function (c) { return c.kraken + "USD"; }).join(","), function (j) {
      if (liveOK) return;
      for (var n in j.result) {
        var c = byKraken[n.slice(0, -3)], d = j.result[n];
        if (c) putStock(c, +d.c[0], +d.b[0], +d.a[0], (d.c[0] / d.o - 1) * 100);
      }
    }, queue);
  }
  function poll() {
    if (document.hidden || !wanted("krypto").length) return;
    var ids = ALL.krypto.map(function (c) { return c.coingecko; }).join(",");
    getJSON(REST + "simple/price?ids=" + ids + "&vs_currencies=eur,usd&include_24hr_change=true", function (j) {
      ALL.krypto.forEach(function (c) {
        var d = j[c.coingecko]; if (!d) return;
        ["eur", "usd"].forEach(function (k) {
          var old = get(c.id, k);
          if (liveOK && old && old.live) return;      // Echtzeitkurs hat Vorrang
          put(c.id, k, d[k], d[k + "_24h_change"], false);
        });
      });
      save("prices", prices);
    }, queue);
  }
  function key() { return sel + "_" + cur + "_" + (chartMode ? days : 1); }
  /* Charts: zuerst Kraken direkt, dann Kraken über die Live-Verbindung, zuletzt CoinGecko.
     Kerze = [Zeit, Eröffnung, Hoch, Tief, Schluss]; step = Kerzenlänge in ms (nur Kraken) */
  var KR = { 1: [30, 48], 7: [240, 42], 30: [240, 180], 365: [10080, 52] };   // [Minuten, Anzahl]
  var ohlcWait = null;
  function fromKraken(c, k, dd, ok, bad, o) {
    o = o || KR[dd];
    var pair = (c.kraken === "BTC" ? "XBT" : c.kraken) + (c.stock ? "USD" : k.toUpperCase());
    getJSON("https://api.kraken.com/0/public/OHLC?" + (c.stock ? "asset_class=tokenized_asset&" : "") + "pair=" + pair + "&interval=" + o[0], function (j) {
      var res = j.result || {}, list = null;
      for (var n in res) if (n !== "last") list = res[n];
      if (list && o === KR[365] && list.length < 15) return fromKraken(c, k, dd, ok, bad, [1440, 365]);  // junge Titel: Tageskerzen
      if (!list || list.length < 2) return bad();
      ok(list.slice(-o[1]).map(function (e) { return [e[0] * 1000, +e[1], +e[2], +e[3], +e[4]]; }), o[0] * 60000);
    }, bad);
  }
  function fromSocket(c, k, dd, ok, bad) {
    if (!ws || ws.readyState !== 1 || ohlcWait) return bad();
    var o = KR[dd], par = { channel: "ohlc", symbol: [c.kraken + "/" + (c.stock ? "USD" : k.toUpperCase())], interval: o[0] };
    function done(list) {
      clearTimeout(tm); ohlcWait = null;
      try { ws.send(JSON.stringify({ method: "unsubscribe", params: par })); } catch (e) {}
      if (!list || list.length < (c.stock ? 2 : o[1] * 0.7)) return bad();
      ok(list.slice(-o[1]), o[0] * 60000);
    }
    var tm = setTimeout(done, 6000);
    ohlcWait = function (data) {
      if (!data[0] || data[0].symbol !== par.symbol[0] || data[0].interval !== o[0]) return;
      done(data.map(function (e) { return [Date.parse(e.interval_begin.slice(0, 19) + "Z"), e.open, e.high, e.low, e.close]; }));
    };
    ws.send(JSON.stringify({ method: "subscribe", params: par }));
  }
  function fromGecko(c, k, dd, ok, bad) {
    getJSON(REST + "coins/" + c.coingecko + "/ohlc?vs_currency=" + k + "&days=" + dd, function (j) {
      if (!j || !j.length) return bad();
      ok(j, 0);
    }, bad);
  }
  function needChart() {
    var k = key(), c = charts[k] || (charts[k] = load("c_" + k, null));
    if (busy[k] || (c && Date.now() - c.t < 300000) || Date.now() - (failed[k] || 0) < 60000) return;
    busy[k] = true;
    var coin = bySym[sel], cc = cur, dd = chartMode ? days : 1;
    var way = coin.stock ? [fromKraken, fromSocket] : coin.kraken ? [fromKraken, fromSocket, fromGecko] : [fromGecko];
    (function next() {
      var f = way.shift();
      if (!f) { busy[k] = false; failed[k] = Date.now(); return queue(); }
      f(coin, cc, dd, function (list, step) {
        busy[k] = false; delete failed[k];
        charts[k] = { t: Date.now(), d: list, step: step }; save("c_" + k, charts[k]); queue();
      }, next);
    })();
  }
  var chartTimer;
  function chartSoon() { clearTimeout(chartTimer); chartTimer = setTimeout(needChart, 350); }

  /* ---------- Anzeige ---------- */
  var pending = false, lastFit = "";
  function queue() { if (!pending) { pending = true; setTimeout(function () { pending = false; draw(); }, 250); } }
  function text(el, s) { if (el.textContent !== s) el.textContent = s; }
  function fit(s) {
    // Schriftgröße so wählen, dass der Kurs die Fläche füllt; nur bei neuer Länge neu messen
    var box = $("pricebox"), el = $("price"), f = s.length + "|" + sel + cur + box.clientWidth + "x" + box.clientHeight;
    if (f === lastFit) return; lastFit = f;
    el.style.fontSize = "100px";
    var pad = parseFloat(getComputedStyle(box).paddingLeft) * 2;
    var w = (box.clientWidth - pad) * 0.98 / el.offsetWidth, h = box.clientHeight / 100;
    el.style.fontSize = Math.floor(100 * Math.min(w, h)) + "px";
  }
  function draw() {
    var q = get(sel, cur), o = cur === "eur" ? "usd" : "eur", q2 = get(sel, o);
    text($("sym"), bySym[sel].kuerzel); text($("name"), bySym[sel].name);
    var s = q ? money(q.p, cur) : "…";
    text($("price"), s); fit(s);
    text($("chg"), q && q.chg != null ? (q.chg >= 0 ? "▲ " : "▼ ") + pct(q.chg) : "");
    text($("other"), q2 ? money(q2.p, o) : "");
    document.body.className = (q && q.chg != null ? (q.chg >= 0 ? "up" : "down") : "flat") + (chartMode ? " chart" : "");
    COINS.forEach(function (c) {
      var p = get(c.id, cur);
      c.el.className = c.id === sel ? "on" : "";
      text(c.i, p && p.chg != null ? pct(p.chg) : "–");
    });
    var st;
    if (!q) st = "Warte auf Kurse …";
    else if (q.live && liveOK) st = "Live, " + clock(wsLast) + " Uhr";
    else if (Date.now() - q.t < 180000) st = "Stand " + clock(q.t) + " Uhr, etwa jede Minute neu";
    else st = "Keine Verbindung, letzter Kurs von " + clock(q.t) + " Uhr";
    text($("status"), st);
    drawChart(q);
  }

  function drawChart(q) {
    var cv = $("chart"), W = cv.clientWidth, H = cv.clientHeight, r = window.devicePixelRatio || 1;
    if (!W || !H) return;
    if (cv.width !== Math.round(W * r) || cv.height !== Math.round(H * r)) { cv.width = Math.round(W * r); cv.height = Math.round(H * r); }
    var g = cv.getContext("2d"); g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, W, H);
    var k = key(), c = charts[k];
    text($("msg"), c ? "" : failed[k] ? "Chart gerade nicht verfügbar. Neuer Versuch in einer Minute." : "Chart wird geladen …");
    if (!c) return;
    var d = c.d.slice();
    if (bySym[sel].stock && cur === "eur") {           // Aktiencharts kommen in Dollar: zum heutigen Kurs umrechnen
      if (!eurusd) return;
      d = d.map(function (e) { return [e[0], e[1] / eurusd, e[2] / eurusd, e[3] / eurusd, e[4] / eurusd]; });
    }
    var lastC = d[d.length - 1];
    // laufende Kerze mit dem aktuellen Kurs
    if (q && c.step && q.t < lastC[0] + c.step) d[d.length - 1] = [lastC[0], lastC[1], Math.max(lastC[2], q.p), Math.min(lastC[3], q.p), q.p];
    else if (q && q.t > lastC[0]) d.push([q.t, lastC[4], Math.max(lastC[4], q.p), Math.min(lastC[4], q.p), q.p]);
    var lo = Infinity, hi = -Infinity, n = d.length, i;
    for (i = 0; i < n; i++) { lo = Math.min(lo, d[i][3]); hi = Math.max(hi, d[i][2]); }
    if (hi === lo) { hi *= 1.001; lo *= 0.999; }
    var ink = "#f3f8f6", soft = "rgba(243,248,246,.74)", line = "rgba(243,248,246,.16)";
    var R = chartMode ? 104 : 0, B = chartMode ? 28 : 6, T = chartMode ? 14 : 6, L = chartMode ? 28 : 0;
    if (chartMode && W < 700) { R = 98; L = 12; }
    var pw = W - L - R, ph = H - T - B, step = pw / n;
    function X(i) { return L + step * (i + 0.5); }
    function Y(v) { return T + (hi - v) / (hi - lo) * ph; }
    var fam = "-apple-system,Roboto,sans-serif";

    if (!chartMode) {
      g.beginPath();
      for (i = 0; i < n; i++) g.lineTo(n > 1 ? i / (n - 1) * W : 0, Y(d[i][4]));
      g.lineWidth = 3; g.lineJoin = "round"; g.strokeStyle = ink; g.stroke();
      g.lineTo(W, H); g.lineTo(0, H); g.closePath(); g.fillStyle = "rgba(243,248,246,.10)"; g.fill();
      return;
    }
    // Preisachse mit runden Werten
    var raw = (hi - lo) / Math.max(2, Math.floor(ph / 62)), mag = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10)), m = raw / mag;
    var st = (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * mag;
    var dg = Math.max(0, Math.min(10, -Math.floor(Math.log(st) / Math.LN10 + 1e-9)));
    var yNow = q ? Y(q.p) : -99;
    g.font = "15px " + fam; g.textBaseline = "middle"; g.textAlign = "left"; g.lineWidth = 1;
    for (var v = Math.ceil(lo / st) * st; v <= hi; v += st) {
      var y = Math.round(Y(v)) + 0.5;
      g.strokeStyle = line; g.beginPath(); g.moveTo(L, y); g.lineTo(W - R, y); g.stroke();
      if (Math.abs(y - yNow) > 22) { g.fillStyle = soft; g.fillText(num(v, dg), W - R + 10, y); }
    }
    // Zeitachse
    g.textAlign = "center"; g.fillStyle = soft;
    var ticks = Math.max(2, Math.floor(pw / 130));
    for (var j = 0; j < ticks; j++) {
      i = Math.floor((j + 0.5) * n / ticks); var t = new Date(d[i][0]);
      g.fillText(days === 1 ? clock(d[i][0]) : days === 365 && d[n - 1][0] - d[0][0] > 1e10 ? two(t.getMonth() + 1) + "/" + t.getFullYear() : t.getDate() + "." + (t.getMonth() + 1) + ".", X(i), H - B / 2);
    }
    // Kerzen: steigend hohl, fallend gefüllt
    var bw = Math.max(2, Math.min(22, step * 0.66));
    for (i = 0; i < n; i++) {
      var up = d[i][4] >= d[i][1], x = X(i), a = Y(Math.max(d[i][1], d[i][4])), b = Y(Math.min(d[i][1], d[i][4])), bh = Math.max(1.5, b - a);
      g.strokeStyle = g.fillStyle = up ? "#7ff0be" : "#ffa79b"; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(x, Y(d[i][2])); g.lineTo(x, a); g.moveTo(x, b); g.lineTo(x, Y(d[i][3])); g.stroke();
      if (up && bw > 5) g.strokeRect(x - bw / 2 + .75, a, bw - 1.5, bh); else g.fillRect(x - bw / 2, a, bw, bh);
    }
    function tag(y, s) {
      y = Math.max(14, Math.min(H - 14, y));
      g.fillStyle = ink; g.fillRect(W - R + 2, y - 14, R - 2, 28);
      g.fillStyle = getComputedStyle(document.body).getPropertyValue("--ground"); g.font = "600 16px " + fam; g.textAlign = "left"; g.fillText(s, W - R + 10, y + 1);
    }
    alarms.forEach(function (a) {
      if (a.id !== sel || a.cur !== cur || a.v < lo || a.v > hi) return;
      var ay = Y(a.v); g.strokeStyle = g.fillStyle = "#ffd84a"; g.lineWidth = 1.5; g.beginPath(); g.moveTo(L, ay); g.lineTo(W - R, ay); g.stroke();
      g.font = "600 15px " + fam; g.textAlign = "left"; g.fillText("Alarm " + num(a.v, digits(a.v)), L + 6, ay - 11);
    });
    if (q) {
      g.setLineDash([4, 4]); g.strokeStyle = ink; g.lineWidth = 1; g.beginPath(); g.moveTo(L, yNow); g.lineTo(W - R, yNow); g.stroke(); g.setLineDash([]);
      tag(yNow, num(q.p, digits(q.p)));
    }
    if (cursor !== null) {
      i = Math.max(0, Math.min(n - 1, Math.floor((cursor - L) / step)));
      var e = d[i], z = new Date(e[0]), xx = X(i);
      g.strokeStyle = ink; g.lineWidth = 1; g.beginPath(); g.moveTo(xx, T); g.lineTo(xx, H - B); g.stroke();
      var l1 = z.getDate() + "." + (z.getMonth() + 1) + "." + (days === 365 ? z.getFullYear() : " " + clock(e[0]) + " Uhr") + "   " + money(e[4], cur);
      var l2 = "Hoch " + num(e[2], digits(e[2])) + "   Tief " + num(e[3], digits(e[3]));
      g.font = "600 16px " + fam; var tw = Math.max(g.measureText(l1).width, g.measureText(l2).width) + 24;
      var bx = Math.max(L, Math.min(W - R - tw, xx - tw / 2));
      g.fillStyle = ink; g.fillRect(bx, 0, tw, 52);
      g.fillStyle = "#14201c"; g.textAlign = "left"; g.fillText(l1, bx + 12, 16); g.font = "15px " + fam; g.fillText(l2, bx + 12, 37);
    }
  }

  /* ---------- Kursalarm ---------- */
  var ringing = [], blinkTimer;
  function saveAlarms() { save("alarms", alarms); }
  function checkAlarms(id, c, p) {
    var hit = alarms.filter(function (a) { return a.id === id && a.cur === c && (a.up ? p >= a.v : p <= a.v); });
    if (!hit.length) return;
    alarms = alarms.filter(function (a) { return hit.indexOf(a) < 0; }); saveAlarms();
    hit.forEach(function (a) { ringing.push({ id: id, s: bySym[id].name + (a.up ? " über " : " unter ") + money(a.v, c) }); });
    $("atext").textContent = ringing.slice(-4).map(function (r) { return r.s; }).join("\n");
    $("alarm").hidden = false; $("alarm").className = "blink";
    clearTimeout(blinkTimer); blinkTimer = setTimeout(function () { $("alarm").className = ""; }, 120000);  // danach ruhig stehen lassen
    if (!$("panel").hidden) fillPanel();
    mark();
  }
  $("alarm").addEventListener("click", function () {
    var r = ringing[ringing.length - 1]; ringing = []; $("alarm").hidden = true; clearTimeout(blinkTimer);
    if (r) { closePanel(); show(r.id); }
  });
  function show(id) {                       // Titel zeigen, bei Bedarf Liste wechseln
    var g = bySym[id].stock ? "aktien" : "krypto";
    sel = id; if (g !== group) { picked[g] = id; setGroup(g); } else change();
  }
  function parse(s, near) {                 // "45.000", "0,75" und "0.75" verstehen
    s = s.replace(/[^0-9.,]/g, "");
    if (s.indexOf(",") >= 0) return parseFloat(s.replace(/\./g, "").replace(",", "."));
    var a = parseFloat(s), b = parseFloat(s.replace(/\./g, ""));
    if (!(a > 0) || a === b || !near) return b;
    return Math.abs(Math.log(a / near)) < Math.abs(Math.log(b / near)) ? a : b;
  }
  function fillPanel() {
    var q = get(sel, cur), c = bySym[sel], ul = $("plist");
    text($("ptitle"), "Kursalarm für " + c.name);
    text($("pnow"), q ? "Aktuell " + money(q.p, cur) : "Noch kein Kurs geladen");
    ul.textContent = "";
    alarms.forEach(function (a) {
      if (a.id !== sel) return;
      var li = document.createElement("li"), s = document.createElement("span"), b = document.createElement("button");
      s.textContent = (a.up ? "über " : "unter ") + money(a.v, a.cur); b.textContent = "Löschen"; b.className = "btn";
      b.addEventListener("click", function () { alarms = alarms.filter(function (x) { return x !== a; }); saveAlarms(); fillPanel(); change(); });
      li.appendChild(s); li.appendChild(b); ul.appendChild(li);
    });
    $("fav").checked = !!favs[sel];
    text($("pfav").lastChild, c.kuerzel + " beim automatischen Wechsel zeigen. Ohne Auswahl laufen alle Titel der Liste durch.");
  }
  function closePanel() { $("panel").hidden = true; $("pinput").blur(); }
  $("bell").addEventListener("click", function () { $("pinput").value = ""; text($("phint"), ""); fillPanel(); $("panel").hidden = false; });
  $("pclose").addEventListener("click", closePanel);
  $("panel").addEventListener("click", function (e) { if (e.target === this) closePanel(); });
  $("quick").addEventListener("click", function (e) {
    var v = e.target.getAttribute("data-p"), q = get(sel, cur); if (!v || !q) return;
    var t = q.p * (1 + v / 100); $("pinput").value = num(t, digits(t));
  });
  $("pform").addEventListener("submit", function (e) {
    e.preventDefault();
    var q = get(sel, cur), v = q && parse($("pinput").value, q.p);
    if (!q) return text($("phint"), "Warte, bis ein Kurs geladen ist.");
    if (!(v > 0)) return text($("phint"), "Gib einen Kurs ein, zum Beispiel " + num(q.p * 1.05, digits(q.p)) + ".");
    if (v === q.p) return text($("phint"), "Das ist der aktuelle Kurs. Wähle eine Marke darüber oder darunter.");
    alarms.push({ id: sel, cur: cur, v: v, up: v > q.p }); saveAlarms();
    $("pinput").value = ""; $("pinput").blur();
    text($("phint"), "Alarm gesetzt: " + (v > q.p ? "über " : "unter ") + money(v, cur));
    fillPanel(); change();
  });
  $("fav").addEventListener("change", function () { if (this.checked) favs[sel] = 1; else delete favs[sel]; save("favs", favs); });

  /* ---------- Automatischer Wechsel ---------- */
  var nextAt = 0, PACE = Math.max(5, CFG.wechselSekunden || 30) * 1000;
  setInterval(function () {
    if (!rotating || document.hidden || Date.now() < nextAt) return;
    if (!$("panel").hidden || !$("alarm").hidden || cursor !== null) return;
    nextAt = Date.now() + PACE;
    var l = COINS.filter(function (c) { return favs[c.id]; }); if (!l.length) l = COINS;
    var i = l.indexOf(bySym[sel]); sel = l[(i + 1) % l.length].id; change();
  }, 1000);
  $("rotate").addEventListener("click", function () { rotating = !rotating; save("rotate", rotating); nextAt = Date.now() + PACE; mark(); });
  // Wer das iPad bedient, hat zwei Minuten Ruhe, bevor es weiterläuft
  document.addEventListener("click", function (e) { if (!$("rotate").contains(e.target)) nextAt = Date.now() + 120000; }, true);

  /* ---------- Bedienung ---------- */
  function mark() {
    [].forEach.call($("cur").children, function (b) { b.className = b.getAttribute("data-c") === cur ? "on" : ""; b.setAttribute("aria-pressed", b.className === "on"); });
    [].forEach.call($("range").children, function (b) { b.className = +b.getAttribute("data-d") === days ? "on" : ""; b.setAttribute("aria-pressed", b.className === "on"); });
    [].forEach.call($("group").children, function (b) { b.className = b.getAttribute("data-g") === group ? "on" : ""; b.setAttribute("aria-pressed", b.className === "on"); });
    $("rotate").className = rotating ? "tool on" : "tool"; $("rotate").setAttribute("aria-pressed", rotating);
    var has = alarms.some(function (a) { return a.id === sel; });
    $("bell").className = has ? "tool on" : "tool"; $("bell").setAttribute("aria-pressed", has);
    $("candle").className = chartMode ? "tool on" : "tool"; $("candle").setAttribute("aria-pressed", chartMode);
  }
  function change() {
    picked[group] = sel; save("group", group); save("coin", picked.krypto); save("aktie", picked.aktien); save("cur", cur); save("days", days); save("chart", chartMode);
    var k = key(); if (!charts[k]) charts[k] = load("c_" + k, null);
    cursor = null; mark(); draw(); draw(); chartSoon();   // zweites Mal: Layout hat sich evtl. geändert
  }
  function buildList() {
   $("coins").textContent = "";
   COINS.forEach(function (c) {
    c.el = document.createElement("button"); c.el.setAttribute("aria-label", c.name);
    var b = document.createElement("b"); b.textContent = c.kuerzel; c.i = document.createElement("i");
    c.el.appendChild(b); c.el.appendChild(c.i); $("coins").appendChild(c.el);
    c.el.addEventListener("click", function () { sel = c.id; change(); });
   });
   text($("source"), group === "aktien" ? "Daten: Kraken, Token auf Aktien (xStocks)" : "Daten: Kraken und CoinGecko");
  }
  $("group").style.display = ALL.aktien.length ? "" : "none";
  $("group").addEventListener("click", function (e) {
    var v = e.target.getAttribute("data-g"); if (!v || v === group) return;
    setGroup(v);
  });
  function setGroup(v) { group = v; useGroup(); buildList(); wsWait = 2000; change(); connect(); poll(); pollStocks(); }
  $("cur").addEventListener("click", function (e) { var v = e.target.getAttribute("data-c"); if (v) { cur = v; change(); } });
  $("range").addEventListener("click", function (e) { var v = e.target.getAttribute("data-d"); if (v) { days = +v; change(); } });
  $("candle").addEventListener("click", function () { chartMode = !chartMode; change(); });
  var cv = $("chart");
  function move(x) { if (chartMode) { cursor = x - cv.getBoundingClientRect().left; drawChart(get(sel, cur)); } }
  function end() { cursor = null; drawChart(get(sel, cur)); }
  cv.addEventListener("touchstart", function (e) { move(e.touches[0].clientX); });
  cv.addEventListener("touchmove", function (e) { e.preventDefault(); move(e.touches[0].clientX); }, { passive: false });
  cv.addEventListener("touchend", end); cv.addEventListener("touchcancel", end);
  cv.addEventListener("mousemove", function (e) { move(e.clientX); }); cv.addEventListener("mouseleave", end);
  window.addEventListener("resize", function () { setTimeout(draw, 100); });
  document.addEventListener("visibilitychange", function () { if (!document.hidden) { wsWait = 2000; connect(); poll(); chartSoon(); } });
  window.addEventListener("online", function () { wsWait = 2000; connect(); poll(); });

  buildList(); change(); connect(); poll(); pollStocks();
  setInterval(poll, 60000); setInterval(pollStocks, 20000);
  setInterval(function () { if (!document.hidden) needChart(); }, 5000);
  setInterval(function () { draw(); save("prices", prices); }, 30000);

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js")["catch"](function () {});
})();
