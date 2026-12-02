#!/usr/bin/env node
// Atualiza o bloco SUGESTOES_IA do index.html.
//   node scripts/atualizar-sugestoes.js --listar          → mostra acervo e tudo que já foi sugerido (JSON)
//   node scripts/atualizar-sugestoes.js novas.json        → grava as sugestões do dia
// novas.json: { "resumo": "...", "livros": [[título, autora, ano, gêneros, tropes, estilo, sinopse, porque, destaque], ...] }
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..'), HTML = path.join(ROOT, 'index.html');
const INI = '/*SUGESTOES_IA_INICIO*/', FIM = '/*SUGESTOES_IA_FIM*/';
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');

const html = fs.readFileSync(HTML, 'utf8');
const a = html.indexOf(INI), b = html.indexOf(FIM);
if (a < 0 || b < a) throw new Error('Marcadores SUGESTOES_IA não encontrados no index.html');
const atual = vm.runInNewContext(html.slice(a + INI.length, b).replace('const SUGESTOES_IA =', 'SUGESTOES_IA =') + ';SUGESTOES_IA', {});

function acervo() {
  const ctx = {}; vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'seed.js'), 'utf8').replace('const SEED_RAW', 'SEED_RAW'), ctx);
  const ST = { S: 'lido', L: 'lendo', Q: 'quero', A: 'abandonado' };
  let livros = ctx.SEED_RAW.map(r => ({ title: r[0], author: r[1], status: ST[r[2]], rating: r[3], genres: r[4], tropes: r[5] }));
  const exp = path.join(ROOT, 'estante.json');
  if (fs.existsSync(exp)) livros = JSON.parse(fs.readFileSync(exp, 'utf8')).books.map(x => ({ title: x.title, author: x.author, status: x.status, rating: x.rating, genres: (x.genres || []).join('|'), tropes: (x.tropes || []).join('|') }));
  return livros;
}
const jaSugeridos = () => [...atual.livros.map(l => l[0]), ...(atual.historico || []).flatMap(h => h.titulos)];

if (process.argv[2] === '--listar') {
  console.log(JSON.stringify({ fonte: fs.existsSync(path.join(ROOT, 'estante.json')) ? 'estante.json' : 'seed.js', acervo: acervo(), ja_sugeridos: jaSugeridos() }, null, 1));
  process.exit(0);
}

const novas = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const proibidos = new Set([...acervo().map(l => norm(l.title)), ...jaSugeridos().map(norm)]);
const erros = [];
if (!novas.resumo) erros.push('falta resumo');
if (!Array.isArray(novas.livros) || novas.livros.length < 3) erros.push('precisa de pelo menos 3 livros');
(novas.livros || []).forEach((l, i) => {
  if (!Array.isArray(l) || l.length !== 9) erros.push(`livro ${i}: precisa de 9 campos`);
  else {
    if (typeof l[2] !== 'number') erros.push(`livro ${i}: ano deve ser número`);
    if (proibidos.has(norm(l[0]))) erros.push(`"${l[0]}" já está no acervo ou já foi sugerido`);
  }
});
if (erros.length) { console.error('ERRO:\n- ' + erros.join('\n- ')); process.exit(1); }

const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const br = d => d.split('-').reverse().join('/');
const historico = atual.data === hoje ? (atual.historico || []) : [{ data: br(atual.data), titulos: atual.livros.map(l => l[0]) }, ...(atual.historico || [])].slice(0, 60);
const novo = { data: hoje, resumo: novas.resumo, livros: novas.livros, historico };

const corpo = `
// Atualizado automaticamente todo dia pela tarefa agendada do Claude. Não edite à mão entre os marcadores.
// livros: [título, autora, ano, gêneros, tropes, estilo, sinopse, por que combina com você, destaque(true/false)]
const SUGESTOES_IA = ${JSON.stringify(novo, null, 1)};
`;
fs.writeFileSync(HTML, html.slice(0, a + INI.length) + corpo + html.slice(b));
console.log(`OK: ${novas.livros.length} sugestões gravadas para ${hoje}; histórico com ${historico.length} dia(s).`);
