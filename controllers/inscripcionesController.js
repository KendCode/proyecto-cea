
import {
    obtenerDatosInscripcion,
    verificarAccesoInscripcion,
    buscarEstudiantePorCI,
    registrarInscripcion
} from "../services/inscripcionesService.js";

// --------------------------------------------------
// ELEMENTOS HTML
// --------------------------------------------------

const formulario = document.getElementById("formInscripcion");

const campoCI = document.getElementById("ci");
const campoNombre = document.getElementById("nombre");
const campoPaterno = document.getElementById("ap_paterno");
const campoMaterno = document.getElementById("ap_materno");
const campoSexo = document.getElementById("sexo");
const campoFechaNac = document.getElementById("fecha_nac");
const campoCelular = document.getElementById("nro_celular");

const selectCarrera = document.getElementById("carrera");
const selectNivel = document.getElementById("nivel");
const selectPeriodo = document.getElementById("periodo");

const btnBuscar = document.getElementById("btnBuscarEstudiante");
const mensaje = document.getElementById("mensajeInscripcion");

let datosIniciales = null;
let estudianteEncontrado = false;

// --------------------------------------------------
// MENSAJES
// --------------------------------------------------

function mostrarMensaje(texto, tipo = "info") {
    if (!mensaje) return;

    mensaje.textContent = texto;
    mensaje.className = `mensaje mensaje-${tipo}`;
}

// --------------------------------------------------
// CARGAR OPCIONES
// --------------------------------------------------

function cargarOpciones(select, elementos, textoInicial) {
    if (!select) return;

    select.innerHTML = "";

    const opcionInicial = document.createElement("option");
    opcionInicial.value = "";
    opcionInicial.textContent = textoInicial;

    select.appendChild(opcionInicial);

    elementos.forEach(item => {
        const opcion = document.createElement("option");

        opcion.value = item.id;
        opcion.textContent =
            item.nombre ||
            item.descripcion ||
            item.codigo ||
            item.id;

        select.appendChild(opcion);
    });
}

// --------------------------------------------------
// CARGAR DATOS INICIALES
// --------------------------------------------------

async function cargarFormulario() {
    try {
        datosIniciales = await obtenerDatosInscripcion();

        const { usuario, periodos, carreras, niveles, asignaciones } =
            datosIniciales;

        // Carreras: administrador ve todas.
        // Docente ve únicamente sus carreras asignadas.
        let carrerasDisponibles = carreras;

        if (usuario.rol === "docente") {
            const idsCarreras = [
                ...new Set(asignaciones.map(a => a.carreraId))
            ];

            carrerasDisponibles = carreras.filter(
                c => idsCarreras.includes(c.id)
            );
        }

        cargarOpciones(
            selectCarrera,
            carrerasDisponibles,
            "Seleccione una carrera"
        );

        // Los niveles no se limitan a las asignaciones docentes.
        cargarOpciones(
            selectNivel,
            niveles,
            "Seleccione un nivel"
        );

        cargarOpciones(
            selectPeriodo,
            periodos,
            "Seleccione un periodo"
        );

        if (periodos.length === 0) {
            mostrarMensaje(
                "No existen periodos académicos abiertos.",
                "error"
            );
            return;
        }

        mostrarMensaje(
            `Sesión activa: ${usuario.nombre || usuario.usuario}.`,
            "success"
        );

        await verificarPeriodoSeleccionado();

    } catch (error) {
        console.error(error);
        mostrarMensaje(error.message, "error");
    }
}

// --------------------------------------------------
// VERIFICAR PERIODO
// --------------------------------------------------

async function verificarPeriodoSeleccionado() {
    if (!selectPeriodo?.value) return;

    try {
        await verificarAccesoInscripcion(selectPeriodo.value);

        mostrarMensaje(
            "Tienes autorización para realizar inscripciones.",
            "success"
        );

    } catch (error) {
        mostrarMensaje(error.message, "error");
    }
}

// --------------------------------------------------
// BUSCAR ESTUDIANTE
// --------------------------------------------------

