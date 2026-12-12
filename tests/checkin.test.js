const test = require('node:test');
const assert = require('node:assert/strict');
const { criarServidor } = require('./falso-google');

function preparar() {
  const servidor = criarServidor();
  const pedir = (corpo) => JSON.parse(servidor.post(JSON.stringify(corpo)));
  const { sessao } = pedir({ acao: 'entrar', senha: '123456' });
  const chamar = (acao, dados) => pedir({ acao, sessao, ...dados });
  return { ...servidor, pedir, chamar };
}

test('sem senha ou sessão válida não devolve nomes', () => {
  const { pedir } = preparar();
  assert.equal(pedir({ acao: 'entrar', senha: '000000' }).pessoas, undefined);
  const resposta = pedir({ acao: 'listar', sessao: 'inventada' });
  assert.equal(resposta.codigo, 'SESSAO');
  assert.equal(resposta.pessoas, undefined);
});

test('muitos erros bloqueiam novas entradas, não quem já entrou', () => {
  const { pedir, chamar } = preparar();
  for (let i = 0; i < 20; i++) pedir({ acao: 'entrar', senha: '000000' });
  assert.match(pedir({ acao: 'entrar', senha: '123456' }).erro, /Muitas tentativas/);
  assert.equal(chamar('listar').pessoas.length, 3);
});

test('lista sem duplicados e sem e-mail', () => {
  const { pessoas } = preparar().chamar('listar');
  assert.deepEqual(pessoas.map((p) => p.nome), ['Ana Fictícia', 'Ângela Teste', 'Bruno Modelo']);
  assert.ok(!JSON.stringify(pessoas).includes('@'));
});

test('check-in repetido grava uma vez e pode ser desfeito', () => {
  const { chamar, linhas } = preparar();
  chamar('checkin', { id: 'r0' });
  const { pessoas } = chamar('checkin', { id: 'r0' });
  assert.equal(linhas.length, 2);
  assert.equal(pessoas.find((p) => p.id === 'r0').horario, '09:00');
  chamar('desfazer', { id: 'r0' });
  assert.equal(linhas.length, 1);
});

test('cadastro na hora entra na lista e reconhece quem já era inscrito', () => {
  const { chamar, linhas } = preparar();
  assert.equal(chamar('cadastrar', { nome: 'Caio Novo', email: 'caio@example.com' }).pessoas.length, 4);
  assert.equal(chamar('cadastrar', { nome: 'Bruno', email: 'Bruno@example.com' }).pessoas.length, 4);
  assert.equal(linhas[2][0], 'r2');
  assert.ok(chamar('cadastrar', { nome: 'Caio Novo', email: 'caio@example.com' }).erro);
});

test('recusa dados e ações inválidos', () => {
  const { chamar } = preparar();
  assert.ok(chamar('cadastrar', { nome: 'X', email: 'x' }).erro);
  assert.ok(chamar('checkin', { id: 'nao-existe' }).erro);
  assert.ok(chamar('apagar-tudo').erro);
});
