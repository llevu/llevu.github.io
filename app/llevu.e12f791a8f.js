
/* ============================================================
   Llevu — viajes y envíos. Un solo archivo, backend en Supabase.
   ============================================================ */

/* ---- 1. Configuración (o usa el botón "Configurar Supabase") ---- */
const CFG = {
  /* Google Maps: teselas (Map Tiles API) y, de plan B, la librería (Maps
     JavaScript API). La clave se ve en el navegador, así que su protección
     está en Google Cloud: restringida a https://llevu.github.io/* y
     __file_url__//* (la app), solo a esas dos APIs y con tope diario.
     Vacía o rechazada, el mapa sigue con las teselas de abajo. */
  GMAPS_KEY: window.LLEVU_GMAPS_KEY || '',   // se define arriba, en <head>
  SUPABASE_URL: window.LLEVU_SB.url,      // ej: https://xxxxxxxx.supabase.co
  SUPABASE_ANON_KEY: window.LLEVU_SB.anon, // clave anon pública

  /* Mapa base. CARTO estampa "API KEY REQUIRED" sobre las teselas
     cuando la petición llega sin referer, por ejemplo al abrir este
     archivo con doble clic (file://). Servido desde un dominio real
     se ven limpias. Si prefieres no depender de CARTO, cambia las dos
     líneas por las de OpenStreetMap, que no piden llave:
       https://tile.openstreetmap.org/{z}/{x}/{y}.png                  */
  CARTO_KEY: 'cb1_2nsz_1_2e810fa90ac9971bc0c7f6b9',
  /* El conductor ve un mapa limpio para que la ruta resalte; el
     pasajero uno con locales y referencias, que le sirven para
     reconocer dónde está poniendo el punto. */
  TILES_CLARO:  'https://basemaps.cartocdn.com/rastertiles/light_all/{z}/{x}/{y}{r}.png?key=cb1_2nsz_1_2e810fa90ac9971bc0c7f6b9',
  /* Pasajero: el mapa estándar de OpenStreetMap, que rotula centros
     comerciales (Quicentro, CCI...), tiendas, bancos, farmacias,
     parques y paradas: lo que hace falta para reconocer un lugar. */
  TILES_LUGARES:'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  /* Si OpenStreetMap no responde (o bloquea la petición), el pasajero
     vuelve al mapa de CARTO con calles y referencias. */
  TILES_RESPALDO:'https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key=cb1_2nsz_1_2e810fa90ac9971bc0c7f6b9',
  TILES_OSCURO: 'https://basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}{r}.png?key=cb1_2nsz_1_2e810fa90ac9971bc0c7f6b9'
};

/* ---- 2. Utilidades ---- */
const $  = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const money = n => '$' + Number(n || 0).toFixed(2);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const iniciales = n => (n || '?').trim().split(/\s+/).slice(0, 2).map(p => p[0]).join('').toUpperCase();
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* Preferencias que viven en el navegador (tema, alto del panel, avisos leídos) */
const guardarLocal = (k, v) => { try { localStorage.setItem('ruta:' + k, v); } catch (e) {} };
const leerLocal = (k, d = null) => { try { const v = localStorage.getItem('ruta:' + k); return v === null ? d : v; } catch (e) { return d; } };

/* Si el proyecto ya se conectó antes con el botón "Configurar
   Supabase", se recuerda: antes había que reescribir la URL y la
   clave en cada recarga. */
if (!CFG.SUPABASE_URL)      CFG.SUPABASE_URL      = leerLocal('url', '');
if (!CFG.SUPABASE_ANON_KEY) CFG.SUPABASE_ANON_KEY = leerLocal('key', '');

/* Última ubicación conocida, redondeada a ~10 m. La próxima vez la app
   abre ahí y no en el centro de Quito (sin bajar dos veces las teselas);
   el GPS la corrige en cuanto contesta. Se borra al cerrar sesión. */
function posGuardada() {
  try {
    const p = JSON.parse(leerLocal('pos') || 'null');
    if (p && p.lat > -5.05 && p.lat < 1.70 && p.lng > -81.15 && p.lng < -75.05) return { lat: +p.lat, lng: +p.lng };
  } catch (e) {}
  return null;
}
function guardarPos(p) {
  if (!p || !(p.lat > -5.05 && p.lat < 1.70 && p.lng > -81.15 && p.lng < -75.05)) return;
  if (p.lat === -0.1807 && p.lng === -78.4678) return;   // el centro de Quito por omisión no es una posición
  const ahora = Date.now();
  if (guardarPos.t && ahora - guardarPos.t < 30000) return;
  guardarPos.t = ahora;
  guardarLocal('pos', JSON.stringify({ lat: +p.lat.toFixed(4), lng: +p.lng.toFixed(4) }));
}

/* Fechas en lenguaje corriente */
function hace(iso) {
  const seg = (Date.now() - new Date(iso).getTime()) / 1000;
  if (seg < 60) return 'ahora';
  if (seg < 3600) return 'hace ' + Math.floor(seg / 60) + ' min';
  if (seg < 86400) return 'hace ' + Math.floor(seg / 3600) + ' h';
  if (seg < 604800) return 'hace ' + Math.floor(seg / 86400) + ' d';
  return new Date(iso).toLocaleDateString('es-EC', { day: '2-digit', month: 'short' });
}
const horaCorta = iso => new Date(iso).toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' });

/* Marca en SVG: sirve de favicon y de icono de los avisos */
const ICONO = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="15" fill="#0A5AFF"/><circle cx="42" cy="22" r="9" fill="#fff"/></svg>');

/* Iconos en SVG. Windows y Ubuntu dibujan los emojis y los símbolos
   de caja con tipografías distintas, así que ninguna parte de la
   interfaz depende de ellos. */
const svgi = (cuerpo, clase = '') => `<svg class="ic ${clase}" viewBox="0 0 24 24" aria-hidden="true">${cuerpo}</svg>`;
const IC = {
  sobre:    c => svgi('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 7 8.5 6 8.5-6"/>', c),
  caja:     c => svgi('<path d="M21 8.2v7.6a2 2 0 0 1-1 1.7l-7 3.9a2 2 0 0 1-2 0l-7-3.9a2 2 0 0 1-1-1.7V8.2a2 2 0 0 1 1-1.7l7-3.9a2 2 0 0 1 2 0l7 3.9a2 2 0 0 1 1 1.7z"/><path d="m3.4 7.4 8.6 4.8 8.6-4.8"/><path d="M12 21.5V12.2"/>', c),
  bulto:    c => svgi('<rect x="2.5" y="7" width="19" height="13" rx="2"/><path d="M2.5 12h19M8 7V4.5h8V7"/>', c),
  rayo:     c => svgi('<path d="M13 2.5 4.5 13.5H11l-1 8 9-11.5H12z"/>', c),
  reloj:    c => svgi('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.2V12l3.2 2"/>', c),
  agenda:   c => svgi('<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>', c),
  carro:    c => svgi('<path d="M4.5 16.5v2.2h3v-2.2M16.5 16.5v2.2h3v-2.2"/><path d="M3.2 16.5h17.6v-4l-1.8-4.4a1.6 1.6 0 0 0-1.5-1H7a1.6 1.6 0 0 0-1.5 1L3.2 12.5z"/><path d="M6.5 14.4h.01M17.5 14.4h.01"/>', c),
  camioneta:c => svgi('<path d="M2.5 16.5V9.5h10v7M12.5 11.5h4.6l2.9 3v2h-1.5"/><circle cx="7" cy="17" r="1.9"/><circle cx="16.8" cy="17" r="1.9"/><path d="M2.5 16.5h2.6M9 16.5h5.9"/>', c),
  camion:   c => svgi('<path d="M2.5 16.5V5.5h11.5v11M14 9.5h3.7l3.3 3.6v3.4h-1.6"/><circle cx="6.5" cy="17.2" r="1.9"/><circle cx="17.4" cy="17.2" r="1.9"/><path d="M2.5 16.5h2.1M8.4 16.5h7.1"/>', c),
  moto:     c => svgi('<circle cx="5.5" cy="16.5" r="3"/><circle cx="18.5" cy="16.5" r="3"/><path d="M5.5 16.5 9.2 11h4.6l2.2 5.5"/><path d="M13.8 11 12.5 7.5H10M15 6.5h2.4l1.1 3.6-2.3 6.4"/>', c),
  pin:      c => svgi('<path d="M12 21s7-5.7 7-11a7 7 0 1 0-14 0c0 5.3 7 11 7 11z"/><circle cx="12" cy="10" r="2.6"/>', c),
  bandera:  c => svgi('<path d="M5 21V4M5 4.8h11.5l-1.8 3.4 1.8 3.4H5"/>', c),
  ruta:     c => svgi('<circle cx="6" cy="18.5" r="2.5"/><circle cx="18" cy="5.5" r="2.5"/><path d="M15.5 5.5H9.8a3.3 3.3 0 0 0 0 6.6h4.4a3.3 3.3 0 0 1 0 6.4H8.5"/>', c),
  crono:    c => svgi('<circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.8v3.7l2.6 1.6M9.4 2.8h5.2"/>', c),
  personas: c => svgi('<circle cx="9" cy="8" r="3.4"/><path d="M2.8 20c0-3.4 2.8-5.4 6.2-5.4s6.2 2 6.2 5.4"/><path d="M16.5 5.2a3.2 3.2 0 0 1 0 6M18 14.9c2 .6 3.4 2.1 3.4 4.4"/>', c),
  persona:  c => svgi('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6 8-6s8 2 8 6"/>', c),
  billete:  c => svgi('<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.6"/><path d="M6 12h.01M18 12h.01"/>', c),
  nota:     c => svgi('<path d="M20 15.5a2 2 0 0 1-2 2H8l-4 3.5V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2z"/><path d="M8 8h8M8 11.8h5"/>', c),
  chat:     c => svgi('<path d="M20 15.5a2 2 0 0 1-2 2H8l-4 3.5V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2z"/>', c),
  telefono: c => svgi('<path d="M21 16.4v2.6a2 2 0 0 1-2.2 2 19.4 19.4 0 0 1-8.5-3 19 19 0 0 1-5.9-5.9 19.4 19.4 0 0 1-3-8.5A2 2 0 0 1 3.4 2H6a2 2 0 0 1 2 1.7c.1 1 .4 2 .7 2.9a2 2 0 0 1-.5 2.1L7.1 9.9a15.5 15.5 0 0 0 5.8 5.8l1.2-1.1a2 2 0 0 1 2.1-.5c.9.3 1.9.6 2.9.7a2 2 0 0 1 1.9 2z"/>', c),
  candado:  c => svgi('<rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V7.6a4 4 0 0 1 8 0v2.9"/>', c),
  poder:    c => svgi('<path d="M12 3.5v8.8"/><path d="M17.6 6.6a8 8 0 1 1-11.2 0"/>', c),
  buscar:   c => svgi('<circle cx="11" cy="11" r="7"/><path d="m20.5 20.5-4.4-4.4"/>', c),
  cerrar:   c => svgi('<path d="M6 6l12 12M18 6 6 18"/>', c),
  atras:    c => svgi('<path d="M19 12H5M11 6l-6 6 6 6"/>', c),
  arriba:   c => svgi('<path d="m6 15 6-6 6 6"/>', c),
  abajo:    c => svgi('<path d="m6 9 6 6 6-6"/>', c),
  descargar:c => svgi('<path d="M12 3.5v11.5M7 10.5l5 5 5-5M4.5 20h15"/>', c),
  regalo:   c => svgi('<rect x="3.5" y="8" width="17" height="4.5" rx="1"/><path d="M5 12.5V20h14v-7.5M12 8v12M12 8c-1.5-3.5-5.5-3.5-5.5-1.2C6.5 8 9 8 12 8zm0 0c1.5-3.5 5.5-3.5 5.5-1.2C17.5 8 15 8 12 8z"/>', c),
  marcador: c => svgi('<path d="M6.5 3.5h11v17l-5.5-4-5.5 4z"/>', c),
  estrella: c => svgi('<path d="m12 3.2 2.7 5.6 6 .9-4.3 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1L3.3 9.7l6-.9z"/>', (c || '') + ' solido'),
  escudo:   c => svgi('<path d="M12 2.7 4.8 5.6v5.9c0 4.4 3 8.5 7.2 9.8 4.2-1.3 7.2-5.4 7.2-9.8V5.6z"/>', c),
  casa:     c => svgi('<path d="M3.5 11 12 3.6l8.5 7.4"/><path d="M5.6 12.6V20h12.8v-7.4"/><path d="M9.8 20v-5h4.4v5"/>', c),
  maletin:  c => svgi('<rect x="2.8" y="7.2" width="18.4" height="12.6" rx="2.4"/><path d="M8.6 7.2V5.4a2 2 0 0 1 2-2h2.8a2 2 0 0 1 2 2v1.8"/>', c),
  birrete:  c => svgi('<path d="m12 4 9.5 4.4L12 12.8 2.5 8.4z"/><path d="M6.2 10.4v4.8c0 1.6 2.6 2.9 5.8 2.9s5.8-1.3 5.8-2.9v-4.8"/>', c),
  familia:  c => svgi('<circle cx="8" cy="8.5" r="3"/><circle cx="16.5" cy="9.5" r="2.4"/><path d="M2.5 19.5c0-3 2.5-4.8 5.5-4.8s5.5 1.8 5.5 4.8"/><path d="M15.5 14.9c2.7 0 4.8 1.4 4.8 4"/>', c),
  pesa:     c => svgi('<path d="M4 9v6M7 6.5v11M17 6.5v11M20 9v6M7 12h10"/>', c),
  ola:      c => svgi('<circle cx="12" cy="12" r="8.5"/><path d="M12 8v4l2.5 2.5"/>', c),
  waze:     c => svgi('<circle cx="12" cy="10.5" r="7.5"/><path d="M9.4 9.2h.01M14.6 9.2h.01M9.6 13c1.4 1.3 3.4 1.3 4.8 0"/><path d="M6.6 16.6 5 20.5M17.4 16.6 19 20.5"/>', c)
};

/* Tema claro / oscuro. Se resuelve aquí y se estampa en <html data-tema>
   para que el CSS necesite un solo bloque de variables. */
const TEMAS = { auto: 'Según el sistema', claro: 'Claro', oscuro: 'Oscuro' };
function aplicarTema(t) {
  if (t) { S.tema = t; guardarLocal('tema', t); }
  const oscuro = S.tema === 'oscuro' ||
    (S.tema === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.tema = oscuro ? 'oscuro' : 'claro';
  if (mapa.m) mapa.pintarTeselas();
}

/* Avisos del sistema operativo y vibración: el conductor casi nunca
   tiene la app en primer plano cuando entra una solicitud. */
const vibrar = p => { try { navigator.vibrate && navigator.vibrate(p); } catch (e) {} };
function pedirAvisos() {
  try {
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
  } catch (e) {}
}
/* Dentro del APK la página habla con Flutter por este canal: Flutter
   muestra la notificación del sistema con sonido aunque la app esté en
   segundo plano (el WebView no tiene la API Notification). */
const enApp = () => !!(window.RutaNativo && window.RutaNativo.postMessage);
/* Mini App de Telegram (@LlevuBot): Telegram abre la página con
   #tgWebAppData=… en la dirección. Se recuerda en la pestaña porque la app
   puede cambiar el hash después. */
const enTelegram = (() => {
  let si = /tgWebApp/.test(location.hash);
  try { if (si) sessionStorage.setItem('llevu:tg', '1'); else si = sessionStorage.getItem('llevu:tg') === '1'; } catch (e) {}
  return () => si && !enApp();
})();
function prepararTelegram() {
  if (!enTelegram()) return;
  document.documentElement.classList.add('en-telegram');
  /* La librería de Telegram ya se pidió en <head> (arranque rápido) */
  /* WhatsApp, Waze y Google Maps se abren fuera de Telegram */
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[href^="http"]');
    const tg = window.Telegram && window.Telegram.WebApp;
    if (!a || !tg || !tg.openLink || a.host === location.host) return;
    e.preventDefault();
    tg.openLink(a.href);
  });
}
prepararTelegram();

/* ---------- Entrar con Telegram ----------
   Telegram le pasa a la Mini App un initData firmado con el token del bot.
   La función telegram-login revisa esa firma y abre la sesión de Llevu de
   esa persona; la primera vez crea la cuenta con el número que Telegram
   confirma (supabase/functions/telegram-login, migracion_v8_telegram.sql). */
const tgInitData = (() => {
  let d = '';
  try {
    d = new URLSearchParams(location.hash.slice(1)).get('tgWebAppData') || '';
    if (d) sessionStorage.setItem('llevu:tgdata', d); else d = sessionStorage.getItem('llevu:tgdata') || '';
  } catch (e) {}
  return d;
})();
async function telegramLogin(accion, jwt) {
  const h = { 'Content-Type': 'application/json', apikey: CFG.SUPABASE_ANON_KEY };
  if (jwt) h.Authorization = 'Bearer ' + jwt;
  try {
    const r = await fetch(CFG.SUPABASE_URL + '/functions/v1/telegram-login',
      { method: 'POST', headers: h, body: JSON.stringify({ accion, initData: tgInitData }) });
    return await r.json();
  } catch (e) { return { estado: 'error', mensaje: 'Sin conexión con el servidor, revisa tu internet' }; }
}
/* Canjea el token que devolvió telegram-login por la sesión de Supabase */
async function abrirSesionTelegram(r) {
  const api = conectar();
  if (!api || !r || r.estado !== 'ok') return false;
  const { data, error } = await api.sb.auth.verifyOtp({ token_hash: r.token_hash, type: r.tipo || 'magiclink' });
  if (error || !data || !data.user) { console.warn('[Llevu] telegram', error); return false; }
  S.user = data.user;
  if (!S.perfil) await cargarPerfil();
  return !!S.perfil;
}
async function entrarConTelegram() {
  if (!enTelegram() || !tgInitData) return false;
  const r = await telegramLogin('entrar');
  S.tgEstado = r;
  return abrirSesionTelegram(r);
}
function pintarAccesoTelegram() {
  const card = $('.auth-card');
  if (!card || !enTelegram() || !tgInitData) return;
  card.classList.add('tg-modo');
  const n = (S.tgEstado && S.tgEstado.nombre) || '';
  $('#tg-hola').textContent = n ? `Hola, ${n} 👋` : 'Hola 👋';
  /* Llegó desde "Quiero ser conductor": ese botón va resaltado */
  if (new URLSearchParams(location.search).has('conductor')) $('#tg-conductor').classList.add('primary');
}
async function continuarConNumero() {
  const tg = window.Telegram && window.Telegram.WebApp;
  const btn = $('#tg-numero');
  const crear = async () => {
    btn.disabled = true; btn.textContent = 'Creando tu cuenta...';
    try {
      let r;
      /* El número le llega al bot unos segundos después de compartirlo */
      for (let i = 0; i < 12; i++) {
        r = await telegramLogin('crear');
        if (r.estado !== 'sin_telefono') break;
        await new Promise(ok => setTimeout(ok, 1500));
      }
      if (r.estado === 'sin_telefono') return toast('No nos llegó tu número. Vuelve a intentarlo', 'bad');
      if (r.estado === 'invalido') return toast('Cierra Llevu y ábrelo de nuevo desde Telegram', 'bad');
      if (!await abrirSesionTelegram(r)) return toast(r.mensaje || 'No pudimos crear tu cuenta, intenta de nuevo', 'bad');
      arrancarApp();
    } finally {
      btn.disabled = false; btn.textContent = '📱 Continuar con mi número';
    }
  };
  if (S.tgEstado && S.tgEstado.telefono) return crear();
  if (!tg || !tg.requestContact) return toast('Actualiza Telegram para crear tu cuenta con tu número', 'bad');
  tg.requestContact(ok => { if (ok) crear(); else toast('Necesitamos tu número para crear tu cuenta', 'bad'); });
}
/* Quien entra con correo y PIN dentro de Telegram queda unido a su
   Telegram: la próxima vez entra solo. Una vez por cuenta y teléfono. */
async function vincularTelegram() {
  if (!enTelegram() || !tgInitData || !S.user || !S.api) return;
  const marca = 'tg_vinculado_' + S.user.id;
  if (leerLocal(marca)) return;
  try {
    const { data } = await S.api.sb.auth.getSession();
    const jwt = data && data.session && data.session.access_token;
    if (!jwt) return;
    const r = await telegramLogin('vincular', jwt);
    if (['ok', 'otra_cuenta', 'ya_tiene_otro', 'no_permitido'].includes(r.estado)) guardarLocal(marca, r.estado);
  } catch (e) {}
}

function nativo(msg) {
  try { if (enApp()) window.RutaNativo.postMessage(JSON.stringify(msg)); } catch (e) {}
}
/* Cada aviso lleva una clave (p. ej. 'nueva:<id>'). El servicio de segundo
   plano del APK usa las mismas claves, así un mismo hecho suena una sola
   vez aunque lo detecten la página y el servicio a la vez. */
const AVISOS_FUERTES = ['nueva', 'aceptado', 'llegada'];
function avisar(titulo, cuerpo, tonoAviso, clave) {
  const fuerte = AVISOS_FUERTES.includes(tonoAviso);
  const visible = document.visibilityState === 'visible';
  vibrar(fuerte ? RING_VIBRA : [50, 70, 50]);
  /* En el APK con la app en segundo plano suena la notificación del
     sistema (tono propio del canal); si sonara también la página se
     escucharían dos tonos encimados. */
  if (tonoAviso && (visible || !enApp())) {
    if (tonoAviso === 'nueva') sonarAlerta('nueva', visible ? 6 : 10);
    else if (tonoAviso === 'aceptado' || tonoAviso === 'llegada') sonarAlerta(tonoAviso === 'llegada' ? 'nueva' : 'aceptado', 2);
    else sonido(tonoAviso);
  }
  nativo({ tipo: 'aviso', titulo, cuerpo, fuerte, clave: clave || null });
  if (visible) { toast(cuerpo ? `${titulo}: ${cuerpo}` : titulo); return; }
  notificarWeb(titulo, cuerpo, fuerte, clave);
}
/* Notificación del navegador. Con service worker (sw.js junto a esta
   página) queda fija hasta que se toca y vibra aunque la pestaña esté
   atrás; sin él se usa la Notification simple. */
let swReg = null;
function registrarSW() {
  if (registrarSW.hecho || enApp() || !('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
  registrarSW.hecho = true;
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => { swReg = r; }).catch(() => {});
}
/* El service worker abre Llevu con la copia guardada en el teléfono (al
   instante) y de fondo trae la página de internet. Si había una versión
   nueva avisa: si la persona todavía no tocó nada, se recarga sola en ese
   momento (casi siempre antes de que se note); si ya la está usando, la
   versión nueva queda para la próxima vez que abra Llevu. */
if ('serviceWorker' in navigator && !enApp()) {
  let tocado = false;
  ['pointerdown', 'keydown'].forEach(t => addEventListener(t, () => { tocado = true; }, { capture: true, passive: true }));
  navigator.serviceWorker.addEventListener('message', e => {
    if (!e.data || e.data.tipo !== 'version-nueva' || tocado || registrarSW.recargando) return;
    registrarSW.recargando = true;
    location.reload();
  });
}
function notificarWeb(titulo, cuerpo, fuerte, clave) {
  if (enApp()) return;
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const opts = { body: cuerpo || '', icon: ICONO, badge: ICONO, tag: clave || 'ruta', renotify: true,
                   requireInteraction: !!fuerte, vibrate: fuerte ? RING_VIBRA : [60, 60, 60], silent: false };
    if (swReg && swReg.showNotification) swReg.showNotification(titulo, opts).catch(() => new Notification(titulo, opts));
    else new Notification(titulo, opts);
  } catch (e) {}
}

/* ---- Sonidos cortos generados con Web Audio ----
   Nada de archivos de audio: se sintetizan con un oscilador, así que
   funcionan igual sin red y detrás de la CSP más estricta, tanto en el
   navegador como dentro del WebView del APK. Los navegadores no dejan
   sonar nada antes de un primer toque del usuario, así que el contexto
   se "despierta" con el primer gesto de la pantalla de acceso. */
let audioCtx = null;
function tonoCtx() {
  if (audioCtx && audioCtx.state !== 'closed') return audioCtx;
  try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; }
  return audioCtx;
}
function tono(freq, ms, vol = .16, retraso = 0, forma = 'sine') {
  const ctx = tonoCtx(); if (!ctx) return;
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  const t0 = ctx.currentTime + retraso;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = forma; osc.frequency.value = freq;
  gain.gain.setValueAtTime(0, t0);
  gain.gain.linearRampToValueAtTime(vol, t0 + .015);
  gain.gain.setValueAtTime(vol, Math.max(t0 + .02, t0 + ms / 1000 - .05));
  gain.gain.exponentialRampToValueAtTime(.001, t0 + ms / 1000);
  osc.connect(gain); gain.connect(ctx.destination);
  osc.start(t0); osc.stop(t0 + ms / 1000 + .03);
}
const RING_VIBRA = [280, 120, 280, 120, 280, 120, 280];
/* Cada sonido es una lista de notas [frecuencia, ms, volumen, retraso s].
   La misma lista sirve para Web Audio y para el WAV de respaldo. */
/* La alerta de "hay algo que atender": ráfagas rápidas de dos tonos
   agudos (como un buscapersonas), con un poco de onda cuadrada para que
   corte el ruido de la calle. Se repite hasta que el usuario toca la
   pantalla (ver sonarAlerta). */
const rafaga = (t0, a, b) => [0, 1, 2].flatMap(i => [[a, 95, .34, t0 + i * .22, 'square'], [b, 95, .34, t0 + i * .22 + .11, 'square']]);
const NOTAS = {
  enviado:  [[880, 90, .16, 0]],
  mensaje:  [[660, 110, .22, 0], [880, 140, .24, .11]],
  nueva:    [...rafaga(0, 1568, 1175), ...rafaga(.85, 1568, 1175), [2093, 320, .38, 1.7, 'triangle']],
  aceptado: [[784, 150, .42, 0, 'triangle'], [988, 150, .42, .17, 'triangle'], [1319, 150, .42, .34, 'triangle'],
             [1568, 380, .45, .51, 'triangle'], ...rafaga(1.05, 1568, 1175)]
};
/* WAV sintetizado en memoria: suena aunque el AudioContext siga
   suspendido (pasa en el WebView al volver de segundo plano). */
const cacheWav = {};
function wavDe(notas) {
  const sr = 22050;
  const fin = Math.max(...notas.map(n => n[3] + n[1] / 1000)) + .05;
  const len = Math.ceil(fin * sr);
  const pcm = new Float32Array(len);
  notas.forEach(([f, ms, vol, ret, forma]) => {
    const i0 = Math.floor(ret * sr), n = Math.floor(ms / 1000 * sr);
    for (let i = 0; i < n && i0 + i < len; i++) {
      const env = Math.min(1, i / (sr * .008), (n - i) / (sr * .03));
      const w = 2 * Math.PI * f * i / sr;
      const onda = forma === 'square' ? (Math.sin(w) + Math.sin(3 * w) / 3 + Math.sin(5 * w) / 5) * .8
                 : forma === 'triangle' ? Math.sin(w) + Math.sin(3 * w) / 9 : Math.sin(w);
      pcm[i0 + i] += onda * vol * env;
    }
  });
  const buf = new ArrayBuffer(44 + len * 2), dv = new DataView(buf);
  const w = (o, s) => [...s].forEach((c, i) => dv.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); dv.setUint32(4, 36 + len * 2, true); w(8, 'WAVEfmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, sr, true); dv.setUint32(28, sr * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  w(36, 'data'); dv.setUint32(40, len * 2, true);
  for (let i = 0; i < len; i++) dv.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 32767, true);
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}
function sonido(tipo) {
  if (leerLocal('sonido', '1') === '0') return;
  const notas = NOTAS[tipo];
  if (!notas) return;
  const ctx = tonoCtx();
  if (ctx && ctx.state === 'running') {
    try { notas.forEach(([f, ms, vol, ret, forma]) => tono(f, ms, vol, ret, forma || 'sine')); return; } catch (e) {}
  }
  try {
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
    const a = new Audio(cacheWav[tipo] || (cacheWav[tipo] = wavDe(notas)));
    a.play().catch(() => {});
  } catch (e) {}
}
/* Alerta insistente: repite el sonido cada 2.6 s hasta `veces` o hasta que
   el usuario toque la pantalla. Así el conductor que tiene el teléfono en
   el soporte se entera aunque no esté mirando. */
let alertaT = null;
function sonarAlerta(tipo, veces) {
  detenerAlerta();
  let n = 0;
  const uno = () => {
    if (n++ >= veces) return detenerAlerta();
    sonido(tipo);
    alertaT = setTimeout(uno, 2600);
  };
  uno();
}
function detenerAlerta() { clearTimeout(alertaT); alertaT = null; }

/* Se despierta el audio en cada toque, no solo en el primero: el WebView
   lo vuelve a suspender cada vez que la app pasa a segundo plano. */
(() => {
  const despertar = () => { const c = tonoCtx(); if (c && c.state === 'suspended') c.resume().catch(() => {}); };
  ['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, detenerAlerta, { passive: true }));
  ['pointerdown', 'touchstart', 'keydown'].forEach(ev => document.addEventListener(ev, despertar, { passive: true }));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') despertar(); });
})();

/* Aviso fijo cuando el teléfono se queda sin datos */
function estadoRed() {
  const el = document.getElementById('red');
  if (navigator.onLine) { if (el) el.remove(); return; }
  if (el) return;
  const d = document.createElement('div');
  d.id = 'red';
  d.setAttribute('role', 'status');
  d.textContent = 'Sin conexión — se reintenta solo';
  document.body.appendChild(d);
}

function toast(texto, tipo) {
  const t = document.createElement('div');
  t.className = 'toast' + (tipo === 'bad' ? ' bad' : '');
  t.textContent = texto;
  $('#toasts').appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; t.style.transition = 'opacity .3s'; setTimeout(() => t.remove(), 300); }, 3800);
}

let mapaSec = null;
/* Se dispara si la ventana se cierra por fuera (fondo, tecla Escape).
   Sirve para que las que devuelven una promesa no se queden colgadas. */
let alCerrarModal = null;
function modal(html) {
  const m = $('#modal');
  alCerrarModal = null;
  m.innerHTML = `<div class="box" role="dialog" aria-modal="true" tabindex="-1">${html}</div>`;
  m.classList.remove('hidden');
  m.onclick = e => { if (e.target === m) cerrarModal(); };
  setTimeout(() => { const b = m.querySelector('.box'); if (b) b.focus(); }, 40);
  return m;
}
function cerrarModal() {
  const fin = alCerrarModal;
  alCerrarModal = null;
  if (mapaSec) { try { mapaSec.remove(); } catch (e) {} mapaSec = null; document.documentElement.classList.remove('nativo-sec'); }
  limpiarSupSubs();
  S.ticket = null; S.supMsgs = [];
  $('#modal').classList.add('hidden');
  $('#modal').innerHTML = '';
  if (fin) { try { fin(); } catch (e) {} }
}
function confirmar(titulo, texto, ok = 'Continuar') {
  return new Promise(res => {
    modal(`<div class="grip"></div><h2>${esc(titulo)}</h2>
      <p class="dim" style="margin:8px 0 18px">${esc(texto)}</p>
      <button class="btn primary full" id="cf-si">${esc(ok)}</button>
      <button class="btn ghost full" id="cf-no">Corregir</button>`);
    alCerrarModal = () => res(false);
    $('#cf-si').onclick = () => { res(true); cerrarModal(); };
    $('#cf-no').onclick = () => { res(false); cerrarModal(); };
  });
}

/* Validación de número de identidad (cédula ecuatoriana u otro ID) */
function revisarCedula(c) {
  if (!c || c.length < 5) return { ok: false, duro: true, motivo: 'El número de identidad debe tener al menos 5 dígitos' };
  if (/^\d{10}$/.test(c)) {
    const prov = +c.slice(0, 2);
    if (prov < 1 || (prov > 24 && prov !== 30)) return { ok: false, duro: false, motivo: 'Los dos primeros dígitos no corresponden a una provincia de Ecuador' };
    let suma = 0;
    for (let i = 0; i < 9; i++) {
      let v = +c[i] * (i % 2 === 0 ? 2 : 1);
      if (v > 9) v -= 9;
      suma += v;
    }
    const dig = (10 - (suma % 10)) % 10;
    if (dig !== +c[9]) return { ok: false, duro: false, motivo: 'El dígito verificador no coincide con la cédula ecuatoriana estándar' };
    return { ok: true };
  }
  return { ok: true };
}
/* Un PIN de 4 dígitos son 10 000 combinaciones, y el correo de alguien no
   es un secreto. Sin freno, un script las prueba todas en un rato. Tras tres
   fallos seguidos la app espera, doblando la espera en cada intento; el
   contador sobrevive a recargar la página, que si no bastaba con F5.
   Ojo: esto es la mitad del trabajo. La otra mitad es del servidor, y va en
   Supabase → Authentication → Rate limits y Attack protection (captcha).
   Subir el PIN a 6 dígitos cambiaría la clave de todas las cuentas ya
   creadas, así que esa decisión queda para una migración aparte. */
const FRENO = { fallos: +leerLocal('login_fallos', 0) || 0, hasta: +leerLocal('login_hasta', 0) || 0 };
const esperaLogin = () => Math.max(0, Math.ceil((FRENO.hasta - Date.now()) / 1000));
function anotarFalloLogin() {
  FRENO.fallos++;
  if (FRENO.fallos >= 3) {
    const seg = Math.min(300, 10 * Math.pow(2, FRENO.fallos - 3));
    FRENO.hasta = Date.now() + seg * 1000;
    guardarLocal('login_hasta', FRENO.hasta);
  }
  guardarLocal('login_fallos', FRENO.fallos);
}
function limpiarFalloLogin() {
  FRENO.fallos = 0; FRENO.hasta = 0;
  guardarLocal('login_fallos', 0); guardarLocal('login_hasta', 0);
}

const celularValido = c => /^09\d{8}$/.test(c);
const correoValido  = c => /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(c);
/* OWASP A07: el PIN ya no es la contraseña de Supabase. Lo revisa la Edge
   Function pin-acceso (hash bcrypt + bloqueo por correo) y la contraseña
   real de cada cuenta es aleatoria, así no se puede adivinar el PIN
   probando directo contra el servidor de sesiones. */
const claveAleatoria = () => {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/[+/=]/g, '') + 'Aa1!';
};
async function pinAcceso(cuerpo, jwt) {
  const h = { 'Content-Type': 'application/json', apikey: CFG.SUPABASE_ANON_KEY };
  if (jwt) h.Authorization = 'Bearer ' + jwt;
  try {
    const r = await fetch(CFG.SUPABASE_URL + '/functions/v1/pin-acceso',
      { method: 'POST', headers: h, body: JSON.stringify(cuerpo) });
    return await r.json();
  } catch (e) { return { estado: 'error', mensaje: 'Sin conexión con el servidor, revisa tu internet' }; }
}

/* Distancia y tiempo */
function haversine(a, b) {
  const R = 6371, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const x = Math.sin(dLat/2)**2 + Math.cos(a.lat*r) * Math.cos(b.lat*r) * Math.sin(dLng/2)**2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
const kmRuta  = (a, b) => +(haversine(a, b) * 1.32).toFixed(2);
/* El conductor ve viajes a menos de 5 km en línea recta; los envíos le
   aparecen desde cualquier distancia (se recogen de paso). */
const RADIO_VIAJES_KM = 5;
const minRuta = km => Math.max(4, Math.round(km / 21 * 60 + 2));

/* ---- 3. Tarifas ---- */
const TAMANOS = {
  pequeno: { f: 1.00, t: 'Pequeño', s: 'Sobre, documentos, hasta 5 kg', i: 'sobre' },
  mediano: { f: 1.12, t: 'Mediano', s: 'Caja mediana, hasta 20 kg',     i: 'caja' },
  grande:  { f: 1.25, t: 'Grande',  s: 'Bulto grande, hasta 40 kg',     i: 'bulto' }
};
/* Vehículo del envío. La moto cobra menos (f), pero el precio se muestra
   ya rebajado, sin anunciar el descuento; nunca baja de su mínimo. */
const VEHICULOS = {
  carro: { f: 1.00, t: 'Carro', i: 'carro' },
  moto:  { f: 0.60, t: 'Moto',  i: 'moto', min: 1.50 }
};
const vehDe = k => VEHICULOS[k] || TRASTEO[k] || VEHICULOS.carro;
/* Trasteo: mudanzas y carga grande en camioneta o camión. Va a precio
   fijo, como el envío. Fórmula:
     base + $/km × km + (factor de horario × 2) × minutos   (con su mínimo)
     + ayudantes × AYUDANTE
   y se redondea a 50 centavos. */
const TRASTEO = {
  camioneta: { t: 'Camioneta', s: 'Pocos muebles, electrodomésticos · hasta 1 t', i: 'camioneta', base: 15, km: 0.70, min: 20 },
  camion:    { t: 'Camión',    s: 'Trasteo completo de casa o local · hasta 3.5 t', i: 'camion', base: 40, km: 1.20, min: 50 }
};
const AYUDANTE = 10, MAX_AYUDANTES = 4;
const esTrasteo = s => !!(s && TRASTEO[s.vehiculo]);
function tarifaTrasteo(km, min, veh, ayudantes) {
  const v = TRASTEO[veh] || TRASTEO.camioneta;
  const p = Math.max(v.min, v.base + v.km * km + factorTiempoLocal() * 2 * min);
  const final = Math.round((p + (ayudantes || 0) * AYUDANTE) * 2) / 2;
  return { bruto: final, desc: 0, final, min, factorMin: factorTiempoLocal(), minPermitido: final };
}
const MAX_PARADAS = 3;
const URGENCIAS = {
  urgente: { d: 0.00, t: 'Urgente', s: 'Sale ahora mismo', i: 'rayo' },
  '2h':    { d: 0.20, t: 'Dentro de 2 horas', s: 'El conductor lo recoge en su ruta', i: 'reloj' },
  '5h':    { d: 0.40, t: 'Dentro de 5 horas', s: 'Se agrupa con otros envíos', i: 'agenda' }
};
/* Envíos viejos guardados con '1h': se siguen mostrando y cobrando igual. */
const URG_LEGADO = { '1h': { d: 0.20, t: 'Dentro de 1 hora', s: '', i: 'reloj' } };
const urgDe = k => URGENCIAS[k] || URG_LEGADO[k] || URGENCIAS.urgente;
/* Cupos del conductor, los mismos que aplica la base (conductor_puede_tomar). */
const MAX_ENVIOS_2H = 3, MAX_ENVIOS_PASAJERO = 10;
/* Botones + y − del precio (pasajero y contraoferta del conductor) */
const PASO_PRECIO = 0.05;
const ACTIVOS = ['buscando', 'aceptado', 'en_camino', 'a_bordo'];
/* Una solicitud busca conductor como máximo 7 minutos. La base aplica el
   mismo límite (migracion_v6.sql): después nadie puede tomarla. */
const BUSQUEDA_MAX_MS = 7 * 60000;
const MOTIVO_SIN_CONDUCTOR = 'Sin conductor disponible';
const busquedaVencida = s => s.estado === 'buscando' && s.creado_en && Date.now() - new Date(s.creado_en) >= BUSQUEDA_MAX_MS;
const EN_CURSO = ['aceptado', 'en_camino', 'a_bordo'];
function fechaQuito(f = new Date()) {
  try {
    const s = f.toLocaleString('en-US', { timeZone: 'America/Guayaquil' });
    return new Date(s);
  } catch (e) {
    return new Date(f.getTime() - 5 * 3600 * 1000);
  }
}

function factorTiempoLocal(fecha = new Date()) {
  const fq = fechaQuito(fecha);
  const dia = fq.getDay();      // 0: domingo, 6: sábado (horario Quito)
  const hora = fq.getHours();    // 0 a 23 en Quito
  let factor = 0.052083;

  // Sábado o Domingo
  if (dia === 0 || dia === 6) {
    factor = 0.08;
  }
  // 5 a 8 pm (17:00 a 19:59)
  if (hora >= 17 && hora < 20) {
    factor = Math.max(factor, 0.06);
  }
  // 10 pm a 4 am (22:00 a 03:59)
  if (hora >= 22 || hora < 4) {
    factor = Math.max(factor, 0.09);
  }
  return factor;
}

/* Viajes y envíos: $ por km y recargo sobre el $ por minuto del horario
   (desde 1.6.7: +2 centavos el km y +5 % el tiempo; los minutos salen de
   Google con el tráfico del momento). */
const PRECIO_KM = 0.24, RECARGO_MIN = 1.05;
function tarifa(km, tipo, opts = {}) {
  const min = opts.min != null ? opts.min : ((typeof S !== 'undefined' && S.dur && S.km === km) ? S.dur : minRuta(km));
  if (tipo === 'trasteo') return tarifaTrasteo(km, min, opts.vehiculo, opts.ayudantes);
  const factorMin = factorTiempoLocal() * RECARGO_MIN;
  let p = PRECIO_KM * km + factorMin * min;

  const veh = tipo === 'paquete' ? vehDe(opts.vehiculo) : VEHICULOS.carro;
  if (tipo === 'paquete') {
    p *= (TAMANOS[opts.tamano || 'pequeno'] || TAMANOS.pequeno).f;
    p *= veh.f;
  }

  // Tarifa base/bruta calculada según la fórmula
  const bruto = Math.max(1.50, Math.round(p * 20) / 20);
  let final = Math.round(bruto * (1 - (tipo === 'paquete' ? urgDe(opts.urgencia || 'urgente').d : 0)) * 20) / 20;
  if (tipo !== 'paquete') {
    final = Math.max(1.50, final);
  }
  if (veh.min) final = Math.max(veh.min, final);
  /* El descuento que se muestra es el que de verdad queda: con el mínimo
     de la moto, un envío corto de 2 h o 5 h puede quedar sin rebaja. */
  const desc = bruto > final ? Math.round((1 - final / bruto) * 100) / 100 : 0;

  // Para viajes de personas, el pasajero puede rebajar hasta $0.25 respecto al precio de la fórmula (mínimo $1.50)
  const minPermitido = tipo === 'paquete' ? final : Math.max(1.50, +(final - 0.25).toFixed(2));

  return { bruto, desc, final, min, factorMin, minPermitido };
}

/* ---- 4. Estado ---- */
const S = {
  api: null, user: null, perfil: null, vehiculo: null,
  modo: 'pasajero', vista: 'inicio', paso: 'form',
  /* El pasajero arranca siempre en Viaje; el conductor, en sus solicitudes. */
  tipo: 'viaje', urgencia: 'urgente', tamano: 'pequeno', vehEnvio: 'carro', vehTrasteo: 'camioneta', ayudantes: 0, pasajeros: 1, pasoEnvio: 'tamano',
  notas: '', descripcion: '', destinatario: '', destTel: '',
  origen: null, destino: null, km: 0, dur: 0, precio: 0, sugerido: 0,
  /* paradas intermedias del pedido que se arma, y el último punto que el
     pasajero eligió (el mapa se acerca a ese hasta que toca Continuar) */
  paradas: [], paradaIdx: null, ultimoPunto: null,
  solicitud: null, ofertas: [], mensajes: [], historial: [],
  enLinea: false, pos: posGuardada() || { lat: -0.1807, lng: -78.4678 },
  cupon: null, cuponInfo: undefined, cupones: {},
  cercanas: [], cercanaIdx: 0, ofertaEnviada: null, eligiendo: null, subs: [],
  leidos: 0, siguiente: null, avisoProx: false, avisoLlegada: false, watchId: null,
  auto: true,
  /* lugares guardados y destinos recientes */
  lugares: [], recientes: [],
  /* soporte */
  tickets: null, ticket: null, supMsgs: [], supSubs: [], subSop: null,
  sinLeerSop: 0, esSoporte: false, bandeja: 'mios',
  /* seguimiento en vivo */
  subPos: null, posConductor: null, subPosPax: null, posPasajero: null,
  /* servicios en curso: la fuente de verdad es la base, no la memoria */
  activos: [], subActivos: null, subCercanas: null, subsOferta: [],
  msgs: {}, leidosPor: {}, subMsgs: {}, chatId: null,
  posCond: {}, subPosCond: {}, porCalificar: [], propios: new Set(),
  avisosPlazo: {}, avisoLlegadaPor: {}, paradaSel: null, pines: {},
  /* varios */
  tema: leerLocal('tema', 'auto'), idsVistos: new Set()
};
const unsub = f => { if (f) { try { f(); } catch (e) {} } };
/* Solo lo del servicio que el pasajero tiene abierto (ofertas). */
function limpiarSubs() {
  S.subs.forEach(unsub);
  S.subs = [];
}
function detenerCercanas() { unsub(S.subCercanas); S.subCercanas = null; }
function detenerTodo() {
  limpiarSubs(); detenerCercanas();
  unsub(S.subActivos); S.subActivos = null;
  S.subsOferta.forEach(unsub); S.subsOferta = [];
  Object.values(S.subMsgs).forEach(unsub); S.subMsgs = {};
  Object.values(S.subPosCond).forEach(unsub); S.subPosCond = {};
  unsub(S.subPosPax); S.subPosPax = null;
  S.activos = []; S.msgs = {}; S.leidosPor = {}; S.posCond = {}; S.porCalificar = [];
  seguirMiGps(false);
  if (mapa.m) { mapa.limpiarCoches(); mapa.limpiarPasajero(); }
}
/* Sale del servicio enfocado y vuelve a la lista o al formulario. */
function resetViaje() {
  limpiarSubs();
  S.solicitud = null; S.ofertas = []; S.ofertaEnviada = null;
  S.paso = S.modo === 'conductor' ? 'solicitudes' : (S.activos.length ? 'pedidos' : 'form');
  mapa.firma = null;
}

/* ---- 5. Mapa ---- */
const QUITO = { lat: -0.1807, lng: -78.4678 };
/* La app trabaja en Ecuador continental. Fuera de este rectángulo no se
   acepta ningún punto, y el mapa tampoco deja salirse de él. */
const LIM_EC = { sur: -5.05, norte: 1.70, oeste: -81.15, este: -75.05 };
const esOscuro = () => document.documentElement.dataset.tema === 'oscuro';
const TILES  = () => esOscuro() ? CFG.TILES_OSCURO
  : (S.modo === 'conductor' ? CFG.TILES_CLARO : (TILES.sinOsm ? CFG.TILES_RESPALDO : CFG.TILES_LUGARES));
/* ---- Google Maps ----
   Desde 1.6.6 el mapa de Google llega en teselas (Map Tiles API, ver
   LLEVU_TESELAS en el <head>): Leaflet las pide como cualquier imagen y el
   teléfono ya no baja ni arranca la librería de Google Maps (cientos de KB
   y bastante trabajo para el procesador). Por eso sale casi al instante.
   Google pide mostrar su logo y el texto de derechos de la zona.
   Si las teselas fallan (tope diario, clave restringida a otra API, API
   apagada) se usa la librería de antes como plan B (GMAPS, con el puente
   GoogleMutant) y, si tampoco, las teselas de OpenStreetMap/CARTO. */
const TES = window.LLEVU_TESELAS;
const ESTILOS_G = (TES && TES.estilos) || { pasajero: [], conductor: [], oscuro: [] };
const GT = {
  apagado: !CFG.GMAPS_KEY || !TES || TES.apagadas(),
  variante: () => TES ? TES.variante(esOscuro(), S.modo === 'conductor') : 'pasajero',
  sesion: v => GT.apagado ? null : TES.leer(v),
  url: s => 'https://tile.googleapis.com/v1/2dtiles/{z}/{x}/{y}?session=' + encodeURIComponent(s.session)
    + '&key=' + encodeURIComponent(CFG.GMAPS_KEY),
  copia: 'Datos del mapa ©' + new Date().getFullYear() + ' Google',
  capas: new Set(),
  /* Plan B por unas horas: la librería de Google o, si tampoco, OSM */
  apagar() {
    if (GT.apagado) return;
    GT.apagado = true;
    TES.olvidar(6);
    GMAPS.cargar();
  },
  /* El texto de derechos de la zona que se ve (lo pide Google; la consulta
     no se cobra). En Ecuador casi nunca cambia: una vez por apertura. */
  pedirCopia(m) {
    const s = GT.sesion(GT.variante());
    if (GT.copiaPedida || !s || !m) return;
    GT.copiaPedida = true;
    const b = m.getBounds();
    fetch('https://tile.googleapis.com/tile/v1/viewport?session=' + encodeURIComponent(s.session)
      + '&key=' + encodeURIComponent(CFG.GMAPS_KEY) + '&zoom=' + m.getZoom()
      + '&north=' + b.getNorth() + '&south=' + b.getSouth() + '&east=' + b.getEast() + '&west=' + b.getWest())
      .then(r => r.ok ? r.json() : null)
      .then(j => {
        const nueva = j && j.copyright ? esc(j.copyright) : '';
        if (!nueva || nueva === GT.copia) return;
        const vieja = GT.copia;
        GT.copia = nueva;
        GT.capas.forEach(c => {
          c.options.attribution = nueva;
          const ac = c._map && c._map.attributionControl;
          if (ac) { ac.removeAttribution(vieja); ac.addAttribution(nueva); }
        });
      })
      .catch(() => {});
  }
};
/* Logo de Google, abajo a la izquierda, mientras se vean sus teselas */
const LogoGoogle = L.Control.extend({
  options: { position: 'bottomleft' },
  onAdd() {
    const img = L.DomUtil.create('img', 'g-logo');
    img.alt = 'Google';
    img.src = esOscuro() ? 'app/google-blanco.png' : 'app/google.png';
    return img;
  }
});
/* Plan B: la librería de Google Maps. Ni ella ni el puente GoogleMutant
   vienen ya con la página: se piden solo si las teselas fallan. Si Google
   rechaza la clave o se pasa del tope, se apaga y queda OpenStreetMap. */
const GMAPS = {
  estado: CFG.GMAPS_KEY ? 'cargando' : 'apagado',
  listo: () => GMAPS.estado === 'listo' && !!(window.google && google.maps) && !!(L.gridLayer && L.gridLayer.googleMutant),
  cargar() {
    const gm = window.__gm;
    if (!gm) { GMAPS.estado = 'apagado'; return; }
    if (GMAPS.estado !== 'cargando' || GMAPS.pedido) return;
    GMAPS.pedido = true;
    const seguir = () => {
      if (gm.estado === 'apagado') GMAPS.estado = 'apagado';
      else if (gm.estado === 'listo' && GMAPS.estado === 'cargando') GMAPS.estado = 'listo';
      else return;
      if (mapa.m) mapa.pintarTeselas();
    };
    gm.avisar = seguir;
    if (!(L.gridLayer && L.gridLayer.googleMutant)) {
      const sc = document.createElement('script');
      sc.src = 'vendor/Leaflet.GoogleMutant.js';
      sc.onload = () => { if (GMAPS.listo() && mapa.m) mapa.pintarTeselas(); };
      document.head.appendChild(sc);
    }
    gm.pedir();
    seguir();
  }
};
/* ---- Mapa nativo (solo en el APK) ----
   El mapa de Google propio de Android es gratis y sin límite; las teselas se
   cobran por imagen. Va detrás de la página (MapaNativo.kt): Leaflet sigue
   atendiendo los dedos y dibujando rutas y marcadores, y esta "capa" solo
   deja transparente la zona del mapa y le manda la cámara. Si en unos
   segundos no carga (sin permiso en la clave, sin servicios de Google), se
   vuelve a las teselas. */
const NATIVO = {
  api: window.LlevuMapa || null,
  apagado: false, cargado: false, capa: null, reloj: null,
  hay() {
    if (this.si === undefined) { try { this.si = !!(this.api && this.api.disponible()); } catch (e) { this.si = false; } }
    return this.si && !this.apagado;
  },
  /* La página solo es transparente mientras el mapa está a la vista */
  mostrar(si) {
    document.documentElement.classList.toggle('nativo', si);
    /* si se rindió por lento sigue cargando detrás, para poder volver a él */
    try { this.api.visible(si || (this.apagado && !this.cargado)); } catch (e) {}
  },
  tomar(capa) { this.capa = capa; capa.seVe = undefined; capa.mover(); },
  vigilar() {
    clearTimeout(this.reloj);
    if (this.cargado) return;
    let con = 0;                         // segundos con internet y mapa a la vista
    const paso = () => {
      try { if (this.api.cargado()) return this.alCargar(); } catch (e) {}
      if (!this.capa) return;
      if (navigator.onLine !== false && !document.hidden && document.documentElement.classList.contains('nativo')) con++;
      if (con >= (this.funciono() ? 90 : 30)) return this.fallar();
      this.reloj = setTimeout(paso, 1000);
    };
    this.reloj = setTimeout(paso, 1000);
  },
  /* Google avisa cuando terminó de dibujar todo: con internet lento tarda.
     Donde ya funcionó una vez se le tiene mucha más paciencia, porque el
     respaldo sí se cobra. */
  funciono() { try { return localStorage.getItem('ruta:nativo') === '1'; } catch (e) { return false; } },
  alCargar() {
    if (this.cargado) return;
    this.cargado = true;
    clearTimeout(this.reloj);
    guardarLocal('nativo', 1);
    if (this.apagado) { this.apagado = false; if (mapa.m) mapa.pintarTeselas(); }   // llegó tarde: se vuelve a él
  },
  fallar() {
    if (this.apagado) return;
    console.warn('[Llevu] el mapa nativo no cargó: se usan teselas');
    this.apagado = true;
    const c = this.capa;
    if (mapaSec && c && c._map === mapaSec) {   // "Recorrido" abierto
      const cambiar = () => { if (mapaSec && c._map === mapaSec) { c.remove(); document.documentElement.classList.remove('nativo-sec'); capaBase().addTo(mapaSec); } };
      TES.pedir(GT.variante()).then(cambiar, cambiar);
    }
    if (mapa.m) mapa.pintarTeselas();
  }
};
window.__mapaNativo = que => { if (que === 'listo') NATIVO.alCargar(); };
const CapaNativa = L.Layer.extend({
  esNativa: true,
  onAdd(m) {
    if (!NATIVO.capa || m !== mapa.m) NATIVO.capa = this;
    const est = ESTILOS_G[GT.variante()] || [];
    try { NATIVO.api.estilo(est.length ? JSON.stringify(est) : ''); } catch (e) {}
    this.vista = () => {
      if (NATIVO.capa !== this) return null;   // el mapa lo está usando otra ventana
      const c = m.getContainer().getBoundingClientRect();
      const si = c.width > 0 && c.height > 0;
      if (si !== this.seVe) { this.seVe = si; NATIVO.mostrar(si); if (si) NATIVO.vigilar(); }
      return si ? c : null;
    };
    this.enviar = (centro, zoom, ms) => {
      const c = this.vista(); if (!c) return;
      try {
        NATIVO.api.camara(centro.lat, centro.lng, zoom, c.left, c.top, c.width, c.height, ms || 0);
      } catch (e) {}
    };
    this.mover = () => { if (!this.animando) this.enviar(m.getCenter(), m.getZoom()); };
    /* Leaflet anima el zoom con CSS (250 ms) y avisa el destino al empezar */
    this.animar = e => {
      this.animando = true; clearTimeout(this.tAnim);
      this.enviar(e.center, e.zoom, 250);
      this.tAnim = setTimeout(() => { this.animando = false; this.mover(); }, 270);
    };
    m.on('move zoom moveend zoomend resize viewreset', this.mover);
    m.on('zoomanim', this.animar);
    if (window.ResizeObserver) { this.obs = new ResizeObserver(() => { this.vista(); this.mover(); }); this.obs.observe(m.getContainer()); }
    this.mover();
  },
  onRemove(m) {
    m.off('move zoom moveend zoomend resize viewreset', this.mover);
    m.off('zoomanim', this.animar);
    if (this.obs) this.obs.disconnect();
    clearTimeout(this.tAnim); clearTimeout(NATIVO.reloj);
    if (NATIVO.capa !== this) return;
    NATIVO.capa = null; NATIVO.mostrar(false);
    /* al cerrar "Recorrido" el mapa vuelve al principal */
    if (m !== mapa.m && mapa.capa && mapa.capa.esNativa) NATIVO.tomar(mapa.capa);
  },
  bringToBack() { return this; }
});

/* Capa base de cualquier mapa: teselas de Google si hay sesión; si no, la
   librería de Google (plan B) si está lista; si no, OpenStreetMap/CARTO. */
const capaBase = (opc = {}) => {
  const v = GT.variante(), s = GT.sesion(v);
  if (s) {
    const capa = L.tileLayer(GT.url(s), Object.assign({}, opc, { maxZoom: 19, attribution: GT.copia },
      TES.grande(v) ? { tileSize: 512, zoomOffset: -1 } : {}));
    capa.deGoogle = true;
    let logo = null;
    capa.on('add', e => {
      const m = e.target._map;
      GT.capas.add(capa);
      if (m) { logo = new LogoGoogle().addTo(m); GT.pedirCopia(m); }
    });
    /* teselas ya bajadas en esta apertura (el navegador las guarda 24 h) */
    capa.vistas = new Set();
    capa.on('tileload', e => { if (e.coords) capa.vistas.add(e.coords.z + ':' + e.coords.x + ':' + e.coords.y); });
    capa.on('remove', () => {
      GT.capas.delete(capa);
      if (logo) logo.remove();
      logo = null;
    });
    return capa;
  }
  if (GMAPS.listo()) return L.gridLayer.googleMutant({ type: 'roadmap', maxZoom: 19, styles: ESTILOS_G[v] || [] });
  return L.tileLayer(TILES(), Object.assign({ maxZoom: 19, subdomains: 'abcd' }, opc));
};
/* Qué capa tocaría ahora. Si es la misma que ya está puesta no se rehace:
   cada capa nueva vuelve a pedir todas sus teselas. */
const claveCapa = () => {
  const v = GT.variante(), s = GT.sesion(v);
  if (NATIVO.hay()) return 'n:' + v;
  return s ? 'g:' + s.session : GMAPS.listo() ? 'm:' + v : 't:' + TILES();
};
const AZUL   = () => esOscuro() ? '#5C9BFF' : '#0A5AFF';
const CONTRA = () => esOscuro() ? '#0B121C' : '#ffffff';

function puntosCurva(a, b) {
  const mid = { lat: (a.lat + b.lat) / 2 + (b.lng - a.lng) * .07, lng: (a.lng + b.lng) / 2 - (b.lat - a.lat) * .07 };
  const pts = [];
  for (let t = 0; t <= 1.001; t += .04) {
    const u = 1 - t;
    pts.push([u*u*a.lat + 2*u*t*mid.lat + t*t*b.lat, u*u*a.lng + 2*u*t*mid.lng + t*t*b.lng]);
  }
  return pts;
}

/* Enlaces de navegación externa. El conductor navega con Waze, que es
   lo que usa en la calle; el pasajero conserva las dos opciones. */
const linkMaps = (desde, hasta) =>
  `https://www.google.com/maps/dir/?api=1${desde ? `&origin=${desde.lat},${desde.lng}` : ''}&destination=${hasta.lat},${hasta.lng}&travelmode=driving`;
const linkWaze = hasta => `https://www.waze.com/ul?ll=${hasta.lat},${hasta.lng}&navigate=yes`;
const botonesNav = (desde, hasta) => S.modo === 'conductor'
  ? `<div class="navs"><a class="chipnav" href="${linkWaze(hasta)}" target="_blank" rel="noopener">Abrir en Waze</a></div>`
  : `<div class="navs">
      <a class="chipnav" href="${linkMaps(desde, hasta)}" target="_blank" rel="noopener">Google Maps</a>
      <a class="chipnav" href="${linkWaze(hasta)}" target="_blank" rel="noopener">Waze</a>
    </div>`;
const botonWaze = (hasta, txt) =>
  `<a class="btn waze full" href="${linkWaze(hasta)}" target="_blank" rel="noopener">${IC.waze()}${txt || 'Navegar con Waze'}</a>`;

/* Ruta real por calles con OSRM. Si falla, cae a la curva estimada. */
const cacheRutas = {};
async function rutaReal(a, b) {
  const k = [a.lat.toFixed(4), a.lng.toFixed(4), b.lat.toFixed(4), b.lng.toFixed(4)].join(',');
  if (cacheRutas[k]) return cacheRutas[k];
  try {
    const u = `https://router.project-osrm.org/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=geojson`;
    const r = await fetch(u);
    const j = await r.json();
    const rt = j.routes && j.routes[0];
    if (!rt) throw new Error('sin ruta');
    const res = {
      pts: rt.geometry.coordinates.map(c => [c[1], c[0]]),
      km: +(rt.distance / 1000).toFixed(2),
      min: Math.max(2, Math.round(rt.duration / 60)),
      real: true
    };
    cacheRutas[k] = res;
    return res;
  } catch (e) {
    const km = kmRuta(a, b);
    return { pts: puntosCurva(a, b), km, min: minRuta(km), real: false };
  }
}
/* Ruta de Google con el tráfico del momento (Routes API). Se usa en el
   pedido que arma el pasajero, porque de ahí salen la distancia y los
   minutos de la tarifa: OSRM no sabe del tráfico y daba tiempos cortos.
   Cada consulta con tráfico se cobra (5.000 gratis al mes en la cuenta de
   Google, después ~1 centavo), así que se guarda 5 minutos y los demás
   dibujos de rutas siguen con OSRM. Si Google falla, se sigue con OSRM. */
const RUTA_G = { url: 'https://routes.googleapis.com/directions/v2:computeRoutes', pausa: 0, vida: 10 * 60e3 };
function decodificarPolilinea(t) {
  const pts = [];
  let i = 0, lat = 0, lng = 0;
  while (i < t.length) {
    for (const eje of [0, 1]) {
      let r = 0, d = 0, b;
      do { b = t.charCodeAt(i++) - 63; r |= (b & 31) << d; d += 5; } while (b >= 32 && i < t.length);
      const v = (r & 1) ? ~(r >> 1) : (r >> 1);
      if (eje) lng += v; else lat += v;
    }
    pts.push([lat / 1e5, lng / 1e5]);
  }
  return pts;
}
async function rutaConTrafico(ps) {
  if (!CFG.GMAPS_KEY || Date.now() < RUTA_G.pausa) return null;
  const k = 'g:' + ps.map(p => p.lat.toFixed(4) + ',' + p.lng.toFixed(4)).join(';');
  const c = cacheRutas[k];
  if (c && Date.now() - c.t < RUTA_G.vida) return c.r;
  const ll = p => ({ location: { latLng: { latitude: +p.lat, longitude: +p.lng } } });
  const ctl = new AbortController(), reloj = setTimeout(() => ctl.abort(), 6000);
  try {
    const r = await fetch(RUTA_G.url, {
      method: 'POST', signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': CFG.GMAPS_KEY,
        'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline' },
      body: JSON.stringify({
        origin: ll(ps[0]), destination: ll(ps[ps.length - 1]), intermediates: ps.slice(1, -1).map(ll),
        travelMode: 'DRIVE', routingPreference: 'TRAFFIC_AWARE', polylineQuality: 'OVERVIEW',
        languageCode: 'es-419', regionCode: 'EC', units: 'METRIC'
      })
    });
    /* Clave sin permiso para Routes API o tope de Google: 30 min con OSRM */
    if (!r.ok) { if (r.status === 403 || r.status === 429) RUTA_G.pausa = Date.now() + 30 * 60e3; return null; }
    const j = await r.json();
    const rt = j && j.routes && j.routes[0];
    if (!rt || !rt.distanceMeters || !rt.polyline) return null;
    const res = {
      pts: decodificarPolilinea(rt.polyline.encodedPolyline),
      km: +(rt.distanceMeters / 1000).toFixed(2),
      min: Math.max(2, Math.round(parseFloat(rt.duration) / 60)),
      real: true, trafico: true
    };
    cacheRutas[k] = { t: Date.now(), r: res };
    return res;
  } catch (e) { return null; }
  finally { clearTimeout(reloj); }
}
/* La misma idea con varias paradas en un solo pedido a OSRM.
   Con { trafico: true } primero se pregunta a Google. */
async function rutaMulti(puntos, opts = {}) {
  const ps = puntos.filter(Boolean);
  if (ps.length < 2) return { pts: ps.map(p => [p.lat, p.lng]), km: 0, min: 0 };
  if (opts.trafico) { const g = await rutaConTrafico(ps); if (g) return g; }
  if (ps.length === 2) return rutaReal(ps[0], ps[1]);
  const k = 'm:' + ps.map(p => p.lat.toFixed(4) + ',' + p.lng.toFixed(4)).join(';');
  if (cacheRutas[k]) return cacheRutas[k];
  try {
    const u = `https://router.project-osrm.org/route/v1/driving/${ps.map(p => p.lng + ',' + p.lat).join(';')}?overview=full&geometries=geojson`;
    const j = await (await fetch(u)).json();
    const rt = j.routes && j.routes[0];
    if (!rt) throw new Error('sin ruta');
    return (cacheRutas[k] = {
      pts: rt.geometry.coordinates.map(c => [c[1], c[0]]),
      km: +(rt.distance / 1000).toFixed(2), min: Math.max(2, Math.round(rt.duration / 60))
    });
  } catch (e) {
    const km = kmTramos(ps);
    return { pts: ps.map(p => [p.lat, p.lng]), km, min: minRuta(km) };
  }
}
/* Distancia estimada sumando tramo por tramo (sin red). */
const kmTramos = pts => +pts.filter(Boolean).reduce((a, p, i, l) => i ? a + kmRuta(l[i - 1], p) : 0, 0).toFixed(2);
/* Paradas intermedias guardadas en una solicitud (jsonb), ya limpias. */
const paradasDe = s => (Array.isArray(s && s.paradas) ? s.paradas : [])
  .filter(p => p && p.lat != null && p.lng != null)
  .map(p => ({ lat: +p.lat, lng: +p.lng, texto: p.texto || '' }));
/* Recorrido completo de una solicitud: recogida, paradas y destino. */
const puntosDe = s => [{ lat: +s.origen_lat, lng: +s.origen_lng }, ...paradasDe(s), { lat: +s.destino_lat, lng: +s.destino_lng }];
/* El pedido que el pasajero está armando. */
const puntosPedido = () => [S.origen, ...S.paradas, S.destino].filter(Boolean);
/* Mientras el pasajero pone sus puntos, el mapa se queda acercado al
   último que eligió; el recorrido completo se ve al tocar Continuar. */
const focoPedido = () => (S.modo === 'pasajero' && S.vista === 'inicio' && S.paso === 'form' && !S.solicitud)
  ? (S.ultimoPunto || S.destino || S.origen) : null;

const mapa = {
  m: null, capa: null, mkA: null, mkB: null, mkC: null, mkYo: null, linea: null, borde: null, anim: null, mkParadas: [],
  init() {
    this.m = L.map('map', {
      zoomControl: false,
      /* Fluidez al mover el mapa con el dedo: líneas en canvas (no un nodo
         SVG por tramo), sin fundido de teselas y con inercia. */
      preferCanvas: true,
      fadeAnimation: false,
      inertia: true, inertiaDeceleration: 2500,
      tapTolerance: 15,
      maxBounds: L.latLngBounds([LIM_EC.sur, LIM_EC.oeste], [LIM_EC.norte, LIM_EC.este]),
      maxBoundsViscosity: .9,
      minZoom: 6
    /* Abre donde estuvo la última vez (o en Quito) y al zoom con que render()
       centra la recogida: así las primeras teselas se bajan una sola vez */
    }).setView([S.pos.lat, S.pos.lng], S.modo === 'conductor' ? 15 : 16);
    this.m.attributionControl.setPrefix(false);
    if (S.modo === 'pasajero' && !GT.apagado && !NATIVO.hay()) {
      const t = this.m.getSize(), e = this.encuadreBarato(L.latLngBounds([S.pos.lat, S.pos.lng], [S.pos.lat, S.pos.lng]),
        { paddingTopLeft: [Math.round(t.x * .35), Math.round(t.y * .35) + 20], paddingBottomRight: [Math.round(t.x * .35), Math.round(t.y * .35) - 20], zoom: 16 });
      if (e) this.m.setView(e.centro, 16, { animate: false });
    }
    /* Teselas de Google en pausa (fallaron hace poco en este teléfono): plan B */
    if (GT.apagado && CFG.GMAPS_KEY && !NATIVO.hay()) GMAPS.cargar();
    this.pintarTeselas();
    setTimeout(() => this.m.invalidateSize(), 250);
    this.vigilarTamano();
    /* Arrastrar o hacer zoom con el dedo manda: mientras el usuario esté
       mirando otra parte del mapa, la app no se lo devuelve a su sitio.
       Se escuchan solo gestos de verdad; 'zoomstart' no sirve porque salta
       también con los encuadres que hace la propia app. */
    const cont = this.m.getContainer();
    this.m.on('dragstart', () => { this.aMano = true; });
    cont.addEventListener('wheel', () => { this.aMano = true; }, { passive: true });
    cont.addEventListener('dblclick', () => { this.aMano = true; });
    cont.addEventListener('touchstart', e => { if (e.touches.length > 1) this.aMano = true; }, { passive: true });
  },
  /* El alto del mapa depende de cuánto ocupe la hoja, que cambia sola con
     el contenido. Con un observador el mapa se entera siempre, también al
     rotar el teléfono o al abrirse el teclado. */
  vigilarTamano() {
    const caja = document.getElementById('mapwrap');
    if (!caja) return;
    const avisar = () => {
      clearTimeout(this.tRes);
      this.tRes = setTimeout(() => this.reencuadrar(), 160);
    };
    if (window.ResizeObserver) { this.obs = new ResizeObserver(avisar); this.obs.observe(caja); }
    window.addEventListener('resize', avisar);
    window.addEventListener('orientationchange', avisar);
  },
  /* Cambia el mapa base al cambiar de tema, y repinta la ruta con
     los colores nuevos para que siga contrastando. */
  pintarTeselas() {
    if (!this.m) return;
    const v = GT.variante();
    if (!NATIVO.hay() && !GT.apagado && !TES.leer(v)) {
      /* Falta la sesión de teselas de este estilo: se pide (casi siempre ya
         viene en camino desde el <head>). Mientras tanto se queda la capa
         que haya; si no hay ninguna, se espera hasta 2,5 s antes de poner
         OpenStreetMap, para no bajar dos mapas a la vez. */
      TES.pedir(v)
        .then(() => { if (GT.variante() === v) this.pintarTeselas(); })
        .catch(() => { GT.apagar(); this.pintarTeselas(); });
      if (!this.capa && !this.tEspera)
        this.tEspera = setTimeout(() => { this.tEspera = null; if (!this.capa) this.ponerCapa(); }, 2500);
      return;
    }
    this.ponerCapa();
  },
  ponerCapa() {
    const clave = claveCapa();
    if (this.capa && clave === this.claveCapa) return;
    this.claveCapa = clave;
    /* keepBuffer conserva las teselas ya bajadas; updateWhenIdle:true pide
       las nuevas solo donde el mapa se detiene, no todas las del camino
       (cada una se cobra). */
    const nueva = NATIVO.hay() ? new CapaNativa().addTo(this.m) : capaBase({
      keepBuffer: 6, updateWhenIdle: true, updateWhenZooming: false,
      detectRetina: false,
      attribution: S.modo === 'conductor' || esOscuro() ? '&copy; OpenStreetMap &copy; CARTO' : '&copy; OpenStreetMap'
    }).addTo(this.m);
    let fallos = 0, cargo = false;
    nueva.on('tileload', () => { cargo = true; });
    if (nueva.esNativa) { /* tiene su propia vigilancia */ }
    else if (nueva.deGoogle) {
      /* Si Google no entrega ninguna tesela (tope diario, clave restringida
         a otra API, API apagada), plan B por unas horas. */
      nueva.on('tileerror', () => {
        if (cargo || navigator.onLine === false || ++fallos < 3) return;
        GT.apagar();
        this.pintarTeselas();
      });
    } else if (clave.startsWith('t:') && TILES() === CFG.TILES_LUGARES) {
      /* Respaldo: si las teselas de OpenStreetMap fallan antes de cargar
         ninguna, se cambia una sola vez al mapa de CARTO. */
      nueva.on('tileerror', () => {
        if (cargo || TILES.sinOsm || ++fallos < 4) return;
        TILES.sinOsm = true;
        this.pintarTeselas();
      });
    }
    if (this.capa) this.m.removeLayer(this.capa);
    if (nueva.esNativa && !(mapaSec && NATIVO.capa && NATIVO.capa._map === mapaSec)) NATIVO.tomar(nueva);
    this.capa = nueva;
    nueva.bringToBack();
    if (this.linea) this.dibujarLinea(this.linea.getLatLngs());
  },
  /* Ajusta el alto del mapa cuando la hoja inferior cambia de tamaño.
     Al cambiar el alto cambia el encuadre util, asi que los puntos se
     vuelven a meter en pantalla: es justo cuando el usuario quiere ver
     mas mapa. */
  reencuadrar() {
    if (!this.m) return;
    /* el usuario movió el mapa o está eligiendo un punto: se respeta */
    if (S.eligiendo) { this.m.invalidateSize({ animate: false }); return; }   // conserva el centro: es la mira
    if (this.aMano) { this.m.invalidateSize({ pan: false }); return; }
    this.reencuadrarPuntos();
    this.m.invalidateSize({ pan: false });   // por si no había nada que encuadrar
  },
  reencuadrarPuntos() {
    if (!this.m || S.eligiendo) return;   // eligiendo un punto: el mapa es del usuario
    const foco = focoPedido();
    if (foco) { this.enfocar(foco, 16, false); return; }
    try {
      if (this.capasDidi && this.capasDidi.length) {
        /* El carro del conductor vive fuera de capasDidi (no se borra al
           cambiar de carrera), así que hay que sumarlo a mano o se queda
           pegado al borde de abajo. */
        const b = L.featureGroup(this.capasDidi).getBounds();
        if (this.mkC) b.extend(this.mkC.getLatLng());
        this.ajustar(b);
      } else if (this.linea) {
        this.encuadrarRuta([this.mkC ? this.mkC.getLatLng() : null]);
      } else if (this.mkA && this.mkB) {
        this.encuadrar([this.mkA.getLatLng(), this.mkB.getLatLng()]);
      }
    } catch (_) {}
  },
  icono(html, size = 22) {
    return L.divIcon({ className: 'mk', html, iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
  },
  punto(cual, ll, etiqueta) {
    const key = cual === 'a' ? 'mkA' : 'mkB';
    const html = cual === 'a' ? '<div class="pt"></div>' : '<div class="pt hollow"></div>';
    if (this[key]) this.m.removeLayer(this[key]);
    this[key] = L.marker([ll.lat, ll.lng], { icon: this.icono(html) }).addTo(this.m);
    if (etiqueta) this[key].bindTooltip(etiqueta, {
      permanent: true, direction: 'top', offset: [0, -8],
      className: 'didi-tooltip ' + (cual === 'a' ? 'didi-tooltip-a' : 'didi-tooltip-b')
    });
  },
  /* Paradas intermedias numeradas (naranja), entre la recogida y el destino. */
  marcarParadas(lista) {
    this.quitarParadas();
    (lista || []).forEach((p, i) => {
      const mk = L.marker([p.lat, p.lng], { icon: this.icono(`<div class="num-parada parada chica">${i + 1}</div>`, 22), zIndexOffset: 200 }).addTo(this.m);
      mk.bindTooltip(`Destino ${i + 1}${p.texto ? ': ' + esc(p.texto) : ''}`, { direction: 'top', offset: [0, -10], className: 'didi-tooltip' });
      this.mkParadas.push(mk);
    });
  },
  quitarParadas() {
    (this.mkParadas || []).forEach(l => { try { this.m.removeLayer(l); } catch (_) {} });
    this.mkParadas = [];
  },
  /* Recogida y destino rotulados sobre el mapa con su tiempo y su
     distancia: es lo primero que mira el conductor, y al pasajero le
     ahorra abrir el panel para saber cuánto falta. */
  etiquetarViaje(a, b, ida, viaje) {
    if (a) this.punto('a', a, ida ? `Recogida: ${ida.min} min (${ida.km} km)` : 'Recogida');
    if (b) this.punto('b', b, viaje ? `Destino: ${viaje.min} min (${viaje.km} km)` : 'Destino');
  },
  /* Resultados de búsqueda dibujados en el mapa, numerados igual que
     en la lista, para elegir tocando el punto. */
  capasSug: [],
  limpiarSugerencias() {
    (this.capasSug || []).forEach(l => { try { this.m.removeLayer(l); } catch (_) {} });
    this.capasSug = [];
  },
  marcarSugerencias(items, alTocar) {
    this.limpiarSugerencias();
    (items || []).slice(0, 6).forEach((x, i) => {
      const mk = L.marker([x.lat, x.lng], { icon: this.icono(`<div class="sugpin"><span>${i + 1}</span></div>`, 24) }).addTo(this.m);
      mk.bindTooltip(esc(x.nombre || x.texto), { direction: 'top', className: 'didi-tooltip' });
      if (alTocar) mk.on('click', () => alTocar(x));
      this.capasSug.push(mk);
    });
  },
  yo(ll) {
    if (this.mkYo) this.m.removeLayer(this.mkYo);
    this.mkYo = L.marker([ll.lat, ll.lng], { icon: this.icono('<div class="me"></div>') }).addTo(this.m);
    guardarPos(ll);
  },
  conductor(ll) {
    if (!this.mkC) this.mkC = L.marker([ll.lat, ll.lng], { icon: this.icono('<div class="car">' + IC[miVehiculo()]() + '</div>', 36) }).addTo(this.m);
    else this.mkC.setLatLng([ll.lat, ll.lng]);
  },
  limpiarConductor() {
    if (this.anim) cancelAnimationFrame(this.anim);
    if (this.mkC) { this.m.removeLayer(this.mkC); this.mkC = null; }
  },
  /* Posición en vivo del pasajero, vista por el conductor mientras va
     a recogerlo. Mismo patrón que conductor(), un icono de persona. */
  pasajero(ll) {
    if (!this.mkP) this.mkP = L.marker([ll.lat, ll.lng], { icon: this.icono('<div class="pax">' + IC.persona() + '</div>', 32) }).addTo(this.m);
    else this.mkP.setLatLng([ll.lat, ll.lng]);
  },
  limpiarPasajero() {
    if (this.mkP) { this.m.removeLayer(this.mkP); this.mkP = null; }
  },
  /* Un carro por conductor: el pasajero con varios envíos ve a todos
     los que llevan sus cosas a la vez. */
  coches: {},
  coche(id, ll, rotulo, tipo) {
    const c = this.coches[id];
    if (c) { c.setLatLng([ll.lat, ll.lng]); return; }
    this.coches[id] = L.marker([ll.lat, ll.lng], { icon: this.icono('<div class="car">' + IC[['moto', 'camioneta', 'camion'].includes(tipo) ? tipo : 'carro']() + '</div>', 36), zIndexOffset: 500 }).addTo(this.m);
    if (rotulo) this.coches[id].bindTooltip(esc(rotulo), { direction: 'top', offset: [0, -16], className: 'didi-tooltip' });
  },
  limpiarCoches(salvo) {
    Object.keys(this.coches).forEach(id => {
      if (salvo && salvo.includes(id)) return;
      try { this.m.removeLayer(this.coches[id]); } catch (_) {}
      delete this.coches[id];
    });
  },
  posCoches() { return Object.values(this.coches).map(m => m.getLatLng()); },
  /* Ruta del conductor con todas sus paradas numeradas en el orden en que
     conviene hacerlas; encima, en naranja punteado, la solicitud que está
     mirando para sumar (si mira alguna). */
  async dibujarRutaConductor(paradas, vista) {
    this.limpiarDidi();
    if (!this.m) return;
    const mio = ++this.tokenDidi;
    const vigente = () => mio === this.tokenDidi;
    this.conductor(S.pos);
    paradas.forEach((p, i) => {
      const mk = L.marker([p.p.lat, p.p.lng], {
        icon: this.icono(`<div class="num-parada ${p.tipo}">${i + 1}</div>`, 28), zIndexOffset: 300 - i
      }).addTo(this.m);
      mk.bindTooltip(`${i + 1} · ${esc(rotuloParada(p))}`, {
        permanent: i === 0, direction: 'top', offset: [0, -14],
        className: 'didi-tooltip ' + (p.tipo === 'recoger' ? 'didi-tooltip-a' : 'didi-tooltip-b')
      });
      mk.on('click', () => { S.paradaSel = claveParada(p); render(); });
      this.capasDidi.push(mk);
    });
    if (vista) {
      const A = { lat: +vista.origen_lat, lng: +vista.origen_lng }, B = { lat: +vista.destino_lat, lng: +vista.destino_lng };
      const a = L.marker([A.lat, A.lng], { icon: this.icono('<div class="didi-mk-a">' + IC.pin('sm') + '</div>', 28) }).addTo(this.m)
        .bindTooltip('Nueva: recoger', { permanent: true, direction: 'top', className: 'didi-tooltip didi-tooltip-a' });
      const b = L.marker([B.lat, B.lng], { icon: this.icono('<div class="didi-mk-b">' + IC.bandera('sm') + '</div>', 28) }).addTo(this.m);
      const l = L.polyline(puntosDe(vista).map(p => [p.lat, p.lng]), { color: '#FF7D00', weight: 4, dashArray: '6, 8' }).addTo(this.m);
      this.capasDidi.push(a, b, l);
      paradasDe(vista).forEach((p, i) => this.capasDidi.push(
        L.marker([p.lat, p.lng], { icon: this.icono(`<div class="num-parada parada chica">${i + 1}</div>`, 22) }).addTo(this.m)));
    }
    const pts = [S.pos, ...paradas.map(p => p.p)];
    const encuadre = [...pts, ...(vista ? puntosDe(vista) : [])];
    this.ajustar(L.latLngBounds(encuadre.map(p => [p.lat, p.lng])));
    if (paradas.length) {
      const r = await rutaMulti(pts);
      if (!vigente()) return;
      this.capasDidi.push(
        L.polyline(r.pts, { color: '#002B7A', weight: 8, opacity: .85 }).addTo(this.m),
        L.polyline(r.pts, { color: '#0A5AFF', weight: 5, lineJoin: 'round', lineCap: 'round' }).addTo(this.m));
    }
  },
  /* Todos los pedidos del pasajero a la vista: destinos numerados y los
     carros que ya los llevan. */
  dibujarPedidos(lista) {
    this.limpiarDidi();
    this.borrarRuta(); this.quitarPunto('a'); this.quitarPunto('b');
    const pts = [];
    lista.forEach((s, i) => {
      const B = { lat: +s.destino_lat, lng: +s.destino_lng };
      const mk = L.marker([B.lat, B.lng], { icon: this.icono(`<div class="num-parada entregar">${i + 1}</div>`, 28) }).addTo(this.m);
      mk.bindTooltip(`${i + 1} · ${esc(s.tipo === 'paquete' ? 'Envío a ' + (s.destinatario || s.destino_texto || '') : 'Viaje a ' + (s.destino_texto || ''))}`,
        { direction: 'top', offset: [0, -14], className: 'didi-tooltip didi-tooltip-b' });
      mk.on('click', () => enfocar(s));
      this.capasDidi.push(mk);
      pts.push(B, { lat: +s.origen_lat, lng: +s.origen_lng });
    });
    pts.push(...this.posCoches());
    if (pts.length) this.ajustar(L.latLngBounds(pts.map(p => [p.lat, p.lng])));
  },
  token: 0,
  dibujarLinea(pts) {
    [this.borde, this.linea].forEach(l => { if (l) this.m.removeLayer(l); });
    this.borde = L.polyline(pts, { color: CONTRA(), weight: 9, opacity: .95 }).addTo(this.m);
    this.linea = L.polyline(pts, { color: AZUL(), weight: 5, opacity: 1, lineJoin: 'round', lineCap: 'round' }).addTo(this.m);
  },
  async ruta(a, b, opts = {}) {
    [this.borde, this.linea].forEach(l => { if (l) this.m.removeLayer(l); });
    this.borde = this.linea = null;
    if (!a || !b) return null;
    const mio = ++this.token;
    this.dibujarLinea(puntosCurva(a, b));            // provisional mientras llega la ruta real
    const r = opts.trafico ? await rutaMulti([a, b], opts) : await rutaReal(a, b);
    if (mio !== this.token) return r;                 // el usuario ya cambió los puntos
    this.dibujarLinea(r.pts);
    this.ultima = r;
    return r;
  },
  /* Igual que ruta(), pero pasando por todas las paradas en orden. */
  async rutaVarias(pts, opts = {}) {
    const ps = (pts || []).filter(Boolean);
    if (ps.length <= 2) return this.ruta(ps[0], ps[1], opts);
    [this.borde, this.linea].forEach(l => { if (l) this.m.removeLayer(l); });
    this.borde = this.linea = null;
    const mio = ++this.token;
    this.dibujarLinea(ps.map(p => [p.lat, p.lng]));   // provisional
    const r = await rutaMulti(ps, opts);
    if (mio !== this.token) return r;
    this.dibujarLinea(r.pts);
    this.ultima = r;
    return r;
  },
  /* Margen proporcional al alto real del mapa. Antes era fijo (60 a 240 px):
     con la hoja abierta el mapa mide poco mas de 200 px y ese margen se comia
     la vista entera, asi que la recogida y el destino quedaban fuera de
     pantalla. Ahora el margen se calcula sobre lo que hay. */
  margen() {
    const h = this.m ? this.m.getSize().y : 300;
    const w = this.m ? this.m.getSize().x : 360;
    return {
      v: Math.max(26, Math.min(60, Math.round(h * .16))),
      h: Math.max(30, Math.min(84, Math.round(w * .205)))   // cabe media etiqueta "Destino: 21 min (4.9 km)"
    };
  },
  ajustar(bounds) {
    /* Leaflet guarda el tamaño del contenedor de cuando se midió. El panel
       de abajo crece y encoge con su contenido, así que el mapa cambia de
       alto en cada repintado y Leaflet sigue calculando con el alto viejo:
       encuadraba la ruta en un mapa más grande del que hay y los puntos
       quedaban fuera de la pantalla. Por eso se vuelve a medir antes de
       encuadrar. Este era el motivo de que el mapa saliera "vacío". */
    const cambio = this.medir();
    const m = this.margen();
    /* La barra de arriba ("Llevu", en línea, encendido) ahora flota sobre
       el mapa en vez de empujarlo hacia abajo, así que hay que dejarle
       ese espacio libre a mano o los rótulos de recogida/destino se
       meten debajo de sus botones. */
    const op = { paddingTopLeft: [m.h, m.v + 40], paddingBottomRight: [m.h, m.v], maxZoom: 16.5, animate: true };
    const e = GT.apagado || NATIVO.hay() ? null : this.encuadreBarato(bounds, op);
    if (e) this.m.setView(e.centro, e.zoom, { animate: true });
    else this.m.fitBounds(bounds, op);
    if (cambio) this.m.fire('resize').fire('moveend');
  },
  /* Un encuadre casi siempre tiene holgura (una ruta norte-sur deja libres
     los lados). Dentro de ella se busca el centro que pide menos teselas
     nuevas a Google; a igualdad, el más centrado. También vale quedarse en
     el zoom actual si es solo un nivel más lejano y no hay que bajar nada. */
  encuadreBarato(bounds, op) {
    const m = this.m, capa = this.capa;
    if ((capa && !capa.deGoogle) || !bounds.isValid()) return null;
    const tam = m.getSize(), T = 512;
    if (!tam.x || !tam.y) return null;
    const a = L.point(op.paddingTopLeft), b = L.point(op.paddingBottomRight);
    const z = op.zoom || Math.min(16, m.getBoundsZoom(bounds, false, a.add(b)));
    if (!isFinite(z)) return null;
    const vistas = (capa && capa.vistas) || new Set();
    const probar = (zoom, tope) => {
      const no = m.project(bounds.getNorthWest(), zoom), se = m.project(bounds.getSouthEast(), zoom);
      /* esquina superior izquierda de la pantalla: rango que deja todo dentro */
      const min = se.add(b).subtract(tam), max = no.subtract(a), medio = min.add(max).divideBy(2);
      if (max.x < min.x - 1 || max.y < min.y - 1) return null;
      let mejor = null;
      for (let i = -4; i <= 4; i++) for (let k = -4; k <= 4; k++) {
        const e = L.point(medio.x + (max.x - min.x) * i / 10, medio.y + (max.y - min.y) * k / 10);
        let faltan = 0;
        for (let x = Math.floor(e.x / T); x <= Math.floor((e.x + tam.x) / T); x++)
          for (let y = Math.floor(e.y / T); y <= Math.floor((e.y + tam.y) / T); y++)
            if (!vistas.has(zoom + ':' + x + ':' + y)) faltan++;
        const costo = faltan + (Math.abs(i) + Math.abs(k)) / 100;
        if (!mejor || costo < mejor.costo) mejor = { costo, faltan, zoom, centro: m.unproject(e.add(tam.divideBy(2)), zoom) };
      }
      return mejor && mejor.faltan <= tope ? mejor : null;
    };
    const ideal = probar(z, Infinity);
    if (ideal && ideal.faltan && m.getZoom() === z - 1) return probar(z - 1, 0) || ideal;
    return ideal;
  },
  /* Toma el alto actual del mapa sin repintarlo todavía: invalidateSize()
     pediría antes las teselas del sitio que se está por dejar. */
  medir() {
    const antes = this.m.getSize();
    this.m._sizeChanged = true;
    return !this.m.getSize().equals(antes);
  },
  /* Acerca el mapa a un punto; si ya se ve bien, lo deja donde está: mover
     un poco el mapa o cambiar de zoom vuelve a pedir teselas. */
  enfocar(ll, zoom, animate) {
    const cambio = this.medir();
    const z = this.m.getZoom(), t = this.m.getSize(), p = this.m.latLngToContainerPoint([ll.lat, ll.lng]);
    if (z >= zoom && z <= zoom + 1 && p.x > t.x * .2 && p.x < t.x * .8 && p.y > t.y * .3 && p.y < t.y * .75) {
      if (cambio) this.m.fire('resize').fire('move').fire('moveend');
      return;
    }
    /* El punto puede quedar hasta un 15 % fuera del centro si así entra en
       menos teselas */
    const mx = Math.round(t.x * .35), my = Math.round(t.y * .35);
    const e = GT.apagado || NATIVO.hay() ? null : this.encuadreBarato(L.latLngBounds([ll.lat, ll.lng], [ll.lat, ll.lng]),
      { paddingTopLeft: [mx, my + 20], paddingBottomRight: [mx, my - 20], zoom });
    this.m.setView(e ? e.centro : [ll.lat, ll.lng], zoom, { animate: !!animate });
  },
  encuadrarRuta(extra) {
    if (!this.linea) return;
    const b = this.linea.getBounds();
    (extra || []).filter(Boolean).forEach(p => b.extend([p.lat, p.lng]));
    this.ajustar(b);
  },
  encuadrar(pts) {
    const l = (pts || []).filter(Boolean).map(p => [p.lat, p.lng]);
    if (!l.length) return;
    if (l.length === 1) this.m.setView(l[0], 16, { animate: true });
    else this.ajustar(L.latLngBounds(l));
  },
  borrarRuta() {
    [this.borde, this.linea].forEach(l => { if (l) this.m.removeLayer(l); });
    this.borde = this.linea = null;
  },
  quitarPunto(cual) {
    const k = cual === 'a' ? 'mkA' : 'mkB';
    if (this[k]) { this.m.removeLayer(this[k]); this[k] = null; }
  },
  limpiar() {
    this.firma = null;
    ['mkA', 'mkB'].forEach(k => { if (this[k]) { this.m.removeLayer(this[k]); this[k] = null; } });
    this.quitarParadas();
    [this.borde, this.linea].forEach(l => { if (l) this.m.removeLayer(l); });
    this.borde = this.linea = null;
    this.limpiarConductor();
    this.limpiarDidi();
    this.limpiarSugerencias();
  },
  capasDidi: [],
  limpiarDidi() {
    if (this.capasDidi && this.capasDidi.length) {
      this.capasDidi.forEach(l => { try { this.m.removeLayer(l); } catch (_) {} });
      this.capasDidi = [];
    }
  },
  tokenDidi: 0,
  async dibujarCarreraDidi(posConductor, s) {
    this.limpiarDidi();
    if (!this.m || !s) return;
    /* Dos carreras seguidas (el conductor desliza la tarjeta) llegaban
       a dibujarse encima una de otra porque las rutas vuelven de la red
       en desorden. El token deja pasar solo a la ultima pedida. */
    const mio = ++this.tokenDidi;
    const vigente = () => mio === this.tokenDidi;

    const A = { lat: +s.origen_lat, lng: +s.origen_lng };
    const B = { lat: +s.destino_lat, lng: +s.destino_lng };

    if (posConductor) {
      this.conductor(posConductor);
    }

    const distYo = kmRuta(posConductor || A, A);
    const etaYo = minRuta(distYo);
    const mkA = L.marker([A.lat, A.lng], {
      icon: this.icono('<div class="didi-mk-a">' + IC.pin('sm') + '</div>', 28)
    }).addTo(this.m);
    mkA.bindTooltip(`<b>Recogida:</b> ${etaYo} min (${distYo} km)`, {
      permanent: true, direction: 'top', className: 'didi-tooltip didi-tooltip-a'
    });
    this.capasDidi.push(mkA);

    const distViaje = s.distancia_km || kmRuta(A, B);
    const durViaje = s.duracion_min || minRuta(distViaje);
    const mkB = L.marker([B.lat, B.lng], {
      icon: this.icono('<div class="didi-mk-b">' + IC.bandera('sm') + '</div>', 28)
    }).addTo(this.m);
    mkB.bindTooltip(`<b>Destino:</b> ${durViaje} min (${distViaje} km)`, {
      permanent: true, direction: 'top', className: 'didi-tooltip didi-tooltip-b'
    });
    this.capasDidi.push(mkB);

    const intermedias = paradasDe(s);
    intermedias.forEach((p, i) => {
      const mk = L.marker([p.lat, p.lng], { icon: this.icono(`<div class="num-parada parada chica">${i + 1}</div>`, 22), zIndexOffset: 200 }).addTo(this.m);
      mk.bindTooltip(`Destino ${i + 1}${p.texto ? ': ' + esc(p.texto) : ''}`, { direction: 'top', offset: [0, -10], className: 'didi-tooltip' });
      this.capasDidi.push(mk);
    });

    if (posConductor) {
      const rutaIda = await rutaReal(posConductor, A);
      if (!vigente()) return;
      const lineaIdaBorde = L.polyline(rutaIda.pts, { color: '#ffffff', weight: 6, opacity: 0.85 }).addTo(this.m);
      const lineaIda = L.polyline(rutaIda.pts, { color: '#FF7D00', weight: 4, dashArray: '6, 8', opacity: 1 }).addTo(this.m);
      this.capasDidi.push(lineaIdaBorde, lineaIda);
    }

    const rutaViaje = await rutaMulti(puntosDe(s));
    if (!vigente()) return;
    const lineaViajeBorde = L.polyline(rutaViaje.pts, { color: '#002B7A', weight: 8, opacity: 0.85 }).addTo(this.m);
    const lineaViaje = L.polyline(rutaViaje.pts, { color: '#0A5AFF', weight: 5, opacity: 1, lineJoin: 'round', lineCap: 'round' }).addTo(this.m);
    this.capasDidi.push(lineaViajeBorde, lineaViaje);

    const puntos = [posConductor, A, ...intermedias, B].filter(Boolean).map(p => [p.lat, p.lng]);
    this.ajustar(L.latLngBounds(puntos));
  },
  mover(desde, hasta, ms, alLlegar) {
    if (this.anim) cancelAnimationFrame(this.anim);
    const t0 = performance.now();
    const paso = ahora => {
      const t = Math.min(1, (ahora - t0) / ms);
      const e = t < .5 ? 2*t*t : -1 + (4 - 2*t)*t;
      this.conductor({ lat: desde.lat + (hasta.lat - desde.lat) * e, lng: desde.lng + (hasta.lng - desde.lng) * e });
      if (t < 1) this.anim = requestAnimationFrame(paso); else alLlegar && alLlegar();
    };
    this.anim = requestAnimationFrame(paso);
  }
};

/* Quito y sus valles: la zona donde la app tiene conductores. */
const EN_QUITO = (lat, lng) => lat >= -0.55 && lat <= 0.15 && lng >= -78.75 && lng <= -78.20;
/* Ecuador continental: fuera de aquí no se puede poner ningún punto. */
const EN_ECUADOR = (lat, lng) =>
  lat >= LIM_EC.sur && lat <= LIM_EC.norte && lng >= LIM_EC.oeste && lng <= LIM_EC.este;

/* Búsqueda de lugares (desde 1.6.8, directo a Google desde el teléfono):
     1. Autocompletado de Google Places: entiende intersecciones ("brasil y
        azkunaga"), negocios, barrios y nombres mal escritos. No trae la
        ubicación: se pide solo la del lugar elegido (ubicarSugerencia).
     2. Geocodificación de Google, si el autocompletado no encuentra nada.
     3. OpenStreetMap, si Google falla.
   Antes pasaba por la Edge Function buscar-lugares: su clave de Google se
   quedó sin facturación, respondía error 500 y todo caía a OpenStreetMap,
   que no sabe de intersecciones.
   Todas las letras de una misma búsqueda y la ubicación elegida van con la
   misma sesión (token): así Google las cobra como una sola. */
const LUGARES_G = { sesion: null, pausa: 0, cache: new Map(), puntos: new Map() };
const nuevoToken = () => (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
  : 'llevu-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
async function pedirJson(url, opc = {}, ms = 6000) {
  const ctl = new AbortController(), reloj = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { ...opc, signal: ctl.signal });
    if (!r.ok) { const e = new Error('HTTP ' + r.status); e.estado = r.status; throw e; }
    return await r.json();
  } finally { clearTimeout(reloj); }
}
const conGoogle = () => !!CFG.GMAPS_KEY && Date.now() >= LUGARES_G.pausa;
/* Clave sin permiso para Places o tope diario: 10 minutos con OpenStreetMap */
function fallaGoogle(e) {
  if (e && (e.estado === 403 || e.estado === 429)) LUGARES_G.pausa = Date.now() + 10 * 60e3;
  console.warn('[Llevu] búsqueda de Google:', e && e.message);
}
/* Una calle o un barrio no son un punto: al elegirlos se pide afinar en el mapa */
const amplitud = tipos => (tipos || []).includes('route') ? 'calle'
  : (tipos || []).some(t => /^(neighborhood|locality|political|sublocality|administrative_area)/.test(t)) ? 'zona' : '';

async function sugerirGoogle(q, cerca) {
  if (!LUGARES_G.sesion) LUGARES_G.sesion = nuevoToken();
  const centro = { latitude: cerca.lat, longitude: cerca.lng };
  const j = await pedirJson('https://places.googleapis.com/v1/places:autocomplete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': CFG.GMAPS_KEY },
    body: JSON.stringify({
      input: q.slice(0, 120), sessionToken: LUGARES_G.sesion, languageCode: 'es', regionCode: 'EC',
      includedRegionCodes: ['ec'], origin: centro,
      locationBias: { circle: { center: centro, radius: 30000 } }
    })
  });
  const lista = ((j && j.suggestions) || []).map(x => x.placePrediction).filter(Boolean).map(p => {
    const f = p.structuredFormat || {};
    return {
      nombre: ((f.mainText && f.mainText.text) || (p.text && p.text.text) || 'Lugar').replace(/ & /g, ' y '),
      texto: (f.secondaryText && f.secondaryText.text) || '',
      place_id: p.placeId, amplio: amplitud(p.types),
      km: p.distanceMeters != null ? +(p.distanceMeters / 1000).toFixed(1) : null
    };
  });
  /* Se respeta el orden de Google; lo que está en otra ciudad va al final */
  const lejos = x => x.km != null && x.km > 60;
  return [...lista.filter(x => !lejos(x)), ...lista.filter(lejos)].slice(0, 6);
}
/* Ubicación del lugar elegido; cierra la sesión de búsqueda */
async function ubicarSugerencia(x) {
  if (LUGARES_G.puntos.has(x.place_id)) return LUGARES_G.puntos.get(x.place_id);
  const t = LUGARES_G.sesion; LUGARES_G.sesion = null;
  try {
    const j = await pedirJson('https://places.googleapis.com/v1/places/' + encodeURIComponent(x.place_id)
      + (t ? '?sessionToken=' + encodeURIComponent(t) : ''),
      { headers: { 'X-Goog-Api-Key': CFG.GMAPS_KEY, 'X-Goog-FieldMask': 'location' } });
    const l = j && j.location;
    if (l && EN_ECUADOR(l.latitude, l.longitude)) {
      const p = { lat: l.latitude, lng: l.longitude };
      LUGARES_G.puntos.set(x.place_id, p);
      return p;
    }
  } catch (e) { fallaGoogle(e); }
  return null;
}
async function geocodificarGoogle(q) {
  const j = await pedirJson('https://maps.googleapis.com/maps/api/geocode/json?language=es&components=country:EC'
    + '&bounds=-0.55,-78.75%7C0.15,-78.20&address=' + encodeURIComponent(q) + '&key=' + encodeURIComponent(CFG.GMAPS_KEY));
  return ((j && j.results) || []).filter(x => !(x.types || []).includes('country')).map(x => {
    const partes = (x.formatted_address || '').replace(/,?\s*Ecuador$/, '').split(', ');
    return { nombre: partes[0].replace(/ & /g, ' y '), texto: partes.slice(1).join(', '), amplio: amplitud(x.types),
      lat: x.geometry.location.lat, lng: x.geometry.location.lng };
  });
}
/* Lo que se puede contestar sin preguntarle a Google: los lugares propios
   (guardados y destinos recientes) y, si la persona sigue escribiendo lo
   mismo, los resultados que ya llegaron y aún coinciden. */
const palabras = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9ñ]+/).filter(Boolean);
function coincide(q, texto) {
  const buscadas = palabras(q), hay = palabras(texto);
  return buscadas.length > 0 && buscadas.every(b => hay.some(h => h.startsWith(b)));
}
function lugaresPropios(q) {
  const cerca = (S.pos && EN_ECUADOR(S.pos.lat, S.pos.lng)) ? S.pos : QUITO;
  return sugerencias().filter(l => coincide(q, l.etiqueta + ' ' + (l.direccion || ''))).slice(0, 3)
    .map(l => ({ nombre: l.etiqueta, texto: l.direccion && l.direccion !== l.etiqueta ? l.direccion : 'Uno de tus lugares',
      lat: +l.lat, lng: +l.lng, km: +haversine(cerca, l).toFixed(1), propio: true }));
}
async function buscarDirecciones(q) {
  if (!q || q.trim().length < 2) return [];
  const query = q.trim().replace(/\s+/g, ' ');
  const cerca = (S.pos && EN_ECUADOR(S.pos.lat, S.pos.lng)) ? S.pos : QUITO;
  const clave = query.toLowerCase();
  const guardado = LUGARES_G.cache.get(clave);
  if (guardado) return guardado;
  const recordar = l => {
    if (LUGARES_G.cache.size > 60) LUGARES_G.cache.clear();
    LUGARES_G.cache.set(clave, l);
    return l;
  };

  const ordenar = lista => lista
    .filter(x => !isNaN(x.lat) && !isNaN(x.lng) && EN_ECUADOR(x.lat, x.lng))
    .map(x => ({ ...x, km: +haversine(cerca, x).toFixed(1), enQuito: EN_QUITO(x.lat, x.lng) }))
    .filter((x, i, arr) => arr.findIndex(y =>
      y.lat.toFixed(4) === x.lat.toFixed(4) && y.lng.toFixed(4) === x.lng.toFixed(4)) === i)
    .sort((a, b) => (b.enQuito - a.enQuito) || (a.km - b.km))
    .slice(0, 7);

  if (conGoogle()) {
    try {
      const l = await sugerirGoogle(query, cerca);
      if (l.length) return recordar(l);
      /* a medio escribir no vale la pena la segunda consulta */
      const g = query.length < 8 ? [] : ordenar(await geocodificarGoogle(query));
      if (g.length) return recordar(g);
    } catch (e) { fallaGoogle(e); }
  }

  /* Respaldo: se pregunta primero por la zona de Quito y, si no hay
     nada, por el resto del país. */
  try {
    const base = 'https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&countrycodes=ec&limit=8';
    const urls = [
      `${base}&viewbox=-78.75,0.15,-78.20,-0.55&bounded=1&q=${encodeURIComponent(query)}`,
      `${base}&q=${encodeURIComponent(query)}`
    ];
    let items = [];
    for (const u of urls) {
      const j = await pedirJson(u, { headers: { 'Accept-Language': 'es' } });
      if (j && j.length) { items = j; break; }
    }
    return ordenar(items.map(x => {
      const partes = (x.display_name || '').split(', ');
      const a = x.address || {};
      const nombre = partes[0] || 'Lugar';
      const resto = [a.road, a.suburb || a.neighbourhood || a.city_district, a.city || a.town || a.county]
        .filter(Boolean).filter(v => v !== nombre).slice(0, 3).join(', ');
      return { nombre, texto: resto || partes.slice(1, 4).join(', '), lat: +x.lat, lng: +x.lon };
    }));
  } catch (e) { return []; }
}

/* Dirección de un punto del mapa: OpenStreetMap (gratis) y, si no responde
   o no sabe qué calle es, Google. */
const cacheDir = new Map();
async function direccionDe(ll) {
  const k = ll.lat.toFixed(4) + ',' + ll.lng.toFixed(4);
  if (cacheDir.has(k)) return cacheDir.get(k);
  const listo = t => { if (cacheDir.size > 200) cacheDir.clear(); cacheDir.set(k, t); return t; };
  let aprox = '';
  try {
    const j = await pedirJson(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${ll.lat}&lon=${ll.lng}`,
      { headers: { 'Accept-Language': 'es' } }, 4000);
    const a = j.address || {};
    if (a.road) return listo([a.road, a.house_number, a.suburb || a.neighbourhood || a.city_district].filter(Boolean).join(' '));
    aprox = (j.display_name || '').split(',').slice(0, 2).join(',');
  } catch (e) {}
  if (conGoogle()) {
    try {
      const j = await pedirJson('https://maps.googleapis.com/maps/api/geocode/json?language=es&latlng='
        + ll.lat + ',' + ll.lng + '&key=' + encodeURIComponent(CFG.GMAPS_KEY), {}, 4000);
      const x = ((j && j.results) || []).find(r => !(r.types || []).includes('plus_code'));
      if (x) return listo(x.formatted_address.replace(/,?\s*\d{6}/, '').replace(/,?\s*Ecuador$/, '').split(', ').slice(0, 2).join(', ').replace(/ & /g, ' y '));
    } catch (e) { fallaGoogle(e); }
  }
  return aprox || `Punto ${ll.lat.toFixed(4)}, ${ll.lng.toFixed(4)}`;
}

/* ============================================================
   6. Capa de datos (Supabase)
   ============================================================ */
function almacenSeguro() {
  try {
    localStorage.setItem('__ruta', '1'); localStorage.removeItem('__ruta');
    return localStorage;
  } catch (e) {
    const m = {};
    return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } };
  }
}

function crearAPI(url, key) {
  if (!window.supabase || !window.supabase.createClient) throw new Error('No se pudo cargar la librería de Supabase. Revisa tu conexión a internet.');
  const sb = window.supabase.createClient(url, key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit', storage: almacenSeguro() },
    /* En el navegador el latido del realtime va en un Web Worker: los
       navegadores frenan los temporizadores de las pestañas en segundo
       plano y sin esto la conexión se caía y las solicitudes llegaban tarde.
       En el APK no hace falta: el servicio nativo cubre el segundo plano. */
    realtime: enApp() ? { heartbeatIntervalMs: 15000 } : { worker: true, heartbeatIntervalMs: 15000 }
  });
  const yo = () => S.user && S.user.id;

  /* Aviso en vivo solo mientras hace falta. El plan de Supabase admite un
     número limitado de conexiones en vivo a la vez (200 en el gratuito) y
     un pasajero que solo mira el mapa no necesita una. `cargar` devuelve
     true si hay algo activo: con algo activo, canal abierto y consulta cada
     `rapido`; sin nada, sin canal, cada `lento` y solo con la app a la vista. */
  const vigilar = ({ cargar, canal, rapido, lento }) => {
    let vivo = true, t = null, ch = null, vuelta = 0;
    const ciclo = async () => {
      const mia = ++vuelta;
      clearTimeout(t);
      let activo = !!ch;
      try { activo = await cargar(); } catch (e) {}
      if (!vivo || mia !== vuelta) return;
      if (activo && !ch) ch = canal(ciclo);
      else if (!activo && ch) { sb.removeChannel(ch); ch = null; }
      const espera = activo ? rapido : lento;
      const otra = () => {
        if (!activo && document.visibilityState !== 'visible') { t = setTimeout(otra, lento); return; }
        ciclo();
      };
      /* ±15 %: que no pregunten todos los teléfonos en el mismo instante */
      t = setTimeout(otra, espera * (0.85 + Math.random() * 0.3));
    };
    const alVolver = () => { if (document.visibilityState === 'visible' && !ch) ciclo(); };
    document.addEventListener('visibilitychange', alVolver);
    ciclo();
    const fin = () => {
      vivo = false; clearTimeout(t);
      document.removeEventListener('visibilitychange', alVolver);
      if (ch) sb.removeChannel(ch);
      ch = null;
    };
    fin.refrescar = ciclo;
    return fin;
  };

  return {
    sb,
    async crearSolicitud(d) {
      const { data, error } = await sb.from('solicitudes').insert({ ...d, pasajero_id: yo() }).select().single();
      if (error) throw error;
      this.anunciarNueva(data.id);
      return { ...data, pasajero_nombre: S.perfil.nombre, pasajero_calificacion: S.perfil.calificacion, pasajero_tel: S.perfil.celular };
    },
    /* Aviso directo a los conductores conectados (broadcast de Realtime):
       llega en milisegundos, sin esperar a que la base publique el cambio.
       Si falla no pasa nada: los conductores igual la ven por postgres_changes
       y por la consulta periódica. */
    anunciarNueva(id) {
      try {
        const ch = sb.channel('ruta-nuevas');
        const p = ch.httpSend ? ch.httpSend('nueva', { id }) : ch.send({ type: 'broadcast', event: 'nueva', payload: { id } });
        Promise.resolve(p).catch(() => {}).finally(() => sb.removeChannel(ch));
      } catch (e) {}
    },
    /* Cierra la búsqueda solo si nadie la tomó entretanto: devuelve false
       si un conductor la aceptó en el último segundo. */
    async expirarSolicitud(id) {
      const { data, error } = await sb.from('solicitudes')
        .update({ estado: 'cancelado', motivo_cancelacion: MOTIVO_SIN_CONDUCTOR, cancelado_por: yo() })
        .eq('id', id).eq('estado', 'buscando').select('id');
      if (error) throw error;
      return !!(data && data.length);
    },
    async cancelarSolicitud(id, motivo) {
      const { error } = await sb.from('solicitudes')
        .update({ estado: 'cancelado', motivo_cancelacion: motivo || null, cancelado_por: yo() })
        .eq('id', id);
      if (error) throw error;
    },
    onSolicitud(id, cb) {
      const traer = async () => {
        const { data } = await sb.from('solicitudes_detalle').select('*').eq('id', id).maybeSingle();
        if (data) cb(data);
      };
      const ch = sb.channel('sol-' + id)
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'solicitudes', filter: 'id=eq.' + id }, traer)
        .subscribe();
      const t = setInterval(traer, 12000);           // respaldo por si el realtime no está activo
      return () => { clearInterval(t); sb.removeChannel(ch); };
    },
    onOfertas(id, cb) {
      const cargar = async () => {
        const { data } = await sb.from('ofertas_detalle').select('*')
          .eq('solicitud_id', id).eq('estado', 'pendiente').order('precio');
        cb(data || []);
      };
      cargar();
      const ch = sb.channel('ofe-' + id)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'ofertas', filter: 'solicitud_id=eq.' + id }, cargar)
        .subscribe();
      const t = setInterval(cargar, 8000);
      return () => { clearInterval(t); sb.removeChannel(ch); };
    },
    async aceptarOferta(of) {
      const { error } = await sb.rpc('aceptar_oferta', { p_oferta: of.id });
      if (error) throw error;
      const { data } = await sb.from('solicitudes_detalle').select('*').eq('id', of.solicitud_id).maybeSingle();
      return data;
    },
    async crearOferta(sol, precio, eta) {
      const { data, error } = await sb.from('ofertas')
        .insert({ solicitud_id: sol.id, conductor_id: yo(), precio, eta_min: eta, estado: 'pendiente' })
        .select().single();
      if (error) throw error;
      return data;
    },
    /* Antes de ofertar se relee la solicitud: entre que se pintó la tarjeta
       y el momento del toque pudo haberla tomado otro conductor, y la base
       lo rechazaría con un error que no dice nada. */
    async estadoDeSolicitud(id) {
      const { data } = await sb.from('solicitudes_detalle').select('id,estado,pasajero_id,precio_ofrecido,tipo')
        .eq('id', id).maybeSingle();
      return data;
    },
    /* PIN de viaje: solo el pasajero puede leerlo (RLS de pines_viaje) */
    async pinViaje(id) {
      const { data, error } = await sb.from('pines_viaje').select('pin').eq('solicitud_id', id).maybeSingle();
      if (error) throw error;
      return data ? data.pin : null;
    },
    /* El conductor inicia el viaje con el PIN que le dicta el pasajero */
    async iniciarConPin(id, pin) {
      const { data, error } = await sb.rpc('iniciar_viaje_con_pin', { p_solicitud: id, p_pin: pin });
      if (error) throw error;
      return data || { ok: false, motivo: 'No se pudo validar el PIN' };
    },
    async cambiarEstado(id, estado) {
      const campos = { estado };
      if (estado === 'finalizado') campos.finalizado_en = new Date().toISOString();
      const { error } = await sb.from('solicitudes').update(campos).eq('id', id);
      if (error) throw error;
    },
    /* Solicitudes que ve el conductor en línea: viajes a menos de
       RADIO_VIAJES_KM de él y envíos de cualquier distancia.
       Llegan por tres caminos, el primero que llegue gana:
         1. broadcast 'ruta-nuevas' que manda el pasajero al publicar
         2. INSERT de postgres_changes (se trae solo esa fila)
         3. consulta ligera (qué solicitudes hay) cada 12 s con el aviso en
            vivo funcionando, o cada 6 s sin él: limpia las ya tomadas y
            trae completas solo las nuevas o las que cambiaron */
    cercanas(cb) {
      let lista = [], vivo = true, tPronto = null, enVivo = false;
      const llegada = {};
      const sirve = s => s.estado === 'buscando' && !busquedaVencida(s) && puedoLlevar(s) &&
        (s.tipo === 'paquete' || esDespachador() || haversine(S.pos, { lat: +s.origen_lat, lng: +s.origen_lng }) <= RADIO_VIAJES_KM);
      const emitir = () => { if (vivo) cb(lista.filter(sirve)); };
      const cargar = async () => {
        const { data, error } = await sb.from('solicitudes_detalle').select('id,liberada,precio_ofrecido')
          .eq('estado', 'buscando').order('creado_en', { ascending: false }).limit(80);
        if (error || !vivo) return;
        const hay = data || [], tengo = new Map(lista.map(s => [s.id, s]));
        const igual = (a, b) => a && !!a.liberada === !!b.liberada && +a.precio_ofrecido === +b.precio_ofrecido;
        const faltan = hay.filter(x => !igual(tengo.get(x.id), x)).map(x => x.id);
        if (faltan.length) {
          const r = await sb.from('solicitudes_detalle').select('*').in('id', faltan);
          if (r.error || !vivo) return;
          (r.data || []).forEach(s => { if (s.estado === 'buscando') tengo.set(s.id, s); else tengo.delete(s.id); });
        }
        /* lo que llegó en vivo mientras se consultaba no se pierde */
        const ids = new Set(hay.map(x => x.id));
        const recien = lista.filter(s => !ids.has(s.id) && Date.now() - (llegada[s.id] || 0) < 5000);
        lista = [...recien, ...hay.map(x => tengo.get(x.id)).filter(Boolean)];
        emitir();
      };
      const pronto = () => { clearTimeout(tPronto); tPronto = setTimeout(cargar, 250); };
      const traerUna = async id => {
        if (!id || lista.some(s => s.id === id)) return;
        const { data } = await sb.from('solicitudes_detalle').select('*').eq('id', id).maybeSingle();
        if (!vivo || !data || data.estado !== 'buscando' || lista.some(s => s.id === id)) return;
        llegada[id] = Date.now();
        lista = [data, ...lista];
        emitir();
      };
      cargar();
      const ch = sb.channel('cercanas')
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'solicitudes' }, p => traerUna(p.new && p.new.id))
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'solicitudes' }, p => {
          const n = p.new || {};
          if (n.id && n.estado && n.estado !== 'buscando') {
            const antes = lista.length;
            lista = lista.filter(s => s.id !== n.id);
            if (lista.length !== antes) emitir();
          } else pronto();
        })
        .subscribe(st => { enVivo = st === 'SUBSCRIBED'; if (enVivo) cargar(); });
      const chB = sb.channel('ruta-nuevas')
        .on('broadcast', { event: 'nueva' }, m => traerUna(m && m.payload && m.payload.id))
        .subscribe();
      let vuelta = 0;
      const t = setInterval(() => { if (++vuelta % 2 === 0 || !enVivo) cargar(); }, 6000);
      return () => { vivo = false; clearInterval(t); clearTimeout(tPronto); sb.removeChannel(ch); sb.removeChannel(chB); };
    },
    async liberarSolicitud(id) {
      const { error } = await sb.rpc('liberar_solicitud', { p_solicitud: id });
      if (error) throw error;
    },
    async ajustes() {
      const { data } = await sb.from('ajustes').select('*').eq('id', 1).maybeSingle();
      return data || { solicitudes_para_todos: true };
    },
    async setEnLinea(on, pos) {
      await sb.from('conductores_estado').upsert({
        conductor_id: yo(), en_linea: on, lat: pos.lat, lng: pos.lng, actualizado_en: new Date().toISOString()
      });
    },
    /* Señal de vida para el panel de administración: quién tiene la app
       abierta, en qué modo y dónde está. */
    async presencia(d) {
      if (!yo()) return;
      await sb.from('presencia').upsert({ usuario_id: yo(), ...d, visto_en: new Date().toISOString() });
    },
    async quitarPresencia() {
      if (!yo()) return;
      await sb.from('presencia').delete().eq('usuario_id', yo());
    },
    async estabaEnLinea() {
      const { data } = await sb.from('conductores_estado').select('en_linea').eq('conductor_id', yo()).maybeSingle();
      return !!(data && data.en_linea);
    },

    /* ---------- mis servicios en curso ----------
       Todo lo que sigue activo y es mío, leído de la base: así, al
       recargar la página o reabrir la app, el viaje o los envíos
       vuelven a aparecer tal como estaban. */
    async misActivos(modo) {
      const col = modo === 'conductor' ? 'conductor_id' : 'pasajero_id';
      const estados = modo === 'conductor' ? EN_CURSO : ACTIVOS;
      const { data, error } = await sb.from('solicitudes_detalle').select('*')
        .eq(col, yo()).in('estado', estados).order('creado_en');
      if (error) throw error;
      return data || [];
    },
    onMisServicios(modo, cb) {
      const col = modo === 'conductor' ? 'conductor_id' : 'pasajero_id';
      let vivo = true;
      const v = vigilar({
        /* El conductor siempre en vivo: así se entera de que le asignaron */
        cargar: async () => {
          const l = await this.misActivos(modo);
          if (vivo) cb(l);
          return modo === 'conductor' || l.length > 0;
        },
        canal: alCambiar => sb.channel('mios-' + modo + '-' + yo())
          .on('postgres_changes', { event: '*', schema: 'public', table: 'solicitudes', filter: `${col}=eq.${yo()}` }, alCambiar)
          .subscribe(),
        rapido: 10000, lento: 30000
      });
      const fin = () => { vivo = false; v(); };
      fin.refrescar = v.refrescar;
      return fin;
    },
    async unaSolicitud(id) {
      const { data } = await sb.from('solicitudes_detalle').select('*').eq('id', id).maybeSingle();
      return data;
    },

    /* ---------- cupones (migracion_v11_cupones.sql) ---------- */
    async cupon(rpc, args) {
      const { data, error } = await sb.rpc(rpc, args);
      if (error) throw error;
      return data;
    },
    async cuponesDe(ids) {
      const { data, error } = await sb.from('cupon_usos').select('codigo,solicitud_id,pct,tope').in('solicitud_id', ids);
      if (error) throw error;
      return data || [];
    },

    /* ---------- identidad ---------- */
    async subirFoto(path, blob) {
      const { error } = await sb.storage.from('identidad').upload(path, blob, { upsert: true, contentType: 'image/jpeg' });
      if (error) throw error;
      return path;
    },
    async registrarIdentidad(foto, descriptor) {
      const { data, error } = await sb.rpc('registrar_identidad', { p_foto: foto, p_descriptor: descriptor });
      if (error) throw error;
      return data;
    },
    async registrarVerificacion(foto, descriptor) {
      const { data, error } = await sb.rpc('registrar_verificacion', { p_foto: foto, p_descriptor: descriptor });
      if (error) throw error;
      return data;
    },
    async aceptarTerminos() {
      return this.guardarPerfil({ terminos_aceptados_en: new Date().toISOString(), terminos_version: TERMINOS_VERSION });
    },
    async enviarMensaje(id, texto) {
      const { error } = await sb.from('mensajes').insert({ solicitud_id: id, emisor_id: yo(), texto });
      if (error) toast(error.message, 'bad');
    },
    onMensajes(id, cb) {
      const cargar = async () => {
        const { data } = await sb.from('mensajes').select('*').eq('solicitud_id', id).order('creado_en');
        cb((data || []).map(m => ({ ...m, emisor_id: m.emisor_id === yo() ? 'yo' : 'otro' })));
      };
      cargar();
      const ch = sb.channel('msg-' + id)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'mensajes', filter: 'solicitud_id=eq.' + id }, cargar)
        .subscribe();
      const t = setInterval(cargar, 15000);
      return () => { clearInterval(t); sb.removeChannel(ch); };
    },
    async historial() {
      const col = S.modo === 'conductor' ? 'conductor_id' : 'pasajero_id';
      const { data } = await sb.from('solicitudes_detalle').select('*')
        .eq(col, yo()).in('estado', ['finalizado', 'cancelado'])
        .order('creado_en', { ascending: false }).limit(50);
      return data || [];
    },
    async calificar(sol, estrellas, comentario) {
      const para = S.modo === 'conductor' ? sol.pasajero_id : sol.conductor_id;
      if (!para) return;
      await sb.from('calificaciones').insert({ solicitud_id: sol.id, de_id: yo(), para_id: para, estrellas, comentario });
    },
    async guardarPerfil(campos) {
      const { data, error } = await sb.from('perfiles').update(campos).eq('id', yo()).select().single();
      if (error) throw error;
      S.perfil = data;
      return data;
    },

    /* ---------- vehículo ---------- */
    async guardarVehiculo(v, id) {
      const q = id
        ? sb.from('vehiculos').update(v).eq('id', id)
        : sb.from('vehiculos').insert({ ...v, conductor_id: yo() });
      const { data, error } = await q.select().single();
      if (error) throw error;
      return data;
    },

    /* ---------- lugares guardados ---------- */
    async lugares() {
      const { data } = await sb.from('lugares').select('*').eq('usuario_id', yo())
        .order('usos', { ascending: false }).order('creado_en');
      return data || [];
    },
    async guardarLugar(l, id) {
      const q = id
        ? sb.from('lugares').update(l).eq('id', id)
        : sb.from('lugares').insert({ ...l, usuario_id: yo() });
      const { data, error } = await q.select().single();
      if (error) throw error;
      return data;
    },
    async borrarLugar(id) {
      const { error } = await sb.from('lugares').delete().eq('id', id);
      if (error) throw error;
    },
    usarLugar(id) { sb.rpc('usar_lugar', { p_lugar: id }).then(() => {}, () => {}); },

    /* ---------- soporte ---------- */
    async abrirTicket(t) {
      const { data, error } = await sb.from('soporte_tickets').insert({ ...t, usuario_id: yo() }).select().single();
      if (error) throw error;
      return data;
    },
    async estadoTicket(id, estado) {
      const { error } = await sb.from('soporte_tickets').update({ estado }).eq('id', id);
      if (error) throw error;
    },
    async enviarSoporte(ticketId, texto) {
      const { error } = await sb.from('soporte_mensajes').insert({ ticket_id: ticketId, emisor_id: yo(), texto });
      if (error) throw error;
    },
    async marcarLeidos(ticketId, comoAgente) {
      let q = sb.from('soporte_mensajes').update({ leido: true }).eq('ticket_id', ticketId).eq('leido', false);
      q = comoAgente ? q.eq('autor', 'usuario') : q.neq('autor', 'usuario');
      await q;
    },
    onSoporte(ticketId, cb) {
      const cargar = async () => {
        const { data } = await sb.from('soporte_mensajes').select('*').eq('ticket_id', ticketId).order('creado_en');
        cb(data || []);
      };
      cargar();
      const ch = sb.channel('sop-' + ticketId)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'soporte_mensajes', filter: 'ticket_id=eq.' + ticketId }, cargar)
        .subscribe();
      const t = setInterval(cargar, 9000);
      return () => { clearInterval(t); sb.removeChannel(ch); };
    },
    onTickets(todos, cb) {
      let vivo = true;
      const v = vigilar({
        cargar: async () => {
          let q = sb.from('soporte_bandeja').select('*').order('actualizado_en', { ascending: false }).limit(60);
          if (!todos) q = q.eq('usuario_id', yo());
          const { data } = await q;
          if (vivo) cb(data || []);
          return todos;           // en vivo solo para el equipo de soporte
        },
        canal: alCambiar => sb.channel('sop-bandeja')
          .on('postgres_changes', { event: '*', schema: 'public', table: 'soporte_mensajes' }, alCambiar)
          .subscribe(),
        rapido: 25000, lento: 60000
      });
      const fin = () => { vivo = false; v(); };
      fin.refrescar = v.refrescar;
      return fin;
    },

    /* ---------- posición en vivo del conductor ---------- */
    async publicarPos(pos) {
      await sb.from('conductores_estado').upsert({
        conductor_id: yo(), en_linea: true, lat: pos.lat, lng: pos.lng,
        actualizado_en: new Date().toISOString()
      });
    },
    onPosConductor(id, cb) {
      const cargar = async () => {
        const { data } = await sb.from('conductores_estado').select('lat,lng,actualizado_en')
          .eq('conductor_id', id).maybeSingle();
        if (data && data.lat != null) cb({ lat: +data.lat, lng: +data.lng, en: data.actualizado_en });
      };
      cargar();
      const ch = sb.channel('pos-' + id)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'conductores_estado', filter: 'conductor_id=eq.' + id }, cargar)
        .subscribe();
      const t = setInterval(cargar, 6000);
      return () => { clearInterval(t); sb.removeChannel(ch); };
    },

    /* ---------- posición en vivo del pasajero (para que el conductor
       vea por dónde viene mientras se dirige a recogerlo) ---------- */
    async publicarPosPasajero(pos) {
      await sb.from('pasajeros_estado').upsert({
        pasajero_id: yo(), lat: pos.lat, lng: pos.lng, actualizado_en: new Date().toISOString()
      });
    },
    onPosPasajero(id, cb) {
      const cargar = async () => {
        const { data } = await sb.from('pasajeros_estado').select('lat,lng,actualizado_en')
          .eq('pasajero_id', id).maybeSingle();
        if (data && data.lat != null) cb({ lat: +data.lat, lng: +data.lng, en: data.actualizado_en });
      };
      cargar();
      const ch = sb.channel('pos-pax-' + id)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'pasajeros_estado', filter: 'pasajero_id=eq.' + id }, cargar)
        .subscribe();
      const t = setInterval(cargar, 6000);
      return () => { clearInterval(t); sb.removeChannel(ch); };
    },

    /* ---------- PIN ---------- */
    async recuperarPin(correo) {
      const { error } = await sb.auth.resetPasswordForEmail(correo, { redirectTo: urlDeRegreso() });
      if (error) throw error;
    },
    async cambiarPin(pin) {
      const { data } = await sb.auth.getSession();
      const jwt = data && data.session && data.session.access_token;
      if (!jwt) throw new Error('Tu sesión venció, vuelve a entrar');
      const r = await pinAcceso({ accion: 'cambiar', pin }, jwt);
      if (!r || r.estado !== 'ok') throw new Error((r && r.mensaje) || 'No se pudo guardar el PIN');
    },

    async salir() { await sb.auth.signOut(); }
  };
}

/* ============================================================
   7. Configuración, diagnóstico y acceso
   ============================================================ */
const hayConfig = () => !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY);

function conectar() {
  if (!hayConfig()) { modalConfig(); return null; }
  if (!S.api) {
    try { S.api = crearAPI(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY); }
    catch (e) { toast(e.message, 'bad'); return null; }
  }
  return S.api;
}

function pintarEstadoCfg() {
  const el = $('#estado-cfg');
  if (hayConfig()) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  el.innerHTML = 'Falta conectar tu proyecto de Supabase para poder crear cuentas. Toca <b>Configurar Supabase</b> aquí abajo.';
}

/* Cambia la versión cuando cambie el texto: a quien aceptó una versión
   anterior se le vuelve a pedir que acepte. */
const TERMINOS_VERSION = '2026-11-a';
const CORREO_SOPORTE = 'abulingo.help@gmail.com';
/* Dirección pública de la web y descarga del APK más nuevo. Cada release
   lleva un archivo Llevu.apk, así que este enlace no cambia nunca. */
const URL_WEB = 'https://llevu.github.io/';
const URL_APK = 'https://github.com/llevu/llevu.github.io/releases/latest/download/Llevu.apk';
const URL_CONDUCTOR = URL_WEB + '?conductor';
/* A dónde vuelven los enlaces de los correos (olvidé mi PIN, confirmar
   cuenta). Dentro del APK la página es un archivo local (file://) que el
   navegador del teléfono no puede abrir: ahí se usa la web pública. */
const urlDeRegreso = () => /^https?:$/.test(location.protocol) ? location.href.split('#')[0] : URL_WEB;
const TEXTO_TERMINOS = `
  <p><b>Versión ${TERMINOS_VERSION}.</b> Al crear una cuenta o usar Llevu aceptas estas condiciones. Si no estás de acuerdo, no uses la plataforma.</p>

  <h4>1. Quiénes somos y qué hacemos</h4>
  <p>Llevu es una plataforma tecnológica administrada por <b>César Santana</b> (contacto: <a href="mailto:${CORREO_SOPORTE}" style="color:var(--azul)">${CORREO_SOPORTE}</a>) que <b>pone en contacto</b> a personas que necesitan un traslado, un envío o un trasteo con conductores independientes que lo realizan. Llevu no es una empresa de transporte ni de mensajería: no es dueña de los vehículos, no emplea a los conductores y no transporta personas ni bienes por sí misma. Cada servicio es un acuerdo directo entre el usuario y el conductor.</p>

  <h4>2. Requisitos y cuenta</h4>
  <ul>
    <li>Debes ser mayor de 18 años y dar datos reales: nombre, número de cédula, celular y correo. Si creas tu cuenta desde Telegram, tu número de celular es el que Telegram confirma al compartirlo.</li>
    <li>Para usar Llevu debes registrar una foto de tu rostro una vez, al crear tu cuenta. Un administrador revisa tus datos y activa tu cuenta; hasta entonces queda <b>en revisión</b> y no podrás pedir ni realizar servicios.</li>
    <li><b>Conductores:</b> cada día, antes de empezar a trabajar, deben verificar su identidad con la cámara (una foto sonriendo que se compara con la de su registro). Llevu puede pedirle una nueva verificación a cualquier usuario si detecta un riesgo de suplantación.</li>
    <li>Los conductores además deben ser habilitados manualmente por un administrador, con su vehículo (carro, moto, camioneta o camión) aprobado. Con moto solo se hacen envíos y con camioneta o camión, trasteos. Cada conductor es responsable de contar con licencia del tipo que corresponda, matrícula, SOAT/seguros y demás permisos que exija la ley y la autoridad de tránsito competente.</li>
    <li>Tu PIN es personal. Eres responsable de lo que se haga con tu cuenta.</li>
  </ul>

  <h4>2.1 Comunicación contigo</h4>
  <ul>
    <li>Al crear tu cuenta <b>autorizas a Llevu a comunicarse contigo por correo electrónico, por WhatsApp y por Telegram</b>, al correo y al celular que registraste o a tu cuenta de Telegram, para informarte sobre tu cuenta (activación, verificación, habilitación, suspensión), tus servicios, cambios en estas condiciones u otros asuntos relacionados con Llevu.</li>
    <li>Llevu nunca te pedirá tu PIN, contraseñas ni datos de tarjetas por correo ni por WhatsApp.</li>
    <li>Si prefieres no recibir mensajes que no sean indispensables para tu cuenta, escríbenos a <a href="mailto:${CORREO_SOPORTE}" style="color:var(--azul)">${CORREO_SOPORTE}</a>.</li>
  </ul>

  <h4>3. Precios y pago</h4>
  <ul>
    <li>Viajes: el pasajero propone el precio (mínimo $1.50 USD) y el conductor lo acepta o contraoferta. Envíos: tarifa fija calculada por distancia, tiempo, tamaño, vehículo (carro o moto) y urgencia. Trasteos: tarifa fija calculada por distancia, tiempo, vehículo (camioneta o camión) y número de ayudantes. Viajes, envíos y trasteos pueden tener hasta 4 destinos (3 en el camino y el destino final).</li>
    <li>El pago es directo al conductor, en efectivo o por transferencia, al terminar el servicio. Llevu no cobra por adelantado, no recibe el dinero del servicio ni solicita datos de tarjetas.</li>
  </ul>

  <h4>4. Envíos: lo que se puede y no se puede mandar</h4>
  <ul>
    <li>Está prohibido enviar dinero en efectivo, joyas, armas, municiones, explosivos, drogas o sustancias sujetas a control, animales vivos, productos perecibles sin embalaje adecuado, documentos o bienes de origen ilícito y cualquier objeto prohibido por la ley ecuatoriana.</li>
    <li>El remitente declara con veracidad qué contiene el paquete y lo entrega bien embalado. El conductor puede negarse a llevar un paquete sospechoso o mal embalado.</li>
    <li>Plazos de entrega, contados desde que el conductor acepta el envío: <b>urgente</b>, el tiempo que tarde en llegar al punto de recogida más el del recorrido hasta la entrega; <b>dentro de 2 horas</b> y <b>dentro de 5 horas</b>, esa franja completa. Son metas de servicio, no una garantía.</li>
  </ul>

  <h4>4.1 Trasteos</h4>
  <ul>
    <li>Quien pide el trasteo (o alguien de su confianza) debe estar presente al cargar y al descargar, y entregar las cosas listas para mover: embaladas, desarmadas si hace falta y sin objetos de valor sueltos.</li>
    <li>Las mismas prohibiciones de los envíos aplican a los trasteos. Electrodomésticos, vidrios, espejos y objetos frágiles viajan bajo riesgo de quien los envía si no van bien protegidos.</li>
    <li>El precio incluye el vehículo y los ayudantes que se pidieron. Pisos sin ascensor, esperas largas o carga que no se declaró pueden acordarse aparte, directamente con el conductor.</li>
  </ul>

  <h4>5. Limitación de responsabilidad</h4>
  <ul>
    <li><b>Llevu no se hace responsable por robos, hurtos, pérdidas, daños o retrasos</b> de los paquetes enviados ni de las cosas de un trasteo, ni por su contenido.</li>
    <li><b>Llevu no se hace responsable por accidentes, lesiones, daños, delitos, conflictos o cualquier hecho</b> que les ocurra a pasajeros, conductores, destinatarios o terceros durante o con ocasión de un servicio. Cada usuario y cada conductor responde por sus propios actos.</li>
    <li>Lo anterior aplica en la medida en que lo permita la ley ecuatoriana, incluida la Ley Orgánica de Defensa del Consumidor; no limita derechos que la ley declare irrenunciables.</li>
  </ul>

  <h4>6. Nuestro compromiso ante incidentes</h4>
  <p>Aunque no somos responsables de lo que ocurra durante el servicio, <b>estaremos atentos para entregar información temprana</b> que ayude a resolver cualquier incidente: datos del conductor y del vehículo, recorrido, horarios, fotos de verificación y mensajes del servicio, a las autoridades competentes (Policía Nacional, Fiscalía, ECU 911, jueces) cuando lo requieran conforme a la ley, y a los involucrados en lo que corresponda. Reporta cualquier problema en <b>Ayuda y soporte</b>. <b>Si estás en peligro, llama primero al 911.</b></p>

  <h4>7. Protección de datos personales</h4>
  <ul>
    <li>Tratamos tus datos conforme a la <b>Ley Orgánica de Protección de Datos Personales (LOPDP)</b> del Ecuador. Responsable del tratamiento: César Santana, ${CORREO_SOPORTE}.</li>
    <li>Datos que tratamos: identificación y contacto (y, si usas Llevu desde Telegram, tu identificador, nombre y usuario de Telegram), fotos de tu rostro, un patrón numérico de tu rostro, ubicación (también con la app en segundo plano mientras tengas la sesión abierta: los conductores en línea para recibir solicitudes cercanas y los pasajeros para el seguimiento de sus servicios), historial de servicios, mensajes y calificaciones.</li>
    <li>Los datos biométricos (rostro) son <b>datos sensibles</b>: al aceptar das tu <b>consentimiento expreso</b> para usarlos solo para verificar tu identidad y prevenir suplantaciones y fraudes. Se guardan en almacenamiento privado al que solo accede la administración.</li>
    <li>Tu ubicación se comparte con la otra parte solo mientras hay un servicio en curso: el pasajero ve al conductor en viajes y envíos; el conductor ve al pasajero solo en viajes.</li>
    <li>Conservamos los datos mientras tengas una cuenta y el tiempo que exija la ley o la atención de reclamos. No vendemos tus datos.</li>
    <li>Puedes ejercer tus derechos de acceso, rectificación, actualización, eliminación, oposición, portabilidad y suspensión escribiendo a ${CORREO_SOPORTE}. También puedes acudir a la Superintendencia de Protección de Datos Personales.</li>
  </ul>

  <h4>8. Conducta y suspensión</h4>
  <p>Está prohibido el acoso, la discriminación, la violencia, suplantar identidad, crear cuentas falsas o usar la app para actividades ilícitas. Podemos suspender o cerrar cuentas que incumplan estas condiciones o que acumulen reportes o cancelaciones abusivas.</p>

  <h4>9. Cambios, ley aplicable y reclamos</h4>
  <p>Podemos actualizar estas condiciones; te pediremos aceptar la nueva versión para seguir usando la app. Se rigen por las leyes de la República del Ecuador. Cualquier controversia se intentará resolver primero por diálogo o mediación y, de no lograrse, ante los jueces competentes de Quito.</p>`;

function modalPoliticas() {
  modalTerminos(false);
}
/* obligatorio: se muestra al ingresar si no aceptó la versión vigente.
   Devuelve true si acepta. */
function modalTerminos(obligatorio) {
  return new Promise(res => {
    modal(`
      <div class="grip"></div>
      <div class="head">
        <div class="grow"><h2>Términos y Condiciones</h2><div class="dim">Y Política de Privacidad de Llevu</div></div>
        ${obligatorio ? '' : '<button class="back" id="pol-x" aria-label="Cerrar">✕</button>'}
      </div>
      ${obligatorio ? `<div class="aviso" style="margin-bottom:10px">${S.perfil && S.perfil.terminos_aceptados_en
        ? 'Actualizamos nuestras condiciones. Para seguir usando Llevu necesitas aceptarlas.'
        : 'Bienvenido a Llevu. Antes de empezar, lee y acepta las condiciones.'}</div>` : ''}
      <div class="legal">${TEXTO_TERMINOS}</div>
      ${obligatorio ? `
        <label class="check"><input type="checkbox" id="pol-ok-chk"><span>Leí y acepto los Términos y Condiciones y la Política de Privacidad, incluido el tratamiento de mis datos biométricos.</span></label>
        <button class="btn primary full" id="pol-aceptar" disabled>Aceptar y continuar</button>
        <button class="btn ghost full" id="pol-salir">No acepto, cerrar sesión</button>`
      : `<button class="btn primary full" id="pol-cerrar" style="margin-top:14px">Entendido</button>`}
    `);
    if (obligatorio) {
      alCerrarModal = () => res(false);
      $('#pol-ok-chk').onchange = e => { $('#pol-aceptar').disabled = !e.target.checked; };
      $('#pol-aceptar').onclick = () => { alCerrarModal = null; res(true); cerrarModal(); };
      $('#pol-salir').onclick = () => { alCerrarModal = null; res(false); cerrarModal(); };
      $('#modal').onclick = null;   // no se cierra tocando fuera
    } else {
      alCerrarModal = () => res(false);
      $('#pol-x').onclick = cerrarModal;
      $('#pol-cerrar').onclick = cerrarModal;
    }
  });
}

function modalConfig() {
  modal(`<div class="grip"></div>
    <h2>Conectar Supabase</h2>
    <p class="dim" style="margin:6px 0 16px">Están en tu proyecto, en Settings → API. También puedes escribirlas en la constante CFG al inicio del archivo.</p>
    <div class="field"><label>Project URL</label><input id="cfg-url" class="input" placeholder="https://xxxx.supabase.co" value="${esc(CFG.SUPABASE_URL)}"></div>
    <div class="field"><label>Anon public key</label><input id="cfg-key" class="input" placeholder="eyJhbGciOi..." value="${esc(CFG.SUPABASE_ANON_KEY)}"></div>
    <button class="btn primary full" id="cfg-ok" style="margin-top:8px">Guardar y conectar</button>
    <button class="btn ghost full" id="cfg-x">Cancelar</button>`);
  $('#cfg-x').onclick = cerrarModal;
  $('#cfg-ok').onclick = async () => {
    CFG.SUPABASE_URL = $('#cfg-url').value.trim().replace(/\/+$/, '');
    CFG.SUPABASE_ANON_KEY = $('#cfg-key').value.trim();
    if (!hayConfig()) return toast('Faltan datos', 'bad');
    guardarLocal('url', CFG.SUPABASE_URL);
    guardarLocal('key', CFG.SUPABASE_ANON_KEY);
    S.api = null;
    cerrarModal();
    pintarEstadoCfg();
    if (conectar()) toast('Proyecto conectado');
  };
}

/* Revisa el proyecto y dice exactamente qué está mal */
async function diagnostico() {
  const out = [];
  const U = CFG.SUPABASE_URL, K = CFG.SUPABASE_ANON_KEY;
  if (!U || !K) { out.push(['no', 'Configuración', 'Falta la URL del proyecto o la clave anon']); return out; }

  try {
    const r = await fetch(U + '/auth/v1/settings', { headers: { apikey: K } });
    if (!r.ok) {
      out.push(['no', 'Servicio de autenticación', `Respondió ${r.status}. Revisa que la URL y la clave anon sean del mismo proyecto`]);
    } else {
      const j = await r.json();
      out.push(['si', 'Conexión con el proyecto', 'La URL y la clave anon funcionan']);
      out.push([j.disable_signup ? 'no' : 'si', 'Registro de cuentas nuevas',
        j.disable_signup
          ? 'DESACTIVADO. Actívalo en Authentication → Sign In / Providers → Allow new users to sign up'
          : 'Permitido']);
      out.push([j.mailer_autoconfirm ? 'si' : 'duda', 'Confirmación por correo',
        j.mailer_autoconfirm
          ? 'Apagada: las cuentas quedan listas al instante'
          : 'ENCENDIDA. Sin un SMTP propio configurado, el envío del correo falla y el registro devuelve error 500. Apágala en Authentication → Sign In / Providers → Email → Confirm email, o configura tu propio SMTP']);
      const g = j.external && j.external.google;
      out.push([g ? 'si' : 'duda', 'Acceso con Google', g ? 'Activado' : 'Desactivado (es opcional)']);
    }
  } catch (e) {
    out.push(['no', 'Conexión con el proyecto', 'No respondió: ' + e.message]);
  }

  for (const t of ['perfiles', 'solicitudes', 'ofertas', 'mensajes', 'solicitudes_detalle',
                   'lugares', 'soporte_tickets', 'soporte_mensajes', 'soporte_bandeja']) {
    try {
      const r = await fetch(`${U}/rest/v1/${t}?select=*&limit=1`, { headers: { apikey: K, Authorization: 'Bearer ' + K } });
      if (r.status === 404) out.push(['no', 'Tabla ' + t, 'No existe. Corre supabase-esquema.sql completo en el SQL Editor']);
      else if (r.status >= 500) out.push(['no', 'Tabla ' + t, 'El servidor respondió ' + r.status]);
      else out.push(['si', 'Tabla ' + t, 'Existe y responde']);
    } catch (e) { out.push(['no', 'Tabla ' + t, e.message]); }
  }

  try {
    const r = await fetch(U + '/rest/v1/rpc/aceptar_oferta', {
      method: 'POST',
      headers: { apikey: K, Authorization: 'Bearer ' + K, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_oferta: '00000000-0000-0000-0000-000000000000' })
    });
    out.push([r.status === 404 ? 'no' : 'si', 'Función aceptar_oferta',
      r.status === 404 ? 'No existe. Corre el esquema completo' : 'Instalada']);
  } catch (e) { out.push(['duda', 'Función aceptar_oferta', 'No se pudo comprobar']); }

  return out;
}

async function modalDiagnostico(intro) {
  modal(`<div class="grip"></div><h2>Diagnóstico del proyecto</h2>
    ${intro ? `<p class="dim" style="margin:8px 0 0">${intro}</p>` : ''}
    <div id="diag-body" class="card plano" style="margin-top:14px"><div class="wait"><div class="spin"></div><span class="dim">Revisando tu proyecto...</span></div></div>
    <button class="btn primary full" id="dg-x" style="margin-top:14px">Entendido</button>`);
  $('#dg-x').onclick = cerrarModal;
  const res = await diagnostico();
  const cuerpo = $('#diag-body');
  if (!cuerpo) return;
  cuerpo.innerHTML = res.map(([e, t, s]) => `
    <div class="diag">
      <div class="est ${e === 'si' ? 'si' : e === 'no' ? 'no' : 'duda'}">${e === 'si' ? '✓' : e === 'no' ? '!' : '?'}</div>
      <div class="grow"><div class="t">${esc(t)}</div><div class="s">${esc(s)}</div></div>
    </div>`).join('');
}

/* ---------- PIN ---------- */
const leerPin = cual => $$(`[data-pin="${cual}"] input`).map(i => i.value.trim()).join('');
function limpiarPin(cual) { $$(`[data-pin="${cual}"] input`).forEach(i => i.value = ''); }
function armarPines() {
  $$('.pinbox').forEach(box => {
    const ins = [...box.querySelectorAll('input')];
    ins.forEach((inp, i) => {
      inp.addEventListener('input', () => {
        inp.value = inp.value.replace(/\D/g, '').slice(0, 1);
        if (inp.value && ins[i + 1]) ins[i + 1].focus();
      });
      inp.addEventListener('keydown', e => {
        if (e.key === 'Backspace' && !inp.value && ins[i - 1]) ins[i - 1].focus();
        if (e.key === 'Enter' && $('#tab-login') && !$('#tab-login').classList.contains('hidden')) $('#btn-login').click();
      });
    });
  });
}

const pantallaAcceso = () => {
  $('#loading').classList.add('hidden');
  $('#auth').classList.remove('hidden');
  $('#app').classList.add('hidden');
  $('#app').classList.remove('arrancando');
  pintarEstadoCfg();
  pintarDescarga();
  enlaceDeRegistro();
  pintarAccesoTelegram();
  const uc = leerLocal('ultimo_correo', '');
  if (uc && $('#li-correo') && !$('#li-correo').value) $('#li-correo').value = uc;
};

/* Solo en la web: botón para bajar el APK en Android; en iPhone, cómo
   dejar Llevu en la pantalla de inicio (allí no hay APK). */
function pintarDescarga() {
  const el = $('#descarga');
  if (!el) return;
  const ua = navigator.userAgent || '';
  const instalada = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone;
  if (!enApp() && /Android/i.test(ua)) {
    el.innerHTML = `<a class="btn primary full" href="${URL_APK}" style="margin-top:0;text-decoration:none">${IC.descargar('sm')} Descargar la app para Android</a>
      <p class="fine" style="margin:6px 0 0;text-align:center">Con la app te avisamos de tu conductor aunque la tengas cerrada. Si Android lo pregunta, permite instalar apps desde el navegador.</p>`;
  } else if (!enApp() && /iPhone|iPad|iPod/i.test(ua) && !instalada) {
    el.innerHTML = `<div class="aviso" style="margin:0">En iPhone: toca <b>Compartir</b> y luego <b>Agregar a inicio</b> para tener Llevu como una app.</div>`;
  } else { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
}
/* Enlaces para campañas: llevu.github.io/?conductor abre el registro con
   "Conductor" ya marcado; ?registro abre el registro de pasajero. */
function enlaceDeRegistro() {
  const p = new URLSearchParams(location.search);
  if (!p.has('conductor') && !p.has('registro')) return;
  const tab = $('#authtabs [data-tab="registro"]');
  if (tab) tab.click();
  if (p.has('conductor')) { const r = $('#rolsel [data-rol="conductor"]'); if (r) r.click(); }
}

const errorDeBase = e =>
  e && (e.status === 500 || /database error|unexpected_failure|internal/i.test(e.message || ''));

/* Los errores de Supabase llegan con el texto crudo de Postgres
   ("new row violates row-level security policy for table ofertas"), que no
   le dice nada a quien está manejando. Esto los traduce; el detalle técnico
   queda en la consola para quien mantiene la app. */
const RLS = e => e && (e.code === '42501' || e.status === 403 ||
  /row-level security|violates row level|permission denied/i.test(e.message || ''));

function explicarError(e, quePasaba) {
  console.warn('[Llevu] ' + (quePasaba || 'error'), e);
  if (!e) return 'No se pudo completar la acción';
  if (e.code === '23505') return 'Eso ya estaba registrado';
  if (e.code === '23503') return 'Falta un dato relacionado, vuelve a intentarlo';
  if (RLS(e)) return 'La base rechazó la operación por permisos';
  if (e.status === 0 || /fetch|network|failed to fetch/i.test(e.message || ''))
    return 'Sin conexión con el servidor, revisa tu internet';
  return e.message || 'No se pudo completar la acción';
}

/* ---------- Registro ---------- */
async function registrar() {
  const nombre = $('#rg-nombre').value.trim();
  const cedula = $('#rg-cedula').value.trim();
  const celular = $('#rg-celular').value.trim();
  const correo = $('#rg-correo').value.trim().toLowerCase();
  const pin = leerPin('registro');
  const rol = $('#rolsel button.on').dataset.rol;

  if (nombre.split(/\s+/).length < 2) return toast('Escribe nombre y apellido', 'bad');
  const rc = revisarCedula(cedula);
  if (!rc.ok && rc.duro) return toast(rc.motivo, 'bad');
  if (!rc.ok && !await confirmar('Revisa tu cédula', rc.motivo + '. Si estás seguro de que el número es correcto, puedes continuar.', 'Es correcta, continuar')) return;
  if (!celularValido(celular)) return toast('El celular debe tener 10 dígitos y empezar en 09', 'bad');
  if (!correoValido(correo)) return toast('Revisa el correo', 'bad');
  if (pin.length !== 4) return toast('El PIN necesita 4 dígitos', 'bad');
  const bt = $('#rg-tipo button.on');
  const tipoVeh = bt ? bt.dataset.vt : 'carro';
  if (rol === 'conductor' && !normalizarPlaca($('#rg-placa').value.trim(), tipoVeh))
    return toast(AYUDA_PLACA[tipoVeh], 'bad');
  if (!$('#rg-terminos').checked) return toast('Debes aceptar los Términos y Condiciones para crear tu cuenta', 'bad');

  const api = conectar();
  if (!api) return;

  const btn = $('#btn-registro');
  btn.disabled = true; btn.textContent = 'Creando cuenta...';
  try {
    const clave = claveAleatoria();
    const datos = { nombre, cedula, celular, rol };
    let r = await api.sb.auth.signUp({
      email: correo, password: clave,
      options: { data: datos, emailRedirectTo: urlDeRegreso() }
    });

    // Si el servidor falla guardando el usuario, reintenta sin metadatos:
    // un trigger viejo sobre auth.users puede reventar justamente con ellos.
    if (r.error && errorDeBase(r.error)) {
      r = await api.sb.auth.signUp({ email: correo, password: clave });
    }

    if (r.error) return await errorRegistro(r.error, correo);

    if (!r.data.session) {
      modal(`<div class="grip"></div><h2>Confirma tu correo</h2>
        <p class="dim" style="margin:8px 0 16px">Tu cuenta se creó. Abre el mensaje que te llegó a <b>${esc(correo)}</b> para confirmarla. Después toca <b>Olvidé mi PIN</b> para activar tu PIN.</p>
        <p class="fine">Si no te llega en unos minutos, revisa la carpeta de correo no deseado o escríbenos a ${esc(CORREO_SOPORTE)}.</p>
        <button class="btn primary full" id="ok-conf" style="margin-top:14px">Entendido</button>`);
      $('#ok-conf').onclick = cerrarModal;
      return;
    }

    S.user = r.data.user;
    try { await api.cambiarPin(pin); }
    catch (e) { toast('Tu cuenta se creó, pero el PIN no se guardó. Ponlo de nuevo en Perfil → Cambiar mi PIN', 'bad'); }
    await guardarPerfilNuevo({ nombre, cedula, celular, correo, rol, terminos: true });
    if (rol === 'conductor') {
      const veh = {
        tipo: tipoVeh,
        placa: normalizarPlaca($('#rg-placa').value.trim(), tipoVeh),
        marca: $('#rg-marca').value.trim() || null,
        modelo: $('#rg-modelo').value.trim() || null,
        color: $('#rg-color').value.trim() || null,
        anio: +$('#rg-anio').value || null
      };
      try { S.vehiculo = await api.guardarVehiculo(veh); }
      catch (err) { toast('Cuenta creada, pero el vehículo no se guardó: ' + err.message, 'bad'); }
    }
    await cargarPerfil();
    await arrancarApp();
    flujoIdentidad(true);
  } catch (e) {
    await errorRegistro(e, correo);
  } finally {
    btn.disabled = false; btn.textContent = 'Crear cuenta';
  }
}

async function errorRegistro(e, correo) {
  const msg = (e && e.message) || 'Error desconocido';
  if (/already registered|already been registered/i.test(msg)) {
    if (await confirmar('Ese correo ya tiene cuenta', 'Puedes ingresar con tu PIN de 4 dígitos.', 'Ir a ingresar')) {
      $$('#authtabs button').forEach(x => x.classList.toggle('on', x.dataset.tab === 'login'));
      $('#tab-login').classList.remove('hidden');
      $('#tab-registro').classList.add('hidden');
      $('#li-correo').value = correo;
    }
    return;
  }
  if (/password/i.test(msg) && /short|6/i.test(msg)) return toast('Revisa que hayas puesto los 4 dígitos del PIN', 'bad');
  /* El detalle técnico queda en la consola; a la persona se le dice qué
     hacer, no qué parte del servidor falló. */
  console.warn('[Llevu] registro', e);
  if (errorDeBase(e)) return toast(`No pudimos crear tu cuenta en este momento. Intenta en unos minutos o escríbenos a ${CORREO_SOPORTE}`, 'bad');
  toast(explicarError(e, 'registro'), 'bad');
}

/* Crea la fila en perfiles. Nunca bloquea el registro si algo falla. */
async function guardarPerfilNuevo(d) {
  const api = S.api;
  const terminos = d.terminos ? { terminos_aceptados_en: new Date().toISOString(), terminos_version: TERMINOS_VERSION } : {};
  let { error } = await api.sb.from('perfiles').upsert({
    id: S.user.id, nombre: d.nombre, cedula: d.cedula || null,
    celular: d.celular || null, correo: d.correo, rol: d.rol || 'pasajero', ...terminos
  }, { onConflict: 'id' });
  if (error && error.code === '23505') {
    toast('Esa cédula ya está registrada en otra cuenta, tu perfil quedó sin ese dato', 'bad');
    const r2 = await api.sb.from('perfiles').upsert({
      id: S.user.id, nombre: d.nombre, cedula: null,
      celular: d.celular || null, correo: d.correo, rol: d.rol || 'pasajero', ...terminos
    }, { onConflict: 'id' });
    error = r2.error;
  }
  if (error) toast('No se pudo guardar el perfil: ' + error.message, 'bad');
}

/* ---------- Ingreso ---------- */
async function ingresar() {
  const correo = $('#li-correo').value.trim().toLowerCase();
  const pin = leerPin('login');
  if (!correoValido(correo)) return toast('Revisa el correo', 'bad');
  if (pin.length !== 4) return toast('El PIN necesita 4 dígitos', 'bad');
  const espera = esperaLogin();
  if (espera) return toast(`Demasiados intentos. Espera ${espera} segundo${espera === 1 ? '' : 's'} y vuelve a probar`, 'bad');
  const api = conectar();
  if (!api) return;
  const btn = $('#btn-login');
  btn.disabled = true; btn.textContent = 'Ingresando...';
  try {
    /* La base cuenta los PIN equivocados por correo: al 3.º avisa, al 5.º
       bloquea la cuenta 15 min (y el doble en cada bloqueo siguiente). */
    const ip = await pinAcceso({ accion: 'entrar', correo, pin });
    if (ip.estado === 'no') {
      limpiarPin('login');
      if (ip.bloqueado) return avisoBloqueo(ip.espera, ip.por_conexion);
      if (ip.fallos >= 3) return avisoIntentos(ip.restantes);
      anotarFalloLogin();
      return toast('Correo o PIN incorrectos', 'bad');
    }
    if (ip.estado !== 'ok') { limpiarPin('login'); return toast(ip.mensaje || 'No se pudo ingresar, intenta de nuevo', 'bad'); }
    const { data, error } = await api.sb.auth.verifyOtp({ token_hash: ip.token_hash, type: ip.tipo || 'magiclink' });
    if (error) {
      if (/invalid login/i.test(error.message)) {
        anotarFalloLogin();
        const falta = esperaLogin();
        toast(falta
          ? `Correo o PIN incorrectos. Por seguridad espera ${falta} segundos antes del siguiente intento`
          : 'Correo o PIN incorrectos', 'bad');
      }
      else if (/not confirmed/i.test(error.message)) toast('Falta confirmar tu correo. Revisa tu bandeja de entrada', 'bad');
      else if (/rate limit|too many/i.test(error.message)) toast('Demasiados intentos seguidos. Prueba de nuevo en unos minutos', 'bad');
      else if (errorDeBase(error)) toast('El servidor no respondió bien. Intenta de nuevo en unos minutos', 'bad');
      else toast(explicarError(error, 'ingresar'), 'bad');
      limpiarPin('login');
      return;
    }
    limpiarFalloLogin();
    S.user = data.user;
    guardarLocal('ultimo_correo', correo);
    await cargarPerfil();
    arrancarApp();
  } finally {
    btn.disabled = false; btn.textContent = 'Ingresar';
  }
}

const textoEspera = seg => seg >= 3600 ? `${Math.ceil(seg / 3600)} h` : `${Math.max(1, Math.ceil(seg / 60))} min`;
function avisoIntentos(restantes) {
  modal(`<div class="grip"></div><h2>PIN incorrecto</h2>
    <p class="dim" style="margin:8px 0 14px">Llevas varios intentos fallidos. Te ${restantes === 1 ? 'queda <b>1 intento</b>' : `quedan <b>${restantes} intentos</b>`}:
    si vuelves a fallar, <b>tu cuenta se bloqueará</b> por seguridad durante 15 minutos.</p>
    <p class="fine">Si no recuerdas tu PIN, usa <b>Olvidé mi PIN</b> y te mandamos un enlace al correo para crear uno nuevo.</p>
    <button class="btn primary full" id="ai-olv" style="margin-top:14px">Olvidé mi PIN</button>
    <button class="btn ghost full" id="ai-x">Intentar de nuevo</button>`);
  $('#ai-x').onclick = cerrarModal;
  $('#ai-olv').onclick = () => { cerrarModal(); olvidePin(); };
}
function avisoBloqueo(seg, porConexion) {
  modal(`<div class="grip"></div><h2>${porConexion ? 'Demasiados intentos desde esta conexión' : 'Cuenta bloqueada temporalmente'}</h2>
    <p class="dim" style="margin:8px 0 14px">${porConexion
      ? `Desde esta red hubo muchos PIN equivocados. Por seguridad, espera <b>${textoEspera(seg)}</b> o prueba con otra conexión (datos móviles o Wi-Fi).`
      : `Hubo demasiados intentos con un PIN equivocado. Por tu seguridad, esta cuenta no puede ingresar durante <b>${textoEspera(seg)}</b>.`}</p>
    <p class="fine">Si no fuiste tú, cambia tu PIN con <b>Olvidé mi PIN</b> o escríbenos a soporte.</p>
    <button class="btn primary full" id="ab-olv" style="margin-top:14px">Olvidé mi PIN</button>
    <button class="btn ghost full" id="ab-x">Entendido</button>`);
  $('#ab-x').onclick = cerrarModal;
  $('#ab-olv').onclick = () => { cerrarModal(); olvidePin(); };
}

/* Recuperar el PIN: Supabase manda un enlace y al volver la app
   detecta la sesión de recuperación y pide el PIN nuevo. */
async function olvidePin() {
  const correo = $('#li-correo').value.trim().toLowerCase();
  if (!correoValido(correo)) return toast('Escribe primero tu correo aquí arriba', 'bad');
  const api = conectar();
  if (!api) return;
  const btn = $('#btn-olvide');
  btn.disabled = true; btn.textContent = 'Enviando...';
  try {
    await api.recuperarPin(correo);
    modal(`<div class="grip"></div><h2>Revisa tu correo</h2>
      <p class="dim" style="margin:8px 0 16px">Le enviamos un enlace a <b>${esc(correo)}</b>. ${enApp()
        ? 'Ábrelo en este teléfono: se abre la web de Llevu para que pongas tu PIN nuevo. Después vuelve a la app y entra con ese PIN.'
        : 'Ábrelo desde este mismo teléfono y podrás poner un PIN nuevo.'}</p>
      <p class="fine">Si no te llega en unos minutos, revisa la carpeta de correo no deseado o spam.</p>
      <button class="btn primary full" id="ol-x" style="margin-top:14px">Entendido</button>`);
    $('#ol-x').onclick = cerrarModal;
  } catch (e) {
    toast(e.message || 'No se pudo enviar el correo', 'bad');
  } finally {
    btn.disabled = false; btn.textContent = 'Olvidé mi PIN';
  }
}

async function entrarConGoogle() {
  const api = conectar();
  if (!api) return;
  /* Google no deja iniciar sesión dentro de un WebView: en el APK lo hace
     la parte nativa (cuenta del teléfono) y devuelve un idToken que se
     canjea aquí con signInWithIdToken (ver rutaNativo.google). */
  if (enApp()) {
    const b = $('#btn-google'); if (b) b.disabled = true;
    setTimeout(() => { if (b) b.disabled = false; }, 20000);
    return nativo({ tipo: 'google' });
  }
  const { error } = await api.sb.auth.signInWithOAuth({
    provider: 'google', options: { redirectTo: location.href.split('#')[0] }
  });
  if (error) toast(error.message, 'bad');
}

/* Al arrancar lo piden a la vez getSession y onAuthStateChange: una sola
   consulta en vuelo para los dos, no dos tandas a la base. */
let perfilEnVuelo = null;
function cargarPerfil() {
  if (!perfilEnVuelo) perfilEnVuelo = cargarPerfilDeRed().finally(() => { perfilEnVuelo = null; });
  return perfilEnVuelo;
}
async function cargarPerfilDeRed() {
  const api = S.api;
  /* Lo que ya pidió el arranque rápido de <head>, si es de esta cuenta */
  let perfil = null, vehTemprano = null;
  const temprano = window.__perfilTemprano;
  window.__perfilTemprano = null;
  if (temprano && temprano.uid === S.user.id) {
    const r = await temprano.p;
    if (r && r[0] && r[0].id === S.user.id) {
      perfil = r[0];
      if (Array.isArray(r[1])) vehTemprano = { data: r[1] };
    }
  }
  /* Perfil y vehículo a la vez, en un solo viaje a la red. Ojo: una
     consulta de supabase-js no sale hasta que alguien la espera; el
     .then() la dispara ya (antes salían una detrás de otra). */
  const pVeh = vehTemprano ? Promise.resolve(vehTemprano)
    : api.sb.from('vehiculos').select('*').eq('conductor_id', S.user.id).eq('activo', true).limit(1).then(r => r);
  if (!perfil) perfil = (await api.sb.from('perfiles').select('*').eq('id', S.user.id).maybeSingle()).data;
  if (!perfil) {
    const md = S.user.user_metadata || {};
    await guardarPerfilNuevo({
      nombre: md.nombre || md.full_name || 'Usuario',
      cedula: md.cedula || null, celular: md.celular || null,
      /* Quien entra con Google desde el enlace ?conductor queda como conductor */
      correo: S.user.email,
      rol: md.rol || (new URLSearchParams(location.search).has('conductor') ? 'conductor' : 'pasajero')
    });
    const r = await api.sb.from('perfiles').select('*').eq('id', S.user.id).maybeSingle();
    perfil = r.data;
  }
  let deCache = false;
  if (!perfil) {
    const cached = leerLocal('perfil_cache');
    if (cached) {
      try { perfil = JSON.parse(cached); deCache = !!perfil; } catch (_) {}
    }
  }
  if (!perfil) { toast('No se pudo cargar tu perfil', 'bad'); return; }
  /* El respaldo local sirve para arrancar sin red, nada más. No guarda
     cédula ni celular (el localStorage lo lee cualquiera que abra el
     teléfono) y tampoco el permiso de conductor: habilitar a alguien lo
     decide la base, no una copia en el navegador que se puede editar. */
  if (!deCache) guardarLocal('perfil_cache', JSON.stringify({
    id: perfil.id, nombre: perfil.nombre, rol: perfil.rol,
    calificacion: perfil.calificacion, viajes_totales: perfil.viajes_totales
  }));
  perfil.desdeCache = deCache;
  S.perfil = perfil;
  S.esSoporte = !deCache && !!perfil.es_soporte;
  S.modo = perfil.rol === 'conductor' ? 'conductor' : 'pasajero';
  if (deCache) { S.vehiculo = null; return; }
  const v = await pVeh;
  S.vehiculo = (v.data && v.data[0]) || null;
}

function completarPerfil() {
  modal(`<div class="grip"></div>
    <h2>Completa tus datos</h2>
    <p class="dim" style="margin:6px 0 16px">Los conductores necesitan verificar tu identidad antes de recogerte.</p>
    <div class="field"><label>Número de identidad</label><input id="cp-ced" class="input" inputmode="numeric" maxlength="15" value="${esc(S.perfil.cedula || '')}"></div>
    <div class="field"><label>Celular</label><input id="cp-cel" class="input" inputmode="tel" maxlength="10" value="${esc(S.perfil.celular || '')}"></div>
    <button class="btn primary full" id="cp-ok" style="margin-top:8px">Guardar</button>`);
  $('#cp-ok').onclick = async () => {
    const ced = $('#cp-ced').value.trim(), cel = $('#cp-cel').value.trim();
    const rc = revisarCedula(ced);
    if (!rc.ok && rc.duro) return toast(rc.motivo, 'bad');
    if (!rc.ok && !await confirmar('Revisa tu cédula', rc.motivo + '. Si estás seguro de que el número es correcto, puedes continuar.', 'Es correcta, continuar')) return;
    if (!celularValido(cel)) return toast('Celular inválido', 'bad');
    try {
      await S.api.guardarPerfil({ cedula: ced, celular: cel });
      cerrarModal(); toast('Datos guardados'); pintarTop(); render();
    } catch (e) {
      toast(e.code === '23505' ? 'Esa cédula ya está registrada en otra cuenta' : e.message, 'bad');
    }
  };
}

/* ============================================================
   8. Estructura de la app
   ============================================================ */
async function arrancarApp() {
  /* El arranque puede llegar dos veces (getSession y onAuthStateChange):
     la segunda no hace nada, si no se duplicaban suscripciones y avisos. */
  if (!S.user || S.arrancadoPara === S.user.id) return;
  S.arrancadoPara = S.user.id;
  $('#loading').classList.add('hidden');
  $('#auth').classList.add('hidden');
  $('#app').classList.remove('hidden', 'arrancando');
  if (!mapa.m) mapa.init();
  else {
    /* Si el arranque rápido adivinó mal el rol, cambian las teselas */
    if (mapa.modoCapa && mapa.modoCapa !== S.modo) mapa.pintarTeselas();
    setTimeout(() => mapa.m.invalidateSize(), 200);
  }
  mapa.modoCapa = S.modo;
  ubicarme();
  pintarTop();
  S.paso = S.modo === 'conductor' ? 'solicitudes' : 'form';
  if (S.modo !== 'conductor') S.tipo = 'viaje';
  const pendiente = restaurarBorrador();
  setVista('inicio');
  /* En segundo plano: atajos guardados, destinos recientes y soporte.
     Cada uno repinta solo si el usuario sigue en la pantalla que los usa. */
  const repintar = () => { if (S.vista === 'inicio' && S.paso === 'form' && !S.solicitud) render(); };
  cargarLugares().then(repintar);
  cargarRecientes().then(repintar);
  /* Lo que no hace falta para ver el mapa y pedir se deja para cuando el
     teléfono se desocupe (máx. 2 s): la red y el procesador van primero a
     las teselas, al perfil y a los servicios en curso. */
  const uid = S.user.id;
  const luego = f => ('requestIdleCallback' in window) ? requestIdleCallback(f, { timeout: 2000 }) : setTimeout(f, 800);
  luego(() => {
    if (S.arrancadoPara !== uid) return;
    escucharSoporte();
    if (esDespachador()) S.api.ajustes().then(a => { S.ajustes = a; if (S.modo === 'conductor') render(); }).catch(() => {});
    vincularTelegram();
    registrarSW();
  });
  pedirAvisos();
  vigilarPlazos();
  vigilarBusquedas();
  await restaurarServicios();
  if (pendiente) reabrirBusqueda(pendiente);
  informarNativo();
  luego(() => {
    if (S.arrancadoPara !== uid) return;
    iniciarLatido();
    revisarActualizacion();
    revisarAnuncios();
    escucharAnuncios();
  });
  if (S.perfil && !S.perfil.desdeCache && S.perfil.terminos_version !== TERMINOS_VERSION) {
    if (await modalTerminos(true)) {
      try { await S.api.aceptarTerminos(); toast('Gracias, términos aceptados'); }
      catch (e) { toast(explicarError(e, 'aceptarTerminos'), 'bad'); }
    } else {
      toast('Para usar Llevu necesitas aceptar los términos', 'bad');
      return cerrarSesion();
    }
  }
  if (S.perfil && !S.perfil.desdeCache && (!S.perfil.cedula || !S.perfil.celular)) completarPerfil();
}

/* Lo que hacía falta: al cargar la página o reabrir la app se pregunta a
   la base qué servicios siguen activos y se vuelve a ellos, en vez de
   arrancar siempre en el formulario vacío como si no hubiera nada. */
async function restaurarServicios() {
  if (!S.api || !S.user) return;
  try { S.activos = await S.api.misActivos(S.modo); } catch (e) { S.activos = []; }
  S.solicitud = null;
  if (S.modo === 'conductor') {
    S.paso = 'solicitudes';
    try {
      if (await S.api.estabaEnLinea() && estadoConductor().ok) {
        S.enLinea = true; pintarTop(); escucharCercanas(); mantenerPantalla(true);
      }
    } catch (e) {}
  } else if (S.activos.length === 1) {
    enfocar(S.activos[0], true);
  } else if (S.activos.length) {
    S.paso = 'pedidos';
  }
  escucharMisServicios();
  sincronizarSeguimiento();
  mapa.firma = null;
  render();
  if (S.modo === 'pasajero') revisarBusquedaAnterior();
  if (S.activos.length) {
    const n = S.activos.length;
    toast(S.modo === 'conductor'
      ? `Tienes ${n} servicio${n > 1 ? 's' : ''} en curso`
      : `Tienes ${n} pedido${n > 1 ? 's' : ''} en curso`);
  }
}

/* ---------- el monitor de mis servicios ----------
   Una sola suscripción, siempre viva mientras hay sesión, compara la lista
   nueva con la anterior y de ahí salen los sonidos y avisos: conductor
   asignado, en camino, entregado, cancelado. */
function escucharMisServicios() {
  unsub(S.subActivos);
  let primera = true;
  const modo = S.modo;
  S.subActivos = S.api.onMisServicios(modo, async lista => {
    if (modo !== S.modo) return;
    const antes = new Map(S.activos.map(s => [s.id, s]));
    const ahora = new Map(lista.map(s => [s.id, s]));
    const firmaAntes = S.activos.map(s => s.id + s.estado).join();
    S.activos = lista;
    if (!primera) {
      lista.forEach(s => {
        const a = antes.get(s.id);
        if (!a) alAparecer(s);
        else if (a.estado !== s.estado) alCambiar(a, s);
      });
      for (const [id, a] of antes) if (!ahora.has(id)) await alSalir(a);
    }
    primera = false;
    if (S.solicitud) {
      const f = ahora.get(S.solicitud.id);
      if (f) S.solicitud = { ...S.solicitud, ...f };
    }
    sincronizarSeguimiento();
    if (firmaAntes !== S.activos.map(s => s.id + s.estado).join() && S.vista === 'inicio') render();
  });
}
const nombreCorto = n => (n || '').split(' ')[0] || '';
/* El trasteo se guarda como tipo 'paquete' (con vehículo camioneta o
   camión), así que todo texto que diga "envío" tiene que preguntar antes. */
const queEs = s => esTrasteo(s) ? 'trasteo' : s.tipo === 'paquete' ? 'envío' : 'viaje';
const QueEs = s => { const q = queEs(s); return q[0].toUpperCase() + q.slice(1); };
const propio = (s, estado) => S.propios.has(s.id + ':' + estado);

function alAparecer(s) {
  if (S.modo === 'conductor') {
    if (S.ofertaEnviada && S.ofertaEnviada.solicitud_id === s.id) S.ofertaEnviada = null;
    S.cercanas = S.cercanas.filter(x => x.id !== s.id);
    avisar('¡Servicio asignado!', `${nombreCorto(s.pasajero_nombre) || 'Un pasajero'} te asignó su ${queEs(s)} · ${money(s.precio_final || s.precio_ofrecido)}`, 'aceptado', `asignado:${s.id}`);
  }
}
function alCambiar(a, s) {
  if (propio(s, s.estado)) return;
  if (S.modo === 'pasajero') {
    if (a.estado === 'buscando' && EN_CURSO.includes(s.estado)) {
      avisar('¡Conductor asignado!', `${nombreCorto(s.conductor_nombre) || 'Un conductor'} tomó tu ${queEs(s)}${s.placa ? ' · ' + s.placa : ''}`, 'aceptado', `estado:${s.id}:aceptado`);
    } else if (s.estado === 'en_camino') {
      avisar('Tu conductor va en camino', esTrasteo(s) ? 'Va al punto de carga' : s.tipo === 'paquete' ? 'Va a recoger tu paquete' : 'Prepárate para salir', 'aceptado', `estado:${s.id}:en_camino`);
    } else if (s.estado === 'a_bordo') {
      avisar(esTrasteo(s) ? 'Carga a bordo' : s.tipo === 'paquete' ? 'Paquete recogido' : 'Viaje en curso',
        esTrasteo(s) ? 'Va rumbo al destino del trasteo' : s.tipo === 'paquete' ? `Va rumbo a ${s.destinatario || 'la entrega'}` : 'Rumbo a tu destino', 'mensaje', `estado:${s.id}:a_bordo`);
    }
  }
}
async function alSalir(a) {
  let fin = null;
  try { fin = await S.api.unaSolicitud(a.id); } catch (e) {}
  fin = { ...a, ...(fin || {}) };
  if (S.solicitud && S.solicitud.id === a.id) resetViaje();
  if (fin.estado === 'finalizado') {
    if (!propio(fin, 'finalizado')) {
      avisar(esTrasteo(fin) ? 'Trasteo terminado' : fin.tipo === 'paquete' ? 'Envío entregado' : 'Viaje finalizado',
        esTrasteo(fin) ? 'Tus cosas llegaron a su destino' : fin.tipo === 'paquete' ? `Tu paquete llegó a ${fin.destinatario || 'su destino'}` : 'Gracias por viajar con Llevu', 'mensaje', `estado:${fin.id}:finalizado`);
    }
    if (S.modo === 'pasajero' || fin.tipo === 'viaje') S.porCalificar.push(fin);
  } else if (fin.estado === 'cancelado' && S.modo === 'pasajero' && fin.motivo_cancelacion === MOTIVO_SIN_CONDUCTOR) {
    if (!propio(fin, 'cancelado')) sinConductor(fin);
  } else if (fin.estado === 'cancelado' && !propio(fin, 'cancelado')) {
    avisar(`${QueEs(fin)} cancelado`,
      fin.motivo_cancelacion || 'La otra parte canceló el servicio', 'mensaje', `estado:${fin.id}:cancelado`);
  }
}

/* Qué hay que seguir en vivo según los servicios activos: posición de los
   conductores (pasajero), del pasajero de un viaje (conductor), chats y GPS
   propio. Se llama cada vez que cambia la lista. */
function sincronizarSeguimiento() {
  const act = S.activos;
  /* chats: uno por servicio activo */
  const ids = new Set(act.filter(s => EN_CURSO.includes(s.estado)).map(s => s.id));
  Object.keys(S.subMsgs).forEach(id => { if (!ids.has(id)) { unsub(S.subMsgs[id]); delete S.subMsgs[id]; } });
  ids.forEach(id => {
    if (!S.subMsgs[id]) S.subMsgs[id] = S.api.onMensajes(id, m => alRecibirMensajes(id, m));
  });

  if (S.modo === 'pasajero') {
    const conds = [...new Set(act.filter(s => s.conductor_id && EN_CURSO.includes(s.estado)).map(s => s.conductor_id))];
    Object.keys(S.subPosCond).forEach(cid => {
      if (!conds.includes(cid)) { unsub(S.subPosCond[cid]); delete S.subPosCond[cid]; delete S.posCond[cid]; }
    });
    mapa.limpiarCoches(conds);
    conds.forEach(cid => {
      if (S.subPosCond[cid]) return;
      const s = act.find(x => x.conductor_id === cid);
      S.subPosCond[cid] = S.api.onPosConductor(cid, p => {
        S.posCond[cid] = p;
        mapa.coche(cid, p, `${nombreCorto(s && s.conductor_nombre)} ${s && s.placa ? '· ' + s.placa : ''}`, s && s.vehiculo_tipo);
        if (S.solicitud && S.solicitud.conductor_id === cid) S.posConductor = p;
        pintarEta();
      });
    });
    unsub(S.subPosPax); S.subPosPax = null;
  } else {
    /* El conductor ve al pasajero solo en viajes, nunca en envíos. */
    const v = act.find(s => s.tipo === 'viaje' && ['aceptado', 'en_camino'].includes(s.estado));
    if (!v) { unsub(S.subPosPax); S.subPosPax = null; S.posPasajero = null; mapa.limpiarPasajero(); }
    else if (!S.subPosPax || S.paxSeguido !== v.pasajero_id) {
      unsub(S.subPosPax);
      S.paxSeguido = v.pasajero_id;
      S.subPosPax = S.api.onPosPasajero(v.pasajero_id, p => { S.posPasajero = p; mapa.pasajero(p); });
    }
  }
  const gps = S.modo === 'conductor' ? (S.enLinea || act.length > 0) : act.some(s => s.tipo === 'viaje' && EN_CURSO.includes(s.estado));
  seguirMiGps(gps || (S.modo === 'pasajero' && act.length > 0));
}

/* Plazo para entregar un envío, contado desde que el conductor lo acepta:
     urgente → lo que tarda en llegar a recoger + el recorrido (+5 min para
               la entrega en mano). No es una franja fija: es "ya".
     2 h / 5 h → esa franja completa.
   La base calcula lo mismo en solicitudes_detalle.entrega_limite; esto es
   el respaldo si el dato aún no llegó. */
const MIN_URGENCIA = { '1h': 60, '2h': 120, '5h': 300 };
function limiteEntrega(s) {
  /* Un trasteo no tiene plazo: cargar y descargar toma lo que toma. */
  if (s.tipo !== 'paquete' || esTrasteo(s) || !s.aceptado_en) return null;
  if (s.entrega_limite) return new Date(s.entrega_limite).getTime();
  const u = s.urgencia || 'urgente';
  const min = u === 'urgente'
    ? (+s.eta_recogida_min || 10) + (+s.duracion_min || 15) + 5
    : (MIN_URGENCIA[u] || 60);
  return new Date(s.aceptado_en).getTime() + min * 60000;
}
function textoPlazoUrgencia(u) {
  if ((u || 'urgente') === 'urgente') return 'Llegar a recoger + el recorrido';
  return `${(MIN_URGENCIA[u] || 60) / 60} h desde que lo acepten`;
}
function plazoDe(s) {
  if (s.estado === 'finalizado') return null;
  const lim = limiteEntrega(s);
  return lim == null ? null : Math.floor((lim - Date.now()) / 60000);
}
const dos = n => String(n).padStart(2, '0');
/* Cronómetro: "1 h 57 min 08 s" o "12 min 40 s" */
function crono(ms) {
  const t = Math.abs(ms);
  const h = Math.floor(t / 3600000), m = Math.floor(t % 3600000 / 60000), sg = Math.floor(t % 60000 / 1000);
  return h ? `${h} h ${dos(m)} min ${dos(sg)} s` : `${m} min ${dos(sg)} s`;
}
function estadoCrono(s) {
  const lim = limiteEntrega(s);
  if (lim == null || s.estado === 'finalizado') return null;
  const ms = lim - Date.now();
  return {
    cls: ms < 0 ? 'tarde' : ms <= 15 * 60000 ? 'poco' : '',
    txt: ms < 0 ? 'Atrasado ' : ((s.urgencia || 'urgente') === 'urgente' ? 'Entrega urgente en ' : 'Entregar en '),
    val: crono(ms)
  };
}
function chipPlazo(s) {
  const e = estadoCrono(s);
  if (!e) return '';
  return `<span class="plazo ${e.cls}" data-plazo="${s.id}">${IC.reloj('sm')}<span class="pl-t">${e.txt}</span><b class="crono">${e.val}</b></span>`;
}
/* Los cronómetros en pantalla avanzan cada segundo sin repintar el panel */
setInterval(() => {
  if (document.visibilityState !== 'visible') return;
  $$('[data-plazo]').forEach(el => {
    const s = (S.activos || []).find(x => x.id === el.dataset.plazo);
    const e = s && estadoCrono(s);
    if (!e) return;
    el.className = 'plazo ' + e.cls;
    const t = el.querySelector('.pl-t'), c = el.querySelector('.crono');
    if (t) t.textContent = e.txt;
    if (c) c.textContent = e.val;
  });
}, 1000);
function vigilarPlazos() {
  clearInterval(vigilarPlazos.t);
  vigilarPlazos.t = setInterval(() => {
    S.activos.forEach(s => {
      const m = plazoDe(s);
      if (m == null) return;
      if (S.modo !== 'conductor') return;
      const ya = S.avisosPlazo[s.id] || '';
      if (m <= 0 && !ya.includes('tarde')) {
        S.avisosPlazo[s.id] = ya + 'tarde';
        avisar('Envío atrasado', `Se venció el plazo para entregar a ${s.destinatario || 'su destino'}. Entrégalo cuanto antes`, 'nueva', `plazotarde:${s.id}`);
      } else if (m <= ((s.urgencia || 'urgente') === 'urgente' ? 5 : 15) && m > 0 && !ya.includes('15')) {
        S.avisosPlazo[s.id] = ya + '15';
        avisar('Te quedan ' + m + ' minutos', `Entrega el envío a ${s.destinatario || 'su destino'} antes de que se venza el plazo`, 'nueva', `plazo15:${s.id}`);
      }
    });
  }, 20000);
}

function ubicarme() {
  mapa.yo(S.pos);
  const marcarOrigen = () => {
    S.origen = { ...S.pos, texto: 'Mi ubicación actual' };
    if (S.destino) { S.km = kmTramos(puntosPedido()); S.dur = minRuta(S.km); }
    mapa.firma = null;   // que el sync vuelva a dibujar con el punto nuevo
  };
  if (S.modo === 'pasajero' && !S.origen && !S.solicitud) marcarOrigen();
  if (!navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition(p => {
    /* Si el GPS cae fuera de Ecuador (VPN, escritorio, emulador) se
       ignora y la app sigue centrada en Quito. */
    if (!EN_ECUADOR(p.coords.latitude, p.coords.longitude)) return;
    S.pos = { lat: p.coords.latitude, lng: p.coords.longitude };
    mapa.yo(S.pos);
    /* El GPS puede contestar varios segundos después, cuando el usuario
       ya eligió a dónde va. En ese caso se actualiza el punto pero no se
       toca el encuadre: antes el mapa saltaba de vuelta al punto azul y
       la ruta desaparecía de la pantalla. */
    const armando = S.origen && S.destino;
    const enInicio = S.vista === 'inicio' && !S.eligiendo;
    if (!S.solicitud && S.modo === 'pasajero' && (!S.origen || S.origen.texto === 'Mi ubicación actual')) {
      marcarOrigen();
      /* En el formulario, render() ya centra la recogida (zoom 16): centrar
         también aquí con zoom 15 bajaba las teselas dos veces */
      if (!armando && enInicio && S.paso !== 'form') mapa.m.setView([S.pos.lat, S.pos.lng], 15);
      if (enInicio) render();
    } else if (!S.solicitud && !armando && enInicio) {
      mapa.m.setView([S.pos.lat, S.pos.lng], 15);
    }
  }, () => {}, { timeout: 7000, maximumAge: 60000 });
}

/* El conductor solo puede trabajar si un administrador lo habilitó
   y aprobó su vehículo desde el dashboard de Supabase. */
function estadoConductor() {
  if (!S.perfil) return { ok: false, motivo: 'Cargando tu perfil...' };
  if (S.perfil.desdeCache)
    return { ok: false, motivo: 'Estamos usando una copia guardada de tu perfil porque no hubo conexión. Vuelve a entrar con internet para trabajar.' };
  /* El rostro va primero: es lo único que depende del conductor, lo demás
     lo revisa el administrador. */
  if (!rostroRegistrado())
    return { ok: false, motivo: 'Registra la foto de tu rostro para empezar a trabajar.', identidad: true };
  if (!S.perfil.conductor_habilitado)
    return { ok: false, motivo: 'Tu cuenta de conductor está en revisión. Un administrador debe habilitarla desde el panel.' };
  if (!S.vehiculo)
    return { ok: false, motivo: 'Registra tu vehículo para poder recibir solicitudes.', sinVehiculo: true };
  if (!S.vehiculo.aprobado)
    return { ok: false, motivo: 'Tu vehículo está en revisión. Un administrador debe aprobarlo desde el panel.' };
  if (!cuentaActiva())
    return { ok: false, motivo: 'Tu cuenta está en revisión. Un administrador debe activarla.', revision: true };
  if (!verificadoHoy())
    return { ok: false, motivo: 'Verifica tu identidad de hoy para empezar a trabajar.', verificar: true };
  return { ok: true };
}
const cuentaActiva = () => !!(S.perfil && S.perfil.cuenta_activa);
const rostroRegistrado = () => !!(S.perfil && S.perfil.rostro_registrado);
/* Con qué trabaja el conductor. La moto solo lleva envíos pedidos en moto;
   el carro, viajes y envíos en carro. La base aplica la misma regla
   (validar_oferta), esto solo evita mostrarle lo que no puede tomar. */
const miVehiculo = () => (S.vehiculo && ['moto', 'camioneta', 'camion'].includes(S.vehiculo.tipo)) ? S.vehiculo.tipo : 'carro';
/* El despachador ve y puede tomar todo: cualquier distancia y vehículo.
   Con el ajuste "para todos" apagado, es el único que recibe solicitudes
   (la base lo aplica en sol_ver / solicitud_tomable, migracion_v7.sql). */
const DESPACHADOR = 'ingeniero.andres.santana@gmail.com';
const esDespachador = () => !!(S.user && (S.user.email || '').toLowerCase() === DESPACHADOR);
const puedoLlevar = s => {
  if (esDespachador()) return true;
  const mv = miVehiculo();
  if (mv === 'moto') return s.tipo === 'paquete' && s.vehiculo === 'moto';
  if (TRASTEO[mv]) return s.vehiculo === mv;
  return !s.vehiculo || s.vehiculo === 'carro';
};
const diaQuito = d => fechaQuito(new Date(d)).toDateString();
const verificadoHoy = () => !!(S.perfil && S.perfil.verificado_en && diaQuito(S.perfil.verificado_en) === diaQuito(Date.now()));

/* Tarjeta que reemplaza al formulario mientras la cuenta no esté lista. */
function tarjetaCandado() {
  if (!S.perfil || S.perfil.desdeCache) return '';
  if (!rostroRegistrado()) return precargarRostro(), `
    <div class="candado">
      <h3>Registra tu rostro</h3>
      <p>Para pedir o realizar servicios necesitamos una foto de tu rostro. ${S.modo === 'conductor'
        ? 'Con ella te verificamos cada día.' : 'Solo se toma una vez.'} Es para la seguridad de todos.</p>
      <button class="btn primary full" data-candado="identidad">${IC.escudo('sm')} Tomar mi foto</button>
    </div>`;
  if (!cuentaActiva()) return `
    <div class="candado">
      <h3>Tu cuenta está en revisión</h3>
      <p>Ya tenemos la foto de tu rostro. Un administrador revisa tus datos y activa tu cuenta; te avisaremos por correo o WhatsApp.</p>
      <button class="btn full" data-candado="revisar">Ya me activaron, revisar</button>
    </div>`;
  /* Desde la v8 solo los conductores se verifican cada día (solicitud_nueva) */
  if (S.modo === 'conductor' && !verificadoHoy()) return precargarRostro(), `
    <div class="candado">
      <h3>Verifica tu identidad de hoy</h3>
      <p>Una vez al día te pedimos una foto sonriendo, que se compara con la de tu registro. Toma unos segundos.</p>
      <button class="btn primary full" data-candado="verificar">${IC.escudo('sm')} Verificarme ahora</button>
    </div>`;
  return '';
}
function armarCandado() {
  $$('#sheetbody [data-candado]').forEach(b => b.onclick = async () => {
    const que = b.dataset.candado;
    if (que === 'identidad') return flujoIdentidad(false);
    if (que === 'verificar') return flujoVerificacion();
    b.disabled = true;
    try { await cargarPerfil(); } catch (e) {}
    if (!cuentaActiva()) toast('Tu cuenta sigue en revisión. Te avisaremos cuando esté activa');
    pintarTop(); render();
  });
}

/* Centra el mapa: el conductor en su GPS, el pasajero en su punto de recogida */
function centrarEnMi() {
  /* Con una ruta armada encuadra todo el recorrido, que es lo que se quiere
     ver; sin ruta, centra en la posición propia. */
  mapa.aMano = false;
  if (mapa.linea || (mapa.capasDidi && mapa.capasDidi.length)) {
    mapa.reencuadrarPuntos();
    if (navigator.geolocation) navigator.geolocation.getCurrentPosition(p => {
      if (!EN_ECUADOR(p.coords.latitude, p.coords.longitude)) return;
      S.pos = { lat: p.coords.latitude, lng: p.coords.longitude };
      mapa.yo(S.pos);
    }, () => {}, { timeout: 6000 });
    return;
  }
  const ref = (S.modo === 'pasajero' && S.origen) ? S.origen : S.pos;
  mapa.m.setView([ref.lat, ref.lng], 16, { animate: true });
  if (!navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition(p => {
    S.pos = { lat: p.coords.latitude, lng: p.coords.longitude };
    mapa.yo(S.pos);
    if (S.modo === 'conductor' || !S.origen) mapa.m.setView([S.pos.lat, S.pos.lng], 16, { animate: true });
  }, () => {}, { timeout: 6000 });
}

function pintarTop() {
  $('#avatar').textContent = iniciales(S.perfil && S.perfil.nombre);
  const esConductor = S.modo === 'conductor';
  const b = $('#btn-linea');
  b.classList.toggle('hidden', !esConductor);
  b.classList.toggle('live', S.enLinea);
  $('#linea-txt').textContent = S.enLinea ? 'En línea' : 'Fuera de línea';
  /* Trabajando, el botón de la esquina sirve para desconectarse: es lo
     que un conductor necesita a la mano, no su foto de perfil (que
     sigue en la pestaña Perfil). */
  const p = $('#btn-power');
  p.classList.toggle('hidden', !esConductor);
  p.classList.toggle('on', S.enLinea);
  p.innerHTML = IC.poder('sm');
  p.title = S.enLinea ? 'Desconectarme' : 'Conectarme';
  p.setAttribute('aria-label', p.title);
  $('#avatar').classList.toggle('hidden', esConductor);
  const mi = $('#menu-inicio');
  if (mi) mi.textContent = esConductor ? 'Trabajar' : 'Pedir viaje';
}

function setVista(v) {
  S.vista = v;
  $$('#nav button, #menu-top button').forEach(b => b.classList.toggle('on', b.dataset.vista === v));
  render();
}
function armarMenuTop() {
  const brand = $('#brand-menu');
  const menu = $('#menu-top');
  if (!brand || !menu) return;
  const abrir = v => {
    menu.classList.toggle('hidden', !v);
    brand.classList.toggle('abierto', v);
    brand.setAttribute('aria-expanded', String(v));
  };
  const caret = brand.querySelector('.caret');
  if (caret && leerLocal('menu_visto', '0') !== '1') caret.classList.add('invita');
  brand.addEventListener('click', () => {
    abrir(menu.classList.contains('hidden'));
    if (caret) caret.classList.remove('invita');
    guardarLocal('menu_visto', '1');
  });
  brand.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir(menu.classList.contains('hidden')); } });
  document.addEventListener('click', e => {
    if (menu.classList.contains('hidden')) return;
    if (!menu.contains(e.target) && !brand.contains(e.target)) abrir(false);
  });
  $$('#menu-top button[data-vista]').forEach(b => b.onclick = () => { setVista(b.dataset.vista); abrir(false); });
}

async function setModo(m) {
  if (S.modo === m) return;
  if (S.activos.length && !await confirmar('Tienes servicios en curso',
      `Si cambias a modo ${m} dejarás de ver en pantalla los servicios que tienes como ${S.modo}. Siguen activos y vuelven al regresar.`, 'Cambiar igual')) return;
  if (S.modo === 'conductor' && S.enLinea) { S.enLinea = false; try { await S.api.setEnLinea(false, S.pos); } catch (e) {} }
  detenerTodo();
  S.modo = m;
  S.solicitud = null; S.ofertas = []; S.ofertaEnviada = null; S.siguiente = null; S.cercanas = [];
  S.paso = m === 'conductor' ? 'solicitudes' : 'form';
  mapa.limpiar();
  try { await S.api.guardarPerfil({ rol: m }); } catch (e) { toast('No se pudo cambiar el rol: ' + e.message, 'bad'); }
  if (m === 'pasajero') ubicarme();
  mapa.pintarTeselas();
  pintarTop(); setVista('inicio');
  await restaurarServicios();
  informarNativo();
  latido();
}

async function alternarLinea() {
  if (!S.enLinea) {
    const e = estadoConductor();
    if (!e.ok) {
      toast(e.motivo, 'bad');
      if (e.sinVehiculo) modalVehiculo();
      if (e.identidad) flujoIdentidad(false);
      if (e.verificar) flujoVerificacion();
      return;
    }
  }
  S.enLinea = !S.enLinea;
  pintarTop();
  try { await S.api.setEnLinea(S.enLinea, S.pos); } catch (e) {}
  informarNativo();
  mantenerPantalla(S.enLinea);
  latido();
  if (S.enLinea) { escucharCercanas(); toast('Estás en línea, te llegarán solicitudes'); }
  else { detenerCercanas(); S.cercanas = []; toast('Fuera de línea'); }
  sincronizarSeguimiento();
  mapa.firma = null;
  render();
}

/* Espejo de conductor_puede_tomar() en la base: solo se muestran las
   solicitudes para las que el conductor todavía tiene cupo. */
function cupoPara(s) {
  const act = S.activos.filter(x => EN_CURSO.includes(x.estado));
  if (s.tipo === 'viaje') return !act.some(x => x.tipo === 'viaje');
  const u = s.urgencia || 'urgente';
  if (u === 'urgente') return !act.some(x => x.tipo === 'paquete' && (x.urgencia || 'urgente') === 'urgente');
  if (u === '2h' || u === '1h') return act.filter(x => x.tipo === 'paquete' && ['1h', '2h'].includes(x.urgencia)).length < MAX_ENVIOS_2H;
  return true;
}
function textoCupo() {
  const act = S.activos;
  const v = act.filter(x => x.tipo === 'viaje').length;
  const u = act.filter(x => x.tipo === 'paquete' && (x.urgencia || 'urgente') === 'urgente').length;
  const d = act.filter(x => x.tipo === 'paquete' && ['1h', '2h'].includes(x.urgencia)).length;
  const c = act.filter(x => x.tipo === 'paquete' && x.urgencia === '5h').length;
  if (TRASTEO[miVehiculo()]) return `<div class="cupo"><span class="chipdato">${IC[miVehiculo()]('sm')}Trasteos ${u}/1</span></div>`;
  return `<div class="cupo">${miVehiculo() === 'moto' ? '' : `<span class="chipdato">${IC.carro('sm')}Viajes ${v}/1</span>`}
    <span class="chipdato">${IC.rayo('sm')}Urgentes ${u}/1</span>
    <span class="chipdato">${IC.reloj('sm')}2 h ${d}/${MAX_ENVIOS_2H}</span>
    <span class="chipdato">${IC.agenda('sm')}5 h ${c}/∞</span></div>`;
}

function escucharCercanas() {
  detenerCercanas();
  let primera = true;
  S.subCercanas = S.api.cercanas(lista => {
    const mias = new Set(S.activos.map(s => s.id));
    S.todasCercanas = lista.filter(s => s.pasajero_id !== S.user.id && !mias.has(s.id));
    S.cercanas = S.todasCercanas.filter(s => esDespachador() || cupoPara(s));
    /* Avisa solo de lo que no se había mostrado antes: el conductor
       casi nunca tiene la app abierta esperando a que algo aparezca. */
    const nuevas = S.cercanas.filter(s => !S.idsVistos.has(s.id));
    nuevas.forEach(s => S.idsVistos.add(s.id));
    if (!primera && nuevas.length) {
      const s = nuevas[0];
      const km = kmRuta(S.pos, { lat: s.origen_lat, lng: s.origen_lng });
      avisar(`Nuevo ${queEs(s)} por ${money(s.precio_ofrecido)}`,
        `A ${km} km de ti · ${s.origen_texto || ''}`, 'nueva', `nueva:${s.id}`);
    }
    primera = false;
    if (S.vista === 'inicio' && S.modo === 'conductor') render();
  });
}

/* ============================================================
   9. Render
   ============================================================ */
/* ------------------------------------------------------------------
   El mapa, siempre mostrando lo que toca
   Antes el mapa solo se dibujaba en el momento de elegir un punto. Si
   el GPS contestaba tarde, si se pasaba de paso o si el usuario movia
   el mapa con el dedo, la recogida y el destino se quedaban fuera de
   pantalla: se veia el mapa en blanco con un solo punto azul. Ahora
   cada repintado deja el mapa como corresponde al paso actual.

   La "firma" es el resumen de lo que el mapa deberia estar mostrando.
   Mientras no cambie no se redibuja ni se reencuadra, asi el usuario
   puede mover el mapa a mano sin que la app se lo devuelva a su sitio.
   ------------------------------------------------------------------ */
function firmaMapa() {
  const p = x => x ? (+x.lat).toFixed(5) + ',' + (+x.lng).toFixed(5) : '-';
  const act = S.activos.map(s => s.id + s.estado).join(',');
  if (S.modo === 'conductor') {
    const c = S.enLinea ? S.cercanas[S.cercanaIdx] : null;
    return ['cond', S.enLinea ? 'on' : 'off', act, c ? c.id : 'vacio'].join('|');
  }
  const s = S.solicitud;
  if (s && ACTIVOS.includes(s.estado)) return ['pas', 'sv', s.id, s.estado].join('|');
  if (S.paso === 'pedidos') return ['pas', 'lista', act].join('|');
  /* En el formulario el mapa se acerca al último punto elegido; al tocar
     Continuar cambia la firma y se muestra el recorrido completo. */
  const enForm = S.paso === 'form';
  return ['pas', 'pide', enForm ? 'punto:' + p(S.ultimoPunto) : 'ruta', p(S.origen), S.paradas.map(p).join(';'), p(S.destino)].join('|');
}

async function sincronizarMapa() {
  if (!mapa.m || S.eligiendo || S.vista !== 'inicio') return;
  const firma = firmaMapa();
  if (firma === mapa.firma) return;
  mapa.firma = firma;
  mapa.aMano = false;          // paso nuevo: el encuadre vuelve a ser de la app
  const vigente = () => mapa.firma === firma;

  const s = S.solicitud;

  /* 1. Conductor con servicios en curso: todas sus paradas en orden, y la
        solicitud que esté mirando para sumar, en naranja. */
  if (S.modo === 'conductor' && S.activos.length) {
    mapa.borrarRuta(); mapa.quitarPunto('a'); mapa.quitarPunto('b');
    return mapa.dibujarRutaConductor(planificarParadas(), S.enLinea ? S.cercanas[S.cercanaIdx] : null);
  }

  /* 2. Pasajero con un pedido abierto: recogida, destino y el carro. */
  if (s && ACTIVOS.includes(s.estado) && S.modo === 'pasajero') {
    const A = { lat: +s.origen_lat, lng: +s.origen_lng };
    const B = { lat: +s.destino_lat, lng: +s.destino_lng };
    const intermedias = paradasDe(s);
    mapa.limpiarDidi();
    const km = +s.distancia_km || kmTramos(puntosDe(s));
    mapa.etiquetarViaje(A, B, null, { km, min: +s.duracion_min || minRuta(km) });
    mapa.marcarParadas(intermedias);
    const pc = S.posCond[s.conductor_id];
    mapa.encuadrar([A, ...intermedias, B, pc]);
    await mapa.rutaVarias(puntosDe(s));
    if (vigente()) mapa.encuadrarRuta([pc]);
    return;
  }

  /* 3. Pasajero viendo la lista de sus pedidos. */
  if (S.modo === 'pasajero' && S.paso === 'pedidos') { mapa.quitarParadas(); return mapa.dibujarPedidos(S.activos); }

  /* 4. Conductor revisando las solicitudes de la zona. */
  if (S.modo === 'conductor') {
    const c = S.enLinea ? S.cercanas[S.cercanaIdx] : null;
    if (!c) {
      mapa.limpiarDidi(); mapa.borrarRuta();
      mapa.quitarPunto('a'); mapa.quitarPunto('b');
      mapa.m.setView([S.pos.lat, S.pos.lng], 14, { animate: true });
      return;
    }
    return mapa.dibujarCarreraDidi(S.pos, c);
  }

  /* 5. Pasajero armando el pedido. Mientras elige puntos (formulario) el
        mapa se acerca al que acaba de poner y solo marca los puntos; al
        tocar Continuar aparece el trayecto completo, con sus paradas. */
  mapa.limpiarDidi();
  mapa.marcarParadas(S.paradas);
  if (S.origen) mapa.punto('a', S.origen, 'Recogida'); else mapa.quitarPunto('a');
  if (S.destino) mapa.punto('b', S.destino, 'Destino'); else mapa.quitarPunto('b');
  const pts = puntosPedido();
  const completo = S.origen && S.destino;
  if (S.paso === 'form' || !completo) {
    mapa.borrarRuta();
    const foco = focoPedido() || S.destino || S.origen;
    if (foco) mapa.enfocar(foco, 16, true);
    if (!completo) return;
    /* La ruta de Google (se cobra cada una) se pide una sola vez, al tocar
       Continuar: aquí la gente todavía cambia los puntos. */
    return;
  }
  mapa.etiquetarViaje(S.origen, S.destino, null, { km: S.km, min: S.dur });
  /* La ruta ya se calculó al tocar Continuar: se encuadra una vez, con ella.
     Solo si tarda (pedido retomado) se muestran antes los puntos. */
  const tPts = setTimeout(() => { if (vigente()) mapa.encuadrar(pts); }, 700);
  const r = await mapa.rutaVarias(pts, { trafico: true });
  clearTimeout(tPts);
  if (!vigente()) return;
  if (r && r.km) {
    const cambio = r.km !== S.km;
    S.km = r.km; S.dur = r.min;
    mapa.etiquetarViaje(S.origen, S.destino, null, { km: r.km, min: r.min });
    /* Los pasos de envío muestran precios: se repintan con la distancia real. */
    if (cambio && S.paso === 'detalles' && S.tipo === 'paquete' && S.pasoEnvio !== 'datos') render();
    /* Precio a la vista (por ejemplo, un pedido retomado más tarde): se
       actualiza con la distancia y el tráfico de ahora, salvo que el
       pasajero ya haya puesto su propio precio. */
    if (cambio && S.paso === 'precio') {
      if (S.tipo === 'viaje' && S.precio === S.sugerido) S.sugerido = S.precio = tarifaPedido().final;
      render();
    }
  }
  mapa.encuadrarRuta();
}

/* Mientras la pantalla sea la misma (datos que se refrescan solos) se
   conserva el desplazamiento; al cambiar de pantalla se vuelve arriba. */
function pantallaActual() {
  return [S.vista, S.modo, S.eligiendo || '', S.paso, S.solicitud ? S.solicitud.id + S.solicitud.estado : '', S.porCalificar.length].join('|');
}
function render() {
  const sh = $('#sheetbody');
  const hoja = $('#sheet');
  const clave = pantallaActual();
  const scroll = clave === render.ultima ? hoja.scrollTop : 0;
  const antes = render.ultima;
  render.ultima = clave;
  requestAnimationFrame(() => { hoja.scrollTop = scroll; });
  hoja.scrollTop = scroll;
  guardarBorrador();
  /* Un dato que llega de fondo no vuelve a pintar el buscador: borraba lo
     que la persona estaba escribiendo. */
  if (S.eligiendo && clave === antes && $('#sel-q')) return;
  if (S.eligiendo) return pintarSelector(sh);
  $('#cross').classList.add('hidden');
  if (S.vista === 'actividad') return pintarActividad(sh);
  if (S.vista === 'ayuda')     return pintarAyuda(sh);
  if (S.vista === 'perfil')    return pintarPerfil(sh);
  const r = S.modo === 'conductor' ? pintarConductor(sh) : pintarPasajero(sh);
  sincronizarMapa();
  return r;
}

/* ---------- el pedido a medias ----------
   Lo que el pasajero va poniendo (puntos, paradas, nota, tamaño, precio y
   hasta lo escrito en el buscador) se guarda en su teléfono. Si cierra
   Telegram o la app, o se va a ver otra cosa, al volver sigue donde estaba.
   Se borra al publicar el pedido, al quitar los puntos o al cerrar sesión,
   y vence en 24 horas. */
const BORRADOR_VIDA = 24 * 3600e3, BORRADOR_FRESCO = 2 * 3600e3;
const ORIGEN_GPS = 'Mi ubicación actual';
const CAMPOS_BORRADOR = ['tipo', 'destino', 'paradas', 'km', 'dur', 'pasajeros', 'notas', 'descripcion', 'destinatario', 'destTel',
  'tamano', 'urgencia', 'vehEnvio', 'vehTrasteo', 'ayudantes', 'pasoEnvio', 'auto', 'precio', 'sugerido', 'ultimoPunto'];
function guardarBorrador() {
  if (!S.user || S.modo !== 'pasajero' || S.arrancadoPara !== S.user.id || guardarBorrador.pausa) return;
  try {
    /* La recogida puesta por el GPS no se guarda: al volver se toma la nueva */
    const origen = S.origen && S.origen.texto !== ORIGEN_GPS ? S.origen : null;
    const conAlgo = origen || S.destino || S.paradas.length || S.eligiendo || (S.tipo !== 'viaje' && (S.descripcion || S.destinatario));
    if (!conAlgo) { localStorage.removeItem('ruta:borrador'); return; }
    const b = { u: S.user.id, t: Date.now(), origen, paso: ['detalles', 'precio'].includes(S.paso) && !S.solicitud ? S.paso : 'form' };
    CAMPOS_BORRADOR.forEach(c => { b[c] = S[c]; });
    if (S.eligiendo && S.eligiendo !== 'lugar') b.buscando = { cual: S.eligiendo, idx: S.paradaIdx, q: S.buscado || '' };
    localStorage.setItem('ruta:borrador', JSON.stringify(b));
  } catch (e) {}
}
/* Devuelve lo que se restauró (o null si no había nada) */
function restaurarBorrador() {
  if (S.modo !== 'pasajero' || !S.user) return null;
  let b = null;
  try { b = JSON.parse(localStorage.getItem('ruta:borrador') || 'null'); } catch (e) {}
  const punto = p => p && EN_ECUADOR(+p.lat, +p.lng) ? { lat: +p.lat, lng: +p.lng, texto: String(p.texto || '') } : null;
  const edad = b ? Date.now() - b.t : 0;
  if (!b || b.u !== S.user.id || !(edad >= 0 && edad < BORRADOR_VIDA)) return null;
  CAMPOS_BORRADOR.forEach(c => { if (b[c] !== undefined && typeof b[c] === typeof S[c] && !['destino', 'paradas', 'ultimoPunto'].includes(c)) S[c] = b[c]; });
  if (!['viaje', 'paquete', 'trasteo'].includes(S.tipo)) S.tipo = 'viaje';
  S.destino = punto(b.destino);
  S.paradas = (Array.isArray(b.paradas) ? b.paradas : []).map(punto).filter(Boolean).slice(0, MAX_PARADAS);
  if (punto(b.origen)) S.origen = punto(b.origen);
  S.ultimoPunto = S.destino || S.origen;
  if (S.origen && S.destino) {
    if (!S.km) { S.km = kmTramos(puntosPedido()); S.dur = minRuta(S.km); }
    /* Pasadas 2 horas el tráfico (y el precio) ya son otros: se retoma en
       los puntos, con los datos puestos. */
    if (edad < BORRADOR_FRESCO && ['detalles', 'precio'].includes(b.paso)) S.paso = b.paso;
  }
  return b;
}
/* Si se fue con el buscador abierto, vuelve al buscador con lo que escribió */
function reabrirBusqueda(b) {
  const x = b.buscando;
  if (!x || Date.now() - b.t > BORRADOR_FRESCO || !['origen', 'destino', 'parada', 'nuevo'].includes(x.cual)) return;
  if (S.solicitud || S.eligiendo || S.vista !== 'inicio' || S.paso !== 'form' || !mapa.m) return;
  if (x.cual === 'parada' && !S.paradas[x.idx]) return;
  abrirSelector(x.cual, x.idx, String(x.q || ''));
}
/* Lo escrito en los campos se guarda mientras se escribe, sin esperar a que
   toque "Continuar" */
const CAMPO_ESCRITO = { notas: 'notas', 'notas-env': 'notas', 'tr-notas': 'notas', desc: 'descripcion', 'tr-desc': 'descripcion',
  dest: 'destinatario', dtel: 'destTel' };
document.addEventListener('input', e => {
  const c = CAMPO_ESCRITO[e.target && e.target.id];
  if (!c || S.modo !== 'pasajero') return;
  S[c] = e.target.value;
  clearTimeout(guardarBorrador.t);
  guardarBorrador.t = setTimeout(guardarBorrador, 250);
});
addEventListener('pagehide', () => guardarBorrador());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') guardarBorrador(); });

/* ---------- selector de ubicación ---------- */
let tGeo = null;
function abrirSelector(cual, idx, buscado) {
  S.eligiendo = cual;
  S.buscado = buscado || '';
  S.paradaIdx = cual === 'parada' && idx != null ? idx : null;
  const actual = cual === 'origen' ? S.origen : cual === 'parada' ? S.paradas[S.paradaIdx] : S.destino;
  const ref = actual || (cual === 'nuevo' ? S.destino : null) || S.origen || S.pos;
  /* Punto nuevo: el mapa ya está en la zona de la recogida, no se recarga.
     Si se corrige uno ya puesto, la mira tiene que caer justo sobre él. */
  const llevar = actual || !mapa.m.getBounds().contains([ref.lat, ref.lng]) || mapa.m.getZoom() < 15;
  $('#cross').classList.remove('hidden');
  render();
  /* después de render(): el panel ya tiene su alto y la mira cae en el punto
     (antes quedaba corrida decenas de metros) */
  if (llevar) {
    mapa.medir();
    mapa.m.setView([ref.lat, ref.lng], actual ? Math.min(17, Math.max(16, mapa.m.getZoom())) : 16, { animate: false });
  }
  mapa.m.on('moveend', etiquetaPunto);
  etiquetaPunto();
}
function cerrarSelector() {
  S.eligiendo = null; S.buscado = '';
  mapa.m.off('moveend', etiquetaPunto);
  mapa.limpiarSugerencias();
  $('#cross').classList.add('hidden');
  render();
}
function etiquetaPunto() {
  clearTimeout(tGeo);
  const el = $('#sel-dir'); if (!el) return;
  const c0 = mapa.m.getCenter();
  const ok = EN_ECUADOR(c0.lat, c0.lng);
  const btn = $('#sel-ok');
  if (btn) btn.disabled = !ok;
  if (!ok) { el.textContent = 'Ese punto está fuera de Ecuador'; return; }
  el.textContent = 'Buscando dirección...';
  tGeo = setTimeout(async () => {
    const c = mapa.m.getCenter();
    const dir = await direccionDe({ lat: c.lat, lng: c.lng });
    const ya = mapa.m.getCenter();
    if ($('#sel-dir') && ya.lat === c.lat && ya.lng === c.lng) $('#sel-dir').textContent = dir;
  }, 450);
}
/* Dirección del punto elegido. Si la persona confirma antes de que llegue,
   se espera: antes se guardaba "Buscando dirección..." como si fuera la
   dirección (y así salía después en los destinos recientes). */
const SIN_DIRECCION = /^(buscando direcci|—|$)/i;
async function textoDelPunto(c) {
  const t = ($('#sel-dir') ? $('#sel-dir').textContent : '').trim();
  return SIN_DIRECCION.test(t) ? direccionDe(c) : t;
}
const TITULOS_SEL = {
  origen:  ['¿Dónde te recogemos?', 'Mueve el mapa o busca una dirección'],
  destino: ['¿A dónde vamos?', 'Mueve el mapa o busca una dirección'],
  parada:  ['Cambiar este destino', 'Un punto en el camino, antes del destino final'],
  nuevo:   ['¿A dónde más vamos?', 'Este punto será tu nuevo destino final'],
  lugar:   ['¿Qué lugar quieres guardar?', 'Ubícalo en el mapa y luego ponle un nombre']
};
function pintarSelector(sh) {
  const cual = S.eligiendo;
  const esLugar = cual === 'lugar';
  const tit = TITULOS_SEL[cual] || TITULOS_SEL.destino;
  /* Recogida y destino se explican solos (cruz en el mapa y buscador):
     sin subtítulo, el panel es más bajo y se ve más mapa. */
  const conAyuda = cual !== 'origen' && cual !== 'destino';
  const hayLugares = !esLugar && sugerencias().length > 0;
  sh.innerHTML = `
    <div class="head"><button class="back" id="sel-x" aria-label="Cerrar">${IC.cerrar('sm')}</button>
      <div class="grow"><h2>${tit[0]}</h2>${conAyuda ? `<div class="dim">${tit[1]}</div>` : ''}</div></div>
    <div class="buscador">
      ${IC.buscar('sm')}
      <input id="sel-q" placeholder="Busca un lugar o mueve el mapa" autocomplete="off" enterkeyhint="search">
      <button id="sel-borrar" class="hidden" aria-label="Borrar lo escrito">${IC.cerrar('sm')}</button>
    </div>
    <div id="sel-res"></div>
    ${hayLugares ? `<div class="chips" id="chips-sel" style="margin-top:8px"></div>` : ''}
    <div class="card plano sel-punto">${IC.pin('sm')}
      <div class="grow" id="sel-dir">—</div>
      ${esLugar ? '' : `<button class="iconbtn" id="sel-guardar" aria-label="Guardar este punto en mis lugares" title="Guardar en mis lugares">${IC.marcador('sm')}</button>`}</div>
    <div class="row" style="margin-top:8px">
      <button class="btn primary" id="sel-ok">${esLugar ? 'Ponerle nombre' : 'Confirmar punto'}</button>
      <button class="btn" id="sel-yo">Mi ubicación</button>
    </div>`;

  $('#sel-x').onclick = cerrarSelector;
  $('#sel-ok').onclick = async () => {
    const c = mapa.m.getCenter(), b = $('#sel-ok');
    b.disabled = true;
    const texto = await textoDelPunto({ lat: c.lat, lng: c.lng });
    if (S.eligiendo === cual) fijarPunto(cual, { lat: c.lat, lng: c.lng }, texto);
  };
  $('#sel-yo').onclick = async () => {
    mapa.m.setView([S.pos.lat, S.pos.lng], 16);
    fijarPunto(cual, S.pos, await direccionDe(S.pos));
  };
  if (!esLugar) {
    if (hayLugares) chipsLugares('#chips-sel', l => {
      mapa.m.setView([l.lat, l.lng], 16);
      fijarPunto(cual, { lat: l.lat, lng: l.lng }, l.etiqueta);
    });
    $('#sel-guardar').onclick = async () => {
      const c = mapa.m.getCenter();
      editarLugar({ lat: c.lat, lng: c.lng }, await textoDelPunto({ lat: c.lat, lng: c.lng }));
    };
  }

  /* Resultados en lista, como en un mapa: nombre del sitio arriba,
     dirección debajo y la distancia a la derecha. Los mismos puntos
     quedan numerados en el mapa para elegirlos tocándolos. */
  const caja = $('#sel-res');
  const pintarRes = (lista, cargando) => {
    if (cargando) {
      caja.innerHTML = `<div class="gm-cargando"><div class="spin"></div>Buscando lugares...</div>`;
      return;
    }
    if (!lista) { caja.innerHTML = ''; mapa.limpiarSugerencias(); return; }
    if (!lista.length) {
      caja.innerHTML = `<div class="gm-cargando">No encontramos ese lugar. Prueba con las dos calles ("Brasil y Azkúnaga"), el nombre del sitio, o mueve el mapa.</div>`;
      mapa.limpiarSugerencias();
      return;
    }
    caja.innerHTML = `<div class="gm-list">${lista.map((x, i) => `
      <button class="gm-row ${x.enQuito ? 'esta' : ''}" data-i="${i}">
        <span class="pinico">${IC.pin('sm')}</span>
        <span class="tx"><span class="n">${esc(x.nombre)}</span>
          <span class="d">${esc(x.texto || 'Ecuador')}</span></span>
        <span class="km">${x.km != null && x.km < 100 ? x.km + ' km' : ''}</span>
      </button>`).join('')}</div>`;
    const elegir = async x => {
      if (x.lat == null) {                    // sugerencia de Google: falta su ubicación
        const filas = $$('#sel-res .gm-row');
        filas.forEach(b => { b.disabled = true; });
        const p = await ubicarSugerencia(x);
        if (S.eligiendo !== cual) return;     // cerró el buscador mientras tanto
        if (!p) {
          filas.forEach(b => { b.disabled = false; });
          return toast('No pudimos ubicar ese lugar. Intenta otra vez o mueve el mapa', 'bad');
        }
        x = { ...x, ...p };
      }
      /* Una calle o un barrio enteros no son un punto: se lleva el mapa ahí
         y la persona marca el sitio exacto. */
      if (x.amplio) {
        caja_q.value = ''; $('#sel-borrar').classList.add('hidden');
        S.buscado = ''; pintarRes(null); caja_q.blur();
        mapa.m.setView([x.lat, x.lng], 16);
        return toast(`${x.nombre}: mueve el mapa hasta el punto exacto y confirma`);
      }
      /* sin mover el mapa aquí: el formulario enfoca el punto elegido. Antes
         se bajaba el mapa dos veces, a zoom 17 y enseguida a 16. */
      if (cual === 'lugar') mapa.m.setView([x.lat, x.lng], 16);
      fijarPunto(cual, { lat: x.lat, lng: x.lng }, x.nombre || x.texto);
    };
    $$('#sel-res .gm-row').forEach(b => b.onclick = () => elegir(lista[+b.dataset.i]));
    /* Las sugerencias de Google llegan sin ubicación (se pide solo la que
       se elige, es lo que las hace rápidas y baratas): no hay qué numerar
       en el mapa. */
    if (lista.some(x => x.lat == null || x.propio)) { mapa.limpiarSugerencias(); return; }
    mapa.marcarSugerencias(lista, elegir);
    if (lista.length > 1) {
      mapa.m.fitBounds(lista.slice(0, 4).map(x => [x.lat, x.lng]),
        { paddingTopLeft: [50, 60], paddingBottomRight: [50, 60], maxZoom: 16 });
    } else {
      mapa.m.setView([lista[0].lat, lista[0].lng], 16);
    }
  };

  let t, ultima = 0;
  const caja_q = $('#sel-q');
  let previo = null;                    // última respuesta: { q, lista }
  caja_q.oninput = e => {
    clearTimeout(t);
    const q = e.target.value.trim();
    S.buscado = q; guardarBorrador();
    $('#sel-borrar').classList.toggle('hidden', !q);
    const mio = ++ultima;
    if (q.length < 3) { pintarRes(null); return; }
    /* Primero lo que ya se sabe; a Google se le pregunta cuando la persona
       hace una pausa (cada consulta se cobra), y más tarde si lo que busca
       probablemente ya está en la lista. */
    const propios = lugaresPropios(q);
    const ya = LUGARES_G.cache.get(q.replace(/\s+/g, ' ').toLowerCase());
    const juntar = l => [...propios, ...(l || []).filter(x => !propios.some(p =>
      palabras(p.nombre).join(' ') === palabras(x.nombre).join(' ')))].slice(0, 7);
    if (ya) { previo = { q, lista: ya }; pintarRes(juntar(ya)); return; }
    const siguen = previo && q.toLowerCase().startsWith(previo.q.toLowerCase())
      ? previo.lista.filter(x => coincide(q, x.nombre + ' ' + x.texto)) : [];
    const listos = juntar(siguen);
    if (listos.length) pintarRes(listos); else pintarRes(null, true);
    t = setTimeout(async () => {
      const r = await buscarDirecciones(q);
      if (mio !== ultima) return;
      previo = { q, lista: r };
      pintarRes(juntar(r));
    }, listos.length ? 2500 : / $/.test(e.target.value) ? 1300 : q.length < 5 ? 1000 : 700);   // espacio al final: sigue otra palabra
  };
  $('#sel-borrar').onclick = () => {
    clearTimeout(t); ++ultima; S.buscado = '';
    caja_q.value = ''; $('#sel-borrar').classList.add('hidden');
    pintarRes(null); caja_q.focus();
  };
  /* La pantalla se puede volver a pintar (llegó un dato, se reabrió la app):
     lo que estaba escrito sigue ahí, con sus resultados */
  if (S.buscado) { caja_q.value = S.buscado; caja_q.oninput({ target: caja_q }); }
}

async function fijarPunto(cual, ll, texto) {
  /* Llevu solo opera en Ecuador; la zona con conductores es Quito y sus
     valles, así que fuera de la ciudad se avisa antes de continuar. */
  if (!EN_ECUADOR(ll.lat, ll.lng)) {
    return toast('Llevu solo trabaja dentro de Ecuador. Elige un punto en el país.', 'bad');
  }
  if (!EN_QUITO(ll.lat, ll.lng)) {
    toast('Ese punto está fuera de Quito y sus valles: puede que no haya conductores cerca.');
  }
  if (cual === 'lugar') { cerrarSelector(); return editarLugar(ll, texto); }
  const p = { ...ll, texto };
  if (cual === 'origen') S.origen = p;
  else if (cual === 'parada') {
    if (S.paradaIdx != null && S.paradas[S.paradaIdx]) S.paradas[S.paradaIdx] = p;
  }
  /* Otro destino: el que era el destino final pasa a ser un destino
     intermedio y el punto nuevo queda como destino final. */
  else if (cual === 'nuevo') {
    if (S.destino && S.paradas.length < MAX_PARADAS) S.paradas.push(S.destino);
    S.destino = p;
  }
  else S.destino = p;
  S.ultimoPunto = p;
  cerrarSelector();

  if (S.origen && S.destino) { S.km = kmTramos(puntosPedido()); S.dur = minRuta(S.km); }
  /* El dibujo y el encuadre los hace sincronizarMapa() desde render():
     un solo sitio decide que se ve en el mapa, en vez de repartirlo en
     temporizadores que se pisaban entre si. */
  render();
}

/* ---------- mensajes ---------- */
function otroLado(s) {
  return S.modo === 'conductor'
    ? { nombre: s.pasajero_nombre || 'Pasajero', tel: s.pasajero_tel || s.destinatario_tel || '' }
    : { nombre: s.conductor_nombre || 'Conductor', tel: s.conductor_tel || '' };
}
const sinLeer = id => Math.max(0, (S.msgs[id] || []).filter(m => m.emisor_id === 'otro').length - (S.leidosPor[id] || 0));
function tarjetaMensajes(s) {
  const o = otroLado(s);
  const lista = S.msgs[s.id] || [];
  const ultimo = lista.length ? lista[lista.length - 1].texto : 'Escribe si necesitas coordinar algo';
  const nuevos = sinLeer(s.id);
  return `<div class="card" style="display:flex;align-items:center;gap:12px;margin-top:10px">
    <div class="icocaja">${IC.chat()}</div>
    <button class="grow" id="abrir-chat" style="text-align:left;min-width:0">
      <div style="font-weight:600">Mensajes con ${esc(o.nombre.split(' ')[0])}</div>
      <div class="dim" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(ultimo)}</div>
    </button>
    ${nuevos ? `<span class="badge solid">${nuevos}</span>` : ''}
    <span class="dim" aria-hidden="true" style="font-size:18px;line-height:1">›</span>
  </div>`;
}
function abrirChat(sArg) {
  const s = sArg || S.solicitud; if (!s) return;
  S.chatId = s.id;
  if (!S.subMsgs[s.id]) S.subMsgs[s.id] = S.api.onMensajes(s.id, m => alRecibirMensajes(s.id, m));
  const o = otroLado(s);
  const rapidas = S.modo === 'conductor'
    ? ['Estoy llegando', 'Ya estoy afuera', 'Dame 2 minutos']
    : ['Ya salgo', 'Te espero en la puerta', '¿Cuánto falta?'];
  modal(`<div class="grip"></div>
    <div class="head">
      <div class="avatar">${iniciales(o.nombre)}</div>
      <div class="grow" style="margin-left:10px">
        <h3 style="margin:0">${esc(o.nombre)}</h3>
        <div class="dim">${QueEs(s)} en curso</div>
      </div>
      <div style="display:flex;align-items:center;gap:8px">
        <a class="btn sm suave" href="tel:${esc(o.tel)}">Llamar</a>
        <button class="back" id="ch-x" aria-label="Cerrar">✕</button>
      </div>
    </div>
    <div class="chat" id="chat-modal"></div>
    <div class="chatbar"><input id="msg-modal" class="input" placeholder="Escribir mensaje" autocomplete="off">
      <button class="btn sm primary" id="msg-modal-ok">Enviar</button></div>
    <div class="row" style="margin-top:10px">${rapidas.map(t => `<button class="btn sm" data-rap="${esc(t)}">${esc(t)}</button>`).join('')}</div>`);
  pintarChat();
  alCerrarModal = () => { S.chatId = null; if (S.vista === 'inicio') render(); };
  $('#ch-x').onclick = cerrarModal;
  $('#msg-modal-ok').onclick = enviarMsg;
  $('#msg-modal').onkeydown = e => { if (e.key === 'Enter') enviarMsg(); };
  $$('#modal [data-rap]').forEach(b => b.onclick = () => S.api.enviarMensaje(s.id, b.dataset.rap).then(() => sonido('enviado')));
}
function pintarChat() {
  const c = $('#chat-modal'); if (!c || !S.chatId) return;
  const lista = S.msgs[S.chatId] || [];
  c.innerHTML = lista.length
    ? lista.map(m => `<div class="msg ${m.emisor_id === 'yo' ? 'mine' : ''}">${esc(m.texto)}<span class="hora">${horaCorta(m.creado_en)}</span></div>`).join('')
    : `<div class="dim" style="padding:6px 0">Escribe si necesitas coordinar algo.</div>`;
  c.scrollTop = c.scrollHeight;
  S.leidosPor[S.chatId] = lista.filter(m => m.emisor_id === 'otro').length;
}
function alRecibirMensajes(id, m) {
  const antes = (S.msgs[id] || null);
  S.msgs[id] = m;
  const ult = m[m.length - 1];
  if (antes === null) { S.leidosPor[id] = S.leidosPor[id] != null ? S.leidosPor[id] : m.filter(x => x.emisor_id === 'otro').length; }
  else if (m.length > antes.length && ult && ult.emisor_id === 'otro') {
    const s = S.activos.find(x => x.id === id);
    const quien = s ? nombreCorto(otroLado(s).nombre) : '';
    if (S.chatId !== id) avisar(`Mensaje de ${quien || 'tu servicio'}`, ult.texto, 'mensaje', `msg:${ult.id}`);
    else { vibrar([40, 50, 40]); sonido('mensaje'); }
  }
  if (S.chatId === id) pintarChat();
  if (antes && m.length !== antes.length && S.vista === 'inicio' && !$('#modal:not(.hidden)')) render();
}
async function enviarMsg() {
  const i = $('#msg-modal'); if (!i || !S.chatId) return;
  const t = i.value.trim();
  if (!t) return;
  i.value = '';
  await S.api.enviarMensaje(S.chatId, t);
  sonido('enviado');
}

/* ============================================================
   Lugares guardados
   Casa, Trabajo y cualquier punto al que se va seguido, para no
   volver a escribir la misma dirección cada vez.
   ============================================================ */
const ICONOS_LUGAR = {
  casa: IC.casa('sm'), trabajo: IC.maletin('sm'), estudio: IC.birrete('sm'),
  familia: IC.familia('sm'), gimnasio: IC.pesa('sm'), pin: IC.pin('sm')
};
const NOMBRES_ICONO = { casa: 'Casa', trabajo: 'Trabajo', estudio: 'Estudio', familia: 'Familia', gimnasio: 'Gym', pin: 'Otro' };
const iconoLugar = l => ICONOS_LUGAR[l && l.icono] || ICONOS_LUGAR.pin;
const mismoPunto = (a, b) => haversine(a, b) < .12;

async function cargarLugares() {
  try { S.lugares = await S.api.lugares(); } catch (e) { S.lugares = []; }
}

/* Destinos a los que ya fue, para ofrecerlos sin que los guarde */
async function cargarRecientes() {
  try {
    const h = await S.api.historial();
    S.historial = h;
    const vistos = [];
    S.recientes = h
      .filter(x => x.estado === 'finalizado' && x.destino_texto && !SIN_DIRECCION.test(x.destino_texto) && x.destino_lat != null)
      .map(x => ({ etiqueta: String(x.destino_texto).split(',')[0], direccion: x.destino_texto, lat: +x.destino_lat, lng: +x.destino_lng, reciente: true }))
      .filter(x => {
        if (vistos.some(v => mismoPunto(v, x))) return false;
        vistos.push(x); return true;
      })
      .slice(0, 4);
  } catch (e) { S.recientes = []; }
}

const sugerencias = () => [
  ...S.lugares,
  ...S.recientes.filter(r => !S.lugares.some(l => mismoPunto(l, r)))
];

/* Fila de accesos rápidos. `alElegir` recibe el lugar tocado. */
function chipsLugares(sel, alElegir, textoAlta) {
  const el = $(sel);
  if (!el) return;
  const lista = sugerencias();
  el.innerHTML =
    lista.map((l, i) => `<button class="chip" data-lg="${i}" title="${esc(l.direccion)}">
        <span class="em">${l.reciente ? IC.reloj('sm') : iconoLugar(l)}</span>
        <span class="tx">${esc(l.etiqueta)}</span></button>`).join('') +
    `<button class="chip add" data-lgmas="1"><span class="em" style="font-size:16px;font-weight:700">+</span>
      <span class="tx">${lista.length ? 'Mis lugares' : (textoAlta || 'Guardar un lugar')}</span></button>`;
  el.querySelectorAll('[data-lg]').forEach(b => b.onclick = () => {
    const l = lista[+b.dataset.lg];
    if (l.id) S.api.usarLugar(l.id);
    alElegir(l);
  });
  el.querySelector('[data-lgmas]').onclick = () => modalLugares();
}

function modalLugares() {
  const l = S.lugares;
  modal(`<div class="grip"></div>
    <div class="head"><div class="grow"><h2>Mis lugares</h2>
      <div class="dim">Los puntos guardados aparecen como atajos al pedir un viaje</div></div>
      <button class="back" id="lu-x" aria-label="Cerrar">✕</button></div>
    ${l.length ? `<div class="card" style="padding:2px 14px">${l.map((x, i) => `
      <button class="rowbtn" data-ed="${i}">
        <div class="ico">${iconoLugar(x)}</div>
        <div class="grow"><div class="t">${esc(x.etiqueta)}</div><div class="s">${esc(x.direccion)}</div></div>
        <div class="fin">›</div></button>`).join('')}</div>`
      : `<div class="empty"><div class="big">${IC.pin()}</div>Todavía no guardas ningún lugar. Guarda tu casa y tu trabajo y los pides con un toque.</div>`}
    <button class="btn primary full" id="lu-add" style="margin-top:12px">Agregar un lugar</button>`);
  $('#lu-x').onclick = cerrarModal;
  $('#lu-add').onclick = () => { cerrarModal(); abrirSelector('lugar'); };
  $$('#modal [data-ed]').forEach(b => b.onclick = () => {
    const x = l[+b.dataset.ed];
    cerrarModal();
    editarLugar({ lat: x.lat, lng: x.lng }, x.direccion, x);
  });
}

function editarLugar(ll, texto, existente) {
  const x = existente || {};
  modal(`<div class="grip"></div>
    <h2>${existente ? 'Editar lugar' : 'Guardar este lugar'}</h2>
    <p class="dim" style="margin:6px 0 14px">${esc(texto || x.direccion || '')}</p>
    <div class="field"><label for="lg-nom">¿Cómo lo llamas?</label>
      <input id="lg-nom" class="input" maxlength="28" placeholder="Casa, Trabajo, Casa de mi mamá" value="${esc(x.etiqueta || '')}"></div>
    <label class="dim" style="font-size:12px;display:block;margin-bottom:6px">Icono</label>
    <div class="chips" id="lg-ic" style="margin:0 0 6px;padding:0">${Object.keys(ICONOS_LUGAR).map(k =>
      `<button class="chip ${(x.icono || 'pin') === k ? 'on' : ''}" data-ic="${k}">
        <span class="em">${ICONOS_LUGAR[k]}</span><span class="tx">${NOMBRES_ICONO[k]}</span></button>`).join('')}</div>
    <button class="btn primary full" id="lg-ok" style="margin-top:12px">Guardar</button>
    ${existente ? `<button class="btn danger full" id="lg-del">Eliminar este lugar</button>` : ''}
    <button class="btn ghost full" id="lg-x">Cancelar</button>`);
  let icono = x.icono || 'pin';
  $$('#lg-ic [data-ic]').forEach(b => b.onclick = () => {
    icono = b.dataset.ic;
    $$('#lg-ic [data-ic]').forEach(o => o.classList.toggle('on', o === b));
  });
  $('#lg-x').onclick = cerrarModal;
  const del = $('#lg-del');
  if (del) del.onclick = async () => {
    if (!await confirmar('Eliminar lugar', `Se quitará "${x.etiqueta}" de tus atajos.`, 'Eliminar')) return;
    try { await S.api.borrarLugar(x.id); await cargarLugares(); toast('Lugar eliminado'); cerrarModal(); render(); }
    catch (e) { toast(e.message, 'bad'); }
  };
  $('#lg-ok').onclick = async () => {
    const etiqueta = $('#lg-nom').value.trim();
    if (etiqueta.length < 2) return toast('Ponle un nombre al lugar', 'bad');
    const datos = {
      etiqueta, icono,
      direccion: texto || x.direccion,
      lat: (ll && ll.lat) != null ? ll.lat : x.lat,
      lng: (ll && ll.lng) != null ? ll.lng : x.lng
    };
    const btn = $('#lg-ok'); btn.disabled = true; btn.textContent = 'Guardando...';
    try {
      await S.api.guardarLugar(datos, x.id);
      await cargarLugares();
      cerrarModal(); toast('Lugar guardado'); render();
    } catch (e) {
      btn.disabled = false; btn.textContent = 'Guardar';
      toast(e.code === '23505' ? 'Ya tienes un lugar con ese nombre' : (e.message || 'No se pudo guardar'), 'bad');
    }
  };
}

/* ============================================================
   Soporte
   Un ticket por consulta, con su chat. Todo queda en Supabase,
   así que la conversación sigue ahí aunque se cambie de teléfono.
   ============================================================ */
const CATS = {
  viaje:     { em: IC.ruta('sm'),     t: 'Viaje o envío',    s: 'Algo pasó durante el servicio' },
  pago:      { em: IC.billete('sm'),  t: 'Cobros y precios', s: 'El monto no cuadra' },
  cuenta:    { em: IC.personas('sm'), t: 'Mi cuenta',        s: 'Datos, acceso o PIN' },
  vehiculo:  { em: IC.carro('sm'),    t: 'Vehículo',         s: 'Aprobación o cambio' },
  seguridad: { em: IC.escudo('sm'),   t: 'Seguridad',        s: 'Conducta o incidente' },
  otro:      { em: IC.chat('sm'), t: 'Otra cosa',  s: 'Cualquier otro tema' }
};
const ESTADOS_TK = {
  abierto:    ['warn', 'Abierto'],
  en_proceso: ['',     'En proceso'],
  resuelto:   ['ok',   'Resuelto'],
  cerrado:    ['',     'Cerrado']
};
const FAQ = [
  ['¿Cómo se calcula el precio?',
   'En los viajes tú propones el precio y el conductor lo acepta o te contraoferta. En los envíos la tarifa es fija y depende de la distancia, del tamaño del paquete y de qué tan rápido lo necesitas. En los trasteos también es fija: depende de la distancia, de si es camioneta o camión y de cuántos ayudantes pides.'],
  ['¿Cómo pido un trasteo?',
   'En Inicio elige "Trasteo", marca dónde se carga y a dónde va, escoge camioneta (pocos muebles, hasta 1 tonelada) o camión (casa o local completo) y cuántos ayudantes necesitas. Cuenta qué vas a mover y si hay pisos sin ascensor. Tienes que estar presente al cargar y al descargar.'],
  ['¿En qué zonas funciona Llevu?',
   'Hoy en Quito y sus valles (Cumbayá, Tumbaco, Los Chillos, Calderón, Pomasqui). Puedes pedir hacia otras partes del país, pero puede que no haya conductores cerca.'],
  ['Quiero trabajar como conductor',
   'Crea tu cuenta como conductor (o activa "Modo conductor" en tu Perfil), registra tu carro, moto, camioneta o camión y la foto de tu rostro. Un administrador revisa tus datos y te habilita. Tú decides cuándo te conectas y cobras en efectivo o por transferencia.'],
  ['Me sale "cuenta en revisión"',
   'A los conductores y a sus vehículos los habilita un administrador antes de poder recibir solicitudes. Si ya pasaron varias horas, ábrenos un caso con tu placa y lo revisamos.'],
  ['Olvidé mi PIN',
   'En la pantalla de ingreso toca "Olvidé mi PIN". Te llega un correo para poner uno nuevo.'],
  ['¿Qué es el PIN de viaje?',
   'Cuando un conductor acepta tu viaje, en tu pantalla aparece un PIN de 4 dígitos. Díselo al conductor al subir: él lo escribe en su app para iniciar el viaje. Así confirmas que te subes al carro correcto y el conductor que lleva a la persona correcta. No lo compartas antes de subir.'],
  ['¿Cómo se paga?',
   'Directo al conductor al terminar el servicio, en efectivo o por transferencia, como prefieras. Llevu nunca te cobra por adelantado ni pide datos de tarjeta.'],
  ['Dejé algo olvidado en el carro',
   'Abre un caso en "Viaje o envío" con la fecha y el destino. Contactamos al conductor por ti.'],
  ['¿Puedo cancelar?',
   'Sí, mientras el viaje no haya empezado. Cancelar muy seguido puede afectar tu calificación.']
];

function limpiarSupSubs() {
  S.supSubs.forEach(f => { try { f(); } catch (e) {} });
  S.supSubs = [];
}
function sinLeerDe(t) {
  return +(S.esSoporte && S.bandeja === 'todos' ? t.sin_leer_agente : t.sin_leer_usuario) || 0;
}
function pintarBadgeSoporte() {
  $$('#nav-sop, #menu-sop').forEach(b => {
    b.textContent = S.sinLeerSop > 9 ? '9+' : String(S.sinLeerSop);
    b.classList.toggle('hidden', !S.sinLeerSop);
  });
}

/* Escucha permanente: mantiene el contador del menú al día y avisa
   cuando soporte responde, aunque la app esté en segundo plano. */
function escucharSoporte() {
  if (S.subSop) { try { S.subSop(); } catch (e) {} S.subSop = null; }
  S.subSop = S.api.onTickets(S.esSoporte, lista => {
    const antes = S.sinLeerSop;
    S.tickets = lista;
    S.sinLeerSop = lista.reduce((a, t) =>
      a + (+(S.esSoporte ? t.sin_leer_agente : t.sin_leer_usuario) || 0), 0);
    pintarBadgeSoporte();
    if (S.sinLeerSop > antes && !S.ticket) {
      const t = lista.find(x => +(S.esSoporte ? x.sin_leer_agente : x.sin_leer_usuario) > 0);
      if (t) avisar('Soporte de Llevu', t.ultimo_texto || 'Tienes una respuesta nueva', 'mensaje');
    }
    if (S.vista === 'ayuda') render();
  });
}

function tarjetaTicket(t, i, conNombre) {
  const sin = sinLeerDe(t);
  const es = ESTADOS_TK[t.estado] || ESTADOS_TK.abierto;
  const c = CATS[t.categoria] || CATS.otro;
  return `<button class="tk" data-tk="${i}">
    <div class="ico">${c.em}</div>
    <div class="grow">
      <div class="t">${esc(t.asunto)}</div>
      <div class="s">${conNombre ? esc(t.usuario_nombre) + ' · ' : ''}${esc(t.ultimo_texto || 'Sin mensajes')}</div>
      <div class="meta"><span class="badge ${es[0]}">${es[1]}</span>
        <span class="dim">${hace(t.actualizado_en)}</span>
        ${t.rol === 'conductor' ? '<span class="badge">Conductor</span>' : ''}</div>
    </div>
    ${sin ? `<span class="badge solid">${sin}</span>` : ''}
  </button>`;
}

function pintarAyuda(sh) {
  const agente = S.esSoporte;
  const bandejaAgente = agente && S.bandeja === 'todos';
  const todos = S.tickets || [];
  const lista = bandejaAgente ? todos : todos.filter(t => t.usuario_id === S.user.id);
  const cargando = S.tickets === null;

  sh.innerHTML = `
    <div class="head"><div class="grow"><h2>Ayuda y soporte</h2>
      <div class="dim">${agente ? 'Tienes permisos de agente' : 'Escríbenos y te respondemos por chat'}</div></div></div>
    ${agente ? `<div class="segmented small" id="ay-tabs" style="margin-bottom:12px">
        <button data-b="mios" class="${S.bandeja === 'mios' ? 'on' : ''}">Mis casos</button>
        <button data-b="todos" class="${S.bandeja === 'todos' ? 'on' : ''}">Bandeja · ${todos.length}</button>
      </div>` : ''}
    ${bandejaAgente ? '' : `<button class="btn primary full" id="ay-nuevo">Abrir un caso nuevo</button>`}
    ${cargando
      ? `<div class="card" style="margin-top:12px">${[1, 2].map(() =>
          `<div class="skel-row"><div class="c skel"></div><div class="grow" style="flex:1">
            <div class="l skel" style="width:70%"></div><div class="l skel" style="width:45%;margin-top:7px"></div></div></div>`).join('')}</div>`
      : lista.length
        ? `<div class="card" style="margin-top:12px;padding:2px 14px">${lista.map((t, i) => tarjetaTicket(t, i, bandejaAgente)).join('')}</div>`
        : `<div class="empty"><div class="big">${IC.chat()}</div>${bandejaAgente ? 'No hay casos en la bandeja.' : 'No tienes casos abiertos. Si algo sale mal, escríbenos: te respondemos aquí mismo.'}</div>`}
    ${bandejaAgente ? '' : `
      <div class="sec"><h3>Preguntas frecuentes</h3></div>
      <div class="card" style="padding:2px 14px">${FAQ.map(([p, r]) =>
        `<details class="faq"><summary>${esc(p)}</summary><p>${esc(r)}</p></details>`).join('')}</div>
      <div class="card" style="margin-top:10px;display:flex;gap:12px;align-items:center">
        <div class="icocaja">${IC.escudo()}</div>
        <div class="grow"><div style="font-weight:600">¿Es una emergencia?</div>
          <div class="dim">Si estás en peligro llama primero al 911</div></div>
        <a class="btn sm danger" href="tel:911">911</a>
      </div>`}`;

  const tabs = $('#ay-tabs');
  if (tabs) $$('#ay-tabs button').forEach(b => b.onclick = () => { S.bandeja = b.dataset.b; render(); });
  const nuevo = $('#ay-nuevo');
  if (nuevo) nuevo.onclick = () => modalNuevoTicket();
  $$('#sheetbody [data-tk]').forEach(b => b.onclick = () => abrirTicket(lista[+b.dataset.tk]));
}

function modalNuevoTicket(solicitud) {
  let cat = solicitud ? 'viaje' : 'otro';
  modal(`<div class="grip"></div>
    <div class="head"><div class="grow"><h2>Escribir a soporte</h2>
      <div class="dim">Te respondemos por chat, dentro de la app</div></div>
      <button class="back" id="nt-x" aria-label="Cerrar">✕</button></div>
    <div class="sopcats" id="nt-cats">${Object.keys(CATS).map(k =>
      `<button class="sopcat ${cat === k ? 'on' : ''}" data-cat="${k}">
        <span class="em">${CATS[k].em}</span><span class="t">${CATS[k].t}</span><span class="s">${CATS[k].s}</span></button>`).join('')}</div>
    <div class="field" style="margin-top:14px"><label for="nt-as">Asunto</label>
      <input id="nt-as" class="input" maxlength="80" placeholder="Resume tu caso en una línea"></div>
    <div class="field"><label for="nt-tx">Cuéntanos qué pasó</label>
      <textarea id="nt-tx" class="input" style="min-height:92px" placeholder="Mientras más detalles nos des, más rápido te ayudamos"></textarea></div>
    ${solicitud ? `<div class="aviso" style="margin-bottom:12px">Se adjunta el servicio del ${new Date(solicitud.creado_en).toLocaleDateString('es-EC', { day: '2-digit', month: 'short' })} hacia ${esc(solicitud.destino_texto || '—')}.</div>` : ''}
    <button class="btn primary full" id="nt-ok">Abrir el caso</button>`);
  $('#nt-x').onclick = cerrarModal;
  $$('#nt-cats [data-cat]').forEach(b => b.onclick = () => {
    cat = b.dataset.cat;
    $$('#nt-cats [data-cat]').forEach(o => o.classList.toggle('on', o === b));
  });
  $('#nt-ok').onclick = async () => {
    const asunto = $('#nt-as').value.trim();
    const texto = $('#nt-tx').value.trim();
    if (asunto.length < 4) return toast('Escribe un asunto', 'bad');
    if (texto.length < 8) return toast('Cuéntanos un poco más para poder ayudarte', 'bad');
    const btn = $('#nt-ok'); btn.disabled = true; btn.textContent = 'Abriendo...';
    try {
      const t = await S.api.abrirTicket({
        categoria: cat, asunto, rol: S.modo,
        solicitud_id: solicitud ? solicitud.id : null
      });
      await S.api.enviarSoporte(t.id, texto);
      cerrarModal();
      toast('Caso abierto, te respondemos por aquí');
      if (S.subSop && S.subSop.refrescar) S.subSop.refrescar();
      abrirTicket({ ...t, ultimo_texto: texto, sin_leer_usuario: 0, sin_leer_agente: 0 });
    } catch (e) {
      btn.disabled = false; btn.textContent = 'Abrir el caso';
      toast(e.message || 'No se pudo abrir el caso', 'bad');
    }
  };
}

function abrirTicket(t) {
  S.ticket = t;
  S.supMsgs = [];
  const agente = S.esSoporte && t.usuario_id !== S.user.id;
  const c = CATS[t.categoria] || CATS.otro;
  const rapidas = agente
    ? ['Ya lo estoy revisando', '¿Me confirmas la placa?', 'Listo, quedó resuelto']
    : ['¿Cómo va mi caso?', 'Gracias', 'Sigo con el problema'];

  modal(`<div class="grip"></div>
    <div class="head">
      <div class="icocaja">${c.em}</div>
      <div class="grow" style="margin-left:10px;min-width:0">
        <h3 style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(t.asunto)}</h3>
        <div class="dim">${agente ? esc(t.usuario_nombre || 'Usuario') + ' · ' : ''}${(ESTADOS_TK[t.estado] || ESTADOS_TK.abierto)[1]}</div>
      </div>
      <button class="back" id="sp-x" aria-label="Cerrar">✕</button>
    </div>
    ${agente && t.usuario_tel ? `<a class="btn sm suave full" href="tel:${esc(t.usuario_tel)}" style="margin-bottom:10px">Llamar a ${esc((t.usuario_nombre || '').split(' ')[0])}</a>` : ''}
    <div class="chat alto" id="sup-chat"><div class="wait"><div class="spin"></div><span class="dim">Cargando la conversación...</span></div></div>
    <div class="chatbar"><input id="sup-in" class="input" placeholder="Escribe tu mensaje" autocomplete="off">
      <button class="btn sm primary" id="sup-ok">Enviar</button></div>
    <div class="navs" style="margin-top:10px">${rapidas.map(x =>
      `<button class="chipnav" data-rap="${esc(x)}">${esc(x)}</button>`).join('')}</div>
    <div class="row" style="margin-top:12px">
      ${agente
        ? `<button class="btn sm" id="sp-proc">En proceso</button><button class="btn sm suave" id="sp-res">Marcar resuelto</button>`
        : (t.estado === 'resuelto' || t.estado === 'cerrado'
            ? `<button class="btn sm" disabled>Caso ${(ESTADOS_TK[t.estado] || [])[1] || ''}</button>`
            : `<button class="btn sm" id="sp-res">Ya lo resolví</button>`)}
    </div>`);

  const enviar = async () => {
    const i = $('#sup-in'); if (!i) return;
    const txt = i.value.trim();
    if (!txt) return;
    i.value = '';
    try { await S.api.enviarSoporte(t.id, txt); sonido('enviado'); }
    catch (e) { toast(e.message || 'No se pudo enviar', 'bad'); i.value = txt; }
  };
  $('#sp-x').onclick = cerrarModal;
  $('#sup-ok').onclick = enviar;
  $('#sup-in').onkeydown = e => { if (e.key === 'Enter') enviar(); };
  $$('#modal [data-rap]').forEach(b => b.onclick = () => S.api.enviarSoporte(t.id, b.dataset.rap).then(() => sonido('enviado')).catch(() => {}));
  const proc = $('#sp-proc');
  if (proc) proc.onclick = async () => {
    try { await S.api.estadoTicket(t.id, 'en_proceso'); toast('Marcado en proceso'); } catch (e) { toast(e.message, 'bad'); }
  };
  const res = $('#sp-res');
  if (res) res.onclick = async () => {
    try { await S.api.estadoTicket(t.id, 'resuelto'); toast('Caso marcado como resuelto'); cerrarModal(); render(); }
    catch (e) { toast(e.message, 'bad'); }
  };

  limpiarSupSubs();
  S.supSubs.push(S.api.onSoporte(t.id, ms => {
    const nuevos = ms.length > S.supMsgs.length;
    const ult = ms[ms.length - 1];
    if (nuevos && ult && ult.emisor_id !== S.user.id) { vibrar([40, 50, 40]); sonido('mensaje'); }
    S.supMsgs = ms;
    pintarSupChat();
    if (nuevos) S.api.marcarLeidos(t.id, agente).catch(() => {});
  }));
}

function pintarSupChat() {
  const c = $('#sup-chat');
  if (!c) return;
  if (!S.supMsgs.length) {
    c.innerHTML = `<div class="dim" style="padding:8px 0">Escribe tu consulta y te respondemos por aquí.</div>`;
    return;
  }
  c.innerHTML = S.supMsgs.map(m => {
    const mio = m.emisor_id && m.emisor_id === S.user.id;
    const clase = m.autor === 'sistema' ? 'sis' : (mio ? 'mine' : '');
    const quien = m.autor === 'sistema' ? '' : (mio ? '' : (m.autor === 'soporte' ? 'Soporte Llevu' : 'Usuario'));
    return `<div class="msg ${clase}">${quien ? `<span class="quien">${quien}</span>` : ''}${esc(m.texto)}<span class="hora">${horaCorta(m.creado_en)}</span></div>`;
  }).join('');
  c.scrollTop = c.scrollHeight;
}

/* ============================================================
   Seguimiento en vivo
   El conductor publica su posición mientras tiene un servicio y
   el pasajero ve el carro moverse en el mapa con su tiempo estimado.
   ============================================================ */
let alMoverse = [];
function seguirMiGps(on) {
  if (!on) {
    if (S.watchId != null && navigator.geolocation) navigator.geolocation.clearWatch(S.watchId);
    S.watchId = null;
    alMoverse = [];
    return;
  }
  if (S.watchId != null || !navigator.geolocation) return;
  let ultimo = 0;
  S.watchId = navigator.geolocation.watchPosition(p => {
    S.pos = { lat: p.coords.latitude, lng: p.coords.longitude };
    mapa.yo(S.pos);
    alMoverse.forEach(f => { try { f(S.pos); } catch (e) {} });
    const ahora = Date.now();
    if (ahora - ultimo > 8000) {
      ultimo = ahora;
      if (S.modo === 'conductor') S.api.publicarPos(S.pos).catch(() => {});
      /* El pasajero comparte su ubicación solo con un viaje en curso: en
         un envío no hay a quién recoger, así que no se publica. */
      else if (S.activos.some(s => s.tipo === 'viaje' && EN_CURSO.includes(s.estado)))
        S.api.publicarPosPasajero(S.pos).catch(() => {});
    }
  }, () => {}, { enableHighAccuracy: true, maximumAge: 5000 });
}

/* Distancia del carro al punto que toca, en cada servicio del pasajero.
   Suena una sola vez cuando el conductor llega a la recogida. */
function pintarEta() {
  S.activos.forEach(s => {
    const pc = S.posCond[s.conductor_id];
    if (!pc || !EN_CURSO.includes(s.estado)) return;
    const meta = s.estado === 'a_bordo'
      ? { lat: +s.destino_lat, lng: +s.destino_lng }
      : { lat: +s.origen_lat, lng: +s.origen_lng };
    const km = kmRuta(pc, meta);
    const cerca = km < .2;
    if (cerca && s.estado !== 'a_bordo' && !S.avisoLlegadaPor[s.id]) {
      S.avisoLlegadaPor[s.id] = true;
      avisar(esTrasteo(s) ? 'El conductor llegó para cargar' : s.tipo === 'paquete' ? 'El conductor llegó por tu paquete' : 'Tu conductor ya llegó',
        esTrasteo(s) ? 'Sal a recibirlo' : s.tipo === 'paquete' ? 'Entrégale el paquete' : 'Sal a su encuentro' + (S.pines[s.id] ? ` · Tu PIN es ${S.pines[s.id]}` : ''),
        'llegada', `llegada:${s.id}`);
    }
    const txt = cerca
      ? (s.estado === 'a_bordo' ? 'Llegando al destino' : (s.tipo === 'paquete' ? 'El conductor está en el punto de recogida' : 'Tu conductor ya está afuera'))
      : `A ${km} km · unos ${minRuta(km)} min`;
    $$(`[data-eta="${s.id}"]`).forEach(el => { el.textContent = txt; });
  });
}

/* ============================================================
   Cancelaciones con motivo
   ============================================================ */
const MOTIVOS = {
  pasajero: ['Ya no lo necesito', 'El conductor demora mucho', 'Me equivoqué de dirección', 'Conseguí otro transporte', 'Otro motivo'],
  conductor: ['Estoy demasiado lejos', 'El pasajero no aparece', 'Problema con el vehículo', 'La dirección está mal', 'Otro motivo']
};
function pedirMotivo() {
  const lista = MOTIVOS[S.modo] || MOTIVOS.pasajero;
  return new Promise(res => {
    modal(`<div class="grip"></div>
      <h2>¿Por qué cancelas?</h2>
      <p class="dim" style="margin:6px 0 14px">Nos sirve para mejorar el servicio. Cancelar muy seguido puede afectar tu calificación.</p>
      <div class="card" style="padding:2px 14px">${lista.map((x, i) =>
        `<button class="rowbtn" data-m="${i}"><div class="grow"><div class="t">${esc(x)}</div></div><div class="fin">›</div></button>`).join('')}</div>
      <button class="btn ghost full" id="mo-x" style="margin-top:10px">Mejor sigo esperando</button>`);
    alCerrarModal = () => res(null);
    $$('#modal [data-m]').forEach(b => b.onclick = () => { res(lista[+b.dataset.m]); cerrarModal(); });
    $('#mo-x').onclick = () => { res(null); cerrarModal(); };
  });
}
async function cancelarCon(s, motivoFijo) {
  const motivo = motivoFijo || await pedirMotivo();
  if (!motivo) return false;
  S.propios.add(s.id + ':cancelado');
  try { await S.api.cancelarSolicitud(s.id, motivo); }
  catch (e) { toast(e.message || 'No se pudo cancelar', 'bad'); return false; }
  S.activos = S.activos.filter(x => x.id !== s.id);
  sincronizarSeguimiento();
  return true;
}

/* ---------- pasajero ---------- */
function pintarPasajero(sh) {
  const enPedido = ['detalles', 'precio'].includes(S.paso);
  if (S.porCalificar.length && !S.solicitud && !enPedido) return pasoCalificar(sh, S.porCalificar[0]);
  if (S.solicitud) {
    if (S.solicitud.estado === 'buscando') return pasoEsperando(sh);
    if (EN_CURSO.includes(S.solicitud.estado)) return pasoViaje(sh);
    resetViaje();
  }
  if (S.paso === 'pedidos' && S.activos.length) return pasoPedidos(sh);
  if (S.paso === 'detalles') return pasoDetalles(sh);
  if (S.paso === 'precio') return pasoPrecio(sh);
  return pasoForm(sh);
}

/* Abre un pedido del pasajero: si sigue buscando conductor se escuchan
   sus ofertas; si ya va en camino se muestra el seguimiento. */
function enfocar(s, sinRender) {
  limpiarSubs();
  S.solicitud = { ...s };
  S.ofertas = [];
  S.posConductor = S.posCond[s.conductor_id] || null;
  if (s.estado === 'buscando') seguirSolicitud();
  mapa.firma = null;
  if (!sinRender) { setVista('inicio'); }
}
function desenfocar() {
  resetViaje();
  S.paso = S.activos.length ? 'pedidos' : 'form';
  render();
}

const PASOS_SERVICIO = ['buscando', 'aceptado', 'en_camino', 'a_bordo', 'finalizado'];
const ESTADO_CORTO = {
  buscando: s => esTrasteo(s) ? `Buscando ${TRASTEO[s.vehiculo].t.toLowerCase()}` : s.tipo === 'paquete' ? 'Buscando quién lo lleve' : 'Buscando conductor',
  aceptado: s => `${nombreCorto(s.conductor_nombre) || 'Conductor'} asignado`,
  en_camino: s => esTrasteo(s) ? 'Va al punto de carga' : s.tipo === 'paquete' ? 'Va por tu paquete' : 'Va a recogerte',
  a_bordo: s => esTrasteo(s) ? 'Llevando tus cosas' : s.tipo === 'paquete' ? 'Llevando tu paquete' : 'En viaje',
};
function barraProgreso(s) {
  const i = PASOS_SERVICIO.indexOf(s.estado);
  return `<div class="progreso">${PASOS_SERVICIO.slice(0, 4).map((_, n) => `<i class="${n < i ? 'ok' : n === i ? 'on' : ''}"></i>`).join('')}</div>`;
}
const limitesPasajero = () => ({
  viaje: S.activos.some(s => s.tipo === 'viaje'),
  envios: S.activos.filter(s => s.tipo === 'paquete').length
});

/* Todos los pedidos del pasajero en una lista, cada uno con su avance,
   su conductor y cuánto le falta. Tocar uno lo abre. */
function pasoPedidos(sh) {
  const lim = limitesPasajero();
  const lista = S.activos;
  sh.innerHTML = `
    <div class="head"><div class="grow"><h2>Mis pedidos en curso</h2>
      <div class="dim">${lista.length} activo${lista.length === 1 ? '' : 's'} · ${lim.envios}/${MAX_ENVIOS_PASAJERO} envíos · ${lim.viaje ? '1/1' : '0/1'} viaje</div></div></div>
    <div class="card" style="padding:2px 14px">${lista.map((s, i) => `
      <button class="pedido" data-ped="${i}">
        <div class="ico">${esTrasteo(s) ? IC[s.vehiculo]() : s.tipo === 'paquete' ? IC.caja() : IC.carro()}</div>
        <div class="grow">
          <div class="t">${i + 1}. ${esTrasteo(s) ? 'Trasteo a ' + esc(s.destino_texto || '') : s.tipo === 'paquete' ? 'Envío a ' + esc(s.destinatario || s.destino_texto || '') : 'Viaje a ' + esc(s.destino_texto || '')}</div>
          <div class="s">${(ESTADO_CORTO[s.estado] || (() => s.estado))(s)}${s.placa ? ' · ' + esc(s.placa) : ''} · ${money(s.precio_final || s.precio_ofrecido)}</div>
          <div class="s" data-eta="${s.id}" style="color:var(--azul-2)">${EN_CURSO.includes(s.estado) ? 'Ubicando el vehículo...' : ''}</div>
          ${barraProgreso(s)}
          ${s.tipo === 'paquete' && EN_CURSO.includes(s.estado) ? `<div style="margin-top:6px">${chipPlazo(s)}</div>` : ''}
        </div>
        ${sinLeer(s.id) ? `<span class="badge solid">${sinLeer(s.id)}</span>` : '<div class="fin">›</div>'}
      </button>`).join('')}</div>
    <div class="row" style="margin-top:12px">
      <button class="btn primary" id="pd-envio" ${lim.envios >= MAX_ENVIOS_PASAJERO ? 'disabled' : ''}>${IC.caja('sm')} Otro envío</button>
      <button class="btn suave" id="pd-viaje" ${lim.viaje ? 'disabled' : ''}>${IC.carro('sm')} Pedir viaje</button>
    </div>
    ${lim.viaje ? '<p class="fine" style="margin:8px 0 0">Solo puedes tener un viaje a la vez; envíos, hasta 10.</p>' : ''}`;
  $$('#sheetbody [data-ped]').forEach(b => b.onclick = () => enfocar(lista[+b.dataset.ped]));
  const nuevo = tipo => { S.tipo = tipo; S.paso = 'form'; S.destino = null; S.paradas = []; S.ultimoPunto = S.origen; mapa.firma = null; render(); };
  $('#pd-envio').onclick = () => nuevo('paquete');
  $('#pd-viaje').onclick = () => nuevo('viaje');
  pintarEta();
}

function pasoForm(sh) {
  const o = S.origen, d = S.destino;
  const lim = limitesPasajero();
  const lleno = S.tipo === 'viaje' ? lim.viaje : lim.envios >= MAX_ENVIOS_PASAJERO;
  const candado = tarjetaCandado();
  const banner = S.activos.length ? `
    <button class="banner-activos" id="p-activos">
      ${IC.ruta()}
      <div class="grow"><div class="t">Tienes ${S.activos.length} pedido${S.activos.length > 1 ? 's' : ''} en curso</div>
        <div class="s">${S.activos.map(s => (ESTADO_CORTO[s.estado] || (() => ''))(s)).slice(0, 2).join(' · ')}</div></div>
      <span style="font-size:20px">›</span>
    </button>` : '';
  const hayLugares = sugerencias().length > 0;
  sh.innerHTML = `<div class="form-pedido">
    ${banner}
    ${candado}
    <div class="segmented">
      <button data-tipo="viaje" class="${S.tipo === 'viaje' ? 'on' : ''}">Viaje</button>
      <button data-tipo="paquete" class="${S.tipo === 'paquete' ? 'on' : ''}">Envío</button>
      <button data-tipo="trasteo" class="${S.tipo === 'trasteo' ? 'on' : ''}">Trasteo</button>
    </div>
    ${lleno ? `<div class="aviso" style="margin-bottom:10px">${S.tipo === 'viaje'
      ? 'Ya tienes un viaje en curso. Puedes pedir otro cuando termine; mientras tanto sí puedes mandar envíos.'
      : 'Tienes 10 envíos activos, que es el máximo. Espera a que se entregue alguno.'}</div>` : ''}
    ${hayLugares ? '<div class="chips" id="chips-inicio"></div>' : ''}
    <div class="card ruta-pedido">
      <div class="grow" style="flex:1;min-width:0">
        <button class="locbtn" data-cual="origen">
          <div class="rot"><span class="num-mini ini"></span>Recogida</div>
          <div class="t${o ? '' : ' vacio'}">${o ? esc(o.texto) : '¿Dónde te recogemos?'}</div></button>
        ${S.paradas.map((x, i) => `<div class="locfila">
          <button class="locbtn" data-cual="parada" data-i="${i}">
            <div class="rot"><span class="num-mini">${i + 1}</span>Destino ${i + 1}</div>
            <div class="t">${esc(x.texto || 'Destino ' + (i + 1))}</div></button>
          <button class="quitar" data-quitar="${i}" aria-label="Quitar el destino ${i + 1}">${IC.cerrar('sm')}</button></div>`).join('')}
        <div class="locfila">
        <button class="locbtn" data-cual="destino">
          <div class="rot"><span class="num-mini fin"></span>${S.paradas.length ? 'Destino final' : (S.tipo === 'viaje' ? 'Destino' : 'Entrega')}</div>
          <div class="t${d ? '' : ' vacio'}">${d ? esc(d.texto) : (S.tipo === 'viaje' ? '¿A dónde vas?' : 'Dirección de entrega')}</div></button>
          ${d ? `<button class="quitar" id="p-sin-destino" aria-label="Quitar el destino">${IC.cerrar('sm')}</button>` : ''}</div>
        ${o && d && S.paradas.length < MAX_PARADAS ? `<button class="loc-mas" id="p-parada">+ Agregar otro destino</button>` : ''}
      </div>
      ${o && d ? `<button class="iconbtn" id="p-swap" aria-label="Intercambiar recogida y destino" title="Intercambiar">
        <svg viewBox="0 0 24 24"><path d="M7 20V5M7 5 4 8M7 5l3 3M17 4v15M17 19l3-3M17 19l-3-3"/></svg></button>` : ''}
    </div>
    <button class="btn primary full" id="p-seguir" ${o && d && !lleno && !candado ? '' : 'disabled'}>Continuar</button></div>`;
  armarCandado();
  const ba = $('#p-activos');
  if (ba) ba.onclick = () => { if (S.activos.length === 1) enfocar(S.activos[0]); else { S.paso = 'pedidos'; mapa.firma = null; render(); } };
  $$('#sheetbody [data-tipo]').forEach(b => b.onclick = () => { S.tipo = b.dataset.tipo; render(); });
  $$('#sheetbody .locbtn').forEach(b => b.onclick = () => abrirSelector(b.dataset.cual, b.dataset.i != null ? +b.dataset.i : null));
  const recalcular = () => { S.km = kmTramos(puntosPedido()); S.dur = minRuta(S.km); render(); };
  $$('#sheetbody [data-quitar]').forEach(b => b.onclick = () => {
    S.paradas.splice(+b.dataset.quitar, 1);
    S.ultimoPunto = S.destino;
    recalcular();
  });
  const sd = $('#p-sin-destino');
  if (sd) sd.onclick = () => {
    S.destino = S.paradas.pop() || null;      // si había paradas, la última pasa a ser el final
    S.ultimoPunto = S.destino || S.origen;
    if (S.destino) recalcular(); else { S.km = 0; S.dur = 0; render(); }
  };
  const bp = $('#p-parada');
  if (bp) bp.onclick = () => abrirSelector('nuevo', null);
  if (hayLugares) chipsLugares('#chips-inicio', l => fijarPunto('destino', { lat: l.lat, lng: l.lng }, l.etiqueta));
  const sw = $('#p-swap');
  if (sw) sw.onclick = () => {
    const a = S.origen; S.origen = S.destino; S.destino = a;
    S.paradas.reverse();
    S.ultimoPunto = S.origen;
    recalcular();
  };
  $('#p-seguir').onclick = async () => {
    /* La tarifa sale de la ruta de Google con tráfico. Se pide aquí y queda
       en caché: el mapa y los pasos siguientes usan la misma. */
    const b = $('#p-seguir');
    if (b) { b.disabled = true; b.textContent = 'Calculando ruta...'; }
    const r = await rutaMulti(puntosPedido(), { trafico: true });
    if (r && r.km) { S.km = r.km; S.dur = r.min; }
    if (S.tipo === 'paquete') S.pasoEnvio = 'tamano';
    S.paso = 'detalles'; render();
  };
}

function pasoDetalles(sh) {
  if (S.tipo === 'trasteo') return pasoTrasteo(sh);
  if (S.tipo !== 'viaje') return pasoEnvio(sh);
  sh.innerHTML = `
    <div class="head"><button class="back" id="b-atras" aria-label="Volver">${IC.atras('sm')}</button>
      <div class="grow"><h2>Detalles del viaje</h2></div></div>
    <div class="card" style="display:flex;align-items:center;gap:12px">
      <div class="grow"><div style="font-weight:600">Pasajeros</div><div class="dim">Máximo 4 por vehículo</div></div>
      <div class="stepper"><button id="pax-menos" aria-label="Un pasajero menos">−</button>
        <div class="num" style="width:34px;display:grid;place-items:center;font-size:20px;font-weight:700">${S.pasajeros}</div>
        <button id="pax-mas" aria-label="Un pasajero más">+</button></div>
    </div>
    <div class="field" style="margin-top:12px"><label for="notas">Nota para el conductor (opcional)</label>
      <textarea id="notas" class="input" placeholder="Ej: estoy en la puerta azul, junto a la farmacia">${esc(S.notas)}</textarea></div>
    <button class="btn primary full" id="p-seguir">Poner mi precio</button>`;
  $('#pax-menos').onclick = () => { S.notas = $('#notas').value; S.pasajeros = Math.max(1, S.pasajeros - 1); render(); };
  $('#pax-mas').onclick   = () => { S.notas = $('#notas').value; S.pasajeros = Math.min(4, S.pasajeros + 1); render(); };
  $('#b-atras').onclick = () => { S.paso = 'form'; render(); };
  $('#p-seguir').onclick = () => {
    S.notas = $('#notas').value.trim();
    const t = tarifa(S.km, S.tipo, {});
    const previo = S.precioPrevio && Math.abs(S.precioPrevio.km - S.km) < 0.05 ? S.precioPrevio.precio : null;
    S.sugerido = t.final; S.precio = previo || t.final;
    S.paso = 'precio'; render();
  };
}

/* Tarifa del pedido que se está armando, con todo lo elegido. */
const tarifaPedido = (cambios = {}) => tarifa(S.km, S.tipo,
  { tamano: S.tamano, urgencia: S.urgencia, vehiculo: S.tipo === 'trasteo' ? S.vehTrasteo : S.vehEnvio, ayudantes: S.ayudantes, ...cambios });

/* Trasteo en una sola pantalla: vehículo, ayudantes y qué se lleva. */
function pasoTrasteo(sh) {
  const guardar = () => {
    const d = $('#tr-desc'), n = $('#tr-notas');
    if (d) S.descripcion = d.value; if (n) S.notas = n.value;
  };
  sh.innerHTML = `
    <div class="head"><button class="back" id="b-atras" aria-label="Volver">${IC.atras('sm')}</button>
      <div class="grow"><h2>Detalles del trasteo</h2><div class="dim">${S.km} km · ${S.dur} min</div></div></div>
    ${Object.entries(TRASTEO).map(([k, v]) => `
      <button class="opt ${S.vehTrasteo === k ? 'on' : ''}" data-vtr="${k}" style="padding:12px 14px">
        <div class="ico">${IC[v.i]()}</div>
        <div class="grow"><div class="t">${v.t}</div><div class="s">${v.s}</div></div>
        <div class="p">${money(tarifaPedido({ vehiculo: k }).final)}</div></button>`).join('')}
    <div class="card" style="display:flex;align-items:center;gap:12px;margin-top:4px">
      <div class="grow"><div style="font-weight:600">Ayudantes para cargar</div><div class="dim">${money(AYUDANTE)} cada uno · hasta ${MAX_AYUDANTES}</div></div>
      <div class="stepper"><button id="ay-menos" aria-label="Un ayudante menos">−</button>
        <div class="num" style="width:34px;display:grid;place-items:center;font-size:20px;font-weight:700">${S.ayudantes}</div>
        <button id="ay-mas" aria-label="Un ayudante más">+</button></div>
    </div>
    <div class="field" style="margin-top:12px"><label for="tr-desc">¿Qué vas a mover?</label>
      <input id="tr-desc" class="input" placeholder="Ej: refrigeradora, cama, 10 cajas" value="${esc(S.descripcion)}"></div>
    <div class="field"><label for="tr-notas">Nota para el conductor (opcional)</label>
      <input id="tr-notas" class="input" placeholder="Ej: tercer piso sin ascensor" value="${esc(S.notas)}"></div>
    <button class="btn primary full" id="p-seguir">Ver precio del trasteo</button>`;
  $$('#sheet [data-vtr]').forEach(b => b.onclick = () => { guardar(); S.vehTrasteo = b.dataset.vtr; render(); });
  $('#ay-menos').onclick = () => { guardar(); S.ayudantes = Math.max(0, S.ayudantes - 1); render(); };
  $('#ay-mas').onclick = () => { guardar(); S.ayudantes = Math.min(MAX_AYUDANTES, S.ayudantes + 1); render(); };
  $('#b-atras').onclick = () => { guardar(); S.paso = 'form'; render(); };
  $('#p-seguir').onclick = () => {
    guardar();
    S.descripcion = S.descripcion.trim(); S.notas = S.notas.trim();
    if (!S.descripcion) return toast('Cuéntale al conductor qué vas a mover', 'bad');
    const t = tarifaPedido();
    S.sugerido = t.final; S.precio = t.final;
    S.paso = 'precio'; render();
  };
}
const pct = d => Math.round(d * 100);
const textoParadas = n => n ? ` · ${n + 1} destinos` : '';

/* El envío se arma en tres pantallas cortas, igual que el viaje, en vez
   de un formulario largo: tamaño, cuándo sale y a quién se entrega.
   Elegir una opción avanza sola a la siguiente. */
const PASOS_ENVIO = ['tamano', 'urgencia', 'datos'];
function pasoEnvio(sh) {
  const paso = PASOS_ENVIO.includes(S.pasoEnvio) ? S.pasoEnvio : 'tamano';
  const i = PASOS_ENVIO.indexOf(paso);
  const barra = `<div class="pasos">${PASOS_ENVIO.map((_, n) => `<i class="${n <= i ? 'on' : ''}"></i>`).join('')}</div>`;
  const irA = p => { S.pasoEnvio = p; render(); $('#sheet').scrollTop = 0; };

  /* Con valores fuera de la lista (una sesión vieja, un dato tocado a mano)
     esto reventaba y dejaba el panel en blanco. Ahora cae al valor por
     defecto en vez de tumbar la pantalla. */
  const resumen = () => {
    const t = TAMANOS[S.tamano] || TAMANOS.pequeno;
    const u = urgDe(S.urgencia);
    const partes = [vehDe(S.vehEnvio).t, t.t];
    if (i >= 2) partes.push(u.t.toLowerCase());
    return `<div class="resumen-envio">${IC[t.i]('sm')}
      <span class="grow">${partes.join(' · ')}</span>
      <button id="env-editar">Cambiar</button></div>`;
  };

  if (paso === 'tamano') {
    sh.innerHTML = `
      <div class="head"><button class="back" id="b-atras" aria-label="Volver">${IC.atras('sm')}</button>
        <div class="grow"><h2>¿Qué tamaño tiene?</h2></div></div>
      ${barra}
      <div class="segmented" id="env-veh" style="margin-bottom:10px" role="group" aria-label="Vehículo del envío">
        ${Object.entries(VEHICULOS).map(([k, v]) => `<button data-veh="${k}" class="${(S.vehEnvio || 'carro') === k ? 'on' : ''}">${IC[v.i]('sm')}${v.t}</button>`).join('')}
      </div>
      ${Object.entries(TAMANOS).map(([k, v]) => `
        <button class="opt ${S.tamano === k ? 'on' : ''}" data-tam="${k}" style="padding:12px 14px">
          <div class="ico">${IC[v.i]()}</div>
          <div class="grow"><div class="t">${v.t}</div><div class="s">${v.s}</div></div>
          <div class="p">${money(tarifaPedido({ tamano: k, urgencia: 'urgente' }).final)}<small style="color:var(--dim)">urgente</small></div></button>`).join('')}`;
    $$('#sheet [data-veh]').forEach(b => b.onclick = () => { S.vehEnvio = b.dataset.veh; render(); });
    $$('#sheet [data-tam]').forEach(b => b.onclick = () => { S.tamano = b.dataset.tam; irA('urgencia'); });
    $('#b-atras').onclick = () => { S.paso = 'form'; render(); };
    return;
  }

  if (paso === 'urgencia') {
    sh.innerHTML = `
      <div class="head"><button class="back" id="b-atras" aria-label="Volver">${IC.atras('sm')}</button>
        <div class="grow"><h2>¿Para cuándo?</h2></div></div>
      ${barra}
      ${resumen()}
      ${Object.entries(URGENCIAS).map(([k, u]) => {
        const t = tarifaPedido({ urgencia: k });
        return `<button class="opt ${S.urgencia === k ? 'on' : ''}" data-urg="${k}">
          <div class="ico">${IC[u.i]()}</div>
          <div class="grow"><div class="t">${u.t}</div><div class="s">${u.s}</div></div>
          <div class="p">${money(t.final)}${t.desc ? `<small>−${pct(t.desc)}%</small>` : ''}</div>
        </button>`;
      }).join('')}`;
    $$('#sheet [data-urg]').forEach(b => b.onclick = () => { S.urgencia = b.dataset.urg; irA('datos'); });
    $('#env-editar').onclick = () => irA('tamano');
    $('#b-atras').onclick = () => irA('tamano');
    return;
  }

  /* Quien recibe y su celular van en la misma fila: son un solo dato y
     así el formulario entra sin desplazar, que es lo que deja ver el mapa.
     El "Paso 3 de 3" escrito sobraba, la barra de arriba ya lo dice. */
  sh.innerHTML = `
    <div class="head"><button class="back" id="b-atras" aria-label="Volver">${IC.atras('sm')}</button>
      <div class="grow"><h2>¿Quién recibe?</h2></div></div>
    ${barra}
    ${resumen()}
    <div class="field"><label for="desc">¿Qué contiene?</label>
      <input id="desc" class="input" placeholder="Documentos, repuesto, comida..." value="${esc(S.descripcion)}"></div>
    <div class="row">
      <div class="field"><label for="dest">Quien recibe</label>
        <input id="dest" class="input" placeholder="Ana Pérez" value="${esc(S.destinatario)}"></div>
      <div class="field"><label for="dtel">Su celular</label>
        <input id="dtel" class="input" inputmode="tel" maxlength="10" placeholder="09..." value="${esc(S.destTel)}"></div>
    </div>
    <div class="field"><label for="notas-env">Nota para el conductor (opcional)</label>
      <input id="notas-env" class="input" placeholder="Ej: dejarlo en recepción" value="${esc(S.notas)}"></div>
    <button class="btn primary full" id="p-seguir" style="margin-top:2px">Ver precio del envío</button>`;
  $('#env-editar').onclick = () => irA('urgencia');
  $('#b-atras').onclick = () => irA('urgencia');
  $('#p-seguir').onclick = () => {
    S.descripcion = $('#desc').value.trim();
    S.destinatario = $('#dest').value.trim();
    S.destTel = $('#dtel').value.trim();
    S.notas = $('#notas-env').value.trim();
    if (!S.descripcion) return toast('Escribe qué contiene el paquete', 'bad');
    if (!S.destinatario) return toast('Falta el nombre de quien recibe', 'bad');
    if (!celularValido(S.destTel)) return toast('El celular de quien recibe debe tener 10 dígitos y empezar con 09', 'bad');
    const t = tarifaPedido();
    S.sugerido = t.final; S.precio = t.final;
    S.paso = 'precio'; render();
  };
}

function pasoPrecio(sh) {
  const t = tarifaPedido();
  if (S.tipo === 'paquete' || S.tipo === 'trasteo') return pasoPrecioFijo(sh, t);
  const minPermitido = t.minPermitido;
  if (S.precio < minPermitido) S.precio = t.final;
  const dif = S.precio - t.final;
  sh.innerHTML = `
    <div class="head"><button class="back" id="b-atras">←</button><div class="grow">
      <h2>Ofrece tu precio</h2><div class="dim">Los conductores cerca aceptan o te contraofertan</div></div></div>
    <div class="price-hero">
      <div class="amount">$${S.precio.toFixed(2)}</div>
      <div class="stepper"><button id="pr-menos">−</button><button id="pr-mas">+</button></div>
    </div>
    <div class="card" style="display:flex;align-items:center;gap:12px;padding:10px 12px">
      <div style="flex:1;min-width:0;font-weight:600">Asignar al primero que acepte</div>
      <button class="switch ${S.auto ? 'on' : ''}" id="sw-auto" aria-label="Asignar al primero que acepte"><i></i></button>
    </div>
    <!-- Recorrido, pasajeros y pago en una línea: antes eran tres filas -->
    <div class="resumen-linea">${IC.ruta('sm')}<span>${S.km} km · ${S.dur} min${textoParadas(S.paradas.length)} · ${S.pasajeros} ${S.pasajeros === 1 ? 'pasajero' : 'pasajeros'} · Efectivo o transferencia</span></div>
    ${cajaCupon(S.precio)}
    <button class="btn primary full" id="p-publicar" style="margin-top:10px">Buscar conductor por ${money(S.precio)}</button>`;
  $('#b-atras').onclick = () => { S.paso = 'detalles'; render(); };
  /* De 5 en 5 centavos, igual que la contraoferta del conductor */
  $('#pr-menos').onclick = () => { S.precio = Math.max(minPermitido, +(S.precio - PASO_PRECIO).toFixed(2)); render(); };
  $('#pr-mas').onclick = () => { S.precio = +(S.precio + PASO_PRECIO).toFixed(2); render(); };
  $('#sw-auto').onclick = () => { S.auto = !S.auto; render(); };
  $('#p-publicar').onclick = publicar;
  armarCupon();
}

function pasoPrecioFijo(sh, t) {
  S.precio = t.final;
  if (S.tipo === 'trasteo') {
    const v = TRASTEO[S.vehTrasteo] || TRASTEO.camioneta;
    sh.innerHTML = `
      <div class="head"><button class="back" id="b-atras">←</button><div class="grow">
        <h2>Precio del trasteo</h2><div class="dim">Tarifa fija, sin negociar</div></div></div>
      <div class="price-hero"><div class="amount">$${t.final.toFixed(2)}</div></div>
      <div class="card oculta-compacta">
        <div class="kv"><span class="k">Recorrido</span><span class="v">${S.km} km · ${S.dur} min${textoParadas(S.paradas.length)}</span></div>
        <div class="kv"><span class="k">Vehículo</span><span class="v">${v.t}</span></div>
        <div class="kv"><span class="k">Ayudantes</span><span class="v">${S.ayudantes ? S.ayudantes + ' · ' + money(S.ayudantes * AYUDANTE) : 'Ninguno'}</span></div>
        <div class="kv"><span class="k">Carga</span><span class="v">${esc(S.descripcion)}</span></div>
        <div class="kv"><span class="k">Pago</span><span class="v">Efectivo o transferencia</span></div>
      </div>
      ${cajaCupon(t.final)}
      <button class="btn primary full" id="p-publicar" style="margin-top:12px">Pedir trasteo por ${money(t.final)}</button>`;
    $('#b-atras').onclick = () => { S.paso = 'detalles'; render(); };
    $('#p-publicar').onclick = publicar;
    armarCupon();
    return;
  }
  sh.innerHTML = `
    <div class="head"><button class="back" id="b-atras">←</button><div class="grow">
      <h2>Precio del envío</h2><div class="dim">Tarifa fija, sin negociar</div></div></div>
    <div class="price-hero">
      <div class="amount">$${t.final.toFixed(2)} ${t.desc ? `<span>${money(t.bruto)}</span>` : ''}</div>
      ${t.desc ? `<span class="badge ok">−${pct(t.desc)}%</span>` : ''}
    </div>
    <div class="card oculta-compacta">
      <div class="kv"><span class="k">Recorrido</span><span class="v">${S.km} km · ${S.dur} min${textoParadas(S.paradas.length)}</span></div>
      <div class="kv"><span class="k">Vehículo</span><span class="v">${vehDe(S.vehEnvio).t}</span></div>
      <div class="kv"><span class="k">Tamaño</span><span class="v">${TAMANOS[S.tamano].t}</span></div>
      <div class="kv"><span class="k">Entrega</span><span class="v">${urgDe(S.urgencia).t}</span></div>
      <div class="kv"><span class="k">Plazo de entrega</span><span class="v">${textoPlazoUrgencia(S.urgencia)}</span></div>
      <div class="kv"><span class="k">Descuento por esperar</span><span class="v">${t.desc ? `−${pct(t.desc)}% (${money(t.bruto - t.final)})` : 'Sin descuento'}</span></div>
      <div class="kv"><span class="k">Total a pagar</span><span class="v">${money(t.final)}</span></div>
    </div>
    ${cajaCupon(t.final)}
    <button class="btn primary full" id="p-publicar" style="margin-top:12px">Pedir envío por ${money(t.final)}</button>`;
  $('#b-atras').onclick = () => { S.pasoEnvio = 'datos'; S.paso = 'detalles'; render(); };
  $('#p-publicar').onclick = publicar;
  armarCupon();
}

/* ============================================================
   Límite de búsqueda (7 min) y datos del pedido que se conservan
   ============================================================ */
function textoCuenta(s) {
  const ms = BUSQUEDA_MAX_MS - (Date.now() - new Date(s.creado_en || Date.now()));
  if (ms <= 0) return 'Cerrando la búsqueda...';
  const m = Math.floor(ms / 60000), sg = Math.floor(ms % 60000 / 1000);
  return `Buscamos hasta 7 min · quedan ${m}:${String(sg).padStart(2, '0')}`;
}
/* Vuelve a poner en el formulario los puntos y datos de una solicitud
   (cancelada o sin conductor) para pedirla de nuevo o cambiar algo. */
function restaurarPedido(s) {
  const pt = (lat, lng, texto) => ({ lat: +lat, lng: +lng, texto: texto || '' });
  S.tipo = esTrasteo(s) ? 'trasteo' : s.tipo === 'paquete' ? 'paquete' : 'viaje';
  if (S.tipo === 'trasteo') { S.vehTrasteo = s.vehiculo; S.ayudantes = +s.ayudantes || 0; }
  S.origen = pt(s.origen_lat, s.origen_lng, s.origen_texto);
  S.destino = pt(s.destino_lat, s.destino_lng, s.destino_texto);
  S.paradas = paradasDe(s).map(q => pt(q.lat, q.lng, q.texto));
  S.ultimoPunto = S.destino;
  S.notas = s.notas || '';
  if (S.tipo === 'viaje') {
    S.pasajeros = +s.pasajeros || 1;
    S.auto = !!s.auto_asignar;
    S.precioPrevio = { precio: +s.precio_ofrecido, km: +s.distancia_km || kmTramos(puntosPedido()) };
  } else {
    S.descripcion = s.descripcion || '';
    S.destinatario = s.destinatario || '';
    S.destTel = s.destinatario_tel || '';
    if (s.tamano) S.tamano = s.tamano;
    if (s.urgencia) S.urgencia = s.urgencia;
    if (!esTrasteo(s)) S.vehEnvio = s.vehiculo === 'moto' ? 'moto' : 'carro';
  }
  S.km = kmTramos(puntosPedido()); S.dur = minRuta(S.km);
}
function volverConDatos(s, msg) {
  resetViaje();
  restaurarPedido(s);
  S.paso = 'form';
  mapa.firma = null;
  if (msg) toast(msg);
  setVista('inicio');
}
/* Ventana "Ningún conductor disponible", con los datos ya puestos */
function sinConductor(s) {
  if (sinConductor.visto[s.id]) return;
  sinConductor.visto[s.id] = true;
  if (leerLocal('ultima_busqueda') === s.id) guardarLocal('ultima_busqueda', '');
  volverConDatos(s);
  avisar('Ningún conductor disponible', 'Nadie tomó tu solicitud en 7 minutos. Intenta de nuevo', 'mensaje', `sinconductor:${s.id}`);
  encolarAviso((cap, cerrar) => {
    const envio = s.tipo === 'paquete';
    cap.innerHTML = `<div class="caja" role="dialog" aria-modal="true" aria-labelledby="sc-t"><div class="cuerpo">
      <div class="etq">${IC.reloj('sm')}Pasaron 7 minutos</div>
      <h2 id="sc-t">Ningún conductor disponible</h2>
      <div class="txt">Nadie tomó tu ${queEs(s)} a ${esc(s.destino_texto || 'tu destino')}. Dejamos tus puntos y datos listos: puedes intentarlo de nuevo${envio ? '' : ' o subir un poco el precio'}.</div>
      <button class="btn primary full" id="sc-ok">Intentar de nuevo</button>
      <button class="btn ghost full" id="sc-x">Cerrar</button>
    </div></div>`;
    $('#sc-ok').onclick = () => { cerrar(); volverConDatos(s); };
    $('#sc-x').onclick = cerrar;
  });
}
sinConductor.visto = {};
async function expirarBusqueda(s) {
  if (expirarBusqueda.en[s.id]) return;
  expirarBusqueda.en[s.id] = true;
  S.propios.add(s.id + ':cancelado');
  try {
    const cerrada = await S.api.expirarSolicitud(s.id);
    if (!cerrada) {
      /* un conductor la tomó justo a tiempo: el monitor trae el cambio */
      if (S.subActivos && S.subActivos.refrescar) S.subActivos.refrescar();
      return;
    }
  } catch (e) { expirarBusqueda.en[s.id] = false; return; }
  S.activos = S.activos.filter(x => x.id !== s.id);
  sincronizarSeguimiento();
  sinConductor({ ...s, estado: 'cancelado', motivo_cancelacion: MOTIVO_SIN_CONDUCTOR });
}
expirarBusqueda.en = {};
/* Cada segundo: cuenta regresiva en pantalla y cierre al llegar a 7 min */
function vigilarBusquedas() {
  clearInterval(vigilarBusquedas.t);
  vigilarBusquedas.t = setInterval(() => {
    if (!S.user || S.modo !== 'pasajero') return;
    S.activos.forEach(s => {
      if (s.estado !== 'buscando') return;
      $$(`[data-cuenta="${s.id}"]`).forEach(el => { el.textContent = textoCuenta(s); });
      if (busquedaVencida(s)) expirarBusqueda(s);
    });
  }, 1000);
}
/* La última búsqueda pudo vencer mientras la app estaba cerrada */
async function revisarBusquedaAnterior() {
  const id = leerLocal('ultima_busqueda');
  if (!id || S.activos.some(x => x.id === id)) return;
  guardarLocal('ultima_busqueda', '');
  try {
    const s = await S.api.unaSolicitud(id);
    if (s && s.estado === 'cancelado' && s.motivo_cancelacion === MOTIVO_SIN_CONDUCTOR &&
        Date.now() - new Date(s.creado_en) < 3 * 3600e3) sinConductor(s);
  } catch (e) {}
}

/* ---------- cupones ----------
   El cupón vive en la base (migracion_v11_cupones.sql): ahí se decide quién
   lo ganó, cuántas veces sirve y si ya se usó. El descuento lo asume Llevu:
   el precio del servicio no cambia, el pasajero paga menos y al conductor se
   le muestra cuánto cobrar y cuánto le completa Llevu.
   Mientras la base no tenga cupones, nada de esto aparece. */
const descuentoDe = (c, precio) => c ? Math.min(+c.tope, Math.round(+precio * +c.pct * 100) / 100) : 0;
async function cargarCupon() {
  if (!S.api || !S.user || cargarCupon.en) return;
  cargarCupon.en = true;
  try {
    const j = await S.api.cupon('cupon_estado', {});
    S.cuponInfo = j && j.hay ? j : null;
    S.cupon = (j && j.mio) || null;
  } catch (e) { S.cuponInfo = null; }
  cargarCupon.en = false;
  if (S.cuponInfo && S.vista === 'inicio' && !S.eligiendo && !cargarCupon.escribiendo()) render();
}
cargarCupon.escribiendo = () => /^(INPUT|TEXTAREA)$/.test((document.activeElement || {}).tagName || '');
/* Pantalla del precio: campo para el código o, si ya lo tiene, lo que paga */
function cajaCupon(precio) {
  if (S.cuponInfo === undefined) { cargarCupon(); return ''; }
  if (S.cupon) {
    const d = descuentoDe(S.cupon, precio);
    return `<div class="cupon-linea"><div class="grow"><b>Cupón ${esc(S.cupon.codigo)}: −${money(d)}</b><br>Pagas ${money(precio - d)} al conductor; Llevu pone el resto</div></div>`;
  }
  if (!S.cuponInfo) return '';
  return `<div class="cupon"><input id="cup-cod" class="input" placeholder="¿Tienes un cupón?" aria-label="Código del cupón" maxlength="24"
      autocomplete="off" autocapitalize="characters" spellcheck="false" value="${esc(S.cuponTxt || '')}">
    <button class="btn suave sm" id="cup-ok">Aplicar</button></div>`;
}
function armarCupon() {
  const i = $('#cup-cod'), b = $('#cup-ok');
  if (!i || !b) return;
  i.oninput = () => { S.cuponTxt = i.value; };
  i.onkeydown = e => { if (e.key === 'Enter') b.click(); };
  b.onclick = async () => {
    const codigo = i.value.trim();
    if (!codigo) return i.focus();
    b.disabled = true; b.textContent = '...';
    try {
      const j = await S.api.cupon('canjear_cupon', { p_codigo: codigo });
      if (j && j.ok) {
        S.cupon = { codigo: j.codigo, pct: j.pct, tope: j.tope }; S.cuponTxt = '';
        toast(`¡Cupón ${j.codigo} aplicado!`); sonido('aceptado');
        return render();
      }
      toast((j && j.motivo) || 'Ese cupón no es válido', 'bad');
    } catch (e) { toast('No pudimos revisar el cupón. Intenta otra vez', 'bad'); }
    b.disabled = false; b.textContent = 'Aplicar';
  };
}
/* Recién publicado el pedido, el cupón queda atado a él. Si se cancela, la
   base lo deja libre para el siguiente. */
async function usarCuponEn(s) {
  const c = S.cupon;
  for (let i = 0; i < 3; i++) {
    try {
      const j = await S.api.cupon('aplicar_cupon', { p_solicitud: s.id });
      if (j && j.ok) S.cupones[s.id] = c;
      else toast((j && j.motivo) || 'El cupón no se pudo usar en este pedido', 'bad');
      S.cupon = null; S.cuponInfo = undefined;
      if (S.vista === 'inicio' && !S.eligiendo) render();
      return;
    } catch (e) { await new Promise(ok => setTimeout(ok, 1200)); }
  }
  toast('Tu pedido salió, pero sin el cupón. Lo conservas para el siguiente', 'bad');
}
/* Cuánto paga el pasajero y cuánto pone Llevu, en cualquier tarjeta */
function lineaCupon(s) {
  if (S.cuponInfo === undefined) { cargarCupon(); return ''; }
  const c = S.cupones[s.id];
  if (c === undefined || (c && c.nada && Date.now() - c.nada > 20000)) pedirCupones(s.id);
  if (!c || c.nada) return '';
  const precio = +s.precio_final || +s.precio_ofrecido || 0, d = descuentoDe(c, precio);
  return `<div class="cupon-linea"><div class="grow">${S.modo === 'conductor'
    ? `<b>Cobra ${money(precio - d)} al pasajero.</b> Usó el cupón ${esc(c.codigo)}: Llevu te paga los otros ${money(d)}`
    : `<b>${s.estado === 'finalizado' ? 'Pagaste' : 'Pagas'} ${money(precio - d)} al conductor.</b> Tu cupón ${esc(c.codigo)} cubre ${money(d)}`}</div></div>`;
}
/* Varias tarjetas piden a la vez: se junta todo en una sola consulta */
function pedirCupones(id) {
  if (!S.cuponInfo) return;
  pedirCupones.ids.add(id);
  if (pedirCupones.t) return;
  pedirCupones.t = setTimeout(async () => {
    const ids = [...pedirCupones.ids].slice(0, 80);
    pedirCupones.ids.clear(); pedirCupones.t = null;
    try {
      const l = await S.api.cuponesDe(ids);
      ids.forEach(x => { S.cupones[x] = l.find(c => c.solicitud_id === x) || { nada: Date.now() }; });
      if (l.length && S.vista === 'inicio' && !S.eligiendo && !cargarCupon.escribiendo()) render();
    } catch (e) { ids.forEach(x => { S.cupones[x] = { nada: Date.now() }; }); }
  }, 150);
}
pedirCupones.ids = new Set();


async function publicar() {
  const t = tarifaPedido();
  const tr = S.tipo === 'trasteo';
  const d = {
    tipo: tr ? 'paquete' : S.tipo,
    vehiculo: tr ? S.vehTrasteo : S.tipo === 'paquete' ? (S.vehEnvio || 'carro') : 'carro',
    ayudantes: tr ? S.ayudantes : 0,
    paradas: S.paradas.map(p => ({ lat: +p.lat.toFixed(6), lng: +p.lng.toFixed(6), texto: p.texto || '' })),
    urgencia: tr ? 'urgente' : S.tipo === 'paquete' ? S.urgencia : null,
    tamano: tr ? 'grande' : S.tipo === 'paquete' ? S.tamano : null,
    descripcion: S.tipo !== 'viaje' ? S.descripcion : null,
    destinatario: S.tipo === 'paquete' ? S.destinatario : tr ? ((S.perfil && S.perfil.nombre) || null) : null,
    destinatario_tel: S.tipo === 'paquete' ? S.destTel : tr ? ((S.perfil && S.perfil.celular) || null) : null,
    pasajeros: S.tipo === 'viaje' ? S.pasajeros : null,
    notas: S.notas || null,
    origen_lat: S.origen.lat, origen_lng: S.origen.lng, origen_texto: S.origen.texto,
    destino_lat: S.destino.lat, destino_lng: S.destino.lng, destino_texto: S.destino.texto,
    distancia_km: S.km, duracion_min: S.dur,
    auto_asignar: S.tipo !== 'viaje' ? true : S.auto,
    precio_sugerido: t.final,
    precio_ofrecido: S.tipo !== 'viaje' ? t.final : S.precio,
    estado: 'buscando'
  };
  const btn = $('#p-publicar');
  if (btn) { btn.disabled = true; btn.textContent = 'Publicando...'; }
  try {
    const nueva = await S.api.crearSolicitud(d);
    S.activos = [...S.activos, nueva];
    S.precioPrevio = null;
    guardarLocal('ultima_busqueda', nueva.id);
    /* Listo para armar el siguiente: el destino se borra, la recogida se
       queda (lo normal es mandar varios envíos desde el mismo sitio). */
    S.destino = null; S.paradas = []; S.ultimoPunto = S.origen;
    S.descripcion = ''; S.destinatario = ''; S.destTel = ''; S.notas = ''; S.ayudantes = 0;
    enfocar(nueva);
    sincronizarSeguimiento();
    if (S.subActivos && S.subActivos.refrescar) S.subActivos.refrescar();
    if (S.cupon && t.final > 0) usarCuponEn(nueva);
  } catch (e) {
    toast(explicarError(e, 'crearSolicitud'), 'bad');
    if (btn) { btn.disabled = false; btn.textContent = 'Reintentar'; }
    if (/verifica|activa|revisi/i.test(e.message || '')) { try { await cargarPerfil(); } catch (_) {} S.paso = 'form'; render(); }
  }
}

/* Mientras el pedido abierto busca conductor se escuchan sus ofertas.
   Si es de asignación automática, la base asigna sola al primer conductor
   que acepte (trigger asignar_automatico) y el monitor lo avisa. */
function seguirSolicitud() {
  limpiarSubs();
  const id = S.solicitud.id;
  S.subs.push(S.api.onOfertas(id, lista => {
    if (!S.solicitud || S.solicitud.id !== id) return;
    const antes = S.ofertas.length;
    S.ofertas = lista;
    if (lista.length > antes && !S.solicitud.auto_asignar && S.solicitud.tipo !== 'paquete') {
      const o = lista[0];
      avisar('Tienes una oferta', `${o.conductor_nombre || 'Un conductor'} pide ${money(o.precio)}`, 'aceptado', `oferta:${o.id}`);
    }
    if (S.solicitud.estado === 'buscando' && lista.length !== antes) render();
  }));
}

function pasoEsperando(sh) {
  const s = S.solicitud;
  const fijo = s.tipo === 'paquete';
  const tr = esTrasteo(s);
  const ofs = S.ofertas.map(o => `
    <div class="card">
      <div class="offer">
        <div class="avatar">${iniciales(o.conductor_nombre)}</div>
        <div class="grow">
          <div class="t">${esc(o.conductor_nombre)} · ${o.conductor_calificacion || '5.0'}★</div>
          <div class="s">${esc(o.vehiculo_texto || 'Vehículo registrado')} · llega en ${o.eta_min || '—'} min</div>
        </div>
        <div class="price">${money(o.precio)}<small>${fijo ? 'precio fijo' : (o.precio > s.precio_ofrecido ? 'contraoferta' : 'tu precio')}</small></div>
      </div>
      <button class="btn primary full sm" data-of="${o.id}" style="margin-top:10px">${fijo ? 'Enviar con' : 'Viajar con'} ${esc((o.conductor_nombre || '').split(' ')[0])}</button>
    </div>`).join('');
  sh.innerHTML = `
    <div class="head"><button class="back" id="b-pedidos" aria-label="Mis pedidos">${IC.atras('sm')}</button>
      <div class="grow"><div class="dim">${tr ? 'Trasteo a ' + esc(s.destino_texto || '') : fijo ? 'Envío a ' + esc(s.destinatario || s.destino_texto || '') : 'Viaje a ' + esc(s.destino_texto || '')}</div></div>
      ${S.activos.length > 1 ? `<span class="badge">${S.activos.length} pedidos</span>` : ''}</div>
    <div class="wait"><div class="spin"></div>
      <div class="grow"><h3>${tr ? `Buscando ${TRASTEO[s.vehiculo].t.toLowerCase()} para tu trasteo` : fijo ? 'Buscando quién lleve tu envío' : 'Buscando conductor por ' + money(s.precio_ofrecido)}</h3>
      <div class="dim">${fijo || s.auto_asignar
        ? 'Se asigna al primer conductor que acepte' + (fijo ? ' el precio fijo de ' + money(s.precio_ofrecido) : '')
        : (S.ofertas.length ? S.ofertas.length + ' oferta(s) recibida(s)' : 'Avisando a los conductores cercanos')}</div>
      <div class="dim" data-cuenta="${s.id}" style="margin-top:4px;font-weight:600">${textoCuenta(s)}</div></div>
    </div>
    ${lineaCupon(s)}
    <div class="bar"><i></i></div>
    <div style="margin-top:14px">${ofs || `<div class="empty"><div class="big">${IC.reloj()}</div>${tr ? 'Aún nadie lo toma. Avisamos a todos los conductores con ese vehículo.' : fijo ? 'Aún nadie lo toma. Si demora, prueba con una franja de entrega más amplia.' : 'Aún nadie responde. Si demora, sube un poco tu precio.'}</div>`}</div>
    <button class="btn danger full" id="p-cancelar" style="margin-top:6px">Cancelar solicitud</button>
    ${fijo && !tr && limitesPasajero().envios < MAX_ENVIOS_PASAJERO ? `<button class="btn suave full" id="p-otro">${IC.caja('sm')} Mandar otro envío mientras tanto</button>` : ''}`;
  $('#b-pedidos').onclick = desenfocar;
  const otro = $('#p-otro');
  if (otro) otro.onclick = () => { resetViaje(); S.tipo = 'paquete'; S.paso = 'form'; render(); };
  $$('#sheet [data-of]').forEach(b => b.onclick = async () => {
    const of = S.ofertas.find(o => o.id === b.dataset.of);
    b.disabled = true; b.textContent = 'Confirmando...';
    try {
      S.propios.add(of.solicitud_id + ':aceptado');
      const sol = await S.api.aceptarOferta(of);
      S.solicitud = { ...S.solicitud, ...sol };
      S.activos = S.activos.map(x => x.id === sol.id ? { ...x, ...sol } : x);
      limpiarSubs();
      sonido('aceptado');
      sincronizarSeguimiento();
      mapa.firma = null;
      render();
    } catch (e) {
      toast(RLS(e) ? 'Esa oferta ya no está disponible' : explicarError(e, 'aceptarOferta'), 'bad');
      render();
    }
  });
  $('#p-cancelar').onclick = async () => {
    /* Todavía no hay conductor asignado: no vale la pena pedir motivo */
    if (!await cancelarCon(s, 'Cancelada durante la búsqueda')) return;
    volverConDatos(s, 'Solicitud cancelada. Tus puntos y datos quedan listos por si quieres pedir de nuevo');
  };
}

const ETIQUETAS = {
  aceptado:   s => ['Conductor asignado', esTrasteo(s) ? 'Va al punto de carga' : s.tipo === 'paquete' ? 'Va por tu paquete' : 'Se dirige a recogerte'],
  en_camino:  s => ['En camino', 'Puedes seguirlo en el mapa'],
  a_bordo:    s => [esTrasteo(s) ? 'Carga a bordo' : s.tipo === 'paquete' ? 'Paquete a bordo' : 'Viaje en curso', 'Rumbo al destino'],
  finalizado: s => ['Finalizado', 'Gracias por viajar con Llevu']
};

/* Comparte los datos del viaje por WhatsApp o donde el teléfono ofrezca.
   Es lo que pide cualquiera antes de subirse a un carro de noche. */
function compartirViaje(s) {
  const txt =
    `Voy en Llevu con ${s.conductor_nombre || 'un conductor'}` +
    (s.placa ? ` (placa ${s.placa}${s.vehiculo_texto ? ', ' + s.vehiculo_texto : ''})` : '') + '.\n' +
    `Salgo de: ${s.origen_texto}\n` +
    paradasDe(s).map((q, i) => `Destino ${i + 1}: ${q.texto || `${q.lat},${q.lng}`}\n`).join('') +
    `${paradasDe(s).length ? 'Destino final' : 'Voy a'}: ${s.destino_texto}\n` +
    `Punto de recogida: https://www.google.com/maps?q=${s.origen_lat},${s.origen_lng}\n` +
    `Destino: https://www.google.com/maps?q=${s.destino_lat},${s.destino_lng}`;
  compartirTexto('Mi viaje en Llevu', txt);
}
/* Compartir con lo que tenga el teléfono (WhatsApp, Telegram, SMS...).
   En el APK lo abre Android: el WebView no trae navigator.share. */
function compartirTexto(titulo, txt) {
  if (enApp()) return nativo({ tipo: 'compartir', titulo, texto: txt });
  if (navigator.share) { navigator.share({ title: titulo, text: txt }).catch(() => {}); return; }
  try { navigator.clipboard.writeText(txt); toast('Texto copiado, pégalo en tu chat'); }
  catch (e) { window.open('https://wa.me/?text=' + encodeURIComponent(txt), '_blank', 'noopener'); }
}
/* Invitaciones: el boca a boca es lo que más usuarios y conductores trae. */
function invitar(aConductor) {
  compartirTexto('Llevu', aConductor
    ? `¿Tienes carro, moto, camioneta o camión? Gana dinero con Llevu en Quito: te conectas cuando quieras, ves el precio antes de aceptar y cobras en efectivo o por transferencia. Regístrate como conductor aquí: ${URL_CONDUCTOR}`
    : `Te recomiendo Llevu para pedir viajes, envíos y trasteos en Quito. En los viajes tú pones el precio y pagas al conductor en efectivo o por transferencia. Descárgala aquí: ${URL_WEB}`);
}

/* PIN de viaje (como Uber): el pasajero se lo dice al conductor al
   subir y el conductor lo escribe para iniciar el viaje. Así ninguno se
   sube al carro equivocado. */
const pinVisible = s => s.tipo === 'viaje' && (s.estado === 'aceptado' || s.estado === 'en_camino');
function tarjetaPin(s) {
  if (!pinVisible(s)) return '';
  const pin = S.pines[s.id];
  if (pin === undefined) cargarPin(s);
  if (pin === null) return '';
  return `<div class="card pin-viaje">
    <div class="grow"><div class="t">Tu PIN de viaje</div>
      <div class="dim">Díselo al conductor cuando subas. No lo compartas antes.</div></div>
    <div class="pin-num" data-pinviaje="${s.id}">${(pin || '····').split('').map(d => `<span>${esc(d)}</span>`).join('')}</div>
  </div>`;
}
async function cargarPin(s) {
  if (!S.api || cargarPin.pend[s.id]) return;
  cargarPin.pend[s.id] = true;
  try {
    S.pines[s.id] = await S.api.pinViaje(s.id);
    if (S.vista === 'inicio' && S.solicitud && S.solicitud.id === s.id) render();
  } catch (e) { /* sin la migración v5 no hay PIN: se reintenta al reabrir */ }
  cargarPin.pend[s.id] = false;
}
cargarPin.pend = {};

function pasoViaje(sh) {
  const s = S.solicitud;
  const par = (ETIQUETAS[s.estado] || ETIQUETAS.aceptado)(s);
  const envio = s.tipo === 'paquete';
  sh.innerHTML = `
    <div class="head"><button class="back" id="b-pedidos" aria-label="Mis pedidos">${IC.atras('sm')}</button>
      <div class="grow"><h2>${par[0]}</h2><div class="dim">${par[1]}</div></div>
      <span class="badge solid">${money(s.precio_final || s.precio_ofrecido)}</span></div>
    ${barraProgreso(s)}
    <div class="card" style="margin-top:10px">
      <div class="offer">
        <div class="avatar">${iniciales(s.conductor_nombre)}</div>
        <div class="grow"><div class="t">${esc(s.conductor_nombre || 'Conductor')} · ${s.conductor_calificacion || '5.0'}★</div>
          <div class="s">${esc(s.vehiculo_texto || 'Vehículo')} ${esc(s.placa || '')}</div></div>
        <a class="btn sm suave" href="tel:${esc(s.conductor_tel || '')}">Llamar</a>
      </div>
      <div class="dim" data-eta="${s.id}" style="margin-top:10px;text-align:center">Ubicando el vehículo...</div>
      ${envio && s.aceptado_en ? `<div style="text-align:center;margin-top:6px">${chipPlazo(s)}</div>` : ''}
    </div>
    ${tarjetaPin(s)}
    ${lineaCupon(s)}
    <div class="card"><div class="route">
      <div class="rail"><div class="l1"></div><div class="line"></div><div class="l2"></div></div>
      <div><div class="dim">Recogida</div><div style="font-weight:500">${esc(s.origen_texto)}</div></div>
      ${paradasDe(s).map((q, i) => `<div style="margin-top:8px"><div class="dim">Destino ${i + 1}</div><div style="font-weight:500">${esc(q.texto || '')}</div></div>`).join('')}
      <div style="margin-top:10px"><div class="dim">${paradasDe(s).length ? 'Destino final' : 'Destino'}${envio && !esTrasteo(s) ? ' · entrega a ' + esc(s.destinatario || '') : ''}</div><div style="font-weight:500">${esc(s.destino_texto)}</div></div>
    </div></div>
    ${tarjetaMensajes(s)}
    <div class="row" style="margin-top:10px">
      <button class="btn sm suave" id="p-compartir">Compartir ${queEs(s)}</button>
      <button class="btn sm" id="p-mapa">Ver recorrido</button>
    </div>
    <div class="row" style="margin-top:8px">
      <button class="btn sm" id="p-ayuda">Reportar un problema</button>
      <button class="btn danger sm" id="p-cancelar">Cancelar</button>
    </div>`;
  $('#b-pedidos').onclick = desenfocar;
  $('#abrir-chat').onclick = () => abrirChat(s);
  $('#p-mapa').onclick = () => modalRecorrido(s);
  $('#p-compartir').onclick = () => compartirViaje(s);
  $('#p-ayuda').onclick = () => modalNuevoTicket(s);
  pintarEta();
  $('#p-cancelar').onclick = async () => {
    if (s.estado === 'a_bordo') return toast(esTrasteo(s) ? 'Tus cosas ya van en camino. Si hay un problema, repórtalo a soporte' : envio ? 'El paquete ya va en camino. Si hay un problema, repórtalo a soporte' : 'Ya vas en camino. Si hay un problema, repórtalo a soporte', 'bad');
    if (!await cancelarCon(s)) return;
    volverConDatos(s, `${QueEs(s)} cancelado. Tus puntos y datos quedan listos por si quieres pedir de nuevo`);
  };
}

function pasoCalificar(sh, sArg) {
  const s = sArg || S.solicitud;
  const quien = S.modo === 'conductor' ? s.pasajero_nombre : s.conductor_nombre;
  sh.innerHTML = `
    <h2 style="text-align:center">Listo</h2>
    <p class="dim" style="text-align:center;margin:6px 0 0">${S.modo === 'conductor' ? 'Ganaste' : (S.cupones[s.id] && !S.cupones[s.id].nada ? 'Precio' : 'Pagaste')} ${money(s.precio_final || s.precio_ofrecido)}</p>
    ${lineaCupon(s)}
    <div class="stars" id="stars">${[1,2,3,4,5].map(n => `<button data-n="${n}">★</button>`).join('')}</div>
    <p class="dim" style="text-align:center;margin-top:-8px">¿Cómo estuvo ${esc(quien || 'el viaje')}?</p>
    <input id="cal-com" class="input" placeholder="Comentario (opcional)" style="margin:14px 0 12px">
    <div class="row">
      <button class="btn primary" id="cal-ok">Calificar</button>
      <button class="btn" id="cal-no">Ahora no</button>
    </div>`;
  let n = 0;
  $$('#stars button').forEach(b => b.onclick = () => {
    n = +b.dataset.n;
    $$('#stars button').forEach(x => x.classList.toggle('on', +x.dataset.n <= n));
  });
  const cerrar = () => {
    S.porCalificar = S.porCalificar.filter(x => x.id !== s.id);
    if (!S.porCalificar.length) {
      resetViaje(); mapa.limpiar();
      if (S.modo === 'pasajero' && !S.activos.length) { S.origen = null; S.destino = null; S.paradas = []; S.ultimoPunto = null; ubicarme(); }
    }
    mapa.firma = null;
    render();
  };
  $('#cal-ok').onclick = async () => {
    if (!n) return toast('Elige de 1 a 5 estrellas', 'bad');
    try { await S.api.calificar(s, n, $('#cal-com').value.trim()); } catch (e) {}
    toast('Gracias por calificar'); cerrar();
  };
  $('#cal-no').onclick = cerrar;
}

/* ---------- conductor ---------- */
function pintarConductor(sh) {
  if (S.porCalificar.length) return pasoCalificar(sh, S.porCalificar[0]);
  if (S.activos.length) return panelRuta(sh);
  return pasoSolicitudes(sh);
}

/* ------------------------------------------------------------------
   Ruta del conductor
   Cada servicio aporta sus paradas: recoger (si aún no lo recogió) y
   entregar/dejar. Se ordenan con el vecino más cercano, respetando que
   no se entrega nada antes de recogerlo y dando prioridad a lo que no
   puede esperar: el pasajero a bordo, los envíos con el plazo encima y
   los urgentes. Los de 5 h van al final si no quedan de paso.
   ------------------------------------------------------------------ */
const claveParada = p => p.s.id + ':' + p.tipo + (p.i != null ? ':' + p.i : '');
/* Paradas intermedias por las que el conductor ya pasó. La base no lleva
   ese avance (el servicio sigue "a bordo"), así que se recuerda en el
   teléfono del conductor. */
const paradasHechas = new Set((() => { try { return JSON.parse(leerLocal('paradas_hechas', '[]')) || []; } catch (e) { return []; } })());
function marcarParadaHecha(k) {
  paradasHechas.add(k);
  guardarLocal('paradas_hechas', JSON.stringify([...paradasHechas].slice(-200)));
}
function prioridad(p) {
  const s = p.s;
  if (s.tipo === 'viaje') return p.tipo === 'recoger' ? .45 : .25;
  const m = plazoDe(s);
  if (m != null && m <= 20) return .3;
  const u = s.urgencia || 'urgente';
  if (u === 'urgente') return .45;
  if (u === '5h') return 1.35;
  return 1;
}
function planificarParadas() {
  const pend = [];
  S.activos.filter(s => EN_CURSO.includes(s.estado)).forEach(s => {
    const A = { lat: +s.origen_lat, lng: +s.origen_lng }, B = { lat: +s.destino_lat, lng: +s.destino_lng };
    /* Cada parada va después de la anterior del mismo servicio: recoger,
       las paradas en su orden y al final la entrega. */
    let previa = null;
    if (s.estado !== 'a_bordo') pend.push(previa = { s, tipo: 'recoger', p: A });
    paradasDe(s).forEach((q, i) => {
      const x = { s, tipo: 'parada', i, p: q, tras: previa };
      if (paradasHechas.has(claveParada(x))) return;
      pend.push(previa = x);
    });
    pend.push({ s, tipo: 'entregar', p: B, tras: previa });
  });
  const orden = [];
  let aqui = S.pos;
  while (orden.length < pend.length) {
    const libres = pend.filter(x => !orden.includes(x) && (!x.tras || orden.includes(x.tras)));
    let mejor = libres[0], costo = Infinity;
    libres.forEach(x => {
      const c = (haversine(aqui, x.p) + .15) * prioridad(x);
      if (c < costo) { costo = c; mejor = x; }
    });
    orden.push(mejor);
    aqui = mejor.p;
  }
  return orden;
}
function rotuloParada(p) {
  const s = p.s, envio = s.tipo === 'paquete';
  if (esTrasteo(s)) {
    const quien = nombreCorto(s.pasajero_nombre);
    if (p.tipo === 'parada') return `Destino ${p.i + 1} · trasteo de ${quien}`;
    return p.tipo === 'recoger' ? 'Cargar el trasteo de ' + quien : 'Descargar el trasteo de ' + quien;
  }
  if (p.tipo === 'parada') return `Destino ${p.i + 1} · ${envio ? 'envío a ' + (s.destinatario || 'destinatario') : nombreCorto(s.pasajero_nombre)}`;
  if (p.tipo === 'recoger') return envio ? 'Recoger paquete de ' + nombreCorto(s.pasajero_nombre) : 'Recoger a ' + nombreCorto(s.pasajero_nombre);
  return envio ? 'Entregar a ' + (s.destinatario || 'destinatario') : 'Dejar a ' + nombreCorto(s.pasajero_nombre);
}
/* Qué botón corresponde a cada parada. Los viajes pasan por "Voy en
   camino" para que el pasajero reciba el aviso; los envíos se recogen
   directo, que el conductor puede estar cargando varios. */
const dirParada = p => p.tipo === 'recoger' ? p.s.origen_texto : p.tipo === 'parada' ? p.p.texto : p.s.destino_texto;
function accionParada(p) {
  const s = p.s, envio = s.tipo === 'paquete';
  if (p.tipo === 'parada') return s.estado === 'a_bordo' ? { t: 'Pasé por este destino', local: true } : null;
  if (p.tipo === 'recoger') {
    if (!envio && s.estado === 'aceptado') return { t: 'Voy en camino', next: 'en_camino' };
    return { t: esTrasteo(s) ? 'Terminé de cargar' : envio ? 'Recogí el paquete' : 'Recogí al pasajero', next: 'a_bordo' };
  }
  if (s.estado !== 'a_bordo') return null;
  return { t: esTrasteo(s) ? 'Terminé el trasteo' : envio ? 'Entregué el paquete' : 'Finalizar viaje', next: 'finalizado' };
}

/* El conductor escribe el PIN que le dicta el pasajero. La base lo
   compara (el conductor nunca lo ve) y recién ahí inicia el viaje. */
function pedirPinViaje(s, alIniciar) {
  const nombre = nombreCorto(s.pasajero_nombre) || 'el pasajero';
  modal(`<div class="grip"></div>
    <h2>PIN del pasajero</h2>
    <p class="dim" style="margin:6px 0 16px">Pídele a ${esc(nombre)} su PIN de 4 dígitos. Lo ve en su app. Así confirmas que es la persona correcta antes de iniciar el viaje.</p>
    <div class="pinbox" data-pin="viaje" style="margin:0 auto 6px">
      <input inputmode="numeric" maxlength="1" autocomplete="off"><input inputmode="numeric" maxlength="1" autocomplete="off"><input inputmode="numeric" maxlength="1" autocomplete="off"><input inputmode="numeric" maxlength="1" autocomplete="off">
    </div>
    <p class="fine" id="pv-err" style="text-align:center;color:var(--bad);min-height:18px;margin:8px 0 0"></p>
    <button class="btn primary full" id="pv-ok" style="margin-top:8px">Iniciar viaje</button>
    <button class="btn ghost full" id="pv-x">Cancelar</button>`);
  const ins = $$('[data-pin="viaje"] input');
  const enviar = async () => {
    const pin = leerPin('viaje');
    if (pin.length !== 4) { $('#pv-err').textContent = 'Escribe los 4 dígitos'; return; }
    const b = $('#pv-ok'); b.disabled = true; b.textContent = 'Revisando...';
    try {
      S.propios.add(s.id + ':a_bordo');
      const r = await S.api.iniciarConPin(s.id, pin);
      if (r.ok) { cerrarModal(); toast('PIN correcto. ¡Buen viaje!'); sonido('enviado'); alIniciar(); return; }
      $('#pv-err').textContent = r.motivo || 'PIN incorrecto';
      vibrar([60, 40, 60]);
      limpiarPin('viaje'); ins[0].focus();
    } catch (e) {
      $('#pv-err').textContent = /iniciar_viaje_con_pin|function|schema cache/i.test(e.message || '')
        ? 'No se pudo validar el PIN ahora. Escríbenos en Ayuda.'
        : explicarError(e, 'iniciarConPin');
    }
    b.disabled = false; b.textContent = 'Iniciar viaje';
  };
  ins.forEach((inp, i) => {
    inp.addEventListener('input', () => {
      inp.value = inp.value.replace(/\D/g, '').slice(0, 1);
      $('#pv-err').textContent = '';
      if (inp.value && ins[i + 1]) ins[i + 1].focus();
      if (leerPin('viaje').length === 4) enviar();
    });
    inp.addEventListener('keydown', e => {
      if (e.key === 'Backspace' && !inp.value && ins[i - 1]) ins[i - 1].focus();
      if (e.key === 'Enter') enviar();
    });
  });
  $('#pv-ok').onclick = enviar;
  $('#pv-x').onclick = cerrarModal;
  setTimeout(() => ins[0].focus(), 80);
}

function panelRuta(sh) {
  const paradas = planificarParadas();
  if (!paradas.length) return pasoSolicitudes(sh);
  let sel = paradas.find(p => claveParada(p) === S.paradaSel) || paradas[0];
  const idx = paradas.indexOf(sel);
  const s = sel.s, envio = s.tipo === 'paquete';
  const a = accionParada(sel);
  const km = kmRuta(S.pos, sel.p), min = minRuta(km);
  const o = otroLado(s);
  const nuevos = sinLeer(s.id);
  const dir = dirParada(sel);
  const chips = [
    `<span class="chipdato acento">${IC.billete('sm')}${money(s.precio_final || s.precio_ofrecido)}</span>`,
    esTrasteo(s) ? `<span class="chipdato">${IC[s.vehiculo]('sm')}Trasteo en ${TRASTEO[s.vehiculo].t.toLowerCase()}${s.ayudantes ? ` · ${s.ayudantes} ayudante${s.ayudantes > 1 ? 's' : ''}` : ''}</span>`
    : envio ? `<span class="chipdato">${IC.caja('sm')}${(TAMANOS[s.tamano] || {}).t || 'Envío'} · ${urgDe(s.urgencia).t}</span>`
          : `<span class="chipdato">${IC.personas('sm')}${s.pasajeros || 1} pasajero${(s.pasajeros || 1) > 1 ? 's' : ''}</span>`,
    envio && s.descripcion ? `<span class="chipdato">${IC.sobre('sm')}${esc(s.descripcion)}</span>` : '',
    paradasDe(s).length ? `<span class="chipdato">${IC.ruta('sm')}${paradasDe(s).length + 1} destinos</span>` : '',
    s.notas ? `<span class="chipdato">${IC.nota('sm')}${esc(s.notas)}</span>` : ''
  ].filter(Boolean).join('');

  sh.innerHTML = `
    <div class="head"><div class="grow"><h2>Tu ruta</h2>
      <div class="dim">${paradas.length} parada${paradas.length > 1 ? 's' : ''} · ${S.activos.length} servicio${S.activos.length > 1 ? 's' : ''} en curso</div></div>
      ${S.enLinea ? '<span class="pill live"><span class="dot"></span>En línea</span>' : ''}</div>

    <div class="parada-sig">
      <div class="top">
        <div class="parada-num ${sel.tipo}">${idx + 1}</div>
        <div class="grow" style="flex:1;min-width:0">
          <div class="quien">${esc(rotuloParada(sel))}</div>
          <div class="dim" style="font-size:12.5px">${min} min · ${km} km ${idx === 0 ? '· siguiente parada' : ''}</div>
        </div>
        ${envio ? chipPlazo(s) : ''}
      </div>
      <div class="dir"><b>${sel.tipo === 'recoger' ? 'Recogida' : sel.tipo === 'parada' ? 'Destino ' + (sel.i + 1) : (paradasDe(s).length ? 'Destino final' : 'Destino')}:</b> ${esc(dir || '')}</div>
      <div class="chipset" style="margin:0 0 10px">${chips}</div>
      ${lineaCupon(s)}
      ${sel.tipo === 'recoger' && !envio ? `<div class="aviso-pin">${IC.candado('sm')}Al recoger, pídele al pasajero su PIN de 4 dígitos para iniciar el viaje.</div>` : ''}
      ${botonWaze(sel.p, sel.tipo === 'recoger' ? 'Navegar a la recogida' : sel.tipo === 'parada' ? 'Navegar a este destino' : 'Navegar a la entrega')}
      ${a ? `<button class="btn primary full" id="c-next" style="margin-top:8px">${a.t}</button>` : ''}
      <div class="acciones">
        <button class="btn suave" id="abrir-chat" style="justify-content:flex-start;overflow:hidden">
          <span style="display:flex;flex-direction:column;align-items:flex-start;min-width:0">
            <span style="font-size:13.5px">${esc(nombreCorto(o.nombre) || 'Pasajero')}${nuevos ? ` · ${nuevos} nuevo${nuevos > 1 ? 's' : ''}` : ''}</span>
            <span style="font-size:11.5px;font-weight:500;opacity:.8">Escribir mensaje</span>
          </span>
        </button>
        <a class="iconacc" href="tel:${esc(o.tel)}" aria-label="Llamar">${IC.telefono()}</a>
        <button class="iconacc" id="c-mapa" aria-label="Ver el recorrido completo">${IC.ruta()}</button>
      </div>
      ${envio && !esTrasteo(s) && s.destinatario_tel && sel.tipo === 'entregar' ? `<a class="btn sm full" href="tel:${esc(s.destinatario_tel)}" style="margin-top:8px">Llamar a quien recibe (${esc(s.destinatario || '')})</a>` : ''}
    </div>

    ${paradas.length > 1 ? `
      <div class="sec"><h3>Todas las paradas</h3></div>
      <div class="card paradas" style="padding:2px 12px">${paradas.map((p, i) => `
        <button class="parada ${p === sel ? 'sel' : ''}" data-par="${esc(claveParada(p))}">
          <div class="parada-num ${p.tipo}">${i + 1}</div>
          <div class="grow"><div class="t">${esc(rotuloParada(p))}</div>
            <div class="s">${esc(dirParada(p) || '')}</div></div>
          ${p.s.tipo === 'paquete' ? chipPlazo(p.s) : ''}
        </button>`).join('')}</div>` : ''}

    ${textoCupo()}
    ${S.enLinea ? seccionCercanas() : `<button class="btn suave full" id="c-online" style="margin-top:10px">${IC.poder('sm')} Ponerme en línea para sumar servicios</button>`}

    <div class="row" style="margin-top:12px">
      <button class="btn sm" id="c-ayuda">Reportar un problema</button>
      <button class="btn danger sm" id="c-cancel">Cancelar este servicio</button>
    </div>`;

  $$('#sheetbody [data-par]').forEach(b => b.onclick = () => { S.paradaSel = b.dataset.par; render(); });
  $('#abrir-chat').onclick = () => abrirChat(s);
  $('#c-mapa').onclick = () => modalRecorrido(s);
  $('#c-ayuda').onclick = () => modalNuevoTicket(s);
  const on = $('#c-online'); if (on) on.onclick = alternarLinea;
  if (a) $('#c-next').onclick = async () => {
    if (a.local) {
      marcarParadaHecha(claveParada(sel));
      S.paradaSel = null; mapa.firma = null; render();
      return;
    }
    if (a.next === 'a_bordo' && s.tipo === 'viaje') return pedirPinViaje(s, () => avanzado(a.next));
    const btn = $('#c-next'); btn.disabled = true;
    try {
      S.propios.add(s.id + ':' + a.next);
      await S.api.cambiarEstado(s.id, a.next);
      avanzado(a.next);
    } catch (e) { toast(explicarError(e, 'cambiarEstado'), 'bad'); btn.disabled = false; }
  };
  /* Lo que se hace después de avanzar el estado, con o sin PIN */
  function avanzado(next) {
    if (next === 'finalizado') {
      s.precio_final = s.precio_final || s.precio_ofrecido;
      S.activos = S.activos.filter(x => x.id !== s.id);
      if (s.tipo === 'viaje') S.porCalificar.push({ ...s, estado: 'finalizado' });
      toast(`${esTrasteo(s) ? 'Trasteo terminado' : envio ? 'Envío entregado' : 'Viaje finalizado'} · ganaste ${money(s.precio_final)}`);
      sonido('enviado');
    } else {
      S.activos = S.activos.map(x => x.id === s.id ? { ...x, estado: next } : x);
    }
    S.paradaSel = null;
    sincronizarSeguimiento();
    mapa.firma = null;
    render();
  }
  $('#c-cancel').onclick = async () => {
    if (!await cancelarCon(s)) return;
    S.paradaSel = null; mapa.firma = null; render();
  };
  armarCercanas();
}

/* Tarjeta que ve el conductor.
   Cada dato aparece una sola vez. Antes el numero de pasajeros salia de
   distintivo y otra vez de chip, la urgencia igual, y el precio traia un
   "$0.31 por km recorrido" que repetia el mismo numero de otra forma: tres
   lineas para decir lo que cabe en una. Ahora la cabecera es una sola fila
   -quien pide, como paga, cuanto- y debajo solo van los datos que no caben
   ahi (que contiene, notas, a quien se entrega), que ademas se esconden con
   el panel bajo para que el mapa se lleve la pantalla.
   Las direcciones escritas siguen fuera a proposito: van rotuladas en el
   mapa, que es donde el conductor las mira. */
function tarjetaSolicitudDidi(s, idx, total) {
  const A = { lat: +s.origen_lat, lng: +s.origen_lng };
  const B = { lat: +s.destino_lat, lng: +s.destino_lng };
  const distYo = kmRuta(S.pos, A);
  const etaYo = minRuta(distYo);
  const distViaje = +s.distancia_km || kmRuta(A, B);
  const durViaje = +s.duracion_min || minRuta(distViaje);
  const esperando = S.ofertaEnviada && S.ofertaEnviada.solicitud_id === s.id;
  const esEnvio = s.tipo === 'paquete';
  const tr = esTrasteo(s);
  const precio = +s.precio_ofrecido || 0;
  const totalKm = +(distYo + distViaje).toFixed(2);
  const porKm = totalKm > 0 ? (precio / totalKm) : 0;
  const viajes = s.pasajero_viajes != null ? s.pasajero_viajes : null;
  const urg = esEnvio && !tr ? urgDe(s.urgencia) : null;

  /* Fila de cabecera: lo que decide si se toma la carrera. */
  const meta = [
    `<span class="chipdato acento">${IC.billete('sm')}Efectivo</span>`,
    tr ? (s.ayudantes ? `<span class="chipdato">${IC.personas('sm')}${s.ayudantes} ayudante${s.ayudantes > 1 ? 's' : ''}</span>` : '')
    : esEnvio
      ? (s.tamano ? `<span class="chipdato">${IC.caja('sm')}${(TAMANOS[s.tamano] || {}).t || ''}</span>` : '')
      : (s.pasajeros ? `<span class="chipdato">${IC.personas('sm')}${s.pasajeros} pasajero${s.pasajeros > 1 ? 's' : ''}</span>` : ''),
    urg ? `<span class="chipdato ${s.urgencia === 'urgente' ? 'urge' : ''}">${IC.reloj('sm')}${urg.t}</span>` : '',
    paradasDe(s).length ? `<span class="chipdato">${IC.ruta('sm')}${paradasDe(s).length + 1} destinos</span>` : ''
  ].filter(Boolean).join('');

  /* Lo que no cabe arriba. Solo se ve con el panel a media altura. */
  const extras = [
    esEnvio && s.descripcion ? `<span class="chipdato">${IC.sobre('sm')}${esc(s.descripcion)}</span>` : '',
    esEnvio && !tr && s.destinatario ? `<span class="chipdato">${IC.pin('sm')}Entregar a ${esc(s.destinatario)}</span>` : '',
    ...paradasDe(s).map((q, i) => `<span class="chipdato"><span class="num-mini">${i + 1}</span>${esc(q.texto || 'Destino ' + (i + 1))}</span>`),
    s.notas ? `<span class="chipdato">${IC.nota('sm')}${esc(s.notas)}</span>` : '',
    porKm ? `<span class="chipdato">${IC.ruta('sm')}${money(porKm)} por km · ${totalKm} km en total</span>` : ''
  ].filter(Boolean).join('');

  return `
    <div class="didi-card" id="didi-sol-card">
      ${total > 1 ? `
      <div class="didi-nav-bar">
        <button class="didi-nav-btn" id="didi-prev" ${idx <= 0 ? 'disabled' : ''} aria-label="Anterior">${IC.atras('sm')}</button>
        <div class="didi-counter">Carrera ${idx + 1} de ${total}</div>
        <button class="didi-nav-btn" id="didi-next" ${idx >= total - 1 ? 'disabled' : ''} aria-label="Siguiente" style="transform:scaleX(-1)">${IC.atras('sm')}</button>
      </div>` : ''}

      <div class="didi-top">
        <div class="didi-quien">
          <div class="didi-pax-avatar">${iniciales(s.pasajero_nombre || 'P')}</div>
          <div style="min-width:0">
            <div class="nom">${esc(s.pasajero_nombre || 'Pasajero')}</div>
            <div class="dim" style="font-size:12px;display:flex;align-items:center;gap:4px">
              <span class="estrella">${IC.estrella('sm')}</span>${(+s.pasajero_calificacion || 5).toFixed(1)}
              ${viajes != null ? ` · ${viajes} viaje${viajes === 1 ? '' : 's'}` : ''}
            </div>
          </div>
        </div>
        <div class="didi-meta">${meta}</div>
        <div class="didi-plata">
          <div class="didi-price">${money(precio)}</div>
          <div class="didi-tags">
            <span class="badge solid">${esTrasteo(s) ? IC[s.vehiculo]('sm') : esEnvio ? IC.caja('sm') : IC.carro('sm')}${esTrasteo(s) ? `Trasteo en ${TRASTEO[s.vehiculo].t.toLowerCase()}${s.ayudantes ? ` · ${s.ayudantes} ayudante${s.ayudantes > 1 ? 's' : ''}` : ''}` : esEnvio ? (s.vehiculo === 'moto' ? 'Envío en moto' : 'Envío') : 'Viaje'}</span>
          </div>
        </div>
      </div>

      <div class="tira">
        <div class="t1"><span class="marca a"></span>
          <span><span class="et">Ir a recoger</span><br><span class="vl">${etaYo} min · ${distYo} km</span></span></div>
        <div class="t1"><span class="marca b"></span>
          <span><span class="et">${tr ? 'Llevar la carga' : esEnvio ? 'Llevar el paquete' : 'Llevar al pasajero'}</span><br><span class="vl">${durViaje} min · ${distViaje} km</span></span></div>
      </div>

      ${lineaCupon(s)}
      ${esperando
        ? `<div class="wait" style="margin-top:12px"><div class="spin"></div><div class="dim">Ofertaste ${money(S.ofertaEnviada.precio)}, esperando respuesta</div></div>`
        : `<div class="didi-acciones">
            <button class="btn primary full" data-ok="${s.id}">
              ${esEnvio ? `Tomar el ${queEs(s)} por ${money(precio)}` : 'Aceptar por ' + money(precio)}
            </button>
            ${!esEnvio ? `<button class="btn suave full oculta-compacta" data-otro="${s.id}">Pedir otro precio</button>` : ''}
            ${esDespachador() && !s.liberada && S.ajustes && !S.ajustes.solicitudes_para_todos
              ? `<button class="btn full" data-liberar="${s.id}">Enviar a todos los conductores</button>`
              : esDespachador() && s.liberada ? '<p class="fine" style="margin:6px 0 0">Ya la ven todos los conductores</p>' : ''}
           </div>`}

      ${total > 1 ? `
        <div class="didi-puntos">
          ${Array.from({ length: total }).map((_, i) => `<i class="${i === idx ? 'on' : ''}"></i>`).join('')}
        </div>` : ''}
    </div>
  `;
}

function tarjetaSolicitud(s) {
  return tarjetaSolicitudDidi(s, 0, 1);
}

function pasoSolicitudes(sh) {
  const hab = estadoConductor();
  if (!hab.ok) {
    mapa.limpiarDidi();
    if (hab.identidad || hab.revision || hab.verificar) {
      sh.innerHTML = tarjetaCandado();
      armarCandado();
      return;
    }
    sh.innerHTML = `
      <div class="empty"><div class="big">${IC.reloj()}</div>
        <h3 style="margin-bottom:6px;color:var(--text)">Cuenta en revisión</h3>
        <p class="dim">${esc(hab.motivo)}</p></div>
      ${hab.sinVehiculo ? `<button class="btn primary full" id="c-veh">Registrar mi vehículo</button>` : ''}
      <button class="btn full" id="c-recargar" style="margin-top:${hab.sinVehiculo ? '10px' : '0'}">Ya me habilitaron, revisar</button>`;
    const bv = $('#c-veh'); if (bv) bv.onclick = modalVehiculo;
    $('#c-recargar').onclick = async () => { await cargarPerfil(); pintarTop(); render(); };
    return;
  }
  if (!S.enLinea) {
    mapa.limpiarDidi();
    sh.innerHTML = `
      <div class="empty"><div class="big">${IC.poder()}</div>
        <h3 style="margin-bottom:6px;color:var(--text)">Estás fuera de línea</h3>
        <p class="dim">${TRASTEO[miVehiculo()]
          ? `Ponte en línea para ver los trasteos pedidos en ${TRASTEO[miVehiculo()].t.toLowerCase()} de cualquier parte de la ciudad.`
          : miVehiculo() === 'moto'
          ? 'Ponte en línea para ver los envíos en moto de cualquier parte de la ciudad. Puedes llevar 1 envío urgente, hasta 3 envíos de 2 horas y todos los de 5 horas que quieras a la vez.'
          : `Ponte en línea para ver los viajes a menos de ${RADIO_VIAJES_KM} km de ti y los envíos de cualquier parte de la ciudad. Puedes llevar 1 viaje, 1 envío urgente, hasta 3 envíos de 2 horas y todos los de 5 horas que quieras a la vez.`}</p></div>
      <button class="btn primary full" id="c-online">Ponerme en línea</button>`;
    $('#c-online').onclick = alternarLinea;
    return;
  }
  sh.innerHTML = seccionCercanas(true);
  armarCercanas();
}

/* Tarjetas de solicitudes cercanas. Se usa sola (sin servicios) o debajo
   de la ruta, para sumar servicios mientras se trabaja. */
function seccionCercanas(sola) {
  const mias = new Set(S.activos.map(s => s.id));
  S.cercanas = (S.todasCercanas || []).filter(s => !mias.has(s.id) && (esDespachador() || cupoPara(s)));
  const total = S.cercanas.length;
  const ocultas = (S.todasCercanas || []).length - total;
  const nota = ocultas > 0 ? `<p class="fine" style="margin:6px 0 0">${ocultas} solicitud${ocultas > 1 ? 'es' : ''} oculta${ocultas > 1 ? 's' : ''} porque llegaste a tu cupo de ese tipo.</p>` : '';
  if (!total) return `
    ${sola ? `<div class="head"><div class="grow"><h2>Solicitudes cerca</h2><div class="dim">Escuchando la zona...</div></div>
      <button class="pill live" id="c-off"><span class="dot"></span>En línea</button></div>` : `<div class="sec"><h3>Sumar servicios</h3></div>`}
    <div class="empty" style="padding:${sola ? '' : '10px 0'}">${sola ? '<div class="spin" style="margin:0 auto 12px"></div>' : ''}Sin solicitudes por ahora. Te avisamos apenas alguien publique una carrera o envío.</div>${nota}`;
  S.cercanaIdx = Math.max(0, Math.min(S.cercanaIdx || 0, total - 1));
  return `${sola ? '' : '<div class="sec"><h3>Sumar servicios</h3><span class="dim">de paso en tu ruta</span></div>'}
    ${tarjetaSolicitudDidi(S.cercanas[S.cercanaIdx], S.cercanaIdx, total)}${nota}`;
}
function armarCercanas() {
  const off = $('#c-off'); if (off) off.onclick = alternarLinea;
  $$('#sheetbody [data-liberar]').forEach(b => b.onclick = async () => {
    b.disabled = true; b.textContent = 'Enviando...';
    try {
      await S.api.liberarSolicitud(b.dataset.liberar);
      const x = (S.todasCercanas || []).find(q => q.id === b.dataset.liberar);
      if (x) x.liberada = true;
      toast('Listo: ahora la ven todos los conductores');
      render();
    } catch (e) { toast(e.message || 'No se pudo enviar', 'bad'); b.disabled = false; b.textContent = 'Enviar a todos los conductores'; }
  });
  const total = S.cercanas.length;
  if (!total || !$('#didi-sol-card')) return;
  // Navegación por la lista (flechas anterior / siguiente)
  const prevBtn = $('#didi-prev');
  const nextBtn = $('#didi-next');
  if (prevBtn) prevBtn.onclick = () => {
    if (S.cercanaIdx > 0) {
      S.cercanaIdx--;
      render();
    }
  };
  if (nextBtn) nextBtn.onclick = () => {
    if (S.cercanaIdx < total - 1) {
      S.cercanaIdx++;
      render();
    }
  };

  // Soporte de deslizamiento táctil (swipe izquierda / derecha)
  const cardEl = $('#didi-sol-card');
  if (cardEl) {
    let startX = 0;
    cardEl.addEventListener('touchstart', e => { startX = e.touches[0].clientX; }, { passive: true });
    cardEl.addEventListener('touchend', e => {
      const diff = e.changedTouches[0].clientX - startX;
      if (diff > 50 && S.cercanaIdx > 0) {
        S.cercanaIdx--; render();
      } else if (diff < -50 && S.cercanaIdx < total - 1) {
        S.cercanaIdx++; render();
      }
    }, { passive: true });
  }

  $$('#sheet [data-ok]').forEach(b => b.onclick = () => {
    const sol = S.cercanas.find(x => x.id === b.dataset.ok);
    if (sol) enviarOferta(sol, sol.precio_ofrecido);
  });
  $$('#sheet [data-otro]').forEach(b => b.onclick = () => {
    const sol = S.cercanas.find(x => x.id === b.dataset.otro);
    if (sol) modalContraoferta(sol);
  });
}

function modalContraoferta(s) {
  let p = +(+s.precio_ofrecido + .25).toFixed(2);
  modal(`<div class="grip"></div>
    <h2>Tu contraoferta</h2>
    <p class="dim" style="margin:6px 0 14px">${esc(s.pasajero_nombre || 'El pasajero')} ofrece ${money(s.precio_ofrecido)} por ${s.distancia_km} km</p>
    <div class="price-hero"><div class="amount" id="co-n">$${p.toFixed(2)}</div>
      <div class="stepper"><button id="co-menos">−</button><button id="co-mas">+</button></div></div>
    <div class="row">
      <button class="btn primary" id="co-ok">Enviar oferta</button>
      <button class="btn" id="co-x">Cancelar</button>
    </div>`);
  const pinta = () => $('#co-n').textContent = '$' + p.toFixed(2);
  $('#co-menos').onclick = () => { p = Math.max(1.50, +(p - PASO_PRECIO).toFixed(2)); pinta(); };
  $('#co-mas').onclick = () => { p = +(p + PASO_PRECIO).toFixed(2); pinta(); };
  $('#co-x').onclick = cerrarModal;
  $('#co-ok').onclick = () => { cerrarModal(); enviarOferta(s, p); };
}

/* Motivos por los que la base puede rechazar una oferta. Se revisan aquí
   antes de mandarla para que el conductor lea qué le falta en vez del
   "new row violates row-level security policy for table ofertas" de
   Postgres, que además tapaba el motivo real. */
async function puedoOfertar(s) {
  const hab = estadoConductor();
  if (!hab.ok) { toast(hab.motivo, 'bad'); if (hab.sinVehiculo) modalVehiculo(); return false; }
  if (s.pasajero_id && S.user && s.pasajero_id === S.user.id) {
    toast('Esa solicitud es tuya: no puedes tomarla como conductor', 'bad');
    return false;
  }
  /* La lista se refresca cada 10 s: en ese hueco la carrera ya pudo irse. */
  let viva = s;
  try { viva = (await S.api.estadoDeSolicitud(s.id)) || s; } catch (e) {}
  if (viva.estado !== 'buscando') {
    toast('Esa solicitud ya fue tomada por otro conductor', 'bad');
    S.cercanas = S.cercanas.filter(x => x.id !== s.id);
    S.cercanaIdx = Math.max(0, Math.min(S.cercanaIdx, S.cercanas.length - 1));
    render();
    return false;
  }
  return true;
}

async function enviarOferta(s, precio) {
  if (!cupoPara(s)) {
    return toast(s.tipo === 'viaje'
      ? 'Ya llevas un viaje: termínalo antes de aceptar otro pasajero'
      : 'Llegaste al máximo de envíos de este tipo. Entrega uno antes de sumar otro', 'bad');
  }
  if (!await puedoOfertar(s)) return;
  const eta = minRuta(kmRuta(S.pos, { lat: s.origen_lat, lng: s.origen_lng }));
  try {
    await S.api.crearOferta(s, precio, eta);
    S.ofertaEnviada = { solicitud_id: s.id, precio };
    /* Si la solicitud es de asignación automática la base ya la asignó:
       se relee la lista de inmediato en vez de esperar al siguiente ciclo. */
    try {
      const l = await S.api.misActivos('conductor');
      if (l.some(x => x.id === s.id)) {
        S.propios.add(s.id + ':aceptado');
        S.activos = l;
        S.ofertaEnviada = null;
        S.cercanas = S.cercanas.filter(x => x.id !== s.id);
        sonido('aceptado'); vibrar(RING_VIBRA);
        toast(`${QueEs(s)} asignado. Ya está en tu ruta`);
        sincronizarSeguimiento();
        mapa.firma = null;
        return render();
      }
    } catch (e) {}
    toast(`Oferta de ${money(precio)} enviada. Te avisamos si la aceptan`);
    /* Oferta pendiente (el pasajero elige): si otro se la lleva o se cancela
       se avisa; si me la aceptan, el monitor de servicios la trae. */
    const id = s.id;
    const quitar = S.api.onSolicitud(id, sol => {
      if (sol.estado === 'buscando') return;
      if (sol.conductor_id !== S.user.id && S.ofertaEnviada && S.ofertaEnviada.solicitud_id === id) {
        S.ofertaEnviada = null;
        toast(sol.estado === 'cancelado' ? 'El pasajero canceló esa solicitud' : 'Esa solicitud se la llevó otro conductor');
        render();
      }
      unsub(quitar);
      S.subsOferta = S.subsOferta.filter(f => f !== quitar);
    });
    S.subsOferta.push(quitar);
    render();
  } catch (e) {
    if (RLS(e)) {
      /* El perfil que tiene la app puede estar viejo (o venir del respaldo
         local): se relee de la base para que la pantalla diga la verdad. */
      toast('La base no te deja tomar esta carrera. Revisando tu cuenta...', 'bad');
      try { await cargarPerfil(); } catch (_) {}
      const hab = estadoConductor();
      if (!hab.ok) toast(hab.motivo, 'bad');
      else toast('No pudiste tomar esta solicitud. Prueba con otra; si vuelve a pasar, escríbenos en Ayuda', 'bad');
      pintarTop(); render();
      return;
    }
    toast(explicarError(e, 'crearOferta'), 'bad');
  }
}

/* ---------- recorrido completo ---------- */
function modalRecorrido(s, conAcciones = false) {
  const A = { lat: s.origen_lat, lng: s.origen_lng };
  const B = { lat: s.destino_lat, lng: s.destino_lng };
  const soyConductor = S.modo === 'conductor';
  const fijo = s.tipo === 'paquete';
  const k1 = kmRuta(S.pos, A), m1 = minRuta(k1);
  const k2 = +s.distancia_km || kmRuta(A, B), m2 = +s.duracion_min || minRuta(k2);
  const tramo = (km, min) => `${km} km<br><span class="dim" style="font-family:Inter;font-weight:400">${min} min</span>`;

  modal(`<div class="grip"></div>
    <div style="display:flex;align-items:baseline;gap:8px;margin-bottom:10px">
      <h2>Recorrido</h2>
      <div class="dim" style="flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${QueEs(s)} de ${esc(s.pasajero_nombre || 'un pasajero')}</div>
    </div>
    <div class="mapabox">
      <div id="map2" style="position:absolute;inset:0"></div>
      <button class="fab cerrar" id="rc-x" title="Cerrar">✕</button>
      <button class="fab yo" id="rc-yo" title="Centrar el mapa">
        <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="9"/><path d="M12 1v3M12 20v3M1 12h3M20 12h3"/></svg>
      </button>
    </div>
    <div class="card plano" style="margin-top:12px">
      ${soyConductor ? `<div class="leg"><div class="n">1</div>
        <div class="grow"><div style="font-weight:600">Ir a recoger</div><div class="dim">${esc(s.origen_texto)}</div>
          ${botonesNav(S.pos, A)}</div>
        <div class="v" id="leg1">${tramo(k1, m1)}</div></div>` : ''}
      <div class="leg"><div class="n">${soyConductor ? '2' : '1'}</div>
        <div class="grow"><div style="font-weight:600">${esTrasteo(s) ? 'Llevar la carga' : fijo ? 'Llevar el paquete' : 'Llevar al pasajero'}</div>
          ${paradasDe(s).map((q, i) => `<div class="dim"><span class="num-mini">${i + 1}</span>${esc(q.texto || 'Destino ' + (i + 1))}</div>`).join('')}
          <div class="dim">${esc(s.destino_texto)}</div>
          ${soyConductor ? botonesNav(A, B) : ''}</div>
        <div class="v" id="leg2">${tramo(k2, m2)}</div></div>
      <div class="leg"><div class="n">Σ</div>
        <div class="grow"><div style="font-weight:600">Total desde donde estás</div>
          <div class="dim">${soyConductor ? 'Recogida más entrega' : 'Trayecto contratado'}</div></div>
        <div class="v" id="legT">${tramo(soyConductor ? +(k1 + k2).toFixed(2) : k2, soyConductor ? m1 + m2 : m2)}</div></div>
      <div class="leg"><div class="n">$</div>
        <div class="grow"><div style="font-weight:600">${soyConductor ? 'Recibes' : 'Pagas'}</div>
          <div class="dim">${fijo ? `Precio fijo del ${queEs(s)}` : 'Efectivo al terminar'}</div></div>
        <div class="v">${money(s.precio_final || s.precio_ofrecido)}</div></div>
    </div>
    ${conAcciones ? `<div class="row" style="margin-top:10px">
        <button class="btn primary" id="rc-ok">Aceptar ${money(s.precio_ofrecido)}</button>
        ${fijo ? '' : `<button class="btn" id="rc-otro">Ofertar otro</button>`}
      </div>` : ''}`);

  setTimeout(async () => {
    if (!$('#map2')) return;
    mapaSec = L.map('map2', { zoomControl: false }).setView([A.lat, A.lng], 14);
    mapaSec.attributionControl.setPrefix(false);
    if (NATIVO.hay()) {
      document.documentElement.classList.add('nativo-sec');
      new CapaNativa().addTo(mapaSec);
      /* la ventana se desplaza con el dedo: el mapa de atrás la sigue */
      const caja = $('#map2').closest('.box'), sec = mapaSec;
      if (caja) caja.addEventListener('scroll', () => { if (mapaSec === sec) sec.fire('move'); }, { passive: true });
    } else {
      if (enApp() && !GT.apagado && !TES.leer(GT.variante()))
        await Promise.race([TES.pedir(GT.variante()).catch(() => {}), new Promise(ok => setTimeout(ok, 2500))]);
      if (!mapaSec) return;
      capaBase().addTo(mapaSec);
    }
    const ico = (h, t = 22) => L.divIcon({ className: 'mk', html: h, iconSize: [t, t], iconAnchor: [t / 2, t / 2] });
    const capas = [];

    const viaje = await rutaMulti(puntosDe(s));
    if (!mapaSec) return;
    capas.push(L.polyline(viaje.pts, { color: CONTRA(), weight: 9 }).addTo(mapaSec));
    capas.push(L.polyline(viaje.pts, { color: AZUL(), weight: 5, lineJoin: 'round' }).addTo(mapaSec));
    if ($('#leg2')) $('#leg2').innerHTML = tramo(viaje.km, viaje.min);

    let ida = null;
    if (soyConductor) {
      ida = await rutaReal(S.pos, A);
      if (!mapaSec) return;
      capas.push(L.polyline(ida.pts, { color: '#8FB4FF', weight: 5, dashArray: '7 9' }).addTo(mapaSec));
      capas.push(L.marker([S.pos.lat, S.pos.lng], { icon: ico('<div class="car">' + IC[miVehiculo()]() + '</div>', 36) }).addTo(mapaSec));
      if ($('#leg1')) $('#leg1').innerHTML = tramo(ida.km, ida.min);
    }
    if ($('#legT')) {
      const km = soyConductor ? +(ida.km + viaje.km).toFixed(2) : viaje.km;
      const min = soyConductor ? ida.min + viaje.min : viaje.min;
      $('#legT').innerHTML = tramo(km, min);
    }

    capas.push(L.marker([A.lat, A.lng], { icon: ico('<div class="pt"></div>') }).addTo(mapaSec).bindTooltip('Recogida'));
    capas.push(L.marker([B.lat, B.lng], { icon: ico('<div class="pt hollow"></div>') }).addTo(mapaSec).bindTooltip(paradasDe(s).length ? 'Destino final' : 'Entrega'));
    paradasDe(s).forEach((q, i) => capas.push(L.marker([q.lat, q.lng], { icon: ico(`<div class="num-parada parada chica">${i + 1}</div>`) })
      .addTo(mapaSec).bindTooltip(`Destino ${i + 1}${q.texto ? ': ' + esc(q.texto) : ''}`)));
    const grupo = L.featureGroup(capas);
    mapaSec.fitBounds(grupo.getBounds(), { padding: [40, 40] });
    setTimeout(() => { if (mapaSec) mapaSec.invalidateSize(); }, 140);
  }, 90);

  $('#rc-x').onclick = cerrarModal;
  $('#rc-yo').onclick = () => {
    if (!mapaSec) return;
    const ref = S.modo === 'conductor' ? S.pos : A;
    mapaSec.setView([ref.lat, ref.lng], 16, { animate: true });
  };
  if (conAcciones) {
    $('#rc-ok').onclick = () => { cerrarModal(); enviarOferta(s, s.precio_ofrecido); };
    const b = $('#rc-otro'); if (b) b.onclick = () => { cerrarModal(); modalContraoferta(s); };
  }
}

/* ---------- actividad ---------- */
const montoDe = x => +x.precio_final || +x.precio_ofrecido || 0;

async function pintarActividad(sh) {
  sh.innerHTML = `
    <h2 style="margin-bottom:12px">Actividad</h2>
    <div class="card">${[1, 2, 3].map(() =>
      `<div class="skel-row"><div class="c skel"></div>
        <div class="grow" style="flex:1"><div class="l skel" style="width:65%"></div>
        <div class="l skel" style="width:40%;margin-top:7px"></div></div></div>`).join('')}</div>`;
  let h = [];
  try { h = await S.api.historial(); } catch (e) { toast('No se pudo cargar el historial', 'bad'); }
  if (S.vista !== 'actividad') return;
  S.historial = h;
  const hechos = h.filter(x => x.estado === 'finalizado');
  const total = hechos.reduce((a, b) => a + montoDe(b), 0);
  const hoy = new Date().toDateString();
  const totalHoy = hechos
    .filter(x => new Date(x.creado_en).toDateString() === hoy)
    .reduce((a, b) => a + montoDe(b), 0);
  sh.innerHTML = `
    <h2 style="margin-bottom:12px">Actividad</h2>
    <div class="stats">
      <div class="stat"><div class="n">${hechos.length}</div><div class="l">Servicios</div></div>
      <div class="stat"><div class="n">${money(total)}</div><div class="l">${S.modo === 'conductor' ? 'Ganado' : 'Gastado'}</div></div>
      <div class="stat"><div class="n">${money(totalHoy)}</div><div class="l">Hoy</div></div>
    </div>
    ${h.length ? `<div class="card" style="padding:2px 14px">${h.map((x, i) => `
      <button class="rowbtn" data-h="${i}">
        <div class="ico">${esTrasteo(x) ? IC[x.vehiculo]() : x.tipo === 'paquete' ? IC.caja() : IC.carro()}</div>
        <div class="grow"><div class="t">${esc(x.destino_texto || '—')}</div>
          <div class="s">${new Date(x.creado_en).toLocaleDateString('es-EC', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })} · ${x.estado === 'cancelado' ? 'cancelado' : x.distancia_km + ' km'}</div></div>
        <div class="amt">${x.estado === 'cancelado' ? '—' : money(montoDe(x))}</div>
      </button>`).join('')}</div>`
      : `<div class="empty"><div class="big">${IC.reloj()}</div>Todavía no tienes viajes ni envíos. Cuando termines uno, aparece aquí.</div>`}`;
  $$('#sheetbody [data-h]').forEach(b => b.onclick = () => modalServicio(h[+b.dataset.h]));
}

/* Detalle de un servicio del historial: repetirlo o reportarlo */
function modalServicio(x) {
  const otro = S.modo === 'conductor' ? x.pasajero_nombre : x.conductor_nombre;
  const cancelado = x.estado === 'cancelado';
  modal(`<div class="grip"></div>
    <div class="head"><div class="grow"><h2>${QueEs(x)}</h2>
      <div class="dim">${new Date(x.creado_en).toLocaleString('es-EC', { day: '2-digit', month: 'long', hour: '2-digit', minute: '2-digit' })}</div></div>
      <span class="badge ${cancelado ? 'warn' : 'ok'}">${cancelado ? 'Cancelado' : 'Finalizado'}</span></div>
    <div class="card"><div class="route">
      <div class="rail"><div class="l1"></div><div class="line"></div><div class="l2"></div></div>
      <div><div class="dim">Salida</div><div style="font-weight:500">${esc(x.origen_texto || '—')}</div></div>
      ${paradasDe(x).map((q, i) => `<div style="margin-top:8px"><div class="dim">Destino ${i + 1}</div><div style="font-weight:500">${esc(q.texto || '')}</div></div>`).join('')}
      <div style="margin-top:10px"><div class="dim">${paradasDe(x).length ? 'Destino final' : 'Llegada'}</div><div style="font-weight:500">${esc(x.destino_texto || '—')}</div></div>
    </div></div>
    <div class="card">
      <div class="kv"><span class="k">${S.modo === 'conductor' ? 'Ganaste' : 'Pagaste'}</span>
        <span class="v">${cancelado ? '—' : money(montoDe(x))}</span></div>
      <div class="kv"><span class="k">Recorrido</span><span class="v">${x.distancia_km || '—'} km · ${x.duracion_min || '—'} min</span></div>
      <div class="kv"><span class="k">${S.modo === 'conductor' ? 'Pasajero' : 'Conductor'}</span><span class="v">${esc(otro || '—')}</span></div>
      ${x.motivo_cancelacion ? `<div class="kv"><span class="k">Motivo</span><span class="v">${esc(x.motivo_cancelacion)}</span></div>` : ''}
    </div>
    ${S.modo === 'pasajero' ? `<button class="btn primary full" id="ac-rep" style="margin-top:12px">Pedirlo otra vez</button>` : ''}
    <button class="btn full" id="ac-mapa" style="margin-top:8px">Ver recorrido</button>
    <button class="btn full" id="ac-sop">Reportar un problema</button>
    <button class="btn ghost full" id="ac-x">Cerrar</button>`);
  $('#ac-x').onclick = cerrarModal;
  $('#ac-mapa').onclick = () => { cerrarModal(); modalRecorrido(x); };
  $('#ac-sop').onclick = () => { cerrarModal(); modalNuevoTicket(x); };
  const rep = $('#ac-rep');
  /* Antes se armaba a mano y un trasteo repetido salía como envío en carro.
     restaurarPedido() ya sabe reconstruir los tres tipos. */
  if (rep) rep.onclick = () => {
    cerrarModal();
    resetViaje();
    restaurarPedido(x);
    if (S.urgencia === '1h') S.urgencia = '2h';
    S.paradas = S.paradas.slice(0, MAX_PARADAS);
    S.paso = 'form';
    mapa.firma = null;
    setVista('inicio');
  };
}

/* ============================================================
   Identidad: foto del rostro y verificación diaria
   ------------------------------------------------------------
   La cámara corre dentro de la página (getUserMedia), igual en el
   navegador y en el WebView del APK. face-api detecta el rostro y la
   sonrisa (prueba de que hay una persona real frente a la cámara, no una
   foto) y saca un "descriptor" de 128 números. La comparación contra el
   rostro del registro la hace la base (registrar_verificacion), no la
   página, para que no se pueda saltar desde el navegador.
   ============================================================ */
const FACE_URL = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15';
/* Rapidez (1.6.4):
   • Los modelos (unos 8 MB, que después quedan en la caché del navegador)
     se bajan en segundo plano antes de abrir la cámara: precargarRostro()
     a quien le toca registrar su rostro o verificarse hoy, y capturar()
     los pide a la vez que la cámara en vez de después.
   • Tras bajarlos se "calientan": la primera pasada de cada red compila
     sus programas de WebGL y tardaba 1-3 s con la cámara ya abierta.
   • Mientras la persona se acomoda solo corren el detector chico y el de
     expresiones. La huella del rostro (la red pesada) se calcula una sola
     vez, del mismo cuadro que se guarda como foto. */
const FACE = { carga: null, listo: false };
const OPC_ROSTRO = f => ({
  rapida: new f.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: .5 }),
  precisa: new f.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: .5 })
});
function cargarFaceApi() {
  if (FACE.carga) return FACE.carga;
  FACE.carga = new Promise((res, rej) => {
    const sc = document.createElement('script');
    sc.src = FACE_URL + '/dist/face-api.js';
    sc.integrity = 'sha384-M5nePoB6/w/a9JhtegEibSLGiJy/+QMZZMfvcxjWVCQW/HPwrQ7i21V/Px/8AyVA';
    sc.crossOrigin = 'anonymous';
    sc.onload = async () => {
      try {
        const f = window.faceapi, M = FACE_URL + '/model';
        try { f.tf.enableProdMode(); } catch (e) {}
        await Promise.all([
          f.nets.tinyFaceDetector.loadFromUri(M),
          f.nets.faceLandmark68Net.loadFromUri(M),
          f.nets.faceRecognitionNet.loadFromUri(M),
          f.nets.faceExpressionNet.loadFromUri(M)
        ]);
        await calentarFaceApi(f);
        FACE.listo = true;
        res(f);
      } catch (e) { FACE.carga = null; rej(e); }
    };
    sc.onerror = () => { FACE.carga = null; sc.remove(); rej(new Error('No se pudo cargar el verificador facial. Revisa tu conexión')); };
    document.head.appendChild(sc);
  });
  return FACE.carga;
}
/* Una pasada de cada red sobre una imagen gris: no encuentra a nadie,
   pero deja compilado todo lo que se usa después con la cámara. */
async function calentarFaceApi(f) {
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 160;
    const x = c.getContext('2d');
    x.fillStyle = '#8a8a8a'; x.fillRect(0, 0, 160, 160);
    const o = OPC_ROSTRO(f);
    await f.detectSingleFace(c, o.rapida);
    await f.detectSingleFace(c, o.precisa);
    await f.nets.faceExpressionNet.predictExpressions(c);
    await f.nets.faceLandmark68Net.detectLandmarks(c);
    await f.nets.faceRecognitionNet.computeFaceDescriptor(c);
  } catch (e) {}
}
/* Baja el verificador cuando la app está quieta, solo a quien lo va a
   usar pronto (sin rostro registrado, o conductor sin verificar hoy) y
   nunca con el ahorro de datos del teléfono activado. */
function precargarRostro() {
  if (FACE.carga || !S.perfil || S.perfil.desdeCache) return;
  if (navigator.connection && navigator.connection.saveData) return;
  if (rostroRegistrado() && !(S.modo === 'conductor' && !verificadoHoy())) return;
  const ir = () => { if (!FACE.carga) cargarFaceApi().catch(() => {}); };
  if ('requestIdleCallback' in window) requestIdleCallback(ir, { timeout: 5000 }); else setTimeout(ir, 2500);
}

/* Un cuadro de la cámara de hasta 960 px de ancho, sin espejo: de aquí
   sale la huella del rostro y también la foto que se guarda. */
function cuadroDe(video) {
  const w = Math.min(960, video.videoWidth || 960);
  const h = Math.round(w * (video.videoHeight || 720) / (video.videoWidth || 960));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d').drawImage(video, 0, 0, w, h);
  return c;
}
/* La foto se guarda en espejo, como la persona se ve en la pantalla, en
   JPEG liviano para subirla rápido con datos móviles. */
function jpegEspejo(cuadro) {
  const c = document.createElement('canvas');
  c.width = cuadro.width; c.height = cuadro.height;
  const x = c.getContext('2d');
  x.translate(c.width, 0); x.scale(-1, 1);
  x.drawImage(cuadro, 0, 0);
  return new Promise(r => c.toBlob(r, 'image/jpeg', .85));
}

/* Abre la cámara frontal en un modal. Pide mirar de frente y luego
   sonreír (prueba de que es una persona real y no una foto), y dispara
   sola cuando face-api reconoce el rostro. Devuelve { blob, descriptor }. */
function capturar(titulo, ayuda) {
  /* El verificador se baja mientras se abre la cámara, no después */
  const cargando = cargarFaceApi();
  cargando.catch(() => {});
  return new Promise(async res => {
    modal(`<div class="grip"></div>
      <div class="head"><div class="grow"><h2>${esc(titulo)}</h2><div class="dim">${esc(ayuda)}</div></div>
        <button class="back" id="cam-x" aria-label="Cerrar">✕</button></div>
      <div class="pasos-cam"><span id="pc-1" class="on">1. Mira de frente</span><span id="pc-2">2. Sonríe</span><span id="pc-3">3. Listo</span></div>
      <div class="cam" id="cam-caja">
        <video id="cam-v" playsinline autoplay muted class="espejo"></video>
        <div class="guia"><div class="ovalo" id="cam-guia"></div></div>
        <div class="msg-cam" id="cam-msg">Abriendo la cámara...</div>
      </div>`);
    let stream = null, parar = false, listo = false;
    const fin = v => {
      if (listo) return; listo = true; parar = true;
      if (stream) stream.getTracks().forEach(t => t.stop());
      alCerrarModal = null;
      cerrarModal();
      res(v);
    };
    alCerrarModal = () => { parar = true; if (stream) stream.getTracks().forEach(t => t.stop()); if (!listo) { listo = true; res(null); } };
    $('#cam-x').onclick = () => fin(null);
    const msg = t => { const m = $('#cam-msg'); if (m) m.textContent = t; };
    const guia = () => $('#cam-guia');

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 720 } }, audio: false
      });
    } catch (e) {
      msg('No pudimos abrir la cámara. Da permiso de cámara a Llevu y vuelve a intentarlo.');
      return;
    }
    if (parar) { stream.getTracks().forEach(t => t.stop()); return; }
    const v = $('#cam-v');
    v.srcObject = stream;
    await v.play().catch(() => {});

    if (!FACE.listo) msg('Preparando el verificador facial...');
    let f;
    try { f = await cargando; }
    catch (e) { msg(e.message || 'No se pudo cargar el verificador'); return; }
    if (parar) return;
    const opts = OPC_ROSTRO(f);
    const marcar = n => ['pc-1', 'pc-2', 'pc-3'].forEach((id, i) => {
      const el = $('#' + id); if (!el) return;
      el.className = i < n ? 'ok' : i === n ? 'on' : '';
    });
    /* Fases: 0 = de frente sin sonreír, 1 = sonrisa, luego se dispara */
    let fase = 0, seguidas = 0;
    const t0 = Date.now();
    msg('Pon tu rostro dentro del óvalo y mira de frente, serio');
    while (!parar) {
      let d = null;
      try { d = await f.detectSingleFace(v, opts.rapida).withFaceExpressions(); } catch (e) {}
      if (parar) break;
      if (!d) {
        seguidas = 0;
        if (guia()) guia().classList.remove('bien');
        msg(Date.now() - t0 > 25000 ? 'No te vemos bien: acércate, quita gafas o gorra y busca más luz' : 'Pon tu rostro dentro del óvalo');
      } else {
        const bx = d.detection.box, W = v.videoWidth || 640;
        const feliz = d.expressions.happy || 0;
        if (bx.width < W * .22) { msg('Acércate un poco más'); seguidas = 0; }
        else {
          if (guia()) guia().classList.add('bien');
          if (fase === 0) {
            if (feliz < .4) {
              if (++seguidas >= 2) { fase = 1; seguidas = 0; marcar(1); msg('¡Bien! Ahora sonríe 😊'); }
              else msg('Quieto, mirando de frente...');
            } else { seguidas = 0; msg('Primero mira de frente, sin sonreír'); }
          } else if (feliz > .8) {
            if (++seguidas >= 2) {
              /* La huella (128 números) sale una sola vez, del mismo
                 cuadro que se guarda como foto */
              const cuadro = cuadroDe(v);
              let r = null;
              try { r = await f.detectSingleFace(cuadro, opts.precisa).withFaceLandmarks().withFaceDescriptor(); } catch (e) {}
              if (parar) break;
              if (r) {
                marcar(2);
                msg('¡Listo!');
                const blob = await jpegEspejo(cuadro);
                return fin({ blob, descriptor: Array.from(r.descriptor).map(n => +n.toFixed(6)) });
              }
              seguidas = 0;
              msg('Quieto un momento, sonriendo...');
            } else msg('¡Así! Quieto un momento...');
          } else { seguidas = 0; msg('Ahora sonríe 😊'); }
        }
      }
      await sleep(60);
    }
  });
}

/* Registra el rostro: una selfie de frente y luego sonriendo. Queda
   guardada como referencia (cada día se pide otra y se compara con ella)
   y cuenta como la verificación de hoy. La cuenta no se activa sola: la
   activa un administrador desde el panel.
   alRegistrarse: viene recién creada la cuenta y se ofrece "Hacerlo después". */
function flujoIdentidad(alRegistrarse) {
  if (!S.user) return;
  cargarFaceApi().catch(() => {});   // se baja mientras lee y acepta
  const actualizar = rostroRegistrado();
  modal(`<div class="grip"></div>
    <h2>${alRegistrarse ? '¡Cuenta creada! Ahora tu foto' : actualizar ? 'Actualizar la foto de tu rostro' : 'Registra tu rostro'}</h2>
    <p class="dim" style="margin:6px 0 12px">Para cuidar a pasajeros y conductores, cada cuenta se verifica con su rostro:</p>
    <div class="card plano">
      <div class="leg"><div class="n">1</div><div class="grow"><b>Una foto de tu rostro sonriendo</b><div class="dim">Primero de frente y luego sonriendo; la cámara dispara sola cuando te reconoce</div></div></div>
      <div class="leg"><div class="n">2</div><div class="grow"><b>Verificación de cada día</b><div class="dim">Antes de usar la app te pedimos otra foto, que se compara con esta</div></div></div>
      <div class="leg"><div class="n">3</div><div class="grow"><b>Activación</b><div class="dim">Un administrador revisa tus datos y activa tu cuenta</div></div></div>
    </div>
    <label class="check"><input type="checkbox" id="id-ok"><span>Autorizo a Llevu a tratar mi imagen y mis datos biométricos para verificar mi identidad, según los <button type="button" id="id-ter" style="color:var(--azul);font-weight:600;text-decoration:underline;padding:0">Términos y la Política de Privacidad</button>.</span></label>
    <button class="btn primary full" id="id-go" disabled>Tomar mi foto</button>
    <button class="btn ghost full" id="id-luego">${alRegistrarse ? 'Hacerlo después' : 'Ahora no'}</button>`);
  $('#id-ok').onchange = e => { $('#id-go').disabled = !e.target.checked; };
  $('#id-ter').onclick = async () => { await modalTerminos(false); flujoIdentidad(alRegistrarse); };
  $('#id-luego').onclick = () => {
    cerrarModal();
    if (alRegistrarse) toast('Sin la foto de tu rostro no podrás usar la app. Tómala cuando quieras desde Inicio', 'bad');
  };
  $('#id-go').onclick = async () => {
    cerrarModal();
    const cara = await capturar('Tu rostro', 'Mira de frente y luego sonríe');
    if (!cara) return toast('Falta la foto de tu rostro', 'bad');
    modal(`<div class="grip"></div><div class="wait"><div class="spin"></div><div class="grow"><h3>Guardando tu foto...</h3><div class="dim">Se sube de forma segura</div></div></div>`);
    try {
      const f1 = await S.api.subirFoto(`${S.user.id}/rostro.jpg`, cara.blob);
      S.perfil = { ...S.perfil, ...await S.api.registrarIdentidad(f1, cara.descriptor) };
      cerrarModal();
      avisar('Rostro registrado', cuentaActiva()
        ? 'Listo, ya quedó tu foto de referencia'
        : 'Un administrador revisará tus datos y activará tu cuenta', 'mensaje');
      pintarTop(); render();
    } catch (e) {
      cerrarModal();
      toast(explicarError(e, 'registrarIdentidad'), 'bad');
    }
  };
}

/* Verificación del día: selfie con sonrisa, comparada en la base. */
async function flujoVerificacion() {
  if (!S.user) return;
  const cara = await capturar('Verificación de hoy', 'Mira de frente y luego sonríe');
  if (!cara) return;
  modal(`<div class="grip"></div><div class="wait"><div class="spin"></div><div class="grow"><h3>Comparando con tu registro...</h3></div></div>`);
  try {
    const hoy = fechaQuito().toISOString().slice(0, 10);
    const path = await S.api.subirFoto(`${S.user.id}/verificaciones/${hoy}-${Date.now()}.jpg`, cara.blob);
    S.perfil = { ...S.perfil, ...await S.api.registrarVerificacion(path, cara.descriptor) };
    cerrarModal();
    toast('Identidad verificada. ¡Buen día!');
    sonido('enviado');
    pintarTop(); render();
  } catch (e) {
    cerrarModal();
    toast(explicarError(e, 'registrarVerificacion'), 'bad');
  }
}


/* ============================================================
   Segundo plano, presencia y puente con el APK
   ============================================================ */
/* Latido cada 45 s: el panel de administración ve quién está conectado,
   en qué modo y dónde. El conductor en línea además refresca su posición
   aunque no se mueva (si no, a los 15 min el panel lo daba por caído). */
function latido() {
  if (!S.api || !S.user || !S.perfil || S.perfil.desdeCache) return;
  const abierta = document.visibilityState === 'visible';
  const mandar = () => {
    S.api.presencia({ modo: S.modo, app_abierta: abierta, plataforma: enApp() ? 'android' : 'web',
                      lat: S.pos.lat, lng: S.pos.lng }).catch(() => {});
    if (S.modo === 'conductor' && S.enLinea) S.api.publicarPos(S.pos).catch(() => {});
  };
  if (!navigator.geolocation || S.watchId != null) return mandar();
  navigator.geolocation.getCurrentPosition(p => {
    if (EN_ECUADOR(p.coords.latitude, p.coords.longitude)) S.pos = { lat: p.coords.latitude, lng: p.coords.longitude };
    mandar();
  }, mandar, { maximumAge: 60000, timeout: 8000 });
}
function iniciarLatido() {
  clearInterval(iniciarLatido.t);
  latido();
  iniciarLatido.t = setInterval(latido, 45000);
}
document.addEventListener('visibilitychange', () => { if (S.user) latido(); });

/* Pantalla encendida mientras el conductor está en línea (solo web): con
   la pantalla apagada el navegador congela la página y deja de llegar todo. */
let wakeLock = null;
async function mantenerPantalla(on) {
  if (enApp() || !('wakeLock' in navigator)) return;
  try {
    if (on && !wakeLock && document.visibilityState === 'visible') {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch (e) { wakeLock = null; }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && S.modo === 'conductor' && S.enLinea) mantenerPantalla(true);
});

/* ---- Puente con el APK ----
   La página le cuenta a Flutter quién está conectado y con qué token. Con
   eso el servicio nativo sigue trabajando con la app cerrada: publica la
   ubicación, revisa solicitudes nuevas y cambios de estado, y hace sonar
   las notificaciones del sistema. */
function informarNativo(sesion) {
  if (!enApp()) return;
  const mandar = ses => {
    if (!ses || !S.user) return nativo({ tipo: 'sesion', token: null });
    nativo({
      tipo: 'sesion', url: CFG.SUPABASE_URL, key: CFG.SUPABASE_ANON_KEY,
      token: ses.access_token, refresh: ses.refresh_token, expira: ses.expires_at,
      sesion: JSON.stringify(ses), uid: S.user.id, modo: S.modo, enLinea: !!S.enLinea,
      nombre: (S.perfil && S.perfil.nombre) || '', vehiculo: miVehiculo(), despachador: esDespachador()
    });
  };
  if (sesion) return mandar(sesion);
  if (S.api) S.api.sb.auth.getSession().then(r => mandar(r.data && r.data.session)).catch(() => {});
}
/* El servicio nativo pudo renovar el token mientras la página estaba
   cerrada. Antes de crear el cliente de Supabase se le pide la sesión más
   nueva y se deja en el almacenamiento: si la página usara su copia vieja,
   Supabase vería un refresh token ya gastado y cerraría la sesión. */
function sesionNativaPrevia() {
  if (!enApp()) return Promise.resolve();
  return new Promise(res => {
    const fin = () => { window.__rutaSesion = null; res(); };
    window.__rutaSesion = txt => {
      try {
        const nueva = JSON.parse(txt || 'null');
        const ref = (CFG.SUPABASE_URL.match(/https:\/\/([^.]+)/) || [])[1];
        const k = `sb-${ref}-auth-token`;
        const vieja = JSON.parse(localStorage.getItem(k) || 'null');
        if (nueva && nueva.access_token && (!vieja || (+nueva.expires_at || 0) > (+vieja.expires_at || 0)))
          localStorage.setItem(k, JSON.stringify(nueva));
      } catch (e) {}
      fin();
    };
    nativo({ tipo: 'pedirSesion' });
    setTimeout(fin, 900);
  });
}
/* Llamados desde Flutter con runJavaScript */
window.rutaNativo = {
  /* el servicio renovó el token con la página abierta */
  async sesion(txt) {
    try {
      const ses = JSON.parse(txt);
      if (S.api && ses && ses.access_token) await S.api.sb.auth.setSession({ access_token: ses.access_token, refresh_token: ses.refresh_token });
    } catch (e) {}
  },
  /* respuesta del inicio de sesión con Google nativo */
  async google(idToken, error) {
    const btn = $('#btn-google');
    if (btn) btn.disabled = false;
    if (!idToken) { if (error) toast(error, 'bad'); return; }
    const api = conectar(); if (!api) return;
    const { data, error: e } = await api.sb.auth.signInWithIdToken({ provider: 'google', token: idToken });
    if (e) return toast('Google: ' + (e.message || 'no se pudo ingresar'), 'bad');
    S.user = data.user;
    await cargarPerfil();
    arrancarApp();
  },
  /* se tocó una notificación: vuelve a leer todo */
  refrescar() { alVolver(); },
  /* avance de la descarga de una versión nueva del APK */
  actualizacion(estado, pct, msg) { progresoActualizacion(estado, pct, msg); },
  /* Botón atrás de Android. Devuelve true si la página lo usó (cerrar una
     ventana, volver un paso); con false la app se minimiza. */
  atras() {
    const m = $('#modal');
    if (!m.classList.contains('hidden')) {
      if ($('#pol-aceptar')) return true;          // términos obligatorios: se responden con sus botones
      cerrarModal(); return true;
    }
    if (!$('#aviso-cap').classList.contains('hidden')) return true;
    if (!$('#menu-top').classList.contains('hidden')) { $('#brand-menu').click(); return true; }
    if (S.eligiendo) { cerrarSelector(); return true; }
    if (!S.user) return false;
    if (S.vista !== 'inicio') { setVista('inicio'); return true; }
    if (S.modo === 'pasajero' && !S.solicitud) {
      if (S.paso === 'precio') { S.paso = 'detalles'; render(); return true; }
      if (S.paso === 'detalles') {
        const i = PASOS_ENVIO.indexOf(S.pasoEnvio);
        if (S.tipo === 'paquete' && i > 0) S.pasoEnvio = PASOS_ENVIO[i - 1];
        else S.paso = 'form';
        render(); return true;
      }
    }
    if (S.modo === 'pasajero' && S.solicitud && S.activos.length > 1) { desenfocar(); return true; }
    return false;
  }
};

/* En el APK los enlaces externos (Waze, llamadas, WhatsApp, correo) se
   abren con la app que corresponde. Waze abre directo en modo navegación. */
document.addEventListener('click', e => {
  const a = e.target.closest && e.target.closest('a[href]');
  if (!a || !enApp()) return;
  const url = a.getAttribute('href') || '';
  if (!/^(https?:|tel:|mailto:|waze:|whatsapp:|geo:|intent:)/i.test(url)) return;
  e.preventDefault();
  nativo({ tipo: 'abrir', url });
}, true);

/* ---------- perfil ---------- */
function pintarPerfil(sh) {
  const p = S.perfil || {};
  const v = S.vehiculo;
  sh.innerHTML = `
    <div style="display:flex;gap:14px;align-items:center;margin-bottom:14px">
      <div class="avatar" style="width:58px;height:58px;font-size:19px">${iniciales(p.nombre)}</div>
      <div class="grow" style="flex:1;min-width:0"><h2 style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(p.nombre || '')}</h2>
        <div class="dim">${p.calificacion || '5.0'}★ · ${p.viajes_totales || 0} servicios · ${p.rol === 'conductor' ? 'Conductor' : 'Pasajero'}</div>
        ${S.esSoporte ? '<span class="badge ok" style="margin-top:5px">Agente de soporte</span>' : ''}</div>
      <button class="iconbtn" id="pf-editar" aria-label="Editar mis datos" title="Editar mis datos">
        <svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg></button>
    </div>
    <div class="card">
      <div class="kv"><span class="k">Número de identidad</span><span class="v">${esc(p.cedula || '—')}</span></div>
      <div class="kv"><span class="k">Celular</span><span class="v">${esc(p.celular || '—')}</span></div>
      <div class="kv"><span class="k">Correo</span><span class="v">${esc(p.correo || '—')}</span></div>
    </div>

    <div class="sec"><h3>Identidad</h3></div>
    <div class="card">
      <div class="kv"><span class="k">Foto de tu rostro</span><span class="v">${rostroRegistrado()
        ? '<span class="badge ok">Registrada</span>' : '<span class="badge warn">Falta</span>'}</span></div>
      <div class="kv"><span class="k">Cuenta</span><span class="v">${p.cuenta_activa
        ? '<span class="badge ok">Activa</span>' : '<span class="badge warn">En revisión</span>'}</span></div>
      ${S.modo === 'conductor' ? `<div class="kv"><span class="k">Verificación de hoy</span><span class="v">${verificadoHoy()
        ? '<span class="badge ok">Hecha</span>' : '<span class="badge warn">Pendiente</span>'}</span></div>` : ''}
      ${!rostroRegistrado() ? `<button class="btn primary full sm" id="pf-ident" style="margin-top:8px">Tomar la foto de mi rostro</button>`
        : S.modo === 'conductor' && p.cuenta_activa && !verificadoHoy() ? `<button class="btn primary full sm" id="pf-verif" style="margin-top:8px">Verificarme ahora</button>`
        : `<button class="btn ghost full sm" id="pf-ident" style="margin-top:6px">Actualizar la foto de mi rostro</button>`}
    </div>

    <div class="sec"><h3>Mi cuenta</h3></div>
    <div class="card" style="padding:2px 14px">
      <button class="rowbtn" id="pf-lugares">
        <div class="ico">${IC.pin()}</div>
        <div class="grow"><div class="t">Mis lugares</div>
          <div class="s">${S.lugares.length ? esc(S.lugares.map(l => l.etiqueta).join(' · ')) : 'Guarda casa y trabajo para pedir con un toque'}</div></div>
        <div class="fin">›</div></button>
      <button class="rowbtn" id="pf-invitar">
        <div class="ico">${IC.regalo()}</div>
        <div class="grow"><div class="t">Invita a tus amigos</div>
          <div class="s">Comparte Llevu por WhatsApp o donde quieras</div></div>
        <div class="fin">›</div></button>
      <button class="rowbtn" id="pf-ayuda">
        <div class="ico">${IC.chat()}</div>
        <div class="grow"><div class="t">Ayuda y soporte</div>
          <div class="s">${S.sinLeerSop ? S.sinLeerSop + ' mensaje(s) sin leer' : 'Escríbenos si algo sale mal'}</div></div>
        ${S.sinLeerSop ? `<span class="badge solid">${S.sinLeerSop}</span>` : '<div class="fin">›</div>'}</button>
      <button class="rowbtn" id="pf-pin">
        <div class="ico">${IC.candado()}</div>
        <div class="grow"><div class="t">Cambiar mi PIN</div><div class="s">Cambia tu PIN de 4 dígitos</div></div>
        <div class="fin">›</div></button>
      <button class="rowbtn" id="pf-sonido">
        <div class="ico">${IC.chat()}</div>
        <div class="grow"><div class="t">Sonidos de aviso</div><div class="s">${leerLocal('sonido', '1') === '0' ? 'Apagados' : 'Encendidos · toca para probar o apagar'}</div></div>
        <div class="fin">›</div></button>
      ${enApp() ? `<button class="rowbtn" id="pf-version">
        <div class="ico">${IC.arriba()}</div>
        <div class="grow"><div class="t">Versión ${esc(VERSION_APP.nombre)}</div><div class="s">Toca para buscar actualizaciones</div></div>
        <div class="fin">›</div></button>` : ''}
      <button class="rowbtn" id="pf-terminos">
        <div class="ico">${IC.escudo()}</div>
        <div class="grow"><div class="t">Términos y privacidad</div><div class="s">Aceptados${p.terminos_aceptados_en ? ' el ' + new Date(p.terminos_aceptados_en).toLocaleDateString('es-EC') : ''}</div></div>
        <div class="fin">›</div></button>
    </div>

    <div class="sec"><h3>Conductor</h3></div>
    <div class="card" style="display:flex;align-items:center;gap:12px">
      <div class="grow"><div style="font-weight:600">Modo conductor</div>
        <div class="dim">Recibe solicitudes y ofrece precios</div></div>
      <button class="switch ${S.modo === 'conductor' ? 'on' : ''}" id="sw-rol" role="switch"
        aria-checked="${S.modo === 'conductor'}" aria-label="Modo conductor"><i></i></button>
    </div>
    <div class="card">
      <div class="kv"><span class="k">Habilitación</span><span class="v">${p.conductor_habilitado
        ? '<span class="badge ok">Habilitado</span>' : '<span class="badge warn">En revisión</span>'}</span></div>
    </div>
    ${v ? `<div class="card">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px">
        <h3 class="grow" style="flex:1">Vehículo</h3>
        <button class="btn sm suave" id="pf-veh-ed">Editar</button></div>
      <div class="kv"><span class="k">Tipo</span><span class="v">${v.tipo === 'moto' ? 'Moto · solo envíos' : TRASTEO[v.tipo] ? TRASTEO[v.tipo].t + ' · trasteos' : 'Carro'}</span></div>
      <div class="kv"><span class="k">Placa</span><span class="v">${esc(v.placa)}</span></div>
      <div class="kv"><span class="k">Vehículo</span><span class="v">${esc([v.marca, v.modelo, v.color].filter(Boolean).join(' ') || '—')}</span></div>
      <div class="kv"><span class="k">Año</span><span class="v">${esc(v.anio || '—')}</span></div>
      <div class="kv"><span class="k">Estado</span><span class="v">${v.aprobado
        ? '<span class="badge ok">Aprobado</span>' : '<span class="badge warn">En revisión</span>'}</span></div></div>`
      : `<button class="btn full" id="pf-veh" style="margin-top:10px">Registrar vehículo</button>`}
    <button class="btn suave full" id="pf-inv-cond" style="margin-top:10px">${IC.personas('sm')} Invitar a otros conductores</button>

    <button class="btn danger full" id="pf-salir" style="margin-top:14px">Cerrar sesión</button>
    <p class="fine" style="margin-top:14px">Llevu funciona con pago directo al conductor, en efectivo o por transferencia. El precio de los viajes lo acuerdas con el conductor; el de los envíos y trasteos es fijo.</p>`;
  $('#sw-rol').onclick = () => setModo(S.modo === 'conductor' ? 'pasajero' : 'conductor');
  $('#pf-editar').onclick = modalSoporteEdicion;
  $('#pf-lugares').onclick = modalLugares;
  $('#pf-invitar').onclick = () => invitar(false);
  $('#pf-inv-cond').onclick = () => invitar(true);
  $('#pf-ayuda').onclick = () => setVista('ayuda');
  $('#pf-pin').onclick = modalCambiarPin;
  const bv = $('#pf-veh'); if (bv) bv.onclick = () => modalVehiculo();
  const be = $('#pf-veh-ed'); if (be) be.onclick = () => modalVehiculo(S.vehiculo);
  const bi = $('#pf-ident'); if (bi) bi.onclick = () => flujoIdentidad(false);
  const bvf = $('#pf-verif'); if (bvf) bvf.onclick = flujoVerificacion;
  $('#pf-terminos').onclick = () => modalTerminos(false);
  const bver = $('#pf-version'); if (bver) bver.onclick = () => revisarActualizacion(true);
  $('#pf-sonido').onclick = async () => {
    const on = leerLocal('sonido', '1') !== '0';
    if (on && await confirmar('Sonidos de aviso', 'Suenan cuando te asignan un servicio, cuando llega tu conductor y con mensajes nuevos. ¿Apagarlos?', 'Apagar sonidos')) {
      guardarLocal('sonido', '0'); toast('Sonidos apagados');
    } else {
      guardarLocal('sonido', '1'); sonido('aceptado'); toast('Sonidos encendidos');
    }
    render();
  };
  $('#pf-salir').onclick = async () => {
    if (S.activos.length &&
        !await confirmar('Tienes servicios en curso', 'Siguen activos aunque cierres sesión, pero dejarás de recibir avisos hasta que vuelvas a entrar.', 'Cerrar sesión igual')) return;
    cerrarSesion();
  };
}

async function cerrarSesion() {
  /* Al cerrar sesión el conductor queda fuera de línea siempre, aunque la
     app creyera que ya lo estaba: si no, seguía apareciendo "en línea" en
     el panel y recibiendo solicitudes. */
  const eraConductor = S.modo === 'conductor' || (S.perfil && S.perfil.rol === 'conductor');
  clearInterval(iniciarLatido.t);
  mantenerPantalla(false);
  detenerAlerta();
  nativo({ tipo: 'sesion', token: null });
  if (S.api && S.user) {
    try { if (eraConductor) await S.api.setEnLinea(false, S.pos); } catch (e) {}
    try { await S.api.quitarPresencia(); } catch (e) {}
  }
  try { await S.api.salir(); } catch (e) {}
  detenerTodo(); limpiarSupSubs();
  if (S.subSop) { try { S.subSop(); } catch (e) {} S.subSop = null; }
  if (S.subAnuncios) { try { S.api.sb.removeChannel(S.subAnuncios); } catch (e) {} S.subAnuncios = null; }
  S.user = null; S.perfil = null; S.vehiculo = null; S.solicitud = null; S.arrancadoPara = null;
  S.origen = null; S.destino = null; S.paradas = []; S.ultimoPunto = null; S.tipo = 'paquete'; S.vehEnvio = 'carro';
  S.enLinea = false; S.cercanas = []; S.todasCercanas = [];
  S.cupon = null; S.cuponInfo = undefined; S.cupones = {};
  S.lugares = []; S.recientes = []; S.tickets = null; S.sinLeerSop = 0; S.esSoporte = false;
  try { localStorage.removeItem('ruta:pos'); localStorage.removeItem('ruta:perfil_cache'); localStorage.removeItem('ruta:borrador'); } catch (e) {}
  pintarBadgeSoporte();
  if (mapa.m) mapa.limpiar();
  limpiarPin('login');
  pantallaAcceso();
}

function modalSoporteEdicion() {
  modal(`
    <div class="grip"></div>
    <div class="head">
      <div class="grow">
        <h2>Corrección de datos</h2>
        <div class="dim">Seguridad y validación de identidad</div>
      </div>
      <button class="back" id="ed-x" aria-label="Cerrar">✕</button>
    </div>
    <div style="font-size:14px;line-height:1.6;color:var(--text);margin:12px 0 16px">
      <p style="margin:0 0 12px">Por políticas de seguridad, para corregir o cambiar tus datos personales (nombre, número de identidad o celular) debes comunicarte directamente con soporte para que un asesor te ayude con la validación.</p>
      <div class="card" style="line-height:1.6;background:var(--panel2)">
        <div><b>Responsable:</b> César Santana</div>
        <div style="margin-top:4px"><b>Correo de soporte:</b> <a href="mailto:${CORREO_SOPORTE}" style="color:var(--azul)">${CORREO_SOPORTE}</a></div>
      </div>
    </div>
    <div class="row">
      <button class="btn primary" id="ed-soporte">Ir a Ayuda y soporte</button>
      <button class="btn" id="ed-cerrar">Cerrar</button>
    </div>
  `);
  $('#ed-x').onclick = cerrarModal;
  $('#ed-cerrar').onclick = cerrarModal;
  $('#ed-soporte').onclick = () => {
    cerrarModal();
    setVista('ayuda');
  };
}

/* Cambio de PIN desde dentro de la sesión */
function modalCambiarPin() {
  modal(`<div class="grip"></div>
    <h2>Cambiar mi PIN</h2>
    <p class="dim" style="margin:6px 0 16px">Escribe el PIN nuevo de 4 dígitos.</p>
    <div class="pinbox" data-pin="nuevo" style="margin:0 auto 6px">
      <input inputmode="numeric" maxlength="1"><input inputmode="numeric" maxlength="1"><input inputmode="numeric" maxlength="1"><input inputmode="numeric" maxlength="1">
    </div>
    <button class="btn primary full" id="pn-ok" style="margin-top:16px">Guardar PIN</button>
    <button class="btn ghost full" id="pn-x">Cancelar</button>`);
  armarPines();
  $('#pn-x').onclick = cerrarModal;
  $('#pn-ok').onclick = async () => {
    const pin = leerPin('nuevo');
    if (pin.length !== 4) return toast('El PIN necesita 4 dígitos', 'bad');
    const btn = $('#pn-ok'); btn.disabled = true; btn.textContent = 'Guardando...';
    try { await S.api.cambiarPin(pin); cerrarModal(); toast('PIN actualizado'); }
    catch (e) { btn.disabled = false; btn.textContent = 'Guardar PIN'; toast(e.message || 'No se pudo cambiar', 'bad'); }
  };
}

/* Placa ecuatoriana. Carro: tres letras y tres o cuatro números (PBA-1234).
   Moto: dos letras, tres números y una letra (IB-123A); también se acepta
   el formato de carro, que llevan algunas motos. */
function normalizarPlaca(p, tipo) {
  const s = p.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const m = s.match(/^([A-Z]{3})(\d{3,4})$/);
  if (m) return m[1] + '-' + m[2];
  const mo = tipo === 'moto' && s.match(/^([A-Z]{2})(\d{3})([A-Z])$/);
  return mo ? mo[1] + '-' + mo[2] + mo[3] : null;
}
const AYUDA_PLACA = { carro: 'La placa va con tres letras y tres o cuatro números, como PBA-1234',
                      moto: 'La placa de la moto va como IB-123A (dos letras, tres números y una letra)' };
AYUDA_PLACA.camioneta = AYUDA_PLACA.camion = AYUDA_PLACA.carro;
const NOTA_TIPO = { carro: 'Con carro haces viajes y envíos.', moto: 'Con moto solo haces envíos (los que el cliente pide en moto).',
  camioneta: 'Con camioneta haces trasteos pedidos en camioneta.', camion: 'Con camión haces trasteos pedidos en camión.' };

function modalVehiculo(existente) {
  const v = existente || {};
  let tipo = NOTA_TIPO[v.tipo] ? v.tipo : 'carro';
  modal(`<div class="grip"></div><h2>${existente ? 'Editar vehículo' : 'Tu vehículo'}</h2>
    <p class="dim" style="margin:6px 0 14px">Un administrador revisa estos datos antes de habilitarte para recibir solicitudes.</p>
    <div class="field"><label>Tipo de vehículo</label>
      <div class="segmented" id="v-tipo">
        <button type="button" data-vt="carro" class="${tipo === 'carro' ? 'on' : ''}">${IC.carro('sm')}Carro</button>
        <button type="button" data-vt="moto" class="${tipo === 'moto' ? 'on' : ''}">${IC.moto('sm')}Moto</button>
        <button type="button" data-vt="camioneta" class="${tipo === 'camioneta' ? 'on' : ''}">${IC.camioneta('sm')}Camioneta</button>
        <button type="button" data-vt="camion" class="${tipo === 'camion' ? 'on' : ''}">${IC.camion('sm')}Camión</button>
      </div>
      <p class="fine" id="v-tipo-nota" style="margin:6px 0 0">${NOTA_TIPO[tipo]}</p></div>
    <div class="row">
      <div class="field"><label for="v-placa">Placa</label>
        <input id="v-placa" class="input" maxlength="8" placeholder="PBA-1234" value="${esc(v.placa || '')}"></div>
      <div class="field"><label for="v-anio">Año</label>
        <input id="v-anio" class="input" inputmode="numeric" maxlength="4" placeholder="2019" value="${esc(v.anio || '')}"></div>
    </div>
    <div class="row">
      <div class="field"><label for="v-marca">Marca</label>
        <input id="v-marca" class="input" placeholder="Chevrolet" value="${esc(v.marca || '')}"></div>
      <div class="field"><label for="v-modelo">Modelo</label>
        <input id="v-modelo" class="input" placeholder="Sail" value="${esc(v.modelo || '')}"></div>
    </div>
    <div class="field"><label for="v-color">Color</label>
      <input id="v-color" class="input" placeholder="Gris" value="${esc(v.color || '')}"></div>
    ${existente && existente.aprobado ? `<div class="aviso" style="margin-bottom:10px">Si cambias la placa o el tipo, un administrador tendrá que aprobar el vehículo otra vez.</div>` : ''}
    <button class="btn primary full" id="v-ok" style="margin-top:6px">Guardar vehículo</button>
    <button class="btn ghost full" id="v-x">Cancelar</button>`);
  $$('#v-tipo button').forEach(b => b.onclick = () => {
    tipo = b.dataset.vt;
    $$('#v-tipo button').forEach(x => x.classList.toggle('on', x === b));
    $('#v-tipo-nota').textContent = NOTA_TIPO[tipo];
    $('#v-placa').placeholder = tipo === 'moto' ? 'IB-123A' : 'PBA-1234';
  });
  $('#v-x').onclick = cerrarModal;
  $('#v-ok').onclick = async () => {
    const placa = normalizarPlaca($('#v-placa').value.trim(), tipo);
    if (!placa) return toast(AYUDA_PLACA[tipo], 'bad');
    const anio = +$('#v-anio').value || null;
    if (anio && (anio < 1980 || anio > new Date().getFullYear() + 1)) return toast('Revisa el año del vehículo', 'bad');
    const datos = {
      placa, anio, tipo,
      marca:  $('#v-marca').value.trim() || null,
      modelo: $('#v-modelo').value.trim() || null,
      color:  $('#v-color').value.trim() || null
    };
    const btn = $('#v-ok'); btn.disabled = true; btn.textContent = 'Guardando...';
    try {
      S.vehiculo = await S.api.guardarVehiculo(datos, v.id);
      /* Con otro tipo de vehículo cambian las solicitudes que le sirven */
      if (S.enLinea) escucharCercanas();
      mapa.limpiarConductor(); mapa.firma = null;
      informarNativo();
      cerrarModal(); toast('Vehículo guardado'); render();
    } catch (e) {
      btn.disabled = false; btn.textContent = 'Guardar vehículo';
      toast(e.message || 'No se pudo guardar el vehículo', 'bad');
    }
  };
}

/* ============================================================
   10. Arranque
   ============================================================ */
aplicarTema();
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (S.tema === 'auto') aplicarTema();
});
/* Los tres distintivos de la portada se rellenan con los iconos SVG */
[['#hc-1', 'carro'], ['#hc-2', 'caja'], ['#hc-3', 'camioneta']].forEach(([sel, ic]) => {
  const el = $(sel); if (el) el.insertAdjacentHTML('afterbegin', IC[ic]('sm'));
});
{ const c = $('#correo-sop'); if (c) { c.textContent = CORREO_SOPORTE; c.href = 'mailto:' + CORREO_SOPORTE; } }
armarMenuTop();
armarPines();
window.addEventListener('online', estadoRed);
window.addEventListener('offline', estadoRed);
/* Al volver a la app (o a la pestaña) se relee todo de inmediato: lo que
   cambió en segundo plano aparece al instante, con su aviso. */
const alVolver = () => {
  if (document.visibilityState !== 'visible' || !S.user) return;
  if (S.subActivos && S.subActivos.refrescar) S.subActivos.refrescar();
};
document.addEventListener('visibilitychange', alVolver);
window.addEventListener('online', alVolver);
estadoRed();
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (!$('#modal').classList.contains('hidden')) cerrarModal();
  else if (S.eligiendo) cerrarSelector();
});
$$('#authtabs button').forEach(b => b.onclick = () => {
  $$('#authtabs button').forEach(x => x.classList.toggle('on', x === b));
  $('#tab-login').classList.toggle('hidden', b.dataset.tab !== 'login');
  $('#tab-registro').classList.toggle('hidden', b.dataset.tab !== 'registro');
});
$$('#rolsel button').forEach(b => b.onclick = () => {
  $$('#rolsel button').forEach(x => x.classList.toggle('on', x === b));
  $('#veh').classList.toggle('hidden', b.dataset.rol !== 'conductor');
});
$$('#rg-tipo button').forEach(b => b.onclick = () => {
  $$('#rg-tipo button').forEach(x => x.classList.toggle('on', x === b));
  $('#rg-tipo-nota').textContent = NOTA_TIPO[b.dataset.vt];
  $('#rg-placa').placeholder = b.dataset.vt === 'moto' ? 'IB-123A' : 'PBA-1234';
});
[['#rg-tipo [data-vt="carro"]', 'carro'], ['#rg-tipo [data-vt="moto"]', 'moto'], ['#rg-tipo [data-vt="camioneta"]', 'camioneta'], ['#rg-tipo [data-vt="camion"]', 'camion']].forEach(([sel, ic]) => {
  const el = $(sel); if (el) el.insertAdjacentHTML('afterbegin', IC[ic]('sm'));
});
$('#btn-login').onclick = ingresar;
$('#btn-olvide').onclick = olvidePin;
$('#btn-registro').onclick = registrar;
$('#btn-google').onclick = entrarConGoogle;
$('#tg-numero').onclick = continuarConNumero;
$('#tg-tengo').onclick = () => $('.auth-card').classList.remove('tg-modo');
/* El registro de conductor es con Google, que no funciona dentro de
   Telegram: se abre en el navegador del teléfono */
$('#tg-conductor').onclick = () => {
  const tg = window.Telegram && window.Telegram.WebApp;
  if (tg && tg.openLink) tg.openLink(URL_CONDUCTOR); else location.href = URL_CONDUCTOR;
};
if ($('#btn-cfg')) $('#btn-cfg').onclick = modalConfig;
if ($('#btn-diag')) $('#btn-diag').onclick = () => modalDiagnostico();
if ($('#btn-politicas')) $('#btn-politicas').onclick = modalPoliticas;
$('#rg-ver-terminos').onclick = e => { e.preventDefault(); modalTerminos(false); };
$('#btn-linea').onclick = alternarLinea;
$('#btn-power').onclick = alternarLinea;
$('#avatar').onclick = () => setVista('perfil');
$('#fab-yo').onclick = centrarEnMi;
$$('#nav button').forEach(b => b.onclick = () => setVista(b.dataset.vista));

/* ============================================================
   Actualizaciones del APK y anuncios
   ============================================================ */
/* Versión de esta página dentro del APK. Súbela junto con la de
   ruta_app/pubspec.yaml en cada APK nuevo: la app compara este build con
   el de la tabla app_version (lo pone el admin) para saber si hay una
   versión más nueva que instalar. */
const VERSION_APP = { nombre: '1.8.0', build: 22 };

/* Una sola ventana centrada con cola: si hay una actualización y dos
   anuncios se muestran uno tras otro, nunca encimados. */
const colaAvisos = [];
let avisoAbierto = false;
function encolarAviso(pintar) { colaAvisos.push(pintar); siguienteAviso(); }
function siguienteAviso() {
  if (avisoAbierto || !colaAvisos.length) return;
  avisoAbierto = true;
  const cap = $('#aviso-cap');
  cap.classList.remove('hidden');
  colaAvisos.shift()(cap, () => {
    cap.classList.add('hidden'); cap.innerHTML = '';
    avisoAbierto = false;
    setTimeout(siguienteAviso, 350);
  });
}

/* ---- Actualización ----
   Solo dentro del APK: la web siempre se carga fresca. Se revisa al abrir
   y al volver a la app (cada 3 horas como mucho). "Más tarde" la pospone
   hasta el día siguiente, salvo que el admin la marque obligatoria. */
let versionRevisada = 0, versionEnCurso = false;
async function revisarActualizacion(manual) {
  if (!enApp() || !S.api) return;
  if (!manual && Date.now() - versionRevisada < 3 * 3600e3) return;
  versionRevisada = Date.now();
  const { data, error } = await S.api.sb.from('app_version').select('*').eq('id', 1).maybeSingle();
  if (error || !data) { if (manual) toast('No se pudo revisar, intenta de nuevo', 'bad'); return; }
  if (!data.apk_url || +data.build <= VERSION_APP.build) { if (manual) toast(`Ya tienes la última versión (${VERSION_APP.nombre})`); return; }
  const pospuesta = leerLocal('version_pospuesta') === data.build + ':' + diaQuito(Date.now());
  if (!manual && !data.obligatoria && pospuesta) return;
  if (versionEnCurso) return;
  versionEnCurso = true;
  encolarAviso((cap, cerrar) => ventanaActualizacion(cap, () => { versionEnCurso = false; cerrar(); }, data));
}
function ventanaActualizacion(cap, cerrar, v) {
  cap.innerHTML = `<div class="caja" role="dialog" aria-modal="true" aria-labelledby="act-t"><div class="cuerpo">
    <div class="etq">${IC.arriba('sm')}Nueva versión</div>
    <h2 id="act-t">Actualiza Llevu a la versión ${esc(v.version)}</h2>
    <div class="txt">${esc(v.notas || 'Trae mejoras y correcciones. Instálala para seguir usando Llevu sin problemas.')}</div>
    <div class="dim" style="margin-bottom:10px">Tienes la versión ${esc(VERSION_APP.nombre)}. Tus datos y tu sesión se mantienen.</div>
    <div id="act-prog" class="hidden"><div class="barra-prog"><i id="act-barra"></i></div>
      <div class="dim" id="act-txt">Descargando...</div></div>
    <button class="btn primary full" id="act-ok">Actualizar ahora</button>
    <button class="btn ghost full hidden" id="act-web">Descargar desde el navegador</button>
    ${v.obligatoria ? '' : '<button class="btn ghost full" id="act-luego">Más tarde</button>'}
  </div></div>`;
  const ok = $('#act-ok');
  ok.onclick = () => {
    ok.disabled = true; ok.textContent = 'Descargando...';
    $('#act-prog').classList.remove('hidden');
    nativo({ tipo: 'actualizar', url: v.apk_url, version: v.version, build: +v.build });
  };
  $('#act-web').onclick = () => nativo({ tipo: 'abrir', url: v.apk_url });
  const luego = $('#act-luego');
  if (luego) luego.onclick = () => { guardarLocal('version_pospuesta', v.build + ':' + diaQuito(Date.now())); cerrar(); };
}
/* Flutter informa cómo va: 'progreso' (0-100), 'instalar' (se abrió el
   instalador de Android) o 'error'. */
function progresoActualizacion(estado, pct, msg) {
  const ok = $('#act-ok'), barra = $('#act-barra'), txt = $('#act-txt');
  if (!ok) return;
  if (estado === 'progreso') {
    if (barra) barra.style.width = Math.max(3, Math.min(100, +pct || 0)) + '%';
    if (txt) txt.textContent = pct >= 0 ? `Descargando... ${Math.round(pct)}%` : 'Descargando...';
  } else if (estado === 'instalar') {
    if (barra) barra.style.width = '100%';
    if (txt) txt.textContent = 'Toca "Instalar" o "Actualizar" en la ventana de Android. Si te pide permiso para instalar apps, actívalo para Llevu y vuelve.';
    ok.disabled = false; ok.textContent = 'Instalar de nuevo';
  } else {
    if (txt) txt.textContent = msg || 'No se pudo descargar la actualización.';
    ok.disabled = false; ok.textContent = 'Reintentar';
    $('#act-web').classList.remove('hidden');
  }
}

/* ---- Anuncios ----
   El admin los publica en admin.html. "una_vez": se muestra una sola vez
   en este teléfono; "cada_dia": una vez al día mientras esté vigente. */
const anunciosEnCola = new Set();
let anunciosRevisados = 0;
function anunciosVistos() {
  try { return JSON.parse(leerLocal('anuncios_vistos', '{}')) || {}; } catch (e) { return {}; }
}
async function revisarAnuncios() {
  if (!S.api || !S.user || !S.perfil || S.perfil.desdeCache) return;
  anunciosRevisados = Date.now();
  const { data, error } = await S.api.sb.from('anuncios').select('*').eq('activo', true)
    .order('creado_en', { ascending: false }).limit(10);
  if (error || !data) return;
  const ahora = Date.now(), hoy = diaQuito(ahora), vistos = anunciosVistos();
  data.filter(a => (a.audiencia === 'todos' || a.audiencia === S.modo) &&
                   new Date(a.desde) <= ahora && (!a.hasta || new Date(a.hasta) > ahora) &&
                   (a.frecuencia === 'cada_dia' ? vistos[a.id] !== hoy : !vistos[a.id]) &&
                   !anunciosEnCola.has(a.id))
    .reverse()
    .forEach(a => {
      anunciosEnCola.add(a.id);
      encolarAviso((cap, cerrar) => ventanaAnuncio(cap, () => {
        const v = anunciosVistos();
        v[a.id] = hoy;
        /* solo se guardan los de los últimos avisos, para no crecer sin fin */
        guardarLocal('anuncios_vistos', JSON.stringify(Object.fromEntries(Object.entries(v).slice(-60))));
        anunciosEnCola.delete(a.id);
        cerrar();
      }, a));
    });
}
function ventanaAnuncio(cap, cerrar, a) {
  const img = /^https:\/\//i.test(a.imagen_url || '') ? a.imagen_url : '';
  const url = /^(https?:|tel:|mailto:)/i.test(a.boton_url || '') ? a.boton_url : '';
  cap.innerHTML = `<div class="caja" role="dialog" aria-modal="true" aria-labelledby="an-t">
    ${img ? `<img src="${esc(img)}" alt="">` : ''}
    <div class="cuerpo">
      <div class="etq">${IC.nota('sm')}Anuncio</div>
      <h2 id="an-t">${esc(a.titulo)}</h2>
      ${a.texto ? `<div class="txt">${esc(a.texto)}</div>` : ''}
      ${url ? `<a class="btn primary full" id="an-ir" href="${esc(url)}" target="_blank" rel="noopener">${esc(a.boton_texto || 'Ver más')}</a>` : ''}
      <button class="btn ${url ? 'ghost' : 'primary'} full" id="an-ok">Entendido</button>
    </div></div>`;
  $('#an-ok').onclick = cerrar;
  const foto = cap.querySelector('.caja > img');
  if (foto) foto.addEventListener('error', () => foto.remove());
  const ir = $('#an-ir');
  if (ir) ir.addEventListener('click', () => setTimeout(cerrar, 100));
}
/* Un anuncio nuevo aparece al momento, sin esperar a reabrir la app. */
function escucharAnuncios() {
  if (S.subAnuncios) { try { S.api.sb.removeChannel(S.subAnuncios); } catch (e) {} S.subAnuncios = null; }
  clearInterval(escucharAnuncios.t);
  /* Pasajeros: se revisa cada 5 minutos con la app a la vista (y al volver a
     ella) en vez de ocupar una conexión en vivo solo para esto. */
  if (S.modo !== 'conductor') {
    escucharAnuncios.t = setInterval(() => { if (S.user && document.visibilityState === 'visible') revisarAnuncios(); }, 5 * 60000);
    return;
  }
  S.subAnuncios = S.api.sb.channel('anuncios')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'anuncios' }, () => setTimeout(revisarAnuncios, 800))
    .subscribe();
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !S.user) return;
  revisarActualizacion();
  if (Date.now() - anunciosRevisados > 10 * 60000) revisarAnuncios();
});

/* Arranque rápido: quien ya entró antes en este teléfono ve el mapa de
   una vez, con un esqueleto en la hoja mientras llega su perfil. Hasta
   entonces no se puede tocar nada (.arrancando); si la sesión resultó
   vencida, pantallaAcceso() lo tapa todo como siempre. */
function mostrarCascaron(pc) {
  try {
    S.modo = pc.rol === 'conductor' ? 'conductor' : 'pasajero';
    $('#app').classList.add('arrancando');
    $('#app').classList.remove('hidden');
    $('#auth').classList.add('hidden');
    $('#loading').classList.add('hidden');
    $('#sheetbody').innerHTML = '<div class="esqueleto" aria-label="Cargando"><i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i></div>';
    if (!mapa.m) mapa.init();
    mapa.modoCapa = S.modo;
  } catch (e) { console.warn('[Llevu] arranque rápido', e); }
}

(async function arranque() {
  if (window.__marcoAjeno) return;
  /* Service worker también para quien aún no entra: su próxima apertura ya
     sale de la copia guardada */
  addEventListener('load', () => setTimeout(registrarSW, 1500), { once: true });
  /* El enlace de "olvidé mi PIN" vuelve con type=recovery en el hash */
  const recuperando = location.hash.includes('type=recovery');
  if (!hayConfig()) { pantallaAcceso(); return; }
  if (window.__arranqueRapido && !recuperando) mostrarCascaron(window.__arranqueRapido);
  try {
    await sesionNativaPrevia();
    const api = conectar();
    if (!api) { pantallaAcceso(); return; }

    // Mantener la sesión activa y responder a cambios de token
    api.sb.auth.onAuthStateChange(async (event, sesion) => {
      if (sesion && S.arrancadoPara && (event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN')) informarNativo(sesion);
      if (sesion && sesion.user) {
        S.user = sesion.user;
        if (!S.perfil) {
          await cargarPerfil();
          if (S.perfil && ($('#app').classList.contains('hidden') || $('#app').classList.contains('arrancando'))) arrancarApp();
        }
      }
    });

    let { data } = await api.sb.auth.getSession();
    let session = data && data.session;
    if (!session) {
      try {
        const ref = await api.sb.auth.refreshSession();
        if (ref && ref.data && ref.data.session) session = ref.data.session;
      } catch (_) {}
    }

    if (session && session.user) {
      S.user = session.user;
      await cargarPerfil();
      if (location.hash.includes('access_token')) history.replaceState(null, '', location.pathname);
      if (S.perfil) {
        arrancarApp();
        if (recuperando) { toast('Elige tu PIN nuevo'); modalCambiarPin(); }
        return;
      }
    }
    /* Dentro de Telegram la sesión se abre sola con la cuenta vinculada */
    if (await entrarConTelegram()) { arrancarApp(); return; }
  } catch (e) { console.warn('Aviso de inicio de sesión:', e); }
  pantallaAcceso();
})();

