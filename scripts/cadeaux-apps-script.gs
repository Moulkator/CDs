/** @OnlyCurrentDoc */
/* Réservations de cadeaux de La Moulkothèque — à coller dans Extensions > Apps Script d'un Google Sheet,
   puis Déployer > Nouveau déploiement > Application web (Exécuter en tant que : moi ; Accès : tout le monde).
   Colonnes : id | album (brouillé) | prénom (brouillé) | date | code d'annulation.
   Remise à zéro automatique : les réservations faites avant le dernier 15 février sont effacées. */
var FEUILLE = 'Réservations';
var MAX_LIGNES = 300;   // garde-fou contre le remplissage abusif

function feuille_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName(FEUILLE) || ss.insertSheet(FEUILLE);
}
function limite_() {
  var n = new Date(), c = new Date(n.getFullYear(), 1, 15);
  if (n < c) c = new Date(n.getFullYear() - 1, 1, 15);
  return c.getTime();
}
function lire_(s) {
  if (s.getLastRow() < 1) return [];
  return s.getRange(1, 1, s.getLastRow(), 5).getValues().filter(function (r) { return r[0]; });
}
function ecrire_(s, rows) {
  s.clearContents();
  if (rows.length) s.getRange(1, 1, rows.length, 5).setValues(rows);
}
function doGet(e) {
  var p = (e && e.parameter) || {}, res = { ok: true };
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var s = feuille_(), rows = lire_(s), lim = limite_(), avant = rows.length;
    rows = rows.filter(function (r) { return Number(r[3]) >= lim; });
    var change = rows.length !== avant;
    if (p.action === 'add' && p.id && p.k) {
      if (rows.some(function (r) { return r[1] === p.k; })) { res.ok = false; res.deja = true; }
      else if (rows.length >= MAX_LIGNES || String(p.k).length > 300 || String(p.n || '').length > 120) { res.ok = false; res.plein = true; }
      else { rows.push([String(p.id), String(p.k), String(p.n || ''), Date.now(), String(p.s || '')]); change = true; }
    }
    if (p.action === 'del' && p.id) {
      var n = rows.length;
      rows = rows.filter(function (r) { return !(r[0] === p.id && r[4] === p.s); });
      change = change || rows.length !== n;
    }
    if (change) ecrire_(s, rows);
    res.list = rows.map(function (r) { return { id: r[0], k: r[1], n: r[2] }; });
  } finally {
    lock.releaseLock();
  }
  var txt = JSON.stringify(res), cb = String(p.callback || '').replace(/[^\w.$]/g, '');
  return cb
    ? ContentService.createTextOutput(cb + '(' + txt + ')').setMimeType(ContentService.MimeType.JAVASCRIPT)
    : ContentService.createTextOutput(txt).setMimeType(ContentService.MimeType.JSON);
}
