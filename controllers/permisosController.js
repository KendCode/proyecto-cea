import { auth } from "../firebase/auth.js";

import {
    crearPermisoInscripcion,
    obtenerPermisosInscripcion,
    revocarPermisoInscripcion
} from "../services/permisosService.js";

import { obtenerUsuarios } from "../services/usuariosService.js";
import { obtenerPeriodoAcademicoAbierto } from "../services/periodoService.js";

let usuariosDocentes = [];
let permisos = [];
let periodoAbierto = null;

const $ = id => document.getElementById(id);

function mostrarMensaje(mensaje, icono = "success", titulo = "") {
    if (window.Swal) {
        return Swal.fire({
            icon: icono,
            title: titulo || (icono === "success" ? "Operación completada" : "Atención"),
            text: mensaje,
            confirmButtonText: "Aceptar"
        });
    }
    window.alert(mensaje);
}

function fechaInput(fecha) {
    if (!fecha) return "";
    const d = fecha instanceof Date ? fecha : fecha.toDate?.();
    if (!d) return "";
    const anio = d.getFullYear();
    const mes = String(d.getMonth() + 1).padStart(2, "0");
    const dia = String(d.getDate()).padStart(2, "0");
    return `${anio}-${mes}-${dia}`;
}

function fechaTexto(timestamp) {
    const fecha = timestamp?.toDate?.();
    return fecha
        ? fecha.toLocaleDateString("es-BO", { day: "2-digit", month: "2-digit", year: "numeric" })
        : "—";
}

function estadoPermiso(permiso) {
    if (permiso.estado === "REVOCADO" || permiso.puedeInscribir === false) {
        return { texto: "Revocado", clase: "danger" };
    }

    const ahora = new Date();
    const inicio = permiso.fechaInicio?.toDate?.();
    const fin = permiso.fechaFin?.toDate?.();

    if (!inicio || !fin || fin < ahora) {
        return { texto: "Vencido", clase: "secondary" };
    }
    if (inicio > ahora) {
        return { texto: "Programado", clase: "warning" };
    }
    return { texto: "Vigente", clase: "success" };
}

function nombreCompleto(usuario) {
    return [
        usuario.nombre,
        usuario.ap_paterno,
        usuario.ap_materno
    ].filter(Boolean).join(" ");
}

async function cargarDatos() {
    const [usuarios, listaPermisos, periodo] = await Promise.all([
        obtenerUsuarios(),
        obtenerPermisosInscripcion(),
        obtenerPeriodoAcademicoAbierto()
    ]);

    usuariosDocentes = usuarios.filter(u =>
        u.rol === "docente" && u.estado !== false
    );
    permisos = listaPermisos;
    periodoAbierto = periodo;

    renderSelectDocentes();
    renderResumen();
    renderTabla();
}

function renderSelectDocentes() {
    const select = $("selectDocente");
    if (!select) return;

    select.innerHTML = '<option value="">Selecciona un docente</option>' +
        usuariosDocentes.map(u =>
            `<option value="${u.id}">${nombreCompleto(u)} — CI: ${u.ci || "s/d"}</option>`
        ).join("");
}

function renderResumen() {
    const conteo = {
        total: permisos.length,
        vigentes: 0,
        vencidos: 0,
        revocados: 0
    };

    permisos.forEach(p => {
        const estado = estadoPermiso(p).texto;
        if (estado === "Vigente" || estado === "Programado") conteo.vigentes++;
        else if (estado === "Vencido") conteo.vencidos++;
        else conteo.revocados++;
    });

    if ($("statPermisosTotal")) $("statPermisosTotal").textContent = conteo.total;
    if ($("statPermisosVigentes")) $("statPermisosVigentes").textContent = conteo.vigentes;
    if ($("statPermisosVencidos")) $("statPermisosVencidos").textContent = conteo.vencidos;
    if ($("statPermisosRevocados")) $("statPermisosRevocados").textContent = conteo.revocados;

    if ($("periodoActual")) {
        $("periodoActual").textContent = periodoAbierto?.codigo || "Sin periodo";
    }
}

