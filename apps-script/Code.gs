// Propriedades do script: SENHA e FORM_ID (manuais) e PLANILHA_ID (criada por configurar).
const LUGARES = 40;
const CACHE_SEGUNDOS = 300;
const CABECALHO = ['ID', 'Nome', 'E-mail', 'Tipo', 'Horário'];
const PERGUNTAS = {
  nome: 'Nome completo',
  email: 'E-mail',
  detalhe: 'Instituição ou empresa e curso',
};

const propriedades = () => PropertiesService.getScriptProperties();

// Rode uma vez no editor: autoriza o acesso e cria a planilha de presença.
function configurar() {
  if (!propriedades().getProperty('SENHA')) throw new Error('Defina a propriedade SENHA.');
  if (!propriedades().getProperty('PLANILHA_ID')) {
    const planilha = SpreadsheetApp.create('Check-in – Criação de Agentes de IA (12/12/2026)');
    planilha.getSheets()[0].appendRow(CABECALHO);
    propriedades().setProperty('PLANILHA_ID', planilha.getId());
  }
  console.log(`${lerInscritos().length} inscritos. Planilha: ${abrirAba().getParent().getUrl()}`);
}

function doPost(e) {
  try {
    const pedido = JSON.parse(e.postData.contents);
    const senha = propriedades().getProperty('SENHA');
    if (!senha || pedido.senha !== senha) {
      Utilities.sleep(1000); // Atrasa tentativas de adivinhar a senha.
      return responder({ codigo: 'SENHA', erro: 'Senha incorreta.' });
    }
    return responder(executar(pedido));
  } catch (erro) {
    console.error(erro);
    return responder({ erro: 'Erro no servidor. Tente de novo.' });
  }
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

function lerInscritos() {
  const cache = CacheService.getScriptCache();
  const salvo = cache.get('inscritos');
  if (salvo) return JSON.parse(salvo);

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
  const inscritos = [...porEmail.values()];
  cache.put('inscritos', JSON.stringify(inscritos), CACHE_SEGUNDOS);
  return inscritos;
}

function lerPresencas() {
  return abrirAba().getDataRange().getDisplayValues().slice(1)
    .map(([id, nome, email, tipo, horario]) => ({ id, nome, email, tipo, horario }));
}

function gravar({ id, nome, email }, tipo) {
  const horario = Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'HH:mm');
  // O apóstrofo força texto: impede fórmulas vindas do formulário.
  abrirAba().appendRow([id, nome, email, tipo, horario].map((valor) => `'${valor}`));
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
