const INTERVALO_ATUALIZACAO = 20000;
const CHAVE_SENHA = 'checkin-senha';

const $ = (id) => document.getElementById(id);
let senha = sessionStorage.getItem(CHAVE_SENHA) || '';
let estado = { versao: 0, lugares: 0, pessoas: [] };
let filtro = 'todos';
const salvando = new Set();
let temporizadorAviso;

function avisar(texto, erro = false) {
  clearTimeout(temporizadorAviso);
  $('aviso').textContent = texto;
  $('aviso').classList.toggle('erro', erro);
  temporizadorAviso = setTimeout(() => { $('aviso').textContent = ''; }, 5000);
}

async function chamar(acao, dados = {}) {
  let resposta;
  try {
    // Sem Content-Type JSON: o Apps Script não responde ao preflight de CORS.
    const http = await fetch(API_URL, {
      method: 'POST',
      body: JSON.stringify({ acao, senha, ...dados }),
    });
    resposta = await http.json();
  } catch {
    throw new Error('Sem conexão com o servidor. Tente de novo.');
  }
  if (resposta.erro) {
    if (resposta.codigo === 'SENHA') sair();
    throw new Error(resposta.erro);
  }
  // Respostas podem chegar fora de ordem; vale a mais recente do servidor.
  if (resposta.versao >= estado.versao) estado = resposta;
  desenhar();
}

function sair() {
  senha = '';
  sessionStorage.removeItem(CHAVE_SENHA);
  $('painel').hidden = true;
  $('login').hidden = false;
}

const normalizar = (texto) =>
  texto.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();

function criarItem(pessoa) {
  const item = document.createElement('li');
  item.classList.toggle('presente', Boolean(pessoa.horario));

  const texto = document.createElement('div');
  const nome = document.createElement('strong');
  nome.textContent = pessoa.nome;
  const detalhe = document.createElement('small');
  detalhe.textContent = [pessoa.horario && `Presente às ${pessoa.horario}`, pessoa.detalhe]
    .filter(Boolean).join(' · ');
  texto.append(nome, detalhe);

  const botao = document.createElement('button');
  botao.className = pessoa.horario ? 'desfazer' : 'principal';
  botao.textContent = pessoa.horario ? 'Desfazer' : 'Check-in';
  botao.setAttribute('aria-label', `${botao.textContent}: ${pessoa.nome}`);
  if (salvando.has(pessoa.id)) {
    botao.disabled = true;
    botao.textContent = 'Salvando…';
  }
  botao.onclick = () => alternar(pessoa);

  item.append(texto, botao);
  return item;
}

function desenhar() {
  const presentes = estado.pessoas.filter((p) => p.horario).length;
  $('presentes').textContent = presentes;
  $('faltam').textContent = estado.pessoas.length - presentes;
  $('total').textContent = estado.pessoas.length;
  $('lotado').textContent = `A sala chegou ao limite de ${estado.lugares} lugares.`;
  $('lotado').hidden = presentes < estado.lugares;

  const termos = normalizar($('busca').value).split(/\s+/);
  const visiveis = estado.pessoas.filter((p) => {
    if (filtro !== 'todos' && Boolean(p.horario) !== (filtro === 'presentes')) return false;
    const nome = normalizar(p.nome);
    return termos.every((termo) => nome.includes(termo));
  });
  $('lista').replaceChildren(...visiveis.map(criarItem));
  $('vazio').hidden = visiveis.length > 0;
}

async function alternar(pessoa) {
  const desfazer = Boolean(pessoa.horario);
  if (desfazer && !confirm(`Desfazer o check-in de ${pessoa.nome}?`)) return;

  salvando.add(pessoa.id);
  desenhar();
  try {
    await chamar(desfazer ? 'desfazer' : 'checkin', { id: pessoa.id });
    avisar(desfazer ? `Check-in de ${pessoa.nome} desfeito.` : `${pessoa.nome}: presença confirmada!`);
    if (!desfazer) $('busca').value = '';
  } catch (erro) {
    avisar(erro.message, true);
  } finally {
    salvando.delete(pessoa.id);
    desenhar();
  }
}

async function entrar() {
  await chamar('listar');
  sessionStorage.setItem(CHAVE_SENHA, senha);
  $('login').hidden = true;
  $('painel').hidden = false;
}

async function enviar(evento, tarefa) {
  evento.preventDefault();
  const botao = evento.target.querySelector('button');
  botao.disabled = true;
  try {
    await tarefa();
    evento.target.reset();
  } catch (erro) {
    avisar(erro.message, true);
  } finally {
    botao.disabled = false;
  }
}

$('login').onsubmit = (evento) => enviar(evento, async () => {
  senha = $('senha').value;
  await entrar();
  $('busca').focus();
});

$('cadastro').onsubmit = (evento) => enviar(evento, async () => {
  const nome = $('novo-nome').value;
  await chamar('cadastrar', { nome, email: $('novo-email').value });
  $('sem-inscricao').open = false;
  avisar(`${nome}: presença confirmada!`);
});

$('busca').oninput = desenhar;

const botoesFiltro = document.querySelectorAll('[data-filtro]');
botoesFiltro.forEach((botao) => {
  botao.onclick = () => {
    filtro = botao.dataset.filtro;
    botoesFiltro.forEach((b) => b.setAttribute('aria-pressed', b === botao));
    desenhar();
  };
});

// Mantém os celulares da equipe sincronizados.
setInterval(() => {
  if ($('painel').hidden || document.hidden) return;
  chamar('listar').catch((erro) => avisar(erro.message, true));
}, INTERVALO_ATUALIZACAO);

if (senha) entrar().catch((erro) => avisar(erro.message, true));
