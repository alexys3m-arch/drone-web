// Minigiochi: regole del punteggio, classifica dell'evento e contratto HTTP di /api/classifica.
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const P = require('../public/gioco/punteggio');
const { normalizzaIniziali, valutaPartita, EVENTI } = require('../src/gioco/dominio/classifica');
const { registraPunteggio, leggiClassifica } = require('../src/gioco/applicazione/classifica');
const { coppie } = require('../src/gioco/infrastruttura/classifica-kv');

// ---------- KV finto con insiemi ordinati, contatori e scadenze ----------
const db = { z: {}, n: {}, h: {}, falliscono: false };
const kvFinto = {
  async zadd(k, { score, member }) { if (db.falliscono) throw new Error('kv giu'); (db.z[k] = db.z[k] || new Map()).set(member, score); return 1; },
  async zrange(k, a, b, o) {
    const arr = [...(db.z[k] || new Map())].sort((x, y) => o && o.rev ? y[1] - x[1] : x[1] - y[1]).slice(a, b + 1);
    return o && o.withScores ? arr.flat() : arr.map(x => x[0]);
  },
  async zcount(k, min) { const v = parseFloat(String(min).replace('(', '')); return [...(db.z[k] || new Map()).values()].filter(s => s > v).length; },
  async zcard(k) { return (db.z[k] || new Map()).size; },
  async zremrangebyrank(k, a, b) {
    const m = db.z[k]; if (!m) return 0; const asc = [...m].sort((x, y) => x[1] - y[1]); const fine = b < 0 ? asc.length + b : b;
    asc.slice(a, fine + 1).forEach(([mm]) => m.delete(mm)); return 0;
  },
  async incr(k) { db.n[k] = (db.n[k] || 0) + 1; return db.n[k]; },
  async expire() { return 1; },
  async hincrby(k, f, n) { if (db.falliscono) throw new Error('kv giu'); const h = (db.h[k] = db.h[k] || {}); h[f] = (h[f] || 0) + n; return h[f]; },
  async hgetall(k) { return db.h[k] ? { ...db.h[k] } : null; },
};
const caricaOriginale = Module._load;
Module._load = function (richiesta, ...resto) {
  if (richiesta === '@vercel/kv') return { kv: kvFinto };
  return caricaOriginale.call(this, richiesta, ...resto);
};
const api = require('../api/classifica');
function risposta() {
  const r = { intestazioni: {}, stato: null, corpo: null };
  r.setHeader = (k, v) => { r.intestazioni[k] = v; };
  r.status = (s) => { r.stato = s; return r; };
  r.json = (c) => { r.corpo = c; return r; };
  return r;
}
const invia = async (req) => { const r = risposta(); await api(Object.assign({ headers: { 'x-forwarded-for': '10.0.0.1' } }, req), r); return r; };
const azzera = () => { db.z = {}; db.n = {}; db.h = {}; db.falliscono = false; };
const PERFETTO = { riprese: [1, 1, 1, 1], batteria: 15, atterraggio: 1 };

// ---------- punteggio ----------
test('punteggio: giudizi alle soglie', () => {
  assert.equal(P.giudizio(null), 'persa');
  assert.equal(P.giudizio(0.85), 'perfetta');
  assert.equal(P.giudizio(0.849), 'buona');
  assert.equal(P.giudizio(0.6), 'buona');
  assert.equal(P.giudizio(0.59), 'mossa');
});

test('punteggio: la combo cresce con le riprese buone e si azzera con una mossa o persa', () => {
  const r = P.calcola({ riprese: [1, 0.9, 0.5, 0.7], batteria: 0, atterraggio: null });
  assert.deepEqual(r.riprese.map(x => x.molt), [1, 1.5, 1, 1]);
  assert.equal(r.riprese[0].punti, 1250);
  assert.equal(r.riprese[1].punti, Math.round(1150 * 1.5));
  assert.equal(r.atterraggio, 0);
});

