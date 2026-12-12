const INTERVALO_ATUALIZACAO = 20000;
const CHAVE_SESSAO = 'checkin-sessao';

const $ = (id) => document.getElementById(id);
let sessao = localStorage.getItem(CHAVE_SESSAO) || '';
let estado = { versao: 0, lugares: 0, pessoas: [] };
const TITULOS = {
  todos: 'Todos os participantes',
  faltam: 'Ainda não chegaram',
  presentes: 'Já fizeram check-in',
};
let filtro = 'todos';
// Mudanças já mostradas na tela e ainda não salvas: id → horário ('' desfaz, null exclui).
const pendentes = new Map();
let enviando = false;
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
      keepalive: true, // Conclui o envio mesmo se a página for fechada.
      signal: AbortSignal.timeout(20000),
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
    localStorage.setItem(CHAVE_SESSAO, sessao);
  }
  // Respostas podem chegar fora de ordem; vale a mais recente do servidor.
  if (resposta.versao >= estado.versao) estado = resposta;
  desenhar();
}

async function insistir(tarefa, tentativas = 3) {
  try {
    return await tarefa();
  } catch (erro) {
    if (tentativas === 1 || !sessao) throw erro;
    await new Promise((resolver) => setTimeout(resolver, 2000));
    return insistir(tarefa, tentativas - 1);
  }
}

const ehManual = (pessoa) => pessoa.detalhe === 'Sem inscrição';

function listarPessoas() {
  return estado.pessoas
    .map((p) => (pendentes.has(p.id) ? { ...p, horario: pendentes.get(p.id), salvando: true } : p))
    .filter((p) => p.horario !== null);
}

function sair() {
  sessao = '';
  localStorage.removeItem(CHAVE_SESSAO);
  $('sem-inscricao').close();
  $('desfazer').close();
  $('painel').hidden = true;
  $('login').hidden = false;
}

// Só letras e números: ignora acentos, inclusive o ~ ou ´ digitado antes da letra.
const normalizar = (texto) =>
  texto.normalize('NFD').replace(/[^\p{L}\p{N}\s]/gu, '').toLowerCase().trim();

function iniciais(nome) {
  const partes = nome.split(/\s+/);
  return partes[0][0] + (partes.length > 1 ? partes.at(-1)[0] : '');
}

function criarItem(pessoa) {
  const manual = ehManual(pessoa);
  const item = document.createElement('li');
  item.classList.toggle('presente', Boolean(pessoa.horario));
  item.classList.toggle('manual', manual);

  const selo = document.createElement('span');
  selo.className = 'selo';
  selo.setAttribute('aria-hidden', 'true');
  if (manual) selo.append($('abrir-cadastro').firstElementChild.cloneNode(true));
  else selo.textContent = pessoa.horario ? '✓' : iniciais(pessoa.nome);

  const texto = document.createElement('div');
  const nome = document.createElement('strong');
  nome.textContent = pessoa.nome;
  const detalhe = document.createElement('small');
  detalhe.textContent = [
    pessoa.horario ? `Chegou às ${pessoa.horario}` : pessoa.detalhe,
    manual && pessoa.horario && pessoa.detalhe,
    pessoa.salvando && 'Salvando…',
  ].filter(Boolean).join(' · ');
  const email = document.createElement('small');
  email.textContent = pessoa.email;
  texto.append(nome, email, detalhe);

  const botao = document.createElement('button');
  botao.className = pessoa.horario ? 'desfazer' : 'principal';
  botao.textContent = pessoa.horario ? 'Desfazer' : 'Check-in';
  botao.setAttribute('aria-label', `${botao.textContent}: ${pessoa.nome}`);
  botao.onclick = () => alternar(pessoa);

  item.append(selo, texto, botao);
  if (manual) item.append(criarLixeira(pessoa));
  return item;
}

function criarLixeira(pessoa) {
  const botao = document.createElement('button');
  botao.className = 'lixeira';
  botao.title = 'Excluir';
  botao.setAttribute('aria-label', `Excluir: ${pessoa.nome}`);
  botao.append($('lixeira').content.cloneNode(true));
  botao.onclick = async () => {
    if (await confirmar(pessoa, true)) mudar(pessoa, null);
  };
  return botao;
}

function desenhar() {
  const pessoas = listarPessoas();
  const presentes = pessoas.filter((p) => p.horario).length;
  $('presentes').textContent = presentes;
  $('faltam').textContent = pessoas.length - presentes;
  $('total').textContent = pessoas.length;
  $('lotado').textContent = `A sala chegou ao limite de ${estado.lugares} lugares.`;
  $('lotado').hidden = presentes < estado.lugares;

  // A busca procura em todos, mesmo com um filtro escolhido.
  const busca = normalizar($('busca').value);
  const visiveis = pessoas.filter((p) => {
    if (!busca) return filtro === 'todos' || Boolean(p.horario) === (filtro === 'presentes');
    const nome = normalizar(p.nome);
    return busca.split(/\s+/).every((termo) => nome.includes(termo));
  });
  $('lista').replaceChildren(...visiveis.map(criarItem));
  $('nome-filtro').textContent = busca ? 'Resultado da busca' : TITULOS[filtro];
  $('quantidade').textContent = visiveis.length;
  $('vazio').hidden = visiveis.length > 0;
}

