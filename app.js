const INTERVALO_ATUALIZACAO = 20000;
const CHAVE_SESSAO = 'checkin-sessao';

const $ = (id) => document.getElementById(id);
let sessao = sessionStorage.getItem(CHAVE_SESSAO) || '';
let estado = { versao: 0, lugares: 0, pessoas: [] };
let filtro = 'todos';
const salvando = new Set();
let temporizadorAviso;

function avisar(texto, erro = false) {
  clearTimeout(temporizadorAviso);
  // Com o cadastro aberto, o aviso precisa estar dentro dele para não ficar encoberto.
  const cadastro = $('sem-inscricao');
  (cadastro.open ? cadastro : document.querySelector('main')).append($('aviso'));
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
      body: JSON.stringify({ acao, sessao, ...dados }),
    });
    resposta = await http.json();
  } catch {
    throw new Error('Sem conexão com o servidor. Tente de novo.');
  }
  if (resposta.erro) {
    if (resposta.codigo === 'SESSAO') sair();
    throw new Error(resposta.erro);
  }
  if (resposta.sessao) {
    sessao = resposta.sessao;
    sessionStorage.setItem(CHAVE_SESSAO, sessao);
  }
  // Respostas podem chegar fora de ordem; vale a mais recente do servidor.
  if (resposta.versao >= estado.versao) estado = resposta;
  desenhar();
}

function sair() {
  sessao = '';
  sessionStorage.removeItem(CHAVE_SESSAO);
  $('sem-inscricao').close();
  $('painel').hidden = true;
  $('login').hidden = false;
}

const normalizar = (texto) =>
  texto.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();

function iniciais(nome) {
  const partes = nome.split(/\s+/);
  return partes[0][0] + (partes.length > 1 ? partes.at(-1)[0] : '');
}

function criarItem(pessoa) {
  const item = document.createElement('li');
  item.classList.toggle('presente', Boolean(pessoa.horario));

  const selo = document.createElement('span');
  selo.className = 'selo';
  selo.setAttribute('aria-hidden', 'true');
  selo.textContent = pessoa.horario ? '✓' : iniciais(pessoa.nome);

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

  item.append(selo, texto, botao);
  return item;
}

function desenhar() {
  const presentes = estado.pessoas.filter((p) => p.horario).length;
  $('presentes').textContent = presentes;
  $('faltam').textContent = estado.pessoas.length - presentes;
  $('total').textContent = estado.pessoas.length;
  $('progresso').value = presentes / (estado.pessoas.length || 1);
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

async function entrar(acao, dados) {
  await chamar(acao, dados);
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
  await entrar('entrar', { senha: $('senha').value });
  $('busca').focus();
});

$('cadastro').onsubmit = (evento) => enviar(evento, async () => {
  const nome = $('novo-nome').value;
  await chamar('cadastrar', { nome, email: $('novo-email').value });
  $('sem-inscricao').close();
  avisar(`${nome}: presença confirmada!`);
});

$('abrir-cadastro').onclick = () => $('sem-inscricao').showModal();
$('cancelar-cadastro').onclick = () => $('sem-inscricao').close();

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

if (sessao) entrar('listar').catch((erro) => avisar(erro.message, true));