test('punteggio: la batteria conta solo con tutte le riprese', () => {
  assert.equal(P.calcola({ riprese: [1, 1, 1, null], batteria: 20 }).batteria, 0);
  assert.equal(P.calcola({ riprese: [1, 1, 1, 1], batteria: 20 }).batteria, 400);
});

test('punteggio: valida scarta dati impossibili', () => {
  assert.equal(P.valida({ riprese: [1, 1, 1] }, 4), null);
  assert.equal(P.valida({ riprese: [1, 1, 1, 2] }, 4), null);
  assert.equal(P.valida({ riprese: [1, 1, 1, 1], batteria: 99 }, 4), null);
  assert.equal(P.valida({ riprese: [1, 1, 1, 1], atterraggio: -1 }, 4), null);
  assert.equal(P.valida({ riprese: ['1', 1, 1, 1] }, 4), null);
  assert.deepEqual(P.valida({ riprese: [0.12345, null, 1, 1] }, 4), { riprese: [0.123, null, 1, 1], batteria: 0, atterraggio: null });
  assert.ok(P.massimo(4) > 0);
});

// ---------- dominio ----------
test('iniziali: tre lettere, maiuscole, niente parole vietate', () => {
  assert.equal(normalizzaIniziali('ale'), 'ALE');
  assert.equal(normalizzaIniziali('AL'), null);
  assert.equal(normalizzaIniziali('A1E'), null);
  assert.equal(normalizzaIniziali('kkk'), null);
  assert.equal(normalizzaIniziali(42), null);
});

test('valutaPartita ricalcola i punti dal dettaglio', () => {
  const v = valutaPartita('matrimonio', PERFETTO);
  assert.equal(v.punti, P.calcola(PERFETTO).totale);
  assert.equal(valutaPartita('festa', PERFETTO), null);
  assert.ok(EVENTI.matrimonio.aperta);
});

// ---------- casi d'uso ----------
function archivioFinto() {
  const righe = [];
  return {
    righe,
    async aggiungi(e, membro, punti) { righe.push({ e, membro, punti }); },
    async migliori(e, n) { return righe.filter(r => r.e === e).sort((a, b) => b.punti - a.punti).slice(0, n); },
    async quantiSopra(e, p) { return righe.filter(r => r.e === e && r.punti > p).length; },
    async conta(e) { return righe.filter(r => r.e === e).length; },
    async taglia() {},
  };
}

test('registraPunteggio: salva e restituisce posizione e classifica', async () => {
  const archivio = archivioFinto(); let id = 0; const nuovoId = () => 'x' + (id++);
  await registraPunteggio({ evento: 'matrimonio', iniziali: 'bob', dettaglio: { riprese: [0.7, 0.7, null, null] } }, { archivio, nuovoId });
  const r = await registraPunteggio({ evento: 'matrimonio', iniziali: 'ale', dettaglio: PERFETTO }, { archivio, nuovoId });
  assert.equal(r.posizione, 1);
  assert.equal(r.totale, 2);
  assert.equal(r.top[0].iniziali, 'ALE');
  assert.equal(r.top[1].iniziali, 'BOB');
  const l = await leggiClassifica('matrimonio', { archivio });
  assert.equal(l.top.length, 2);
});

test('codice segreto: solo a chi entra primo, e corrisponde al membro salvato', async () => {
  const archivio = archivioFinto(); const ids = ['a1b2c3d4e5', 'f6f7f8f9fa', '0123456789']; let k = 0; const nuovoId = () => ids[k++];
  const primo = await registraPunteggio({ evento: 'matrimonio', iniziali: 'ale', dettaglio: { riprese: [0.7, 0.7, 0.7, 0.7] } }, { archivio, nuovoId });
  assert.equal(primo.codice, 'A1B2C');
  assert.match(archivio.righe[0].membro, /^ALE:a1b2c/);
  const secondo = await registraPunteggio({ evento: 'matrimonio', iniziali: 'bob', dettaglio: { riprese: [0.6, null, null, null] } }, { archivio, nuovoId });
  assert.equal(secondo.posizione, 2);
  assert.equal(secondo.codice, undefined);
  const nuovoPrimo = await registraPunteggio({ evento: 'matrimonio', iniziali: 'zoe', dettaglio: PERFETTO }, { archivio, nuovoId });
  assert.equal(nuovoPrimo.codice, '01234');
  // la classifica pubblica non contiene mai gli identificativi
  assert.ok(nuovoPrimo.top.every(e => Object.keys(e).join() === 'iniziali,punti'));
});

