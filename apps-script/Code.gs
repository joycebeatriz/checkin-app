// Propriedades do script: FORM_ID (manual), SENHA e PLANILHA_ID (criadas por configurar).
const LUGARES = 40;
const SESSAO_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_ERROS = 20;
const BLOQUEIO_SEGUNDOS = 600;
const CACHE_SEGUNDOS = 21600;
const CACHE_PRESENCAS_SEGUNDOS = 300;
const CABECALHO = ['ID', 'Nome', 'E-mail', 'Tipo', 'Horário'];
const ABA_INSCRITOS = 'Inscritos';
const MANUAL = 'Sem inscrição';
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
  console.log(`${lerInscritos().length} inscritos. Planilha: ${abrirPlanilha().getUrl()}`);
}

function doPost(e) {
  try {
    const pedido = JSON.parse(e.postData.contents);
    if (pedido.acao === 'entrar') return responder(entrar(pedido));
    if (pedido.acao === 'aquecer') return responder(aquecer());
    if (!sessaoValida(pedido.sessao)) {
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
  const contarErros = () => Number(cache.get('erros') || 0);
  if (contarErros() >= MAX_ERROS) return { erro: 'Muitas tentativas. Espere 10 minutos.' };
  if (senha !== propriedades().getProperty('SENHA')) {
    const trava = LockService.getScriptLock();
    trava.waitLock(15000);
    cache.put('erros', String(contarErros() + 1), BLOQUEIO_SEGUNDOS);
    trava.releaseLock();
    return { erro: 'Senha incorreta.' };
  }
  const expira = String(Date.now() + SESSAO_MS);
  return { sessao: `${expira}.${assinar(expira)}`, ...montarEstado() };
}

// Chamado ao abrir a página: deixa a lista pronta enquanto a senha é digitada.
function aquecer() {
  lerInscritos();
  const trava = LockService.getScriptLock();
  if (!CacheService.getScriptCache().get('presencas') && trava.tryLock(1000)) {
    guardarPresencas();
    trava.releaseLock();
  }
  return {};
}

function sessaoValida(sessao) {
  const [expira, assinatura] = String(sessao).split('.');
  return Number(expira) > Date.now() && assinatura === assinar(expira);
}

// A senha faz parte da chave: trocá-la encerra todas as sessões abertas.
function assinar(expira) {
  const chave = propriedades().getProperty('PLANILHA_ID') + propriedades().getProperty('SENHA');
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(expira, chave));
}

function executar(pedido) {
  if (pedido.acao === 'listar') return montarEstado();

  const acao = { marcar, cadastrar }[pedido.acao];
  if (!acao) return { erro: 'Ação inválida.' };

  // Evita check-in duplicado quando dois celulares gravam juntos.
  const trava = LockService.getScriptLock();
  trava.waitLock(15000);
  try {
    CacheService.getScriptCache().remove('presencas');
    const erro = acao(pedido);
    if (erro) return { erro };
    SpreadsheetApp.flush();
    guardarPresencas();
    return montarEstado();
  } finally {
    trava.releaseLock();
  }
}

// Recebe vários check-ins de uma vez: um pedido por toque formaria fila.
function marcar({ mudancas }) {
  const pedidos = new Map(mudancas.map((mudanca) => [mudanca.id, mudanca]));
  const presencas = lerPresencas();

  // De baixo para cima, para apagar uma linha sem deslocar as próximas.
  for (let i = presencas.length - 1; i >= 0; i--) {
    const { id, tipo, horario } = presencas[i];
    const pedido = pedidos.get(id);
    if (!pedido) continue;
    // Quem foi adicionado na hora só existe nesta linha: ela fica até alguém excluir.
    const manual = tipo === MANUAL;
    if (manual ? pedido.excluir : !pedido.presente) abrirAba().deleteRow(i + 2);
    else if (manual && pedido.presente !== Boolean(horario)) gravarHorario(i + 2, pedido.presente);
  }
  const gravados = new Set(presencas.map((p) => p.id));
  gravar(lerInscritos().filter((p) => pedidos.get(p.id)?.presente && !gravados.has(p.id)), 'Inscrito');
}

function cadastrar(pedido) {
  const nome = String(pedido.nome || '').trim().slice(0, 120);
  const email = normalizarEmail(pedido.email).slice(0, 200);
  if (!nome || !/^\S+@\S+\.\S+$/.test(email)) return 'Informe nome e e-mail válidos.';

  const presencas = lerPresencas();
  const linha = presencas.findIndex((p) => p.email === email);
  if (linha >= 0) {
    if (presencas[linha].horario) return 'Este e-mail já fez check-in.';
    gravarHorario(linha + 2, true);
    return;
  }
  const inscrito = lerInscritos().find((p) => p.email === email);
  if (inscrito) gravar([inscrito], 'Inscrito');
  else gravar([{ id: Utilities.getUuid(), nome, email }], MANUAL);
}

function montarEstado() {
  const versao = Date.now();
  const inscritos = lerInscritos();
  const salvas = CacheService.getScriptCache().get('presencas');
  const presencas = salvas ? JSON.parse(salvas) : lerPresencas();
  const horarios = new Map(presencas.map((p) => [p.id, p.horario]));
  const ids = new Set(inscritos.map((p) => p.id));

  // O WhatsApp nunca é enviado para a página.
  const pessoas = inscritos
    .map((p) => ({ ...p, horario: horarios.get(p.id) || '' }))
    .concat(presencas.filter((p) => !ids.has(p.id))
      .map(({ id, nome, email, tipo, horario }) => ({ id, nome, email, detalhe: tipo, horario })))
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
  const planilha = abrirPlanilha();
  const aba = planilha.getSheetByName(ABA_INSCRITOS) || planilha.insertSheet(ABA_INSCRITOS, 1);
  aba.clearContents();
  aba.getRange(1, 1, linhas.length, 4).setValues(linhas);
  CacheService.getScriptCache().remove('inscritos');
}

function lerInscritos() {
  const cache = CacheService.getScriptCache();
  const salvo = cache.get('inscritos');
  if (salvo) return JSON.parse(salvo);

  const inscritos = abrirPlanilha().getSheetByName(ABA_INSCRITOS).getDataRange().getDisplayValues()
    .map(([id, nome, email, detalhe]) => ({ id, nome, email, detalhe }));
  cache.put('inscritos', JSON.stringify(inscritos), CACHE_SEGUNDOS);
  return inscritos;
}

// Só com a trava: senão uma leitura antiga poderia sobrescrever um check-in novo.
function guardarPresencas() {
  CacheService.getScriptCache()
    .put('presencas', JSON.stringify(lerPresencas()), CACHE_PRESENCAS_SEGUNDOS);
}

function lerPresencas() {
  return abrirAba().getDataRange().getDisplayValues().slice(1)
    .map(([id, nome, email, tipo, horario]) => ({ id, nome, email, tipo, horario }));
}

function gravar(pessoas, tipo) {
  if (!pessoas.length) return;
  const linhas = pessoas.map(({ id, nome, email }) => comoTexto([id, nome, email, tipo, agora()]));
  const aba = abrirAba();
  aba.getRange(aba.getLastRow() + 1, 1, linhas.length, CABECALHO.length).setValues(linhas);
}

function gravarHorario(linha, presente) {
  abrirAba().getRange(linha, CABECALHO.length).setValue(presente ? comoTexto([agora()])[0] : '');
}

function agora() {
  return Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'HH:mm');
}

// O apóstrofo impede que respostas do formulário virem fórmulas.
function comoTexto(valores) {
  return valores.map((valor) => `'${valor}`);
}

// Abrir a planilha é lento: uma vez por execução basta.
let planilhaAberta;
function abrirPlanilha() {
  if (!planilhaAberta) {
    planilhaAberta = SpreadsheetApp.openById(propriedades().getProperty('PLANILHA_ID'));
  }
  return planilhaAberta;
}

function abrirAba() {
  return abrirPlanilha().getSheets()[0];
}

function normalizarEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function responder(dados) {
  return ContentService.createTextOutput(JSON.stringify(dados))
    .setMimeType(ContentService.MimeType.JSON);
}
