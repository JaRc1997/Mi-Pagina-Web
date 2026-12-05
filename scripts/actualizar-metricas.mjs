/**
 * Escribe las metricas del canal de YouTube dentro de index.html.
 *
 * Por que existe: las cifras del bloque "Sobre mi" estaban a mano y se
 * quedaban viejas. La web llego a decir 394 videos cuando habia 256. Esto
 * las deja al dia solas.
 *
 * Que toca y que no: solo reemplaza el texto de los tres div con
 * data-metrica (suscriptores, videos, vistas). "Anos creando" sigue a mano,
 * porque la API no lo sabe.
 *
 * De donde salen los datos: API publica de YouTube Data v3, endpoint
 * channels.list. Son las mismas cifras que cualquiera ve entrando al canal.
 * Nada de analitica privada: ni horas de reproduccion, ni ingresos, ni
 * demografia. Eso nunca va en una web publica.
 *
 * Como se usa:
 *
 *     YOUTUBE_API_KEY=xxxx node scripts/actualizar-metricas.mjs
 *
 * Normalmente no lo corres tu: lo dispara la GitHub Action una vez al dia.
 *
 * Si algo falla (sin llave, API caida, canal no encontrado) el script sale
 * con error y NO escribe nada. Preferimos la cifra de ayer antes que un cero.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const ARCHIVO_PAGINA = join(RAIZ, 'index.html');

const HANDLE = 'jarconline7';
const LLAVE = process.env.YOUTUBE_API_KEY;

/* ------------------------------------------------------------------ */
/* Traer las cifras                                                     */
/* ------------------------------------------------------------------ */

async function pedirEstadisticas() {
  const url = new URL('https://www.googleapis.com/youtube/v3/channels');
  url.searchParams.set('part', 'statistics');
  url.searchParams.set('forHandle', HANDLE);
  url.searchParams.set('key', LLAVE);

  const respuesta = await fetch(url);
  if (!respuesta.ok) {
    throw new Error(`YouTube respondio ${respuesta.status}: ${await respuesta.text()}`);
  }

  const datos = await respuesta.json();
  const canal = datos.items?.[0];
  if (!canal) throw new Error(`No encontre el canal @${HANDLE}`);

  const s = canal.statistics;
  const cifras = {
    suscriptores: Number(s.subscriberCount),
    videos: Number(s.videoCount),
    vistas: Number(s.viewCount),
  };

  // Si YouTube manda algo raro, mejor fallar que escribir un cero en la web.
  for (const [nombre, valor] of Object.entries(cifras)) {
    if (!Number.isFinite(valor) || valor <= 0) {
      throw new Error(`La cifra "${nombre}" llego invalida: ${s[nombre]}`);
    }
  }
  return cifras;
}

/* ------------------------------------------------------------------ */
/* Darles formato colombiano                                            */
/* ------------------------------------------------------------------ */

const miles = new Intl.NumberFormat('es-CO');

/** 778 -> "778", 1234 -> "1.234" */
function exacto(n) {
  return miles.format(n);
}

/**
 * Para las vistas totales, que son numeros largos:
 * 856.000 -> "856 K", 1.250.000 -> "1,25 M"
 */
function compacto(n) {
  if (n >= 1_000_000) {
    const millones = (n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 2);
    return `${millones.replace('.', ',')} M`;
  }
  if (n >= 1_000) return `${Math.round(n / 1_000)} K`;
  return exacto(n);
}

/* ------------------------------------------------------------------ */
/* Escribir en la pagina                                                */
/* ------------------------------------------------------------------ */

/**
 * Cambia el contenido del div marcado con data-metrica="<nombre>".
 * Falla si el marcador no aparece exactamente una vez, para que un cambio
 * en el HTML no deje al script escribiendo en el lugar equivocado.
 */
function reemplazar(html, nombre, valor) {
  const patron = new RegExp(
    `(<div class="stat-num" data-metrica="${nombre}">)([^<]*)(</div>)`,
    'g'
  );
  const encontrados = html.match(patron);
  if (!encontrados) throw new Error(`No encontre el marcador data-metrica="${nombre}"`);
  if (encontrados.length > 1) {
    throw new Error(`El marcador data-metrica="${nombre}" aparece ${encontrados.length} veces`);
  }
  return html.replace(patron, `$1${valor}$3`);
}

/* ------------------------------------------------------------------ */

async function principal() {
  if (!LLAVE) throw new Error('Falta la variable de entorno YOUTUBE_API_KEY');

  const cifras = await pedirEstadisticas();

  const antes = readFileSync(ARCHIVO_PAGINA, 'utf8');
  let despues = antes;
  despues = reemplazar(despues, 'suscriptores', exacto(cifras.suscriptores));
  despues = reemplazar(despues, 'videos', exacto(cifras.videos));
  despues = reemplazar(despues, 'vistas', compacto(cifras.vistas));

  if (despues === antes) {
    console.log('Las cifras ya estaban al dia, no toco nada.');
    return;
  }

  writeFileSync(ARCHIVO_PAGINA, despues);
  console.log(
    `Actualizado: ${exacto(cifras.suscriptores)} suscriptores, ` +
    `${exacto(cifras.videos)} videos, ${compacto(cifras.vistas)} vistas.`
  );
}

principal().catch((error) => {
  console.error(`No pude actualizar las metricas: ${error.message}`);
  process.exit(1);
});
