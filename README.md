# Riven Grader

[![Pruebas](https://github.com/benjaminstagnaro/riven-grader/actions/workflows/tests.yml/badge.svg)](https://github.com/benjaminstagnaro/riven-grader/actions/workflows/tests.yml)

Calificador de stats de rivens de **Warframe**. Subes una captura de tu riven (o escribes sus números) y te dice qué tan bueno salió cada roll, de **F** a **S+**, comparado con el rango real de ese stat en ese formato.

**[Abrir el calificador](https://benjaminstagnaro.github.io/riven-grader/)**

![Riven Grader calificando un god roll](assets/preview.png)

## Qué hace

- **Lee capturas**: subes, arrastras o pegas (Ctrl+V) la imagen de la carta del riven y detecta el arma, el nombre clave, los stats con sus valores y el rango. Reconoce el juego en español y en inglés. Todo pasa en tu navegador con [Tesseract.js](https://github.com/naptha/tesseract.js); la imagen no se sube a ningún servidor.
- **Varias capturas a la vez**: si subes o pegas varias, las lee una por una y guarda todas.
- **Guarda tus rivens** en el navegador con su nombre clave (por ejemplo *Torid Crita-caritis*) para volver a abrirlos cuando quieras, con un respaldo en texto para pasarlos a otro navegador.
- **Calcula el nombre clave** con la regla del juego si lo cargas a mano, y muestra los otros nombres posibles para buscarlo en warframe.market.
- Detecta solo el formato del riven (2P0N, 2P1N, 3P0N, 3P1N) según cuántos positivos y negativos marques.
- Califica cada stat según cuánto se aleja del promedio de su formato (de −10% a +10%), con su rango mínimo, promedio y máximo.
- Incluye los stats que solo salen por **empalme** (Weak Point Damage, Status Damage, elementos combinados, Slam Attack Damage, etc.).
- Entiende cómo muestra el juego algunos números: facción como `x1.54`, Recoil positivo como `-93.3%`, Punch Through en metros.
- Para el negativo te dice si te pega suave o pesado (un negativo bajo es lo que te conviene).
- Avisa si un número es imposible para esa arma y formato, para que revises lo que escribiste.
- Copia un enlace con tu riven para compartirlo en Discord.
- Si sacas un S o un S+, se nota: brillo dorado, chispas y sonido (se puede apagar).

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

- **base**: el valor de rango 8 de ese stat para ese tipo de arma (rifle, shotgun, pistola, melee, archgun, kitgun, zaw).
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

El cálculo de la desviación da exactamente lo mismo que el bot **Cat** de Discord (comprobado con rolls reales en `tests/grader.test.js`). La escala de letras es propia: Cat usa 11 notas en tramos de 2% (S, A+, A, A−, B+, B, B−, C+, C, C−, F) y su S empieza en +9.5%, igual que nuestro S+.

| Nota aquí | Equivale en Cat |
|---|---|
| S+ | S |
| S | A+ (o A bajo +7.5%) |
| A | A o A− |
| B+ | B+ o A− |
| B | B |
| B− | B− o C+ |
| C | C+, C o C− |
| F | F |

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
js/storage.js         rivens guardados (localStorage)
js/app.js             interfaz
vendor/tesseract/     Tesseract.js con los idiomas inglés y español, incluido para no depender de otros servidores
scripts/build_data.py genera js/data.js y js/weapons.js desde el export público del juego
tests/                pruebas con Node, con capturas reales en tests/fixtures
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
