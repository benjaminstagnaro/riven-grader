# Riven Grader

[![Pruebas](https://github.com/benjaminstagnaro/riven-grader/actions/workflows/tests.yml/badge.svg)](https://github.com/benjaminstagnaro/riven-grader/actions/workflows/tests.yml)

Calificador de stats de rivens de **Warframe**. Subes una captura de tu riven (o escribes sus números) y te dice qué tan bueno salió cada roll, de **F** a **S+**, comparado con el rango real de ese stat en ese formato. Además tiene un **modo en vivo** que lee la pantalla del juego mientras rolleas y una sección de **empalmes**.

**[Abrir el calificador](https://benjaminstagnaro.github.io/riven-grader/)**

![Riven Grader calificando un riven](assets/preview.png)

## Qué hace

### Calificar
- **Lee capturas**: subes, arrastras o pegas (Ctrl+V) la imagen de la carta del riven y detecta el arma, el nombre clave, los stats con sus valores y el rango. Reconoce el juego en español y en inglés.
- **Varias capturas a la vez**: si subes o pegas varias, las lee una por una y guarda todas.
- **Corrige lecturas imposibles**: si un número leído no puede existir en ese riven (por ejemplo `-112.2%` leído como `12.2%`, o un 8 leído como 3), prueba las confusiones típicas del lector y usa la única lectura que calza con los rangos reales. Te avisa qué corrigió para que lo revises; si hay más de una opción posible, no adivina y marca el stat con «?».
- Detecta solo el formato del riven (2P0N, 2P1N, 3P0N, 3P1N) según cuántos positivos y negativos tenga.
- Califica cada stat según cuánto se aleja del promedio de su formato (de −10% a +10%), con su rango mínimo, promedio y máximo.
- Incluye los stats que solo salen por **empalme** (Weak Point Damage, Status Damage, elementos combinados, Slam Attack Damage, etc.).
- Entiende cómo muestra el juego algunos números: facción como `x1.54`, Recoil positivo como `-93.3%`, Punch Through en metros.
- Para el negativo te dice si te pega suave o pesado (un negativo bajo es lo que te conviene) y no lo festeja aunque haya rodado alto.
- Si sacas un S o un S+ en un positivo, se nota: brillo dorado, chispas y sonido (se puede apagar).
- **Guarda tus rivens** en el navegador con su nombre clave (por ejemplo *Torid Crita-caritis*), con un respaldo en texto para pasarlos a otro navegador.

### Modo en vivo

![Modo en vivo comparando el riven actual con el roll nuevo](assets/preview-live.png)

1. Abre la página en Chrome o Edge (idealmente en una segunda pantalla) y aprieta «Iniciar modo en vivo».
2. Comparte la pantalla donde está Warframe. Conviene el modo pantalla completa sin bordes.
3. Marca los stats que buscas. La página suena **solo** cuando uno de ellos sale nuevo con nota S o S+: los stats bloqueados no avisan, porque conservan el mismo valor en cada roll.
4. Rollea normal. Cada vez que aparece la pantalla de elección, la página muestra el riven actual y el roll nuevo lado a lado, ya calificados, con qué cambió y un veredicto solo cuando uno es igual o mejor en todo.

La página detecta sola qué pantalla está viendo: ignora los avisos («¿Variar el agrietado?», «Elige un rasgo para bloquear»), el inventario y el menú de empalmes, y cambiar la selección entre las dos cartas no cuenta como roll nuevo. Solo vuelve a leer cuando cambia el texto de la carta: los destellos, chispas y rayos animados del juego no cuentan, así que la página se queda quieta mientras no hagas nada. Si una lectura sale dudosa, la repite en silencio y corrige el mismo roll en vez de agregar otro al historial; un stat corregido lleva la etiqueta «corregido». Solo mira la pantalla con la función normal del navegador para compartirla (igual que transmitir en Discord): no toca el juego, sus archivos ni su memoria, y la imagen no sale de tu PC. También se puede probar sin compartir pantalla, subiendo capturas de pantalla completa.

### Empalmes
- Tabla con todas las combinaciones del juego (Viral = Toxin + Cold, Weak Point Damage = Damage + Zoom o Multishot, etc.).
- Para el riven calificado (o el del modo en vivo), muestra qué empalmes puede hacer y el valor aproximado del stat que saldría: el stat empalmado conserva el mejor de los dos rolls.

### Nombres de stats en inglés o español
Un selector arriba a la derecha cambia todos los nombres de stats entre inglés y español.

## Cómo se calcula

Según la wiki de Warframe, cada stat sale de:

```
valor = base × disposición × formato × (rango + 1) / 9 × calidad
```

| Formato | Positivos | Negativo |
|---|---|---|
| 2P0N | ×0.99 | — |
| 2P1N | ×1.2375 | ×0.495 |
| 3P0N | ×0.75 | — |
| 3P1N | ×0.9375 | ×0.75 |

- **base**: el valor de rango 8 de ese stat para ese tipo de arma (rifle, shotgun, pistola, melee, archgun, kitgun, zaw). Impact, Puncture y Slash usan 180% en todos los tipos de arma, como la tabla actual de la wiki (se comprobó con un riven real de Furis: +203.5% de perforación en 3P1N).
- **disposición**: desde octubre de 2026 todas las armas usan 1.2.
- **calidad**: va de 0.9 a 1.1. Esa es la parte "suerte" del roll, y es lo que se califica.

### Escala de notas

| Nota | Desviación del promedio |
|---|---|
| S+ | +9.5% a +10% |
| S | +7% a +9.5% |
| A | +4% a +7% |
| B+ | +1.5% a +4% |
| B | −1.5% a +1.5% |
| B− | −4% a −1.5% |
| C | −9.5% a −4% |
| F | −10% a −9.5% |

Cada nota se calcula con la fórmula de arriba y se comprueba con rolls reales en `tests/`.

### Nombre clave

Cada stat tiene un prefijo y un sufijo (Critical Chance: *crita* / *cron*, Multishot: *sati* / *can*…). Los positivos se ordenan por su roll: el más alto da el prefijo, el segundo el núcleo (también su prefijo) y el más bajo el sufijo. Los negativos no cuentan.

- 3 positivos: `Prefijo-núcleo+sufijo` → Multishot, Critical Chance, Damage = *Sati-critaata*
- 2 positivos: `Núcleo+sufijo` → Critical Chance, Critical Damage = *Critatis*

Está comprobado con rivens reales en `tests/names.test.js`.

## Estructura

```
index.html            página
css/                  estilos y fuentes
js/data.js            valores base, nombres en inglés/español y sílabas de cada stat (generado)
js/weapons.js         arma -> tipo de riven (generado)
js/grader.js          cálculo de notas y rango, sin DOM
js/names.js           nombre clave del riven
js/ocr.js             lectura de capturas (Tesseract) y del texto que devuelve
js/live.js            modo en vivo: zonas de la pantalla, tipo de pantalla, comparación y avisos, sin DOM
js/splice.js          combinaciones de empalme y valor del stat empalmado, sin DOM
js/storage.js         rivens guardados (localStorage)
js/ui-common.js       piezas de interfaz compartidas, pestañas e idioma de los stats
js/app.js             pestaña Calificar
js/live-ui.js         pestaña Modo en vivo
js/splice-ui.js       pestaña Empalmes
vendor/tesseract/     Tesseract.js con los idiomas inglés y español, incluido para no depender de otros servidores
scripts/build_data.py genera js/data.js y js/weapons.js desde el export público del juego
tests/                pruebas con Node, con capturas reales en tests/fixtures
                      (tests/fixtures/live: pantallas completas del juego para el modo en vivo)
```

## Desarrollo

No necesita instalar nada: abre `index.html` en el navegador.

Pruebas (Node 18 o superior):

```bash
npm test
```

Para actualizar los datos cuando cambie el juego, descarga `ExportUpgrades.json`, `ExportWeapons.json`, `dict.en.json` y `dict.es.json` de [warframe-public-export-plus](https://github.com/calamity-inc/warframe-public-export-plus) en una carpeta `export/` y ejecuta:

```bash
npm run data
```

## Créditos

- Datos: export público de Warframe vía [calamity-inc/warframe-public-export-plus](https://github.com/calamity-inc/warframe-public-export-plus), revisados contra la [wiki de Warframe](https://wiki.warframe.com/w/Riven_Mods).
- Lectura de capturas: [Tesseract.js](https://github.com/naptha/tesseract.js) (Apache 2.0).
- Fuentes: Cinzel y Rajdhani (SIL Open Font License).

Proyecto de fans. Warframe es una marca de Digital Extremes; este proyecto no tiene relación con ellos.

Hecho por Benjamín Stagnaro.
