// Propriedades do script: FORM_ID (manual), SENHA e PLANILHA_ID (criadas por configurar).
const LUGARES = 40;
const SESSAO_SEGUNDOS = 21600;
const MAX_ERROS = 20;
const BLOQUEIO_SEGUNDOS = 600;
const CABECALHO = ['ID', 'Nome', 'E-mail', 'Tipo', 'Horário'];
const ABA_INSCRITOS = 'Inscritos';
const PERGUNTAS = {
  nome: 'Nome completo',
  email: 'E-mail',
  detalhe: 'Instituição ou empresa e curso',
};

const propriedades = () => PropertiesService.getScriptProperties();

// Rode no editor: prepara a senha e a planilha e importa os inscritos. Pode repetir.
function configurar() {
  if (!propriedades().getProperty('SENHA')) {
    const sorteio = parseInt(Utilities.getUuid().slice(0, 8), 16) % 1000000;
    propriedades().setProperty('SENHA', String(sorteio).padStart(6, '0'));
  }
  if (!propriedades().getProperty('PLANILHA_ID')) {
    const planilha = SpreadsheetApp.create('Check-in – Criação de Agentes de IA (12/12/2026)');
    planilha.getSheets()[0].appendRow(CABECALHO);
    propriedades().setProperty('PLANILHA_ID', planilha.getId());
  }
  importarInscritos();
  console.log(`Senha da equipe: ${propriedades().getProperty('SENHA')}`);
  console.log(`${lerInscritos().length} inscritos. Planilha: ${abrirAba().getParent().getUrl()}`);
}

function doPost(e) {
  try {
    const pedido = JSON.parse(e.postData.contents);
    if (pedido.acao === 'entrar') return responder(entrar(pedido));
    if (!pedido.sessao || !CacheService.getScriptCache().get(`sessao-${pedido.sessao}`)) {
      return responder({ codigo: 'SESSAO', erro: 'Entre de novo com a senha da equipe.' });
    }
    return responder(executar(pedido));
  } catch (erro) {
    console.error(erro);
    return responder({ erro: 'Erro no servidor. Tente de novo.' });
  }
}

// O bloqueio só vale para novas entradas: quem já entrou continua trabalhando.
function entrar({ senha }) {
  const cache = CacheService.getScriptCache();
  const trava = LockService.getScriptLock();
  trava.waitLock(15000);
  try {
    const erros = Number(cache.get('erros') || 0);
    if (erros >= MAX_ERROS) return { erro: 'Muitas tentativas. Espere 10 minutos.' };
    if (senha !== propriedades().getProperty('SENHA')) {
      cache.put('erros', String(erros + 1), BLOQUEIO_SEGUNDOS);
      return { erro: 'Senha incorreta.' };
    }
  } finally {
    trava.releaseLock();
  }
  const sessao = Utilities.getUuid();
  cache.put(`sessao-${sessao}`, '1', SESSAO_SEGUNDOS);
  return { sessao, ...montarEstado() };
}

function executar(pedido) {
  if (pedido.acao === 'listar') return montarEstado();

  const acao = { checkin: fazerCheckin, desfazer: desfazerCheckin, cadastrar: cadastrar }[pedido.acao];
  if (!acao) return { erro: 'Ação inválida.' };

  // Evita check-in duplicado quando dois celulares gravam juntos.
  const trava = LockService.getScriptLock();
  trava.waitLock(15000);
  try {
    const erro = acao(pedido);
    if (erro) return { erro };
    SpreadsheetApp.flush();
    return montarEstado();
  } finally {
    trava.releaseLock();
  }
}

function fazerCheckin({ id }) {
  if (lerPresencas().some((p) => p.id === id)) return;
  const pessoa = lerInscritos().find((p) => p.id === id);
  if (!pessoa) return 'Pessoa não encontrada.';
  gravar(pessoa, 'Inscrito');
}

function desfazerCheckin({ id }) {
  const indice = lerPresencas().findIndex((p) => p.id === id);
  if (indice >= 0) abrirAba().deleteRow(indice + 2);
}

function cadastrar(pedido) {
  const nome = String(pedido.nome || '').trim().slice(0, 120);
  const email = normalizarEmail(pedido.email).slice(0, 200);
  if (!nome || !/^\S+@\S+\.\S+$/.test(email)) return 'Informe nome e e-mail válidos.';

  if (lerPresencas().some((p) => p.email === email)) return 'Este e-mail já fez check-in.';
  const inscrito = lerInscritos().find((p) => p.email === email);
  if (inscrito) gravar(inscrito, 'Inscrito');
  else gravar({ id: Utilities.getUuid(), nome, email }, 'Sem inscrição');
}

function montarEstado() {
  const versao = Date.now();
  const inscritos = lerInscritos();
  const presencas = lerPresencas();
  const horarios = new Map(presencas.map((p) => [p.id, p.horario]));
  const ids = new Set(inscritos.map((p) => p.id));

  // E-mail e WhatsApp nunca são enviados para a página.
  const pessoas = inscritos
    .map(({ id, nome, detalhe }) => ({ id, nome, detalhe, horario: horarios.get(id) || '' }))
    .concat(presencas.filter((p) => !ids.has(p.id))
      .map(({ id, nome, tipo, horario }) => ({ id, nome, detalhe: tipo, horario })))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  return { versao, lugares: LUGARES, pessoas };
}

// Ler o formulário leva dezenas de segundos; a cópia na planilha evita travar a fila.
function importarInscritos() {
  const porEmail = new Map();
  FormApp.openById(propriedades().getProperty('FORM_ID')).getResponses().forEach((resposta) => {
    const respostas = {};
    resposta.getItemResponses().forEach((r) => {
      respostas[r.getItem().getTitle().trim()] = r.getResponse();
    });
    const email = normalizarEmail(respostas[PERGUNTAS.email]);
    // Quem se inscreveu duas vezes aparece uma vez só.
    if (porEmail.has(email)) return;
    porEmail.set(email, {
      id: resposta.getId(),
      nome: respostas[PERGUNTAS.nome].trim(),
      email,
      detalhe: respostas[PERGUNTAS.detalhe] || '',
    });
  });
  const linhas = [...porEmail.values()]
    .map(({ id, nome, email, detalhe }) => comoTexto([id, nome, email, detalhe]));
  const planilha = abrirAba().getParent();
  const aba = planilha.getSheetByName(ABA_INSCRITOS) || planilha.insertSheet(ABA_INSCRITOS, 1);
  aba.clearContents();
  aba.getRange(1, 1, linhas.length, 4).setValues(linhas);
}

function lerInscritos() {
  return abrirAba().getParent().getSheetByName(ABA_INSCRITOS).getDataRange().getDisplayValues()
    .map(([id, nome, email, detalhe]) => ({ id, nome, email, detalhe }));
}

function lerPresencas() {
  return abrirAba().getDataRange().getDisplayValues().slice(1)
    .map(([id, nome, email, tipo, horario]) => ({ id, nome, email, tipo, horario }));
}

function gravar({ id, nome, email }, tipo) {
  const horario = Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'HH:mm');
  abrirAba().appendRow(comoTexto([id, nome, email, tipo, horario]));
}

// O apóstrofo impede que respostas do formulário virem fórmulas.
function comoTexto(valores) {
  return valores.map((valor) => `'${valor}`);
}

function abrirAba() {
  return SpreadsheetApp.openById(propriedades().getProperty('PLANILHA_ID')).getSheets()[0];
}

function normalizarEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function responder(dados) {
  return ContentService.createTextOutput(JSON.stringify(dados))
    .setMimeType(ContentService.MimeType.JSON);
}