test('registraPunteggio: errori di dominio e limite', async () => {
  const archivio = archivioFinto(), nuovoId = () => 'x';
  assert.equal((await registraPunteggio({ evento: 'nessuno', iniziali: 'ALE', dettaglio: PERFETTO }, { archivio, nuovoId })).errore, 'evento');
  assert.equal((await registraPunteggio({ evento: 'matrimonio', iniziali: 'A', dettaglio: PERFETTO }, { archivio, nuovoId })).errore, 'iniziali');
  assert.equal((await registraPunteggio({ evento: 'matrimonio', iniziali: 'ALE', dettaglio: { riprese: [] } }, { archivio, nuovoId })).errore, 'dettaglio');
  const no = { consenti: async () => false };
  assert.equal((await registraPunteggio({ evento: 'matrimonio', iniziali: 'ALE', dettaglio: PERFETTO }, { archivio, limite: no, nuovoId })).errore, 'troppe');
  assert.equal(archivio.righe.length, 0);
});

test('adattatore KV: legge le risposte di zrange in entrambi i formati', () => {
  assert.deepEqual(coppie(['ALE:1', '900', 'BOB:2', 500]), [{ membro: 'ALE:1', punti: 900 }, { membro: 'BOB:2', punti: 500 }]);
  assert.deepEqual(coppie([{ member: 'ALE:1', score: 900 }]), [{ membro: 'ALE:1', punti: 900 }]);
  assert.deepEqual(coppie(null), []);
});

// ---------- contratto HTTP ----------
test('API classifica: GET richiede un evento valido', async () => {
  azzera();
  assert.equal((await invia({ method: 'GET', query: {} })).stato, 400);
  const r = await invia({ method: 'GET', query: { evento: 'matrimonio' } });
  assert.equal(r.stato, 200);
  assert.deepEqual(r.corpo, { evento: 'matrimonio', aperta: true, totale: 0, top: [] });
  assert.equal(r.intestazioni['Cache-Control'], 'no-store');
});

test('API classifica: POST registra con punti ricalcolati dal server', async () => {
  azzera();
  const r = await invia({ method: 'POST', body: { evento: 'matrimonio', iniziali: 'ale', punti: 999999, dettaglio: PERFETTO } });
  assert.equal(r.stato, 200);
  assert.equal(r.corpo.punti, P.calcola(PERFETTO).totale);
  assert.equal(r.corpo.posizione, 1);
  assert.equal(r.corpo.top[0].iniziali, 'ALE');
  const membri = [...db.z['gioco:classifica:matrimonio'].keys()];
  assert.match(membri[0], /^ALE:[0-9a-f]{10}$/);
  // nessun indirizzo salvato in chiaro
  assert.ok(Object.keys(db.n).every(k => !k.includes('10.0.0.1')));
});

test('API classifica: POST accetta anche un corpo testuale', async () => {
  azzera();
  const r = await invia({ method: 'POST', body: JSON.stringify({ evento: 'matrimonio', iniziali: 'ZOE', dettaglio: PERFETTO }) });
  assert.equal(r.stato, 200);
});

test('API classifica: codici di errore', async () => {
  azzera();
  assert.equal((await invia({ method: 'POST', body: { evento: 'matrimonio', iniziali: 'KKK', dettaglio: PERFETTO } })).corpo.error, 'iniziali');
  assert.equal((await invia({ method: 'POST', body: { evento: 'matrimonio', iniziali: 'ALE', dettaglio: { riprese: [5, 1, 1, 1] } } })).stato, 400);
  assert.equal((await invia({ method: 'DELETE' })).stato, 405);
  for (let i = 0; i < 15; i++) await invia({ method: 'POST', body: { evento: 'matrimonio', iniziali: 'ALE', dettaglio: PERFETTO } });
  const r = await invia({ method: 'POST', body: { evento: 'matrimonio', iniziali: 'ALE', dettaglio: PERFETTO } });
  assert.equal(r.stato, 429);
  db.falliscono = true; db.n = {};
  const consumo = console.error; console.error = () => {};
  const k = await invia({ method: 'POST', body: { evento: 'matrimonio', iniziali: 'ALE', dettaglio: PERFETTO } });
  console.error = consumo;
  assert.equal(k.stato, 503);
});

