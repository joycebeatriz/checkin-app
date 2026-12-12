// Executa o Code.gs fora do Google, com serviços simulados e pessoas fictícias.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PESSOAS = [
  ['Ana Fictícia', 'ana@example.com', 'Faculdade Exemplo'],
  ['Ângela Teste', 'angela@example.com', ''],
  ['Bruno Modelo', 'bruno@example.com', 'Empresa Exemplo'],
  ['Ana Fictícia', 'ANA@example.com ', 'Inscrição repetida'],
];

function criarServidor(senha = '123456') {
  const props = { SENHA: senha, FORM_ID: 'form', PLANILHA_ID: 'planilha' };
  const linhas = [['ID', 'Nome', 'E-mail', 'Tipo', 'Horário']];
  const cache = {};
  let inscritos = [];
  const planilha = {
    getSheets: () => [aba],
    getSheetByName: () => abaInscritos,
    getUrl: () => 'planilha',
  };
  const semApostrofo = (linha) => linha.map((v) => v.replace(/^'/, ''));
  const abaInscritos = {
    clearContents: () => { inscritos = []; },
    getRange: () => ({ setValues: (valores) => { inscritos = valores.map(semApostrofo); } }),
    getDataRange: () => ({ getDisplayValues: () => inscritos }),
  };
  const aba = {
    getParent: () => planilha,
    getLastRow: () => linhas.length,
    getRange: (linha, coluna) => ({
      setValues: (valores) => linhas.push(...valores.map(semApostrofo)),
      setValue: (valor) => { [linhas[linha - 1][coluna - 1]] = semApostrofo([valor]); },
    }),
    appendRow: (linha) => linhas.push(semApostrofo(linha)),
    deleteRow: (numero) => linhas.splice(numero - 1, 1),
    getDataRange: () => ({ getDisplayValues: () => linhas.map((l) => [...l]) }),
  };
  const respostas = PESSOAS.map(([nome, email, detalhe], i) => ({
    getId: () => `r${i}`,
    getItemResponses: () => Object.entries({
      'Nome completo': nome, 'E-mail': email, 'Instituição ou empresa e curso': detalhe,
    }).map(([titulo, valor]) => ({ getItem: () => ({ getTitle: () => titulo }), getResponse: () => valor })),
  }));
  const contexto = vm.createContext({
    console: { ...console, log() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null }) },
    SpreadsheetApp: { openById: () => planilha, flush() {} },
    FormApp: { openById: () => ({ getResponses: () => respostas }) },
    CacheService: { getScriptCache: () => ({ get: (k) => cache[k] || null, put: (k, v) => { cache[k] = v; }, remove: (k) => { delete cache[k]; } }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) },
    Utilities: { sleep() {}, getUuid: () => crypto.randomUUID(), formatDate: () => '09:00',
      computeHmacSha256Signature: (texto, chave) => crypto.createHmac('sha256', chave).update(texto).digest(),
      base64EncodeWebSafe: (bytes) => bytes.toString('base64url') },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (texto) => ({ setMimeType: () => texto }),
    },
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../apps-script/Code.gs'), 'utf8'), contexto);
  contexto.configurar();
  return { linhas, props, post: (corpo) => contexto.doPost({ postData: { contents: corpo } }) };
}

module.exports = { criarServidor };
