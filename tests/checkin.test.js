const test = require('node:test');
const assert = require('node:assert/strict');
const { criarServidor } = require('./falso-google');

function preparar() {
  const servidor = criarServidor();
  const chamar = (acao, dados) =>
    JSON.parse(servidor.post(JSON.stringify({ acao, senha: 'senha-de-teste', ...dados })));
  return { ...servidor, chamar };
}

test('senha errada não devolve nomes', () => {
  const resposta = preparar().chamar('listar', { senha: 'errada' });
  assert.equal(resposta.codigo, 'SENHA');
  assert.equal(resposta.pessoas, undefined);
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
