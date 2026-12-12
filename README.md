# Check-in · GDG Goiânia

Check-in de evento pelo nome, com senha para a equipe. A página fica no GitHub Pages; um Google Apps Script lê as respostas do Google Forms e grava as presenças em uma planilha privada.

**Este repositório não guarda dados de participantes, a senha nem o ID do formulário.** Eles ficam nas propriedades do Apps Script.

## Configurar o Apps Script

Use a conta dona do formulário.

1. Em [script.new](https://script.new), cole `apps-script/Code.gs`. Em *Configurações do projeto*, ative a exibição do `appsscript.json` e cole o conteúdo de `apps-script/appsscript.json`.
2. Em *Configurações do projeto > Propriedades do script*, crie `FORM_ID` com o trecho entre `/d/` e `/edit` no link de edição do formulário.
3. No editor, execute `configurar` e autorize. O registro mostra a senha de 6 números, sorteada pelo script, o total de inscritos e o link da planilha. Para trocar a senha, edite a propriedade `SENHA`. Se entrarem inscrições novas, execute `configurar` de novo.
4. Em *Implantar > Nova implantação > App da Web*, escolha executar como **você** e acesso para **qualquer pessoa**.
5. Copie a URL terminada em `/exec` para `config.js`.

Ao alterar o `Code.gs`, edite a implantação existente e escolha uma nova versão, para manter a URL.

## Publicar

No GitHub: *Settings > Pages > Deploy from a branch*, pasta `/ (root)`.

## Certificados

Depois do evento, *Baixar CSV dos presentes* gera nome, e-mail e horário de quem fez check-in. O arquivo tem dados pessoais: não o envie para este repositório (o `.gitignore` já bloqueia `*.csv`).

## Testar

```sh
node --test
node tests/servidor-local.js
```

O segundo comando abre a página em `http://localhost:8123` com pessoas fictícias (senha `123456`).
