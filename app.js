'use strict';
/* LC Projetos e Gestão — tela do app. A conexão com o computador vem do QR Code (?par=...): o celular cria a assinatura
   de notificações e a envia, cifrada com a chave do QR, por um canal de uso único (ntfy.sh). */
const $ = s => document.querySelector(s);
const h = (tag, attrs = {}, ...filhos) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (v == null || v === false) continue; if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v); }
  for (const f of filhos.flat()) if (f != null && f !== false) e.append(f instanceof Node ? f : String(f));
  return e;
};
const b64u = {
  dec: s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0)),
  enc: b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
};
const guardar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } };
const ler = (k, p = null) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : p; } catch { return p; } };

/* ---------- avisos guardados (o service worker grava cada aviso recebido) ---------- */
function abrirBanco() {
  return new Promise((ok, erro) => {
    const r = indexedDB.open('lc-avisos', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('avisos', { keyPath: 'id', autoIncrement: true });
    r.onsuccess = () => ok(r.result); r.onerror = () => erro(r.error);
  });
}
async function avisos() {
  try {
    const db = await abrirBanco();
    return await new Promise(ok => { const q = db.transaction('avisos').objectStore('avisos').getAll(); q.onsuccess = () => ok(q.result.reverse()); q.onerror = () => ok([]); });
  } catch { return []; }
}

/* ---------- estados ---------- */
const ehIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const instalado = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const suporta = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && window.isSecureContext;

function parametros() {
  const p = new URLSearchParams(location.search).get('par');
  if (!p) return null;
  try { const j = JSON.parse(new TextDecoder().decode(b64u.dec(p))); return j.t && j.k && j.v ? j : null; } catch { return null; }
}

async function conectar(par, botao, msg) {
  botao.disabled = true; msg.textContent = 'Pedindo permissão para avisos…'; msg.className = '';
  try {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') throw new Error('Os avisos foram bloqueados. Permita as notificações para "LC Projetos" nas configurações do celular e toque de novo.');
    msg.textContent = 'Conectando ao computador…';
    const reg = await navigator.serviceWorker.ready;
    const antiga = await reg.pushManager.getSubscription(); if (antiga) await antiga.unsubscribe();
    const assinatura = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u.dec(par.v) });
    const corpo = new TextEncoder().encode(JSON.stringify({ assinatura: assinatura.toJSON(), aparelho: ehIOS ? 'iPhone' : 'Android', em: new Date().toISOString() }));
    const chave = await crypto.subtle.importKey('raw', b64u.dec(par.k), 'AES-GCM', false, ['encrypt']);
    const nonce = crypto.getRandomValues(new Uint8Array(12));
    const cifrado = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, chave, corpo));
    const pacote = new Uint8Array(12 + cifrado.length); pacote.set(nonce); pacote.set(cifrado, 12);
    const r = await fetch('https://ntfy.sh/' + encodeURIComponent(par.t), { method: 'POST', body: b64u.enc(pacote), referrerPolicy: 'no-referrer' });
    if (!r.ok) throw new Error('Não consegui falar com o computador (' + r.status + '). Confira a internet e toque de novo.');
    guardar('conectado', { desde: new Date().toISOString() });
    history.replaceState(null, '', location.pathname);
    desenhar();
  } catch (e) {
    msg.textContent = e.message || String(e); msg.className = 'erro-txt'; botao.disabled = false;
  }
}