function renderTabla() {
    const tbody = $("tablaPermisos");
    if (!tbody) return;

    const filtro = ($("buscarPermiso")?.value || "").toLowerCase().trim();

    const filas = permisos.filter(p => {
        const usuario = usuariosDocentes.find(u => u.id === p.usuarioUid);
        const nombre = nombreCompleto(usuario || {}).toLowerCase();
        const estado = estadoPermiso(p).texto.toLowerCase();
        return !filtro || nombre.includes(filtro) || estado.includes(filtro);
    });

    if (!filas.length) {
        tbody.innerHTML = `
            <tr>
                <td colspan="6" class="text-center py-4 text-muted">
                    <i class="bi bi-inbox fs-3 d-block mb-2"></i>
                    No hay autorizaciones para mostrar.
                </td>
            </tr>`;
        return;
    }

    tbody.innerHTML = filas.map(p => {
        const usuario = usuariosDocentes.find(u => u.id === p.usuarioUid) || {};
        const estado = estadoPermiso(p);
        const puedeRevocar = p.estado === "ACTIVO" && p.puedeInscribir === true;

        return `
            <tr>
                <td>
                    <div class="fw-semibold">${nombreCompleto(usuario) || "Docente no disponible"}</div>
                    <small class="text-muted">CI: ${usuario.ci || "—"}</small>
                </td>
                <td>${p.periodoRef?.id || "—"}</td>
                <td>${fechaTexto(p.fechaInicio)}</td>
                <td>${fechaTexto(p.fechaFin)}</td>
                <td><span class="badge text-bg-${estado.clase}">${estado.texto}</span></td>
                <td class="text-end">
                    ${puedeRevocar ? `
                        <button class="btn btn-sm btn-outline-danger"
                            type="button" onclick="revocarPermiso('${p.id}')"
                            title="Revocar autorización">
                            <i class="bi bi-x-circle"></i> Revocar
                        </button>` : '<span class="text-muted">Sin acciones</span>'}
                </td>
            </tr>`;
    }).join("");
}

async function guardarPermiso() {
    const usuarioUid = $("selectDocente")?.value;
    const fechaInicio = $("fechaInicio")?.value;
    const fechaFin = $("fechaFin")?.value;
    const motivo = $("motivoPermiso")?.value || "";

    if (!usuarioUid || !fechaInicio || !fechaFin) {
        await mostrarMensaje("Selecciona un docente e indica las fechas de vigencia.", "warning", "Datos incompletos");
        return;
    }

    const boton = $("btnGuardarPermiso");
    const textoOriginal = boton?.innerHTML;

    try {
        if (boton) {
            boton.disabled = true;
            boton.innerHTML = '<span class="spinner-border spinner-border-sm me-2"></span>Guardando...';
        }

        const administradorUid = auth.currentUser?.uid ||
            JSON.parse(localStorage.getItem("usuario") || "{}").uid;

        if (!administradorUid) {
            throw new Error("No se pudo identificar la sesión del administrador.");
        }

        await crearPermisoInscripcion({
            usuarioUid,
            periodoId: periodoAbierto.id,
            autorizadoPorUid: administradorUid,
            fechaInicio,
            fechaFin,
            motivo
        });

        await mostrarMensaje(
            "La autorización fue concedida. El docente podrá registrar varios estudiantes mientras esté vigente.",
            "success",
            "Autorización concedida"
        );

        $("formPermiso")?.reset();
        await cargarDatos();

    } catch (error) {
        console.error(error);
        await mostrarMensaje(error.message || "No se pudo conceder la autorización.", "error", "No se pudo guardar");
    } finally {
        if (boton) {
            boton.disabled = false;
            boton.innerHTML = textoOriginal || '<i class="bi bi-shield-check me-1"></i> Conceder autorización';
        }
    }
}

window.revocarPermiso = async function (permisoId) {
    const confirmacion = window.Swal
        ? await Swal.fire({
            icon: "warning",
            title: "¿Revocar autorización?",
            text: "El docente dejará de poder registrar estudiantes con este permiso.",
            showCancelButton: true,
            confirmButtonText: "Sí, revocar",
            cancelButtonText: "Cancelar",
            confirmButtonColor: "#dc3545"
        })
        : { isConfirmed: window.confirm("¿Deseas revocar esta autorización?") };

    if (!confirmacion.isConfirmed) return;

    try {
        await revocarPermisoInscripcion(permisoId);
        await mostrarMensaje("La autorización fue revocada.", "success");
        await cargarDatos();
    } catch (error) {
        console.error(error);
        await mostrarMensaje(error.message || "No se pudo revocar la autorización.", "error");
    }
};

document.addEventListener("DOMContentLoaded", async () => {
    $("formPermiso")?.addEventListener("submit", event => {
        event.preventDefault();
        guardarPermiso();
    });

    $("buscarPermiso")?.addEventListener("input", renderTabla);

    try {
        await cargarDatos();
    } catch (error) {
        console.error(error);
        await mostrarMensaje(
            error.message || "No se pudieron cargar las autorizaciones.",
            "error",
            "Error al cargar"
        );
    }
});
