// La gara a premi della sfida: scadenza e premi in un posto solo (gioco, pagina delle dirette, regole).
// Per una nuova gara si cambiano qui data e premi, e la stessa data in src/gioco/dominio/classifica.js (chiude).
(function () {
'use strict';
const P = {
  attivo: true,
  evento: 'sfida',
  scadenza: '2026-12-11T20:00:00+01:00',
  quando: 'venerdì 11 dicembre alle 20:00',
  regole: '/gioco/regole/',
  premi: [
    { icona: '🚁', titolo: 'Ripresa drone gratis', testo: 'Per la tua azienda, il tuo locale o un evento, a Roma e provincia', per: '1° posto' },
    { icona: '🎖️', titolo: 'Patentino "Pilota d\'oro"', testo: 'Stampato in 3D con il tuo nome', per: 'gadget' },
    { icona: '🔑', titolo: 'Portachiavi drone', testo: 'Stampato in 3D con il logo Quota Zero', per: 'gadget' },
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
window.QZPremio = P;
})();