async function desenhar() {
  const tela = $('#tela'); tela.replaceChildren();
  const par = parametros();
  const conectado = ler('conectado');

  if (!suporta && !(ehIOS && !instalado)) {
    tela.append(h('section', { class: 'cartao' }, h('h2', {}, 'Este navegador não recebe avisos'),
      h('p', {}, 'Abra este app no Chrome (Android) ou no Safari (iPhone, iOS 16.4 ou mais novo).')));
    return;
  }
  if (ehIOS && !instalado) {
    tela.append(h('section', { class: 'cartao' }, h('p', { class: 'olho' }, 'iPhone · primeiro passo'), h('h2', {}, 'Instale o app na tela de início'),
      h('ol', { class: 'passos' },
        h('li', {}, h('span', {}, 'Toque no botão ', h('b', {}, 'Compartilhar'), ' (quadrado com seta para cima), embaixo da tela.')),
        h('li', {}, h('span', {}, 'Escolha ', h('b', {}, 'Adicionar à Tela de Início'), ' e toque em ', h('b', {}, 'Adicionar'), '.')),
        h('li', {}, h('span', {}, 'Abra o app ', h('b', {}, 'LC Projetos'), ' pelo ícone novo e toque em ', h('b', {}, 'Conectar este celular'), '.')))));
    return;
  }
  if (par && !conectado) {
    const msg = h('p', { role: 'status' });
    const botao = h('button', { class: 'btn', type: 'button' }, 'Conectar este celular');
    botao.addEventListener('click', () => conectar(par, botao, msg));
    tela.append(h('section', { class: 'cartao' }, h('p', { class: 'olho' }, 'Conexão'), h('h2', {}, 'Receber os avisos aqui'),
      h('p', {}, 'Toque no botão e permita as notificações. O celular passa a receber o resultado de cada backup — e, no futuro, avisos dos outros projetos.'),
      h('div', { class: 'acoes' }, botao), msg));
    return;
  }
  if (!conectado) {
    tela.append(h('section', { class: 'cartao' }, h('p', { class: 'olho' }, 'Bem-vindo'), h('h2', {}, 'Conecte pelo computador'),
      h('p', {}, 'No computador, dê dois cliques em "Conectar Celular ao App.bat" (pasta BACKUP GERAL) e aponte a câmera do celular para o QR Code que aparecer.')));
    return;
  }
  // conectado: situação e histórico
  const lista = await avisos();
  const ultimoBackup = lista.find(a => a.app === 'backup');
  const selo = !ultimoBackup ? ['nada', '…'] : ultimoBackup.ok ? ['ok', '✓'] : ['erro', '!'];
  const d = ultimoBackup && ultimoBackup.detalhes || {};
  tela.append(
    h('section', { class: 'cartao' }, h('p', { class: 'olho' }, 'Backup Geral'),
      h('div', { class: 'estado' }, h('div', { class: 'selo ' + selo[0] }, selo[1]),
        h('div', {}, h('b', {}, !ultimoBackup ? 'Aguardando o primeiro backup' : ultimoBackup.ok ? 'Último backup concluído' : 'Último backup com problema'),
          h('small', {}, ultimoBackup ? new Date(ultimoBackup.em).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'Sexta às 20h30 (sábado às 14h, se preciso)'))),
      ultimoBackup && ultimoBackup.ok ? h('div', { class: 'detalhes' },
        h('div', {}, h('b', {}, d.gb ?? '—'), h('span', {}, 'GB')), h('div', {}, h('b', {}, d.arquivos ?? '—'), h('span', {}, 'arquivos')),
        h('div', {}, h('b', {}, d.minutos ?? '—'), h('span', {}, 'min'))) : (ultimoBackup ? h('p', { class: 'erro-txt' }, ultimoBackup.corpo) : '')),
    h('section', { class: 'cartao' }, h('p', { class: 'olho' }, 'Histórico de avisos'),
      lista.length ? h('ul', { class: 'historico' }, lista.slice(0, 30).map(a => h('li', {}, h('span', { class: 'i' }, a.ok === false ? '❌' : a.ok ? '✅' : '🔔'),
        h('div', {}, h('b', {}, String(a.titulo || '').replace(/^[\u2705\u274C\uD83D\uDD14]+\s*/u, '').replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, '')), h('small', {}, new Date(a.em).toLocaleString('pt-BR') + (a.corpo ? '\n' + a.corpo : '')))))) : h('p', { class: 'vazio' }, 'Nenhum aviso ainda.')),
    h('section', { class: 'acoes' },
      h('button', { class: 'btn sec', type: 'button', onclick: async () => {
        const reg = await navigator.serviceWorker.ready;
        reg.showNotification('LC Projetos', { body: 'Teste: as notificações deste celular estão funcionando.', icon: 'icones/icone-192.png', badge: 'icones/selo-96.png' });
      } }, 'Testar notificação neste celular'),
      h('button', { class: 'btn sec', type: 'button', onclick: async () => {
        const reg = await navigator.serviceWorker.ready; const s = await reg.pushManager.getSubscription(); if (s) await s.unsubscribe();
        try { localStorage.removeItem('conectado'); } catch { }
        desenhar();
      } }, 'Desconectar este celular')));
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
navigator.serviceWorker?.addEventListener('message', e => { if (e.data === 'novo-aviso') desenhar(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) desenhar(); });
desenhar();
