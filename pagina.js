// Baja el juego por partes, lo arma en memoria y lo arranca. Las partes quedan guardadas en el
// navegador, así que la segunda vez no se bajan de nuevo.
'use strict';

const $ = (id) => document.getElementById(id);
const A_LA_VEZ = 4;
const MB = 1e6;
let lista;
let motor;

// Sin mouse se juega con los dedos y se baja la versión liviana. Lo lee también scripts/tactil.gd.
// Con #dedos en la dirección se la puede probar en una computadora.
window.conDedos = matchMedia('(hover: none) and (pointer: coarse)').matches || location.hash === '#dedos';
// Las texturas livianas vienen en ETC2, que las placas de computadora casi nunca leen.
const livianos = window.conDedos
	&& !!document.createElement('canvas').getContext('webgl2')?.getExtension('WEBGL_compressed_texture_etc');

// Los shaders de Godot traen siempre el cálculo de las luces de área, que el juego no usa. Es la parte más
// lenta de compilar: sin ella cada uno tarda la sexta parte y los interiores abren mucho antes.
(function sinLucesDeArea() {
	const gl = WebGL2RenderingContext.prototype;
	const { shaderSource } = gl;
	gl.shaderSource = function (shader, codigo) {
		if (!codigo.includes('#define DISABLE_LIGHT_AREA')) {
			codigo = codigo.replace(/^(#version[^\n]*\n)/, '$1#define DISABLE_LIGHT_AREA\n');
		}
		shaderSource.call(this, shader, codigo);
	};
}());

// Godot le pregunta a WebGL en cada cuadro si está activo el recorte y si el destino del dibujo está
// completo. Para contestar, el navegador espera a que la placa termine todo lo pendiente. Con las
// respuestas anotadas acá el juego va a más del doble de velocidad.
(function anotarRespuestas() {
	const gl = WebGL2RenderingContext.prototype;
	const { enable, disable, getParameter, bindFramebuffer, checkFramebufferStatus } = gl;
	const conRecorte = new WeakSet();
	const completos = new WeakSet();
	const destino = new WeakMap();
	gl.enable = function (que) {
		if (que === gl.SCISSOR_TEST) conRecorte.add(this);
		enable.call(this, que);
	};
	gl.disable = function (que) {
		if (que === gl.SCISSOR_TEST) conRecorte.delete(this);
		disable.call(this, que);
	};
	gl.getParameter = function (que) {
		return que === gl.SCISSOR_TEST ? conRecorte.has(this) : getParameter.call(this, que);
	};
	gl.bindFramebuffer = function (cual, marco) {
		if (cual !== gl.READ_FRAMEBUFFER) destino.set(this, marco);
		bindFramebuffer.call(this, cual, marco);
	};
	gl.checkFramebufferStatus = function (cual) {
		const marco = cual === gl.READ_FRAMEBUFFER ? null : destino.get(this);
		if (marco && completos.has(marco)) return gl.FRAMEBUFFER_COMPLETE;
		const estado = checkFramebufferStatus.call(this, cual);
		if (marco && estado === gl.FRAMEBUFFER_COMPLETE) completos.add(marco);
		return estado;
	};
	for (const nombre of ['framebufferTexture2D', 'framebufferTextureLayer', 'framebufferRenderbuffer']) {
		const original = gl[nombre];
		gl[nombre] = function (cual, ...resto) {
			const marco = destino.get(this);
			if (marco) completos.delete(marco);
			original.call(this, cual, ...resto);
		};
	}
}());

const cajon = () => caches.open('montevideo-a-pie').catch(() => null);

async function bajarTrozo({ archivo, baja }, sumar) {
	const guardados = await cajon();
	const antes = await guardados?.match(archivo);
	if (antes) {
		sumar(baja);
		return antes.blob();
	}
	const respuesta = await fetch(archivo);
	if (!respuesta.ok) throw new Error(`${archivo}: ${respuesta.status}`);
	const partes = [];
	let leido = 0;
	try {
		const lector = respuesta.body.getReader();
		for (;;) {
			const { done, value } = await lector.read();
			if (done) break;
			partes.push(value);
			leido += value.length;
			sumar(value.length);
		}
		if (leido !== baja) throw new Error(`${archivo}: llegó incompleto`);
	} catch (error) {
		sumar(-leido);
		throw error;
	}
	const blob = new Blob(partes);
	// Si no hay lugar para guardarlo se juega igual.
	await guardados?.put(archivo, new Response(blob)).catch(() => {});
	return blob;
}

const peso = (paquete) => paquete.trozos.reduce((suma, t) => suma + t.baja, 0);

async function bajarPaquete({ tamano, trozo, trozos }, alAvanzar) {
	const datos = new Uint8Array(tamano);
	const total = peso({ trozos });
	let bajado = 0;
	const sumar = (n) => { bajado += n; alAvanzar(bajado, total); };
	const cola = trozos.map((t, i) => [t, i * trozo]);
	const trabajar = async () => {
		while (cola.length) {
			const [t, desde] = cola.shift();
			let blob;
			for (let intento = 1; !blob; intento++) {
				try {
					blob = await bajarTrozo(t, sumar);
				} catch (error) {
					if (intento === 3) throw error;
					await new Promise((listo) => setTimeout(listo, 1500 * intento));
				}
			}
			const lector = blob.stream().pipeThrough(new DecompressionStream('gzip')).getReader();
			let lugar = desde;
			for (;;) {
				const { done, value } = await lector.read();
				if (done) break;
				datos.set(value, lugar);
				lugar += value.length;
			}
		}
	};
	await Promise.all(Array.from({ length: A_LA_VEZ }, trabajar));
	return datos;
}

// Lo usa scripts/navegador.gd: pregunta en cada cuadro hasta que el interior está en el disco virtual.
window.interiores = {
	enCamino: {},
	traer(id) {
		const paquete = id !== 'ciudad' && lista.paquetes[id];
		if (!paquete) return 2;
		const viaje = this.enCamino[id];
		if (!viaje) {
			const nuevo = this.enCamino[id] = { avance: 0 };
			// En un teléfono, además, las texturas que ahí son distintas.
			const partes = [[paquete, id]];
			if (livianos && lista.movil[id]) partes.push([lista.movil[id], `${id}-movil`]);
			const hecho = partes.map(() => 0);
			const total = partes.reduce((suma, [p]) => suma + peso(p), 0);
			(async () => {
				for (const [i, [parte, nombre]] of partes.entries()) {
					const datos = await bajarPaquete(parte, (bajado) => {
						hecho[i] = bajado;
						nuevo.avance = 0.99 * hecho.reduce((a, b) => a + b) / total;
					});
					motor.copyToFS(`/interiores/${nombre}.pck`, datos);
				}
				nuevo.avance = 1;
			})().catch((error) => {
				console.error(error);
				nuevo.avance = -1;
			});
			return 0;
		}
		if (viaje.avance < 0) delete this.enCamino[id];
		return viaje.avance;
	},
};

function avisar(texto) {
	$('aviso').textContent = texto;
	$('aviso').hidden = false;
}

async function borrarViejos() {
	const vigentes = new Set([...Object.values(lista.paquetes), ...Object.values(lista.movil)].flatMap((p) => p.trozos.map((t) => new URL(t.archivo, location).href)));
	const guardados = await cajon();
	for (const pedido of await guardados?.keys() ?? []) {
		if (!vigentes.has(pedido.url)) await guardados.delete(pedido);
	}
}

// En un teléfono se juega acostado y a pantalla completa. Tiene que pedirse en el momento del toque, y el
// iPhone no lo permite: ahí queda el cartel que pide girarlo.
async function acostar() {
	try {
		await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
		await screen.orientation.lock('landscape');
	} catch (error) {
		console.info(error);
	}
}

async function jugar() {
	if (window.conDedos) acostar();
	$('jugar').hidden = true;
	$('aviso').hidden = true;
	$('carga').hidden = false;
	const { ciudad } = livianos ? lista.movil : lista.paquetes;
	const total = lista.motor + peso(ciudad);
	const hecho = { motor: 0, ciudad: 0 };
	const mostrar = () => {
		const suma = Math.min(hecho.motor + hecho.ciudad, total);
		$('barra').value = suma / total;
		$('estado').textContent = suma < total ? `${Math.round(suma / MB)}/${Math.round(total / MB)} MB` : 'Armando la ciudad…';
	};
	mostrar();
	motor = new Engine({
		canvas: $('juego'),
		canvasResizePolicy: 2,
		executable: 'motor',
		focusCanvas: true,
		fileSizes: { 'motor.wasm': lista.motor },
		onProgress: (actual) => { hecho.motor = actual; mostrar(); },
	});
	try {
		const [datos] = await Promise.all([
			bajarPaquete(ciudad, (bajado) => { hecho.ciudad = bajado; mostrar(); }),
			motor.init('motor'),
		]);
		$('barra').removeAttribute('value');
		$('estado').textContent = 'Armando la ciudad…';
		// Deja dibujar el cartel antes de que el juego ocupe la página.
		await new Promise((listo) => setTimeout(listo, 60));
		await motor.preloadFile(datos.buffer, 'ciudad.pck');
		await motor.start({ args: ['--main-pack', 'ciudad.pck'] });
		$('entrada').remove();
		if (window.conDedos) $('girar').hidden = false;
		$('juego').focus();
		borrarViejos();
	} catch (error) {
		console.error(error);
		$('carga').hidden = true;
		$('jugar').hidden = false;
		$('jugar').textContent = 'Probar de nuevo';
		avisar('No se pudo cargar el juego. Fijate en la conexión y probá otra vez.');
	}
}

(async function preparar() {
	const falta = Engine.getMissingFeatures({ threads: false });
	if (falta.length || !window.DecompressionStream) {
		$('jugar').disabled = true;
		avisar('Este navegador no puede correr el juego. Probá con una versión nueva de Chrome, Edge, Firefox o Safari.');
		return;
	}
	try {
		lista = await (await fetch('datos/lista.json', { cache: 'no-cache' })).json();
	} catch (error) {
		console.error(error);
		avisar('No se pudo leer la lista de archivos. Recargá la página.');
		return;
	}
	$('jugar').addEventListener('click', jugar);
}());