async function buscarEstudiante() {
    const ci = campoCI.value.trim();

    if (!ci) {
        mostrarMensaje(
            "Introduce el número de cédula de identidad.",
            "error"
        );
        return;
    }

    try {
        mostrarMensaje("Buscando estudiante...");

        const resultado = await buscarEstudiantePorCI(ci);

        if (!resultado) {
            estudianteEncontrado = false;

            campoNombre.value = "";
            campoPaterno.value = "";
            campoMaterno.value = "";
            campoSexo.value = "";
            campoFechaNac.value = "";
            campoCelular.value = "";

            mostrarMensaje(
                "Estudiante no registrado. Completa sus datos para crear su cuenta.",
                "info"
            );

            return;
        }

        estudianteEncontrado = true;

        const usuario = resultado.usuario;

        campoNombre.value = usuario.nombre || "";
        campoPaterno.value = usuario.ap_paterno || "";
        campoMaterno.value = usuario.ap_materno || "";
        campoSexo.value = usuario.sexo || "";
        campoFechaNac.value = usuario.fecha_nac || "";
        campoCelular.value = usuario.nro_celular || "";

        mostrarMensaje(
            "Estudiante encontrado. Se reutilizará su cuenta y registro.",
            "success"
        );

    } catch (error) {
        console.error(error);
        mostrarMensaje(error.message, "error");
    }
}

// --------------------------------------------------
// LIMPIAR FORMULARIO
// --------------------------------------------------

function limpiarFormulario() {
    formulario?.reset();
    estudianteEncontrado = false;
}

// --------------------------------------------------
// GUARDAR INSCRIPCIÓN
// --------------------------------------------------

async function guardarInscripcion(event) {
    event.preventDefault();

    try {
        const datos = {
            ci: campoCI.value.trim(),
            nombre: campoNombre.value.trim(),
            ap_paterno: campoPaterno.value.trim(),
            ap_materno: campoMaterno.value.trim(),
            sexo: campoSexo.value,
            fecha_nac: campoFechaNac.value,
            nro_celular: campoCelular.value.trim(),

            carreraId: selectCarrera.value,
            nivelId: selectNivel.value,
            periodoId: selectPeriodo.value
        };

        if (
            !datos.ci ||
            !datos.carreraId ||
            !datos.nivelId ||
            !datos.periodoId
        ) {
            mostrarMensaje(
                "Completa los campos obligatorios.",
                "error"
            );
            return;
        }

        if (!estudianteEncontrado) {
            if (!datos.nombre || !datos.ap_paterno) {
                mostrarMensaje(
                    "Completa los nombres y el apellido paterno del estudiante.",
                    "error"
                );
                return;
            }
        }

        const botonGuardar = formulario.querySelector(
            '[type="submit"]'
        );

        if (botonGuardar) {
            botonGuardar.disabled = true;
            botonGuardar.textContent = "Registrando...";
        }

        const resultado = await registrarInscripcion(datos);

        mostrarMensaje(
            resultado.estudianteNuevo
                ? "Estudiante creado e inscrito correctamente."
                : "Estudiante existente inscrito correctamente.",
            "success"
        );

        console.log("Resultado de inscripción:", resultado);

        limpiarFormulario();

        await verificarPeriodoSeleccionado();

    } catch (error) {
        console.error(error);
        mostrarMensaje(error.message, "error");

    } finally {
        const botonGuardar = formulario?.querySelector(
            '[type="submit"]'
        );

        if (botonGuardar) {
            botonGuardar.disabled = false;
            botonGuardar.textContent = "Registrar inscripción";
        }
    }
}

// --------------------------------------------------
// EVENTOS
// --------------------------------------------------

if (formulario) {
    formulario.addEventListener("submit", guardarInscripcion);
}

if (btnBuscar) {
    btnBuscar.addEventListener("click", buscarEstudiante);
}

if (selectPeriodo) {
    selectPeriodo.addEventListener(
        "change",
        verificarPeriodoSeleccionado
    );
}

// --------------------------------------------------
// INICIALIZAR
// --------------------------------------------------

cargarFormulario();
