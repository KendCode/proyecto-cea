import { db } from "../firebase/firestore.js";
import { auth } from "../firebase/auth.js";
import {
    collection, getDocs, query, where, doc, getDoc, updateDoc,
    runTransaction, Timestamp
} from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";

const COLECCION_PERIODOS = "periodos";
const COLECCION_PROMOCIONES = "promociones";
const COLECCION_ESTUDIANTES = "estudiantes";

function escaparHTML(valor = "") {
    return String(valor).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#039;" })[c]);
}
function obtenerFecha(fecha) {
    if (!fecha) return null;
    if (typeof fecha.toDate === "function") return fecha.toDate();
    if (fecha instanceof Date) return fecha;
    if (typeof fecha === "object" && fecha.seconds) return new Date(fecha.seconds * 1000);
    const d = new Date(fecha); return Number.isNaN(d.getTime()) ? null : d;
}
function formatearFecha(fecha) {
    const d = obtenerFecha(fecha);
    return d ? d.toLocaleDateString("es-BO", { day:"2-digit", month:"2-digit", year:"numeric" }) : "—";
}
function obtenerCodigo(p) { return p.codigo || p.nombre || "Periodo sin código"; }
function esPeriodoNuevo(p) { return Boolean(p.codigo && p.estadoAcademico); }
function estadoAcademico(p) {
    if (p.estadoAcademico) return p.estadoAcademico;
    if (p.estado === "ACTIVO" || p.estado === "ABIERTO") return "FORMATO ANTERIOR: ABIERTO";
    if (p.estado === "CERRADO") return "FORMATO ANTERIOR: CERRADO";
    return "SIN DEFINIR";
}
function estadoInscripcion(p) { return p.estadoInscripcion || "NO CONFIGURADO"; }
async function obtenerPeriodos() {
    const snap = await getDocs(collection(db, COLECCION_PERIODOS));
    return snap.docs.map(d => ({ id:d.id, ...d.data() })).sort((a,b) => {
        const fa = obtenerFecha(a.fechaInicio)?.getTime() || 0;
        const fb = obtenerFecha(b.fechaInicio)?.getTime() || 0;
        return fb-fa || obtenerCodigo(b).localeCompare(obtenerCodigo(a));
    });
}
async function obtenerPeriodoAcademicoAbierto() {
    const abiertos = (await obtenerPeriodos()).filter(p => esPeriodoNuevo(p) && p.estadoAcademico === "ABIERTO");
    if (abiertos.length > 1) throw new Error("Hay más de un periodo académico abierto en el formato actual. Revise la colección periodos.");
    return abiertos[0] || null;
}
function mensaje(id, texto, tipo="info") {
    const el = document.getElementById(id); if (!el) return;
    el.textContent = texto; el.dataset.tipo = tipo;
}

