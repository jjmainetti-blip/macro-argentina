# Macrodatos (macrodatos.ar) — Cloudflare

Migración de la v63 desde Netlify a Cloudflare Workers + Static Assets.

## Arquitectura
- `public/`: frontend estático.
- `src/worker.mjs`: router del Worker.
- `src/api/macro-data.mjs`: backend de `/api/macro-data`.
- `src/api/calendar-data.mjs`: backend de `/api/calendar-data`.
- `wrangler.jsonc`: configuración de Cloudflare.

## Deploy recomendado (Cloudflare Dashboard + GitHub)
1. Subir este proyecto a un repositorio GitHub.
2. En Cloudflare: Workers & Pages → Create → Import a repository.
3. Seleccionar el repositorio.
4. Build command: dejar vacío (no hay build del frontend).
5. Deploy command: `npx wrangler deploy`.
6. Cloudflare detectará `wrangler.jsonc` y publicará frontend + APIs como una sola aplicación.

## Deploy desde terminal
```bash
npm install
npx wrangler login
npm run deploy
```

## Desarrollo local
```bash
npm install
npm run dev
```

Las URLs del navegador permanecen iguales: `/api/macro-data` y `/api/calendar-data`.


## v66
- Explorador de tarjetas: últimas 12 observaciones disponibles.
- Resultado fiscal: histórico mensual primario y financiero incorporado desde publicaciones oficiales de Hacienda.
- Mora bancaria: histórico reciente total/familias/empresas incorporado desde Informe sobre Bancos del BCRA.
- Las tarjetas sin histórico verificable siguen sin interpolación artificial.


## v66
Tarjetas: últimas 12 observaciones disponibles. Se incorporan históricos de resultado fiscal, cemento AFCP, ISAC INDEC, patentamientos ACARA, crédito BCRA y mora bancaria.

## v103 — históricos snapshot-first

La API `/api/macro-data` conserva el último snapshot válido por fuente y fusiona las actualizaciones sin permitir que una respuesta parcial recorte una serie histórica ya almacenada.

Persistencia:
- `MACRO_STORE` (Cloudflare KV, recomendado): conserva el snapshot entre isolates y despliegues.
- Sin KV: el Worker conserva snapshot durante la vida del isolate y el navegador conserva el último `/api/macro-data` válido en `localStorage` (`macroArgentinaSnapshotV102`).
- Los mercados intradiarios continúan fuera de este snapshot y se consultan por `/api/markets`.

Para activar persistencia durable, crear un namespace KV en Cloudflare y vincularlo al Worker con el nombre de binding exacto `MACRO_STORE`. No se incluye un `namespace_id` ficticio en `wrangler.jsonc` porque impediría desplegar el proyecto en otra cuenta.


## v104 — snapshot histórico completo
IPC, IPI, ISAC, balanza comercial, recaudación e ICG se incluyen localmente. Las fuentes remotas sólo refrescan o agregan períodos nuevos; una respuesta más corta no elimina historia local.


## v113 — tarjetas sin gráfico histórico
Síntoma: inflación nacional, inflación CABA, EMAE, IPI, recaudación, ICG, patentamientos, ISAC, resultado fiscal, crédito privado y mora bancaria abrían el explorador sin gráfico.

Causas corregidas:
1. `/api/macro-data` fallaba siempre: llamaba a `activityPulse()`, que no existía (ReferenceError). Se implementó la función y cada fuente corre aislada, de modo que un error en una no tumba la respuesta completa.
2. El histórico local (`macro-history.json`) se guardaba en `kpiSourceCache.sources.*`, pero las tarjetas leen `kpiSourceCache.*`; además la respuesta de la API reemplazaba el objeto entero. Ahora hay dos capas (local y API) que se fusionan siempre.
3. EMAE e ISAC llegan de Datos Argentina como fracción (0,064 = 6,4%) y se redondeaban a 0,1. Se convierten a %.
4. EMAE, crédito, mora, resultado fiscal y patentamientos no tenían histórico local: se agregaron a `macro-history.json` y a `bundled-history.mjs`.
5. Caché de `fetch` del Worker sin vencimiento (datos viejos mientras viviera el isolate): ahora 10 minutos.
6. Mora: los meses del Informe sobre Bancos se calculan dinámicamente (antes, lista fija hasta jul-2026) y la base es la serie oficial `332.2_SISTEMA_FIADA__53`.

Fuentes de los históricos agregados:
- EMAE: `143.3_ICE_SERVIA_2004_A_25` · Crédito: `91.1_PEFPC_0_0_35` · Mora: `332.2_SISTEMA_FIADA__53` + Informe sobre Bancos (may–jul 2026).
- Resultado fiscal: IMIG `452.3_RESULTADO_RIO_0_M_18_54` y `452.3_RESULTADO_ERO_0_M_20_25`, acumulado en el año sobre PIB nominal INDEC `4.4_OGP_2004_T_17` (promedio de trimestres anualizados; para el año en curso el PIB se estima con el año anterior × variación de los trimestres publicados). Se refresca en vivo.
- Patentamientos: ACARA/SIOMAA (informes mensuales). ACARA no ofrece una API pública, así que esta serie **se actualiza a mano**: agregar el mes nuevo en `autosMonthly` (`public/macro-history.json`) y en `activityPulse.autos` (`src/api/bundled-history.mjs`).

Chequeo: `npm run validate:snapshot`.


## v114 — EMAE, crédito y mora
- **EMAE**: la tarjeta muestra grande la variación mensual desestacionalizada y abajo la interanual del mismo mes. El gráfico muestra los últimos 60 meses de la variación mensual s.e. (`143.3_ICE_SER_VM_2004_A_34`, INDEC vía Datos Argentina).
- **Crédito privado**: el gráfico muestra la variación mensual real sin estacionalidad de los préstamos en pesos al sector privado, tal como la publica el BCRA en el Informe Monetario Mensual (no hay serie descargable). Nov-2021 y feb-2024 quedan como hueco porque el BCRA no publicó la cifra total. El Worker lee los últimos informes para incorporar meses nuevos.
- **Mora bancaria**: gráfico de líneas con total, familias y empresas, últimos 10 años (121 meses), desde el Anexo del Informe sobre Bancos (hoja "Calidad de Cartera (por líneas)"). El Worker lee esa hoja directamente.


## v115 — tarjetas: orden, semáforo y presentación única
- **Orden**: las tarjetas se ordenan por período de referencia, del más reciente al más antiguo (empates: orden original). Se reordenan solas cuando llega un dato nuevo.
- **Presentación**: todas las tarjetas se arman en `renderKpiCards()` (app.js) desde los mismos datos que los gráficos.
  - Inflación nacional y CABA: grande la variación mensual; abajo p.p. vs mes anterior e interanual.
  - EMAE, IPI e ISAC: grande variación mensual desestacionalizada; abajo interanual (IPI `453.1_SERIE_DESEADA_0_0_24_58`, ISAC `33.2_ISAC_SIN_EDAD_0_M_23_56`). Sus gráficos pasan a la misma medida.
  - Recaudación: grande interanual real; abajo interanual nominal.
  - Crédito: grande mensual real s.e.; abajo interanual nominal.
  - Cemento y patentamientos: grande interanual; abajo volumen del mes.
  - Confianza en el gobierno: grande variación mensual; abajo puntos e interanual.
  - Niveles (una variación no tiene sentido): pobreza, balanza, resultado fiscal y mora; abajo la comparación en p.p. o USD.
- **Semáforo** (verde favorable / amarillo neutral / rojo desfavorable; el motivo aparece al pasar el mouse):
  - Inflación: baja/sube más de 0,1 p.p. vs mes anterior. Mora: ídem. Pobreza: ±0,3 p.p.
  - EMAE, IPI, ISAC, crédito: variación mensual s.e. mayor/menor a ±0,1%.
  - Recaudación real, cemento, patentamientos: interanual mayor/menor a ±0,5%.
  - Confianza: variación mensual mayor/menor a ±1%.
  - Balanza: verde superávit ≥ año anterior; amarillo superávit menor; rojo déficit.
  - Resultado fiscal: verde superávit primario y financiero; amarillo sólo primario; rojo déficit primario.
  - Los umbrales están en `computeKpiCards()` (función `signalFrom(valor, banda, mayorEsMejor)`).


## v116 — ILA e IGA
- **Índice Líder de Actividad (ILA-ARG)**, CICEc (Bolsas de Comercio de Santa Fe y Rosario). El Worker busca el Excel vigente en `cicec.ar/base-de-datos` (`Data_ARG_AAAAMM.xlsx`, hoja "CICEC") y lee nivel, tasa mensual, interanual e índice de difusión. Ojo: en esa hoja los meses son números de Excel y octubre llega como `AAAA.1`; el lector lo contempla. Tarjeta: grande variación mensual; abajo interanual e índice de difusión. Gráfico: variación mensual, últimos 60 meses. CICEc publica ~fin de cada mes.
- **Índice General de Actividad (IGA-OJF)**, Orlando J. Ferreres & Asociados. El Worker toma el enlace vigente a la síntesis pública (PDF en Google Drive) desde `ojf.com/Informes-Libre-Acceso`, lo descarga y lee la tabla de los últimos ~37 meses con un extractor de texto de PDF propio (sin dependencias). Tarjeta: grande variación mensual desestacionalizada; abajo interanual (igual que EMAE). Gráfico: variación mensual s.e. de los meses publicados. La serie completa de OJF es sólo para clientes; el sitio acumula los meses nuevos a medida que salen (con KV), sin borrar los anteriores. Los últimos 4 meses los revisa OJF y se actualizan solos.
- Si OJF cambia el formato del PDF o CICEc el de la planilla, el sitio sigue mostrando el último dato incluido y la API informa el error en `refreshError`.


## v117 — gráficos de dólar, riesgo país, Merval, tasa y salario
**Causa**: una sola llamada a `/api/macro-data` hacía 66+ pedidos externos. Cloudflare limita los pedidos por invocación (50 en el plan gratuito) y los que exceden fallan; esos cinco gráficos no tenían histórico local, así que quedaban vacíos.

**Cambios**
- La API se divide en grupos: `/api/macro-data?group=core|history|markets|activity|leading` (entre 4 y 24 pedidos cada uno). El sitio los pide en paralelo y procesa cada uno al llegar. Sin `group` sigue devolviendo todo (compatibilidad), pero el sitio ya no lo usa.
- Snapshot por grupo en KV (`macro:snapshot:v117:<grupo>`).
- Histórico local para mercados y salario (`marketsHistory` en `macro-history.json` y en `bundled-history.mjs`), generado con las mismas funciones del backend sobre datos reales al 30-sep-2026. Diario: últimos 400 días; el resto mensual/anual. La API agrega el diario completo cuando responde.
- RIPTE: la página de argentina.gob.ar pasa a ser opcional (antes, si no respondía, se perdía toda la serie aunque el CSV oficial ya se hubiera leído).
- CPI de EE.UU. (BLS): si la API no responde se usa el respaldo; antes se perdía el tipo de cambio real (TCR).


## v118 — calculadora de actualización (ICL, CER, UVA)
- **Causa**: ICL, CER y UVA dependían sólo de la API, que los lee del archivo plano del BCRA (`tas5_ser.txt`, ~3,8 MB). Si el BCRA rechaza o demora el pedido desde Cloudflare, la calculadora los deshabilitaba y sólo quedaba el IPC.
- **Respaldo local**: `public/contract-indices.json` (≈165 KB) con las series diarias completas — ICL (7988) desde 2020, CER (3540) desde 2002, UVA (7913) desde 2016 — en formato compacto (fecha inicial + valores consecutivos). La API suma los días nuevos cuando responde.
- Los pedidos a sitios oficiales (BCRA, INDEC, argentina.gob.ar) se hacen con un agente de navegador estándar.
- Resultado con más precisión: índices con hasta 4 decimales, variación con 2 y factor con 4.
- Para actualizar el respaldo a mano: descargar `tas5_ser.txt` del BCRA y regenerar el JSON (series 7988, 3540, 7913).


## v119 — Merval y riesgo país diarios; RIPTE en ARS constantes
- **Merval** diario desde el 8-oct-1996 (`public/markets-daily.json`, formato compacto). Selector: **USD constantes (TCR)** (por defecto) o **Puntos**.
  - USD: 1996–2001 a 1 peso = 1 USD (convertibilidad); ene–mar 2002 sin tipo de cambio diario (hueco); mar-2002–2010 ÷ dólar mayorista A3500 (BCRA, `168.1_T_CAMBI500_D_0_0_17`); 2011–2012 ÷ dólar libre como aproximación al CCL; desde 2013 Merval CCL (zion.ar).
  - USD constantes: se ajusta por CPI-U de EE.UU. (FRED `CPIAUCNS`) al último mes disponible.
- **Riesgo país** diario desde el 22-ene-1999 hasta el último cierre (ArgentinaDatos).
- La API (`group=markets`) agrega los últimos 400 días de ambas series; el histórico completo viene del archivo local.
- El gráfico histórico acepta datos diarios: rango 5/10/20 años, selector de período por año y zoom.
- **RIPTE**: por defecto en ARS constantes. Si la cadena IPC completa no está disponible, se deflacta con el IPC INDEC mensual (histórico local desde 2017) y, hacia atrás, la inflación anual dic/dic repartida por mes.


## v120 — "Mercados ahora" en vivo (cada 30 s)
- **Refresco**: el bloque consulta `/api/markets` cada 30 segundos mientras la pestaña está visible, y de inmediato al volver a ella. La insignia muestra la hora de la última actualización.
- **Sello de tiempo** en cada valor: "Hoy · HH:MM · fuente" si es de la rueda del día; "Cierre dd/mm/aaaa · fuente" si es un cierre anterior.
- **Riesgo país**: Ámbito (JSON público) → Rava (sólo si dice "actualizado" hoy) → Infobae → último cierre de ArgentinaDatos. Antes se caía casi siempre al último cierre (fecha de ayer).
- **Merval**: BYMA (API pública BYMADATA, cotización del día y cierre anterior) → Rava (~10 min de demora) → zion.ar (último cierre).
- **Carga sobre las fuentes**: `/api/markets` comparte una respuesta de 20 s (Cache API + memoria del isolate); los históricos usados para el cierre anterior se reutilizan 1 hora.


## v131 — mora bancaria en un grupo propio

- En macrodatos.ar (plan pago ya activo) todos los grupos respondían salvo `activity`, que seguía con error 1102 en ~0,6 s: el anexo xlsx del Informe sobre Bancos del BCRA es un libro grande y leerlo entero supera la memoria por invocación.
- La mora (`arrearsHistorical`) pasa a un grupo propio (`/api/macro-data?group=banks`) y del anexo se lee sólo la hoja “Calidad de Cartera (por líneas)” en modo compacto. Si aun así fallara, sólo afecta a esa tarjeta (EMAE, ISAC, crédito, fiscal y cemento quedan independientes).

## v130 — nuevo nombre: Macrodatos (macrodatos.ar)

