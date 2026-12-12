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

test('sessão adulterada, vencida ou de senha antiga não entra', () => {
  const { pedir, props } = preparar();
  const { sessao } = pedir({ acao: 'entrar', senha: '123456' });
  const [expira, assinatura] = sessao.split('.');
  assert.ok(Number(expira) > Date.now() + 6 * 24 * 60 * 60 * 1000);
  assert.ok(pedir({ acao: 'listar', sessao }).pessoas);
  assert.equal(pedir({ acao: 'listar', sessao: `${Number(expira) + 1}.${assinatura}` }).codigo, 'SESSAO');
  assert.equal(pedir({ acao: 'listar', sessao: `1.${assinatura}` }).codigo, 'SESSAO');
  props.SENHA = '654321';
  assert.equal(pedir({ acao: 'listar', sessao }).codigo, 'SESSAO');
});

test('muitos erros bloqueiam novas entradas, não quem já entrou', () => {
  const { pedir, chamar } = preparar();
  for (let i = 0; i < 20; i++) pedir({ acao: 'entrar', senha: '000000' });
  assert.match(pedir({ acao: 'entrar', senha: '123456' }).erro, /Muitas tentativas/);
  assert.equal(chamar('listar').pessoas.length, 3);
});

test('lista sem duplicados e com e-mail para o certificado', () => {
  const { pessoas } = preparar().chamar('listar');
  assert.deepEqual(pessoas.map((p) => p.nome), ['Ana Fictícia', 'Ângela Teste', 'Bruno Modelo']);
  assert.equal(pessoas[0].email, 'ana@example.com');
});

test('check-in repetido grava uma vez e pode ser desfeito', () => {
  const { chamar, linhas } = preparar();
  chamar('marcar', { mudancas: [{ id: 'r0', presente: true }] });
  const { pessoas } = chamar('marcar', { mudancas: [{ id: 'r0', presente: true }] });
  assert.equal(linhas.length, 2);
  assert.equal(pessoas.find((p) => p.id === 'r0').horario, '09:00');
  chamar('marcar', { mudancas: [{ id: 'r0', presente: false }] });
  assert.equal(linhas.length, 1);
});

test('salva vários toques em um único pedido', () => {
  const { chamar, linhas } = preparar();
  chamar('marcar', { mudancas: ['r0', 'r1', 'r2'].map((id) => ({ id, presente: true })) });
  assert.equal(linhas.length, 4);
  const { pessoas } = chamar('marcar', { mudancas: [
    { id: 'r0', presente: false }, { id: 'r1', presente: true }, { id: 'r2', presente: false },
  ] });
  assert.deepEqual(pessoas.filter((p) => p.horario).map((p) => p.id), ['r1']);
});

test('aquecer não devolve dados e a lista segue atual depois de gravar', () => {
  const { pedir, chamar } = preparar();
  assert.deepEqual(pedir({ acao: 'aquecer' }), {});
  chamar('marcar', { mudancas: [{ id: 'r0', presente: true }] });
  assert.equal(chamar('listar').pessoas.filter((p) => p.horario).length, 1);
  chamar('marcar', { mudancas: [{ id: 'r0', presente: false }] });
  assert.equal(chamar('listar').pessoas.filter((p) => p.horario).length, 0);
});

test('cadastro na hora entra na lista e reconhece quem já era inscrito', () => {
  const { chamar, linhas } = preparar();
  assert.equal(chamar('cadastrar', { nome: 'Caio Novo', email: 'caio@example.com' }).pessoas.length, 4);
  assert.equal(chamar('cadastrar', { nome: 'Bruno', email: 'Bruno@example.com' }).pessoas.length, 4);
  assert.equal(linhas[2][0], 'r2');
  assert.ok(chamar('cadastrar', { nome: 'Caio Novo', email: 'caio@example.com' }).erro);
});

test('desfazer mantém na lista quem foi adicionado na hora', () => {
  const { chamar, linhas } = preparar();
  const caio = { nome: 'Caio Novo', email: 'caio@example.com' };
  const { id, detalhe } = chamar('cadastrar', caio).pessoas.find((p) => p.nome === caio.nome);
  assert.equal(detalhe, 'Sem inscrição'); // A página reconhece os manuais por este texto.
  const horario = (estado) => estado.pessoas.find((p) => p.id === id).horario;
  assert.equal(horario(chamar('marcar', { mudancas: [{ id, presente: false }] })), '');
  assert.equal(horario(chamar('marcar', { mudancas: [{ id, presente: true }] })), '09:00');
  chamar('marcar', { mudancas: [{ id, presente: false }] });
  assert.equal(horario(chamar('cadastrar', caio)), '09:00');
  assert.equal(linhas.length, 2);
});

test('só exclui quem foi adicionado na hora', () => {
  const { chamar } = preparar();
  const { pessoas } = chamar('cadastrar', { nome: 'Caio Novo', email: 'caio@example.com' });
  const manual = pessoas.find((p) => p.nome === 'Caio Novo');
  chamar('marcar', { mudancas: [{ id: 'r0', presente: true }] });
  const mudancas = [manual.id, 'r0'].map((id) => ({ id, presente: false, excluir: true }));
  const depois = chamar('marcar', { mudancas });
  assert.deepEqual(depois.pessoas.map((p) => p.id), ['r0', 'r1', 'r2']);
});

test('recusa dados e ações inválidos', () => {
  const { chamar } = preparar();
  assert.ok(chamar('cadastrar', { nome: 'X', email: 'x' }).erro);
  assert.equal(chamar('marcar', { mudancas: [{ id: 'nao-existe', presente: true }] }).pessoas.length, 3);
  assert.ok(chamar('apagar-tudo').erro);
});
