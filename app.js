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
  // O QR abre o app com ?par=…; guardamos por 60 min para valer também depois de instalar (o app instalado abre sem o ?par)
  const p = new URLSearchParams(location.search).get('par');
  if (p) {
    try { const j = JSON.parse(new TextDecoder().decode(b64u.dec(p))); if (j.t && j.k && j.v) { guardar('par-pendente', { ...j, ate: Date.now() + 3600e3 }); return j; } } catch { }
  }
  const s = ler('par-pendente');
  return s && s.ate > Date.now() ? s : null;
}

// Android: o Chrome avisa quando o app pode ser instalado; mostramos o nosso próprio botão "Instalar o app"
let pedidoInstalar = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); pedidoInstalar = e; desenhar(); });
window.addEventListener('appinstalled', () => { pedidoInstalar = null; desenhar(); });
function cartaoInstalar() {
  if (instalado || ehIOS) return null;
  if (pedidoInstalar) {
    return h('section', { class: 'cartao' }, h('p', { class: 'olho' }, 'Instalar'), h('h2', {}, 'Coloque o app na tela inicial'),
      h('p', {}, 'Fica com o ícone da LC, abre como um app e recebe os avisos.'),
      h('div', { class: 'acoes' }, h('button', { class: 'btn', type: 'button', onclick: async () => {
        const e = pedidoInstalar; pedidoInstalar = null; e.prompt(); await e.userChoice; desenhar();
      } }, 'Instalar o app')));
  }
  return h('section', { class: 'cartao' }, h('p', { class: 'olho' }, 'Instalar'), h('h2', {}, 'Coloque o app na tela inicial'),
    h('p', {}, 'No Chrome, toque nos três pontinhos ⋮ (canto de cima) e escolha "Instalar app" ou "Adicionar à tela inicial". '
      + 'Se esta página abriu dentro do leitor da câmera ou de outro app, toque em ⋮ → "Abrir no Chrome" antes.'));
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
    try { localStorage.removeItem('par-pendente'); } catch { }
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
    tela.append(cartaoInstalar() || '', h('section', { class: 'cartao' }, h('p', { class: 'olho' }, 'Conexão'), h('h2', {}, 'Receber os avisos aqui'),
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
  const todos = await avisos();
  const informe = todos.find(a => a.app === 'informe');
  const lista = todos.filter(a => a.app !== 'informe');
  const ultimoBackup = lista.find(a => a.app === 'backup');
  tela.append(cartaoInforme(informe));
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

/* ---------- informe da Central LC: projetos por empresa, estágio, pendências e alertas ---------- */
const corValida = c => /^#[0-9a-f]{6}$/i.test(c || '') ? c : '#8fa3c8';
function cartaoInforme(inf) {
  if (!inf || !inf.resumo) {
    return h('section', { class: 'cartao' }, h('p', { class: 'olho' }, 'Informe LC'), h('h2', {}, 'Aguardando o primeiro informe'),
      h('p', {}, 'A Central LC do computador manda aqui um resumo dos projetos sempre que algo muda (no máximo a cada hora).'));
  }
  const r = inf.resumo, g = {};
  for (const p of r.projetos || []) (g[p.e] ??= []).push(p);
  const pend = (r.projetos || []).reduce((s, p) => s + (p.p || 0), 0);
  const app = Object.entries(r.app_claude || {}).sort((a, b) => b[1] - a[1]);
  return h('section', { class: 'cartao informe' },
    h('p', { class: 'olho' }, 'Informe LC'),
    h('div', { class: 'inf-numeros' },
      h('div', {}, h('b', {}, (r.projetos || []).length), h('span', {}, 'projetos')),
      h('div', {}, h('b', {}, pend), h('span', {}, 'pendências')),
      h('div', { class: (r.criticos || []).length ? 'ruim' : 'bom' }, h('b', {}, (r.criticos || []).length), h('span', {}, 'críticos'))),
    (r.criticos || []).length || (r.avisos || []).length ? h('ul', { class: 'inf-alertas' },
      (r.criticos || []).map(t => h('li', { class: 'crit' }, t)), (r.avisos || []).map(t => h('li', {}, t))) : h('p', { class: 'bom-txt' }, 'Nenhum alerta.'),
    Object.entries(g).map(([e, ps]) => h('div', { class: 'inf-emp', style: `--cor:${corValida((r.cores || {})[e])}` }, h('h3', {}, e),
      ps.map(p => h('div', { class: 'inf-proj' },
        h('div', { class: 'inf-linha' }, h('b', {}, p.n), h('span', { class: 'inf-est' }, p.s)),
        h('small', {}, (p.p ? `${p.p} pendência${p.p > 1 ? 's' : ''}` : 'sem pendências') + (p.l === true ? ' · sistema ligado' : p.l === false ? ' · sistema desligado' : '')),
        p.x ? h('small', { class: 'inf-prox' }, '→ ' + p.x) : null)))),
    app.length ? h('p', { class: 'inf-app' }, 'No app Claude: ' + app.map(([e, n]) => `${e} ${n}`).join(' · ')) : null,
    h('small', { class: 'inf-quando' }, 'Atualizado em ' + new Date(r.gerado || inf.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })));
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => { });
navigator.serviceWorker?.addEventListener('message', e => { if (e.data === 'novo-aviso') desenhar(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) desenhar(); });
desenhar();