- Marca, título, descripción y etiquetas para compartir (Open Graph, `canonical` → https://macrodatos.ar/). Los pedidos del Worker a las fuentes se identifican como `Macrodatos/1.0 (+https://macrodatos.ar)`.
- **Límite de CPU (error 1102):** en macrodatos.ar varias llamadas a `/api/macro-data` devolvían “Worker exceeded resource limits”: el plan gratuito permite 10 ms de CPU por invocación y descargar/parsear las fuentes y fusionar los históricos lo supera. Ahora las visitas leen el snapshot de KV (< 2 ms) si tiene menos de 15 minutos; el trabajo pesado queda para la revisión programada. Para que esa revisión no se corte, se recomienda el plan Workers Paid (30 s de CPU por invocación).
- El nombre interno del Worker (`macro-argentina-dashboard`) se mantiene a propósito: cambiarlo crearía un Worker nuevo en Cloudflare y perdería el dominio, el KV y las tareas programadas ya configuradas.

## v130 — más precios históricos para “La economía cuando naciste”

- `data/precios.xlsx`: +174 observaciones (columna nueva **Mes** y **Origen** = “v130 búsqueda complementaria”), con la misma metodología: precio nominal en la moneda de cada fecha, fuente y tipo de dato. Principales fuentes: informes de IPC de INDEC con precios promedio (2002–2008 y 2016+), IDECBA (precios de diciembre 2012–2020), Revista Corsa / Parabrisas / Test del Ayer (autos y nafta), CECHA y prensa (nafta), IDECBA (m² 2012–2014).
- Excluidas: testimonios sin fuente documental (leche 1989), datos de otra provincia (pan 2010, La Pampa), precios “filtrados” del INDEC intervenido cuando hay alternativa de mercado (pan 2012) y referencias de m² de segmentos de lujo o redondeadas (1981, 1982, 1990, 1992, 1996).
- Autos con precio publicado en dólares (1991–1998) se pasan a pesos con el tipo de cambio del mes; departamentos con precio en pesos (2000) se pasan a USD/m².

## v129 — “La economía cuando naciste”: salarios 1940–1993 y más precios

- **Salarios:** hasta diciembre de 1993 se usa el salario medio industrial nominal mensual (`data/salarios.xlsx`, con su moneda por fila); desde julio de 1994, el RIPTE. Enero–junio de 1994 se interpola en términos reales con el IPC (los niveles empalman: dic-1993 $ 862,5; jul-1994 $ 874,9). Se dejó de usar el SMVM.
- **Precios:** se incorporó `data/precios.xlsx` (1940–2026; pan, leche, asado, aceite, harina, pescado, papa, pollo, azúcar, manteca, vino, nafta, huevos, café, yerba, arroz, moto, autos 0 km y USD/m² de departamentos) a los precios que ya tenía la sección. Cada observación se fecha en su mes (diciembre/julio/mes indicado; promedios anuales a julio). Autos: el más barato del período.
- **Regla de estimación:** precio exacto del mes si existe; si no, interpolación del precio **real** (IPC; IPC-U de EE.UU. para valores en dólares) entre la observación anterior y la siguiente cuando están separadas por **hasta 24 meses**; en los extremos, la observación más cercana (hasta 6 meses) actualizada por IPC. Si no se cumple, el bien **no se muestra**. Lo mismo para los indicadores sin dato (no hay más “sin dato”).
- Control de calidad: se excluye una observación cuyo precio real salta más de 3 veces contra la vecina (pescado 1955: m$n 12,48 vs 2,05 en 1954).
- Para regenerar: `python3 scripts/build-birth-economy.py <carpeta-de-insumos>` (lee `data/*.xlsx`).

## v128 — actualización automática general de todas las tarjetas

**Diagnóstico.** Había tres tipos de problema:
1. Tarjetas sin fuente en vivo (sólo la línea de base incluida en el sitio): **patentamientos**, **inflación CABA** y **pobreza**. El cemento se consultaba sólo desde el navegador (sin revisión programada ni KV).
2. Lecturas que nunca llegaban al último dato: la API de series de Datos Argentina devuelve como máximo 1.000 filas y se pedían las **más antiguas** (series diarias o largas quedaban truncadas). Ahora se piden las más recientes (`sort=desc`).
3. Fechas fijas que iban a romperse en 2027 (`end_date=2026-12-31` en RIPTE y balanza comercial; cemento con `after=2026-08`). Ahora son dinámicas.

**Fuentes nuevas** (`src/api/live-sources.mjs`):
- Patentamientos: comunicado mensual de **ACARA** (API pública de su sitio, `api.acara.org.ar/api/v1/views/index`); toma el mes nuevo, el mes anterior revisado y el mismo mes del año previo.
- Inflación CABA: IPCBA nivel general (IDECBA) vía Datos Argentina (`193.2_NIVEL_GENERAL_2021_0_13_2`).
- Pobreza: INDEC EPH, personas, por semestre (`64.2_POBLACION_NUA_0_0_34_74`). La tarjeta compara contra el mismo semestre del año anterior y contra el semestre previo.
- Cemento: AFCP desde el Worker (grupo `activity`), además de la consulta existente del navegador.

**Motor de frescura** (`src/api/freshness.mjs`): cada tarjeta tiene su frecuencia, grupo y fecha esperada de publicación (calendario oficial cuando existe —INDEC, ARCA, BCRA, Economía— y si no, el rezago habitual del organismo). Estados: *al día*, *esperando* (ya debería estar publicado) y *demorado* (más de 20 días).

**Revisión programada cada 5 minutos** (dos Cron Triggers desfasados): cada ejecución refresca un grupo; si hay tarjetas “esperando”, 2 de cada 3 ejecuciones se dedican a esos grupos. Resultado: el dato nuevo se captura entre 5 y 20 minutos después de publicado, sin visitas.

**Transparencia:** `GET /api/status` devuelve el estado de cada tarjeta; cada tarjeta muestra abajo “Próximo dato (mes): ~fecha”, “Buscando … · previsto …” o “demorado en la fuente”.

## v127 — “Último dato publicado”

- Bug: `applyReleases` usaba un formateador inexistente (`moneyMillionsToBillions`); cada vez que ARCA respondía, la función fallaba y el bloque quedaba fijo en el ICG. Se agregó el formateador.
- El bloque ahora se ordena por **fecha de publicación** (ARCA: “Publicado dd/mm/aaaa” del comunicado; ICG; balanza de pagos INDEC; IPC y RIPTE con su calendario habitual cuando la fuente no informa la fecha) y usa los datos fusionados (API + respaldo), así funciona aunque la API falle.
- Recaudación: muestra monto, variación nominal y real (marcada “est. REM” mientras no hay IPC).

## v126 — recaudación real estimada con el REM

- Mientras INDEC no publica el IPC del mes, la tarjeta de recaudación calcula la variación **real** con la inflación mensual esperada por el **REM del BCRA** (mediana): índice IPC del último mes publicado × (1 + REM). Hasta dos meses encadenados.
- La tarjeta lo indica: “interanual real estimada” y “IPC estimado con REM (1,8% en sep 2026)”; el gráfico marca ese mes como “(est.)”. Cuando INDEC publica el IPC, se reemplaza solo por el cálculo oficial.
- Backend: `rem()` ahora lee el Excel de tablas del REM más reciente (`relevamiento-expectativas-mercado-tablas-AAAA-MM.xlsx`, hoja “Cuadros de resultados”, bloque IPC nivel general, filas “var. % mensual”) → `sources.rem.cpiExpected.monthly`. Línea de base: REM de agosto 2026 en `macro-history.json` (`remCpiExpected`).

## v125 — revisión automática y memoria permanente (Cloudflare KV + Cron)

- `wrangler.jsonc`: KV `MACRO_STORE` (namespace `macro-argentina-store`, id `e8a8039f8ebd44eaac002420f0174a38`) y Cron Trigger `17 * * * *`.
- `src/worker.mjs` → `scheduled()`: cada hora actualiza un grupo de `/api/macro-data` (horas pares: `core`; impares: rotan `history`, `markets`, `activity`, `leading`, `external`). Así cada invocación respeta el límite de 50 pedidos externos del plan gratuito.
- Snapshots en KV (`macro:snapshot:v125:<grupo>`): sólo se escriben si cambian los datos y como máximo cada 20 minutos por grupo en visitas (la revisión programada siempre puede escribir) → < 500 escrituras/día, dentro del límite gratuito de 1.000.
- Control: Workers → macro-argentina-dashboard → Logs muestra `cron <grupo>: guardado=kv|unchanged …` en cada ejecución.

## v124 — recaudación ARCA: se toma siempre el último comunicado

- Causa del atraso: el Worker leía siempre la misma página de ARCA (la novedad de agosto, `id=5882`), pero ARCA publica cada mes una novedad nueva con otro `id`. Además, el dato leído quedaba sólo como “último dato” y no se agregaba a la serie que usa la tarjeta.
- Ahora el Worker abre la última novedad conocida, sigue los enlaces “Recaudación tributaria de <mes>” del recuadro *Últimas novedades* y se queda con el mes más reciente; ese mes se agrega al histórico (tarjeta y gráfico). El año se deduce de la fecha “Publicado: dd/mm/aaaa” (la de diciembre sale en enero).
- Lectura de texto más tolerante (acentos como entidades HTML, “incremento/aumento interanual”, montos en millones o billones) y agente de navegador para ARCA.
- Línea de base actualizada con septiembre 2026: $ 21.358.918 millones, +38,3% interanual. Mientras INDEC no publique el IPC de septiembre, la tarjeta muestra la variación nominal; cuando salga, pasa sola a real.

## v123 — “La economía cuando naciste”

- Nueva sección (menú: **Cuando naciste**, ancla `#nacimiento`, se puede compartir un mes con `#nacimiento-AAAA-MM`). Se elige mes y año (enero 1943 → hoy) y muestra:
  - **Presidente/a y ministro/a de Economía** de ese mes, con foto (Wikipedia / Wikimedia Commons) y período en el cargo; si hubo cambios durante el mes, se listan también.
  - **Inflación** mensual e interanual (IPC INDEC 1943–2006, IPC San Luis 2007–2016, IPC Nacional desde 2017; la misma cadena del gráfico histórico).
  - **PBI**: variación real del año (Cuentas Nacionales 1935–62 hasta 1960; Banco Mundial/INDEC desde 1961).
  - **Sueldo a valores de hoy**: RIPTE desde julio 1994. Antes no existe una serie oficial de sueldo promedio, así que se usa el **salario mínimo, vital y móvil** (desde 1965), con la aclaración en pantalla. Se compara con el valor actual de la misma serie.
  - **Dólar oficial** en la moneda de la época y a valores de hoy (**TCR bilateral**: ajustado por IPC de Argentina y de EE.UU.); dólar libre y brecha cuando hay dato (mensual desde 1991, referencia anual antes).
  - **Moneda vigente** (m$n, $ ley 18.188, $a, austral, peso) y su equivalencia con el peso actual; avisa si la moneda cambió ese mes.
  - **¿Cuánto costaba?**: pan, asado, leche (INDEC, precios promedio GBA), auto 0 km más barato y departamento de 50 m² en CABA, expresados en sueldos (o kg/litros por sueldo) entonces y hoy. Se usa el precio publicado más cercano (≤ 12 meses para alimentos, ≤ 18 para auto y departamento) y cada precio enlaza a su fuente. No se estima nada: sin dato, se indica “Sin dato para esa época”.
- Datos: `public/birth-economy.json` (≈165 KB, se carga sólo cuando la sección se acerca a la pantalla) y `public/birth.js`. Todos los montos están guardados en pesos actuales equivalentes; el navegador los convierte a la moneda de cada época.
- Para regenerar el JSON: `python3 scripts/build-birth-economy.py <carpeta>` con los insumos descriptos en el encabezado del script.

## v122 — tarjeta de balanza de pagos (INDEC)

- Nueva tarjeta **Balanza de pagos** (INDEC, trimestral): grande el saldo de la cuenta corriente en millones de USD (superávit/déficit); abajo la diferencia contra el mismo trimestre del año anterior y la variación de reservas internacionales por transacciones.
- Semáforo: verde = superávit igual o mayor que un año atrás; amarillo = superávit menor, o déficit pero menor que un año atrás; rojo = déficit igual o mayor.
- Gráfico (últimos 10 años): barras apiladas con los saldos de bienes, servicios, ingreso primario e ingreso secundario, y línea con el saldo de la cuenta corriente.
- Actualización automática: el Worker lee el archivo SDMX oficial `https://www.indec.gob.ar/ftp/cuadros/economia/BOP.xml`, que INDEC reemplaza en cada publicación trimestral. Va en un grupo propio de la API (`/api/macro-data?group=external`, 1 pedido externo) para no sumar CPU a los otros grupos. Si INDEC no responde, se usa el último snapshot o la línea de base incluida (2006-T1 a 2026-T2, publicada el 29/09/2026).
- `scripts/validate-snapshot.mjs` verifica que la cuenta corriente sea igual a la suma de sus componentes en todos los trimestres.

## v121 — gráfico del dólar: series diarias y mensuales desde 1991
- `public/fx-daily.json` (≈120 KB, formato compacto) con el dólar **libre** y el **oficial** diarios desde el 1-abr-1991:
  - 1991-04 a 2001-12: 1 peso = 1 USD (convertibilidad, días hábiles).
  - Libre: desde 2002-01-11 dólar informal/blue (Ámbito, `mercados.ambito.com/dolar/informal/historico-general`).
  - Oficial: 2002-01-11 a 2002-04-08 mayorista; desde 2002-04-09 oficial BNA (Ámbito).
  - Días posteriores al último dato de Ámbito: ArgentinaDatos (que redondea a pesos enteros en 2011-2012, por eso no se usa en ese tramo).
- En el navegador se derivan, con un único método para todo el período: **mensual** (último dato del mes), **ARS constantes** (IPC INDEC mensual; antes de 2017, inflación anual dic/dic repartida por mes), **TCR** (ARS constantes × CPI-U EE.UU.) y **brecha** diaria y mensual (antes la brecha mensual no existía).
- La frecuencia **anual** mantiene la serie larga del backend (desde 1928).
- La API (`group=markets`) envía sólo los últimos 400 días diarios del dólar; el resto viene del archivo local.

## v132 — salario histórico sin saltos artificiales
- La serie mensual de `data/salarios.xlsx` (1943–1993) tenía escalones de un mes a otro que no son económicos: mensualizaciones hechas año por año (salto en cada enero: 1945–49, 1964–67, 1973–77, 1982, 1985, 1986, 1989, 1991, 1992), empalmes con crecimiento nominal constante todo el año (1982, 1985, 1989: +31,2 % todos los meses) y trimestres planos (1975–1981). Ej.: dic-1988 → ene-1989 subía +93,5 % nominal (+78 % real).
- `scripts/build-birth-economy.py` reconstruye la trayectoria con benchmarking tipo Denton: minimiza los cambios mensuales del salario real (deflactado por IPC) con la restricción de que el **promedio nominal de cada año sea exactamente el de la serie original** (se verifica con assert). En años derivados de un índice mensual oficial (1983–84, 1986–88, 1990, 1992–93) se conserva su perfil mensual, suavizado con media móvil de 5 meses para quitar picos estacionales.
- Resultado: entre 1943 y 1993 ningún mes varía más de ±7 % real. Los únicos cambios mensuales grandes que quedan son reales y en RIPTE: abril 2002 (−9 %), diciembre 2023 (−14 %) y la recuperación de abril 2024.
- Limitación: en años con sólo un promedio anual (p. ej. 1989, 1975) la serie no puede mostrar la caída y recuperación dentro del año (hiperinflación, Rodrigazo); el nivel anual sí es el correcto.

## v133 — “Mercados ahora” muestra siempre el último dato al abrir
- Antes, al entrar se veían unos segundos valores viejos (los escritos en `index.html` o una copia local de otro día) hasta que respondía `/api/markets`, que en frío tarda 1–5 s porque consulta BYMA, Rava, dolarapi, etc.
- Ahora el Worker atiende también la portada (`run_worker_first` incluye `/` y `/index.html`) y escribe en el HTML, con `HTMLRewriter`, los últimos valores guardados en KV (`markets:latest`). El navegador recibe además ese dato en `window.__MARKETS__`.
- `/api/markets` guarda cada respuesta en KV, responde desde KV si tiene menos de 60 s y nunca retrocede: si una fuente falla o devuelve un cierre más viejo que el guardado, conserva el más reciente. El cron renueva ese dato en cada ejecución (cada 5 min) aunque nadie visite el sitio.
- En el navegador, cada indicador sólo se reemplaza por uno de igual o mayor fecha (HTML del servidor, copia local o API). `index.html` ya no trae valores fijos: si todo falla muestra “—”.

## v134 — “Último dato publicado” también abre con el dato correcto
- La lógica que elige la publicación más reciente pasó a `public/releases.js` y la usan **el navegador y el Worker** (misma función, mismo texto).
- El Worker la calcula sobre los snapshots de KV (grupos core, external y activity), guarda el resultado chico en KV (`release:latest`, se recalcula cada 10 min en segundo plano y en cada ejecución del cron) y lo escribe en el HTML de la portada junto con “Mercados ahora”.
- En el navegador ya no se pinta primero el ICG fijo ni datos parciales mientras llegan los grupos: se muestra el dato del servidor o la copia local, el más reciente, y sólo se reemplaza por una publicación de igual o mayor fecha.

## v135 — sección “Un día como hoy”
- Nueva sección después de “Pulso económico” (y en el menú): un hecho económico por cada día del año (366, incluido el 29 de febrero), con año, “hace N años”, categoría, texto breve y fuente; botones para recorrer días anteriores/siguientes y “También un día como hoy” con hasta 3 hechos más de la misma fecha.
- `scripts/build-efemerides.py` arma `public/efemerides.json` con prioridad por importancia (campo `w`):
  1. `data/efemerides-curadas.json`: 340 hechos con fecha exacta y fuente (planes, cambios de moneda, devaluaciones, defaults y canjes, acuerdos con el FMI, leyes, renuncias, crisis bancarias, privatizaciones). Para agregar o corregir uno, editar ese archivo y volver a correr el script.
  2. Asunciones de ministros de Economía/Hacienda (de `birth-economy.json`), con más peso para los más relevantes (Cavallo, Martínez de Hoz, Krieger Vasena, Sourrouille, Caputo, etc.).
  3. Ruedas extremas calculadas con las series del sitio: caídas/subas del Merval ≥ 6% (desde 1996) y saltos del riesgo país (desde 1999), con filtros de datos aislados, control cruzado con el Merval en USD desde 2013 y contexto cuando la causa es conocida.
- Resultado: 240 días con un hecho histórico como principal, 23 con una asunción de ministro y 103 con un dato extremo de mercado.

## v136 — menú móvil
- El botón ☰ de la versión móvil no tenía código asociado (el CSS esperaba la clase `open` en `#nav`, pero nadie la ponía). Ahora abre y cierra el menú (cambia a ✕), y se cierra al elegir una sección, al tocar fuera, con Escape o al agrandar la ventana.

## v137 — pobreza semestral, ISAC interanual y ventas minoristas CAME
- **Pobreza:** el gráfico histórico y el de la tarjeta muestran las dos mediciones semestrales de INDEC (1S y 2S) en 2003–2006 y desde 2016 (claves AAAA-06 / AAAA-12 en la serie histórica). Antes se veía un solo semestre por año (y mezclaba el 2.º semestre hasta 2024 con el 1.º desde 2025).
- **ISAC:** la API de Datos Argentina entrega la variación interanual como fracción (−0,045 = −4,5%). La conversión a porcentaje se saltaba porque exigía que todos los valores fueran ≤1,5 en módulo y el rebote de abril 2021 (+240%) lo impedía: la tarjeta mostraba 0,0%. Ahora la serie de la API se convierte siempre, y `fractionMapToPct` decide por el percentil 80.
- **Ventas minoristas pyme (CAME):** tarjeta nueva en Pulso económico (interanual real; abajo, variación mensual desestacionalizada y acumulada del año), gráfico con barras interanuales + línea mensual, entrada en “Último dato publicado” y en el motor de frescura. Histórico ene-2024–sep-2026 tomado de la Tabla 1 del informe de septiembre 2026 (en dic-2025 la variación mensual se toma del gráfico del informe, −5,2%, porque la tabla la muestra sin signo). Actualización automática: `cameLive()` lee los comunicados de redcame.org.ar/prensa.

## v138 — tablero ordenado por fecha de publicación; pobreza en línea; PIB en barras
- Las tarjetas de Pulso económico se ordenan por **fecha de publicación del dato que muestran** (la más reciente primero). La fecha sale de `cardPublication()` en `public/releases.js` (compartido navegador/Worker): (1) fecha exacta que informa la fuente (IPC, ARCA, ACARA, CAME, ICG, balanza de pagos); (2) el día en que el sitio detectó el período nuevo — el Worker lo guarda en KV (`cards:seen`) en cada revisión y lo inyecta en la portada como `window.__CARD_PUB__`; (3) si no, el calendario habitual del organismo (`PUB_RULES`). El HTML trae las tarjetas ya en ese orden para que no se reacomoden al cargar.
- Gráfico de la tarjeta de pobreza: línea (mediciones semestrales).
- Series históricas → PIB: barras verdes (crecimiento) y rojas (caída), con los mismos colores que los gráficos de las tarjetas.

## v139 — calculadoras al final del sitio y cuota de crédito UVA
- **Montos con decimales:** el campo de monto ya no exige múltiplos de 100 (era un `type=number step=100`). Ahora acepta cualquier valor, con coma o punto decimal (`parseAmountAR`: “1.234.567,89”, “1234567.89”, “1,5”), y el resultado muestra centavos.
- La sección **Calculadoras** pasó al final del sitio (y al final del menú).
- **Cuota de crédito hipotecario UVA** (`public/uva-calc.js`): banco o tasa propia (TNA), monto en USD, UVAs o pesos (con su equivalente en las otras unidades), dólar oficial BNA o MEP, plazo 5–30 años. Calcula con sistema francés la cuota inicial en UVAs, pesos y dólares, total a pagar, intereses e ingreso mínimo orientativo (relación cuota/ingreso del banco, 25% por defecto). Avisa si el plazo supera el máximo del banco.
- **Tasas por banco siempre actualizadas:** `/api/uva-loans` (`src/api/uva-loans.mjs`) consulta la API del Régimen de Transparencia del BCRA (`/transparencia/v1.0/Prestamos/Hipotecarios`), toma la línea UVA para vivienda única y permanente y, por entidad, la menor tasa para clientes (sueldo en el banco, cuenta o todos los clientes; si sólo hay otros segmentos lo indica). Caché de 30 min en el edge y 3 h en KV (`uva:loans`); si el BCRA no responde usa el último guardado y, como último recurso, `public/uva-loans.json`. La API informa TEA; la TNA se obtiene como 12 × ((1+TEA)^(1/12) − 1).

## v140 — cemento con cifras provisorias y Expectativas con el último REM
- **Cemento:** AFCP publica primero las cifras **provisorias** (`afcp.info/ESTADISTICAS/DESPACHO-MENSUAL/PAAAAMM/PAAAAMM.html`, enlazadas desde afcp.org.ar/despacho-mensual, en los primeros días del mes) y semanas después las definitivas. El sitio sólo leía las definitivas, por eso septiembre no aparecía. `cement-monthly.mjs` prueba la definitiva y, si no existe, la provisoria (`parseProvisional`: variación interanual del despacho total y toneladas del mes). La revisión automática empieza a buscar el dato nuevo desde el día 4 de cada mes. Septiembre 2026 incorporado: +4,5% interanual, 964 mil toneladas (provisorio).
- **Expectativas:** la sección era texto fijo (REM de agosto). Ahora se arma con el último REM que lee el Worker (`rem()`): PIB del año, dólar de diciembre, inflación de los próximos 12 meses (nuevo: se lee de la tabla xlsx), participantes y fecha de publicación; sin años fijos en las expresiones. REM de septiembre 2026 incorporado como respaldo (también actualiza la inflación esperada que usa la tarjeta de recaudación).

## v141 — Expectativas: REM en lugar de EcoGo y gráficos de evolución
- La tarjeta destacada de EcoGo (texto fijo) se reemplazó por la **inflación del mes esperada en el último REM** (primer mes del relevamiento sin dato oficial de INDEC).
- Las cuatro tarjetas de Expectativas se pueden tocar, como las del tablero, y muestran los **últimos 5 REM** (líneas, de claro a oscuro) contra el **dato oficial** (barras) cuando ya existe:
  - Inflación mensual: trayectoria mensual esperada en cada REM vs. IPC de INDEC.
  - Inflación a 12 meses: para cada REM, la inflación interanual implícita desde el mes del relevamiento (IPC ya publicado + inflación mensual esperada) y el valor esperado para los próximos 12 meses; barras: inflación interanual observada.
  - Dólar: tipo de cambio promedio mensual esperado vs. el oficial mayorista observado.
  - PIB: variación trimestral desestacionalizada esperada vs. la del EMAE desestacionalizado (aproximación del PIB; sólo trimestres completos).
- Datos: `macro-history.json → remSurveys` trae los relevamientos feb–sep 2026 (archivo histórico del REM del BCRA). Cada REM nuevo se agrega solo: `rem()` resume la tabla del mes con `remSurveyFromRows()` y lo guarda en `rem.surveys` (KV).

## v142 — IPI e ISAC el mismo día que publica INDEC; ISAC en la agenda y en “Último dato publicado”
- **Por qué no se actualizaban:** el sitio leía IPI e ISAC sólo de la API de Datos Argentina, que incorpora el mes nuevo varios días después del informe de INDEC. Ahora, además, se lee la portada de INDEC (`indec.gob.ar/indec/Portada`), que resume cada informe del día (“En agosto de 2026, el índice … cayó 3,2% respecto a igual mes … la serie desestacionalizada subió 1,9% …”) con `parseIndecNews()`. Si ese mes es más nuevo que el de Datos Argentina, se agrega; cuando Datos Argentina lo publica, su serie lo reemplaza.
- Agosto 2026 incorporado (y revisiones de 2025–2026 de los cuadros 1 de ambos informes): IPI −3,2% i.a. / +1,9% mensual s.e.; ISAC −4,4% i.a. / +0,4% mensual s.e.
- **Agenda:** se agregó el ISAC (7 oct, 6 nov y 9 dic) y se corrigió la fecha del IPI de septiembre (6 nov, no 9 nov), según el calendario oficial de INDEC. También se agregó la balanza de pagos del 3T (22 dic).
- **Último dato publicado:** incluye IPI e ISAC (con la fecha oficial del calendario de INDEC). Si el mismo día se publican varios datos, se muestran juntos.

## v143 — nuevo logo, portada centrada y compras del BCRA
- **Logo:** `public/logo.svg` (cuatro barras ascendentes en azules, vectorial a partir de la imagen enviada) en el encabezado y el pie, sobre un recuadro blanco para que se lea sobre el fondo oscuro; `public/favicon.svg` como ícono del sitio.
- **Portada:** el título “La economía argentina, en perspectiva.” es más chico y está centrado, con el texto y los botones; “Mercados ahora” pasa debajo, a todo el ancho, con las tarjetas alineadas en una fila (5 en escritorio, 3 en tablet, 2 o 1 en celular).
- **Compras BCRA:** nueva tarjeta en “Mercados ahora” con la última compra/venta neta de divisas del BCRA (API de Estadísticas del BCRA, variable 78 “Variación de reservas internacionales por compra de divisas”, millones de USD), el acumulado del mes y el nivel de reservas (variable 1). El BCRA publica este dato con 1–3 días hábiles de rezago; la tarjeta muestra la fecha de la operación.

## v144 — compras del BCRA del día (preliminar)
- La API oficial del BCRA (variable 78) incorpora la compra/venta diaria con 2–3 días hábiles de rezago (hoy, 7/10, llega hasta el 2/10). El BCRA informa el monto a la prensa al cierre de cada rueda, así que para los días que la API todavía no tiene se toma el monto de los titulares del día (Google Noticias, `bcraPressDays()`): por cada rueda se usa el monto que más se repite entre medios distintos, se descartan totales semanales o acumulados y las notas publicadas antes de las 15 h se asignan a la rueda anterior.
- La tarjeta indica “(preliminar)” mientras el dato no es oficial y lo reemplaza por el del BCRA cuando éste lo publica. Los días preliminares se guardan en KV para que el acumulado del mes no se pierda. Si falta alguna rueda en el acumulado del mes, se marca con “*”.

## v145 — compras del BCRA desde su cuenta de X
- Fuente principal del dato del día: la publicación de @BancoCentral_AR en X (API v2, `X_BEARER_TOKEN` cargado como secreto del Worker). `parseBcraPost()` toma el monto comprado/vendido y, si figura, el nivel de reservas.
- Para minimizar el costo (pago por publicación leída): sólo días hábiles de 16 a 21 h, como mucho una consulta cada 10 minutos (control en KV `x:bcra`), sólo publicaciones nuevas (`since_id`) y ninguna consulta cuando el dato del día ya se obtuvo. Ante 401/402/403/429 se suspende una hora.
- Prioridad: dato oficial del BCRA (API de Estadísticas) > publicación en X > titulares de prensa. `/api/status` muestra el estado de la lectura de X (`xBcra`: última consulta, último error, días leídos).

## v147 — diagnóstico del token de X
- El token `X_BEARER_TOKEN` se limpia antes de usarse (espacios, comillas o un "Bearer " pegado de más).
- `/api/status` → `xBcra.tokenShape` informa el largo y el tipo de credencial detectado (nunca el valor), y `lastError` incluye el detalle que devuelve X.
- Al cargar un token nuevo se reintenta enseguida, sin esperar el freno por un error anterior.

## v148 — muestra de publicaciones del BCRA en X
- `/api/status` → `xBcra.recent` muestra las últimas publicaciones leídas (texto recortado) y si se pudo extraer el dato; `lastRead` indica cuántas trajo la última consulta.
- Al cambiar el lector de publicaciones se vuelven a leer los últimos 8 días.

## v149 — compras del BCRA desde la placa #DataBCRA
- El BCRA publica en X la placa "Principales variables" (#DataBCRA): reservas y compra/venta de divisas vienen **en la imagen**, no en el texto.
- Se lee primero el texto del posteo y el texto alternativo de la imagen; si no traen el dato, la imagen se lee con **Workers AI** (binding `AI` en wrangler.jsonc; modelos `@cf/meta/llama-4-scout-17b-16e-instruct` y, de respaldo, `@cf/google/gemma-3-12b-it`). Se valida el resultado (compra/venta ≤ 5.000 M, reservas entre 10.000 y 200.000 M) y se toma la fecha escrita en la placa.
- Como mucho 6 lecturas de imagen por consulta (v150: de la más nueva a la más vieja) y sólo si falta el dato de ese día.
- `/api/status` → `xBcra.aiConfigured`, `aiError` y, en `recent`, `via` (texto, alt o imagen).

## v151 — "Mercados ahora" arriba del título
- El panel de mercados pasa arriba del título de la portada, con tarjetas compactas: textos de hora de actualización, fuente y reservas del mes más chicos.
- "Último dato publicado" muestra sólo el nombre corto del índice (IPI, ISAC, IPC…) y la fecha, sin el valor.

## v152 — promedio en el TCR, cronograma de ajustes y portada siempre fresca
- Gráfico del dólar: opción "Mostrar promedio del período" (línea punteada) para el rango elegido (5/10/20 años, máximo o fechas propias). El promedio se pondera por tiempo para que los tramos anuales, mensuales y diarios cuenten según el período que cubren. El resumen indica cuánto está el último dato por encima o por debajo del promedio.
- Calculadora de actualización: frecuencia de ajuste (mensual, bimestral, trimestral, cuatrimestral, semestral, anual u otra) con la tabla de todos los ajustes del período (índice, ajuste, acumulado y monto), el monto vigente y la fecha del próximo ajuste. Botones para compartir por WhatsApp, mail, copiar o el menú del sistema (public/update-schedule.js).
- Portada: el HTML se pide a los assets sin encabezados condicionales y sale con `cache-control: no-store`, sin ETag ni Last-Modified. Antes, un 304 hacía que el navegador reusara una copia vieja con valores de mercado de días atrás. También se pide el dato al instante si la página vuelve del caché de atrás/adelante.

## v153 — enlaces con ancla
- `macrodatos.ar/#calculadoras` (y cualquier otra sección) llega a la sección pedida: mientras la página termina de cargar se mantiene en pantalla aunque los gráficos de arriba crezcan; se deja de hacerlo cuando la persona se mueve o a los 12 s.

## v154 — Fuentes al final
- La sección "Fuentes y metodología" pasa al final del sitio, después de las calculadoras (también último en el menú).

## v155 — más precios en "La economía cuando naciste"
Búsqueda complementaria con el mismo criterio (precio nominal observado en su época, con moneda, mes, lugar y fuente enlazada en data/precios.xlsx, origen "v155 búsqueda complementaria"):
- INDEC, informes de prensa del IPC-GBA (cuadro "Precios al consumidor de un conjunto de alimentos y bebidas"): nov-2000, jun-2001 y dic-2001 para pan, harina, arroz, asado, pollo, aceite, leche, manteca, huevos, papa, azúcar, vino, café y yerba; mar/abr-2008 para pollo y papa.
- Secretaría de Energía, Anuarios de Combustibles 1976–1994: precio oficial de la nafta común en cada fecha de vigencia y, desde 1991, promedio mensual sugerido por YPF en Capital Federal (en 1991 se expresa en australes).
- Otras fuentes verificadas: INDEC 2003–2008 y 2017–2025 (copias de informes de prensa), IDECBA 2012–2020, Decreto PBA 545/1973, precios máximos de octubre de 1987, INDEC enero 1992 citado por El Día.
- No se incorporan valores reconstruidos con porcentajes (salvo el asado de enero 2010, calculado de la variación publicada por IPCVA), promedios anuales de dudosa naturaleza ni datos del INDEC intervenido posteriores a 2008.

## v156 — Inflación CABA el mismo día que publica IDECBA
- Datos Argentina replica el IPCBA días después de su publicación. Ahora, si falta el mes nuevo, el Worker busca el informe de resultados de IDECBA (`/eyc/publicaciones/ipcba-ciudad-de-buenos-aires-<mes>-de-<año>/` → PDF `ir_AAAA_NNNN.pdf`) y lee la variación mensual, interanual y acumulada del texto ("Durante el mes de septiembre el Índice … registró un incremento de 1,8%").
- `src/api/pdf-text.mjs`: extractor mínimo de texto de PDF (streams FlateDecode con DecompressionStream) que corre en Workers.
- La fecha de publicación sale del Last-Modified del PDF; con ella el IPC CABA entra en "Último dato publicado".
- Calendario habitual del IPCBA: día 8 del mes siguiente (antes 15), para que el sitio lo busque con prioridad desde ese día.
- Septiembre 2026 (1,8% mensual; 32,9% interanual) agregado al respaldo local.

## v157 — IPC CABA en "Último dato publicado", dólar real sin serrucho y semáforo
- IPC CABA: si Datos Argentina no responde (se cortaba por tiempo y anulaba todo), se parte del respaldo local y se completa igual con el informe de IDECBA. El informe del último mes se lee también cuando ya está en la serie, para obtener la fecha de publicación; se guarda en memoria 6 h por mes.
- Dólar en pesos constantes y TCR (series diarias): índice de precios diario interpolado geométricamente entre los meses (IPC ubicado a mitad de mes; igual para el CPI de EE.UU.). Elimina el salto del día 1 de cada mes con inflación alta.
- Nueva sección "Semáforo de la economía" debajo de "Pulso económico": 15 indicadores mensuales × últimos 5 meses, con la misma regla de color que cada tarjeta; detalle al pasar el cursor o tocar cada punto. La inflación figura una sola vez (IPC nacional del INDEC).

## v158 — IPC CABA en "Último dato publicado" (causa real)
- El "Último dato publicado" del servidor (KV release:latest y HTML inicial) se arma con una lista fija de fuentes y no incluía `ipcCaba`. Agregada.
- Errores de lectura de IDECBA visibles: `/api/status` → `ipcCaba` (fuente, último mes, latest, idecbaError) y `/api/status?probe=idecba` prueba en vivo la conexión con IDECBA y la lectura del PDF del último mes.
- Un fallo de IDECBA se reintenta a los 10 minutos (antes 1 hora); tiempos de espera de 30 s (página) y 40 s (PDF).
- Una fuente que se actualiza bien deja de arrastrar el `refreshError` de un intento anterior.

## v159 — lectura del PDF de IDECBA en Cloudflare
- En Workers, DecompressionStream descarta el stream completo si hay bytes sobrantes después de los datos comprimidos (el salto de línea antes de `endstream`). Ahora cada stream se recorta con su `/Length` (o quitando esos saltos de línea) y se omiten los ASCII85 (imágenes). Probado simulando el comportamiento estricto: antes 0 caracteres; ahora el texto completo.

## v160 — Reservas brutas y netas del BCRA (Históricos)
- Nuevo gráfico en "Series históricas": reservas brutas (desde 1996) y netas desde 2003 con tres metodologías a elección: de mercado, metodología FMI (acuerdo 2025, desde ene-2025) y líquidas. El tooltip muestra la cuenta completa de cada mes.
- `/api/reserves` (src/api/reserves.mjs): lee de la API del BCRA las reservas (var 1), encajes en dólares (var 1243), repos con bancos del exterior (var 76) y la valuación en USD de las asignaciones de DEG de 2009 (var 83, para pasar DEG a dólares); toma la posición mensual de Argentina en el FMI (tenencias de DEG y crédito vigente) de la página oficial del FMI, guardada en KV (`imfpos:v1`) y completada de a poco por la revisión programada (8 meses por ejecución; unas 6 horas para todo 2003–2026). Respuesta en KV `reserves:v1` (6 h; 30 min mientras se completa el FMI).
- `public/reserves-components.json`: swap con China (CNY y tipo de cambio), BIS y otros pasivos de corto plazo, SEDESA, oro (toneladas y precio), con notas y fuentes. Actualizar `through` y los componentes cuando cambien (p. ej., pagos del BIS o el swap).
- `/api/status` → `reserves`: cuántos meses del FMI ya se cargaron y el último error.

## v223 — Arreglo: Anticipo del EMAE "sin datos"

- El snapshot del grupo `leading` seguía guardando la copia de `nowcastInputs` de la v218 (cuando ese job estaba ahí), y en el navegador a veces pisaba a la nueva del grupo `nowcast` (sin cheque, ISAC ni IPI → la estimación Macrodatos quedaba vacía). Ahora cada snapshot conserva sólo las fuentes de su grupo, y el navegador toma `nowcastInputs`/`equilibraActivity` sólo del grupo `nowcast`.

## v222 — Equilibra reemplaza al ILA en el Anticipo del EMAE

- Nuevo job `equilibraActivity` (`src/api/equilibra.mjs`, grupo `nowcast`): lee el sitemap de equilibra.ar y los posts "Anticipo de Actividad Económica <mes> <año>" más nuevos que todavía no están en la historia incluida (jul-2024 en adelante, valores de la primera publicación). Saca del texto la variación mensual desestacionalizada del EMAE agregado; si no la puede leer, avisa en `warnings` y se puede cargar a mano desde la pestaña Sitio (serie "Equilibra · anticipo del EMAE").
- La tercera tarjeta del Anticipo del EMAE pasa a ser Equilibra (su estimación tal cual, con aciertos por zona).

## v221 — Anticipo del EMAE: tres etapas (cheque + cemento → + IVA y electricidad → + IPI e ISAC)

- Se saca la lectura de CAMMESA de la v220 (`src/api/cammesa.mjs` borrado; el grupo `nowcast` queda sólo con `nowcastInputs`): la demanda de grandes usuarios del MEM no mejoraba la estimación (prueba en `research/emae-nowcast/README.md`).
- `nowcastInputs` suma impuesto a los débitos y créditos (CSV de recursos tributarios), ISAC nivel general e IPI desestacionalizado (Datos Argentina). En el navegador: el cheque del mes se deflacta con el IPC o, si todavía no salió, con el IPC anterior × REM; ISAC e IPI se extienden con lo que el sitio ya tiene de INDEC.
- Etapas: 1ª cheque + cemento · 2ª + IVA DGI + electricidad (grandes usuarios + comercios/industrias medianas, Datos Argentina) · 3ª + IPI e ISAC.

## v220 — Electricidad desde CAMMESA

- Nuevo job `cammesaDemand` (`src/api/cammesa.mjs`) y grupo `nowcast` (junto con `nowcastInputs`, que sale de `leading`). Lee las bases diarias de CAMMESA ("Comportamiento de la Demanda de Energía Eléctrica en el MEM"): Base Demanda Diaria 2017–2026 (definitiva) y Base de datos GU Semanal (operativa, incluye el mes en curso). Arma el promedio mensual de los Grandes Usuarios del MEM sin ALUAR, sólo meses completos; el definitivo pisa al operativo. El nombre del archivo definitivo lleva el último año ("2017 2026"): se prueban el año en curso, el anterior y el siguiente. Si el dato guardado ya tiene el mes anterior completo, el job no vuelve a bajar los archivos hasta que termine el mes en curso; desde el día 1 reintenta en cada revisión hasta encontrarlo (cada job recibe ahora su dato anterior).
- La 2ª estimación del Anticipo del EMAE usa esa serie desde 2017 (antes, grandes usuarios de Datos Argentina reescalados). El mes queda disponible a los pocos días de terminado, en lugar de 3–4 semanas después.

## v219 — Anticipo del EMAE en Expectativas

- IGA-OJF e ILA-ARG salen de Pulso económico; la tarjeta "EMAE anticipado" de la v218 también. En Expectativas, bloque "Anticipo del EMAE" con tres tarjetas: estimación Macrodatos (1ª cemento · 2ª + electricidad · 3ª + IVA DGI, sin IGA), IGA-OJF (su variación mensual s.e.) e ILA-ARG (regresión del EMAE sobre la variación mensual del índice líder).
- Cada tarjeta muestra los dos meses que todavía no cubre el EMAE: zona (probable baja ≤ −0,5% · sin señal clara · probable suba ≥ +0,5%), valor estimado y porcentaje de aciertos histórico de esa zona (pruebas fuera de muestra; en "sin señal clara", acierto = el EMAE varió menos de ±0,5%). Clic: gráfico estimación vs EMAE.
- `public/emae-signal.js` ahora exporta `emaeNowcast(S)`.

## v218 — EMAE anticipado (señal mensual)

- Tarjeta nueva "EMAE anticipado" en Pulso económico, al lado del EMAE: estima la variación mensual desestacionalizada de los meses que INDEC todavía no publicó (`public/emae-signal.js`, misma función en navegador y Worker).
- Insumos (`src/api/nowcast-inputs.mjs`, job `nowcastInputs` del grupo `leading`): CSV de Datos Argentina con demanda eléctrica de grandes usuarios + comercial/industrial (CAMMESA), cemento (insumo del ISAC, extendido con la interanual de AFCP), IVA DGI, IPC empalmado y EMAE s.e. de respaldo. Además usa `cement`, `ipc`, `igaHistorical` y `emaeHistorical` del sitio.
- Etapas: cemento → + electricidad → + IVA DGI; si ya salió el IGA-OJF del mes, promedio simple modelo/IGA. Zonas: ≤ −0,5% probable baja, ≥ +0,5% probable suba, en el medio sin señal clara; la tarjeta muestra los aciertos históricos de la zona.
- Prueba fuera de muestra y decisiones: `research/emae-nowcast/README.md`.

## v217 — Carga manual del acumulado de Scentia

- La pestaña Sitio suma dos series para cargar a mano: "Consumo masivo (Scentia) · acumulado del año" (`scentia.ytd`, la línea del gráfico y el detalle de la tarjeta) y "· variación mensual" (`scentia.monthlyMom`). Antes sólo se podía cargar la interanual.

## v216 — Resúmenes por mail con todos los datos nuevos

- "Publicado desde el último resumen" y "Panorama" se arman ahora con todas las tarjetas de Pulso económico (`src/api/card-summary.mjs`) y las mismas fechas de publicación que el tablero. Antes se usaba una lista reducida (sin EMAE, salarios, crédito, mora, balanza comercial, cemento, fiscal, etc.) fechada con días habituales.
- KV `digest:arrivals` guarda el día en que el sitio tuvo cada período por primera vez. Un dato entra en el resumen si su fecha de publicación o su día de llegada caen después del último envío (por ejemplo, crédito BCRA fechado el 7 y cargado el 22).

## v215 — Limpieza de datos mal guardados

- `mergeSnapshot`: un valor simple nuevo reemplaza a un objeto viejo. Antes se conservaba el objeto, y el `arsRealMom` roto que guardó la v213 no se corregía nunca.
- `alignCards` reconstruye `activityPulse.creditLatest` desde `creditHistorical` si el guardado es inválido; `freshness.maxKey` ignora claves que no son períodos (evita "Próximo dato (NaN-NaN)").

## v214 — Crédito: variación interanual en pesos (API BCRA, variable 117)

- Arreglo: en v213 el resumen de actividad (`activityPulse`) leía mal el nuevo formato de `immCreditSaMom` y guardaba un `creditLatest` roto (`ym: "values"`), lo que dejaba la tarjeta con "Próximo dato (NaN-NaN)". Se corrige y se limpian los valores inválidos guardados.
- Pestaña Sitio: al guardar o borrar un dato manual se vuelve a leer la fuente del grupo enseguida. Así, si se borra un dato manual igual al oficial, el oficial reaparece al instante (antes desaparecía hasta la siguiente revisión).
- La variación interanual del crédito usaba la variable 26 de la API del BCRA, que incluye los préstamos en dólares convertidos a pesos. Ahora usa la 117 (préstamos al sector privado en pesos), que coincide con el Informe Monetario Mensual (septiembre 2026: +32,4% vs +32,5% del informe).
- La variación mensual real sin estacionalidad sigue saliendo del Informe Monetario Mensual: la API no la publica y un ajuste estacional propio no replica el del BCRA (diferencias de hasta 1 p.p. en 2026).

## v213 — Crédito privado: lectura desde la planilla del Informe Monetario Mensual

- El BCRA dejó de poner el número en el resumen de la página del Informe Monetario Mensual (septiembre 2026: sólo "contracción en términos reales"), y la tarjeta quedó en agosto. Ahora `immCreditSaMom` lee la planilla de indicadores (`informe-monetario-mensual-indicadores-AAAA-MM.xlsx`, hoja "Principales Variables", fila "Préstamos al sector privado no financiero", columna "Mensual · Real s.e."; parser `parseImmIndicators`); el texto de la página queda de respaldo. Septiembre 2026: −0,8% real s.e.
- Se guarda la fecha de publicación del informe ("Publicado el 7 Oct 2026") en `creditHistorical.published` y la tarjeta la usa para ordenarse. Calendario habitual del crédito: día 8 del mes siguiente (antes 20).
- La variación interanual del crédito ya no incluye el mes en curso (promedio incompleto).
- `get(url,'buf')` devuelve ArrayBuffer.

## v212 — "La economía cuando naciste" se actualiza sola

- **Nuevo endpoint** `/api/birth-update` (`birthExtension` en `macro-data.mjs`; copia en el edge renovada cada 6 h): últimos 24 meses de IPC (snapshot `core`), IPC de EE.UU. (BLS), dólar oficial y libre (promedio mensual de los cierres diarios de `exchangeHistorical`), RIPTE y precios promedio de INDEC para GBA (`sh_ipc_precios_promedio.xls`, parser `parseAvgPrices` en `indec-official.mjs` que detecta la orientación de la hoja; respaldo: Datos Argentina serie 105.1). Factores de unidad: manteca ×5 (200 g → 1 kg), café ×0,5 (500 g → 250 g).
- **`birth.js`** (`extendWith`): agrega esos meses a `birth-economy.json`, encadena IPC e IPC de EE.UU., corre el mes de "pesos de hoy" al último IPC publicado y suma los precios nuevos sólo si son coherentes con el último precio ajustado por IPC (entre 0,5 y 2 veces). Los bienes sin precio nuevo (auto, nafta, departamento y los que INDEC no publique) se estiman por inflación hasta el mes de referencia (el departamento, en USD, con la inflación de EE.UU.) y se marcan "estimado por inflación desde <mes>".
- **Actualización general manual** (cada tanto): volver a correr `scripts/build-birth-economy.py` para incorporar precios observados de auto, nafta, departamento y demás fuentes no automáticas.

## v211 — Índice de salarios (INDEC): tarjeta y serie histórica

- **Tarjeta en Pulso económico** (`wages`): variación mensual nominal del índice total, variación real del mes (contra el IPC del mismo mes), interanual y apertura por sector en la explicación del semáforo (verde si el salario le ganó a la inflación). Al tocarla: barras de la variación mensual vs. línea de inflación de los últimos 3 años. También en el Semáforo ("Salarios (reales)").
- **Fuente** (job `wages`, grupo `core`): CSV oficial de INDEC `ftp/cuadros/sociedad/indice_salarios.csv` (primaria), Datos Argentina serie 149.1 (respaldo) y el texto del informe (portada/X de INDEC) para el mes recién publicado. Calendario: 21-oct (agosto) y 13-nov-2026 (septiembre).
- **Serie histórica** "Índice de salarios" desde jul-1994: base oct-2016=100 (INDEC) empalmada con la serie base abr-2012=100 (oct-2001–oct-2015, `public/wages-history.json`); el hueco oct-2015–sep-2016 del total y del no registrado sigue al total registrado; 1994–2001 (total y privado registrado) con la variación del RIPTE. Vistas: total / privado registrado / público / no registrado; real (deflactado con la cadena IPC del sitio) / nominal / variación interanual real o nominal; mensual o promedio anual.

## v210 — Pestaña "Sitio" (sólo administrador): estadísticas y carga de datos

- **Acceso**: sólo la cuenta `jjmainetti@gmail.com` (o la que se defina en la variable `ADMIN_EMAIL` de Cloudflare). El control se hace en el servidor con la sesión: cualquier otra cuenta recibe 403 y sin sesión 401; el botón de la pestaña sólo aparece si `/api/account/status` devuelve `admin: true`.
- **Estadísticas** (`GET /api/account/admin/stats`): visitantes y páginas vistas (hoy, 7 y 30 días, gráfico diario), usuarios registrados (nuevos/activos, últimos 25 con alta e ingreso), mails enviados por tipo, suscriptos a resúmenes/alertas/seguimiento, contratos/créditos/personal y tarjetas pendientes o atrasadas.
- **Visitas**: el navegador manda `POST /api/hit` una vez por carga (sin cookies ni datos personales; se descartan bots y otros orígenes). Cada instancia del Worker acumula en memoria y guarda su propia clave `stats:hit:<día>:<instancia>` (totales en los metadatos, vencen a los ~13 meses) cada 25 visitas o 5 minutos: pocas escrituras de KV y sin carreras. Son aproximadas. Mails: `sendMail` cuenta por tipo (`stats:mail:…`).
- **Carga de datos** (`/api/account/admin/data`): IPC nacional (variación mensual → índice), IPC CABA, ARCA, ICG, CAME, IPI, balanza comercial, EMAE, ISAC, cemento, supermercados, Scentia, crédito y mora. Se guardan en KV `admin:overrides` y se aplican en cada actualización del grupo (`src/api/overrides.mjs`) y enseguida sobre el snapshot guardado (`applyOverridesNow`), recalculando el "Último dato publicado". Modo "completar" (por defecto: si la fuente ya publicó ese mes, manda el oficial) o "reemplazar". Borrar un dato lo saca del sitio (el snapshot guarda `manual` con lo aplicado).
- **Actualizar fuentes ahora** (`POST /api/account/admin/refresh`): fuerza la revisión de un grupo.
- Arreglo: `.acct` ya no se ensancha en celulares con tablas o selectores largos.

## v209 — Mi cuenta en pestañas + Seguimiento
- «Mi cuenta» se organiza en pestañas: Contratos, Créditos, Casas particulares, Seguimiento, Resúmenes y alertas, Cuenta (se recuerda la última abierta).
- Nueva pestaña Seguimiento: tabla con los instrumentos que seguís (acciones, bonos, letras, ON, CEDEARs y ADRs): precio y variación del día, renovados cada 2 minutos; agregar/quitar guarda al instante (antes había que guardar el formulario de resúmenes).
- Resúmenes y alertas pasa de ventana emergente a pestaña; la lista de seguimiento se administra sólo desde Seguimiento.
- Corrección: la lista de seguimiento no se guardaba si la persona no tenía resúmenes ni alertas activos (`digest.mjs`).

## v208 — Compras BCRA: se suman las operaciones con el Tesoro
- La serie ahora tiene tres vistas: Total (por defecto) = Mercado + Tesoro; Mercado (sector privado, var. 78, USD); Tesoro (var. 48, efecto monetario en $, convertido a USD con el mayorista A3500 del día, var. 5).
- Tesoro: positivo cuando el BCRA le compra dólares al Tesoro (2016–2018: +10.871, +16.095 y +1.681 M) y negativo cuando el Tesoro le compra para pagar deuda (2024: −15.631 M).
- Backend (`bcraPurchasesHistorical`) devuelve `treasury`; respaldo en `trade-annual.json` → `bcraTreasuryM`.

## v207 — Serie histórica: compras de divisas del BCRA
- Nueva serie «Compras BCRA» (anual y mensual, barras verde/rojo): compras netas de divisas, 2003–hoy (variable diaria 78 del BCRA, «Variación de reservas internacionales por compra de divisas», sumada por mes/año; el año en curso, acumulado).
- Backend: job `bcraPurchasesHistorical` (grupo `banks`). Respaldo incluido en `trade-annual.json` (`bcraPurchasesM`, ene-2003 a oct-2026).
- Antes de 2003 el BCRA no publica la serie diaria; no se completa con estimaciones.

## v206 — Resultado fiscal desde 1900
- Gráfico histórico de resultado fiscal (primario y financiero, % del PIB) extendido a 1900–2025.
- 1993–2006 financiero: Esquema AIF del SPN base caja, metodología 1993–2006 (Datos Argentina 379.1, resultado financiero), en `trade-annual.json` → `fiscalSpn.financial`; antes empezaba en 2007.
- 1900–1992 (`fiscalPctHist`, ya en % del PIB): Ferreres (1900–1960) y serie del SPN 1961–2004 del Ministerio de Economía (1961–1992), según la compilación de V. Giarrizzo (IIEP-UBA/CONICET). Coincide exactamente con la serie del sitio desde 2004; entre 1993 y 2003 difiere por fuente/cobertura, por eso se usa sólo hasta 1992 y la nota metodológica aclara el salto de 1993.

## v205 — Datos de INDEC el mismo día (16 h): X + portada, y balanza comercial
- Balanza comercial: el backend ya tenía septiembre (ICA oficial 19-oct), pero la tarjeta usaba `/api/trade-monthly` (Datos Argentina, hasta agosto) y sólo tomaba el saldo del backend si había menos de 55 meses. Ahora el saldo oficial del backend siempre manda y `/api/trade-monthly` sólo completa meses faltantes; además ya no falla (y deja de renovarse) cuando Datos Argentina no responde.
- Nuevo `src/api/indec-x.mjs`: en los días con publicación de INDEC (calendario oficial), de 16 a 22 h, se leen las publicaciones de @INDECArgentina en X cada ~4 minutos hasta capturar las del día (KV `x:indec`; mismo token que el BCRA). Su texto se suma al de la portada de indec.gob.ar para los lectores del dato del día: IPI, ISAC, EMAE (nuevo) y comercio exterior (nuevo, `parseIndecIca`: exportaciones, importaciones y saldo). Los cuadros oficiales mandan cuando llegan.
- Revisión programada: el día de publicación, de 16 a 19 h, cada corrida (cada 5 min) va al grupo que espera el dato de hoy.
- `/api/status` muestra `xIndec` (última lectura, error y últimas publicaciones) para diagnóstico.

## v204 — Mercados: evolución intradiaria del día
- Al tocar Merval, Dólar MEP, Riesgo país o Dólar oficial BNA se abre un gráfico con los valores de hoy, la línea del cierre anterior, variación, máximo y mínimo; se refresca cada minuto mientras está abierto y se puede exportar como las demás tarjetas. Compras BCRA/reservas no cambia (dato diario).
- `markets.mjs`: cada actualización (visitas ~1 min, cron cada 5 min) agrega un punto del día en el mismo registro de KV (`intraday`, máx. 720 puntos por serie; sin escrituras extra).
- `/api/markets?intraday=1` devuelve la serie; el sondeo de la portada y el HTML reciben el registro sin `intraday`.

## v203 — Pulso económico: siempre el último dato, al instante
- Causa: si el snapshot de un grupo tenía más de 15 minutos (y cuando el dato no cambiaba nunca se renovaba su fecha), la visita esperaba la actualización completa (~10 s) y mientras tanto se veían los valores viejos.
- `/api/macro-data`: responde siempre al instante con el último snapshot de KV. Si tiene más de 10 minutos, lo actualiza en segundo plano (`ctx.waitUntil`), con marcas en la caché del edge ("revisado", "actualizando") que evitan revisiones duplicadas sin gastar escrituras de KV. Header `x-macrodatos-cache: kv | kv-stale`.
- Navegador: dibuja al instante la copia guardada de la visita anterior; vuelve a pedir a los ~25 s los grupos que estaban en actualización y consulta cada 3 minutos (y al volver a la pestaña): si hay un dato nuevo, las tarjetas, el semáforo y "Último dato publicado" se actualizan solos.
- `/api/trade-monthly` y `/api/status`: copia en la caché del edge renovada en segundo plano (antes 6–7 s por visita).

## v202 — Reservas: REPO con bancos internacionales
- Validación por muestra (brutas, swap China, encajes, swap EE.UU., netas y metodología FMI) contra prensa, BCRA y consultoras: brutas y componentes coinciden; faltaban los REPO.
- La variable 76 del BCRA (pase pasivo con el exterior) informa 0 desde 2025, así que los REPO de ene-2025 (USD 1.000 M), jun-2025 (2.000 M), ene-2026 (3.000 M) y su renovación de jul-2026 (6.000 M a sep-2028) no se restaban. Se documentan en `reserves-components.json` (`bankRepos`, con vencimientos) y se restan de las netas de mercado y líquidas sólo los meses en que les quedan menos de 12 meses para vencer.
- La medida FMI no los resta (el programa los toma por plazo original, mayor a un año); así se reproduce el cumplimiento de la meta de jun-2026.
- Caché KV `reserves:v5` para recalcular al publicar. Textos de metodología actualizados; aclaración de que «líquidas» no es la medida de PPI.

## v201 — Deflactor único: la cadena mensual del IPC
- Nuevo `src/api/ipc-chain.mjs`: la misma cadena mensual del gráfico (INDEC histórico ≤2006 → San Luis 2007–2016 → INDEC nacional 2017+). Se eliminó la tabla anual fija `dashboardInflationAnnual` (mezclaba promedio anual hasta 2001 y dic/dic desde 2002).
- Criterio: cada dato se deflacta con el índice de su mismo período. Promedios anuales (dólar oficial/libre histórico) → índice promedio del año; datos mensuales y diarios → índice del mes (antes, antes de 2017 se usaba un índice anual); cierres de año → índice de diciembre. Antes de 1944, costo de vida CABA (base 1929) empalmado en el promedio de 1944.
- Base de pesos constantes = último mes con IPC de Argentina y de EE.UU. (la misma del TCR; antes podían diferir en un mes).
- Tasa real: rendimiento de renovar el plazo fijo a 30 días cada mes (TNA × 30/365) contra la inflación de esos meses; Fisher con promedios anuales sólo si faltan meses de tasa (1990, 1993, 1994).

## v200 — Un solo criterio de inflación en todo el sitio
- Las tablas anuales fijas (`inflation` en app.js y `dashboardInflationAnnual` en el Worker) se recalcularon con la misma cadena mensual del gráfico: INDEC histórico hasta dic-2006, IPC San Luis ene-2007–dic-2016, INDEC nacional desde ene-2017.
- Navegador: diciembre contra diciembre en todos los años (igual que la vista por defecto del gráfico).
- Worker (dólar real, TCR, tasa real): misma fuente; se mantiene la medida que ya usaba cada tramo (promedio anual hasta 2001, dic/dic desde 2002). Cambian 1950, 1957–1963, 2007 (12,6→21,5), 2008 (22,6→20,6) y 2016 (40,9→31,4); el resto, sólo redondeos.

## v199 — IPC mensual histórico completo (1943–2016)
- El selector Desde/Hasta y el gráfico mensual de inflación saltaban (p. ej. de ene 1995 a ene 2017): Datos Argentina devolvía el IPC histórico (178.1) con meses en null y la serie de San Luis (197.1) vacía.
- Nuevo `public/ipc-history.json`: variaciones mensuales completas del IPC histórico INDEC (feb-1943 a dic-2006, empalme de bases) y del IPC San Luis (ene-2007 a dic-2016), verificadas por cantidad y suma contra la serie original. Es la fuente primaria de ese tramo; Datos Argentina queda de respaldo.
- El tramo 1943–2016 se arma apenas carga el archivo, sin esperar a la API (que puede tardar ~30 s).

## v198 — "Último dato publicado" = la primera tarjeta del tablero
- El recuadro de la portada ya no usa una lista propia de publicaciones (que no incluía, por ejemplo, el resultado fiscal ni la mora y por eso seguía mostrando la inflación): muestra la primera tarjeta de Pulso económico, que ya está ordenado por fecha de publicación.
- Navegador: `releaseFromGrid()` toma nombre, organismo, valor, período y fecha de publicación de esa tarjeta cada vez que se reordena el tablero; ninguna otra fuente puede pisarlo.
- Worker: `topCardRelease()` replica el mismo orden (fecha de publicación → período → orden original) para escribir título y fecha en el HTML desde el primer instante (KV `release:latest:v198`).
- `cardPublication`: una fecha "habitual" futura se acota a hoy (el dato ya está, así que se publicó antes).

## v197 — Fuente oficial primaria en todas las series (Datos Argentina como respaldo)
- Nuevo módulo `src/api/indec-official.mjs`: descubre el archivo vigente en la página del tema de INDEC (`indec.gob.ar/Nivel4/Tema/a/b/c`, los nombres cambian con cada informe) y lee los cuadros oficiales con SheetJS. Si falla el descubrimiento prueba los nombres conocidos.
- EMAE (`sh_emae_mensual_base2004.xls`), IPI manufacturero (`sh_ipi_manufacturero_AAAA.xls`), ISAC (`sh_isac_AAAA.xls`): interanual y variación mensual s.e. del cuadro oficial; Datos Argentina sólo completa meses faltantes.
- Comercio exterior: ICA (`ica_cuadros_DD_MM_AA.xls`, cuadro c1) primario para los meses recientes y el último año completo, también en `/api/trade-monthly`; Datos Argentina completa el resto.
- PIB: `sh_oferta_demanda_MM_AA.xls` (cuadro 1, precios de 2004) para el crecimiento anual desde 2005 y las variaciones trimestrales; los catálogos de Datos Argentina quedan para los años previos. El PIB nominal del resultado fiscal sale del cuadro 8.
- Desempleo: EPH (`cuadros_tasas_indicadores_eph_MM_AA.xls`, cuadro 1.1), promedio anual de las tasas trimestrales desde 2017; Datos Argentina para 2003–2016 y respaldo.
- Tasa de interés: API del BCRA (var. 12, plazo fijo a 30 días). Crédito: API del BCRA (var. 26, préstamos al sector privado, promedio mensual).
- Resultado fiscal: comunicado de Hacienda > IMIG (base incluida) > Datos Argentina; financiero = primario − intereses.
- ARCA e ICG: los meses verificados en la fuente oficial ya no son pisados por Datos Argentina.
- Siguen en Datos Argentina sólo como respaldo o tramos históricos cerrados: EMI 1994–2015, PIB 1935–2004, RIPTE (respaldo), mora (el anexo del BCRA tiene prioridad), IPC CABA (base verificada contra IDECBA + informe IDECBA).

## v196 — Resultado fiscal: el mes nuevo el mismo día

- El resultado fiscal sólo se leía de Datos Argentina, que incorpora el mes varios días después del comunicado de Economía (septiembre 2026 se publicó el 16/10 y Datos Argentina seguía en agosto). Nuevo `src/api/fiscal-news.mjs`: lee los comunicados de Hacienda (argentina.gob.ar/economia/sechacienda/noticias), toma el resultado financiero y el primario del mes (los intereses por diferencia) y los agrega si la serie todavía no los tiene. Cuando Datos Argentina lo publica, su dato manda. Verificado contra los comunicados de enero, junio, agosto y septiembre de 2026 y diciembre de 2024.

## v195 — % del PIB y resultado fiscal histórico

- Balanza comercial, Exportaciones e Importaciones: tercera opción "% del PIB" (junto a USD constantes y corrientes), sobre el PIB en USD corrientes del Banco Mundial (1960–2025, en `trade-annual.json` → `gdpUsd`).
- Balanza de pagos: selector "USD / % del PIB" (anual; en trimestral queda en USD). También en la vista de componentes.
- Nueva serie "Resultado fiscal" (Primario / Financiero) como % del PIB: Sector Público Nacional no financiero, base caja — Esquema AIF del Ministerio de Economía (primario 1993+, financiero 2007+; 2021+ coincide con el IMIG) sobre PIB nominal en pesos (`gdpLcu`). El año en curso se agrega como barra clara con el acumulado a la fecha (mismo dato que la tarjeta). Datos en `trade-annual.json` → `fiscalSpn`.
- En % del PIB el resumen muestra el promedio del período y los años con superávit (o los p.p. de cambio para exportaciones e importaciones).

## v194 — Balanza de pagos en Series históricas

- Nueva serie "Balanza de pagos": saldo de la cuenta corriente en millones de USD corrientes, en barras verdes (superávit) y rojas (déficit). Anual 1881–2025: 1881–2005 serie histórica MECON/BCRA (Datos Argentina 335.1, incluida en `trade-annual.json` como `bopCA`) y desde 2006 INDEC (MBP6, suma de los cuatro trimestres de `bopHistorical`); el empalme se aclara en la metodología.
- Selectores: "Cuenta corriente / Componentes" y "Anual / Trimestral" (desde 2006). Componentes: barras apiladas de bienes, servicios, ingreso primario e ingreso secundario con la cuenta corriente como línea. Trimestres rotulados "2T 2026".
- Resumen: saldo acumulado del período y el último dato (superávit/déficit). Funciona con 20 años por defecto, Desde/Hasta y la barra Exportar (Excel con una columna por componente).

## v193 — Dólar: fechas con el formato del sitio

- Gráfico del dólar: el eje horizontal muestra "jul 2021" en frecuencia mensual y diaria, y el año en anual (antes "2021-07-28"). La variación del período usa "dic 2016–sep 2026" (mensual), "2021–2026" (anual) o "30 sep 2021 – 30 sep 2026" (diaria); el tooltip muestra el mes o el día completo. El Excel conserva las fechas reales.

## v192 — RIPTE sin meses en cero

- El RIPTE mostraba caídas a $ 0 en 155 meses: la API de series de Datos Argentina devuelve null en muchos meses y `Number(null)` (= 0) pisaba el valor correcto del CSV oficial; además el snapshot guardado conservaba esos ceros. Ahora: la API sólo agrega valores positivos, la base es la serie incluida, `repairHistorical` reemplaza ceros guardados y recalcula el anual, y el navegador descarta cualquier valor ≤ 0 (completa con la serie incluida).
- Mismo arreglo de null en la serie mensual de balanza comercial (`trade-monthly.mjs`).

## v191 — Proyecciones REM también con Desde/Hasta

- PIB e Inflación: al elegir un período con los selectores Desde/Hasta, las proyecciones/expectativas del REM se siguen mostrando siempre que "Hasta" sea el último dato observado (antes se ocultaban con cualquier período personalizado). Si "Hasta" es anterior, no se agregan.

## v190 — Inflación con expectativas del REM

- Series históricas · Inflación: nuevo selector "Sin REM / Con expectativas REM" (activado por defecto). Toma la última encuesta REM con IPC mensual (`rem.surveys[*].ipcM`, mediana) y sólo los meses consecutivos posteriores al último dato oficial.
  - Mensual: agrega esos meses como barras claras con borde ("oct 2026 (REM)" …).
  - Anual: si el REM cubre hasta diciembre, estima el año en curso encadenando los meses oficiales de INDEC con los del REM ("2026 (est.)"), tanto punta a punta como promedio anual; si además cubriera un año completo siguiente, también lo estima. Si no alcanza, lo aclara y se ve sólo en la serie mensual.
- El resumen acumulado sigue usando sólo datos oficiales; la imagen y el Excel exportados incluyen las estimaciones identificadas.

## v189 — Dólar: compartir y 20 años por defecto

- Gráfico del dólar (libre, oficial y brecha): barra Exportar (Excel, JPEG, Instagram, X, WhatsApp), con la serie, el modo de pesos (corrientes, constantes o TCR), la frecuencia y el rango elegidos. Enlace compartido: `https://macrodatos.ar/#tipo-cambio`.
- Rango por defecto: 20 años (antes Máximo). Los campos Desde/Hasta muestran el período visible.

## v188 — Resultado fiscal: unidad como subtítulo

- Detalle de Resultado fiscal: "Como % del PBI" pasa a ser un subtítulo chico debajo del título; se quita de "Último dato" y del valor principal. En la tarjeta, el período queda sólo con el mes (la unidad ya figura debajo de cada valor). La imagen compartida lleva la unidad en la línea de detalle.

## v187 — Compartir el semáforo y resultado fiscal desde 2021

- Semáforo de la economía: barra Exportar (Excel, JPEG, Instagram, X, WhatsApp). La imagen redibuja la tabla (indicador, organismo y un punto por mes) con la leyenda y un resumen del último mes; la apaisada crece con la cantidad de indicadores y la de Instagram es 1080×1350. El Excel trae estado y dato de cada mes por indicador. `renderSemaforo` deja los datos en `#semaforoTable._semData`.
- Resultado fiscal: el detalle muestra 2021 a 2026 (antes los últimos 3 años); el año en curso resaltado y los anteriores a 2024 en grises. La serie de resultado financiero de Datos Argentina viene con decenas de meses en null: se reconstruye como primario − intereses netos (IMIG, identidad verificada mes a mes). Base incluida ene-2021 a ago-2026 en `src/api/fiscal-base.mjs` (primario, intereses y PIB trimestral); la API agrega o corrige meses.

## v186 — Compartir desde las tarjetas de Pulso económico y Expectativas

- El detalle de cada tarjeta (las 24 de Pulso económico y Expectativas, que comparten el mismo modal) suma la barra Exportar: Excel, JPEG, Instagram, X y WhatsApp, con el mismo armado que en Series históricas (título, organismo y último dato, valor con su comparación, gráfico, fuente y marca).
- El Excel usa los períodos reales del gráfico (`kpiSeries(key).rawPeriods`) y una columna por serie (p. ej. IPC oficial + cada encuesta REM).
- Enlace compartible por tarjeta: `https://macrodatos.ar/?kpi=ipc#inicio` abre el detalle de esa tarjeta cuando ya tiene datos.

## v185 — PIB con proyecciones del REM

- Series históricas · PIB real: nuevo selector "Sin proyección / Con proyección REM 2026–2027". Agrega al final del gráfico el año en curso y el siguiente con la mediana de la última encuesta REM del BCRA que traiga PIB anual (`rem.surveys[*].gdpY`), en barras claras con borde y rótulo "(proy.)". Sólo se agregan años que todavía no tienen dato observado; el resumen acumulado sigue usando datos observados.
- Las proyecciones también salen en las imágenes y en el Excel exportados (período "2026 (proyección REM 2026-09)").

## v184 — Comercio exterior en barras

- Series históricas: Balanza comercial (superávit en verde, déficit en rojo), Exportaciones e Importaciones (azul) se dibujan en barras, también en las imágenes exportadas. El detalle de la tarjeta de Balanza comercial ya era de barras.

## v183 — Inflación en barras

- Series históricas: la inflación (anual y mensual) se dibuja en barras azules (deflación en verde), como el PIB. También en las imágenes que se exportan.
- Pulso económico: los gráficos del detalle de Inflación nacional e Inflación CABA pasan a barras.

## v182 — Inflación 2017+ completa y últimos 20 años por defecto

- Inflación: Datos Argentina devuelve el IPC nacional (148.3, 2017+) con muchos meses en null y la cadena terminaba en 2016. El tramo 2017+ ahora sale del IPC oficial que ya trae el sitio (`ipc.monthly`, INDEC, dic-2016 = 100); la serie de Datos Argentina sólo completa meses que falten. La cadena se rearma cuando llega la API.
- Series históricas: el período por defecto pasa a ser "20 años" (antes "Máximo"), también al cambiar de serie. 20 años = exactamente 20 observaciones anuales (2006–2025) o 240 meses.
- Los selectores Desde/Hasta muestran el período que se ve.

## v181 — Exportar y compartir las series históricas

- Debajo de cada gráfico de "Series históricas" (incluidas las reservas) hay una barra "Exportar" con Excel, JPEG, Instagram, X y WhatsApp (`public/share.js`). Siempre exporta lo que se ve: la serie, el modo (ARS/USD, constantes/corrientes, etc.) y el rango elegidos.
- **Excel**: hoja "Datos" (período como fecha/año real de Excel y una columna por serie) y hoja "Información" (detalle, fuente, resumen, metodología, fecha y enlace). Se genera en el navegador con SheetJS 0.18.5, que se carga recién al apretar el botón.
- **JPEG**: imagen 1600×900 armada aparte (no una captura): marca, título, detalle, resumen del período, gráfico redibujado en alta resolución, fuente y macrodatos.ar.
- **Instagram**: imagen 1080×1350 (4:5). **X / WhatsApp**: en el celular se abre el menú de compartir del sistema con la imagen, el texto y el enlace; en la computadora se abre X o WhatsApp Web con texto y enlace, y la imagen queda copiada para pegarla (si el navegador no deja copiarla, se descarga).
- Enlace compartible por serie: `https://macrodatos.ar/?serie=imports#historicos` abre directamente esa serie.

## v180 — Importaciones y comercio exterior sin depender de Datos Argentina

- El navegador ya no pide a Datos Argentina las series anuales de exportaciones, importaciones y saldo (74.1_*): la de importaciones vuelve vacía, y hasta que llegaba el grupo `history` del backend el gráfico de Importaciones quedaba sin datos. Ahora se lee `public/trade-annual.json` (misma tabla que `src/api/trade-annual.mjs`, más la serie anual de industria), que sólo completa años que el backend todavía no trajo.
- Con la API caída y sin conexión a Datos Argentina, Balanza comercial, Exportaciones, Importaciones e Industria igual se dibujan completas.

## v179 — Series de industria y comercio exterior sin huecos

- Datos Argentina devuelve `null` en muchas observaciones (las importaciones y el saldo anual del ICA perdieron decenas de años) y `Number(null)` las convertía en 0: balanza, exportaciones e importaciones mostraban años en cero. `seriesRows` (worker) y `publicSeries` (navegador) ahora descartan los nulls.
- Nueva tabla anual completa 1910–2025 de exportaciones, importaciones y saldo (`src/api/trade-annual.mjs`): saldo = expo − impo cuando falta uno, suma del saldo mensual ICA desde 1992, y en 17 años previos a 1991 sin importaciones ni saldo, importaciones del balance de pagos llevadas a CIF (relación ICA/BP de años vecinos ≈ 1,086; quedan listados en `estimatedImports`). La API sólo agrega o corrige años con dato real.
- Industria: 2015 y 2016 faltaban (EMI termina en 2014 y la primera variación del IPI es 2017); se empalman con el EMAE · industria manufacturera. El año en curso se compara con los mismos meses del año anterior (antes ene–ago contra todo el año previo). Serie anual incluida como respaldo.
- `repairHistorical` corrige al vuelo los snapshots guardados con ceros.

## v178 — Medio aguinaldo como botón y aviso configurable

- En el detalle de cada persona, el medio aguinaldo pasa a ser un botón (con el monto estimado y el vencimiento) que despliega el cálculo al apretarlo.
- Nueva opción en "Avisos por mail": "Avisarme cuando haya que pagar el medio aguinaldo", con anticipación de 1, 3, 5, 7 (por defecto), 10 o 15 días. Es independiente de los avisos de cada pago y usa la misma hora; no se envía si el aguinaldo ya está registrado como pagado.

## v177 — Medio aguinaldo del personal de casas particulares

- En el detalle de cada persona: medio aguinaldo del semestre actual (estimado al cierre, con los pagos que faltan al monto vigente) y del anterior. 50% de la mayor remuneración mensual devengada del semestre (Ley 26.844), proporcional a los días si empezó a trabajar dentro del semestre; muestra lo devengado mes por mes, el mayor mes, el proporcional a hoy y el vencimiento (30/6 y 31/12).
- Se puede registrar el pago del aguinaldo; si no está registrado, llega un aviso por mail 7 días antes del vencimiento (a la hora elegida).
- Cálculo en `computeSac` (`src/api/staff-core.mjs`): suma de los montos de cada pago del mes (sin diferencias arrastradas ni pagos extra); no incluye antigüedad.

## v176 — Importar pagos y hora de los avisos

- Personal de casas particulares → **Importar pagos (CSV)**: columnas fecha (o fecha_pago) y monto; opcionales semana, arrastrar_diferencia (sí/no) y nota. Cada fila se asigna a una fecha de pago de la tarjeta (por la semana o por la fecha más cercana) y las filas del mismo período se suman. Opciones: armar el historial de montos (un monto nuevo rige cuando se repite 3 períodos seguidos; aguinaldos y pagos sueltos no lo cambian), adelantar el inicio al primer pago y reemplazar pagos ya registrados.
- Avisos de contratos, créditos y personal: **hora de envío** elegible (00 a 23 h; por defecto 9). La revisión pasa a ser cada hora (`acct:run:<fecha>:<hora>`).
- Personal: opción **"No avisar si ese pago ya está registrado"** (activada por defecto).

## v175 — Personal de casas particulares en Mi cuenta

- Nueva sección junto a contratos y créditos: nombre, categoría de la escala oficial (supervisor/a, tareas específicas, caseros, cuidado de personas, tareas generales), con o sin retiro, zona desfavorable, frecuencia de pago (por jornada con los días que trabaja, semanal con el día, quincenal o mensual con el día del mes), monto y horas por período → valor por hora.
- Registro de pagos: en cada fecha se marca cuánto se pagó; si fue menos (o más), se elige si la diferencia se suma (o descuenta) en el pago siguiente. Cambios de monto u horas con fecha "vigente desde" sin alterar los pagos anteriores.
- Comparación con la escala oficial de la Comisión Nacional de Trabajo en Casas Particulares (`src/api/casas-scale.mjs`, historia dic 2023–dic 2026, resoluciones CNTCP; zona desfavorable +30%/+31%): mínimo por hora vigente, diferencia en %, próxima escala acordada y monto mínimo sugerido si se paga por debajo.
- Avisos por mail antes de cada pago (incluye la diferencia arrastrada) y cuando empieza una escala oficial nueva. **Actualizar `casas-scale.mjs` cuando la CNTCP publique una resolución nueva** (la última cargada llega a diciembre 2026).

## v174 — Logo nuevo

- Logo: M maciza azul marino cruzada por una línea de tendencia ascendente celeste (`public/logo.svg`); favicon con la misma idea y trazos más gruesos para que se lea en 16 px (`public/favicon.svg`).

## v173 — Carga más rápida en el celular

- La causa principal: la fecha de hoy (`currentDateAR`) creaba un `Intl.DateTimeFormat` en cada llamada y se usaba dentro de filtros sobre miles de fechas diarias (ICL, CER, UVA) cada vez que llegaba un grupo de datos. En un celular eso bloqueaba la página ~7 s. Ahora se calcula una vez por minuto.
- Los 7 grupos de /api/macro-data se aplican juntos (antes cada uno recalculaba y redibujaba todo) y la copia local se guarda una sola vez al final.
- Los gráficos de las pestañas ocultas (Series históricas, Dólar) se dibujan recién al abrirlas.
- El menú móvil se activa con un script chico al final del HTML (antes esperaba a que terminara de cargar app.js) y tabs.js carga antes que app.js.
- Medido con un celular simulado (CPU 4× más lenta): tareas que bloquean la página 33 s → 1 s; el menú responde a 1,6 s de abrir la página (antes ~35 s).

## v172 — IPC nacional directo de INDEC

- El IPC dependía sólo de Datos Argentina, que se actualiza días después de la publicación (y últimamente con huecos). Ahora la fuente principal es el CSV oficial de INDEC (`serie_ipc_divisiones.csv`, nivel general nacional), que se actualiza el mismo día; Datos Argentina y la línea de base local quedan de respaldo y se combinan por mes. Variaciones mensual, interanual y acumulada calculadas del índice, sólo entre meses consecutivos. Fecha de publicación: la del archivo de INDEC o la del calendario oficial.
- Línea de base: septiembre 2026 (1,9% mensual, 33,4% interanual, 23,6% acumulado) para que el dato aparezca aunque INDEC esté saturado.

## v171 — Créditos en Mi cuenta

- Además de los contratos, se pueden cargar **créditos**: tipo de ajuste (UVA o tradicional en pesos a tasa fija), monto (en pesos o en UVAs), fecha de otorgamiento, primer vencimiento opcional, plazo en meses, TNA y sistema de amortización (francés, alemán o americano).
- Tarjeta con la próxima cuota y el saldo; al tocarla, ventana con cuotas pagadas, saldo de capital (en UVA y en pesos), intereses totales y el cronograma completo (cuota en UVA, valor UVA del vencimiento, cuota en pesos, interés, capital y saldo). En los UVA, si el valor del día del vencimiento todavía no se publicó, la cuota se estima con el último valor y se marca.
- Avisos por mail antes de cada vencimiento (0 a 15 días), a vos y a otras direcciones confirmadas; mail de prueba. Los próximos vencimientos también aparecen en los resúmenes (ítem "Tus contratos y créditos").
- Cálculo en `src/api/loans-core.mjs`. Sin IVA sobre intereses, seguros ni otros cargos.

## v170 — Corrección de la inflación CABA

- Datos Argentina empezó a devolver series con meses salteados; la variación mensual se calculaba contra el último mes disponible y un hueco hacía que un mes mostrara la suba de dos (septiembre figuraba 3,6% en vez de 1,8%, y el interanual 46,3% en vez de 32,9%). Ahora la variación sólo se calcula entre meses consecutivos, los meses del respaldo verificado tienen prioridad y el valor del informe oficial de IDECBA siempre manda sobre cualquier cálculo.
- Mismo arreglo para las variaciones mensuales desestacionalizadas del IPI y el ISAC calculadas desde Datos Argentina.
- El "latest" de IPC CABA se reemplaza en cada actualización (antes se mezclaba con el anterior y arrastraba campos viejos).

## v169 — Consumo en Pulso económico y agenda completa

- **Consumo en supermercados (INDEC)**: índice de ventas a precios constantes de la Encuesta de supermercados (`serie_supermercados.xlsx`, Cuadro 1): variación interanual, mensual desestacionalizada y acumulada del año; historia desde 2017. Grupo `activity`, fuente `supermarkets`.
- **Consumo masivo (Scentia)**: variación interanual en unidades del total multicanal. Scentia no publica una página fija: se leen los títulos de Google Noticias y se toma el dato sólo si dos medios coinciden (`scentiaLive` en `live-sources.mjs`). Historia desde mayo de 2025 (antes la prensa difundía sólo el canal self-service, no comparable). Fuente `scentia`.
- Ambas tarjetas tienen gráfico en la ventana emergente, entran al Semáforo, a "Último dato publicado", a la agenda y a los resúmenes por mail.
- **Agenda**: muestra la próxima publicación de cada tarjeta del tablero (fecha oficial cuando existe; si no, la habitual, marcada como estimada) más el REM y otras fechas oficiales, hasta 10. Si un dato ya debía salir y no salió, aparece primero como pendiente. La revisión programada guarda las fechas en KV (`cards:status`).

## v168 — Mi cuenta más ordenada

- Los contratos se muestran como tarjetas con el formato de Pulso económico (nombre, índice, monto vigente, próximo ajuste y estado de los avisos) más una tarjeta "Agregar contrato". Al tocar una tarjeta se abre una ventana con todos los detalles y el cronograma de ajustes, con Editar, Enviarme un mail de prueba y Eliminar; el formulario también se abre en esa ventana.
- Debajo, el recuadro "Resúmenes, alertas y seguimiento" resume lo que está activo y el botón "Configurar resúmenes y alertas" abre la configuración en la misma ventana.

## v167 — Acciones, bonos y ADRs en los resúmenes (etapa 3)

- **Mi cuenta → Resúmenes → Tu seguimiento**: buscador con todos los instrumentos de BYMA (acciones, bonos, letras, ON, CEDEARs) y las empresas argentinas que cotizan en Wall Street (ADRs de GGAL, YPF, PAM, BMA, BBAR, SUPV, CEPU, EDN, TEO, TGS, CRESY, IRS, LOMA, TX, TS y acciones de MELI, GLOB, VIST, BIOX, CAAP, DESP). Hasta 20 por usuario, con precio y variación en el momento.
- En los resúmenes: precio y variación del día; en el semanal, también la variación contra el cierre de hace una semana. Moneda según el ticker (D = dólar MEP, C = cable; Wall Street en dólares). Bonos: precio cada 100 nominales.
- Fuente: data912.com (API pública y gratuita, datos con demora). Código: `src/api/quotes.mjs`.

## v166 — Resúmenes por mail y alertas de mercado (etapa 2)

- **Mi cuenta → Resúmenes por mail**: diario (sólo días hábiles) y/o semanal (día a elección), a las 8:30 o a las 18:30. Contenido a elección: dólar MEP, dólar oficial BNA, riesgo país, Merval (variación del día; en el semanal también de la semana), compras del BCRA y reservas, datos publicados desde el último resumen, panorama con el último dato de cada indicador, REM, próximos datos a publicarse y próximos ajustes de los contratos. Botones para recibir un resumen de prueba.
- **Alertas**: dólar MEP, dólar oficial, riesgo país y Merval; umbral en % de variación diaria y dirección (sube, baja o ambas). Se revisa después de cada actualización de mercados (cada 5 minutos, días hábiles de 10:30 a 18:00); un mail por activo y dirección, y otro cada vez que el movimiento llega a otro múltiplo del umbral.
- Baja de un clic en cada mail (apaga resúmenes y alertas). Preferencias en KV `acct:subs`; cierres diarios propios en `mkt:closes` (para la variación semanal del dólar). Estado en `/api/status` → `digests`.
- Código: `src/api/digest.mjs` (se engancha en la revisión programada de `src/worker.mjs`).

## v165 — Diagnóstico del envío de mails

- La clave de Resend se acepta como `RESEND_API_KEY` o con otro nombre que contenga "RESEND" (se limpian comillas, espacios y un "Bearer " pegado por error).
- `/api/status` → `reminders.mail`: si está configurado, largo y prefijo de la clave (nunca el valor) y los nombres de variables relacionadas.

## v164 — Cuentas, contratos y avisos por mail (etapa 1)

- Nueva pestaña **Mi cuenta** (`#cuenta`): ingreso con enlace por mail (sin contraseña; la cuenta se crea al primer ingreso). Sesión de 30 días en cookie HttpOnly/Secure/SameSite=Lax; los cambios sólo se aceptan con `Origin` del propio sitio.
- **Contratos**: monto inicial, fecha de inicio (y fin opcional), índice (IPC con rezago 0–3, ICL, CER, UVA o porcentaje fijo) y frecuencia (mensual… anual u "otra"). Vista previa del cronograma mientras se completa el formulario; monto vigente, próximo ajuste y todos los ajustes. Cálculo en `src/api/contracts-core.mjs` (lo usan la página y los mails).
- **Avisos por mail** (Resend): sólo cuando hay un ajuste (con 0–15 días de anticipación) o todos los meses (día elegido). Si el índice del ajuste todavía no se publicó, avisa que está pendiente y vuelve a escribir apenas se puede calcular. Hasta 3 direcciones además de la propia; cada una confirma antes de recibir nada. Todos los mails llevan baja de un clic (List-Unsubscribe).
- Corrida diaria a las 08:47 (cron `47 11 * * *`; si se pierde, la revisión de cada 5 minutos la hace más tarde ese día). Estado en `/api/status` → `reminders`.
- Datos en KV con prefijo `acct:` (ver encabezado de `src/api/account.mjs`).

### Configuración necesaria (una sola vez)
1. Crear cuenta en resend.com → *Domains* → agregar `macrodatos.ar` y cargar en Cloudflare DNS los registros que indica (DKIM/SPF y, opcional, DMARC). Esperar a que figure *Verified*.
2. *API Keys* → crear una con permiso *Sending access*.
3. Cloudflare → Workers → macro-argentina → Settings → Variables and Secrets: agregar el secreto `RESEND_API_KEY`. Opcionales: `MAIL_FROM` (por defecto `Macrodatos <avisos@macrodatos.ar>`), `MAIL_REPLY_TO`.
4. Plan gratuito de Resend: 100 mails por día / 3.000 por mes.

## v163 — Menú, Expectativas y cierres de fin de semana

- Menú: Semáforo, Expectativas y Agenda se subrayan al visitarlas (por clic o al desplazarse por Inicio).
- Expectativas: las tarjetas muestran la "manito" y el realce al pasar el cursor, como las del tablero.
- Mercados: los fines de semana y feriados (nacionales y no laborables con fines turísticos) Merval, MEP, riesgo país y BNA se fechan en el último día hábil ("Cierre 09/10/2026") en vez de "Hoy · hora". Calendario en `src/api/market-days.mjs` (y copia en `app.js`); hay que sumar los feriados móviles de 2027 cuando se publiquen.

## v162 — Reservas netas FMI y líquidas

- Causa: la conversión de DEG a dólares usaba la variable 83 del BCRA, que es una serie de flujos (todo ceros), así que nunca se calculaban las tenencias de DEG ni el crédito del FMI en dólares; sin eso, «Líquidas» y «Metodología FMI» quedaban vacías.
- `public/reserves-components.json` suma `usdPerSdr`: dólares por DEG a fin de cada mes 2003-01…2026-09, inversa de la tabla «SDRs per Currency unit» del FMI (ene–mar 2003 no publicados: se usa abr 2003). Desde octubre 2026 se usa la cotización diaria del FMI (`rms_sdrv.aspx`).
- Caché KV renovada (`reserves:v4`).

## v161 — Pestañas, reservas dentro de Series históricas y FMI completo
- Pestañas: "Dólar", "Series históricas", "Cuando naciste" y "Calculadoras" se ven en su propia pestaña; el resto queda en "Inicio" (public/tabs.js + script temprano en `<head>` que elige la pestaña según el enlace, sin parpadeo). Los enlaces existentes (#tipo-cambio, #historicos, #reservas, #nacimiento-AAAA-MM, #calculadoras) abren su pestaña.
- Reservas BCRA: ahora es una opción más del selector de "Series históricas" (reemplaza al gráfico principal al elegirla).
- Netas FMI y líquidas: el lector de la página del FMI no reconocía el formato real ("IV." y "V." en celdas separadas) y no cargaba ningún mes. Corregido y verificado contra la página real; la posición mensual 2003-01…2026-09 (DEG y crédito) queda incluida en `public/reserves-components.json` (`imfPos`) y la revisión programada sólo agrega los meses nuevos. KV `reserves:v2`.

## v224 — Confianza en el gobierno primero y semáforo con el mes en curso
- `icg` (macro-data): la fecha de publicación estaba fija en 2026-09-28 y la heredaba cualquier mes nuevo, así que el dato de octubre quedaba ordenado como si fuera de septiembre y no llegaba a "Último dato publicado". Ahora la fecha sólo se informa para meses verificados (`ICG_PUB_DATES`); un mes nuevo usa la fecha en que el sitio detectó el dato.
- Semáforo económico: siempre 5 columnas, terminando en el mes más reciente con al menos un dato (antes empezaba a buscar en el mes anterior y pedía 3 indicadores). Con la confianza de octubre, las columnas pasan a jun–oct.

## v225 — Confianza en el gobierno (orden) y compras del BCRA en cero
- La v224 no alcanzaba: al fusionar con el snapshot guardado se conservaba la `publicationDate` vieja del ICG. Ahora la fecha viaja con su mes (`publicationYm`); el Worker la borra si no coincide con el último período y `releases.js` sólo la usa si coincide. Sin fecha de la fuente, la tarjeta usa la fecha en que se detectó el dato.
- Compras del BCRA: los titulares de días sin compras ("no compró", "frenó las compras", "decidió no comprar reservas hoy") cuentan como US$ 0 M para esa rueda, en lugar de seguir mostrando la rueda anterior. La tarjeta dice "Sin compras el dd/mm/aaaa".

## v226 — Conversor de monedas en la pestaña Dólar
- Nueva tarjeta "Conversor de monedas" debajo del gráfico del dólar (`public/fx-converter.js`, estilos `.fxc-*`).
- Dólar de referencia: BNA, MEP, blue o CCL; cotización de compra, venta o promedio. Monedas: ARS, USD y 15 más (EUR, BRL, UYU, CLP, PYG, BOB, PEN, COP, MXN, GBP, CHF, JPY, CNY, CAD, AUD).
- Otras monedas usan el dólar elegido como puente: pesos por unidad = dólar elegido ÷ (unidades de la moneda por 1 USD).
- Datos: `/api/fx-converter` (`src/api/fx-converter.mjs`): DolarApi (BNA vía Ámbito, MEP, blue, CCL) y ExchangeRate-API (open.er-api.com), con el BCE (Frankfurter) de respaldo. Caché de borde de 5 minutos.
- Recuerda en el navegador el último dólar, punta y par de monedas elegidos.

## v227 — Recaudación de ARCA desde X
- `src/api/arca-x.mjs`: lee las publicaciones de @Arca_informa (texto y descripción de imágenes) con el mismo token de X que el BCRA y el INDEC. Sólo consulta cuando se espera el dato: el día del calendario (calendar-data, ARCA) y hasta 3 días hábiles después si se demora; de 18 a 23 h; una consulta cada 5 minutos como máximo; deja de consultar cuando captura el mes esperado. Estado en KV `x:arca`; diagnóstico en `/api/status` (`xArca`).
- `arca()` (macro-data): el texto de X se interpreta con el mismo lector de la novedad de ARCA (`parseArcaRelease`); si trae un mes más nuevo que la novedad del sitio, manda X (fuente "ARCA — publicación en X", fecha de publicación = día del posteo).
- `pickCronGroup`: de 18 a 23 h, mientras se espera la recaudación, una de cada dos revisiones programadas va a su grupo.

## v228 — Recaudación de ARCA: lectura de la placa en X
- ARCA publica el dato en una imagen. `readArcaCard` (arca-x.mjs) lee la placa con Workers AI (binding `AI`, mismos modelos que la placa del BCRA) y devuelve mes, año, monto y variación interanual; se agrega al texto del posteo como frase normalizada, que interpreta `parseArcaRelease`.
- Sólo se leen imágenes de posteos que hablan de recaudación / ingresos tributarios y cuyo texto no trae ya el dato; como máximo 3 imágenes por consulta. Diagnóstico en `/api/status` → `xArca` (`via: imagen|texto`, `aiError`).

## v229 — Despachos de cemento: cifras provisorias de AFCP
- Las páginas de AFCP están en windows-1252. Leídas como UTF-8, "Año" y los espacios duros quedaban como caracteres inválidos y no se encontraba la línea "Var. Año anterior": las cifras provisorias nunca entraban, y cada mes recién aparecía con la cifra definitiva, semanas después.
- `cement-monthly.mjs`: `readText` decodifica según el charset (encabezado o `<meta>`), `textify` limpia espacios duros y caracteres inválidos, y el lector acepta "Año" con cualquier codificación. Probado con las páginas provisorias reales de agosto (−8,1%), septiembre (+4,5%) y octubre de 2026 (−8,9%, 886.987 t).

## v230 — Crédito hipotecario: serie histórica y tarjeta
- Nuevo job `mortgageCredit` (grupo `markets`): stock diario de préstamos hipotecarios al sector privado del BCRA (API v4: 1348 en pesos y 1362 en dólares, desde abril de 1996), tomado al último día de cada mes. Los dólares se pasan a pesos al mayorista A3500 (var. 5; ene–feb 2002: dólar libre; hasta 2001, 1 a 1).
- Salidas: `monthlyUsd` (USD corrientes), `monthlyUsdConst` (USD constantes al último CPI-U), `quarterlyPctGdp` (stock a fin de trimestre / PIB nominal de los últimos 4 trimestres, INDEC cuadro 8 con base incluida de respaldo) y `annualPctGdp` (diciembre; 1996–2003 con PIB base 1993; año en curso, último trimestre con PIB).
- Series históricas: botón "Crédito hipotecario" con selector USD constantes / % del PIB (anual, fin de año). Ejemplos: 6,0% del PIB en 2001, 0,36% en 2024, 0,91% en el 2.º trimestre de 2026; US$ 30.300 M constantes en dic-2001, US$ 970 M en dic-2023, US$ 7.100 M en oct-2026.
- Pulso económico: tarjeta "Crédito hipotecario" (BCRA): stock en USD del último mes completo, % del PIB del último trimestre y variación interanual en USD constantes (señal ±1%). También en el semáforo, la agenda (`freshness`), "Último dato publicado" y el resumen diario.

## v232 — Crédito hipotecario: la tarjeta muestra los créditos nuevos de cada mes
- (La v231 se descartó; esta versión parte de la v230.)
- Nuevo job `mortgageFlows`: montos operados de préstamos hipotecarios al sector privado (BCRA, "Tasas de interés por préstamos"): UVA desde 2016 (`preser_uva.xls`, total "Balance flows") + tradicionales en pesos y en dólares desde 1993 (`preser_mon.xls`, columna "Mortgage loans · Total"). A dólares con el A3500 promedio del mes y a dólares constantes con el CPI-U. Si `preser_mon` (≈25 MB) falla, queda el dato UVA y el mes se marca "sólo UVA".
- Nuevo grupo `mortgage` (`mortgageCredit` + `mortgageFlows`); `mortgageCredit` sale de `markets`. En el navegador ambas fuentes se toman sólo de su grupo.
- Tarjeta: créditos nuevos del último mes en USD, en pesos y variación interanual en USD constantes (señal ±2%); modal con los últimos 60 meses en barras. También semáforo, agenda (publicación ~día 5 del mes siguiente) y resumen diario. Octubre de 2026: US$ 333 M ($ 482.329 M; UVA $ 438.148 M), −19% interanual en USD constantes.
- La serie histórica sigue mostrando el stock (USD constantes y % del PIB).

## v233 — Créditos hipotecarios: sólo UVA (error 1102)
- El grupo `mortgage` fallaba con "Worker exceeded resource limits" (1102): leer `preser_mon.xls` (≈25 MB) superaba la memoria del Worker. Se dejó de leer; la tarjeta muestra los créditos hipotecarios UVA nuevos de cada mes (`preser_uva.xls`), hoy cerca del 90% del total (octubre 2026: $ 438.148 M de $ 482.329 M; US$ 287 M).

## v234 — Portada nueva (sólo diseño)
- Encabezado con botón "Recibir alertas" (lleva a Mi cuenta). Título "La economía argentina, de un vistazo." y el último dato publicado en una tarjeta destacada al lado.
- Nueva franja "Indicadores clave": inflación, dólar oficial BNA, riesgo país, actividad (EMAE) y reservas. `public/home-ui.js` copia los valores que ya muestran las tarjetas del pulso y la franja de mercados (no consulta fuentes); al tocar una tarjeta se abre el mismo gráfico que la original, y Reservas lleva a su serie histórica.
- Nuevo bloque "Herramientas" con accesos a calculadoras, conversor de monedas (`#fxConv`, ahora abre la pestaña Dólar), series históricas, cuando naciste, alertas por mail y agenda.
- "Pulso económico" más compacto: se ven las 8 tarjetas publicadas más recientemente (6 en celular) y el resto con "Ver los N indicadores restantes". Debajo, accesos al semáforo, las expectativas y las próximas publicaciones.
- En celular, la franja de mercados se desliza de costado y los botones tienen al menos 44 px.

## v235 — Merval: empalme S&P → MSCI
- Desde el 19/10/2026 el Merval lo calcula MSCI y la fuente (zion.ar) lo publica en una base nueva (≈3,5% del nivel del S&P Merval), incluso para los días anteriores. Al mezclarlo con el histórico S&P (`markets-daily.json`) la serie histórica mostraba una caída de ~96% el 1/10/2025.
- `app.js` guarda por separado el histórico S&P y el dato nuevo y los empalma (`spliceMerval`): el S&P se multiplica por el cociente MSCI/S&P del último día en común (hoy 30/09/2026: 0,03503 en puntos y 0,03486 en USD) y desde ese día se usa el MSCI Merval. Las variaciones quedan intactas y el último valor coincide con la cotización actual. Si no hubiera día en común se usa ese cociente fijo.
- Aplica a puntos, USD y USD constantes (TCR). Subtítulos y metodología lo aclaran.

## v236 — Tasa de interés: anual, mensual y diaria
- `financialHistorical.interestRate` suma `monthly.nominal` (TNA promedio del mes), `monthly.real` (tasa real del mes anualizada: ((1+TNA×30/365)/(1+π_mes))^12 − 1) y `daily` (TNA de cada día hábil, BCRA var. 12).
- En Series históricas, la tasa tiene selector Anual / Mensual / Diaria; la diaria es sólo nominal (el botón "Real" se desactiva).
- Se quitó la "variación acumulada" de la tasa: ahora el resumen muestra promedio, máximo y mínimo del período elegido.

## v237 — Base monetaria
- Nuevo job `monetaryBase` (grupo `mortgage`): BCRA serie 15 (base monetaria, millones de $, diaria desde 1996) → promedio mensual y anual.
- Pesos constantes: cadena mensual del IPC del sitio, a precios del último mes con IPC (los meses posteriores usan ese índice).
- % del PBI: base promedio del mes sobre el PBI nominal anual llevado a precios del mes (ventana de 4 trimestres de INDEC cuadro 8 ajustada por IPC; 1996–2003, PBI anual base 1993). Después del último trimestre publicado se usa la última ventana. Anual = promedio de los meses (año en curso: lo que va).
- Series históricas: botón "Base monetaria" con selector Pesos constantes / % del PBI y Anual / Mensual.

## v238 — API del INDEC (primera etapa)
- Nuevo `src/api/indec-api.mjs`: cliente del Catálogo API-INDEC (https://api.indec.gob.ar/v1, estilo PostgREST, 1000 filas por página). Usa el secreto `INDEC_API_TOKEN` de Cloudflare; sin él no hace nada.
- Se suma como fuente en: IPC nacional (job `ipc`, nivel general, últimos 15 meses), Índice de salarios (`wages`, últimos 26 meses), EMAE (`emaeHistorical`, últimos 40 meses) e IPI manufacturero (`industryHistorical`, últimos 40 meses). Los cuadros xls/csv y Datos Argentina quedan como respaldo.
- Seguridad: la API sólo se usa si coincide con lo que ya hay en los meses en común (niveles ±0,3%; interanuales ±0,15 p.p. en el 90% de los meses). Si el cuadro falla, la API se usa sola.
- Diagnóstico: cada fuente guarda `indecApi` ({used, check, diag con los valores de columnas vistos, o error}) para revisar la clasificación desde /api/macro-data.
- Pedidos chicos (filtros por período) para no sumar carga: 1–4 pedidos por serie.

## v239 — API del INDEC (segunda etapa)
- Pobreza (`poverty`, live-sources): API `pobreza_eph` (total de aglomerados) como fuente principal si coincide con Datos Argentina; guarda también hogares e indigencia.
- Desocupación (`unemploymentHistorical`): API `mercado_trabajo_eph` (trimestral, total de aglomerados). Si coincide con Datos Argentina, ya no se descarga el cuadro xls de la EPH.
- EMAE e IPI manufacturero: la API se compara con Datos Argentina y, si coincide, no se descargan los cuadros xls del INDEC (quedan como respaldo si la API falla o no coincide).
- Comercio exterior no se pasó a la API: viene por país y producto (miles de filas por mes, con celdas confidenciales "s"), y sumarlo no reproduce los totales del ICA. Sigue con el ICA. Las canastas (CBA/CBT) quedan para una tarjeta nueva.

## v240 — IPI: control de la API más flexible
- Datos Argentina publica una versión más vieja del IPI manufacturero (sin las últimas revisiones): la API del INDEC coincidía en 30 de 38 meses y el control (90%) la descartaba, así que se volvía a bajar el cuadro xls. Ahora alcanza con 7 de cada 10 meses (`agrees(..., share)`), suficiente para detectar un error de lectura.

## v241 — Calculadora "¿Cuánto vale hoy?"
- Nueva tarjeta en Calculadoras (`public/currency-calc.js`): un monto en pesos moneda nacional, pesos ley 18.188, pesos argentinos, australes o pesos, de cualquier mes desde 1943, llevado a pesos de hoy.
- Conversión de signo monetario (1 $L = 100 m$n; 1 $a = 10.000 $L; 1 A = 1.000 $a; 1 $ = 10.000 A) y ajuste por la misma cadena mensual del IPC del sitio (`inflationIndex`), hasta el último mes publicado. La moneda se elige sola según la fecha (o a mano, con aviso si no circulaba).
- Índice de salarios y RIPTE: se revisó que agosto 2026 es el último dato publicado (INDEC publica septiembre el 13/11; RIPTE de septiembre todavía no salió).

## v242 — Calculadoras alineadas
- Pantallas anchas (≥1180 px): las tres calculadoras en tres columnas del mismo alto. Pantallas medianas (901–1179 px): dos arriba y "¿Cuánto vale hoy?" centrada debajo. Celular: una debajo de la otra (sin cambios). Sólo CSS.

## v243 — Montos con separador de miles y "¿Cuánto vale hoy?" en dólares
- Nuevo `public/amount-format.js`: al escribir un monto en la calculadora de actualización, el crédito UVA, "¿Cuánto vale hoy?" y el conversor de monedas se agregan los puntos de miles (coma decimal). Un punto escrito sin coma previa se toma como coma; montos pegados con punto decimal ("1500.50") también. Respeta la posición del cursor.
- "¿Cuánto vale hoy?": se sacó el selector de moneda (se usa la que circulaba en la fecha elegida) y el resultado se muestra también en dólares al oficial BNA y al MEP de hoy (venta, `/api/fx-converter`).

## v244 — Fecha del Índice de salarios de octubre
- Calendario: se agregó la publicación oficial del Índice de salarios de octubre 2026 (INDEC, 16/12/2026). La tarjeta mostraba una fecha estimada (~14 dic).

## v245 — Capacidad instalada (UCII) y avisos de datos nuevos
- Nueva tarjeta "Capacidad instalada" (INDEC, UCII): job `capacity` (grupo `activity`). Historia de Datos Argentina (29.3/31.3_UNG, desde 2002) y último dato del informe técnico en PDF (cuadro 1, ~21 meses; el enlace se toma de https://www.indec.gob.ar/Nivel3/Tema/3/6; `parseUciiReport`). Fecha exacta de publicación desde el PDF. Tarjeta con nivel y diferencia interanual en p.p., gráfico de 60 meses, fila en el semáforo, resumen para los mails y regla de publicación (2 meses, día ~14).
- "Mi cuenta → Resúmenes y alertas": nueva opción "Avisos de datos nuevos": un mail ni bien el sitio carga un dato nuevo de los indicadores elegidos (todos por defecto). `checkReleases` corre en cada revisión (cada 5 min, de 7 a 23 h) sobre `cards:seen`; lo ya avisado queda en KV `acct:rel:sent`; varios datos juntos van en un solo mail; lo detectado hace más de 2 días no se avisa. La baja de un clic también apaga estos avisos.

## v246 — Confianza del consumidor (UTDT)
- Nueva tarjeta "Confianza del consumidor" (Índice de Confianza del Consumidor, CIF – UTDT, nivel nacional): job `icc` en el grupo `leading`.
- Historia desde mar-2001 de Datos Argentina (380.3_ICC_NACIONNAL_0_T_12). Último dato: informe PDF de la página del CIF (https://www.utdt.edu/ver_contenido.php?id_contenido=2575&id_item_menu=4982), "El ICC se ubicó en X puntos"; se leen hasta 3 PDF hasta encontrar el mes del titular más reciente (`parseIccPage`, `parseIccReport`). Fecha de publicación desde el nombre del PDF. Si ningún PDF se puede leer, se estima el nivel con la variación del titular (marcado como estimado).
- Tarjeta: variación mensual (detalle: puntos e interanual), gráfico de toda la serie con cambios presidenciales, fila en el semáforo, resumen para mails/avisos y regla de publicación (mismo mes, día ~22).

## v247 — ICA: nuevo formato del cuadro 1
- Desde el informe del 19/11/2026 el cuadro 1 de `ica_cuadros_*.xls` viene "vertical" (año en la columna A, mes en B, Exportaciones / Importaciones / Saldo mensuales y luego acumulados), en lugar de dos años lado a lado. `parseIca` ya no encontraba el encabezado y el sitio se quedaba en septiembre. Nuevo `parseIcaVertical` (usa el saldo publicado); se aceptan los dos formatos.
- Respaldo adicional: si el cuadro no se puede leer, el saldo del mes se toma del resumen del informe en la página del ICA.

## v248 — Comercio exterior: acumulado de 12 meses
- `tradeHistorical` suma `monthlyExports` y `monthlyImports` (Datos Argentina 74.3_IET_0_M_16 / 74.3_IIT_0_M_25 desde 1990, con los meses del cuadro 1 del ICA encima —revisiones y último mes— o del resumen del informe).
- Series históricas → Balanza comercial / Exportaciones / Importaciones: nuevo selector "Total anual / Acumulado 12 meses". El acumulado móvil llega hasta el último mes publicado y respeta las tres unidades: USD corrientes, USD constantes (cada mes deflactado por el CPI-U mensual, base 2025 como la serie anual) y % del PIB (PIB en USD de los años que cubre la ventana, ponderado por meses; el año sin dato usa el último disponible). Saldo = exportaciones − importaciones acumuladas.

## v249 — Balanza de pagos: acumulado de 4 trimestres
- Series históricas → Balanza de pagos: nueva frecuencia "Acumulado 4 trimestres" (suma móvil de los últimos 4 trimestres, hasta el último publicado), para la cuenta corriente y sus componentes, en USD o % del PIB (PIB en USD de los años que cubre la ventana, ponderado por trimestres; el año sin dato usa el último disponible). Resumen propio (último acumulado, mejor y peor ventana).

## v250 — Consumo masivo (Scentia): carga automática con Bing Noticias
- Google Noticias responde 503 a los servidores de Cloudflare, así que la carga automática dejó de funcionar (septiembre y octubre se cargaron a mano). `scentiaLive` ahora lee también el RSS de Bing Noticias (que sí trae medio y fecha) y usa los dos cuando responden.
- Títulos: nuevo patrón "cerró octubre con una suba interanual del 0,9%"; el acumulado del año ("acumula una caída del 2,3% en el año") y la variación mensual ("suba del 6,2% respecto a septiembre") se toman de cualquier título publicado hasta 4 días después, por mayoría. Sigue la regla de que la interanual la confirmen al menos dos medios.

## v251 — ICG: noviembre 2026 no se cargaba
- UTDT publicó el informe con el título «Noviembre 2026» pero el texto dice «El ICG de octubre fue de 2,04 puntos». El parser exigía que el mes del texto coincidiera con el del título y descartaba la entrada. Ahora manda el mes del título.
- `ICG_PUB_DATES`: octubre 2026 → 2026-10-26, noviembre 2026 → 2026-11-23.

## v252 — EMAE: línea con el nivel desestacionalizado
- Worker (`emaeHistorical`): nuevo campo `monthlySaLevel` (índice 2004 = 100). Fuentes: Datos Argentina `143.3_NO_PR_2004_A_31`, luego API del INDEC (serie desestacionalizada) o cuadro oficial (col. 4 de `sh_emae_mensual_base2004`). `spliceSaLevel` reescala el tramo viejo al empalmar fuentes; si el último mes llegó sólo con la variación mensual (informe/X), el nivel se extiende encadenando.
- `parseEmae` e `emaeApi` devuelven `saLevel`.
- Tarjeta EMAE (modal): se mantienen las barras de variación mensual s.e. (eje izquierdo) y se agrega la línea del nivel s.e. (eje derecho). El modal admite un segundo eje (`series.y2`).

## v253 — EMAE: selector en lugar de gráfico superpuesto
- El modal del EMAE tiene botones «Variación mensual» (barras, por defecto) y «Nivel desestacionalizado» (línea, índice 2004 = 100), como el selector Primario/Financiero del resultado fiscal. Los botones aparecen sólo si hay `monthlySaLevel`.

## v254 — Casas particulares: layout para celular
- Ficha de cada persona: barra «Registrar pago» arriba de todo (pago sin registrar más antiguo o, si está al día, el próximo), visible al abrir. El formulario de pago se abre ahí mismo y queda centrado en pantalla.
- En pantallas de hasta 640 px la tabla de pagos pasa a tarjetas apiladas (fecha y monto arriba, pagado y diferencia abajo, botón a todo el ancho): ya no hay desplazamiento horizontal. Se ocultan el monto repetido del encabezado y se compactan los recuadros de resumen.

## v255 — Series históricas: producción de granos
- Nueva serie «Granos» (botón en Series históricas) con selector **Anual (por campaña)** / **Mensual (cosecha)**, barras apiladas por cultivo (soja, maíz, trigo, girasol, cebada, sorgo y, en la anual, otros granos).
- Worker: `src/api/grains.mjs` (nuevo) y job `grains` en el grupo `history`.
  - Anual: CSV de datosestimaciones.magyp.gob.ar (POST del formulario «Descargar», producción total país, 1969/70 en adelante).
  - Mensual: último informe semanal de la Secretaría de Agricultura (tablas «AVANCE DE LA COSECHA DE …», total país, % cosechado) y último informe mensual («Producción estimada (ton)» de la campaña en curso). Lector de PDF propio (`pdfPlain`) y parser tolerante a texto pegado.
  - `src/api/grains-history.mjs` (nuevo): histórico embebido (producción anual y % cosechado de fin de mes desde feb-2023), así la serie funciona aunque el sitio del ministerio no responda. El snapshot fusiona los meses nuevos.
- Cliente: la cosecha del mes = producción de la campaña × avance de cosecha, por diferencia con el mes anterior (`grainsMonthlyHarvest`); si un cultivo deja de figurar con ≥60 % cosechado, el resto va a ese mes. El mes en curso se marca «parcial».

## v256 — Granos: toneladas, USD y USD TCR bilateral
- Selector de unidad en la serie «Granos»: **Toneladas** · **USD** · **USD TCR bilateral** (USD constantes del último mes con CPI-U).
- Precio FOB oficial de la Secretaría de Agricultura (API `precios_fob.php`); histórico mensual 1993–2026 en `grains-history.mjs` (`GRAINS_BASE_PRICES`) y precio del día para el mes en curso en el job `grains`.

## v257 — Mails con la estética del sitio
- `layout()` (account.mjs), usado por todos los mails: barra azul marino con el logo, línea azul, fuente Inter (con respaldo del sistema), tarjeta blanca con borde suave, títulos en azul marino, botón azul y pie con el ícono. Logos PNG nuevos en `public/mail/` (los clientes de correo no muestran SVG). Tablas `row`/`table` y rótulos de sección del resumen con el mismo estilo.
- Aviso de dato nuevo (`releaseMail`): asunto «Nuevo Macrodato publicado: <indicador (fuente)>» (varios: «A, B y C»); el cuerpo repite el indicador como título, con texto de vista previa.

## v258 — Mercados ahora: dólar CCL, seis indicadores en una línea
- Worker (`markets.mjs`): `ccl()` — DolarApi `contadoconliqui` en vivo (variación contra el cierre anterior de ArgentinaDatos) y, si falla, último cierre de ArgentinaDatos. Se guarda en `latest.ccl` y en la serie intradiaria (`intraday.ccl`); `markets-html.mjs` lo escribe en la portada.
- Portada: tarjeta «Dólar CCL» entre MEP y riesgo país; al tocarla abre la evolución del día como las demás.
- CSS: seis columnas desde 721 px (una sola línea); entre 721 y 1100 px la variación pasa debajo del valor y se achican letra y márgenes. En celular sigue la tira con desplazamiento horizontal.

## v259 — Compartir calculadoras y conversor (email, WhatsApp, Instagram)
- `public/calc-share.js` (nuevo): barra «Compartir» debajo del resultado de la calculadora de actualización, la cuota UVA, «¿Cuánto vale hoy?» y el conversor de monedas; aparece sólo cuando hay un resultado válido.
  - Email (`mailto:`) y WhatsApp (`wa.me`): texto corto — herramienta, monto → resultado, tasa de conversión o porcentaje, condiciones y enlace a la herramienta.
  - Instagram: imagen 1080×1350 con la estética del sitio (menú para compartir en el celular; descarga + texto copiado en la computadora).
- Cada herramienta publica su resumen con `window.mdCalcShare(idResultado, {tool, lead, big, rows, note})` (null cuando no hay resultado): `fx-converter.js`, `uva-calc.js`, `currency-calc.js` y la calculadora de actualización en `app.js`.

## v260 — Calculadoras: todo se comparte como imagen, y se suma X
- `calc-share.js`: Email, WhatsApp, X e Instagram comparten la misma imagen 4:5 del resultado.
  - Celular: menú para compartir del sistema con la imagen (y una línea con el enlace).
  - Computadora: la imagen se copia al portapapeles (si no se puede, se descarga) y se abre WhatsApp (`wa.me`), X (`x.com/intent/post`) o el correo (`mailto:`) con una línea y el enlace, para pegarla. Instagram: descarga + epígrafe copiado.

## v261 — Riesgo país: períodos presidenciales
- Serie histórica «Riesgo país» (diaria): mismas marcas que el ICG — línea al inicio de cada mandato, foto y nombre arriba — con las fechas exactas de asunción (`RISK_PRESIDENTS`): Menem y De la Rúa (círculo con iniciales; la fuente de fotos no las tiene), Duhalde, N. Kirchner, CFK I y II, Macri, A. Fernández y Milei; línea punteada en la transición de diciembre de 2001.
- `icgPresidentialPlugin` ahora acepta `presidents` y `transition` por opción (el ICG sigue igual), omite los mandatos fuera del rango elegido y no rotula los que ocupan menos de 14 px.

## v262 — REM: dólar esperado para diciembre ($26 → $1.616)
- El resumen del REM de noviembre 2026 cambió la redacción: «se ubicó en $1.616 por dólar para el promedio de diciembre de 2026 (+$26/USD comparado con el REM anterior)». La regex buscaba «diciembre de AAAA … $X/USD» y tomaba la variación (+$26).
- `rem()`: acepta las dos redacciones, descarta montos precedidos por «+/−», exige un valor ≥ $100 y, si la tabla xlsx del mismo relevamiento está disponible, usa el valor de la tabla.

## v263 — REM: cambio contra el relevamiento anterior
- Debajo de cada indicador de «Qué espera el mercado» (inflación del mes, PIB del año, dólar de diciembre e inflación a 12 meses) se muestra la diferencia con la mediana del REM anterior (`surveys`): en p.p. o en $ para el dólar, verde si mejoró y rojo si empeoró (inflación y dólar: mejor si bajan; PIB: mejor si sube), gris si no cambió.

## v264 — Series históricas: principales preocupaciones de los argentinos
- Nueva serie «Preocupaciones» con selector de fuente (las dos miden cosas distintas y no se empalman):
  - **Mensual · Ipsos «What Worries the World»** (desde jul-2010): % que elige cada tema entre los 3 que más le preocupan, sobre una lista fija de 18 (desempleo, inflación —en la lista desde ene-2013—, pobreza y desigualdad, inseguridad, corrupción, educación). Base reconstruida de los gráficos «tendencia a largo plazo» de los informes Argentina (jul-2018, nov-2024, mar-2025, dic-2025, mar-2026, ago-2026; ±0,5 p.p.) y reemplazada por el ranking exacto de los 18 temas en los meses con informe.
  - **Anual · Latinobarómetro** (1995–2024): «¿cuál considera Ud. que es el problema más importante en el país?», una respuesta, % del total (análisis en línea de latinobarometro.org). Agrupa desocupación + inestabilidad en el empleo, inflación + «todo muy caro», delincuencia + violencia/pandillas, pobreza + mala distribución del ingreso; agrega «la economía» (desde 2006), situación política (desde 2005), bajos salarios y salud (estas dos ocultas hasta tocar la leyenda).
- `src/api/worries-history.mjs`: bases embebidas. `src/api/worries.mjs`: job `worries` (grupo `history`). Busca, como mucho cada 6 horas, el informe Argentina de Ipsos de los meses posteriores a la base (`…/documents/AAAA-MM/Argentina Report - What Worries the World Mmm AA_ESP.pdf`, carpeta del mes o del siguiente) y lee la página del ranking (texto con posición, sin dependencias). Las respuestas 404 quedan 6 h en la caché de Cloudflare y los PDF encontrados 30 días; el snapshot conserva los meses nuevos.
- Al elegir la serie arranca en «Máximo». Resumen del período: ranking del último dato y el tema que más cambió desde el inicio del rango.

## v265 — Riesgo país: fotos de Menem y De la Rúa, y color por partido
- `RISK_PRESIDENTS` suma las fotos de Menem y De la Rúa (Wikimedia Commons, retratos de Presidencia de la Nación, CC BY 2.5 AR / CC BY 2.0) con un recorte (`crop: [x, y, lado]` en fracciones del ancho) para que se vea la cara como en las demás.
- `icgPresidentialPlugin`: todos los círculos visibles usan el mismo radio (el que entra en el mandato más angosto, entre 8 y 19 px); antes cada uno dependía del ancho de su mandato y el de De la Rúa salía más grande. Las fotos se recortan en cuadrado en lugar de deformarse. Si no carga la foto se dibujan las iniciales.
- Color por fuerza política (`RISK_PARTIES`, `riskPartyAt`): la línea y el área del riesgo país toman el color del partido que gobernaba cada día — PJ azul (Menem, Duhalde e interinos de 2001), Alianza/UCR rojo, kirchnerismo celeste (N. Kirchner, CFK, A. Fernández), PRO amarillo, LLA violeta — y el aro de la foto y una etiqueta debajo del nombre muestran el partido.

## v266 — ICG: mismo formato que el riesgo país
- El gráfico histórico del Índice de Confianza en el Gobierno (modal de la tarjeta ICG) usa `RISK_PRESIDENTS` y `RISK_PARTIES` (fechas exactas de asunción, fotos de todos los presidentes con aro del color del partido y etiqueta del partido) y colorea la línea y el área según la fuerza política que gobernaba cada mes (`partyColors: true` en la serie). El ICC conserva el formato anterior.

## v267 — Riesgo país en feriados argentinos hábiles en EE.UU.
- El riesgo país (EMBI de JP Morgan) se calcula con bonos que operan en Nueva York, así que hay dato en los feriados argentinos que son hábiles en EE.UU. (p. ej., 7 y 8 de diciembre de 2026). Hasta ahora `closeDay` usaba el calendario argentino para todos los activos y fechaba el dato de hoy como «Cierre 04/12/2026».
- `market-days.mjs`: calendario del mercado de bonos de EE.UU. calculado por año (`isUsBondDay`: Año Nuevo, MLK, Presidents' Day, Viernes Santo, Memorial Day, Juneteenth, 4 de julio, Labor Day, Columbus Day, Veterans Day, Acción de Gracias y Navidad, con su día observado), `isMarketDay(d, asset)`, `lastMarketDay(d, asset)` y `closeDay(x, asset)`: el riesgo país usa el calendario de EE.UU.; Merval, dólares y BNA siguen con el argentino.
- `/api/markets`, la portada pre-renderizada, el gráfico intradiario y la app usan el calendario del activo. Los feriados de EE.UU. con rueda en Argentina (p. ej., Acción de Gracias) el riesgo país queda como cierre del día hábil anterior.
- Alertas y registro de cierres (`digest.mjs`): corren si algún activo tiene rueda ese día, y cada alerta sólo se evalúa en los días hábiles de su activo. Hoy, por ejemplo, se activan las del riesgo país y no las del Merval o el dólar.

## v268 — Sin rueda, sin variación
- Los días sin mercado para un activo (fines de semana y feriados; para el riesgo país, el calendario de EE.UU.) «Mercados ahora» no muestra variación porcentual, ni siquiera 0%: queda el valor con «Cierre dd/mm/aaaa». Antes, por ejemplo, el dólar MEP mostraba +0,2% en el feriado del 8/12.
- Regla (Worker en `markets-html.mjs` y app en `marketChange`): se oculta la variación si el dato quedó corrido a un cierre anterior (`closed`) o si es de otro día y hoy no es día hábil del activo. Los días hábiles antes de la apertura se sigue viendo la variación del último cierre.

## v269 — Series históricas: índice CAC
- Nueva serie «Índice CAC» (Indicador CAMARCO de Arquitectura: costo de un edificio tipo en CABA, base dic-2014 = 100), mensual desde enero de 2011, con nivel general, materiales y mano de obra. Vistas: variación mensual (barras), interanual (línea) e índice (escala logarítmica). Resumen: nivel, variación mensual, acumulada en el año, interanual y desde el inicio del rango.
- `src/api/cac-history.mjs`: base embebida (ene-2011 a oct-2026). `src/api/cac.mjs`: job `cac` (grupo `history`), como mucho cada 6 horas: suma meses nuevos y revisiones chicas desde la API pública de ikiwi.net.ar (`prestamos.ikiwi.net.ar/api/cacs`, con materiales y mano de obra) y toma el nivel general oficial de la página de indicadores de costos de CAMARCO, que prevalece. Las series históricas completas de CAMARCO son sólo para socios.

## v270 — IPCBA: nueva dirección de los informes de IDECBA
- El IPCBA de noviembre de 2026 no se publicó porque IDECBA cambió el título y la dirección del informe: ahora es «IPCBA. Índice de Precios al Consumidor. Noviembre de 2026» (`…/publicaciones/ipcba-indice-de-precios-al-consumidor-noviembre-de-2026/`). El Worker seguía pidiendo la dirección vieja (`ipcba-ciudad-de-buenos-aires-…`), que dejó de responder (se cortaba a los 30 s).
- `live-sources.mjs` (`ipcbaReportFetch`): busca la publicación con la API de WordPress del sitio (`/wp-json/wp/v2/publicacion?search=IPCBA <mes> de <año>`, filtrando por mes y año) y toma el PDF `ir_AAAA_NNNN.pdf` de sus adjuntos (`/wp-json/wp/v2/media?parent=<id>`). Las páginas HTML, con el nombre nuevo y el viejo, quedan como respaldo. La lectura del PDF no cambió (verificada con el informe de noviembre: 1,6% mensual, 28,1% acumulado, 31,5% interanual).

## v271 — Contexto del último dato en «Pulso económico» y en los avisos
- Nuevo `public/card-context.js` (mismo código en el navegador y en el Worker): para cada tarjeta toma la serie principal y describe el último dato frente a su historia: extremos («es la más baja en 15 meses (desde agosto 2025)», «registró la mayor suba en 26 meses»), rachas («acumula 3 subas consecutivas», «bajó por tercer mes consecutivo»), cortes de racha («cortó una racha de 5 bajas consecutivas», «volvió a crecer tras una baja») y valores repetidos («lleva 3 meses en el mismo nivel»). Se elige el hecho más relevante (y un segundo si los dos son fuertes). La inflación nacional suma la lectura de la variación interanual.
- Métrica por tarjeta: tasas (inflación, IPCBA, mora, pobreza, recaudación interanual), niveles (confianza, capacidad instalada, hipotecarios, saldo comercial, cuenta corriente) y variaciones (EMAE, IPI, ISAC, ILA, IGA, crédito y salario real mensuales; supermercados, CAME, Scentia, cemento y patentamientos interanuales).
- Sitio: la leyenda aparece debajo del valor de cada tarjeta (`.kpi-context`). Mails de dato nuevo: va en el asunto («Nuevo Macrodato publicado: Inflación nacional (INDEC) — La inflación de noviembre (…) es la más baja en …») y en una fila debajo de cada dato.

## v272 — Leyendas de contexto sólo en el cuerpo del mail
- El asunto del aviso de dato nuevo vuelve a ser «Nuevo Macrodato publicado: <indicador (fuente)>». La leyenda de contexto sigue en el cuerpo (fila debajo de cada dato), en el texto plano y en la vista previa del mail.

## v273 · Merval: respaldo de Rava y variación diaria
- **Causa del corte al 2/12:** zion.ar dio de baja su API pública (`/api/v1/indicators/merval*/history` responde 404 desde el 3/12/2026). El job `financialHistorical` fallaba en silencio y el sitio seguía mostrando el último snapshot.
- **Respaldo nuevo** (`src/api/macro-data.mjs`, `ravaMervalHistory`): tabla «Cotizaciones históricas» de `rava.com/perfil/MERVAL` (último año, misma base MSCI). Se descartan los feriados (filas con apertura = máximo = mínimo = cierre anterior) y la rueda del día hasta las 17:30. El Merval en USD se calcula como puntos ÷ CCL venta de ArgentinaDatos (último dato de hasta 5 días antes). También corrige el 2/12, que zion había guardado con un valor intradiario (82.039 → 83.528,2).
- **Variación diaria** (`app.js`, `index.html`): nuevo botón «Variación diaria» en Merval. Barras verdes/rojas con la variación % en pesos respecto de la rueda anterior; el resumen muestra la mayor suba, la mayor baja y las ruedas en alza del período.
- La serie empalmada ya no incluye sábados ni domingos (el histórico traía un 3/5/2025 erróneo de 87.007 puntos).

## v274 · Merval: Rava con agente de navegador y diagnóstico
- Tras desplegar v273 la serie seguía en el 2/12: el respaldo de Rava no agregaba filas. `get()` ahora pide `rava.com` con un agente de navegador (como ya hacía con los sitios oficiales); con el agente «Macrodatos/1.0» Rava no entregaba la tabla.
- El snapshot del grupo `markets` incluye `financialHistorical.mervalCheck` ({ok, rows, last, added, usd} o {ok:false, error}) para ver de un vistazo si el respaldo funcionó.

## v275 · Inflación interanual
- Series históricas → Inflación: nuevo botón «Interanual» (junto a Anual y Mensual). Variación del índice de cada mes contra el mismo mes del año anterior (12 meses previos), con la misma cadena de IPC (INDEC / San Luis / INDEC) que el resto de las vistas.
- Con «Con expectativas REM» se agregan los meses siguientes encadenando las medianas mensuales del último REM.
- El resumen del período muestra la última interanual, el máximo y el mínimo (en esta vista no tiene sentido «acumulada»).

## v276 · Inflación núcleo
- **Datos (`src/api/macro-data.mjs`, job `ipc`):** el snapshot de IPC suma `core` ([{date, index}], dic-2016=100). Se toma la fila «Núcleo» (Clasificador «Categorias», región Nacional) del mismo CSV oficial que ya se descargaba (`serie_ipc_divisiones.csv`, sale el día de la publicación) y, como respaldo, la serie 148.3_INUCLEONAL_DICI_M_19 de Datos Argentina. `parseIndecIpcCsv(text, 'core')` lee esa fila.
- **Gráfico (`app.js`, `index.html`):** en Series históricas → Inflación, nuevo selector «Nivel general / Núcleo / General y núcleo», que funciona con Anual (punta a punta o promedio), Mensual e Interanual. «Núcleo» muestra sólo la núcleo (desde 2017); «General y núcleo» dibuja la núcleo como línea naranja sobre las barras del nivel general. Las expectativas del REM siguen aplicándose sólo al nivel general.

## v277 · Merval antes de la apertura
- **Problema:** antes de la apertura la tarjeta mostraba el Merval con «+2,5%» como si fuera de hoy. La fuente de respaldo (`rava.com/cotizaciones/historico/merval/hoy/`) sólo trae valor y variación, sin fecha: era el cierre del 15/12 con la variación del 15/12, pero se fechaba con el día en curso. BYMA, la fuente principal, dejó de publicar «S&P MERVAL» (ahora «MSCI MERVAL», símbolo MMSCI) y no informa la fecha de la rueda, así que nunca se usaba.
- **Arreglo (`src/api/markets.mjs`):** primero se lee `rava.com/perfil/MERVAL`; la primera fila de «Cotizaciones históricas» trae la fecha de la rueda. Antes de abrir queda fechado ayer («Cierre 15/12», fuente «Rava (último cierre)»); durante la rueda, hoy. BYMA reconoce MMSCI pero sólo se usa si trae fecha u operaciones. La fuente vieja de Rava ya no muestra variación antes de las 11:00. El registro mal fechado que quedó guardado se reemplaza solo.
- Pie de página: v277.

## v278 · Merval: reemplazo del registro mal fechado
- El arreglo de v277 no pisaba el registro guardado a la mañana porque comparaba valores exactos: la fuente vieja redondeaba (89.235) y la tabla de Rava trae decimales (89.235,10). Ahora se compara con una tolerancia de 0,2% y sólo cuando el dato nuevo es de una fecha anterior al guardado.

## v279 · Merval antes de la apertura: sin variación
- Antes de la apertura el último dato del Merval es el cierre de la rueda anterior. Ahora ese cierre es también el «cierre anterior» (`previous = value`) y no se informa variación (`changePct: null`; la de la rueda anterior queda en `lastSessionChangePct`). Así la tarjeta muestra 89.235 pts sin «+2,5%», y el gráfico del día marca el cierre anterior en 89.235.
- Regla general en la tarjeta «Mercados ahora» (`app.js` `mktNoSession` y `markets-html.mjs`): si el último dato de un activo no es de hoy, no se muestra variación (antes sólo se aplicaba en fines de semana y feriados).

## v280 · Mercados ahora: manda el dato del servidor
- El navegador guarda el último dato de mercados (`localStorage.macroMarketsSnapshot`) y, al combinarlo, se quedaba con el de fecha más nueva. El registro mal fechado del 16/12 (cierre del 15/12 con fecha de hoy) quedó guardado en los navegadores y tapaba al dato correcto que ya devolvía `/api/markets`. Ahora la respuesta de `/api/markets` reemplaza a lo guardado (el servidor ya se encarga de no retroceder); lo guardado sólo se usa para pintar al instante mientras llega.

## v281 · Inflación semanal en supermercados (experimental)
- Nuevo bloque en **Expectativas** (`#inflacion-semanal`): variación semanal de una canasta de supermercado, de alimentos y bebidas, y del mes en curso, con gráfico del índice diario y tabla por clase del IPC (`public/weekly-inflation.js`).
- **Canasta** (`src/api/weekly-basket.mjs`): 95 variedades de las 16 clases del IPC que se compran en el súper (pan y cereales, carnes, pescados, lácteos y huevos, aceites, frutas, verduras, azúcar y dulces, otros alimentos, café/té/yerba, aguas/gaseosas/jugos, bebidas espirituosas, vinos, cerveza, limpieza y cuidado personal). Hasta 3 productos por variedad y cadena entre los más vendidos (~970 EAN en total: Carrefour 247, Jumbo 250, Día 233, ChangoMás 244). Ponderadores: IPC GBA del INDEC (base dic-2016); en conjunto son 28,5% del IPC.
- **Relevamiento** (`src/api/weekly-inflation.mjs`, `weeklyPricesTick`): una vez por día desde las 10 (hora argentina) desde el cron de cada 5/10 minutos. Pide los productos por EAN al buscador público VTEX de cada cadena (`/api/catalog_system/pub/products/search?fq=alternateIds_Ean:…`, 50 por pedido, ~20 pedidos por día). Toma el precio efectivo (`commertialOffer.Price`, con ofertas generales) de productos con stock. Si una cadena falla, reintenta en las corridas siguientes; a las 20 cierra el día con las que respondieron. KV: `wkinf:prices:AAAA-MM-DD` (400 días), `wkinf:index`, `wkinf:done:AAAA-MM-DD`.
- **Índice**: encadenado diario. Producto: precio de hoy ÷ último precio relevado (hasta 21 días atrás); se descartan saltos de más de ×3 o menos de ÷3. Variedad y clase: medias geométricas (Jevons). Total y divisiones: promedio ponderado de los índices de clase (Laspeyres con ponderadores IPC GBA).
- **Variaciones**: semanal = promedio de los últimos 7 días contra los 7 anteriores (con menos de 14 días: punta a punta contra una semana antes; con menos de 7: acumulado desde el inicio). Mes en curso = promedio del mes contra el promedio del mes anterior (como mide el INDEC); hasta tener 10 días del mes anterior, punta a punta.
- **Endpoint** `GET /api/weekly-inflation` (resumen + serie diaria). `?run=1` (y `&force=1`) releva en el momento: sólo la cuenta administradora.
- Verificado el 16/12/2026 desde un navegador: las 4 cadenas devolvieron precio para el 100% de la canasta. Falta confirmar que respondan igual a los pedidos desde Cloudflare (ver el log `inflación semanal:` del cron o `/api/weekly-inflation?run=1`).

## v282 · Pulso económico: leyenda de contexto en un ícono
- La leyenda de contexto del último dato (v271: «el más bajo en 15 meses», «acumula 3 subas consecutivas»…) ya no se muestra fija en la tarjeta. Las tarjetas que la tienen muestran un ícono «i» junto a la fuente; al tocarlo (o pasar el cursor, en computadora) la leyenda aparece en un recuadro sobre la tarjeta. Se cierra al tocar afuera o sobre el recuadro. Tocar el ícono no abre la ventana de evolución de la tarjeta (`app.js` `setKpiContext`).

## v283 · Series históricas: depósitos en dólares
- Nueva serie **Depósitos en dólares** (sector privado no financiero, millones de USD, saldo a fin de mes), en **USD constantes** (CPI-U de EE.UU., a precios del último mes publicado, como el crédito hipotecario) o **USD corrientes**, anual (saldo de diciembre; el año en curso, el último dato) o mensual.
- Fuentes (`src/api/macro-data.mjs`, job `usdDeposits`, grupo `mortgage`): desde dic-1999, BCRA API de Estadísticas var. 1564 (depósitos totales de efectivo del sector privado no financiero en moneda extranjera, diaria; respaldo var. 108 desde 2003). Agosto 1980 – noviembre 1999: incluida en el código (`USD_DEPOSITS_1980_1999`), a partir de las "Series históricas de estadísticas monetarias" (SSPM/BCRA, Datos Argentina `174.1_DSITOS_USD_0_0_31` ÷ `174.1_T_DE_CATES_0_0_32`, tipo de cambio del mes; en la convertibilidad, 1 a 1). Empalme verificado: 1999-12 43.227 (histórica) vs. 44.315 (BCRA, feb-2000); 2003 coincide con la var. 108.
- Cliente: `usdDepData`, `usdDepSubtitle`, controles `#usdDepControls` (`data-usddep-unit`, `data-usddep-freq`).

## v284 · Depósitos en dólares: total del sistema + nueva serie de depósitos en pesos
- **Depósitos en dólares** pasa a ser el **total de depósitos en moneda extranjera** del sistema bancario (sector privado + sector público), no sólo los del sector privado: BCRA var. 1415 (depósitos totales de efectivo del total de sectores, ME, diaria desde dic-1999; respaldo var. 107 desde 2003). Antes de 2000: `174.1_DSITOS_USD_0_0_21` (depósitos totales en moneda extranjera, en pesos) ÷ `174.1_T_DE_CATES_0_0_32`, desde ago-1980, ahora pedidas en vivo a Datos Argentina (se borró la tabla `USD_DEPOSITS_1980_1999`).
- Nueva serie **Depósitos en pesos** (total de sectores, moneda local): BCRA var. 1370 (respaldo var. 93); antes de 2000, `174.1_DSITOS_S_0_0_19` (desde jun-1940). Vistas: **pesos constantes** (cadena del IPC del sitio, desde 1943) o **en dólares** al tipo de cambio oficial de fin de mes (A3500 desde mar-2002; 1 a 1 en la convertibilidad; antes, el tipo de cambio mensual de la serie histórica); anual (saldo de diciembre) o mensual.
- Empalmes verificados en enero de 2000: USD 46.610 (histórica) vs. 46.660 (BCRA); pesos 35.693 vs. 34.599.
- El job pasa a llamarse `bankDeposits` (antes `usdDeposits`) y devuelve `usd:{monthly,monthlyConst}` y `ars:{monthlyNominal,monthlyReal,monthlyUsd}`.

## v285 · Ícono de leyenda (corrección) y gráfico de confianza del consumidor
- El ícono «i» de las tarjetas de Pulso económico (v282) no funcionaba en el sitio porque el `styles.css` publicado no tenía las reglas `.kpi-ctx-btn` / `.kpi-ctx-tip`: la leyenda se veía siempre y el botón no cambiaba nada. Se vuelve a incluir `styles.css` (con esas reglas) y se sube su versión a `?v=285` para forzar la recarga.
- Confianza del consumidor (UTDT): el gráfico de evolución usa la misma estética que el ICG: línea y área con el color de la fuerza política gobernante, fotos y nombres de cada presidente (lista de riesgo país, desde Menem) y la misma leyenda de colores.

## v286 · Agenda: sin repetidos ni datos ya publicados
- `calendar-data.mjs`: se quitan los repetidos (mismo indicador y período, venga de la tarjeta o del calendario oficial); las fechas oficiales sin tarjeta (REM, mercado de trabajo…) dejan la agenda el mismo día después de las 18 h; se piden 14 eventos para que el sitio pueda descartar algunos y seguir mostrando 10.
- `freshness.mjs`: Balanza de pagos usa la fecha oficial de INDEC (`cal`), así el evento del calendario ya no se suma aparte de la tarjeta; «tercer trimestre 2026» se reconoce como «2026 T3». IGA-OJF: fecha habitual el 27 (no el 22), que es cuando OJF publica.
- `app.js` (`renderAgenda`): la agenda descarta lo que el sitio ya muestra (si la tarjeta del indicador ya tiene ese período o uno posterior) y los repetidos, y se vuelve a dibujar cada vez que se actualizan las tarjetas, sin esperar a la revisión del servidor.

## v287 · Inflación semanal: semanas del mes, promedio móvil e historial completo
- Tarjetas: **semana en curso** (1.ª = días 1–7, 2.ª = 8–14, 3.ª = 15–21, 4.ª = 22 a fin de mes), **promedio móvil de las últimas 4 semanas** (con su equivalente mensual) y **mes en curso**.
- Fila con las 4 semanas del mes en curso (total y alimentos; la semana actual resaltada y marcada «en curso»).
- Variación de una semana = promedio del índice diario de la semana contra el promedio de la semana anterior; la primera semana relevada, punta a punta desde el primer relevamiento. Mes = promedio contra promedio del mes anterior (con 10 días o más de ese mes; si no, punta a punta).
- Gráfico con todo el historial cargado y tres vistas: **Semanas** (barras + promedio móvil de 4 semanas), **Meses** e **Índice diario**; Total o Alimentos. Todo se calcula en el navegador a partir de la serie diaria de `/api/weekly-inflation` (sin cambios en el Worker).

## v288 · ICG de diciembre 2026
- UTDT publicó el ICG de diciembre como «un **descenso** de 4,7%» y el lector sólo reconocía «aumento», «disminución», «caída» o «retroceso»: el informe de diciembre no se leía y el sitio se quedaba con noviembre. Ahora también acepta «descenso», «baja», «suba», «subida», «crecimiento», «mejora» y «variación de -0,1%».
- Respaldo actualizado: octubre 1,95, noviembre 2,04 y diciembre 1,94 (−4,7%), publicado el 28/12/2026.

## v289 · Conversor de monedas sin cotizaciones viejas
- `/api/fx-converter` se guardaba en la caché del edge con «stale-while-revalidate» de hasta 24 h: el primer visitante después de varias horas sin tráfico recibía la copia vieja (p. ej. las cotizaciones de la noche anterior) y recién la siguiente consulta traía la nueva. Ahora `edgeSwr` acepta un `maxStale`: para el conversor, si la copia tiene más de 15 minutos se espera la actualización (hasta 8 s) y sólo si la fuente no responde se muestra la copia vieja.
- Los dólares (BNA, MEP, blue, CCL) se actualizan cada 5 minutos; los tipos de cambio internacionales (EUR, BRL, etc.) vienen de ExchangeRate-API / BCE, que publican una vez por día.

## v290 · Consumo masivo (Scentia): sin «diciembre» fantasma
- Los datos guardados de Scentia tenían un mes **2026-12** (+1,8% i.a.) que no existe: Scentia publicó **noviembre** el 22/12. Como la fusión de snapshots nunca borra claves, ese mes quedó guardado; la tarjeta mostraba «dic 2026», se ordenaba primera, figuraba como «último dato publicado» y entraba en el resumen diario como dato nuevo.
- `live-sources.mjs` (`parseScentiaHeadlines`): un título no puede informar el mes en que se publica (Scentia informa el mes anterior); esos títulos se descartan.
- `macro-data.mjs`: `repairScentia` borra del snapshot los meses posteriores al último dato confirmado (`latest.ym`) o del mes en curso; `recordSeen` borra de `cards:seen` un período que ya no existe, así no cuenta como dato nuevo en el orden del tablero ni en el resumen diario.
