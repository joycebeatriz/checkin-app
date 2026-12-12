// Página com dados fictícios: node tests/servidor-local.js (senha: 123456, ou a da variável SENHA)
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { criarServidor } = require('./falso-google');

const TIPOS = {
  '/index.html': 'text/html', '/style.css': 'text/css', '/app.js': 'text/javascript',
  '/img/estrela.webp': 'image/webp', '/img/gdg-goiania.png': 'image/png', '/img/icone.png': 'image/png',
};
const servidor = criarServidor(process.env.SENHA);

http.createServer(async (req, res) => {
  if (req.method === 'POST') {
    let corpo = '';
    for await (const parte of req) corpo += parte;
    return res.end(servidor.post(corpo));
  }
  const { pathname } = new URL(req.url, 'http://localhost');
  const url = pathname === '/' ? '/index.html' : pathname;
  if (url === '/config.js') return res.end("const API_URL = '/api';");
  if (!TIPOS[url]) return res.writeHead(404).end();
  res.setHeader('Content-Type', TIPOS[url]);
  res.end(fs.readFileSync(path.join(__dirname, '..', url)));
}).listen(8123, '127.0.0.1', () => console.log('http://localhost:8123'));