// ---------- statistiche anonime ----------
const { giornoDi } = require('../src/gioco/dominio/statistiche');
const { contaEvento, leggiStatistiche } = require('../src/gioco/applicazione/statistiche');
const statApi = require('../api/statistiche');
const inviaStat = async (req) => { const r = risposta(); await statApi(Object.assign({ headers: {} }, req), r); return r; };

test('statistiche: giorno di Roma, anche a cavallo della mezzanotte', () => {
  assert.equal(giornoDi(new Date('2026-11-18T22:30:00Z')), '2026-11-18');
  assert.equal(giornoDi(new Date('2026-11-18T23:30:00Z')), '2026-11-19');
});

test('statistiche: conta solo tipi ed eventi validi', async () => {
  const visti = []; const contatori = { incrementa: async (...a) => visti.push(a) };
  assert.equal((await contaEvento({ evento: 'matrimonio', tipo: 'hack' }, { contatori })).errore, 'tipo');
  assert.equal((await contaEvento({ evento: 'nessuno', tipo: 'fine' }, { contatori })).errore, 'tipo');
  await contaEvento({ evento: 'matrimonio', tipo: 'fine' }, { contatori, adesso: new Date('2026-11-18T10:00:00Z') });
  assert.deepEqual(visti, [['matrimonio', '2026-11-18', 'fine', '11']]);
  await contaEvento({ evento: 'matrimonio', tipo: 'da_storia' }, { contatori, adesso: new Date('2026-11-18T10:00:00Z') });
  assert.deepEqual(visti[1], ['matrimonio', '2026-11-18', 'da_storia', null]);
});

test('API statistiche: POST conta, GET restituisce totale e ultimi giorni, nessun dato personale', async () => {
  azzera();
  for (const tipo of ['apertura', 'apertura', 'decollo', 'fine', 'instagram']) assert.equal((await inviaStat({ method: 'POST', body: { evento: 'matrimonio', tipo } })).stato, 200);
  assert.equal((await inviaStat({ method: 'POST', body: { evento: 'matrimonio', tipo: 'boh' } })).stato, 400);
  const r = await inviaStat({ method: 'GET', query: { evento: 'matrimonio' } });
  assert.equal(r.stato, 200);
  assert.equal(r.corpo.totale.apertura, 2);
  assert.equal(r.corpo.totale.decollo, 1);
  assert.equal(r.corpo.totale.dm, 0);
  assert.equal(r.corpo.giorni.length, 14);
  assert.equal(r.corpo.giorni[0].apertura, 2);
  assert.ok(Object.keys(db.h).every(k => /^gioco:stat:matrimonio:(totale|(ore:)?\d{4}-\d{2}-\d{2})$/.test(k)));
  // ora per ora (per le dirette): solo aperture, partite, fine e classifica
  const ore = Object.values(r.corpo.ore);
  assert.equal(ore.reduce((a, o) => a + o.apertura, 0), 2);
  assert.equal(ore.reduce((a, o) => a + o.decollo, 0), 1);
  assert.ok(ore.every(o => !('instagram' in o)));
  assert.equal((await inviaStat({ method: 'GET', query: {} })).stato, 400);
  assert.equal((await inviaStat({ method: 'PUT' })).stato, 405);
});