export async function cargarDashboardGestion() {
    await Promise.all([cargarGestionActiva(), cargarContadores(), cargarHistorial(), cargarTablaPeriodos()]);
}
export async function cargarGestionActiva() {
    const etiqueta = document.getElementById("gestionActual");
    const academico = document.getElementById("estadoAcademicoActual");
    const inscripcion = document.getElementById("estadoInscripcionActual");
    try {
        const p = await obtenerPeriodoAcademicoAbierto();
        if (!p) {
            if (etiqueta) etiqueta.textContent = "Sin periodo académico abierto";
            if (academico) academico.textContent = "No hay un periodo vigente";
            if (inscripcion) inscripcion.textContent = "—";
            ["btnCerrarGestion","btnAbrirInscripciones","btnCerrarInscripciones"].forEach(id => { const b=document.getElementById(id); if(b)b.disabled=true; });
            return null;
        }
        if (etiqueta) etiqueta.textContent = `${obtenerCodigo(p)} — ${p.nombre || ""}`;
        if (academico) academico.textContent = `Estado académico: ${p.estadoAcademico}`;
        if (inscripcion) inscripcion.textContent = `Inscripciones: ${estadoInscripcion(p)}`;
        const cerrar = document.getElementById("btnCerrarGestion");
        const abrirI = document.getElementById("btnAbrirInscripciones");
        const cerrarI = document.getElementById("btnCerrarInscripciones");
        if (cerrar) cerrar.disabled = false;
        if (abrirI) abrirI.disabled = p.estadoInscripcion === "ABIERTA";
        if (cerrarI) cerrarI.disabled = p.estadoInscripcion !== "ABIERTA";
        return p;
    } catch (e) {
        if (etiqueta) etiqueta.textContent = "Revisar periodos";
        if (academico) academico.textContent = e.message;
        if (inscripcion) inscripcion.textContent = "No disponible";
        throw e;
    }
}
export async function cargarTablaPeriodos() {
    const tbody = document.getElementById("tablaPeriodos"); if (!tbody) return;
    const ps = await obtenerPeriodos();
    if (!ps.length) { tbody.innerHTML='<tr><td colspan="6">No existen periodos registrados.</td></tr>'; return; }
    tbody.innerHTML = ps.map(p => {
        const nuevo=esPeriodoNuevo(p);
        return `<tr><td class="td-name">${escaparHTML(obtenerCodigo(p))}</td><td>${escaparHTML(p.nombre||"—")}</td><td>${escaparHTML(estadoAcademico(p))}</td><td>${escaparHTML(nuevo?estadoInscripcion(p):"No disponible")}</td><td>${formatearFecha(p.fechaInicio)}</td><td>${nuevo?"Actual":"Anterior"}</td></tr>`;
    }).join("");
}
export async function cargarPeriodosDisponibles() {
    const select=document.getElementById("gestionNueva"); if(!select)return;
    const disponibles=(await obtenerPeriodos()).filter(p=>esPeriodoNuevo(p)&&p.estadoAcademico!=="ABIERTO");
    if(!disponibles.length){select.innerHTML='<option value="">No hay periodos disponibles para activar</option>';mensaje("mensajeAbrirGestion","No hay periodos cerrados disponibles para activar.");return;}
    select.innerHTML='<option value="">Seleccione un periodo registrado</option>'+disponibles.map(p=>`<option value="${escaparHTML(p.id)}">${escaparHTML(obtenerCodigo(p))} — ${escaparHTML(p.nombre||"Sin nombre")} (${escaparHTML(p.estadoAcademico)})</option>`).join("");
    mensaje("mensajeAbrirGestion","Seleccione un periodo que ya exista en Firestore.");
}
export async function abrirGestion(periodoId) {
    if(!periodoId)throw new Error("Seleccione un periodo académico.");
    const ps=await obtenerPeriodos(); const elegido=ps.find(p=>p.id===periodoId);
    if(!elegido)throw new Error("El periodo seleccionado ya no existe.");
    if(!esPeriodoNuevo(elegido))throw new Error("Este periodo pertenece al formato anterior y no se modificará.");
    const otro=ps.find(p=>esPeriodoNuevo(p)&&p.estadoAcademico==="ABIERTO"&&p.id!==periodoId);
    if(otro)throw new Error(`Primero cierre el periodo ${obtenerCodigo(otro)} antes de activar otro.`);
    await updateDoc(doc(db,COLECCION_PERIODOS,periodoId),{estadoAcademico:"ABIERTO",fechaActualizacion:Timestamp.now()});
    await cargarDashboardGestion();
}
export async function cerrarGestion() {
    const p=await obtenerPeriodoAcademicoAbierto(); if(!p)throw new Error("No hay un periodo académico abierto para cerrar.");
    await updateDoc(doc(db,COLECCION_PERIODOS,p.id),{estadoAcademico:"CERRADO",fechaActualizacion:Timestamp.now()});
    await cargarDashboardGestion();
}
export async function cambiarEstadoInscripciones(estado) {
    if(!["ABIERTA","CERRADA"].includes(estado))throw new Error("Estado de inscripción no válido.");
    const p=await obtenerPeriodoAcademicoAbierto(); if(!p)throw new Error("No existe un periodo académico abierto.");
    await updateDoc(doc(db,COLECCION_PERIODOS,p.id),{estadoInscripcion:estado,fechaActualizacion:Timestamp.now()});
    await cargarDashboardGestion();
}

