// La gara a premi della sfida: scadenza e premi in un posto solo (gioco, pagina delle dirette, regole).
// Per una nuova gara si cambiano qui data e premi, e la stessa data in src/gioco/dominio/classifica.js (chiude).
(function () {
'use strict';
const P = {
  attivo: false,   // gara e premio tolti dal sito il 9 dic 2026: per riattivarli mettere true (e rimettere chiude in src/gioco/dominio/classifica.js)
  evento: 'sfida',
  scadenza: '2026-12-11T20:00:00+01:00',
  quando: 'venerdì 11 dicembre alle 20:00',
  regole: '/gioco/regole/',   // pagina eliminata il 9 dic 2026: da rifare prima di riattivare una gara
  premi: [
    { icona: '🚁', titolo: 'Ripresa drone gratis', testo: 'Video montato e foto dall’alto per una festa, uno shooting, la tua barca o la tua azienda. Roma e provincia.', per: '1° posto' },
  ],
  social: [
    { nome: 'Instagram', url: 'https://www.instagram.com/quota.zero.drone/', chiave: 'qz_segue_ig' },
    { nome: 'TikTok', url: 'https://www.tiktok.com/@quota.zero', chiave: 'qz_segue_tt' },
  ],
};
P.fine = () => new Date(P.scadenza).getTime();
P.aperta = () => P.attivo && Date.now() < P.fine();
// "mancano 12 g 4 h" oppure "mancano 3 h 20 min"
P.manca = () => {
  const s = Math.max(0, Math.floor((P.fine() - Date.now()) / 1000)), g = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  return g ? g + ' g ' + h + ' h' : h ? h + ' h ' + m + ' min' : m + ' min ' + (s % 60) + ' s';
};
// giorni, ore, minuti, secondi che mancano (per le caselle del conto alla rovescia)
P.parti = () => { const t = Math.max(0, Math.floor((P.fine() - Date.now()) / 1000)); return { g: Math.floor(t / 86400), h: Math.floor(t % 86400 / 3600), m: Math.floor(t % 3600 / 60), s: t % 60 }; };
const due = n => String(n).padStart(2, '0');
// caselle: <span><b>12</b>g</span> ...
P.caselle = (lunghe) => { const p = P.parti(), n = lunghe ? ['giorni', 'ore', 'min', 'sec'] : ['g', 'h', 'm', 's']; return [[p.g, n[0]], [due(p.h), n[1]], [due(p.m), n[2]], [due(p.s), n[3]]].map(x => '<span><b>' + x[0] + '</b>' + x[1] + '</span>').join(''); };
window.QZPremio = P;
// su qualsiasi pagina: [data-qz-conto] diventa il conto alla rovescia, [data-qz-premio] sparisce a gara chiusa
function avvia() {
  // gli elementi si cercano a ogni giro: alcune pagine ridisegnano il contenuto dopo il caricamento
  const nascondi = () => document.querySelectorAll('[data-qz-premio]').forEach(e => { e.hidden = true; e.style.display = 'none'; });
  const t = () => { if (!P.aperta()) { nascondi(); return; } document.querySelectorAll('[data-qz-conto]').forEach(e => { const c = P.caselle(e.dataset.qzConto === 'lungo'); if (e.innerHTML !== c) e.innerHTML = c; }); };
  // a gara chiusa o spenta si continua a controllare: se la pagina ridisegna il blocco dopo il caricamento, rispunta e va nascosto di nuovo
  t(); setInterval(t, P.aperta() ? 1000 : 500);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', avvia); else avvia();
})();