// ---------- sfida in tre round ----------
const SFIDA_OK = {
  r1: { riprese: [0.9, 0.9, 0.7, null], batteria: 0 },
  r2: { zone: [5, 10, 8, 4], sfiorati: 2, barche: 1, delfini: 1, arco: 1, completato: 1, schianto: 0 },
  r3: { atterrato: 1, precisione: 0.9, dolcezza: 0.9, tempo: 6, vela: 0 },
};
test('sfida: il server ricalcola i tre round e il maestro raddoppia il terzo', () => {
  const v = valutaPartita('sfida', SFIDA_OK);
  assert.ok(v);
  const r = P.calcolaSfida(v.dettaglio);
  assert.equal(r.r2.volo, Math.round((5 * 1 + 10 * 2 + 8 * 3 + 4 * 5) * P.R2.PER_SECONDO));
  assert.equal(r.r2.punti, r.r2.volo + 2 * P.R2.SFIORATO + P.R2.BARCA + P.R2.DELFINO + P.R2.ARCO + P.R2.COMPLETATO);
  assert.equal(r.r3.maestro, true);
  assert.equal(r.r3.punti, Math.round((2000 * 0.9 + 1500 * 0.9 + 60 * 6) * 2));
  assert.equal(v.punti, r.r1.totale + r.r2.punti + r.r3.punti);
});
test('sfida: penalità per schianto e vela, mai sotto zero; dati impossibili rifiutati', () => {
  const male = { r1: { riprese: [null, null, null, null], batteria: 0 }, r2: { zone: [1, 0, 0, 0], sfiorati: 0, barche: 0, delfini: 0, arco: 0, completato: 0, schianto: 1 }, r3: { atterrato: 0, precisione: 0, dolcezza: 0, tempo: 0, vela: 1 } };
  assert.equal(valutaPartita('sfida', male).punti, 0);
  const troppo = JSON.parse(JSON.stringify(SFIDA_OK)); troppo.r2.zone = [30, 30, 30, 30];
  assert.equal(valutaPartita('sfida', troppo), null);
  const doppio = JSON.parse(JSON.stringify(SFIDA_OK)); doppio.r2.schianto = 1;
  assert.equal(valutaPartita('sfida', doppio), null);
  const lungo = JSON.parse(JSON.stringify(SFIDA_OK)); lungo.r2.zone = [10, 10, 10, 10];
  assert.equal(valutaPartita('sfida', lungo), null, 'senza ricariche non si vola 40 s');
  lungo.r2.batterie = 2; assert.ok(valutaPartita('sfida', lungo), 'con due ricariche sì');
  const stelle = JSON.parse(JSON.stringify(SFIDA_OK)); stelle.r2.stelle = 3;
  assert.equal(valutaPartita('sfida', stelle).punti - valutaPartita('sfida', SFIDA_OK).punti, 3 * P.R2.STELLA + P.R2.TRE_STELLE);
  stelle.r2.stelle = 4; assert.equal(valutaPartita('sfida', stelle), null);
  const vela = JSON.parse(JSON.stringify(SFIDA_OK)); vela.r3.vela = 1;
  assert.equal(valutaPartita('sfida', vela), null);
  assert.equal(valutaPartita('sfida', { riprese: [1, 1, 1, 1] }), null);
});

test('sfida: la gara a premi si chiude da sola alla scadenza', async () => {
  const { eventoAperto } = require('../src/gioco/dominio/classifica');
  assert.equal(eventoAperto('sfida', new Date('2026-12-11T18:59:00Z')), true);
  assert.equal(eventoAperto('sfida', new Date('2026-12-11T19:00:01Z')), false);
  assert.equal(eventoAperto('matrimonio', new Date('2030-01-01T00:00:00Z')), true);
  const archivio = { aggiungi: async () => {}, taglia: async () => {}, quantiSopra: async () => 0, migliori: async () => [], conta: async () => 0 };
  const dopo = await registraPunteggio({ evento: 'sfida', iniziali: 'ALE', dettaglio: SFIDA_OK }, { archivio, nuovoId: () => 'abc', adesso: new Date('2026-12-12T10:00:00Z') });
  assert.equal(dopo.errore, 'chiusa');
  const l = await leggiClassifica('sfida', { archivio, adesso: new Date('2026-12-12T10:00:00Z') });
  assert.equal(l.aperta, false);
});