function siguienteCodigo(periodos) {
    const validos=periodos.map(p=>String(p.codigo||p.id||"").match(/^(I|II)-(\d{4})$/)).filter(Boolean);
    if(!validos.length){const y=new Date().getFullYear();return {semestre:1,gestion:y,codigo:`I-${y}`};}
    validos.sort((a,b)=>Number(a[2])-Number(b[2]) || (a[1]==="II"?2:1)-(b[1]==="II"?2:1));
    const ultimo=validos[validos.length-1];
    const semestre=ultimo[1]==="I"?2:1; const gestion=Number(ultimo[2])+(ultimo[1]==="II"?1:0);
    return {semestre,gestion,codigo:`${semestre===1?"I":"II"}-${gestion}`};
}
export async function obtenerSugerenciaSiguientePeriodo() {
    return siguienteCodigo(await obtenerPeriodos());
}
export async function crearPeriodo(datos) {
    const semestre=Number(datos.semestre); const gestion=Number(datos.gestion);
    if(![1,2].includes(semestre))throw new Error("Seleccione el semestre I o II.");
    if(!Number.isInteger(gestion)||gestion<2020||gestion>2100)throw new Error("Ingrese un año válido.");
    const codigo=`${semestre===1?"I":"II"}-${gestion}`;
    const nombre=`${semestre===1?"Primer":"Segundo"} Semestre ${gestion}`;
    const fechas=[datos.fechaInicio,datos.fechaFin,datos.fechaInicioInscripcion,datos.fechaFinInscripcion];
    if(fechas.some(f=>!f))throw new Error("Complete las cuatro fechas solicitadas.");
    const inicio=new Date(`${datos.fechaInicio}T00:00:00`);
    const fin=new Date(`${datos.fechaFin}T23:59:59`);
    const inicioI=new Date(`${datos.fechaInicioInscripcion}T00:00:00`);
    const finI=new Date(`${datos.fechaFinInscripcion}T23:59:59`);
    if([inicio,fin,inicioI,finI].some(d=>Number.isNaN(d.getTime())))throw new Error("Una de las fechas no es válida.");
    if(fin<inicio)throw new Error("La fecha final académica no puede ser anterior a la inicial.");
    if(finI<inicioI)throw new Error("La fecha final de inscripción no puede ser anterior a la inicial.");
    const ref=doc(db,COLECCION_PERIODOS,codigo);
    await runTransaction(db,async tx=>{
        const existente=await tx.get(ref);
        if(existente.exists())throw new Error(`El periodo ${codigo} ya existe. No se sobrescribió ningún documento.`);
        tx.set(ref,{
            codigo,nombre,gestion,semestre,
            estadoAcademico:"CERRADO",estadoInscripcion:"CERRADA",
            fechaInicio:Timestamp.fromDate(inicio),fechaFin:Timestamp.fromDate(fin),
            fechaInicioInscripcion:Timestamp.fromDate(inicioI),fechaFinInscripcion:Timestamp.fromDate(finI),
            fechaCreacion:Timestamp.now(),fechaActualizacion:Timestamp.now(),
            creadoPor:auth.currentUser?.uid || null
        });
    });
    try { await cargarDashboardGestion(); } catch (error) { console.error("El periodo se creó, pero no se pudo actualizar el panel:", error); }
    return codigo;
}

async function cargarContadores(){
    const [promociones,reprobadosSnap,egresadosSnap]=await Promise.all([
        getDocs(collection(db,COLECCION_PROMOCIONES)),
        getDocs(query(collection(db,COLECCION_ESTUDIANTES),where("estado","==","REPROBADO"))),
        getDocs(query(collection(db,COLECCION_ESTUDIANTES),where("estado","==","EGRESADO")))
    ]);
    const promovidos=promociones.docs.filter(d=>{const x=d.data();return x.tipo==="PROMOCION"||x.promovido===true;}).length;
    const elP=document.getElementById("promovidos"),elR=document.getElementById("reprobados"),elE=document.getElementById("egresados");
    if(elP)elP.textContent=promovidos;if(elR)elR.textContent=reprobadosSnap.size;if(elE)elE.textContent=egresadosSnap.size;
}
async function cargarHistorial(){
    const tbody=document.getElementById("tablaPromociones");if(!tbody)return;
    const snap=await getDocs(collection(db,COLECCION_PROMOCIONES));
    const rs=snap.docs.map(d=>d.data()).sort((a,b)=>(obtenerFecha(b.fecha)?.getTime()||0)-(obtenerFecha(a.fecha)?.getTime()||0));
    if(!rs.length){tbody.innerHTML='<tr><td colspan="4">Todavía no hay movimientos registrados.</td></tr>';return;}
    tbody.innerHTML=rs.map(r=>`<tr><td>${escaparHTML(r.estudianteNombre||"Estudiante sin nombre")}</td><td>${escaparHTML(r.nivelAnterior||"—")}</td><td>${escaparHTML(r.nivelNuevo||"—")}</td><td>${formatearFecha(r.fecha)}</td></tr>`).join("");
}
export async function cargarResumenProceso(){
    const periodo=await obtenerPeriodoAcademicoAbierto();const gp=document.getElementById("gestionProceso"),ce=document.getElementById("cantidadEstudiantes");
    if(gp)gp.textContent=periodo?obtenerCodigo(periodo):"Sin periodo abierto";
    const snap=await getDocs(collection(db,COLECCION_ESTUDIANTES));if(ce)ce.textContent=snap.size;
    return {periodo,cantidadEstudiantes:snap.size};
}
export async function procesarPromociones(){throw new Error("El procesamiento automático de promociones sigue deshabilitado hasta validar las cinco calificaciones individuales y la inscripción correspondiente.");}