// Ponto e vírgula e BOM: o Excel em português abre com colunas e acentos certos.
function gerarCsv(pessoas) {
  const celula = (valor) => {
    const seguro = valor.replace(/^[=+\-@]/, "'$&"); // Não deixa o texto virar fórmula.
    return `"${seguro.replaceAll('"', '""')}"`;
  };
  const linhas = pessoas.map((p) => [p.nome, p.email, p.horario]);
  return '\uFEFF' + [['Nome', 'E-mail', 'Horário'], ...linhas]
    .map((linha) => linha.map(celula).join(';')).join('\r\n');
}

async function baixarCsv() {
  $('baixar-csv').disabled = true;
  try {
    if (pendentes.size) throw new Error('Ainda há check-ins sendo salvos. Tente em instantes.');
    await chamar('listar'); // Inclui os check-ins feitos nos outros aparelhos.
    const presentes = estado.pessoas.filter((p) => p.horario);
    if (!presentes.length) throw new Error('Ainda não há check-ins para baixar.');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([gerarCsv(presentes)], { type: 'text/csv' }));
    link.download = 'presentes-agentes-de-ia.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    avisar(`CSV baixado com ${presentes.length} presentes.`);
  } catch (erro) {
    avisar(erro.message, true);
  } finally {
    $('baixar-csv').disabled = false;
  }
}

function confirmar(pessoa, excluir) {
  const janela = $('desfazer');
  $('titulo-desfazer').textContent = excluir ? 'Excluir participante?' : 'Desfazer check-in?';
  $('confirmar-desfazer').textContent = excluir ? 'Excluir' : 'Desfazer check-in';
  $('confirmar-desfazer').classList.toggle('perigo', excluir);
  $('nome-desfazer').textContent = pessoa.nome;
  janela.returnValue = '';
  janela.showModal();
  return new Promise((resolver) => {
    janela.onclose = () => resolver(janela.returnValue === 'sim');
  });
}

async function alternar(pessoa) {
  const desfazer = Boolean(pessoa.horario);
  if (desfazer && !(await confirmar(pessoa, false))) return;

  const agora = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (!desfazer) $('busca').value = '';
  mudar(pessoa, desfazer ? '' : agora);
}

function mudar(pessoa, horario) {
  pendentes.set(pessoa.id, horario);
  desenhar();
  salvarPendentes();
}

// Um envio por vez: os toques feitos durante um envio seguem juntos no próximo.
async function salvarPendentes() {
  if (enviando) return;
  enviando = true;
  while (pendentes.size) {
    const lote = new Map(pendentes);
    const mudancas = [...lote].map(([id, horario]) =>
      ({ id, presente: Boolean(horario), excluir: horario === null }));
    try {
      await insistir(() => chamar('marcar', { mudancas }));
    } catch (erro) {
      const nomes = estado.pessoas.filter((p) => lote.has(p.id)).map((p) => p.nome);
      avisar(`NÃO foi salvo: ${nomes.join(', ')}. ${erro.message}`, true);
    }
    lote.forEach((horario, id) => {
      if (pendentes.get(id) === horario) pendentes.delete(id);
    });
    desenhar();
  }
  enviando = false;
}

async function entrar(acao, dados) {
  await chamar(acao, dados);
  $('login').hidden = true;
  $('painel').hidden = false;
}

async function enviar(evento, tarefa) {
  evento.preventDefault();
  const botao = evento.target.querySelector('button');
  const rotulo = botao.textContent;
  botao.disabled = true;
  botao.textContent = 'Aguarde…';
  try {
    await tarefa();
    evento.target.reset();
  } catch (erro) {
    avisar(erro.message, true);
  } finally {
    botao.disabled = false;
    botao.textContent = rotulo;
  }
}

$('login').onsubmit = (evento) => enviar(evento, async () => {
  await entrar('entrar', { senha: $('senha').value });
  $('busca').focus();
});

$('cadastro').onsubmit = (evento) => enviar(evento, async () => {
  await chamar('cadastrar', { nome: $('novo-nome').value, email: $('novo-email').value });
  $('sem-inscricao').close();
});

$('abrir-cadastro').onclick = () => $('sem-inscricao').showModal();
$('cancelar-cadastro').onclick = () => $('sem-inscricao').close();

$('baixar-csv').onclick = baixarCsv;
$('sair').onclick = () => {
  sair();
  location.reload();
};

$('busca').oninput = () => {
  desenhar();
  scrollTo(0, 0);
};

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
  if ($('painel').hidden || document.hidden || enviando) return;
  chamar('listar').catch((erro) => avisar(erro.message, true));
}, INTERVALO_ATUALIZACAO);

if (sessao) {
  $('login').hidden = true;
  $('carregando').hidden = false;
  insistir(() => entrar('listar'))
    .catch((erro) => {
      $('login').hidden = false;
      avisar(erro.message, true);
    })
    .finally(() => { $('carregando').hidden = true; });
} else {
  // Prepara o servidor enquanto a senha é digitada; se falhar, o login só fica mais lento.
  fetch(API_URL, { method: 'POST', body: JSON.stringify({ acao: 'aquecer' }) }).catch(() => {});
}
