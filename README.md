# Check-in de eventos

Página de check-in para a recepção de eventos, feita para celular e notebook. A equipe entra com uma senha, busca a pessoa pelo nome e confirma a presença com um toque.

Criada pelo GDG Goiânia, pode ser adaptada para qualquer evento com inscrições no Google Forms.

## O que faz

- Lista os inscritos, com busca por nome (com ou sem acento).
- Mostra quantas pessoas chegaram, quantas faltam e o total. Os números também filtram a lista.
- Registra o horário de chegada e permite desfazer.
- Cadastra na hora quem chegou sem inscrição, com um ícone próprio. Só essas pessoas podem ser excluídas.
- Mantém vários aparelhos sincronizados.
- Baixa um CSV com nome, e-mail e horário dos presentes, para enviar certificados.

## Como funciona

| Parte | Tecnologia | Função |
| --- | --- | --- |
| Página | HTML, CSS e JavaScript, no GitHub Pages | Tela usada pela equipe |
| Servidor | Google Apps Script (`apps-script/`) | Confere a senha, lê e grava os dados |
| Dados | Google Forms e Google Sheets | Inscrições e presenças, em planilha privada |

## Privacidade

Este repositório é público e **não guarda dados de participantes, senha nem o ID do formulário**. Eles ficam na conta Google de quem organiza o evento. Os arquivos CSV têm dados pessoais e são ignorados pelo Git.

## Usar no seu evento

O formulário precisa das perguntas "Nome completo", "E-mail" e "Instituição ou empresa e curso". Para usar outros títulos, altere `PERGUNTAS` no `Code.gs`. Ali também ficam o limite de lugares (`LUGARES`) e o nome da planilha.

Com a conta dona do formulário:

1. Crie um projeto em [script.new](https://script.new) e cole `apps-script/Code.gs`. Em *Configurações do projeto*, ative a exibição do `appsscript.json` e cole o conteúdo de `apps-script/appsscript.json`.
2. Em *Propriedades do script*, crie `FORM_ID` com o trecho entre `/d/` e `/edit` do link de edição do formulário.
3. No editor, execute `configurar` e autorize. O registro mostra a senha de 6 números, o total de inscritos e o link da planilha.
4. Em *Implantar > Nova implantação > App da Web*, escolha executar como **você** e acesso para **qualquer pessoa**.
5. Copie a URL terminada em `/exec` para `config.js`.
6. No GitHub, ative *Settings > Pages > Deploy from a branch*, pasta `/ (root)`.

### Manutenção

- **Trocar a senha:** edite a propriedade `SENHA`. Todos precisam entrar de novo.
- **Novas inscrições:** execute `configurar` outra vez.
- **Mudanças no `Code.gs`:** edite a implantação existente e escolha *Nova versão*, para manter a URL.
- **Mudanças na página:** aumente o número em `?v=` no `index.html`, para os navegadores baixarem a versão nova.

## Desenvolvimento

Requer apenas o Node.js, sem dependências.

```sh
node --test                    # testes
node tests/servidor-local.js   # http://localhost:8123, com pessoas fictícias (senha 123456)
```
