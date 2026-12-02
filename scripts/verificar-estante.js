#!/usr/bin/env node
// Ferramenta da verificação diária da aba Recomendações.
//   node scripts/verificar-estante.js perfil              → acervo (seed.js), perfil de gosto e catálogo ainda não lido (JSON)
//   node scripts/verificar-estante.js aplicar mud.json    → aplica mudanças; não altera nada se mud.json estiver vazio
// mud.json: {
//   "skoob":    [[título, autora, "S|L|Q|A", nota, "gêneros|...", "tropes|...", "estilo|..."], ...],  // livros novos ou alterados
//   "catalogo": [[título, autora, ano, "gêneros|...", "tropes|...", "estilo|...", "sinopse"], ...]   // livros novos para recomendar
// }
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..'), SEED = path.join(ROOT, 'seed.js'), HTML = path.join(ROOT, 'index.html');
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
const lerSeed = () => { const c = {}; vm.runInNewContext(fs.readFileSync(SEED, 'utf8').replace('const SEED_RAW', 'SEED_RAW'), c); return c.SEED_RAW; };
const html = () => fs.readFileSync(HTML, 'utf8');
// Acervo: o estante.json (gravado pelo app) é a fonte mais completa; sem ele, usa o seed.js (Skoob).
function lerAcervo() {
  const EST = path.join(ROOT, 'estante.json');
  if (!fs.existsSync(EST)) return { fonte: 'seed.js', rows: lerSeed() };
  const ST = { lido: 'S', lendo: 'L', quero: 'Q', abandonado: 'A' }, j = x => (x || []).join('|');
  const d = JSON.parse(fs.readFileSync(EST, 'utf8'));
  return { fonte: 'estante.json', atualizado: d.updatedAt, rows: d.books.map(b => [b.title, b.author || '', ST[b.status] || 'Q', b.rating || 0, j(b.genres), j(b.tropes), j(b.styles)]) };
}
function lerCatalogo() {
  const h = html(), a = h.indexOf('const RAW = ['), b = h.indexOf('\n];', a);
  return { a, b, rows: vm.runInNewContext(h.slice(a + 12, b + 3).replace(/;$/, '')) };
}
const VOCAB = (() => { const h = html(), a = h.indexOf('const VOCAB = {'); return vm.runInNewContext('(' + h.slice(a + 14, h.indexOf('};', a) + 1) + ')'); })();

const cmd = process.argv[2];
if (cmd === 'perfil') {
  const ac = lerAcervo(), seed = ac.rows, cat = lerCatalogo().rows, lidos = seed.filter(r => r[2] === 'S' && r[3] > 0);
  const conta = (lista, i) => { const m = {}; lista.forEach(r => String(r[i] || '').split('|').filter(Boolean).forEach(x => m[x] = (m[x] || 0) + 1)); return Object.entries(m).sort((a, b) => b[1] - a[1]); };
  const altos = lidos.filter(r => r[3] >= 4.5), baixos = lidos.filter(r => r[3] <= 3);
  const naEstante = new Set(seed.map(r => norm(r[0])));
  console.log(JSON.stringify({
    fonte: ac.fonte, atualizado_no_app: ac.atualizado || null,
    skoob_seed: lerSeed().map(r => ({ titulo: r[0], status: r[2], nota: r[3] })),
    acervo: seed.map(r => ({ titulo: r[0], autora: r[1], status: r[2], nota: r[3] })),
    perfil: {
      lidos: lidos.length, media: +(lidos.reduce((s, r) => s + r[3], 0) / (lidos.length || 1)).toFixed(2),
      generos_amados: conta(altos, 4).slice(0, 8), tropes_amados: conta(altos, 5).slice(0, 10),
      generos_evitar: conta(baixos, 4).slice(0, 5), tropes_evitar: conta(baixos, 5).slice(0, 5),
      autoras_amadas: conta(altos.map(r => [0, 0, 0, 0, r[1]]), 4).slice(0, 10),
    },
    catalogo_nao_lido: cat.filter(r => !naEstante.has(norm(r[0]))).map(r => `${r[0]} — ${r[1]} | ${r[3]} | ${r[4]}`),
    vocabulario: VOCAB,
  }, null, 1));
} else if (cmd === 'aplicar') {
  const mud = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
  const skoob = mud.skoob || [], novos = mud.catalogo || [], erros = [];
  skoob.forEach((r, i) => { if (!Array.isArray(r) || r.length !== 7 || !'SLQA'.includes(r[2]) || typeof r[3] !== 'number') erros.push(`skoob[${i}] inválido: precisa [título, autora, S|L|Q|A, nota(número), gêneros, tropes, estilo]`); });
  const cat = lerCatalogo(), noCat = new Set(cat.rows.map(r => norm(r[0])));
  novos.forEach((r, i) => {
    if (!Array.isArray(r) || r.length !== 7 || typeof r[2] !== 'number' || !r[6]) erros.push(`catalogo[${i}] inválido: precisa [título, autora, ano(número), gêneros, tropes, estilo, sinopse]`);
    else if (noCat.has(norm(r[0]))) erros.push(`"${r[0]}" já está no catálogo`);
    else [[3, 'genres'], [4, 'tropes'], [5, 'styles']].forEach(([j, k]) => String(r[j]).split('|').filter(Boolean).forEach(x => { if (!VOCAB[k].includes(x)) erros.push(`"${r[0]}": "${x}" não existe no vocabulário (${k})`); }));
  });
  if (erros.length) { console.error('ERRO:\n- ' + erros.join('\n- ')); process.exit(1); }
  if (!skoob.length && !novos.length) { console.log('SEM MUDANÇAS: nada foi alterado.'); process.exit(0); }

  let seedTxt = fs.readFileSync(SEED, 'utf8'); const seed = lerSeed(); let add = 0, upd = 0;
  const linha = r => JSON.stringify(r);
  skoob.forEach(r => {
    const i = seed.findIndex(x => norm(x[0]) === norm(r[0]));
    if (i >= 0) { const old = linha(seed[i]); if (old !== linha(r)) { seedTxt = seedTxt.replace(old, linha(r)); upd++; } }
    else { seedTxt = seedTxt.replace('const SEED_RAW = [\n', 'const SEED_RAW = [\n' + linha(r) + ',\n'); add++; }
  });
  fs.writeFileSync(SEED, seedTxt);
  lerSeed(); // valida
  if (novos.length) { const h = html(), antes = h.slice(0, cat.b).replace(/[\s,]*$/, ''); fs.writeFileSync(HTML, antes + ',\n' + novos.map(linha).join(',\n') + ',' + h.slice(cat.b)); if (lerCatalogo().rows.some(r => !r)) throw new Error('catálogo ficou com item vazio'); }
  console.log(`OK: Skoob ${add} novo(s), ${upd} alterado(s); catálogo +${novos.length}.`);
} else { console.error('uso: perfil | aplicar arquivo.json'); process.exit(2); }
