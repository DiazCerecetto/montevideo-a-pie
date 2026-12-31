# Montevideo a pie

Un juego para caminar por Parque Rodó, Palermo y Cordón, tomarse un ómnibus y entrar a seis facultades. Se juega en el navegador, sin instalar nada:

**https://diazcerecetto.github.io/montevideo-a-pie/**

![Portada del juego](portada.jpg)

Se juega en una computadora con teclado y mouse. También abre en teléfonos, con una versión más liviana y controles táctiles, pero eso está en prueba. Está probado en Edge y, en Android, en Chrome. La primera vez baja unos 290 MB, o 200 MB en un teléfono, y después queda guardado en el navegador.

## Controles

| Tecla | Acción |
|---|---|
| WASD | caminar |
| Mouse | mirar |
| Shift | correr |
| E | interactuar |
| M | mapa |
| Esc | pausa |

## Qué hay acá

Este repositorio tiene solamente la página ya armada. El juego está hecho con Godot 4.7.2 y se exporta desde otro proyecto.

- `index.html`, `estilo.css` y `pagina.js`: la entrada y la descarga del juego.
- `motor.*`: Godot compilado para el navegador.
- `datos/`: la ciudad y las facultades, cortadas en partes. Cada facultad se baja recién al entrar. Ingeniería viene con la ciudad.

Para probarlo en tu computadora:

```
python -m http.server 8320
```

y abrir http://127.0.0.1:8320.

## Créditos

El mapa usa datos de OpenStreetMap y de la Intendencia de Montevideo. Las fuentes y licencias están en [CREDITOS.md](CREDITOS.md).
