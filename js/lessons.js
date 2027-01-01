/**
 * LESSONS - Cursos con recursos ordenados (video/PDF/imagen + SCORM/H5P con
 * nota), estilo Platzi: bloqueo secuencial y barra de progreso.
 */

import { iframeBaseFolder, injectBaseHref, classifyLink } from './lessons-iframe-logic.js';
import './lesson-frame.js'; // define globalThis.LessonFrame (ruta del visor; ver ese archivo)

// PDF: los celulares y tablets (Android sobre todo) no dibujan un PDF dentro de un iframe y muestran la carita triste de Chrome. Siempre se da el botón
// «Abrir PDF» (pestaña nueva, el visor propio del aparato); la vista previa dentro de la página solo se intenta en computadora.
const isTouchDevice = () => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '') || (navigator.maxTouchPoints || 0) > 1;
function pdfViewerHtml(url) {
  const u = window.safeUrl(url);
  const preview = isTouchDevice() ? '' : `<iframe class="w-full h-[60vh] rounded-xl border border-slate-200 dark:border-slate-700" src="${u}"></iframe>`;
  return `${preview}
    <div class="w-full rounded-xl border border-slate-200 dark:border-slate-700 p-6 mt-3 flex flex-col items-center gap-3 text-center">
      <i class="fas fa-file-pdf text-4xl text-rose-500"></i>
      <p class="text-sm text-slate-500 dark:text-slate-400">${preview ? '¿No se ve el documento? Ábrelo en una pestaña nueva.' : 'Abre el documento en una pestaña nueva para leerlo.'}</p>
      <div class="flex flex-wrap justify-center gap-3">
        <a href="${u}" target="_blank" rel="noopener" class="btn-primary-tw h-11 px-6 text-xs uppercase font-bold inline-flex items-center gap-2"><i class="fas fa-up-right-from-square"></i> Abrir PDF</a>
        <a href="${u}" download class="btn-secondary-tw h-11 px-6 text-xs uppercase font-bold inline-flex items-center gap-2"><i class="fas fa-download"></i> Descargar</a>
      </div>
    </div>`;
}

const LESSON_TYPE_ICON = { video: 'fa-video', pdf: 'fa-file-pdf', image: 'fa-image', scorm: 'fa-cube', h5p: 'fa-puzzle-piece', html5: 'fa-window-maximize', tinkercad: 'fa-microchip' };
const LESSON_TYPE_LABEL = { video: 'Video', pdf: 'PDF', image: 'Imagen', scorm: 'Actividad interactiva (SCORM)', h5p: 'Actividad interactiva (H5P)', html5: 'Aplicación web (HTML5)', quiz: 'Cuestionario (Quiz)', tinkercad: 'Diseño en Tinkercad' };
const LESSON_TYPES_WITH_GRADE = new Set(['scorm', 'h5p', 'quiz']);
// Subconjunto que sube un .zip (H5P/SCORM/HTML5 genérico) -- el quiz también
// tiene nota automática pero su UI de carga es un formulario de preguntas,
// no un archivo, así que necesita su propio chequeo separado. HTML5 no tiene
// nota automática (no habla xAPI/SCORM API) -- se completa como video/PDF,
// con "marcar como visto".
const ZIP_RESOURCE_TYPES = new Set(['scorm', 'h5p', 'html5']);
const QUIZ_QUESTION_TYPE_LABEL = { mc: 'Opción múltiple', tf: 'Verdadero/Falso', number: 'Número exacto', range: 'Rango (min-max)', text: 'Respuesta abierta (manual)' };
// Solo avisa en cursos creados desde que existe esta regla -- los que ya
// existían de antes no se les exige retroactivamente un cuestionario/H5P.
const GRADED_REQUIREMENT_SINCE = '2026-08-29T00:00:00Z';
const LESSON_STORAGE_BUCKET = 'course-content';

// h5p-standalone autoalojado (vendor/h5p-standalone/) en vez de CDN jsdelivr
// -- en redes escolares con filtros de contenido ese CDN a veces queda
// bloqueado/lento y el reproductor se quedaba colgado sin fallar nunca.
function h5pVendorUrl(file) {
  return `${window.location.origin}${window.location.pathname.replace(/[^/]*$/, '')}vendor/h5p-standalone/${file}`;
}

// El navegador puede descargar la pestaña en segundo plano (Chrome Memory
// Saver) y al volver hace una recarga real -- no hay forma de evitarlo
// desde la app, pero sí de no perder lo ya escrito: autoguardamos estos
// formularios en sessionStorage y los restauramos si el modal se reabre.
function attachFormDraftAutosave(modalEl, storageKey, fieldIds) {
  const save = () => {
    const draft = {};
    fieldIds.forEach(id => {
      const el = document.getElementById(id);
      if (el && el.type !== 'file') draft[id] = el.value;
    });
    sessionStorage.setItem(storageKey, JSON.stringify(draft));
  };
  modalEl.addEventListener('input', save);
  modalEl.addEventListener('change', save);

  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) || 'null');
    if (saved) {
      fieldIds.forEach(id => {
        const el = document.getElementById(id);
        if (el && el.type !== 'file' && saved[id] !== undefined && !el.value) el.value = saved[id];
      });
    }
  } catch (e) { /* borrador corrupto, se ignora */ }
}

function clearFormDraft(storageKey) {
  sessionStorage.removeItem(storageKey);
}

window.loadLessons = async function loadLessons() {
  const container = document.getElementById('lessons-container');
  if (!container) return;

  if (window.userRole === 'estudiante') {
    return window.loadStudentCourses(container);
  }
  return window.loadTeacherCourses(container);
}

// ================================================
// VISTA DOCENTE / ADMIN -- lista de cursos
// ================================================
window.loadTeacherCourses = async function loadTeacherCourses(container) {
  const _supabase = window._supabase;
  const currentUser = window.currentUser;

  container.innerHTML = `
    <div class="flex flex-col md:flex-row md:flex-wrap gap-4 mb-6 items-center">
      <p class="text-xs text-slate-400 grow">Crea cursos con lecciones en orden (video, PDF, imágenes y actividades interactivas: SCORM/H5P). Los alumnos avanzan paso a paso.</p>
      <button class="btn-secondary-tw h-11 px-6 text-xs uppercase font-bold shrink-0" onclick="window.openSharedCoursesLibrary()"><i class="fas fa-book-bookmark"></i> Biblioteca Compartida</button>
      <button class="btn-secondary-tw h-11 px-6 text-xs uppercase font-bold shrink-0" onclick="window.openExportSireModal()"><i class="fas fa-file-export"></i> Exportar Notas</button>
      ${window.userRole === 'docente' ? `<button class="btn-secondary-tw h-11 px-6 text-xs uppercase font-bold shrink-0" onclick="window.openWeeklyTopicModal()"><i class="fas fa-bullseye"></i> Tema de la semana</button>
      <button class="btn-secondary-tw h-11 px-6 text-xs uppercase font-bold shrink-0" onclick="window.openDuelReportModal()"><i class="fas fa-chart-simple"></i> Reporte de duelos</button>` : ''}
      <button class="btn-primary-tw h-11 px-6 text-xs uppercase font-bold shrink-0" onclick="window.openCreateCourseModal()"><i class="fas fa-plus"></i> Nuevo Curso</button>
    </div>
    <div id="courses-list" class="space-y-3">
      <div class="text-center text-slate-400 text-xs py-10"><i class="fas fa-spinner fa-spin"></i> Cargando...</div>
    </div>
  `;

  let query = _supabase.from('courses').select('*, teachers(full_name), schools(name), lessons(id)').order('created_at', { ascending: false });
  if (window.userRole === 'docente') query = query.eq('created_by', currentUser.id);

  const { data: courses, error } = await query;
  const listEl = document.getElementById('courses-list');
  if (!listEl) return;

  if (error) { listEl.innerHTML = `<p class="text-rose-500 text-xs">Error: ${error.message}</p>`; return; }
  if (!courses?.length) { listEl.innerHTML = '<div class="glass-card p-10 text-center text-slate-400 text-sm">Todavía no creaste ningún curso.</div>'; return; }

  window._myCoursesCache = courses;

  listEl.innerHTML = courses.map(c => `
    <div class="glass-card p-4 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4">
      <div class="flex items-center gap-3 min-w-0">
        <div class="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0"><i class="fas fa-book-open"></i></div>
        <div class="min-w-0 flex-1 cursor-pointer" onclick="window.openCourseManager('${c.id}')">
          <h4 class="text-sm font-bold text-slate-800 dark:text-white truncate">${window.sanitizeInput(c.title)}</h4>
          <p class="text-[0.7rem] text-slate-400 truncate">${window.sanitizeInput(c.schools?.name || c.school_code)} · ${window.sanitizeInput(c.grade)} ${window.sanitizeInput(c.section)} · ${c.lessons?.length || 0} rec. · ${c.bimestre || 1}º Bim. · ${c.weight ?? 100}pts${window.userRole === 'admin' ? ` · ${window.sanitizeInput(c.teachers?.full_name || '')}` : ''}</p>
        </div>
      </div>
      <div class="flex items-center gap-2 shrink-0 sm:ml-auto">
        ${c.is_shared ? '<span class="text-[0.6rem] font-black uppercase px-2 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600 shrink-0"><i class="fas fa-share-nodes"></i> Compartido</span>' : ''}
        <button class="w-8 h-8 rounded-lg bg-slate-50 dark:bg-slate-800 text-slate-400 hover:text-primary transition-colors flex items-center justify-center shrink-0" title="Ver notas" onclick="window.openCourseGradesModal('${c.id}')"><i class="fas fa-chart-simple text-xs"></i></button>
        <button class="w-8 h-8 rounded-lg bg-slate-50 dark:bg-slate-800 text-slate-400 hover:text-primary transition-colors flex items-center justify-center shrink-0" title="${c.is_shared ? 'Dejar de compartir' : 'Compartir en biblioteca'}" onclick="window.toggleCourseShare('${c.id}', ${!c.is_shared})"><i class="fas fa-share-nodes text-xs"></i></button>
        <button class="w-8 h-8 rounded-lg bg-slate-50 dark:bg-slate-800 text-slate-400 hover:text-primary transition-colors flex items-center justify-center shrink-0" onclick="window.openCreateCourseModal('${c.id}')"><i class="fas fa-pen text-xs"></i></button>
        <button class="w-8 h-8 rounded-lg bg-slate-50 dark:bg-slate-800 text-slate-400 hover:text-rose-500 transition-colors flex items-center justify-center shrink-0" onclick="window.deleteCourse('${c.id}')"><i class="fas fa-trash-alt text-xs"></i></button>
      </div>
    </div>
  `).join('');
}

window.toggleCourseShare = async function toggleCourseShare(courseId, share) {
  const { error } = await window._supabase.from('courses').update({ is_shared: share }).eq('id', courseId);
  if (error) return window.showToast('<i class="fas fa-circle-xmark"></i> ' + error.message, 'error');
  window.showToast(share ? '<i class="fas fa-circle-check"></i> Curso compartido en la biblioteca' : '<i class="fas fa-circle-check"></i> Curso ya no es público', 'success');
  window.loadLessons();
}

window.deleteCourse = async function deleteCourse(courseId) {
  if (!confirm('¿Eliminar este curso y todos sus recursos? Los alumnos ya no podrán verlo.')) return;

  const { data: courseLessons } = await window._supabase.from('lessons').select('id, content_path').eq('course_id', courseId);
  const { error } = await window._supabase.from('courses').delete().eq('id', courseId);
  if (error) return window.showToast('<i class="fas fa-circle-xmark"></i> ' + error.message, 'error');

  for (const l of (courseLessons || [])) {
    await cleanupLessonStorageIfOrphaned(l.content_path);
  }

  window.showToast('<i class="fas fa-trash-alt"></i> Curso eliminado', 'success');
  window.loadLessons();
}

// Storage no tiene carpetas reales -- list() solo devuelve el nivel
// inmediato del prefijo, y una entrada que en realidad es un
// pseudo-directorio viene con id:null. Los paquetes SCORM/H5P/HTML5 casi
// siempre traen una carpeta contenedora (el .zip trae todo adentro de
// "MiPaquete/..."), así que un list()+remove() de un solo nivel nunca
// encontraba los archivos reales -- el borrado de recurso corría sin
// error pero no liberaba nada de espacio en Storage.
async function listAllFilesRecursive(bucket, prefix) {
  const { data: entries } = await window._supabase.storage.from(bucket).list(prefix, { limit: 1000 });
  let files = [];
  for (const e of (entries || [])) {
    const fullPath = `${prefix}/${e.name}`;
    if (e.id === null) {
      files = files.concat(await listAllFilesRecursive(bucket, fullPath));
    } else {
      files.push(fullPath);
    }
  }
  return files;
}

async function cleanupLessonStorageIfOrphaned(contentPath) {
  if (!contentPath) return;
  // Una lección copiada desde la biblioteca comparte content_path con el
  // original -- solo borramos los archivos de Storage si ninguna otra
  // lección (copia u original) sigue apuntando a esa misma carpeta.
  const { count } = await window._supabase.from('lessons').select('id', { count: 'exact', head: true }).eq('content_path', contentPath);
  if (!count) {
    const files = await listAllFilesRecursive(LESSON_STORAGE_BUCKET, contentPath);
    // remove() tiene límites prácticos de tamaño de request -- se manda en
    // lotes de 100 por si algún paquete SCORM viene con muchísimos assets.
    for (let i = 0; i < files.length; i += 100) {
      await window._supabase.storage.from(LESSON_STORAGE_BUCKET).remove(files.slice(i, i + 100));
    }
  }
}

// ================================================
// CREAR / EDITAR CURSO (metadata)
// ================================================
async function getClassOptionsForCurrentUser() {
  const _supabase = window._supabase;
  const currentUser = window.currentUser;
  let classOptions = [];
  if (window.userRole === 'admin') {
    const { data: students } = await _supabase.from('students').select('school_code, grade, section, schools(name)');
    const seen = new Set();
    (students || []).forEach(s => {
      if (!s.school_code || !s.grade || !s.section) return;
      const key = `${s.school_code}|${s.grade}|${s.section}`;
      if (seen.has(key)) return;
      seen.add(key);
      classOptions.push({ school_code: s.school_code, grade: s.grade, section: s.section, schoolName: s.schools?.name || s.school_code });
    });
  } else {
    const { data: assignments } = await _supabase.from('teacher_assignments').select('school_code, grade, section, schools(name)').eq('teacher_id', currentUser.id);
    classOptions = (assignments || []).map(a => ({ school_code: a.school_code, grade: a.grade, section: a.section, schoolName: a.schools?.name || a.school_code }));
  }
  return classOptions;
}

window.openCreateCourseModal = async function openCreateCourseModal(editCourseId) {
  const editing = (window._myCoursesCache || []).find(c => c.id === editCourseId) || null;
  const classOptions = await getClassOptionsForCurrentUser();

  if (!classOptions.length) {
    return window.showToast('<i class="fas fa-circle-xmark"></i> No tienes clases asignadas todavía', 'error');
  }

  const selectedIndex = editing ? classOptions.findIndex(c => c.school_code === editing.school_code && c.grade === editing.grade && c.section === editing.section) : -1;

  const modal = document.createElement('div');
  modal.className = 'fixed inset-0 z-[200] flex items-center justify-center p-6 bg-slate-950/80 backdrop-blur-sm animate-fadeIn';
  modal.innerHTML = `
    <div class="glass-card w-full max-w-lg max-h-[85vh] flex flex-col p-8 shadow-2xl animate-slideUp">
      <h2 class="text-lg font-bold text-slate-800 dark:text-white uppercase tracking-tighter mb-6 shrink-0"><i class="fas fa-book-open text-primary mr-2"></i> ${editing ? 'Editar Curso' : 'Nuevo Curso'}</h2>
      <div class="space-y-4 overflow-y-auto custom-scrollbar pr-1 -mr-1">
        <div>
          <label class="text-[0.6rem] font-bold uppercase text-slate-400 tracking-widest mb-1.5 block">Clase</label>
          <select id="course-class" class="input-field-tw h-11 text-sm" onchange="window.refreshCourseCnbAreaOptions()">
            ${classOptions.map((c, i) => `<option value="${i}" ${i === selectedIndex ? 'selected' : ''}>${window.sanitizeInput(c.schoolName)} · ${window.sanitizeInput(c.grade)} ${window.sanitizeInput(c.section)}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="text-[0.6rem] font-bold uppercase text-slate-400 tracking-widest mb-1.5 block">Título *</label>
          <input type="text" id="course-title" class="input-field-tw h-11 text-sm" value="${editing ? window.sanitizeAttr(editing.title) : ''}">
        </div>
        <div>
          <label class="text-[0.6rem] font-bold uppercase text-slate-400 tracking-widest mb-1.5 block">Área CNB *</label>
          <select id="course-cnb-area" class="input-field-tw h-11 text-sm"></select>
          <p class="text-[0.65rem] text-slate-400 mt-1">Área curricular oficial (CNB) a la que pertenece este curso -- se usa para agrupar las notas.</p>
        </div>
        <div>
          <label class="text-[0.6rem] font-bold uppercase text-slate-400 tracking-widest mb-1.5 block">Descripción</label>
          <textarea id="course-description" class="input-field-tw text-sm h-20 resize-none">${editing ? window.sanitizeInput(editing.description || '') : ''}</textarea>
        </div>
        <div>
          <label class="text-[0.6rem] font-bold uppercase text-slate-400 tracking-widest mb-1.5 block">Etiquetas</label>
          <input type="text" id="course-tags" placeholder="matemática, tercero básico, repaso..." class="input-field-tw h-11 text-sm" value="${editing ? window.sanitizeAttr((editing.tags || []).join(', ')) : ''}">
          <p class="text-[0.65rem] text-slate-400 mt-1">Separadas por coma. Sirven para filtrar en la Biblioteca Compartida.</p>
        </div>
        <div class="grid grid-cols-2 gap-4">
          <div>
            <label class="text-[0.6rem] font-bold uppercase text-slate-400 tracking-widest mb-1.5 block">Unidad / Bimestre</label>
            <select id="course-bimestre" class="input-field-tw h-11 text-sm">
              ${[1, 2, 3, 4].map(b => `<option value="${b}" ${(editing?.bimestre || 1) === b ? 'selected' : ''}>${b}º Bimestre</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="text-[0.6rem] font-bold uppercase text-slate-400 tracking-widest mb-1.5 block">Ponderación (puntos)</label>
            <input type="number" id="course-weight" min="0" max="100" value="${editing?.weight ?? 100}" class="input-field-tw h-11 text-sm">
          </div>
        </div>
        <p class="text-[0.65rem] text-slate-400 -mt-2"><i class="fas fa-circle-info"></i> Cuánto vale este curso dentro de la nota del bimestre. La plataforma reparte el peso entre sus recursos automáticamente (los que tienen nota real pesan más que los de solo lectura).</p>
        <div>
          <label class="text-[0.6rem] font-bold uppercase text-slate-400 tracking-widest mb-1.5 block">Link de Clase Tinkercad (opcional)</label>
          <input type="text" id="course-tinkercad-class-url" placeholder="https://www.tinkercad.com/joinclass/..." class="input-field-tw h-11 text-sm" value="${editing ? window.sanitizeAttr(editing.tinkercad_class_url || '') : ''}">
          <p class="text-[0.65rem] text-slate-400 mt-1">Si lo llenas, los estudiantes de este curso ven un botón para entrar a tu clase de Tinkercad.</p>
        </div>
      </div>
      <div class="flex gap-3 mt-8 shrink-0">
        <button class="btn-secondary-tw flex-1 h-11 text-xs uppercase font-bold" onclick="this.closest('.fixed').remove()">Cancelar</button>
        <button class="btn-primary-tw flex-1 h-11 text-xs uppercase font-bold" id="btn-save-course" onclick="window.saveCourse('${editing ? editing.id : ''}')">${editing ? 'Guardar Cambios' : 'Crear y Agregar Recursos'}</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  window._courseClassOptions = classOptions;
  window._editingCourseCnbArea = editing?.cnb_area || null;
  window.refreshCourseCnbAreaOptions();
  if (!editing) attachFormDraftAutosave(modal, 'px_draft_course', ['course-title', 'course-description', 'course-tags']);
}

// El área depende del NIVEL de la clase elegida (primaria/básico/diversificado
// tienen listas CNB distintas) -- se recalcula cada vez que cambia el select
// de clase, preservando la selección guardada si se está editando un curso.
window.refreshCourseCnbAreaOptions = function refreshCourseCnbAreaOptions() {
  const classIndex = document.getElementById('course-class')?.value;
  const classOption = window._courseClassOptions?.[classIndex];
  const select = document.getElementById('course-cnb-area');
  if (!select || !classOption) return;
  const areas = window.getCnbAreasForGrade(classOption.grade);
  const preserve = window._editingCourseCnbArea;
  select.innerHTML = areas.map(a => `<option value="${window.sanitizeAttr(a)}" ${a === preserve ? 'selected' : ''}>${window.sanitizeInput(a)}</option>`).join('');
  window._editingCourseCnbArea = null; // solo se preserva la primera vez
};

window.saveCourse = async function saveCourse(editingId) {
  const classIndex = document.getElementById('course-class')?.value;
  const title = document.getElementById('course-title')?.value.trim();
  const description = document.getElementById('course-description')?.value.trim();
  const tags = (document.getElementById('course-tags')?.value || '').split(',').map(t => t.trim().toLowerCase()).filter(Boolean);
  const bimestre = parseInt(document.getElementById('course-bimestre')?.value) || 1;
  const weight = Math.min(100, Math.max(0, parseInt(document.getElementById('course-weight')?.value) || 0));
  const tinkercad_class_url = document.getElementById('course-tinkercad-class-url')?.value.trim() || null;
  const cnb_area = document.getElementById('course-cnb-area')?.value || null;
  const classOption = window._courseClassOptions?.[classIndex];
  const btn = document.getElementById('btn-save-course');

  if (!title) return window.showToast('<i class="fas fa-circle-xmark"></i> Ponle un título', 'error');
  if (!cnb_area) return window.showToast('<i class="fas fa-circle-xmark"></i> Elige el área CNB del curso', 'error');
  if (!classOption) return window.showToast('<i class="fas fa-circle-xmark"></i> Elige una clase', 'error');

  // El SIRE no acepta más de 100 puntos por bimestre -- si ya hay otros
  // cursos en el mismo bimestre/clase, sus ponderaciones se SUMAN (así
  // está pensado: varios cursos pueden repartirse el 100% de la nota del
  // bimestre). Si entre todos superan 100, se avisa antes de guardar.
  const { data: siblingCourses } = await window._supabase.from('courses')
    .select('id, weight').eq('school_code', classOption.school_code).eq('grade', classOption.grade)
    .eq('section', classOption.section).eq('bimestre', bimestre);
  const otherWeight = (siblingCourses || []).filter(c => c.id !== editingId).reduce((sum, c) => sum + (c.weight || 0), 0);
  if (otherWeight + weight > 100) {
    const proceed = confirm(`Los cursos de este bimestre ya suman ${otherWeight + weight} puntos (máximo 100). ¿Guardar igual?`);
    if (!proceed) return;
  }

  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';

  if (editingId) {
    const { error } = await window._supabase.from('courses').update({
      title, description: description || null, tags, bimestre, weight, tinkercad_class_url, cnb_area,
      school_code: classOption.school_code, grade: classOption.grade, section: classOption.section,
    }).eq('id', editingId);
    if (error) {
      window.showToast('<i class="fas fa-circle-xmark"></i> ' + error.message, 'error');
      btn.disabled = false;
      btn.innerHTML = 'Guardar Cambios';
      return;
    }
    window.showToast('<i class="fas fa-circle-check"></i> Curso actualizado', 'success');
    document.querySelector('.fixed.z-\\[200\\]')?.remove();
    window.loadLessons();
    return;
  }

  const { data, error } = await window._supabase.from('courses').insert({
    title, description: description || null, tags, bimestre, weight, tinkercad_class_url, cnb_area,
    school_code: classOption.school_code, grade: classOption.grade, section: classOption.section,
    created_by: window.currentUser.id,
  }).select().single();

  if (error) {
    window.showToast('<i class="fas fa-circle-xmark"></i> ' + error.message, 'error');
    btn.disabled = false;
    btn.innerHTML = 'Crear y Agregar Recursos';
    return;
  }

  clearFormDraft('px_draft_course');
  window.showToast('<i class="fas fa-circle-check"></i> Curso creado -- agrégale recursos', 'success');
  document.querySelector('.fixed.z-\\[200\\]')?.remove();
  window._myCoursesCache = [...(window._myCoursesCache || []), data];
  window.openCourseManager(data.id);
}

// ================================================
// CÁLCULO DE NOTA DEL CURSO -- ponderación por recurso
// ================================================
// Cada curso vale `course.weight` puntos del bimestre. Esos puntos se
// reparten entre los recursos que CUENTAN para la nota:
//   - Por defecto cuentan los que dan nota real (Quiz/H5P/SCORM); video,
//     PDF, imagen, HTML5 y Tinkercad solo cuentan para el % de "visto".
//   - Mientras el docente no apruebe, la app usa una SUGERENCIA: el peso de
//     cada actividad es proporcional a su tamaño (preguntas calificables de
//     un quiz; si no se conoce, el promedio de las demás), las evaluaciones
//     finales/exámenes valen el doble, y un H5P/SCORM que nunca reporta nota
//     (3+ intentos y ninguna nota) se deja fuera porque no se puede calificar.
//   - El docente puede aprobar la sugerencia o poner los puntos a mano
//     (openCourseWeightsModal); se guardan en lessons.grade_points.
// Cada estudiante gana: puntos del recurso × su nota (%) / 100.
// Ej.: curso de 10 pts con un SCORM de 6 pts y un quiz de 4 pts; saca 100 %
// en el SCORM y 50 % en el quiz -> 6 + 2 = 8 de 10 puntos.
const FINAL_ASSESSMENT_RE = /\b(final|examen|evaluaci[oó]n|prueba|parcial)\b/i;
const NO_SCORE_MIN_ATTEMPTS = 3;

function countsForGradeByDefault(l) {
  return LESSON_TYPES_WITH_GRADE.has(l.content_type);
}

function quizGradableCount(l) {
  if (l.content_type !== 'quiz') return null;
  const n = (l.quiz_data || []).filter(q => q.type !== 'text').length;
  return n || null;
}

// Reparte `total` puntos según `shares` en pasos de medio punto, sumando
// EXACTO el total (método del mayor residuo).
function splitPoints(total, shares) {
  const sum = shares.reduce((a, b) => a + b, 0);
  if (!sum || !total) return shares.map(() => 0);
  const units = Math.round(total * 2);
  const raw = shares.map(s => (s / sum) * units);
  const base = raw.map(Math.floor);
  let left = units - base.reduce((a, b) => a + b, 0);
  raw.map((r, i) => [r - base[i], i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left > 0) { base[i]++; left--; } });
  return base.map(u => u / 2);
}

// allCompletions: las de TODOS los estudiantes de la clase (lesson_id, score),
// solo para detectar paquetes que nunca reportan nota.
function computeCourseWeighting(course, items, allCompletions = []) {
  const total = Number(course?.weight ?? 100);
  const points = new Map();
  const reasons = new Map();
  const counted = new Set();

  const counts = (l) => l.counts_for_grade ?? countsForGradeByDefault(l);
  const approvedSum = items.filter(l => l.counts_for_grade).reduce((a, l) => a + Number(l.grade_points || 0), 0);
  const approvedValid = !!course?.weights_approved_at
    && items.every(l => l.counts_for_grade === true || l.counts_for_grade === false)
    && Math.abs(approvedSum - total) < 0.01;

  if (approvedValid) {
    items.forEach(l => {
      if (l.counts_for_grade) {
        counted.add(l.id);
        points.set(l.id, Number(l.grade_points || 0));
        reasons.set(l.id, 'Asignado por el docente');
      } else {
        reasons.set(l.id, 'No cuenta para la nota');
      }
    });
    return { mode: 'approved', stale: false, total, points, reasons, counted };
  }

  const stats = new Map();
  (allCompletions || []).forEach(c => {
    const s = stats.get(c.lesson_id) || { n: 0, scored: 0 };
    s.n++; if (c.score != null) s.scored++;
    stats.set(c.lesson_id, s);
  });

  const candidates = [];
  items.forEach(l => {
    if (!counts(l)) { reasons.set(l.id, LESSON_TYPES_WITH_GRADE.has(l.content_type) ? 'No cuenta para la nota' : 'Solo cuenta como visto'); return; }
    const s = stats.get(l.id);
    if ((l.content_type === 'scorm' || l.content_type === 'h5p') && l.counts_for_grade !== true && s && s.n >= NO_SCORE_MIN_ATTEMPTS && s.scored === 0) {
      reasons.set(l.id, `No reporta nota (${s.n} intentos sin nota): queda fuera de la sugerencia`);
      return;
    }
    candidates.push(l);
  });

  const knownSizes = candidates.map(quizGradableCount).filter(n => n);
  const avgSize = knownSizes.length ? knownSizes.reduce((a, b) => a + b, 0) / knownSizes.length : 1;
  const shares = candidates.map(l => {
    const size = quizGradableCount(l);
    const isFinal = FINAL_ASSESSMENT_RE.test(l.title || '');
    const why = [];
    why.push(size ? `${size} pregunta${size === 1 ? '' : 's'}` : (knownSizes.length ? 'tamaño promedio' : 'parte igual'));
    if (isFinal) why.push('evaluación final ×2');
    reasons.set(l.id, why.join(' · '));
    return (size || avgSize) * (isFinal ? 2 : 1);
  });
  splitPoints(total, shares).forEach((p, i) => { points.set(candidates[i].id, p); counted.add(candidates[i].id); });

  return { mode: 'suggested', stale: !!course?.weights_approved_at, total, points, reasons, counted };
}

function resourceScorePct(lesson, completion) {
  if (LESSON_TYPES_WITH_GRADE.has(lesson.content_type)) {
    return completion?.score != null ? Math.min(100, Math.max(0, Number(completion.score))) : 0;
  }
  return completion ? 100 : 0;
}

// completionsMap: Map(lessonId -> {score, status}) de UN estudiante.
function computeCourseGradeForStudent(course, items, completionsMap, weighting) {
  const w = weighting || computeCourseWeighting(course, items);
  let earned = 0;
  const breakdown = items.map(l => {
    const completion = completionsMap.get(l.id);
    const score = resourceScorePct(l, completion);
    const pts = w.points.get(l.id) || 0;
    const got = w.counted.has(l.id) ? (score * pts) / 100 : 0;
    earned += got;
    return { lesson: l, score, points: pts, earned: got, counted: w.counted.has(l.id), done: !!completion };
  });
  const points = Math.round(earned * 100) / 100;
  const pct = w.total ? Math.round((earned / w.total) * 100) : 0;
  return { pct, points, breakdown };
}
window.computeCourseWeighting = computeCourseWeighting;

// Para las exportaciones: la ponderación de cada curso se calcula una sola vez.
function memoWeighting(lessonsByCourse, allCompletions) {
  const cache = new Map();
  return (course) => {
    if (!cache.has(course.id)) {
      const items = lessonsByCourse.get(course.id) || [];
      const ids = new Set(items.map(l => l.id));
      cache.set(course.id, computeCourseWeighting(course, items, (allCompletions || []).filter(c => ids.has(c.lesson_id))));
    }
    return cache.get(course.id);
  };
}

async function fetchCourseCompletions(lessonIds) {
  if (!lessonIds.length) return [];
  // PostgREST corta en 1000 filas: con 30 alumnos y 40 recursos se perdían
  // notas en silencio. fetchAllRows pagina hasta traer todo.
  const rows = [];
  for (let i = 0; i < lessonIds.length; i += 150) {
    const chunk = lessonIds.slice(i, i + 150);
    rows.push(...await window.fetchAllRows(() => window._supabase.from('lesson_completions')
      .select('lesson_id, student_id, score, status').in('lesson_id', chunk).order('lesson_id').order('student_id')));
  }
  return rows;
}

function weightingBadgeHtml(w) {
  if (w.mode === 'approved') return '<span class="px-2 py-0.5 rounded-full text-[0.55rem] font-black uppercase bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300">Ponderación aprobada</span>';
  return `<span class="px-2 py-0.5 rounded-full text-[0.55rem] font-black uppercase bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300">${w.stale ? 'El curso cambió: revisa la ponderación' : 'Ponderación sugerida (sin aprobar)'}</span>`;
}

window.openCourseGradesModal = async function openCourseGradesModal(courseId) {
  const { data: course, error: courseErr } = await window._supabase.from('courses').select('*, schools(name)').eq('id', courseId).single();
  if (courseErr || !course) return window.showToast('<i class="fas fa-circle-xmark"></i> No se pudo cargar el curso', 'error');

  const [{ data: items }, { data: students }] = await Promise.all([
    window._supabase.from('lessons').select('*').eq('course_id', courseId).order('order_index', { ascending: true }),
    window._supabase.from('students').select('id, full_name, username').eq('school_code', course.school_code).eq('grade', course.grade).eq('section', course.section).order('full_name'),
  ]);
  const lessons = items || [];
  const completions = await fetchCourseCompletions(lessons.map(l => l.id));
  const weighting = computeCourseWeighting(course, lessons, completions);
  const countedLessons = lessons.filter(l => weighting.counted.has(l.id));

  const completionsByStudent = new Map();
  completions.forEach(c => {
    if (!completionsByStudent.has(c.student_id)) completionsByStudent.set(c.student_id, new Map());
    completionsByStudent.get(c.student_id).set(c.lesson_id, c);
  });

  const esc = window.sanitizeInput;
  const fmtPts = (n) => (Math.round(n * 100) / 100).toLocaleString('es-GT');
  const modal = document.createElement('div');
  modal.className = 'fixed inset-0 z-[200] flex items-center justify-center p-4 sm:p-6 bg-slate-950/80 backdrop-blur-sm animate-fadeIn';
  modal.innerHTML = `
    <div class="glass-card w-full max-w-5xl max-h-[88vh] flex flex-col p-6 sm:p-8 shadow-2xl animate-slideUp bg-white dark:bg-slate-900">
      <div class="flex justify-between items-start gap-3 mb-2">
        <div class="min-w-0">
          <h2 class="text-lg font-bold text-slate-800 dark:text-white uppercase tracking-tighter">${esc(course.title)}</h2>
          <p class="text-xs text-slate-500 dark:text-slate-400 mt-1">${course.bimestre || 1}º Bimestre · el curso vale <strong>${course.weight ?? 100} puntos</strong> · ${lessons.length} recurso(s)</p>
          <div class="mt-2 flex items-center gap-2 flex-wrap">${weightingBadgeHtml(weighting)}
            <button class="text-[0.65rem] font-black uppercase text-primary hover:underline" onclick="this.closest('.fixed').remove(); window.openCourseWeightsModal('${course.id}')"><i class="fas fa-scale-balanced"></i> ${weighting.mode === 'approved' ? 'Cambiar ponderación' : 'Revisar y aprobar ponderación'}</button>
          </div>
        </div>
        <button class="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-400 hover:text-rose-500 transition-colors flex items-center justify-center shrink-0" onclick="this.closest('.fixed').remove()"><i class="fas fa-times"></i></button>
      </div>
      <details class="mt-2 mb-2">
        <summary class="text-[0.65rem] font-bold text-primary uppercase tracking-widest cursor-pointer select-none"><i class="fas fa-circle-info mr-1"></i> ¿Cómo se calcula?</summary>
        <div class="mt-2 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-600 dark:text-slate-300 space-y-1">
          <p>Cada recurso que cuenta para la nota tiene sus puntos (la suma es lo que vale el curso). El estudiante gana <strong>puntos del recurso × su nota en ese recurso</strong>.</p>
          <p>Ejemplo: una actividad interactiva (SCORM) de 6 pts y un cuestionario de 4 pts. Con 100 % en la actividad y 50 % en el cuestionario: 6 + 2 = <strong>8 puntos</strong>.</p>
          <p>Video, PDF e imagen cuentan como "visto" para el avance, pero no suman puntos salvo que lo decidas en la ponderación.</p>
        </div>
      </details>
      <div class="overflow-auto custom-scrollbar mt-1 -mx-2 px-2">
        <table class="w-full text-left border-collapse text-sm">
          <thead>
            <tr class="text-[0.6rem] font-black uppercase text-slate-500 dark:text-slate-400 tracking-widest border-b border-slate-200 dark:border-slate-800 align-bottom">
              <th class="py-2 pr-4 sticky left-0 bg-white dark:bg-slate-900">Estudiante</th>
              ${countedLessons.map(l => `<th class="py-2 px-2 text-center min-w-[90px]" title="${window.sanitizeAttr(l.title)}">${esc((l.title || '').slice(0, 18))}${(l.title || '').length > 18 ? '…' : ''}<br><span class="normal-case font-bold text-primary">${fmtPts(weighting.points.get(l.id) || 0)} pts</span></th>`).join('')}
              <th class="py-2 px-2 text-right">Nota</th>
              <th class="py-2 pl-2 text-right">Puntos (de ${course.weight ?? 100})</th>
            </tr>
          </thead>
          <tbody>
            ${(students || []).map(s => {
              const grade = computeCourseGradeForStudent(course, lessons, completionsByStudent.get(s.id) || new Map(), weighting);
              const cells = grade.breakdown.filter(b => b.counted).map(b => `<td class="py-2.5 px-2 text-center ${b.done ? 'text-slate-700 dark:text-slate-200' : 'text-slate-400'}">${b.done ? Math.round(b.score) + '%' : '—'}<br><span class="text-[0.6rem] text-slate-500 dark:text-slate-400">${fmtPts(b.earned)} pts</span></td>`).join('');
              return `
                <tr class="border-b border-slate-100 dark:border-slate-800/50">
                  <td class="py-2.5 pr-4 font-bold text-slate-700 dark:text-slate-200 sticky left-0 bg-white dark:bg-slate-900">${esc(s.full_name)}</td>
                  ${cells}
                  <td class="py-2.5 px-2 text-right text-slate-600 dark:text-slate-300">${grade.pct}%</td>
                  <td class="py-2.5 pl-2 text-right font-black text-primary">${fmtPts(grade.points)}</td>
                </tr>`;
            }).join('') || `<tr><td colspan="${countedLessons.length + 3}" class="py-10 text-center text-slate-400">No hay estudiantes en esta clase todavía.</td></tr>`}
          </tbody>
        </table>
        ${countedLessons.length ? '' : '<p class="text-xs text-amber-700 dark:text-amber-400 mt-4"><i class="fas fa-triangle-exclamation"></i> Ningún recurso cuenta para la nota: el curso vale 0 puntos hasta que agregues un Quiz, H5P o SCORM, o marques uno en la ponderación.</p>'}
      </div>
    </div>
  `;
  document.body.appendChild(modal);
}

// ================================================
// PONDERACIÓN DEL CURSO -- sugerencia + aprobación o ajuste manual
// ================================================
window.openCourseWeightsModal = async function openCourseWeightsModal(courseId) {
  const { data: course, error } = await window._supabase.from('courses').select('*').eq('id', courseId).single();
  if (error || !course) return window.showToast('<i class="fas fa-circle-xmark"></i> No se pudo cargar el curso', 'error');
  const { data: items } = await window._supabase.from('lessons').select('*').eq('course_id', courseId).order('order_index', { ascending: true });
  const lessons = items || [];
  const completions = await fetchCourseCompletions(lessons.map(l => l.id));

  // La sugerencia se calcula como si el curso no estuviera aprobado (para
  // poder compararla con lo que el docente tiene guardado).
  const suggestion = computeCourseWeighting({ ...course, weights_approved_at: null }, lessons.map(l => ({ ...l, counts_for_grade: null })), completions);
  const current = computeCourseWeighting(course, lessons, completions);
  window._weightsState = { course, lessons, suggestion, current };

  const esc = window.sanitizeInput;
  const modal = document.createElement('div');
  modal.id = 'course-weights-modal';
  modal.className = 'fixed inset-0 z-[210] flex items-center justify-center p-4 sm:p-6 bg-slate-950/80 backdrop-blur-sm animate-fadeIn';
  modal.innerHTML = `
    <div class="glass-card w-full max-w-3xl max-h-[90vh] flex flex-col p-6 sm:p-8 shadow-2xl animate-slideUp bg-white dark:bg-slate-900">
      <div class="flex justify-between items-start gap-3">
        <div>
          <h2 class="text-lg font-bold text-slate-800 dark:text-white uppercase tracking-tighter"><i class="fas fa-scale-balanced text-primary"></i> Ponderación del curso</h2>
          <p class="text-xs text-slate-500 dark:text-slate-400 mt-1">${esc(course.title)} · vale <strong>${course.weight ?? 100} puntos</strong>. Reparte esos puntos entre los recursos que cuentan para la nota.</p>
          <div class="mt-2">${weightingBadgeHtml(current)}</div>
        </div>
        <button class="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-400 hover:text-rose-500 transition-colors flex items-center justify-center shrink-0" onclick="this.closest('.fixed').remove()"><i class="fas fa-times"></i></button>
      </div>
      <div class="overflow-y-auto custom-scrollbar mt-4 -mx-2 px-2">
        <table class="w-full text-left border-collapse text-sm">
          <thead><tr class="text-[0.6rem] font-black uppercase text-slate-500 dark:text-slate-400 tracking-widest border-b border-slate-200 dark:border-slate-800">
            <th class="py-2 pr-2">Recurso</th><th class="py-2 px-2 text-center">¿Cuenta?</th><th class="py-2 px-2">Sugerencia</th><th class="py-2 pl-2 text-right w-28">Puntos</th>
          </tr></thead>
          <tbody>
            ${lessons.map(l => {
              const isCounted = current.counted.has(l.id);
              const pts = current.points.get(l.id) || 0;
              const sug = suggestion.points.get(l.id);
              return `
              <tr class="border-b border-slate-100 dark:border-slate-800/50" data-lesson="${l.id}">
                <td class="py-2.5 pr-2"><div class="font-bold text-slate-700 dark:text-slate-200">${esc(l.title)}</div><div class="text-[0.65rem] text-slate-500 dark:text-slate-400">${LESSON_TYPE_LABEL[l.content_type] || l.content_type}${LESSON_TYPES_WITH_GRADE.has(l.content_type) ? ' · da nota' : ' · sin nota (cuenta como visto = 100 %)'}</div></td>
                <td class="py-2.5 px-2 text-center"><input type="checkbox" class="w-5 h-5 accent-emerald-600" data-role="counts" ${isCounted ? 'checked' : ''} onchange="window.onWeightsInput()"></td>
                <td class="py-2.5 px-2 text-xs text-slate-500 dark:text-slate-400">${sug != null ? `<strong class="text-slate-700 dark:text-slate-200">${sug} pts</strong> · ` : ''}${esc(suggestion.reasons.get(l.id) || '')}</td>
                <td class="py-2.5 pl-2 text-right"><input type="number" min="0" step="0.5" value="${isCounted ? pts : 0}" data-role="points" class="input-field-tw h-9 text-sm w-24 text-right" oninput="window.onWeightsInput()" ${isCounted ? '' : 'disabled'}></td>
              </tr>`;
            }).join('') || '<tr><td colspan="4" class="py-6 text-center text-slate-400">El curso no tiene recursos todavía.</td></tr>'}
          </tbody>
        </table>
      </div>
      <div class="mt-4 flex items-center justify-between gap-3 flex-wrap">
        <p id="weights-total" class="text-sm font-bold"></p>
        <div class="flex gap-2 flex-wrap">
          <button class="btn-secondary-tw h-10 px-4 text-xs uppercase font-bold" onclick="window.applyWeightsPreset('suggestion')"><i class="fas fa-wand-magic-sparkles"></i> Usar sugerencia</button>
          <button class="btn-secondary-tw h-10 px-4 text-xs uppercase font-bold" onclick="window.applyWeightsPreset('equal')"><i class="fas fa-equals"></i> Partes iguales</button>
          <button id="btn-save-weights" class="btn-primary-tw h-10 px-5 text-xs uppercase font-bold" onclick="window.saveCourseWeights()"><i class="fas fa-check"></i> Aprobar ponderación</button>
        </div>
      </div>
      <p class="text-[0.65rem] text-slate-500 dark:text-slate-400 mt-3">Mientras no apruebes, la nota usa la sugerencia. Si después agregas o quitas recursos, o cambias lo que vale el curso, vuelve a revisar aquí.</p>
    </div>`;
  document.body.appendChild(modal);
  window.onWeightsInput();
};

function weightsRows() {
  return [...document.querySelectorAll('#course-weights-modal tr[data-lesson]')];
}

window.onWeightsInput = function onWeightsInput() {
  const st = window._weightsState; if (!st) return;
  const total = Number(st.course.weight ?? 100);
  let sum = 0;
  weightsRows().forEach(tr => {
    const counts = tr.querySelector('[data-role="counts"]').checked;
    const inp = tr.querySelector('[data-role="points"]');
    inp.disabled = !counts;
    if (counts) sum += Math.max(0, parseFloat(inp.value) || 0);
  });
  sum = Math.round(sum * 100) / 100;
  const ok = Math.abs(sum - total) < 0.01;
  const el = document.getElementById('weights-total');
  if (el) {
    el.className = `text-sm font-bold ${ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`;
    el.innerHTML = ok
      ? `<i class="fas fa-circle-check"></i> Suman ${sum} de ${total} puntos`
      : `<i class="fas fa-triangle-exclamation"></i> Suman ${sum} de ${total} puntos (${sum < total ? 'faltan ' + Math.round((total - sum) * 100) / 100 : 'sobran ' + Math.round((sum - total) * 100) / 100})`;
  }
  const btn = document.getElementById('btn-save-weights');
  if (btn) btn.disabled = !ok;
};

window.applyWeightsPreset = function applyWeightsPreset(kind) {
  const st = window._weightsState; if (!st) return;
  const total = Number(st.course.weight ?? 100);
  if (kind === 'suggestion') {
    weightsRows().forEach(tr => {
      const id = tr.dataset.lesson;
      const counts = st.suggestion.counted.has(id);
      tr.querySelector('[data-role="counts"]').checked = counts;
      tr.querySelector('[data-role="points"]').value = counts ? (st.suggestion.points.get(id) || 0) : 0;
    });
  } else {
    const countedRows = weightsRows().filter(tr => tr.querySelector('[data-role="counts"]').checked);
    const parts = splitPoints(total, countedRows.map(() => 1));
    weightsRows().forEach(tr => { if (!tr.querySelector('[data-role="counts"]').checked) tr.querySelector('[data-role="points"]').value = 0; });
    countedRows.forEach((tr, i) => { tr.querySelector('[data-role="points"]').value = parts[i]; });
  }
  window.onWeightsInput();
};

window.saveCourseWeights = async function saveCourseWeights() {
  const st = window._weightsState; if (!st) return;
  const items = weightsRows().map(tr => ({
    lesson_id: tr.dataset.lesson,
    counts: tr.querySelector('[data-role="counts"]').checked,
    points: Math.max(0, parseFloat(tr.querySelector('[data-role="points"]').value) || 0),
  }));
  const btn = document.getElementById('btn-save-weights');
  if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>'; }
  const { error } = await window._supabase.rpc('set_course_resource_points', { p_course: st.course.id, p_items: items });
  if (error) {
    const missing = error.code === 'PGRST202' || /could not find the function/i.test(error.message || '');
    window.showToast('<i class="fas fa-circle-xmark"></i> ' + (missing ? 'Falta actualizar la base de datos (migrations/course-resource-weights.sql). Avisa al administrador.' : window.friendlyErrorText?.(error) || error.message), 'error');
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-check"></i> Aprobar ponderación'; }
    return;
  }
  window.showToast('<i class="fas fa-circle-check"></i> Ponderación aprobada. Las notas del curso ya la usan.', 'success');
  document.getElementById('course-weights-modal')?.remove();
};

// ================================================
// GESTIONAR RECURSOS DE UN CURSO (docente)
// ================================================
window.openCourseManager = async function openCourseManager(courseId) {
  const { data: course, error: courseErr } = await window._supabase.from('courses').select('*, schools(name)').eq('id', courseId).single();
  if (courseErr || !course) return window.showToast('<i class="fas fa-circle-xmark"></i> No se pudo cargar el curso', 'error');

  const { data: lessons } = await window._supabase.from('lessons').select('*').eq('course_id', courseId).order('order_index', { ascending: true });

  window._managingCourse = course;
  window._managingCourseLessons = lessons || [];

  const modal = document.createElement('div');
  modal.id = 'course-manager-modal';
  modal.className = 'fixed inset-0 z-[200] flex items-center justify-center p-6 bg-slate-950/80 backdrop-blur-sm animate-fadeIn';
  modal.innerHTML = `
    <div class="glass-card w-full max-w-2xl max-h-[85vh] flex flex-col p-8 shadow-2xl animate-slideUp">
      <div class="flex justify-between items-start mb-6">
        <div>
          <h2 class="text-lg font-bold text-slate-800 dark:text-white uppercase tracking-tighter">${window.sanitizeInput(course.title)}</h2>
          <p class="text-xs text-slate-400 mt-1">${window.sanitizeInput(course.schools?.name || course.school_code)} · ${window.sanitizeInput(course.grade)} ${window.sanitizeInput(course.section)}</p>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <button class="h-8 px-3 rounded-lg bg-primary/10 text-primary hover:bg-primary hover:text-white text-[0.6rem] font-black uppercase transition-all" onclick="window.openCourseWeightsModal('${course.id}')" title="Cuántos puntos vale cada recurso"><i class="fas fa-scale-balanced"></i> Ponderación</button>
          ${course.is_shared ? `<button class="h-8 px-3 rounded-lg bg-rose-50 dark:bg-rose-900/20 text-rose-500 hover:bg-rose-500 hover:text-white text-[0.6rem] font-black uppercase transition-all" onclick="window.openCourseFeedbackInbox('${course.id}', '${window.sanitizeAttr(course.title)}')"><i class="fas fa-heart"></i> Feedback</button>` : ''}
          <button class="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-400 hover:text-rose-500 transition-colors flex items-center justify-center shrink-0" onclick="this.closest('.fixed').remove()"><i class="fas fa-times"></i></button>
        </div>
      </div>
      <div id="course-resources-list" class="space-y-3 overflow-y-auto custom-scrollbar mb-6"></div>
      <button class="btn-primary-tw h-11 text-xs uppercase font-bold shrink-0" onclick="window.openAddResourceModal('${courseId}')"><i class="fas fa-plus"></i> Agregar Recurso</button>
    </div>
  `;
  document.body.appendChild(modal);
  window.renderCourseResourcesList();
}

window.renderCourseResourcesList = function renderCourseResourcesList() {
  const listEl = document.getElementById('course-resources-list');
  if (!listEl) return;
  const lessons = window._managingCourseLessons || [];

  const course = window._managingCourse;
  const hasGraded = lessons.some(l => LESSON_TYPES_WITH_GRADE.has(l.content_type));
  const warnMissingGraded = !hasGraded && course?.created_at >= GRADED_REQUIREMENT_SINCE;
  const warningHtml = warnMissingGraded ? `
    <div class="glass-card p-4 mb-3 border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400 text-xs flex items-start gap-2">
      <i class="fas fa-triangle-exclamation mt-0.5"></i>
      <span>Este curso todavía no tiene ninguna actividad con nota (Quiz, H5P o SCORM) -- vale <strong>0 puntos</strong> hasta que agregues una. Agrega al menos un cuestionario final.</span>
    </div>` : '';

  if (!lessons.length) {
    listEl.innerHTML = warningHtml + '<div class="glass-card p-8 text-center text-slate-400 text-sm">Todavía no agregaste recursos. Los alumnos verán este curso vacío.</div>';
    return;
  }

  listEl.innerHTML = warningHtml + lessons.map((l, i) => `
    <div class="glass-card p-3 flex flex-col sm:flex-row sm:items-center gap-3">
      <div class="flex items-center gap-3 min-w-0">
        <span class="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center text-xs font-black shrink-0">${i + 1}</span>
        <div class="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0"><i class="fas ${LESSON_TYPE_ICON[l.content_type]}"></i></div>
        <div class="min-w-0 flex-1">
          <h4 class="text-sm font-bold text-slate-800 dark:text-white truncate">${window.sanitizeInput(l.title)}</h4>
          <p class="text-[0.65rem] text-slate-400">${LESSON_TYPE_LABEL[l.content_type]}${l.audience === 'docente' ? ' · <span class="text-amber-500 font-bold"><i class="fas fa-lock"></i> Solo docentes</span>' : ''}</p>
        </div>
      </div>
      <div class="flex items-center gap-2 justify-end sm:justify-start shrink-0">
        <button class="w-7 h-7 rounded-lg bg-slate-50 dark:bg-slate-800 text-slate-400 hover:text-primary transition-colors flex items-center justify-center shrink-0" onclick="window.previewCourseResource('${l.id}')" title="Ver recurso"><i class="fas fa-eye text-[0.65rem]"></i></button>
        ${resourceDownloadUrl(l) ? `<a href="${resourceDownloadUrl(l)}" class="w-7 h-7 rounded-lg bg-slate-50 dark:bg-slate-800 text-slate-400 hover:text-primary transition-colors flex items-center justify-center shrink-0" title="Descargar archivo"><i class="fas fa-download text-[0.65rem]"></i></a>`
          : resourceIsPackage(l) ? `<button class="w-7 h-7 rounded-lg bg-slate-50 dark:bg-slate-800 text-slate-400 hover:text-primary transition-colors flex items-center justify-center shrink-0" onclick="window.downloadCoursePackage('${l.id}', this)" title="Descargar paquete (.zip)"><i class="fas fa-download text-[0.65rem]"></i></button>`
          : ''}
        <button class="w-7 h-7 rounded-lg bg-slate-50 dark:bg-slate-800 text-slate-400 hover:text-primary transition-colors flex items-center justify-center shrink-0 ${i === 0 ? 'opacity-30 pointer-events-none' : ''}" onclick="window.moveCourseResource('${l.id}', -1)"><i class="fas fa-arrow-up text-[0.65rem]"></i></button>
        <button class="w-7 h-7 rounded-lg bg-slate-50 dark:bg-slate-800 text-slate-400 hover:text-primary transition-colors flex items-center justify-center shrink-0 ${i === lessons.length - 1 ? 'opacity-30 pointer-events-none' : ''}" onclick="window.moveCourseResource('${l.id}', 1)"><i class="fas fa-arrow-down text-[0.65rem]"></i></button>
        <button class="w-7 h-7 rounded-lg bg-slate-50 dark:bg-slate-800 text-slate-400 hover:text-primary transition-colors flex items-center justify-center shrink-0" onclick="window.openAddResourceModal('${window._managingCourse.id}', '${l.id}')"><i class="fas fa-pen text-[0.6rem]"></i></button>
        <button class="w-7 h-7 rounded-lg bg-slate-50 dark:bg-slate-800 text-slate-400 hover:text-rose-500 transition-colors flex items-center justify-center shrink-0" onclick="window.deleteCourseResource('${l.id}')"><i class="fas fa-trash-alt text-[0.6rem]"></i></button>
      </div>
    </div>
  `).join('');
}

// Vista rápida de solo lectura para el docente -- antes solo podía editar
// título/orden del recurso sin nunca ver realmente el contenido (video,
// H5P, PDF...) sin tener que entrar como si fuera alumno.
window.previewCourseResource = function previewCourseResource(lessonId) {
  const lesson = (window._managingCourseLessons || []).find(l => l.id === lessonId);
  if (!lesson) return;

  window.stopH5PSession?.();

  const sanitizeInput = window.sanitizeInput || ((v) => v);

  let mediaHtml = '';
  if (lesson.content_type === 'video') {
    const ytMatch = lesson.content_url?.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/))([a-zA-Z0-9_-]{6,})/);
    mediaHtml = ytMatch
      ? `<iframe class="w-full aspect-video rounded-xl" src="https://www.youtube.com/embed/${ytMatch[1]}" frameborder="0" allowfullscreen></iframe>`
      : `<video class="w-full rounded-xl" src="${window.safeUrl(lesson.content_url)}" controls></video>`;
  } else if (lesson.content_type === 'pdf') {
    mediaHtml = pdfViewerHtml(lesson.content_url);
  } else if (lesson.content_type === 'image') {
    mediaHtml = `<img src="${window.safeUrl(lesson.content_url)}" class="w-full rounded-xl">`;
  } else if (lesson.content_type === 'tinkercad') {
    // Tinkercad manda X-Frame-Options: sameorigin en casi todas sus páginas
    // (solo el link especial de "Insertar" a veces lo evita, y es difícil
    // de encontrar en la UI actual) -- en vez de pelear con el iframe, se
    // abre el diseño en pestaña nueva con el link normal que el docente
    // ya tiene a mano.
    mediaHtml = `
      <div class="w-full rounded-xl border border-slate-200 dark:border-slate-700 p-10 flex flex-col items-center gap-4 text-center">
        <i class="fas fa-microchip text-4xl text-primary"></i>
        <p class="text-sm text-slate-500 dark:text-slate-400">Este recurso abre el diseño de Tinkercad en una pestaña nueva.</p>
        <a href="${window.safeUrl(lesson.content_url)}" target="_blank" rel="noopener" class="btn-primary-tw h-11 px-6 text-xs uppercase font-bold"><i class="fas fa-up-right-from-square"></i> Abrir en Tinkercad</a>
      </div>`;
  } else if (lesson.content_type === 'scorm' || lesson.content_type === 'html5') {
    // Ver comentario en selectCourseResource() -- srcdoc en vez de src=""
    // evita que Supabase pise el Content-Type a text/plain en la navegación.
    mediaHtml = `<iframe id="teacher-preview-frame" class="w-full h-[60vh] rounded-xl border border-slate-200 dark:border-slate-700"></iframe>`;
  } else if (lesson.content_type === 'h5p') {
    mediaHtml = `<div id="h5p-preview-container" class="w-full min-h-[50vh]"></div>`;
  } else if (lesson.content_type === 'quiz') {
    const qs = lesson.quiz_data || [];
    mediaHtml = `<div class="space-y-4 text-left">${qs.map((q, i) => `
      <div class="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
        <p class="font-bold text-sm text-slate-800 dark:text-white mb-2">${i + 1}. ${sanitizeInput(q.question)} <span class="text-[0.6rem] text-slate-400 uppercase">(${QUIZ_QUESTION_TYPE_LABEL[q.type]})</span></p>
        ${q.type === 'mc' ? q.options.map((opt, oi) => `<p class="text-xs ${oi === q.correctIndex ? 'text-emerald-500 font-bold' : 'text-slate-500'} pl-3">${oi === q.correctIndex ? '✓' : '·'} ${sanitizeInput(opt)}</p>`).join('') : ''}
        ${q.type === 'tf' ? `<p class="text-xs text-emerald-500 font-bold pl-3">✓ ${q.correctBool ? 'Verdadero' : 'Falso'}</p>` : ''}
        ${q.type === 'number' ? `<p class="text-xs text-emerald-500 font-bold pl-3">✓ ${q.correctNumber} (± ${q.tolerance || 0})</p>` : ''}
        ${q.type === 'range' ? `<p class="text-xs text-emerald-500 font-bold pl-3">✓ Entre ${q.min} y ${q.max}</p>` : ''}
        ${q.type === 'text' ? `<p class="text-xs text-slate-400 pl-3">Respuesta abierta -- se califica manual</p>` : ''}
      </div>
    `).join('') || '<p class="text-slate-400 text-sm">Este quiz todavía no tiene preguntas.</p>'}</div>`;
  }

  document.getElementById('course-resource-preview-modal')?.remove();
  const modal = document.createElement('div');
  modal.id = 'course-resource-preview-modal';
  modal.className = 'fixed inset-0 z-[220] flex items-center justify-center p-4 bg-slate-950/90 backdrop-blur-sm animate-fadeIn';
  modal.innerHTML = `
    <div class="glass-card w-full max-w-2xl max-h-[90vh] flex flex-col p-0 overflow-hidden shadow-2xl animate-slideUp bg-white dark:bg-slate-900">
      <div class="p-5 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center shrink-0">
        <div>
          <h3 class="text-sm font-black text-slate-800 dark:text-white">${sanitizeInput(lesson.title)}</h3>
          <p class="text-[0.6rem] text-slate-400 uppercase">${LESSON_TYPE_LABEL[lesson.content_type]} · Vista previa docente</p>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          ${resourceDownloadUrl(lesson) ? `<a href="${resourceDownloadUrl(lesson)}" class="h-9 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-primary flex items-center gap-2 text-[0.65rem] font-black uppercase"><i class="fas fa-download"></i> Descargar</a>`
            : resourceIsPackage(lesson) ? `<button class="h-9 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-primary flex items-center gap-2 text-[0.65rem] font-black uppercase" onclick="window.downloadCoursePackage('${lesson.id}', this)"><i class="fas fa-download"></i> Descargar .zip</button>`
            : ''}
          <button class="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-400 hover:text-rose-500 flex items-center justify-center" onclick="this.closest('.fixed').remove()"><i class="fas fa-times"></i></button>
        </div>
      </div>
      <div class="flex-1 overflow-y-auto custom-scrollbar p-5">
        ${mediaHtml || '<p class="text-slate-400 text-sm text-center py-10">No hay contenido para previsualizar.</p>'}
        <div id="teacher-resource-comments" class="border-t border-slate-100 dark:border-slate-800 mt-5 pt-5"></div>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  window.addResourceFullscreenButton?.(modal.querySelector('.overflow-y-auto'), lesson.content_type);
  window.loadTeacherResourceComments(lessonId);

  if (lesson.content_type === 'scorm' || lesson.content_type === 'html5') {
    window.loadIframeViaFetch('teacher-preview-frame', lesson.content_url, lesson.id);
  } else if (lesson.content_type === 'h5p') {
    // Mismo reproductor aislado que el alumno, pero sin escuchar notas --
    // es solo vista previa, no crea lesson_completions.
    const container = document.getElementById('h5p-preview-container');
    if (!container) return;
    const frame = document.createElement('iframe');
    frame.src = `${h5pVendorUrl('player.html')}?json=${encodeURIComponent(lesson.content_url.replace(/\/$/, ''))}`;
    frame.title = lesson.title || 'Actividad interactiva (H5P)';
    frame.setAttribute('allow', 'fullscreen; autoplay');
    frame.allowFullscreen = true;
    frame.style.cssText = 'width:100%;border:0;display:block;min-height:320px;';
    container.innerHTML = '';
    container.appendChild(frame);

    if (window._h5pPreviewHandler) window.removeEventListener('message', window._h5pPreviewHandler);
    window._h5pPreviewHandler = (event) => {
      if (event.origin !== window.location.origin || event.source !== frame.contentWindow) return;
      const msg = event.data;
      if (msg?.source !== 'px-h5p') return;
      if (msg.type === 'height' && msg.height > 0) frame.style.height = `${Math.ceil(msg.height)}px`;
      if (msg.type === 'error') container.innerHTML = '<p class="text-rose-500 text-sm text-center py-10">No se pudo cargar el contenido H5P.</p>';
    };
    window.addEventListener('message', window._h5pPreviewHandler);
  }
}

// Comentarios de equipo (docente) -- el docente elige qué equipo mirar
// porque cada hilo de comentarios está anclado a (recurso, equipo).
window.loadTeacherResourceComments = async function loadTeacherResourceComments(lessonId) {
  const course = window._managingCourse;
  const panel = document.getElementById('teacher-resource-comments');
  if (!panel || !course) return;
  const sanitizeInput = window.sanitizeInput || ((v) => v);

  const { data: groups } = await window._supabase.from('groups').select('id, name')
    .eq('school_code', course.school_code).eq('grade', course.grade).eq('section', course.section)
    .order('name');

  panel.innerHTML = `
    <h4 class="text-xs font-black uppercase text-slate-400 tracking-widest mb-2"><i class="fas fa-comments"></i> Comentarios por equipo</h4>
    ${!groups?.length ? '<p class="text-xs text-slate-400">No hay equipos en esta clase todavía.</p>' : `
      <select id="teacher-comment-group" class="input-field-tw h-9 text-xs mb-2" onchange="window.loadTeacherCommentsForGroup('${lessonId}')">
        ${groups.map(g => `<option value="${g.id}">${sanitizeInput(g.name)}</option>`).join('')}
      </select>
      <div id="teacher-comments-list" class="space-y-2 max-h-52 overflow-y-auto custom-scrollbar mb-2 pr-1"></div>
      <div class="flex gap-2">
        <input id="teacher-comment-input" class="input-field-tw h-9 text-sm flex-1" placeholder="Escribe un comentario...">
        <button class="btn-primary-tw h-9 px-4 text-xs uppercase font-bold shrink-0" onclick="window.postTeacherResourceComment('${lessonId}')"><i class="fas fa-paper-plane"></i></button>
      </div>
    `}
  `;
  if (groups?.length) window.loadTeacherCommentsForGroup(lessonId);
};

window.loadTeacherCommentsForGroup = async function loadTeacherCommentsForGroup(lessonId) {
  const groupId = document.getElementById('teacher-comment-group')?.value;
  const list = document.getElementById('teacher-comments-list');
  if (!list || !groupId) return;

  const { data: comments } = await window._supabase.from('resource_comments').select('*')
    .eq('lesson_id', lessonId).eq('group_id', groupId).order('created_at', { ascending: true });

  const ids = (comments || []).map(c => c.id);
  let likes = [];
  if (ids.length) {
    const { data } = await window._supabase.from('resource_comment_likes').select('comment_id, user_id').in('comment_id', ids);
    likes = data || [];
  }

  list.innerHTML = window.buildResourceCommentsHtml(comments || [], likes, {
    likeFn: (id, liked) => `window.toggleTeacherCommentLike('${lessonId}', '${id}', ${liked})`,
    replyFn: (id) => `window.postTeacherResourceComment('${lessonId}', '${id}')`,
  });
};

window.postTeacherResourceComment = async function postTeacherResourceComment(lessonId, parentId) {
  const groupId = document.getElementById('teacher-comment-group')?.value;
  const inputId = parentId ? `reply-input-${parentId}` : 'teacher-comment-input';
  const input = document.getElementById(inputId);
  if (!input || !groupId) return;
  const content = input.value.trim();
  if (!content) return;
  const userData = window.userData || {};

  const { error } = await window._supabase.from('resource_comments').insert({
    lesson_id: lessonId,
    group_id: groupId,
    parent_id: parentId || null,
    author_id: window.currentUser.id,
    author_name: userData.full_name || 'Docente',
    author_role: window.userRole,
    content,
  });

  if (error) {
    const msg = error.message.includes('CONTENIDO_INAPROPIADO') ? 'Ese comentario tiene lenguaje no permitido' : error.message;
    return window.showToast('<i class="fas fa-circle-xmark"></i> ' + msg, 'error');
  }
  window.loadTeacherCommentsForGroup(lessonId);
};

window.toggleTeacherCommentLike = async function toggleTeacherCommentLike(lessonId, commentId, likedByMe) {
  const userId = window.currentUser.id;
  if (likedByMe) {
    await window._supabase.from('resource_comment_likes').delete().eq('comment_id', commentId).eq('user_id', userId);
  } else {
    const { error } = await window._supabase.from('resource_comment_likes').insert({ comment_id: commentId, user_id: userId });
    if (error) return window.showToast('<i class="fas fa-circle-xmark"></i> ' + error.message, 'error');
    window.checkCommentAuthorBadges?.(commentId);
  }
  window.loadTeacherCommentsForGroup(lessonId);
};

window.moveCourseResource = async function moveCourseResource(lessonId, direction) {
  const lessons = window._managingCourseLessons || [];
  const idx = lessons.findIndex(l => l.id === lessonId);
  const swapIdx = idx + direction;
  if (idx < 0 || swapIdx < 0 || swapIdx >= lessons.length) return;

  const a = lessons[idx], b = lessons[swapIdx];
  const aOrder = a.order_index, bOrder = b.order_index;
  await Promise.all([
    window._supabase.from('lessons').update({ order_index: bOrder }).eq('id', a.id),
    window._supabase.from('lessons').update({ order_index: aOrder }).eq('id', b.id),
  ]);
  [lessons[idx], lessons[swapIdx]] = [lessons[swapIdx], lessons[idx]];
  window.renderCourseResourcesList();
}

window.deleteCourseResource = async function deleteCourseResource(lessonId) {
  if (!confirm('¿Eliminar este recurso del curso?')) return;
  const { data: lesson } = await window._supabase.from('lessons').select('content_path').eq('id', lessonId).maybeSingle();
  const { error } = await window._supabase.from('lessons').delete().eq('id', lessonId);
  if (error) return window.showToast('<i class="fas fa-circle-xmark"></i> ' + error.message, 'error');
  await cleanupLessonStorageIfOrphaned(lesson?.content_path);
  window._managingCourseLessons = (window._managingCourseLessons || []).filter(l => l.id !== lessonId);
  window.renderCourseResourcesList();
  window.showToast('<i class="fas fa-trash-alt"></i> Recurso eliminado', 'success');
}

// ================================================
// AGREGAR / EDITAR RECURSO (lección individual dentro de un curso)
// ================================================
const SINGLEFILE_ACCEPT_BY_TYPE = { video: 'video/*', pdf: 'application/pdf', image: 'image/*' };

window.openAddResourceModal = function openAddResourceModal(courseId, editLessonId) {
  const editing = editLessonId ? (window._managingCourseLessons || []).find(l => l.id === editLessonId) : null;
  const isZip = editing ? ZIP_RESOURCE_TYPES.has(editing.content_type) : false;
  const isQuiz = editing ? editing.content_type === 'quiz' : false;
  const isFileType = isZip; // el quiz no usa URL/archivo, tiene su propio builder

  window._quizBuilderQuestions = isQuiz ? (editing.quiz_data || []).map(q => ({ ...q, _id: crypto.randomUUID() })) : [];

  const modal = document.createElement('div');
  modal.className = 'fixed inset-0 z-[210] bg-slate-950/80 backdrop-blur-sm animate-fadeIn overflow-y-auto overscroll-contain';
  modal.innerHTML = `
    <div class="min-h-full flex items-center justify-center p-6">
    <div class="glass-card w-full max-w-lg p-8 shadow-2xl animate-slideUp my-6">
      <h2 class="text-lg font-bold text-slate-800 dark:text-white uppercase tracking-tighter mb-6"><i class="fas fa-file-circle-plus text-primary mr-2"></i> ${editing ? 'Editar Recurso' : 'Nuevo Recurso'}</h2>
      <div class="space-y-4">
        <div>
          <label class="text-[0.6rem] font-bold uppercase text-slate-400 tracking-widest mb-1.5 block">Título *</label>
          <input type="text" id="resource-title" class="input-field-tw h-11 text-sm" value="${editing ? window.sanitizeAttr(editing.title) : ''}">
        </div>
        <div>
          <label class="text-[0.6rem] font-bold uppercase text-slate-400 tracking-widest mb-1.5 block">¿Quién lo ve?</label>
          <select id="resource-audience" class="input-field-tw h-11 text-sm">
            <option value="estudiante" ${(!editing || editing.audience !== 'docente') ? 'selected' : ''}>Estudiantes</option>
            <option value="docente" ${editing?.audience === 'docente' ? 'selected' : ''}>Solo docentes (guía, rúbrica, material de apoyo)</option>
          </select>
        </div>
        ${editing ? `<input type="hidden" id="resource-type" value="${editing.content_type}">` : `
        <div>
          <label class="text-[0.6rem] font-bold uppercase text-slate-400 tracking-widest mb-1.5 block">Tipo</label>
          <select id="resource-type" class="input-field-tw h-11 text-sm" onchange="window.toggleResourceSourceField()">
            <option value="video">Video</option>
            <option value="pdf">PDF</option>
            <option value="image">Imagen</option>
            <option value="scorm">Actividad interactiva con nota (SCORM, archivo .zip)</option>
            <option value="h5p">Actividad interactiva con nota (H5P, archivo .zip)</option>
            <option value="html5">Aplicación web sin nota (HTML5, archivo .zip)</option>
            <option value="quiz">Cuestionario con nota (Quiz)</option>
            <option value="tinkercad">Diseño en Tinkercad (se abre en pestaña nueva)</option>
          </select>
        </div>
        <div id="resource-source-mode-wrap">
          <label class="text-[0.6rem] font-bold uppercase text-slate-400 tracking-widest mb-1.5 block">Origen</label>
          <select id="resource-source-mode" class="input-field-tw h-11 text-sm" onchange="window.toggleResourceSourceField()">
            <option value="url">Link (YouTube, Drive con acceso público, etc.)</option>
            <option value="file">Subir archivo (funciona offline, no depende de un link externo)</option>
          </select>
        </div>`}
        <div id="resource-source-url-wrap" class="${isFileType || isQuiz ? 'hidden' : ''}">
          <label class="text-[0.6rem] font-bold uppercase text-slate-400 tracking-widest mb-1.5 block">URL *</label>
          <input type="text" id="resource-url" placeholder="https://..." class="input-field-tw h-11 text-sm" value="${editing && !isFileType && !isQuiz ? window.sanitizeAttr(editing.content_url || '') : ''}">
        </div>
        ${editing && isZip ? '<p class="text-[0.65rem] text-slate-400"><i class="fas fa-circle-info"></i> El archivo del paquete no se puede reemplazar acá -- borra el recurso y crea uno nuevo si necesitas subir otro paquete.</p>' : !isQuiz ? `
        <div id="resource-source-singlefile-wrap" class="hidden">
          <label class="text-[0.6rem] font-bold uppercase text-slate-400 tracking-widest mb-1.5 block">Archivo *</label>
          <input type="file" id="resource-single-file" class="input-field-tw text-sm py-2.5">
          <p id="resource-single-upload-progress" class="text-[0.65rem] text-slate-400 mt-2 hidden"></p>
        </div>
        <div id="resource-source-file-wrap" class="hidden">
          <label class="text-[0.6rem] font-bold uppercase text-slate-400 tracking-widest mb-1.5 block">Archivo .zip *</label>
          <input type="file" id="resource-file" class="input-field-tw text-sm py-2.5">
          <p class="text-[0.65rem] text-slate-400 mt-1">Aceptamos .zip y .h5p (es el mismo formato).</p>
          <p id="resource-upload-progress" class="text-[0.65rem] text-slate-400 mt-2 hidden"></p>
        </div>` : ''}
        <div id="resource-quiz-builder-wrap" class="${isQuiz ? '' : 'hidden'} space-y-3">
          <div id="quiz-builder-list" class="space-y-3"></div>
          <div class="grid grid-cols-2 gap-2">
            ${Object.entries(QUIZ_QUESTION_TYPE_LABEL).map(([type, label]) => `
              <button type="button" class="btn-secondary-tw h-10 text-[0.65rem] uppercase font-bold" onclick="window.addQuizQuestion('${type}')"><i class="fas fa-plus"></i> ${label}</button>
            `).join('')}
          </div>
          <details class="rounded-xl border border-slate-100 dark:border-slate-800 p-4">
            <summary class="cursor-pointer text-[0.65rem] font-black uppercase tracking-widest text-slate-500"><i class="fas fa-file-import"></i> Importar preguntas desde un archivo JSON</summary>
            <div class="space-y-3 mt-3">
              <p class="text-[0.65rem] text-slate-400">Sube un archivo <strong>.json</strong> o pega su contenido. Las preguntas se agregan al final de las que ya tienes y puedes revisarlas antes de guardar. Si una pregunta tiene un error, no se importa ninguna y te decimos cuál arreglar.</p>
              <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <label class="btn-secondary-tw h-10 text-[0.65rem] uppercase font-bold flex items-center justify-center gap-2 cursor-pointer">
                  <i class="fas fa-upload"></i> Elegir archivo
                  <input type="file" id="quiz-json-file" accept=".json,application/json" class="hidden" onchange="window.importQuizJsonFile(this)">
                </label>
                <button type="button" class="btn-secondary-tw h-10 text-[0.65rem] uppercase font-bold" onclick="window.downloadQuizJsonExample()"><i class="fas fa-download"></i> Descargar ejemplo</button>
                <button type="button" class="btn-secondary-tw h-10 text-[0.65rem] uppercase font-bold" onclick="window.copyQuizJsonAiPrompt()"><i class="fas fa-robot"></i> Instrucciones para IA</button>
              </div>
              <textarea id="quiz-json-text" rows="5" class="input-field-tw text-xs font-mono" placeholder='O pega aquí el JSON, por ejemplo: { "preguntas": [ { "tipo": "tf", "pregunta": "...", "correcta": true } ] }'></textarea>
              <button type="button" class="btn-primary-tw h-10 px-5 text-[0.65rem] uppercase font-bold" onclick="window.importQuizJsonText()"><i class="fas fa-plus"></i> Agregar preguntas pegadas</button>
              <div id="quiz-json-result" aria-live="polite"></div>
            </div>
          </details>
        </div>
      </div>
      <div class="flex gap-3 mt-8">
        <button class="btn-secondary-tw flex-1 h-11 text-xs uppercase font-bold" onclick="this.closest('.fixed').remove()">Cancelar</button>
        <button class="btn-primary-tw flex-1 h-11 text-xs uppercase font-bold" id="btn-save-resource" onclick="window.saveResource('${courseId}', '${editing ? editing.id : ''}')">${editing ? 'Guardar Cambios' : 'Agregar'}</button>
      </div>
    </div>
    </div>
  `;
  document.body.appendChild(modal);
  if (isQuiz) window.renderQuizBuilder();
  if (!editing) {
    attachFormDraftAutosave(modal, `px_draft_resource_${courseId}`, ['resource-title', 'resource-url', 'resource-type', 'resource-source-mode']);
    window.toggleResourceSourceField();
  }
}

window.toggleResourceSourceField = function toggleResourceSourceField() {
  const type = document.getElementById('resource-type')?.value;
  const isZipType = ZIP_RESOURCE_TYPES.has(type);
  const isQuiz = type === 'quiz';
  const sourceMode = document.getElementById('resource-source-mode')?.value || 'url';

  document.getElementById('resource-source-mode-wrap')?.classList.toggle('hidden', isZipType || isQuiz);
  document.getElementById('resource-source-file-wrap')?.classList.toggle('hidden', !isZipType);
  document.getElementById('resource-quiz-builder-wrap')?.classList.toggle('hidden', !isQuiz);
  if (isQuiz) window.renderQuizBuilder();

  const showUrl = !isZipType && !isQuiz && sourceMode === 'url';
  const showSingleFile = !isZipType && !isQuiz && sourceMode === 'file';
  document.getElementById('resource-source-url-wrap')?.classList.toggle('hidden', !showUrl);
  document.getElementById('resource-source-singlefile-wrap')?.classList.toggle('hidden', !showSingleFile);

  const singleFileInput = document.getElementById('resource-single-file');
  if (singleFileInput) singleFileInput.accept = SINGLEFILE_ACCEPT_BY_TYPE[type] || '';
}

// ================================================
// QUIZ BUILDER -- preguntas de opción múltiple, V/F, número, rango y texto
// ================================================
window.addQuizQuestion = function addQuizQuestion(type) {
  const q = { _id: crypto.randomUUID(), type, question: '' };
  if (type === 'mc') { q.options = ['', '']; q.correctIndex = 0; }
  if (type === 'tf') { q.correctBool = true; }
  if (type === 'number') { q.correctNumber = 0; q.tolerance = 0; }
  if (type === 'range') { q.min = 0; q.max = 10; }
  window._quizBuilderQuestions.push(q);
  window.renderQuizBuilder();
}

window.removeQuizQuestion = function removeQuizQuestion(id) {
  window._quizBuilderQuestions = window._quizBuilderQuestions.filter(q => q._id !== id);
  window.renderQuizBuilder();
}

window.updateQuizQuestionField = function updateQuizQuestionField(id, field, value) {
  const q = window._quizBuilderQuestions.find(q => q._id === id);
  if (q) q[field] = value;
}

window.updateQuizOption = function updateQuizOption(id, optIndex, value) {
  const q = window._quizBuilderQuestions.find(q => q._id === id);
  if (q) q.options[optIndex] = value;
}

window.addQuizOption = function addQuizOption(id) {
  const q = window._quizBuilderQuestions.find(q => q._id === id);
  if (q) { q.options.push(''); window.renderQuizBuilder(); }
}

window.renderQuizBuilder = function renderQuizBuilder() {
  const list = document.getElementById('quiz-builder-list');
  if (!list) return;
  const sanitizeAttr = window.sanitizeAttr || ((v) => v);
  list.innerHTML = (window._quizBuilderQuestions || []).map((q, i) => `
    <div class="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 space-y-2">
      <div class="flex justify-between items-center">
        <span class="text-[0.6rem] font-black uppercase text-slate-400 tracking-widest">${i + 1}. ${QUIZ_QUESTION_TYPE_LABEL[q.type]}</span>
        <button type="button" class="text-rose-500 hover:text-rose-600" onclick="window.removeQuizQuestion('${q._id}')"><i class="fas fa-trash-alt text-xs"></i></button>
      </div>
      <input type="text" class="input-field-tw h-10 text-sm" placeholder="Pregunta" value="${sanitizeAttr(q.question || '')}" onchange="window.updateQuizQuestionField('${q._id}', 'question', this.value)">
      ${q.type === 'mc' ? `
        <div class="space-y-1.5">
          ${q.options.map((opt, oi) => `
            <div class="flex items-center gap-2">
              <input type="radio" name="mc-correct-${q._id}" ${q.correctIndex === oi ? 'checked' : ''} onchange="window.updateQuizQuestionField('${q._id}', 'correctIndex', ${oi})">
              <input type="text" class="input-field-tw h-9 text-xs flex-1" placeholder="Opción ${oi + 1}" value="${sanitizeAttr(opt)}" onchange="window.updateQuizOption('${q._id}', ${oi}, this.value)">
            </div>
          `).join('')}
          <button type="button" class="text-[0.6rem] font-bold text-primary uppercase" onclick="window.addQuizOption('${q._id}')"><i class="fas fa-plus"></i> Agregar opción</button>
        </div>
      ` : ''}
      ${q.type === 'tf' ? `
        <select class="input-field-tw h-9 text-xs" onchange="window.updateQuizQuestionField('${q._id}', 'correctBool', this.value === 'true')">
          <option value="true" ${q.correctBool ? 'selected' : ''}>Verdadero</option>
          <option value="false" ${!q.correctBool ? 'selected' : ''}>Falso</option>
        </select>
      ` : ''}
      ${q.type === 'number' ? `
        <div class="grid grid-cols-2 gap-2">
          <div>
            <label class="text-[0.55rem] font-bold uppercase text-slate-400 tracking-wide mb-1 block">Respuesta correcta</label>
            <input type="number" class="input-field-tw h-9 text-xs" value="${q.correctNumber}" onchange="window.updateQuizQuestionField('${q._id}', 'correctNumber', parseFloat(this.value) || 0)">
          </div>
          <div>
            <label class="text-[0.55rem] font-bold uppercase text-slate-400 tracking-wide mb-1 block">Tolerancia (+/-)</label>
            <input type="number" class="input-field-tw h-9 text-xs" value="${q.tolerance}" onchange="window.updateQuizQuestionField('${q._id}', 'tolerance', parseFloat(this.value) || 0)">
          </div>
        </div>
        <p class="text-[0.6rem] text-slate-400 mt-1"><i class="fas fa-circle-info"></i> Deja tolerancia en 0 si solo aceptas la respuesta exacta.</p>
      ` : ''}
      ${q.type === 'range' ? `
        <div class="grid grid-cols-2 gap-2">
          <div>
            <label class="text-[0.55rem] font-bold uppercase text-slate-400 tracking-wide mb-1 block">Mínimo válido</label>
            <input type="number" class="input-field-tw h-9 text-xs" value="${q.min}" onchange="window.updateQuizQuestionField('${q._id}', 'min', parseFloat(this.value) || 0)">
          </div>
          <div>
            <label class="text-[0.55rem] font-bold uppercase text-slate-400 tracking-wide mb-1 block">Máximo válido</label>
            <input type="number" class="input-field-tw h-9 text-xs" value="${q.max}" onchange="window.updateQuizQuestionField('${q._id}', 'max', parseFloat(this.value) || 0)">
          </div>
        </div>
      ` : ''}
      ${q.type === 'text' ? `<p class="text-[0.6rem] text-slate-400"><i class="fas fa-circle-info"></i> Se califica manualmente -- no suma a la nota automática.</p>` : ''}
    </div>
  `).join('') || '<p class="text-[0.65rem] text-slate-400 text-center py-4">Agrega al menos una pregunta.</p>';
}

// ---- Importar preguntas desde JSON (formato y validación en js/quiz-import.js) ----
function showQuizImportResult(kind, lines) {
  const el = document.getElementById('quiz-json-result');
  if (!el) return;
  const esc = window.sanitizeInput || ((v) => v);
  const isOk = kind === 'ok';
  const MAX_SHOWN = 8;
  const items = lines.slice(0, MAX_SHOWN).map(l => `<li>${esc(l)}</li>`).join('');
  const more = lines.length > MAX_SHOWN ? `<li>...y ${lines.length - MAX_SHOWN} más.</li>` : '';
  el.innerHTML = `<div class="${isOk ? 'text-emerald-600' : 'text-rose-500'} text-[0.7rem] font-bold flex gap-2"><i class="fas ${isOk ? 'fa-circle-check' : 'fa-circle-xmark'} mt-0.5"></i><ul class="space-y-1 list-none">${items}${more}</ul></div>`;
}

// Devuelve true si se agregaron preguntas.
function applyQuizJsonImport(text) {
  if (!window.QuizImport) {
    showQuizImportResult('error', ['El importador todavía está cargando. Intenta de nuevo en unos segundos.']);
    return false;
  }
  if (text.includes('\uFFFD')) {
    showQuizImportResult('error', ['Las tildes del archivo se ven mal. Guárdalo como UTF-8 (en el Bloc de notas: Guardar como -> Codificación: UTF-8) y vuelve a subirlo.']);
    return false;
  }
  const { parse, limits } = window.QuizImport;
  const result = parse(text);
  if (result.errors.length) {
    showQuizImportResult('error', ['No se importó ninguna pregunta:', ...result.errors]);
    return false;
  }
  const current = window._quizBuilderQuestions || [];
  const total = current.length + result.questions.length;
  if (total > limits.maxQuestions) {
    showQuizImportResult('error', [`El cuestionario quedaría con ${total} preguntas y el máximo es ${limits.maxQuestions}.`]);
    return false;
  }
  result.questions.forEach(q => current.push({ ...q, _id: crypto.randomUUID() }));
  window._quizBuilderQuestions = current;
  window.renderQuizBuilder();
  const n = result.questions.length;
  const open = result.questions.filter(q => q.type === 'text').length;
  const msg = `Se agregaron ${n} pregunta${n === 1 ? '' : 's'}${open ? ` (${open} abierta${open === 1 ? '' : 's'}, sin nota automática)` : ''}. Revísalas arriba antes de guardar.`;
  showQuizImportResult('ok', [msg]);
  window.showToast(`<i class="fas fa-circle-check"></i> ${msg}`, 'success');
  return true;
}

window.importQuizJsonFile = async function importQuizJsonFile(input) {
  const file = input.files?.[0];
  input.value = ''; // permite volver a elegir el mismo archivo
  if (!file) return;
  const maxBytes = window.QuizImport?.limits.maxBytes || 1_000_000;
  if (file.size > maxBytes) return showQuizImportResult('error', ['El archivo es demasiado grande (máximo 1 MB).']);
  let text;
  try { text = await file.text(); } catch { return showQuizImportResult('error', ['No se pudo leer el archivo.']); }
  applyQuizJsonImport(text);
};

window.importQuizJsonText = function importQuizJsonText() {
  const box = document.getElementById('quiz-json-text');
  const text = box?.value || '';
  if (!text.trim()) return showQuizImportResult('error', ['Pega primero el JSON en el cuadro.']);
  if (applyQuizJsonImport(text)) box.value = '';
};

window.downloadQuizJsonExample = function downloadQuizJsonExample() {
  if (!window.QuizImport) return;
  const blob = new Blob([JSON.stringify(window.QuizImport.example, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'ejemplo-preguntas-quetzal.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

// Texto para pegar en un asistente de IA (ChatGPT, Gemini...) y que devuelva el JSON listo.
window.copyQuizJsonAiPrompt = async function copyQuizJsonAiPrompt() {
  const text = window.QuizImport?.aiPrompt || '';
  const done = () => window.showToast('<i class="fas fa-circle-check"></i> Instrucciones copiadas. Pégalas en tu asistente de IA y cambia [TEMA] y [GRADO].', 'success');
  try {
    await navigator.clipboard.writeText(text);
    return done();
  } catch { /* sin permiso o sin HTTPS: se usa el método clásico */ }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
  document.body.appendChild(ta);
  ta.select();
  let copied = false;
  try { copied = document.execCommand('copy'); } catch { }
  ta.remove();
  if (copied) done();
  else window.showToast('<i class="fas fa-circle-xmark"></i> No se pudo copiar. Descarga el ejemplo y úsalo como guía.', 'error');
};

// Supabase Storage rechaza ciertos caracteres en la key (dos puntos,
// espacios raros, etc.) -- nombres de archivo generados por el sistema
// (ej. "Escaneado el 27-07-2026, 6:12:19 p. m..pdf") los tienen.
function sanitizeStorageFilename(filename) {
  const lastDot = filename.lastIndexOf('.');
  const name = lastDot > 0 ? filename.slice(0, lastDot) : filename;
  const ext = lastDot > 0 ? filename.slice(lastDot) : '';
  return name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') + ext;
}

async function uploadSingleLessonFile(file, lessonId) {
  const contentType = window.getFileMimeType(file.name);
  const blob = new Blob([file], { type: contentType });
  const path = `lessons/${lessonId}/${sanitizeStorageFilename(file.name)}`;
  const { error } = await window._supabase.storage.from(LESSON_STORAGE_BUCKET).upload(path, blob, { upsert: true, contentType });
  if (error) throw new Error(`Error subiendo ${file.name}: ${error.message}`);
  const { data: { publicUrl } } = window._supabase.storage.from(LESSON_STORAGE_BUCKET).getPublicUrl(path);
  return { publicUrl, contentPath: `lessons/${lessonId}` };
}

function validateQuizQuestions(questions) {
  if (!questions?.length) return 'Agrega al menos una pregunta';
  for (const q of questions) {
    if (!q.question?.trim()) return 'Todas las preguntas necesitan un enunciado';
    if (q.type === 'mc' && (!q.options || q.options.filter(o => o.trim()).length < 2)) return 'Las preguntas de opción múltiple necesitan al menos 2 opciones';
  }
  return null;
}

window.saveResource = async function saveResource(courseId, editingId) {
  const title = document.getElementById('resource-title')?.value.trim();
  let content_type = document.getElementById('resource-type')?.value;
  const isZip = ZIP_RESOURCE_TYPES.has(content_type);
  const isQuiz = content_type === 'quiz';
  const isFileType = isZip || isQuiz;
  const sourceMode = document.getElementById('resource-source-mode')?.value || 'url';
  const isSingleFileUpload = !isFileType && sourceMode === 'file';
  const content_url = document.getElementById('resource-url')?.value.trim();
  const file = document.getElementById('resource-file')?.files?.[0];
  const singleFile = document.getElementById('resource-single-file')?.files?.[0];
  const btn = document.getElementById('btn-save-resource');
  const progressEl = document.getElementById('resource-upload-progress');

  if (!title) return window.showToast('<i class="fas fa-circle-xmark"></i> Ponle un título', 'error');
  if (!isFileType && !isSingleFileUpload && !content_url) return window.showToast('<i class="fas fa-circle-xmark"></i> Completa la URL', 'error');
  // Un link de curso se abre embebido (iframe) o directo en la pestaña del
  // alumno -- sin esto, una cuenta docente comprometida (o un error de
  // tipeo) podía apuntar a cualquier sitio, incluido uno de phishing
  // disfrazado de recurso de clase.
  if (!isFileType && !isSingleFileUpload && content_url && !window.isAllowedContentHost(content_url)) {
    return window.showToast('<i class="fas fa-circle-xmark"></i> Ese link no es de un sitio permitido (YouTube, Drive, Tinkercad o archivos subidos a la plataforma)', 'error');
  }
  if (isSingleFileUpload && !singleFile) return window.showToast('<i class="fas fa-circle-xmark"></i> Elige un archivo', 'error');
  if (isQuiz) {
    const quizErr = validateQuizQuestions(window._quizBuilderQuestions);
    if (quizErr) return window.showToast('<i class="fas fa-circle-xmark"></i> ' + quizErr, 'error');
  }

  btn.disabled = true;

  const course = window._managingCourse;

  const audience = document.getElementById('resource-audience')?.value === 'docente' ? 'docente' : 'estudiante';

  if (editingId) {
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Guardando...';
    const update = { title, audience };
    if (isQuiz) {
      update.quiz_data = window._quizBuilderQuestions.map(({ _id, ...q }) => q);
    } else if (!isZip) {
      update.content_url = content_url;
    }
    const { error } = await window._supabase.from('lessons').update(update).eq('id', editingId);
    if (error) {
      window.showToast('<i class="fas fa-circle-xmark"></i> ' + error.message, 'error');
      btn.disabled = false;
      btn.innerHTML = 'Guardar Cambios';
      return;
    }
    const idx = window._managingCourseLessons.findIndex(l => l.id === editingId);
    if (idx >= 0) Object.assign(window._managingCourseLessons[idx], update);
    window.showToast('<i class="fas fa-circle-check"></i> Recurso actualizado', 'success');
    document.querySelector('.fixed.z-\\[210\\]')?.remove();
    window.renderCourseResourcesList();
    return;
  }

  if (isZip && !file) return window.showToast('<i class="fas fa-circle-xmark"></i> Elige un archivo .zip', 'error');

  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Publicando...';

  try {
    const lessonId = crypto.randomUUID();
    let finalUrl = content_url;
    let contentPath = null;

    if (isSingleFileUpload) {
      btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Subiendo archivo...';
      const uploaded = await uploadSingleLessonFile(singleFile, lessonId);
      finalUrl = uploaded.publicUrl;
      contentPath = uploaded.contentPath;
    } else if (isZip) {
      if (progressEl) progressEl.classList.remove('hidden');
      contentPath = `lessons/${lessonId}`;
      const uploaded = await window.extractAndUploadPackage(file, contentPath, (msg) => {
        if (progressEl) progressEl.textContent = msg;
        btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> ${msg}`;
      });

      // Muchos exportadores (Genially, Lumi, etc.) empaquetan H5P DENTRO
      // de un SCORM real (traen imsmanifest.xml + SCORM_API_wrapper.js).
      // Se detecta el tipo real del paquete leyendo su contenido (manifiesto
      // > h5p.json > index.html) sin importar qué eligió el docente en el
      // dropdown -- evita que quede mal etiquetado y sin reproducirse.
      if (uploaded.packageType === 'scorm') {
        content_type = 'scorm';
        finalUrl = uploaded.entryUrl;
      } else if (uploaded.packageType === 'h5p') {
        content_type = 'h5p';
        finalUrl = uploaded.baseUrl; // H5P nativo necesita la carpeta base, no un archivo puntual
      } else if (uploaded.packageType === 'html5') {
        content_type = 'html5';
        finalUrl = uploaded.entryUrl;
      } else {
        throw new Error('No se encontró un archivo de entrada reconocible en el paquete (imsmanifest.xml, h5p.json o index.html).');
      }
    }

    const nextOrder = (window._managingCourseLessons || []).reduce((max, l) => Math.max(max, l.order_index), -1) + 1;

    const { data: newLesson, error } = await window._supabase.from('lessons').insert({
      id: lessonId,
      title,
      content_type,
      content_url: isQuiz ? null : finalUrl,
      content_path: contentPath,
      quiz_data: isQuiz ? window._quizBuilderQuestions.map(({ _id, ...q }) => q) : null,
      course_id: courseId,
      order_index: nextOrder,
      audience,
      school_code: course.school_code,
      grade: course.grade,
      section: course.section,
      created_by: window.currentUser.id,
    }).select().single();
    if (error) throw error;

    clearFormDraft(`px_draft_resource_${courseId}`);
    window.showToast('<i class="fas fa-circle-check"></i> Recurso agregado', 'success');
    document.querySelector('.fixed.z-\\[210\\]')?.remove();
    window._managingCourseLessons = [...(window._managingCourseLessons || []), newLesson];
    window.renderCourseResourcesList();
  } catch (err) {
    console.error('Error publicando recurso:', err);
    window.showToast('<i class="fas fa-circle-xmark"></i> ' + err.message, 'error');
    btn.disabled = false;
    btn.innerHTML = 'Agregar';
  }
}

const MIME_BY_EXT = {
  html: 'text/html', htm: 'text/html', js: 'application/javascript', mjs: 'application/javascript',
  css: 'text/css', json: 'application/json', xml: 'application/xml',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav',
  mp4: 'video/mp4', webm: 'video/webm',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', eot: 'application/vnd.ms-fontobject',
  pdf: 'application/pdf', txt: 'text/plain',
};

window.getFileMimeType = function getFileMimeType(filename) {
  const ext = filename.split('.').pop().toLowerCase();
  return MIME_BY_EXT[ext] || 'application/octet-stream';
}

// Descomprime un .zip en el navegador (JSZip) y sube cada archivo al
// bucket de Storage bajo basePath. Devuelve la URL pública de la carpeta
// base y, si existe un imsmanifest.xml (SCORM), la URL del archivo de
// entrada que ese manifiesto declara.
window.extractAndUploadPackage = async function extractAndUploadPackage(file, basePath, onProgress) {
  await window.loadLib('jszip');
  const zip = await JSZip.loadAsync(file);
  const entries = Object.values(zip.files).filter(f => !f.dir);
  const _supabase = window._supabase;

  // Un .h5p "standalone" válido trae adentro TODAS las librerías que declara,
  // Y las que ESAS librerías a su vez necesitan (dependencias anidadas --
  // ej. H5P.DragText depende de H5P.JoubelUI, que depende de FontAwesome).
  // Algunos exportadores (ciertos modos de Genially/Lumi) asumen que esas
  // librerías ya viven en un servidor H5P con Hub, cosa que nuestro
  // reproductor standalone no tiene. Si falta alguna en cualquier nivel,
  // mejor avisar ANTES de subir nada (si no, el alumno ve "no se pudo
  // cargar el reproductor" sin explicación).
  const h5pJsonEntry = entries.find(e => /(^|\/)h5p\.json$/i.test(e.name) && !e.name.includes('/content/'));
  if (h5pJsonEntry) {
    try {
      const h5pJson = JSON.parse(await h5pJsonEntry.async('text'));
      const entryByName = new Map(entries.map(e => [e.name, e]));
      const folderNames = new Set([...entryByName.keys()].map(n => n.split('/')[0]));

      const visited = new Set();
      const missing = new Set();
      async function visitLib(dep) {
        const folder = `${dep.machineName}-${dep.majorVersion}.${dep.minorVersion}`;
        if (visited.has(folder)) return;
        visited.add(folder);
        if (!folderNames.has(folder)) { missing.add(folder); return; }
        const libJsonEntry = entryByName.get(`${folder}/library.json`);
        if (!libJsonEntry) { missing.add(`${folder}/library.json`); return; }
        let libJson;
        try { libJson = JSON.parse(await libJsonEntry.async('text')); } catch { return; }
        const subDeps = [...(libJson.preloadedDependencies || []), ...(libJson.dynamicDependencies || [])];
        for (const d of subDeps) await visitLib(d);
      }
      for (const dep of (h5pJson.preloadedDependencies || [])) await visitLib(dep);

      if (missing.size) {
        throw new Error(`El archivo .h5p no trae las librerías que necesita (${[...missing].join(', ')}). Vuelve a exportarlo asegurándote de incluir "todas las librerías" / "standalone" -- si no, el contenido no va a reproducirse.`);
      }
    } catch (e) {
      if (e.message.includes('librerías')) throw e;
      console.warn('No se pudo validar h5p.json:', e);
    }
  }

  let manifestXml = null;
  let uploaded = 0;

  for (const entry of entries) {
    const rawBlob = await entry.async('blob');
    const path = `${basePath}/${entry.name}`;
    // JSZip entrega el blob con type "application/octet-stream" fijo, y el
    // SDK de Supabase Storage usa blob.type para el header Content-Type
    // ignorando la opción `contentType` -- por eso hay que reconstruir el
    // Blob con el tipo correcto antes de subirlo (si no, el navegador nunca
    // aplica el CSS/ejecuta el JS, solo lo muestra/ignora como texto crudo).
    const contentType = window.getFileMimeType(entry.name);
    const blob = new Blob([rawBlob], { type: contentType });
    const { error } = await _supabase.storage.from(LESSON_STORAGE_BUCKET).upload(path, blob, { upsert: true, contentType });
    if (error) {
      if (/maximum allowed size/i.test(error.message)) {
        const sizeMb = (blob.size / (1024 * 1024)).toFixed(1);
        throw new Error(`"${entry.name}" pesa ${sizeMb}MB y supera el límite de tamaño de archivo del proyecto. Comprime ese archivo (usualmente un video) antes de volver a exportar el paquete, o pídele al admin que suba el límite en el panel de Supabase (Project Settings > Storage).`);
      }
      throw new Error(`Error subiendo ${entry.name}: ${error.message}`);
    }
    uploaded++;
    if (onProgress) onProgress(`Subiendo archivos... (${uploaded}/${entries.length})`);

    if (/(^|\/)imsmanifest\.xml$/i.test(entry.name)) {
      manifestXml = await entry.async('text');
    }
  }

  const { data: { publicUrl: baseUrl } } = _supabase.storage.from(LESSON_STORAGE_BUCKET).getPublicUrl(basePath);

  let entryUrl = null;
  let packageType = null;
  if (manifestXml) {
    packageType = 'scorm';
    try {
      const doc = new DOMParser().parseFromString(manifestXml, 'text/xml');
      const resource = doc.querySelector('resources > resource[href]') || doc.querySelector('resource[href]');
      const href = resource?.getAttribute('href');
      if (href) {
        // Supabase Storage fuerza text/plain + CSP sandbox en cualquier
        // .html público (anti-XSS de la plataforma, no configurable) --
        // el .js/.css del paquete sí cargan bien, pero el .html de entrada
        // nunca ejecuta su propio script así. Se sirve vía un proxy que
        // re-envía ESE archivo con headers normales (ver
        // serve-scorm-entry); el resto de los assets del paquete siguen
        // resolviendo directo a Storage gracias al <base href> que inyecta.
        const [hrefPath, hrefQuery] = href.split('?');
        const objectPath = `${basePath}/${hrefPath}`;
        entryUrl = `${window.SUPABASE_URL}/functions/v1/serve-scorm-entry?path=${encodeURIComponent(objectPath)}${hrefQuery ? `&${hrefQuery}` : ''}`;
      }
    } catch (e) {
      console.warn('No se pudo leer imsmanifest.xml:', e);
    }
  } else if (h5pJsonEntry) {
    packageType = 'h5p';
  } else {
    // Aplicación HTML5 genérica (Genially, exports de IA, etc.) -- sin
    // manifiesto ni h5p.json, solo un index.html + assets relativos. Se
    // busca en cualquier nivel del paquete (suele venir dentro de una
    // carpeta contenedora) y se sirve por el mismo proxy que SCORM, por la
    // misma razón (Storage fuerza text/plain en .html público).
    const indexEntry = entries.find(e => /(^|\/)index\.html?$/i.test(e.name));
    if (indexEntry) {
      packageType = 'html5';
      const objectPath = `${basePath}/${indexEntry.name}`;
      entryUrl = `${window.SUPABASE_URL}/functions/v1/serve-scorm-entry?path=${encodeURIComponent(objectPath)}`;
    }
  }

  return { baseUrl: baseUrl.endsWith('/') ? baseUrl : baseUrl + '/', entryUrl, packageType };
}

// ================================================
// BIBLIOTECA COMPARTIDA -- cursos de otros docentes, copiables
// ================================================
window.openSharedCoursesLibrary = async function openSharedCoursesLibrary() {
  const _supabase = window._supabase;
  const currentUser = window.currentUser;

  const modal = document.createElement('div');
  modal.className = 'fixed inset-0 z-[200] flex items-center justify-center p-6 bg-slate-950/80 backdrop-blur-sm animate-fadeIn';
  modal.innerHTML = `
    <div class="glass-card w-full max-w-2xl p-8 shadow-2xl animate-slideUp max-h-[85vh] flex flex-col">
      <div class="flex justify-between items-center mb-4">
        <h2 class="text-lg font-bold text-slate-800 dark:text-white uppercase tracking-tighter"><i class="fas fa-book-bookmark text-primary mr-2"></i> Biblioteca Compartida</h2>
        <button class="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-400 hover:text-rose-500 transition-colors flex items-center justify-center shrink-0" onclick="this.closest('.fixed').remove()"><i class="fas fa-times"></i></button>
      </div>
      <div id="shared-library-tags" class="flex flex-wrap gap-2 mb-4"></div>
      <div id="shared-library-list" class="space-y-3 overflow-y-auto custom-scrollbar">
        <div class="text-center text-slate-400 text-xs py-10"><i class="fas fa-spinner fa-spin"></i> Cargando...</div>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  const { data: courses, error } = await _supabase.from('courses')
    .select('*, teachers(full_name), schools(name), lessons(id)')
    .eq('is_shared', true)
    .neq('created_by', currentUser.id)
    .order('created_at', { ascending: false });

  const listEl = document.getElementById('shared-library-list');
  if (!listEl) return;

  if (error) { listEl.innerHTML = `<p class="text-rose-500 text-xs">Error: ${error.message}</p>`; return; }

  // Los likes/feedback son un extra -- si course_feedback todavía no existe
  // (migración pendiente) o falla por lo que sea, no debe tumbar TODA la
  // biblioteca, solo mostrarse sin esa parte.
  if (courses?.length) {
    try {
      const courseIds = courses.map(c => c.id);
      const { data: feedback } = await _supabase.from('course_feedback').select('course_id, liked, teacher_id').in('course_id', courseIds);
      const byCourse = new Map();
      (feedback || []).forEach(f => {
        if (!byCourse.has(f.course_id)) byCourse.set(f.course_id, []);
        byCourse.get(f.course_id).push(f);
      });
      courses.forEach(c => { c.course_feedback = byCourse.get(c.id) || []; });
    } catch (e) {
      courses.forEach(c => { c.course_feedback = []; });
    }
  }
  if (!courses?.length) { listEl.innerHTML = '<div class="glass-card p-10 text-center text-slate-400 text-sm">Todavía no hay cursos compartidos por otros docentes.</div>'; return; }

  window._sharedLibraryCache = courses;
  window._sharedLibraryTagFilter = null;

  const allTags = [...new Set(courses.flatMap(c => c.tags || []))].sort();
  const tagsEl = document.getElementById('shared-library-tags');
  if (tagsEl && allTags.length) {
    tagsEl.innerHTML = [`<button class="shared-tag-chip px-3 py-1.5 rounded-full text-[0.65rem] font-bold uppercase tracking-wider bg-primary text-white" data-tag="" onclick="window.filterSharedLibraryByTag(null)">Todas</button>`]
      .concat(allTags.map(t => `<button class="shared-tag-chip px-3 py-1.5 rounded-full text-[0.65rem] font-bold uppercase tracking-wider bg-slate-100 dark:bg-slate-800 text-slate-500" data-tag="${window.sanitizeAttr(t)}" onclick="window.filterSharedLibraryByTag('${window.sanitizeAttr(t)}')">${window.sanitizeInput(t)}</button>`))
      .join('');
  }

  window.renderSharedLibraryList();
}

function renderSharedLibraryCourseCard(c) {
  const feedback = c.course_feedback || [];
  const likes = feedback.filter(f => f.liked).length;
  const likedByMe = feedback.some(f => f.teacher_id === window.currentUser?.id && f.liked);
  return `
    <div class="glass-card p-4 flex flex-col gap-3">
      <div class="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0"><i class="fas fa-book-open"></i></div>
          <div class="min-w-0 flex-1">
            <h4 class="text-sm font-bold text-slate-800 dark:text-white truncate">${window.sanitizeInput(c.title)}</h4>
            <p class="text-[0.7rem] text-slate-400 truncate">${c.lessons?.length || 0} recurso(s) · por ${window.sanitizeInput(c.teachers?.full_name || 'Docente')} · ${window.sanitizeInput(c.schools?.name || c.school_code)}</p>
            ${c.tags?.length ? `<div class="flex flex-wrap gap-1 mt-1.5">${c.tags.map(t => `<span class="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[0.55rem] font-bold text-slate-500 uppercase">${window.sanitizeInput(t)}</span>`).join('')}</div>` : ''}
          </div>
        </div>
        <button class="btn-primary-tw h-9 px-4 text-[0.65rem] uppercase font-bold shrink-0 sm:ml-auto" onclick="window.openCopyCourseModal('${c.id}')"><i class="fas fa-copy"></i> Copiar a mi clase</button>
      </div>
      <div class="flex items-center gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
        <button class="flex items-center gap-1.5 text-xs font-bold ${likedByMe ? 'text-rose-500' : 'text-slate-400 hover:text-rose-400'}" onclick="window.toggleCourseLike('${c.id}')"><i class="fa${likedByMe ? 's' : 'r'} fa-heart"></i>${likes ? ' ' + likes : ''}</button>
        <button class="text-xs font-bold text-slate-400 hover:text-primary" onclick="window.openCourseFeedbackModal('${c.id}', '${window.sanitizeAttr(c.title)}')"><i class="fas fa-comment-dots"></i> Feedback</button>
      </div>
    </div>
  `;
}

window.toggleCourseLike = async function toggleCourseLike(courseId) {
  const _supabase = window._supabase;
  const teacherId = window.currentUser.id;

  const { data: existing } = await _supabase.from('course_feedback')
    .select('id, liked').eq('course_id', courseId).eq('teacher_id', teacherId).maybeSingle();

  const { error } = existing
    ? await _supabase.from('course_feedback').update({ liked: !existing.liked }).eq('id', existing.id)
    : await _supabase.from('course_feedback').insert({ course_id: courseId, teacher_id: teacherId, liked: true });

  if (error) return window.showToast('<i class="fas fa-circle-xmark"></i> ' + error.message, 'error');
  window.openSharedCoursesLibrary();
};

window.openCourseFeedbackModal = function openCourseFeedbackModal(courseId, title) {
  document.getElementById('course-feedback-modal')?.remove();
  const modal = document.createElement('div');
  modal.id = 'course-feedback-modal';
  modal.className = 'fixed inset-0 z-[220] flex items-center justify-center p-6 bg-slate-950/80 backdrop-blur-sm animate-fadeIn';
  modal.innerHTML = `
    <div class="glass-card w-full max-w-md p-6 animate-slideUp">
      <h3 class="text-sm font-black text-slate-800 dark:text-white mb-1">Feedback para "${window.sanitizeInput(title)}"</h3>
      <p class="text-[0.65rem] text-slate-400 mb-4">Le va a llegar al docente que compartió este curso.</p>
      <textarea id="course-feedback-input" class="input-field-tw text-sm" rows="4" placeholder="¿Qué te pareció este curso?"></textarea>
      <div class="flex gap-3 mt-4">
        <button class="flex-1 btn-secondary-tw h-10 text-xs uppercase font-bold" onclick="this.closest('.fixed').remove()">Cancelar</button>
        <button class="flex-[2] btn-primary-tw h-10 text-xs uppercase font-bold" onclick="window.submitCourseFeedback('${courseId}')"><i class="fas fa-paper-plane"></i> Enviar</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
};

window.submitCourseFeedback = async function submitCourseFeedback(courseId) {
  const input = document.getElementById('course-feedback-input');
  const content = input?.value.trim();
  if (!content) return;

  const { error } = await window._supabase.from('course_feedback').upsert({
    course_id: courseId,
    teacher_id: window.currentUser.id,
    feedback: content,
  }, { onConflict: 'course_id,teacher_id' });

  if (error) return window.showToast('<i class="fas fa-circle-xmark"></i> ' + error.message, 'error');
  window.showToast('<i class="fas fa-circle-check"></i> Feedback enviado', 'success');
  document.getElementById('course-feedback-modal')?.remove();
};

// El docente creador ve el feedback que le dejaron sobre SU curso compartido.
window.openCourseFeedbackInbox = async function openCourseFeedbackInbox(courseId, title) {
  document.getElementById('course-feedback-inbox-modal')?.remove();
  const modal = document.createElement('div');
  modal.id = 'course-feedback-inbox-modal';
  modal.className = 'fixed inset-0 z-[220] flex items-center justify-center p-6 bg-slate-950/80 backdrop-blur-sm animate-fadeIn';
  modal.innerHTML = `
    <div class="glass-card w-full max-w-md max-h-[80vh] flex flex-col p-6 animate-slideUp">
      <div class="flex justify-between items-center mb-4">
        <h3 class="text-sm font-black text-slate-800 dark:text-white">Feedback de "${window.sanitizeInput(title)}"</h3>
        <button class="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-400 hover:text-rose-500 flex items-center justify-center shrink-0" onclick="this.closest('.fixed').remove()"><i class="fas fa-times"></i></button>
      </div>
      <div id="course-feedback-inbox-list" class="space-y-2 overflow-y-auto custom-scrollbar">
        <div class="text-center text-slate-400 text-xs py-6"><i class="fas fa-spinner fa-spin"></i></div>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  const { data: rows, error } = await window._supabase.from('course_feedback')
    .select('liked, feedback, created_at, teachers(full_name)').eq('course_id', courseId)
    .order('created_at', { ascending: false });

  const listEl = document.getElementById('course-feedback-inbox-list');
  if (error) { listEl.innerHTML = `<p class="text-rose-500 text-xs">${error.message}</p>`; return; }

  const likesCount = (rows || []).filter(r => r.liked).length;
  const withText = (rows || []).filter(r => r.feedback);

  listEl.innerHTML = `
    <p class="text-xs font-bold text-slate-500 mb-3"><i class="fas fa-heart text-rose-500"></i> ${likesCount} like(s)</p>
    ${withText.length ? withText.map(r => `
      <div class="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 text-xs">
        <span class="font-bold text-slate-600 dark:text-slate-300">${window.sanitizeInput(r.teachers?.full_name || 'Docente')}</span>
        <p class="text-slate-500 dark:text-slate-400 mt-0.5">${window.sanitizeInput(r.feedback)}</p>
      </div>
    `).join('') : '<p class="text-xs text-slate-400">Todavía no hay comentarios de texto.</p>'}
  `;
};

window.filterSharedLibraryByTag = function filterSharedLibraryByTag(tag) {
  window._sharedLibraryTagFilter = tag;
  document.querySelectorAll('.shared-tag-chip').forEach(chip => {
    const active = chip.dataset.tag === (tag || '');
    chip.classList.toggle('bg-primary', active);
    chip.classList.toggle('text-white', active);
    chip.classList.toggle('bg-slate-100', !active);
    chip.classList.toggle('dark:bg-slate-800', !active);
    chip.classList.toggle('text-slate-500', !active);
  });
  window.renderSharedLibraryList();
}

window.renderSharedLibraryList = function renderSharedLibraryList() {
  const listEl = document.getElementById('shared-library-list');
  if (!listEl) return;
  const courses = window._sharedLibraryCache || [];
  const tagFilter = window._sharedLibraryTagFilter;

  if (tagFilter) {
    const filtered = courses.filter(c => (c.tags || []).includes(tagFilter));
    listEl.innerHTML = filtered.length ? filtered.map(renderSharedLibraryCourseCard).join('') : '<div class="glass-card p-10 text-center text-slate-400 text-sm">Nada con esa etiqueta.</div>';
    return;
  }

  // "Todas": un curso con 2+ etiquetas antes aparecía repetido, una vez por
  // cada grupo -- se muestra en cambio una sola lista plana, un curso una
  // sola vez (ya viene ordenada por más reciente desde la consulta).
  listEl.innerHTML = courses.map(renderSharedLibraryCourseCard).join('');
}

window.openCopyCourseModal = async function openCopyCourseModal(courseId) {
  const source = (window._sharedLibraryCache || []).find(c => c.id === courseId);
  if (!source) return;

  const classOptions = await getClassOptionsForCurrentUser();
  if (!classOptions.length) return window.showToast('<i class="fas fa-circle-xmark"></i> No tienes clases asignadas todavía', 'error');

  const modal = document.createElement('div');
  modal.className = 'fixed inset-0 z-[210] flex items-center justify-center p-6 bg-slate-950/80 backdrop-blur-sm animate-fadeIn';
  modal.innerHTML = `
    <div class="glass-card w-full max-w-md p-8 shadow-2xl animate-slideUp">
      <h2 class="text-lg font-bold text-slate-800 dark:text-white uppercase tracking-tighter mb-2"><i class="fas fa-copy text-primary mr-2"></i> Copiar Curso</h2>
      <p class="text-xs text-slate-400 mb-6">"${window.sanitizeInput(source.title)}" (${source.lessons?.length || 0} recursos) se copiará a la clase que elijas. Puedes editarlo después sin afectar el original.</p>
      <label class="text-[0.6rem] font-bold uppercase text-slate-400 tracking-widest mb-1.5 block">Clase destino</label>
      <select id="copy-course-class" class="input-field-tw h-11 text-sm mb-6">
        ${classOptions.map((c, i) => `<option value="${i}">${window.sanitizeInput(c.schoolName)} · ${window.sanitizeInput(c.grade)} ${window.sanitizeInput(c.section)}</option>`).join('')}
      </select>
      <div class="flex gap-3">
        <button class="btn-secondary-tw flex-1 h-11 text-xs uppercase font-bold" onclick="this.closest('.fixed').remove()">Cancelar</button>
        <button class="btn-primary-tw flex-1 h-11 text-xs uppercase font-bold" id="btn-confirm-copy-course" onclick="window.confirmCopyCourse('${courseId}')">Copiar</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  window._copyCourseClassOptions = classOptions;
}

window.confirmCopyCourse = async function confirmCopyCourse(courseId) {
  const source = (window._sharedLibraryCache || []).find(c => c.id === courseId);
  const classIndex = document.getElementById('copy-course-class')?.value;
  const classOption = window._copyCourseClassOptions?.[classIndex];
  if (!source || !classOption) return;

  const btn = document.getElementById('btn-confirm-copy-course');
  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';

  const { data: newCourse, error } = await window._supabase.from('courses').insert({
    title: source.title,
    description: source.description,
    tags: source.tags || [],
    school_code: classOption.school_code,
    grade: classOption.grade,
    section: classOption.section,
    created_by: window.currentUser.id,
    is_shared: false,
  }).select().single();

  if (error) {
    window.showToast('<i class="fas fa-circle-xmark"></i> ' + error.message, 'error');
    btn.disabled = false;
    btn.innerHTML = 'Copiar';
    return;
  }

  const { data: sourceLessons } = await window._supabase.from('lessons').select('*').eq('course_id', courseId).order('order_index', { ascending: true });
  for (const l of (sourceLessons || [])) {
    await window._supabase.from('lessons').insert({
      title: l.title,
      content_type: l.content_type,
      content_url: l.content_url,
      content_path: l.content_path,
      quiz_data: l.quiz_data,
      course_id: newCourse.id,
      order_index: l.order_index,
      school_code: classOption.school_code,
      grade: classOption.grade,
      section: classOption.section,
      created_by: window.currentUser.id,
    });
  }

  window.showToast('<i class="fas fa-circle-check"></i> Curso copiado a tu clase', 'success');
  // Solo cerramos los modales de esta pantalla (copiar + biblioteca), NUNCA
  // un ".fixed" genérico -- el sidebar también usa esa clase y un borrado
  // amplio lo elimina del DOM entero, no solo lo oculta.
  document.querySelector('.fixed.z-\\[210\\]')?.remove();
  document.querySelector('.fixed.z-\\[200\\]')?.remove();
  window.loadLessons();
}

// ================================================
// VISTA ALUMNO -- lista de cursos + reproductor secuencial
// ================================================
window.loadStudentCourses = async function loadStudentCourses(container) {
  const _supabase = window._supabase;
  const currentUser = window.currentUser;
  const userData = window.userData;

  container.innerHTML = `<div class="text-center text-slate-400 text-xs py-10"><i class="fas fa-spinner fa-spin"></i> Cargando...</div>`;

  if (!userData?.school_code || !userData?.grade || !userData?.section) {
    container.innerHTML = '<div class="glass-card p-10 text-center text-slate-400 text-sm">Todavía no estás asignado a una clase.</div>';
    return;
  }

  const cacheKey = `student_courses_${currentUser.id}`;
  let courses, completions, fromCache = false;

  // Nodo escolar (Raspberry): cursos y progreso salen del nodo, y los
  // archivos se sirven desde su espejo local en vez de Supabase Storage.
  const nodeData = window.isNodeSession
    ? await window.nodeApi('/api/courses').catch(e => ({ error: e }))
    : null;
  if (nodeData?.courses) {
    for (const c of nodeData.courses) {
      for (const l of c.lessons || []) {
        if (l.content_url) l.content_url = window.nodeContentUrl(l.content_url);
        if (l.content_path) l.content_url = l.content_url || `${location.origin}/content/${l.content_path}`;
      }
      c.lessons = (c.lessons || []).sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));
    }
  }

  const [coursesRes, completionsRes] = nodeData
    ? [nodeData.courses ? { data: nodeData.courses } : { error: nodeData.error }, { data: nodeData.completions }]
    : await Promise.all([
    _supabase.from('courses').select('*, lessons(*)')
      .eq('school_code', userData.school_code).eq('grade', userData.grade).eq('section', userData.section)
      .order('created_at', { ascending: false }),
    _supabase.from('lesson_completions').select('lesson_id, score, status').eq('student_id', currentUser.id),
  ]).catch(() => [{ data: null, error: { message: 'offline' } }, { data: null }]);

  if (coursesRes?.error || !coursesRes?.data) {
    // Sin conexión (o el fetch tiró) -- se usa la última copia de cursos
    // vista con internet, guardada la vez anterior que esto sí funcionó.
    const cached = await window._syncManager?.getCache(cacheKey);
    if (cached) {
      courses = cached.courses;
      completions = cached.completions;
      fromCache = true;
    } else {
      container.innerHTML = `<p class="text-rose-500 text-xs">Error: ${coursesRes?.error?.message || 'No se pudo cargar'}</p>`;
      return;
    }
  } else {
    courses = coursesRes.data;
    completions = completionsRes?.data;
    window._syncManager?.setCache(cacheKey, { courses, completions });
  }

  if (!courses?.length) { container.innerHTML = '<div class="glass-card p-10 text-center text-slate-400 text-sm">Tu docente todavía no publicó cursos.</div>'; return; }

  const completionsByLesson = new Map((completions || []).map(c => [c.lesson_id, c]));

  // Progreso hecho sin internet que todavía no subió: se suma a lo que vino
  // de la nube. Antes, al recargar offline, esas lecciones volvían a figurar
  // como no hechas y la siguiente quedaba bloqueada.
  const myQueued = window._syncManager ? await window._syncManager.getOwnedItems(currentUser.id) : [];
  for (const q of myQueued) {
    if (q.action !== 'mark_lesson_complete' || !q.data?.lesson_id) continue;
    const d = q.data;
    const prev = completionsByLesson.get(d.lesson_id);
    const score = prev?.score != null && d.score != null ? Math.max(prev.score, d.score) : (d.score ?? prev?.score ?? null);
    const status = prev?.status === 'completed' || d.status === 'completed' ? 'completed' : (d.status || prev?.status || 'completed');
    completionsByLesson.set(d.lesson_id, { lesson_id: d.lesson_id, score, status });
  }
  window._coursesCache = courses;
  window._completionsCache = completionsByLesson;

  // Si hay progreso encolado (avanzaste/completaste algo sin red), se ofrece
  // el mismo relevo QR que ya existe para asistencia (KolibriSync) -- el
  // docente lo escanea con SU teléfono y sube todo cuando llegue a internet.
  // Solo lo de ESTE alumno (en una tablet compartida hay de varios).
  const pendingQueueCount = myQueued.length;
  setTimeout(() => window.renderStorageStatus?.(), 0);

  container.innerHTML = `
    ${fromCache ? `<div class="glass-card p-3 mb-4 border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400 text-xs flex flex-col sm:flex-row sm:items-center gap-2">
      <div class="flex items-center gap-2 grow"><i class="fas fa-cloud-slash"></i> Sin conexión -- viendo la última versión guardada. El progreso que ya viste offline vuelve a estar disponible; nuevos cursos/recursos aparecen al reconectar.</div>
      ${pendingQueueCount > 0 ? `<button onclick="KolibriSync.openSyncCenter()" class="shrink-0 h-8 px-3 rounded-lg bg-amber-500 text-white text-[0.65rem] font-bold uppercase whitespace-nowrap"><i class="fas fa-qrcode"></i> Generar código de entrega (${pendingQueueCount})</button>` : ''}
    </div>` : ''}
    <div id="storage-status" class="text-[0.65rem] text-slate-400 mb-3"></div>
    <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
      ${courses.map(c => {
        const items = (c.lessons || []).slice().sort((a, b) => a.order_index - b.order_index);
        const doneCount = items.filter(l => isLessonReallyDone(completionsByLesson.get(l.id))).length;
        const pct = items.length ? Math.round((doneCount / items.length) * 100) : 0;
        return `
        <div class="glass-card p-5 flex flex-col gap-3 cursor-pointer hover:border-primary/30 transition-all" onclick="window.openCoursePlayer('${c.id}')">
          <div class="w-11 h-11 rounded-xl bg-primary/10 text-primary flex items-center justify-center text-lg"><i class="fas fa-book-open"></i></div>
          <div>
            <h4 class="text-sm font-bold text-slate-800 dark:text-white">${window.sanitizeInput(c.title)}</h4>
            ${c.description ? `<p class="text-xs text-slate-400 mt-1 line-clamp-2">${window.sanitizeInput(c.description)}</p>` : ''}
          </div>
          <div>
            <div class="flex justify-between items-center mb-1">
              <span class="text-[0.6rem] font-black uppercase text-slate-400">${items.length} recurso(s)</span>
              <span class="text-[0.6rem] font-black text-primary">${pct}%</span>
            </div>
            <div class="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
              <div class="h-full bg-primary transition-all" style="width: ${pct}%"></div>
            </div>
          </div>
          ${c.tinkercad_class_url ? `
          <a href="${window.sanitizeAttr(c.tinkercad_class_url)}" target="_blank" rel="noopener" onclick="event.stopPropagation()" class="mt-1 flex items-center justify-center gap-1.5 h-9 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary text-[0.65rem] font-bold uppercase">
            <i class="fas fa-microchip"></i> Clase de Tinkercad
          </a>` : ''}
          ${window.isCourseDownloadedOffline(c.id) ? `
          <div class="mt-1 flex items-center gap-1.5">
            <div class="flex-1 flex items-center justify-center gap-1.5 h-9 rounded-lg bg-emerald-500/10 text-emerald-500 text-[0.65rem] font-bold uppercase">
              <i class="fas fa-circle-check"></i> Listo offline
            </div>
            <button id="btn-clear-course-${c.id}" onclick="event.stopPropagation(); window.clearCourseOffline('${c.id}')" title="Liberar espacio offline" class="w-9 h-9 shrink-0 flex items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-rose-500/10 hover:text-rose-500 text-slate-400"><i class="fas fa-trash-alt text-xs"></i></button>
          </div>` : `
          <button id="btn-download-course-${c.id}" onclick="event.stopPropagation(); window.downloadCourseOffline('${c.id}')" class="mt-1 flex items-center justify-center gap-1.5 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 text-[0.65rem] font-bold uppercase">
            <i class="fas fa-download"></i> Descargar para offline
          </button>`}
        </div>
      `;
      }).join('')}
    </div>
  `;
}

// Precarga los archivos de un curso (video/PDF/imagen/paquete SCORM-H5P) en
// el caché del service worker para que funcione sin internet -- antes
// solo se cacheaba lo que el alumno YA había abierto (cache oportunista),
// sin forma de preparar un curso de antemano para la clase de mañana.
window.isCourseDownloadedOffline = function isCourseDownloadedOffline(courseId) {
  const set = JSON.parse(localStorage.getItem('PX_OFFLINE_COURSES') || '[]');
  return set.includes(courseId);
};

// Lista TODOS los archivos de una carpeta de Storage, recursivo -- .list()
// del SDK solo devuelve un nivel; un paquete H5P trae carpetas de librería
// anidadas (H5P.DragText/, que depende de H5P.JoubelUI/, etc.), así que sin
// esto solo se cacheaba el archivo de entrada y el resto del paquete
// (JS/CSS/assets de esas librerías) seguía necesitando red.
async function listStorageFilesRecursive(bucket, path) {
  const { data, error } = await window._supabase.storage.from(bucket).list(path, { limit: 1000 });
  if (error || !data) return [];
  let files = [];
  for (const item of data) {
    const itemPath = `${path}/${item.name}`;
    if (item.id === null) {
      // "Carpeta" en Storage: el SDK las marca con id null (no son un
      // archivo real, solo un prefijo con más contenido adentro).
      files = files.concat(await listStorageFilesRecursive(bucket, itemPath));
    } else {
      files.push(itemPath);
    }
  }
  return files;
}

// Recursos simples (video/PDF/imagen) solo necesitan su content_url. Los
// paquetes SCORM/H5P/HTML5 (content_path) hay que bajarlos COMPLETOS -- el
// entry file por sí solo no alcanza para que funcionen offline. Compartida
// entre descargar y liberar espacio para que ambas vean EXACTAMENTE los
// mismos archivos.
//
// También separa cuáles son "críticos": el archivo de entrada de cada
// lección (h5p.json para H5P, o el content_url directo para video/PDF/
// SCORM/HTML5) -- si ESE puntual falla, la lección entera no arranca
// aunque el 99% del resto de la librería sí haya bajado bien. El umbral
// general de "listo offline" no distinguía esto: un curso con miles de
// archivos podía superar el 90% de éxito y aun así tener rota la lección
// que justo perdió su archivo de entrada.
// Links externos (YouTube, Tinkercad, Drive) NO son nuestros para cachear
// -- ni se puede (fetch() cross-origin a esos sitios lo bloquea CORS,
// visto en producción: "blocked by CORS policy" contra tinkercad.com y
// youtube.com) ni tendría sentido: ese contenido necesita el sitio externo
// vivo sí o sí, no hay forma de que funcione offline sin importar cuánto
// se descargue acá.
function isOwnStorageUrl(url) {
  try { return new URL(url).hostname === new URL(window.SUPABASE_URL).hostname; }
  catch { return false; }
}

// Link de descarga directa para recursos que son un archivo propio (video
// subido, PDF, imagen) -- YouTube/Tinkercad son links externos, no hay nada
// propio que bajar. El query param ?download fuerza
// Content-Disposition: attachment en el storage de Supabase.
function resourceDownloadUrl(lesson) {
  if (!lesson.content_url || !['video', 'pdf', 'image'].includes(lesson.content_type)) return null;
  if (lesson.content_type === 'video' && /youtu\.?be/i.test(lesson.content_url)) return null;
  if (!isOwnStorageUrl(lesson.content_url)) return null;
  const ext = (lesson.content_url.split('.').pop() || '').split('?')[0].split('#')[0].slice(0, 8);
  const safeTitle = (lesson.title || 'recurso').replace(/[^a-z0-9áéíóúñü _-]/gi, '').trim() || 'recurso';
  const filename = ext ? `${safeTitle}.${ext}` : safeTitle;
  const sep = lesson.content_url.includes('?') ? '&' : '?';
  return `${lesson.content_url}${sep}download=${encodeURIComponent(filename)}`;
}

function sanitizeDownloadFilename(lesson) {
  return (lesson.title || 'recurso').replace(/[^a-z0-9áéíóúñü _-]/gi, '').trim() || 'recurso';
}

// H5P/SCORM/HTML5 se guardan descomprimidos en Storage (cada archivo del
// .zip subido suelto, ver uploadZipLesson) -- no queda el .zip original en
// ningún lado para linkear directo. Para "descargar" hay que volver a armar
// el .zip en el navegador: bajar cada archivo del paquete y meterlo en un
// JSZip nuevo con su misma ruta relativa, igual que lo subió el docente.
function resourceIsPackage(lesson) {
  return ['scorm', 'h5p', 'html5'].includes(lesson.content_type) && !!lesson.content_path;
}

window.downloadCoursePackage = async function downloadCoursePackage(lessonId, btnEl) {
  const lesson = (window._managingCourseLessons || []).find(l => l.id === lessonId);
  if (!lesson?.content_path) return;

  const originalHtml = btnEl?.innerHTML;
  if (btnEl) { btnEl.innerHTML = '<i class="fas fa-spinner fa-spin text-[0.65rem]"></i>'; btnEl.classList.add('pointer-events-none'); }

  try {
    const files = await listAllFilesRecursive(LESSON_STORAGE_BUCKET, lesson.content_path);
    if (!files.length) throw new Error('El paquete no tiene archivos en Storage');

    await window.loadLib('jszip');
    const zip = new JSZip();
    for (const path of files) {
      const { data: { publicUrl } } = window._supabase.storage.from(LESSON_STORAGE_BUCKET).getPublicUrl(path);
      const blob = await (await fetch(publicUrl)).blob();
      zip.file(path.slice(lesson.content_path.length + 1), blob);
    }
    const zipBlob = await zip.generateAsync({ type: 'blob' });

    const url = URL.createObjectURL(zipBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sanitizeDownloadFilename(lesson)}.zip`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch (err) {
    console.error('Error armando .zip del recurso:', err);
    window.showToast('<i class="fas fa-circle-xmark"></i> No se pudo armar el .zip del recurso', 'error');
  } finally {
    if (btnEl) { btnEl.innerHTML = originalHtml; btnEl.classList.remove('pointer-events-none'); }
  }
};

async function getCourseOfflineUrls(course) {
  const allSimple = (course.lessons || []).filter(l => l.content_url && !l.content_path);
  const simpleLessons = allSimple.filter(l => isOwnStorageUrl(l.content_url));
  const packageLessons = (course.lessons || []).filter(l => l.content_path);

  const criticalUrls = new Set(simpleLessons.map(l => l.content_url));
  let packageUrls = [];
  for (const lesson of packageLessons) {
    const files = await listStorageFilesRecursive(LESSON_STORAGE_BUCKET, lesson.content_path);
    const urls = files.map(f => window._supabase.storage.from(LESSON_STORAGE_BUCKET).getPublicUrl(f).data.publicUrl);
    packageUrls.push(...urls);

    if (lesson.content_type === 'h5p') {
      const entryUrl = urls.find(u => u.endsWith('/h5p.json'));
      if (entryUrl) criticalUrls.add(entryUrl);
    } else if (lesson.content_url) {
      criticalUrls.add(lesson.content_url);
    }
  }

  return { allUrls: [...simpleLessons.map(l => l.content_url), ...packageUrls], criticalUrls };
}

function refreshLessonsContainer() {
  if (typeof window.loadStudentCourses !== 'function') return;
  const container = document.getElementById('lessons-container');
  if (container) window.loadStudentCourses(container);
}

window.downloadCourseOffline = async function downloadCourseOffline(courseId) {
  const course = (window._coursesCache || []).find(c => c.id === courseId);
  if (!course) return;
  // Sin esto el sistema puede borrar lo descargado cuando falta espacio.
  await window.requestPersistentStorage?.();
  const btn = document.getElementById(`btn-download-course-${courseId}`);

  if (btn) btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Preparando...';
  const { allUrls, criticalUrls } = await getCourseOfflineUrls(course);
  const externalCount = (course.lessons || []).filter(l => l.content_url && !l.content_path && !isOwnStorageUrl(l.content_url)).length;

  let done = 0, ok = 0;
  const failedCritical = new Set();
  const setProgress = () => {
    const pct = allUrls.length ? Math.round((done / allUrls.length) * 100) : 100;
    if (btn) btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> Descargando ${pct}% (${done}/${allUrls.length})`;
  };
  setProgress();

  // Un paquete H5P trae SU librería completa, y varias piezas de contenido
  // suelen compartir las mismas librerías (H5P.JoubelUI, FontAwesome, etc.)
  // -- sin este chequeo se volvían a bajar de red los mismos archivos una y
  // otra vez por cada lección. Cursos con miles de archivos chicos (H5P)
  // tardaban muchísimo en serie -- ahora van 16 en paralelo. Los archivos
  // CRÍTICOS (h5p.json, content_url) reintentan más veces -- perder uno de
  // esos rompe la lección entera aunque el resto de la librería sí baje.
  const mediaCache = await caches.open('projectx-media-v1');
  const CONCURRENCY = 16;
  let cursor = 0;

  async function fetchWithRetry(url, retries) {
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const res = await fetch(url);
        // BUG REAL encontrado en producción: esto solo pedía el archivo y
        // confiaba en que el fetch handler del Service Worker lo cacheara
        // de rebote -- pero un <img>/<video> cross-origin sin atributo
        // crossorigin pide en modo "no-cors" (respuesta opaca, status 0), y
        // el SW solo cachea si status===200, así que nunca se guardaba nada
        // real (cache verificado en producción: 0 entries pese a "listo").
        // Ahora escribe directo al cache acá, sin depender del SW.
        if (res.ok) {
          await mediaCache.put(url, res.clone());
          return true;
        }
      } catch (e) { /* sigue al siguiente intento */ }
    }
    return false;
  }

  async function worker() {
    while (cursor < allUrls.length) {
      const url = allUrls[cursor++];
      const isCritical = criticalUrls.has(url);
      const cached = await mediaCache.match(url);
      if (cached || await fetchWithRetry(url, isCritical ? 5 : 2)) {
        ok++;
      } else if (isCritical) {
        failedCritical.add(url);
      }
      done++;
      setProgress();
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, allUrls.length) }, worker));

  const successPct = allUrls.length ? (ok / allUrls.length) * 100 : 100;
  const DOWNLOAD_OK_THRESHOLD = 90;

  // Un curso puede superar el 90% general y AUN ASÍ tener rota una lección
  // puntual si justo el archivo de entrada de ESA lección falló -- por eso
  // failedCritical bloquea "listo offline" sin importar el % general.
  if (successPct < DOWNLOAD_OK_THRESHOLD || failedCritical.size > 0) {
    const msg = failedCritical.size > 0
      ? `No se pudieron descargar ${failedCritical.size} recurso(s) clave -- esas lecciones no van a funcionar offline. Prueba de nuevo con mejor señal.`
      : `Solo se descargaron ${ok}/${allUrls.length} archivos -- prueba de nuevo con mejor señal antes de confiar en que funcione offline.`;
    window.showToast(`<i class="fas fa-triangle-exclamation"></i> ${msg}`, 'error');
    if (btn) btn.innerHTML = '<i class="fas fa-download"></i> Reintentar descarga';
    return;
  }

  const set = new Set(JSON.parse(localStorage.getItem('PX_OFFLINE_COURSES') || '[]'));
  set.add(courseId);
  localStorage.setItem('PX_OFFLINE_COURSES', JSON.stringify([...set]));

  const externalNote = externalCount > 0
    ? ` (${externalCount} recurso(s) de YouTube/Tinkercad van a necesitar internet igual, no se pueden descargar)`
    : '';
  window.showToast(`<i class="fas fa-circle-check"></i> Curso listo para usar sin internet${externalNote}`, 'success');
  refreshLessonsContainer();
};

// "Liberar espacio offline" -- en tablets escolares (poco storage) un
// alumno puede haber descargado varios cursos a lo largo del año sin
// forma de sacarlos del caché salvo borrando datos del navegador entero.
window.clearCourseOffline = async function clearCourseOffline(courseId) {
  const course = (window._coursesCache || []).find(c => c.id === courseId);
  if (!course) return;
  if (!confirm('¿Borrar la copia offline de este curso? Vas a necesitar internet de nuevo para verlo hasta que lo descargues otra vez.')) return;

  const btn = document.getElementById(`btn-clear-course-${courseId}`);
  if (btn) btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';

  try {
    const { allUrls: urls } = await getCourseOfflineUrls(course);
    // 'projectx-media-v1' tiene que ser el MISMO nombre que MEDIA_CACHE_NAME
    // en service-worker.js -- no hay forma de importar esa constante desde
    // acá (contextos de ejecución separados), así que si algún día cambia
    // ahí, hay que actualizar este string también.
    const cache = await caches.open('projectx-media-v1');
    await Promise.all(urls.map(url => cache.delete(url)));
  } catch (e) { /* si el navegador no tiene ese caché (ej. Cache API no soportada), no hay nada que borrar */ }

  const set = new Set(JSON.parse(localStorage.getItem('PX_OFFLINE_COURSES') || '[]'));
  set.delete(courseId);
  localStorage.setItem('PX_OFFLINE_COURSES', JSON.stringify([...set]));

  window.showToast('<i class="fas fa-circle-check"></i> Espacio offline liberado', 'success');
  refreshLessonsContainer();
};

window.openCoursePlayer = function openCoursePlayer(courseId) {
  const course = (window._coursesCache || []).find(c => c.id === courseId);
  if (!course) return;

  const items = (course.lessons || []).slice().sort((a, b) => a.order_index - b.order_index);
  if (!items.length) return window.showToast('<i class="fas fa-circle-info"></i> Este curso todavía no tiene recursos', 'info');

  window._activeCourse = { course, items };

  const modal = document.createElement('div');
  modal.id = 'course-player-modal';
  modal.className = 'fixed inset-0 z-[200] flex items-center justify-center p-2 md:p-6 bg-slate-950/90 backdrop-blur-md animate-fadeIn';
  // El visor usa casi todo el ancho de la pantalla (antes topaba en 72rem y
  // dejaba franjas vacías en monitores grandes) y la lista de recursos se
  // puede ocultar para darle todo el espacio a la actividad. La preferencia
  // se recuerda. Estilos en css/styles.css (clases cp-*).
  const sideHidden = localStorage.getItem('PX_COURSE_SIDEBAR_HIDDEN') === '1';
  modal.classList.toggle('cp-side-hidden', sideHidden);
  modal.innerHTML = `
    <div class="cp-shell glass-card w-full h-full overflow-hidden shadow-2xl animate-slideUp flex flex-col md:flex-row">
      <div class="flex-1 flex flex-col min-w-0 overflow-hidden">
        <div class="p-4 md:p-6 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center shrink-0">
          <div class="min-w-0">
            <h3 class="text-base md:text-lg font-bold text-slate-800 dark:text-white truncate">${window.sanitizeInput(course.title)}</h3>
            <p id="course-player-resource-title" class="text-xs text-slate-400 mt-0.5 truncate"></p>
          </div>
          <div class="flex items-center gap-2 shrink-0 ml-3">
            <button id="course-player-toggle-side" type="button" class="h-9 px-3 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-primary transition-colors flex items-center gap-2 text-xs font-bold" onclick="window.toggleCourseSidebar()" title="Mostrar u ocultar la lista de recursos" aria-expanded="${sideHidden ? 'false' : 'true'}"><i class="fas fa-list-ul"></i><span class="hidden sm:inline">Recursos</span></button>
            <button class="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-400 hover:text-rose-500 transition-colors flex items-center justify-center" onclick="window.closeCoursePlayer()" aria-label="Cerrar"><i class="fas fa-times"></i></button>
          </div>
        </div>
        <div id="course-player-viewer" class="flex-1 p-4 md:p-6 overflow-y-auto custom-scrollbar"></div>
        <div id="course-player-footer" class="p-4 md:p-6 border-t border-slate-100 dark:border-slate-800 shrink-0"></div>
      </div>
      <div class="cp-side w-full shrink-0 border-t md:border-t-0 md:border-l border-slate-100 dark:border-slate-800 flex flex-col overflow-hidden max-h-[35vh] md:max-h-none">
        <div class="p-4 shrink-0">
          <div class="flex justify-between items-center mb-1.5">
            <span class="text-[0.6rem] font-black uppercase text-slate-400">Progreso del curso</span>
            <span id="course-player-progress-pct" class="text-[0.6rem] font-black text-primary"></span>
          </div>
          <div class="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
            <div id="course-player-progress-bar" class="h-full bg-primary transition-all"></div>
          </div>
        </div>
        <div id="course-player-sidebar" class="flex-1 overflow-y-auto custom-scrollbar px-3 pb-3 space-y-2"></div>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  const firstUnlockedIndex = items.findIndex(l => !isLessonReallyDone(window._completionsCache.get(l.id)));
  window.selectCourseResource(firstUnlockedIndex === -1 ? items.length - 1 : firstUnlockedIndex);
}

window.toggleCourseSidebar = function toggleCourseSidebar() {
  const modal = document.getElementById('course-player-modal');
  if (!modal) return;
  const hidden = modal.classList.toggle('cp-side-hidden');
  localStorage.setItem('PX_COURSE_SIDEBAR_HIDDEN', hidden ? '1' : '0');
  document.getElementById('course-player-toggle-side')?.setAttribute('aria-expanded', hidden ? 'false' : 'true');
};

window.closeCoursePlayer = function closeCoursePlayer() {
  window.teardownScormSession?.();
  document.getElementById('course-player-modal')?.remove();
  window._activeCourse = null;
  window.loadLessons();
}

// Un registro en lesson_completions puede existir EN PROGRESO
// ("incomplete", lo que manda SCORM/H5P cada vez que el alumno interactúa
// con una sola actividad de varias) sin que el recurso esté REALMENTE
// terminado -- antes cualquier registro contaba como "hecho", así que un
// SCORM de 4 módulos con exámen final mostraba 100% y desbloqueaba el
// siguiente recurso con solo tocar la primera pregunta del primer módulo.
function isLessonReallyDone(completion) {
  return !!completion && completion.status !== 'incomplete';
}

function isCourseResourceUnlocked(items, index) {
  if (index === 0) return true;
  const prev = items[index - 1];
  return isLessonReallyDone(window._completionsCache?.get(prev.id));
}

window.renderCourseSidebar = function renderCourseSidebar() {
  const { items } = window._activeCourse || {};
  if (!items) return;
  const completions = window._completionsCache;
  const doneCount = items.filter(l => isLessonReallyDone(completions.get(l.id))).length;
  const pct = Math.round((doneCount / items.length) * 100);

  const pctEl = document.getElementById('course-player-progress-pct');
  const barEl = document.getElementById('course-player-progress-bar');
  if (pctEl) pctEl.textContent = `${pct}% completado`;
  if (barEl) barEl.style.width = `${pct}%`;

  const sidebarEl = document.getElementById('course-player-sidebar');
  if (!sidebarEl) return;
  const activeCourse = window._activeCourse?.course;
  const w = activeCourse ? computeCourseWeighting(activeCourse, items) : null;
  const approvedWeighting = w?.mode === 'approved' ? w : null;
  // handlers-audit: window.selectCourseResource(0) ;; window.showToast('x', 'info') -- (onclick de cada recurso del curso, según esté bloqueado o no)
  sidebarEl.innerHTML = items.map((l, i) => {
    const done = isLessonReallyDone(completions.get(l.id));
    const unlocked = isCourseResourceUnlocked(items, i);
    const isActive = i === window._activeCourseIndex;
    const completion = completions.get(l.id);
    const hasGrade = LESSON_TYPES_WITH_GRADE.has(l.content_type) && completion?.score != null;
    const ptsLabel = approvedWeighting?.counted.has(l.id) ? ` · vale ${approvedWeighting.points.get(l.id)} pts` : '';
    return `
      <div class="p-3 rounded-xl flex items-center gap-3 transition-all ${unlocked ? 'cursor-pointer' : 'cursor-not-allowed opacity-50'} ${isActive ? 'bg-primary/10 border border-primary/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'}"
           onclick="${unlocked ? `window.selectCourseResource(${i})` : `window.showToast('<i class=\\'fas fa-lock\\'></i> Completa el recurso anterior primero', 'info')`}">
        <div class="w-7 h-7 rounded-lg flex items-center justify-center text-xs font-black shrink-0 ${done ? 'bg-emerald-500 text-white' : unlocked ? 'bg-primary/10 text-primary' : 'bg-slate-100 dark:bg-slate-800 text-slate-400'}">
          ${done ? '<i class="fas fa-check"></i>' : unlocked ? (i + 1) : '<i class="fas fa-lock text-[0.65rem]"></i>'}
        </div>
        <div class="min-w-0 flex-1">
          <div class="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">${window.sanitizeInput(l.title)}</div>
          <div class="text-[0.6rem] text-slate-400">${LESSON_TYPE_LABEL[l.content_type]}${hasGrade ? ` · ${Math.round(completion.score)}%` : ''}${ptsLabel}</div>
        </div>
      </div>
    `;
  }).join('');
}

window.selectCourseResource = function selectCourseResource(index) {
  const { items } = window._activeCourse || {};
  if (!items || !items[index]) return;
  if (!isCourseResourceUnlocked(items, index)) {
    return window.showToast('<i class="fas fa-lock"></i> Completa el recurso anterior primero', 'info');
  }

  window.teardownScormSession?.();
  window._activeCourseIndex = index;
  const lesson = items[index];

  window.stopH5PSession?.();

  const titleEl = document.getElementById('course-player-resource-title');
  if (titleEl) titleEl.textContent = lesson.title;

  const hasAutoGrade = LESSON_TYPES_WITH_GRADE.has(lesson.content_type);
  let mediaHtml = '';
  if (lesson.content_type === 'video') {
    const ytMatch = lesson.content_url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/))([a-zA-Z0-9_-]{6,})/);
    mediaHtml = ytMatch
      ? `<iframe class="w-full aspect-video rounded-xl" src="https://www.youtube.com/embed/${ytMatch[1]}" frameborder="0" allowfullscreen></iframe>`
      : `<video class="w-full rounded-xl" src="${window.safeUrl(lesson.content_url)}" controls></video>`;
  } else if (lesson.content_type === 'pdf') {
    mediaHtml = pdfViewerHtml(lesson.content_url);
  } else if (lesson.content_type === 'image') {
    mediaHtml = `<img src="${window.safeUrl(lesson.content_url)}" class="w-full rounded-xl">`;
  } else if (lesson.content_type === 'tinkercad') {
    // Tinkercad manda X-Frame-Options: sameorigin en casi todas sus páginas
    // (solo el link especial de "Insertar" a veces lo evita, y es difícil
    // de encontrar en la UI actual) -- en vez de pelear con el iframe, se
    // abre el diseño en pestaña nueva con el link normal que el docente
    // ya tiene a mano.
    mediaHtml = `
      <div class="w-full rounded-xl border border-slate-200 dark:border-slate-700 p-10 flex flex-col items-center gap-4 text-center">
        <i class="fas fa-microchip text-4xl text-primary"></i>
        <p class="text-sm text-slate-500 dark:text-slate-400">Este recurso abre el diseño de Tinkercad en una pestaña nueva.</p>
        <a href="${window.safeUrl(lesson.content_url)}" target="_blank" rel="noopener" class="btn-primary-tw h-11 px-6 text-xs uppercase font-bold"><i class="fas fa-up-right-from-square"></i> Abrir en Tinkercad</a>
      </div>`;
  } else if (lesson.content_type === 'scorm') {
    // src="" (no srcdoc) hacía una navegación HTTP normal al proxy --
    // Supabase pisa el Content-Type a text/plain + CSP sandbox en CUALQUIER
    // respuesta que sirva HTML a un cliente, sea de Storage o de una edge
    // function (política de la plataforma, no algo que el proxy pueda
    // evitar seteando sus propios headers). Encima el iframe quedaba en el
    // origen de Supabase, distinto al de esta app, así que window.parent.API
    // (donde SCORM busca la API de notas) tampoco era alcanzable por
    // política de mismo origen. Cargar el HTML por fetch() y meterlo con
    // srcdoc resuelve ambos problemas de una: no hay navegación HTTP (no
    // aplica la política de Content-Type) y un iframe srcdoc sin atributo
    // sandbox hereda el origen del padre (SCORM_API sí es alcanzable).
    mediaHtml = `<iframe id="scorm-frame" class="w-full h-[60vh] rounded-xl border border-slate-200 dark:border-slate-700"></iframe>`;
  } else if (lesson.content_type === 'html5') {
    // Sin nota automática (no habla xAPI/SCORM API) -- se completa como
    // video/PDF, con el botón "Marcar como visto" del footer genérico.
    mediaHtml = `<iframe id="html5-frame" class="w-full h-[60vh] rounded-xl border border-slate-200 dark:border-slate-700"></iframe>`;
  } else if (lesson.content_type === 'h5p') {
    // El spinner va AFUERA de #h5p-container (h5p-standalone no siempre
    // limpia el innerHTML previo, así que si el spinner vivía adentro a
    // veces quedaba pegado tapando el video ya cargado). Se saca a mano
    // en cuanto aparece el iframe real (ver más abajo).
    mediaHtml = `<div class="relative w-full min-h-[50vh]">
      <div id="h5p-container" class="w-full min-h-[50vh]"></div>
      <div id="h5p-loading-overlay" class="absolute inset-0 flex flex-col items-center justify-center text-slate-400 bg-white dark:bg-slate-900 pointer-events-none">
        <i class="fas fa-circle-notch fa-spin text-3xl mb-3 text-primary"></i>
        <span class="text-xs font-bold uppercase tracking-widest">Cargando actividad H5P...</span>
      </div>
    </div>`;
  } else if (lesson.content_type === 'quiz') {
    mediaHtml = renderQuizPlayerHtml(lesson);
  }

  const viewerEl = document.getElementById('course-player-viewer');
  if (viewerEl) viewerEl.innerHTML = mediaHtml + '<div id="resource-social-panel" class="mt-6 border-t border-slate-100 dark:border-slate-800 pt-5"></div>';
  window.addResourceFullscreenButton?.(viewerEl, lesson.content_type);
  window.loadResourceSocialPanel(lesson.id);

  const footerEl = document.getElementById('course-player-footer');
  if (footerEl) {
    footerEl.innerHTML = lesson.content_type === 'quiz'
      ? ''
      : hasAutoGrade
        ? `<p id="lesson-live-score" class="text-center text-sm font-bold text-slate-500">La nota se guarda automáticamente mientras completas la actividad.</p>`
        : window._completionsCache.has(lesson.id)
          ? `<div class="text-center text-sm font-bold text-emerald-500"><i class="fas fa-circle-check"></i> Ya completaste este recurso</div>`
          : `<button class="btn-primary-tw w-full h-12 text-xs uppercase font-bold" id="btn-mark-lesson-seen" onclick="window.markLessonSeen('${lesson.id}')"><i class="fas fa-circle-check"></i> Marcar como visto</button>`;
  }

  if (lesson.content_type === 'scorm') {
    // La API SCORM tiene que existir (con el avance guardado) ANTES de que el
    // paquete arranque: el paquete la busca una sola vez al cargar.
    window.initScormSession(lesson.id).finally(() => window.loadIframeViaFetch('scorm-frame', lesson.content_url, lesson.id));
  } else if (lesson.content_type === 'html5') {
    window.loadIframeViaFetch('html5-frame', lesson.content_url, lesson.id);
  } else if (lesson.content_type === 'h5p') {
    window.initH5PSession(lesson);
  }

  window.renderCourseSidebar();
}

// Construye el árbol de comentarios (top-level + respuestas anidadas) con
// like por comentario -- lo usan tanto el panel del estudiante como el del
// docente, cada uno pasando sus propios likeFn/replyFn.
// handlers-audit: window.toggleTeacherCommentLike('x', 'x', 0) ;; window.postTeacherResourceComment('x', 'x') ;; window.toggleResourceCommentLike('x', 'x', 0) ;; window.postResourceComment('x', 'x', 'x') -- (likeFn/replyFn que pasan los dos llamadores)
window.buildResourceCommentsHtml = function buildResourceCommentsHtml(comments, likeRows, fns) {
  const sanitizeInput = window.sanitizeInput || ((v) => v);
  const currentUserId = window.currentUser?.id;

  const likesByComment = new Map();
  (likeRows || []).forEach(l => {
    if (!likesByComment.has(l.comment_id)) likesByComment.set(l.comment_id, []);
    likesByComment.get(l.comment_id).push(l.user_id);
  });

  const childrenByParent = new Map();
  const roots = [];
  const byId = new Map(comments.map(c => [c.id, c]));
  comments.forEach(c => {
    if (c.parent_id && byId.has(c.parent_id)) {
      if (!childrenByParent.has(c.parent_id)) childrenByParent.set(c.parent_id, []);
      childrenByParent.get(c.parent_id).push(c);
    } else {
      roots.push(c);
    }
  });

  const renderNode = (c) => {
    const likes = likesByComment.get(c.id) || [];
    const likedByMe = likes.includes(currentUserId);
    const kids = childrenByParent.get(c.id) || [];
    return `
      <div class="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 text-xs">
        <span class="font-bold ${c.author_role === 'docente' ? 'text-primary' : 'text-slate-600 dark:text-slate-300'}">${sanitizeInput(c.author_name)}${c.author_role === 'docente' ? ' <i class="fas fa-chalkboard-user"></i>' : ''}</span>
        <p class="text-slate-500 dark:text-slate-400 mt-0.5">${sanitizeInput(c.content)}</p>
        ${c.attachment_url ? `<a href="${window.safeUrl(c.attachment_url)}" target="_blank" rel="noopener" class="block mt-1.5">${/\.(png|jpe?g|gif|webp)$/i.test(c.attachment_url) ? `<img src="${window.safeUrl(c.attachment_url)}" class="max-h-32 rounded-lg border border-slate-200 dark:border-slate-700">` : `<span class="text-[0.65rem] font-bold text-primary"><i class="fas fa-paperclip"></i> Ver archivo adjunto</span>`}</a>` : ''}
        <div class="flex items-center gap-3 mt-1.5">
          <button class="text-[0.65rem] font-bold ${likedByMe ? 'text-rose-500' : 'text-slate-400 hover:text-rose-400'}" onclick="${fns.likeFn(c.id, likedByMe)}"><i class="fa${likedByMe ? 's' : 'r'} fa-heart"></i>${likes.length ? ' ' + likes.length : ''}</button>
          <button class="text-[0.65rem] font-bold text-slate-400 hover:text-primary" onclick="window.toggleCommentReplyBox('${c.id}')"><i class="fas fa-reply"></i> Responder</button>
        </div>
        <div id="reply-box-${c.id}" class="hidden mt-2 flex gap-2 pl-3 border-l-2 border-slate-200 dark:border-slate-700">
          <input id="reply-input-${c.id}" class="input-field-tw h-8 text-xs flex-1" placeholder="Responder...">
          <button class="btn-primary-tw h-8 px-3 text-[0.65rem] uppercase font-bold shrink-0" onclick="${fns.replyFn(c.id)}"><i class="fas fa-paper-plane"></i></button>
        </div>
        ${kids.length ? `<div class="mt-2 pl-3 border-l-2 border-slate-100 dark:border-slate-800 space-y-2">${kids.map(renderNode).join('')}</div>` : ''}
      </div>
    `;
  };

  return roots.length ? roots.map(renderNode).join('') : '<p class="text-xs text-slate-400">Todavía no hay comentarios.</p>';
};

window.toggleCommentReplyBox = function toggleCommentReplyBox(commentId) {
  document.getElementById(`reply-box-${commentId}`)?.classList.toggle('hidden');
};

// Nota personal privada + comentarios de equipo por recurso (estudiante).
window.loadResourceSocialPanel = async function loadResourceSocialPanel(lessonId) {
  const panel = document.getElementById('resource-social-panel');
  if (!panel) return;
  panel.innerHTML = '<p class="text-xs text-slate-400"><i class="fas fa-spinner fa-spin"></i> Cargando notas y comentarios...</p>';

  const _supabase = window._supabase;
  const currentUser = window.currentUser;

  const [{ data: notes }, { data: memberships }] = await Promise.all([
    _supabase.from('resource_notes').select('id, content').eq('lesson_id', lessonId).eq('student_id', currentUser.id).order('created_at', { ascending: true }),
    _supabase.from('group_members').select('group_id').eq('student_id', currentUser.id),
  ]);

  const groupId = memberships?.[0]?.group_id || null;
  let comments = [];
  let likes = [];
  if (groupId) {
    const { data } = await _supabase.from('resource_comments').select('*').eq('lesson_id', lessonId).eq('group_id', groupId).order('created_at', { ascending: true });
    comments = data || [];
    const ids = comments.map(c => c.id);
    if (ids.length) {
      const { data: likeData } = await _supabase.from('resource_comment_likes').select('comment_id, user_id').in('comment_id', ids);
      likes = likeData || [];
    }
  }

  window.renderResourceSocialPanel(lessonId, notes || [], comments, groupId, likes);
};

window.renderResourceSocialPanel = function renderResourceSocialPanel(lessonId, notes, comments, groupId, likes) {
  const panel = document.getElementById('resource-social-panel');
  if (!panel) return;
  const sanitizeInput = window.sanitizeInput || ((v) => v);

  const commentsHtml = groupId ? window.buildResourceCommentsHtml(comments, likes, {
    likeFn: (id, liked) => `window.toggleResourceCommentLike('${lessonId}', '${id}', ${liked})`,
    replyFn: (id) => `window.postResourceComment('${lessonId}', '${groupId}', '${id}')`,
  }) : '';

  const notesHtml = notes.length ? notes.map(n => `
    <div class="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 text-xs">
      <p class="text-slate-600 dark:text-slate-300">${sanitizeInput(n.content)}</p>
    </div>
  `).join('') : '<p class="text-xs text-slate-400">Todavía no escribiste notas.</p>';

  panel.innerHTML = `
    <div class="grid grid-cols-1 md:grid-cols-2 gap-5">
      <div>
        <h4 class="text-xs font-black uppercase text-slate-400 tracking-widest mb-2"><i class="fas fa-note-sticky"></i> Mis notas personales</h4>
        <p class="text-[0.6rem] text-slate-400 mb-2"><i class="fas fa-lock"></i> Privadas -- solo tú las ves, nadie puede responderlas ni darles like.</p>
        <div id="resource-notes-list" class="space-y-2 max-h-52 overflow-y-auto custom-scrollbar mb-2 pr-1">${notesHtml}</div>
        <div class="flex gap-2">
          <input id="resource-note-input" class="input-field-tw h-9 text-sm flex-1" placeholder="Escribe una nota nueva...">
          <button class="btn-primary-tw h-9 px-4 text-xs uppercase font-bold shrink-0" onclick="window.postResourceNote('${lessonId}')"><i class="fas fa-paper-plane"></i></button>
        </div>
      </div>
      <div>
        <h4 class="text-xs font-black uppercase text-slate-400 tracking-widest mb-2"><i class="fas fa-comments"></i> Comentarios del equipo</h4>
        ${!groupId ? `<p class="text-xs text-slate-400">Forma parte de un equipo para comentar acá.</p>` : `
          <div id="resource-comments-list" class="space-y-2 max-h-52 overflow-y-auto custom-scrollbar mb-2 pr-1">${commentsHtml}</div>
          <div id="resource-comment-attachment-preview" class="hidden mb-2"></div>
          <div class="flex gap-2">
            <input id="resource-comment-input" class="input-field-tw h-9 text-sm flex-1" placeholder="Escribe un comentario...">
            <label class="w-9 h-9 shrink-0 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-400 hover:text-primary flex items-center justify-center cursor-pointer" title="Adjuntar captura o archivo (evidencia)">
              <i class="fas fa-paperclip"></i>
              <input type="file" id="resource-comment-file" class="hidden" accept="image/*,.pdf" onchange="window.previewResourceCommentAttachment(this)">
            </label>
            <button class="btn-primary-tw h-9 px-4 text-xs uppercase font-bold shrink-0" onclick="window.postResourceComment('${lessonId}', '${groupId}', null)"><i class="fas fa-paper-plane"></i></button>
          </div>
        `}
      </div>
    </div>
  `;
};

window.postResourceNote = async function postResourceNote(lessonId) {
  const input = document.getElementById('resource-note-input');
  if (!input) return;
  const content = input.value.trim();
  if (!content) return;

  const { error } = await window._supabase.from('resource_notes').insert({
    lesson_id: lessonId,
    student_id: window.currentUser.id,
    content,
  });

  if (error) {
    const msg = error.message.includes('CONTENIDO_INAPROPIADO') ? 'Esa nota tiene lenguaje no permitido' : error.message;
    return window.showToast('<i class="fas fa-circle-xmark"></i> ' + msg, 'error');
  }
  window.loadResourceSocialPanel(lessonId);
};

window.previewResourceCommentAttachment = function previewResourceCommentAttachment(input) {
  const preview = document.getElementById('resource-comment-attachment-preview');
  if (!preview) return;
  const file = input.files?.[0];
  if (!file) { preview.classList.add('hidden'); preview.innerHTML = ''; return; }
  preview.classList.remove('hidden');
  preview.innerHTML = `<span class="inline-flex items-center gap-2 text-[0.65rem] font-bold text-primary bg-primary/10 px-2 py-1 rounded-lg"><i class="fas fa-paperclip"></i> ${window.sanitizeInput(file.name)} <i class="fas fa-times cursor-pointer" onclick="document.getElementById('resource-comment-file').value=''; window.previewResourceCommentAttachment(document.getElementById('resource-comment-file'));"></i></span>`;
};

window.postResourceComment = async function postResourceComment(lessonId, groupId, parentId) {
  const inputId = parentId ? `reply-input-${parentId}` : 'resource-comment-input';
  const input = document.getElementById(inputId);
  if (!input) return;
  const content = input.value.trim();
  if (!content) return;
  const userData = window.userData || {};

  // Adjunto (evidencia de tarea) -- solo disponible en el comentario raíz,
  // no en respuestas, para mantener el input simple.
  const fileInput = !parentId ? document.getElementById('resource-comment-file') : null;
  const file = fileInput?.files?.[0];
  let attachment_url = null;
  if (file) {
    const fileName = `${window.currentUser.id}/${Date.now()}_${file.name.replace(/[^a-zA-Z0-9.]/g, '_')}`;
    const { error: uploadError } = await window._supabase.storage.from('comment-attachments').upload(fileName, file);
    if (uploadError) return window.showToast('<i class="fas fa-circle-xmark"></i> Error subiendo el adjunto: ' + uploadError.message, 'error');
    const { data } = window._supabase.storage.from('comment-attachments').getPublicUrl(fileName);
    attachment_url = data.publicUrl;
  }

  const { error } = await window._supabase.from('resource_comments').insert({
    lesson_id: lessonId,
    group_id: groupId,
    parent_id: parentId || null,
    author_id: window.currentUser.id,
    author_name: userData.full_name || 'Estudiante',
    author_role: window.userRole,
    content,
    attachment_url,
  });

  if (error) {
    const msg = error.message.includes('CONTENIDO_INAPROPIADO') ? 'Ese comentario tiene lenguaje no permitido' : error.message;
    return window.showToast('<i class="fas fa-circle-xmark"></i> ' + msg, 'error');
  }
  if (fileInput) { fileInput.value = ''; window.previewResourceCommentAttachment(fileInput); }
  if (typeof checkAllBadges === 'function') checkAllBadges(window.currentUser.id, { force: true });
  window.loadResourceSocialPanel(lessonId);
};

window.toggleResourceCommentLike = async function toggleResourceCommentLike(lessonId, commentId, likedByMe) {
  const userId = window.currentUser.id;
  if (likedByMe) {
    await window._supabase.from('resource_comment_likes').delete().eq('comment_id', commentId).eq('user_id', userId);
  } else {
    const { error } = await window._supabase.from('resource_comment_likes').insert({ comment_id: commentId, user_id: userId });
    if (error) return window.showToast('<i class="fas fa-circle-xmark"></i> ' + error.message, 'error');
    window.checkCommentAuthorBadges?.(commentId);
  }
  window.loadResourceSocialPanel(lessonId);
};

function renderQuizPlayerHtml(lesson) {
  const sanitizeInput = window.sanitizeInput || ((v) => v);
  const completion = window._completionsCache?.get(lesson.id);
  const questions = lesson.quiz_data || [];

  if (completion?.score != null) {
    return `<div class="text-center py-16">
      <i class="fas fa-circle-check text-5xl text-emerald-500 mb-4"></i>
      <p class="text-2xl font-black text-slate-800 dark:text-white">${Math.round(completion.score)}%</p>
      <p class="text-sm text-slate-400 mt-2">Ya respondiste este quiz.</p>
    </div>`;
  }

  return `
    <div class="space-y-5" id="quiz-player-form">
      ${questions.map((q, i) => `
        <div class="p-5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
          <p class="font-bold text-sm text-slate-800 dark:text-white mb-3">${i + 1}. ${sanitizeInput(q.question)}</p>
          ${q.type === 'mc' ? q.options.map((opt, oi) => `
            <label class="flex items-center gap-2 py-1.5 text-sm text-slate-600 dark:text-slate-300 cursor-pointer">
              <input type="radio" name="quiz-q-${i}" value="${oi}"> ${sanitizeInput(opt)}
            </label>
          `).join('') : ''}
          ${q.type === 'tf' ? `
            <label class="flex items-center gap-2 py-1.5 text-sm text-slate-600 dark:text-slate-300 cursor-pointer">
              <input type="radio" name="quiz-q-${i}" value="true"> Verdadero
            </label>
            <label class="flex items-center gap-2 py-1.5 text-sm text-slate-600 dark:text-slate-300 cursor-pointer">
              <input type="radio" name="quiz-q-${i}" value="false"> Falso
            </label>
          ` : ''}
          ${q.type === 'number' || q.type === 'range' ? `
            <input type="number" class="input-field-tw h-10 text-sm" id="quiz-q-${i}" placeholder="Tu respuesta">
          ` : ''}
          ${q.type === 'text' ? `
            <textarea class="input-field-tw text-sm" id="quiz-q-${i}" rows="3" placeholder="Tu respuesta"></textarea>
          ` : ''}
        </div>
      `).join('')}
      <button class="btn-primary-tw w-full h-12 text-xs uppercase font-bold" onclick="window.submitQuizAnswers('${lesson.id}')"><i class="fas fa-paper-plane"></i> Enviar Respuestas</button>
    </div>
  `;
}

window.submitQuizAnswers = async function submitQuizAnswers(lessonId) {
  const { items } = window._activeCourse || {};
  const lesson = (items || []).find(l => l.id === lessonId);
  if (!lesson) return;
  const questions = lesson.quiz_data || [];

  const answers = [];
  let correct = 0;
  let graded = 0;

  questions.forEach((q, i) => {
    let raw = null;
    if (q.type === 'mc' || q.type === 'tf') {
      raw = document.querySelector(`input[name="quiz-q-${i}"]:checked`)?.value ?? null;
    } else {
      raw = document.getElementById(`quiz-q-${i}`)?.value?.trim() || null;
    }
    answers.push(raw);

    if (q.type === 'text') return; // se califica manual, no entra al puntaje automático

    graded++;
    if (q.type === 'mc' && raw !== null && parseInt(raw, 10) === q.correctIndex) correct++;
    if (q.type === 'tf' && raw !== null && (raw === 'true') === q.correctBool) correct++;
    if (q.type === 'number' && raw !== null && !isNaN(parseFloat(raw)) && Math.abs(parseFloat(raw) - q.correctNumber) <= (q.tolerance || 0)) correct++;
    if (q.type === 'range' && raw !== null && !isNaN(parseFloat(raw)) && parseFloat(raw) >= q.min && parseFloat(raw) <= q.max) correct++;
  });

  const score = graded > 0 ? (correct / graded) * 100 : 0;

  await persistLessonScore(lessonId, score, 'completed', { answers });
  window.showToast(`<i class="fas fa-circle-check"></i> ¡Quiz enviado! Nota: ${Math.round(score)}%`, 'success');

  const nextIndex = window._activeCourseIndex + 1;
  if (nextIndex < items.length) {
    window.selectCourseResource(nextIndex);
  } else {
    window.renderCourseSidebar();
    const footerEl = document.getElementById('course-player-footer');
    if (footerEl) footerEl.innerHTML = `<div class="text-center text-sm font-bold text-emerald-500"><i class="fas fa-circle-check"></i> ¡Completaste todo el curso!</div>`;
  }
}

window.markLessonSeen = async function markLessonSeen(lessonId) {
  const btn = document.getElementById('btn-mark-lesson-seen');
  if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>'; }

  const payload = { lesson_id: lessonId, student_id: window.currentUser.id };
  const { queued, error } = await upsertLessonCompletion(payload);

  if (error) {
    window.showToast('<i class="fas fa-circle-xmark"></i> ' + error.message, 'error');
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-circle-check"></i> Marcar como visto'; }
    return;
  }

  window._completionsCache.set(lessonId, {});
  window.showToast(queued
    ? '<i class="fas fa-cloud-slash"></i> Guardado en este dispositivo -- se sincroniza al reconectar'
    : '<i class="fas fa-circle-check"></i> ¡Recurso marcado como visto!', 'success');

  const { items } = window._activeCourse || {};
  if (items) {
    // Auto-avanzar al siguiente recurso recién desbloqueado, si existe.
    const nextIndex = window._activeCourseIndex + 1;
    if (nextIndex < items.length) {
      window.selectCourseResource(nextIndex);
    } else {
      window.renderCourseSidebar();
      const footerEl = document.getElementById('course-player-footer');
      if (footerEl) footerEl.innerHTML = `<div class="text-center text-sm font-bold text-emerald-500"><i class="fas fa-circle-check"></i> ¡Completaste todo el curso!</div>`;
    }
  }
}

// ================================================
// RUNTIME SCORM (API 1.2 + 2004) -- captura nota real
// ================================================
// El contenido SCORM, corriendo dentro del iframe, busca la API subiendo
// por la cadena de window.parent hasta encontrar un objeto `API`
// (SCORM 1.2) o `API_1484_11` (SCORM 2004). Como el iframe es hijo
// directo de esta página, alcanza con exponerlos acá.
// Escribe una completion de lección con resiliencia offline -- antes esto
// (y markLessonSeen) hacían el upsert directo sin chequear el error: sin
// conexión, el progreso se perdía en silencio (ni error ni reintento).
// Ahora, si falla (típicamente por estar offline), se encola en
// SyncManager y se sincroniza solo al volver la conexión.
async function upsertLessonCompletion(payload) {
  // Nodo escolar: el progreso se guarda en la Raspberry y ella lo sube a la
  // nube cuando tenga señal.
  if (window.isNodeSession) {
    try {
      const r = await window.nodeApi('/api/completions', { method: 'POST', body: { lesson_id: payload.lesson_id, score: payload.score ?? null, status: payload.status || 'completed' } });
      if (r?.xp) window.showToast?.(`<i class="fas fa-star"></i> +${r.xp} XP`, 'success');
      return { queued: false, error: null };
    } catch (e) {
      return { queued: false, error: e };
    }
  }
  // +10 XP la primera vez que se completa la lección (la nube lo paga sola con un disparador; ver migrations/xp-events.sql).
  const firstTime = (payload.status || 'completed') === 'completed' && !window._completionsCache?.has?.(payload.lesson_id);
  const { error } = await window._supabase.from('lesson_completions').upsert(payload, { onConflict: 'lesson_id,student_id' });
  if (!error) {
    if (firstTime) window.showToast?.('<i class="fas fa-star"></i> +10 XP', 'success');
    return { queued: false, error: null };
  }

  if (navigator.onLine) return { queued: false, error }; // error real, no de conectividad
  await window._syncManager?.enqueue('mark_lesson_complete', payload);
  return { queued: true, error: null };
}

async function persistLessonScore(lessonId, score, status, rawData) {
  const payload = {
    lesson_id: lessonId,
    student_id: window.currentUser.id,
    score: score === null || isNaN(score) ? null : score,
    status: status || null,
    raw_data: rawData,
    completed_at: new Date().toISOString(),
  };
  const { queued } = await upsertLessonCompletion(payload);
  if (queued) window.showToast('<i class="fas fa-cloud-slash"></i> Nota guardada en este dispositivo -- se sincroniza al reconectar', 'info');

  if (window._completionsCache) {
    window._completionsCache.set(lessonId, { score, status });
    window.renderCourseSidebar?.();
  }
}

function updateLiveScoreLabel(score, status) {
  const el = document.getElementById('lesson-live-score');
  if (!el) return;
  const pct = score !== null && !isNaN(score) ? `${Math.round(score)}%` : '--';
  el.innerHTML = `<i class="fas fa-circle-check text-emerald-500 mr-1"></i> Nota actual: <strong>${pct}</strong> ${status ? `(${window.sanitizeInput(status)})` : ''}`;
}

// Carga el HTML de entrada (SCORM/HTML5) por fetch() y lo mete con srcdoc
// en vez de navegar el iframe a la URL directamente -- ver el comentario
// largo en selectCourseResource() sobre por qué src="" no funciona (Supabase
// pisa el Content-Type a text/plain + CSP sandbox en cualquier respuesta
// HTML servida a un cliente, y de paso deja el iframe en otro origen).
// El iframe srcdoc comparte ORIGEN con Quetzal, así que el localStorage del
// paquete (que guarda su avance con una clave fija por curso) lo veían todos:
// el alumno anterior en el mismo navegador, o el docente al previsualizar. Eso
// era el "al entrar ya marca 100%" con "Nota actual: --" (la barra leía un
// avance ajeno y el paquete aún no había reportado ninguna nota). Se inyecta
// antes de cualquier script del paquete un localStorage/sessionStorage con
// prefijo por usuario+lección: cada alumno ve solo lo suyo, sin tocar el ZIP.
function withIsolatedStorage(html, scopeKey) {
  return globalThis.LessonFrame.withIsolatedStorage(html, scopeKey);
}

// Un srcdoc no tiene URL propia: sus enlaces relativos («index.html», «./», «/», «») se resuelven contra la app y abrirían Quetzal DENTRO del visor.
// Dos defensas: (1) <base href> hacia la carpeta del recurso (antes solo lo ponía el servidor para los zip SCORM) y (2) un clic delegado en el
// documento del iframe (mismo origen) que frena los enlaces a la plataforma o con target _top/_parent y manda los externos a otra pestaña.
function guardIframeLinks(iframe) {
  if (iframe.dataset.pxLinkGuard) return;
  iframe.dataset.pxLinkGuard = '1';
  const bound = new WeakSet();
  const bind = () => {
    let doc = null;
    try { doc = iframe.contentDocument; } catch (e) { /* otro origen: no se puede vigilar */ }
    if (!doc || bound.has(doc)) return;
    bound.add(doc);
    const linkOf = (ev) => ev.target?.closest?.('a[href], area[href]');
    const kindOf = (a) => classifyLink({ href: a.getAttribute('href'), target: a.getAttribute('target'), baseUrl: doc.baseURI, appOrigin: window.location.origin });
    doc.addEventListener('click', (ev) => {
      const a = linkOf(ev);
      if (!a) return;
      const kind = kindOf(a);
      if (kind === 'platform') ev.preventDefault();
      else if (kind === 'external') { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener noreferrer'); }
    }, true);
    // Con el <base>, «#ancla» navegaría a la carpeta del recurso: se cambia el hash del propio documento (sirve también a los paquetes con rutas #/pagina).
    doc.addEventListener('click', (ev) => {
      const a = linkOf(ev);
      if (!a || ev.defaultPrevented || kindOf(a) !== 'hash') return;
      ev.preventDefault();
      try { doc.defaultView.location.hash = a.getAttribute('href').trim().slice(1); } catch (e) { /* sin desplazamiento */ }
    });
  };
  iframe.addEventListener('load', bind);
}

// ¿El service worker activo ya conoce la ruta del visor? (uno de una versión anterior la mandaría al servidor y daría 404).
let lessonFrameReady = null;
function lessonFrameScope() {
  if (lessonFrameReady) return lessonFrameReady;
  lessonFrameReady = (async () => {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) return null;
    const reg = await Promise.race([navigator.serviceWorker.ready, new Promise(r => setTimeout(() => r(null), 4000))]);
    if (!reg?.active) return null;
    // Por mensaje y no por fetch: así funciona aunque esta pestaña todavía no esté controlada por el service worker.
    const ok = await new Promise(resolve => {
      const ch = new MessageChannel();
      const t = setTimeout(() => resolve(false), 1500);
      ch.port1.onmessage = (e) => { clearTimeout(t); resolve(!!e.data?.lessonFrame); };
      try { reg.active.postMessage({ type: 'PX_LESSON_FRAME_PING' }, [ch.port2]); } catch { clearTimeout(t); resolve(false); }
    });
    return ok ? reg.scope : null;
  })().then(scope => { if (!scope) lessonFrameReady = null; return scope; });
  return lessonFrameReady;
}

/**
 * Dirección que el iframe puede abrir DIRECTO (sin srcdoc), o null:
 *  - servidor de la escuela: el contenido es del mismo origen y el nodo entrega el HTML con su tipo correcto (y aísla el almacenamiento con ?pxscope);
 *  - nube: la ruta leccion-visor/ del service worker (ver js/lesson-frame.js).
 */
async function lessonFrameSrc(url, scopeKey) {
  let abs;
  try { abs = new URL(globalThis.LessonFrame.entryToStorageUrl(new URL(url, document.baseURI).href)); } catch { return null; }
  if (abs.origin === window.location.origin) {
    if (scopeKey) abs.searchParams.set(globalThis.LessonFrame.SCOPE_PARAM, scopeKey);
    return abs.href;
  }
  if (!globalThis.LessonFrame.isProxyableStorageUrl(abs.href)) return null;
  const scope = await lessonFrameScope();
  return scope ? globalThis.LessonFrame.frameUrlFor(abs.href, scope, scopeKey) : null;
}

window.loadIframeViaFetch = async function loadIframeViaFetch(iframeId, url, scope) {
  const iframe = document.getElementById(iframeId);
  if (!iframe || !url) return;
  const userId = window.currentUser?.id;
  const scopeKey = scope && userId ? `${userId}:${scope}` : null;
  // Camino normal: el iframe navega a una dirección propia. Un iframe srcdoc hereda la CSP de la app (sin scripts en línea
  // ni <base> externo desde la v1.0.260) y el paquete no arrancaba.
  const direct = await lessonFrameSrc(url, scopeKey).catch(() => null);
  if (direct) {
    guardIframeLinks(iframe);
    iframe.removeAttribute('srcdoc');
    iframe.src = direct;
    return;
  }
  // Respaldo (navegador sin service worker o uno viejo todavía activo): el método anterior. Los paquetes que necesitan scripts
  // en línea no arrancan así; se avisa debajo del visor para que recargue.
  if (!document.getElementById(`${iframeId}-hint`)) {
    iframe.insertAdjacentHTML('afterend', `<p id="${iframeId}-hint" class="text-xs text-slate-500 dark:text-slate-400 mt-2"><i class="fas fa-circle-info mr-1"></i>Si el recurso no responde, recarga la página para terminar de actualizar Quetzal.</p>`);
  }
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const html = injectBaseHref(await res.text(), iframeBaseFolder(url, document.baseURI));
    guardIframeLinks(iframe);
    iframe.srcdoc = scopeKey ? withIsolatedStorage(html, scopeKey) : html;
  } catch (e) {
    console.error('Error cargando contenido embebido:', e);
    iframe.srcdoc = '<p style="font-family:sans-serif;color:#e11d48;padding:24px;text-align:center;">No se pudo cargar el contenido.</p>';
  }
}

// SCORM reporta la nota en bruto (score.raw) con su mínimo y máximo, o escalada
// (score.scaled, de -1 a 1, solo 2004). La app guarda siempre un PORCENTAJE
// 0-100: antes se tomaba raw tal cual, así que un paquete que califica sobre
// 10 y reportaba 8 quedaba con 8 % en vez de 80 %.
function scormPercent(c) {
  const clamp = (v) => Math.min(100, Math.max(0, v));
  if (c.scaled != null && !isNaN(c.scaled)) return clamp(c.scaled * 100);
  if (c.raw == null || isNaN(c.raw)) return null;
  const min = c.min != null && !isNaN(c.min) ? c.min : 0;
  if (c.max != null && !isNaN(c.max) && c.max > min) return clamp(((c.raw - min) / (c.max - min)) * 100);
  return clamp(c.raw);
}

// ---------- Estado SCORM para RETOMAR donde quedó ----------
// Los paquetes guardan su avance en cmi.suspend_data y cmi.location
// (cmi.core.lesson_location en 1.2). Antes no se guardaba nada de eso: al
// volver a abrir un curso largo el estudiante empezaba de cero. Ahora todo lo
// que el paquete escribe se guarda en lesson_completions.raw_data.scorm (y una
// copia en el dispositivo para retomar sin internet) y se le devuelve al abrir.
const SCORM_LOCAL_KEY = (lessonId) => `px:scorm:${window.currentUser?.id || 'anon'}:${lessonId}`;

async function loadScormState(lessonId) {
  let local = null;
  try { local = JSON.parse(localStorage.getItem(SCORM_LOCAL_KEY(lessonId)) || 'null'); } catch (e) { }
  let remote = null;
  if (!window.isNodeSession && navigator.onLine && window.currentUser?.id) {
    try {
      const { data } = await window._supabase.from('lesson_completions').select('raw_data')
        .eq('lesson_id', lessonId).eq('student_id', window.currentUser.id).maybeSingle();
      remote = data?.raw_data?.scorm || null;
    } catch (e) { }
  }
  if (local && remote) return (local.ts || 0) >= (remote.ts || 0) ? local : remote;
  return local || remote || null;
}

// Tiempo SCORM: 1.2 usa HHHH:MM:SS(.SS); 2004 usa ISO 8601 (PT1H2M3.5S).
function scormTimeToSeconds(v) {
  const s = String(v || '').trim();
  if (!s) return 0;
  const iso = s.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?)?$/i);
  if (iso) return (+(iso[1] || 0)) * 86400 + (+(iso[2] || 0)) * 3600 + (+(iso[3] || 0)) * 60 + (+(iso[4] || 0));
  const hms = s.match(/^(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/);
  if (hms) return (+hms[1]) * 3600 + (+hms[2]) * 60 + (+hms[3]);
  return 0;
}
function secondsToScorm12(t) {
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = Math.floor(t % 60);
  return `${String(h).padStart(4, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
function secondsToIso(t) {
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = Math.round(t % 60);
  return `PT${h}H${m}M${s}S`;
}

// Estado del recurso para la app: solo "completed" desbloquea el siguiente.
// Antes se guardaba tal cual lo que mandaba el paquete, y estados como
// "not attempted", "browsed" o "unknown" contaban como terminado.
function scormAppStatus(d) {
  const s12 = d['cmi.core.lesson_status'];
  if (s12 != null) return ['completed', 'passed', 'failed'].includes(s12) ? 'completed' : 'incomplete';
  const comp = d['cmi.completion_status'], succ = d['cmi.success_status'];
  if (comp === 'completed' || succ === 'passed' || succ === 'failed') return 'completed';
  return comp || succ ? 'incomplete' : null;
}

function scormScoreFromData(d) {
  const n = (k) => (d[k] === undefined || d[k] === '' ? null : parseFloat(d[k]));
  return scormPercent({
    raw: n('cmi.core.score.raw') ?? n('cmi.score.raw'),
    min: n('cmi.core.score.min') ?? n('cmi.score.min'),
    max: n('cmi.core.score.max') ?? n('cmi.score.max'),
    scaled: n('cmi.score.scaled'),
  });
}

window.initScormSession = async function initScormSession(lessonId) {
  const studentId = window.currentUser?.id || '';
  const studentName = window.userData?.full_name || '';
  const prev = await loadScormState(lessonId);
  const state = { ts: Date.now(), total_s: prev?.total_s || 0, data: { ...(prev?.data || {}) } };
  const d = state.data;
  // Si el paquete dejó avance guardado, se le indica que es una reanudación.
  const resuming = !!(d['cmi.suspend_data'] || d['cmi.core.lesson_location'] || d['cmi.location']);
  let dirty = false, timer = null, finished = false;

  const saveLocal = () => { try { localStorage.setItem(SCORM_LOCAL_KEY(lessonId), JSON.stringify(state)); } catch (e) { } };
  const flush = () => {
    clearTimeout(timer); timer = null;
    if (!dirty) return;
    dirty = false;
    const score = scormScoreFromData(d);
    const status = scormAppStatus(d);
    persistLessonScore(lessonId, score, status, { scorm: state });
    updateLiveScoreLabel(score, status);
  };
  // Muchos paquetes llaman Commit cada pocos segundos: se guarda en el
  // dispositivo al instante y en la nube como máximo cada 5 s.
  const commit = (force) => {
    state.ts = Date.now();
    dirty = true;
    saveLocal();
    if (force) flush(); else if (!timer) timer = setTimeout(flush, 5000);
    return 'true';
  };
  const finish = (sessionKey) => {
    if (finished) return 'true';
    finished = true;
    state.total_s += scormTimeToSeconds(d[sessionKey]);
    return commit(true);
  };
  const count = (prefix) => {
    let max = -1;
    const re = new RegExp('^' + prefix.replace(/\./g, '\\.') + '\\.(\\d+)\\.');
    Object.keys(d).forEach(k => { const m = k.match(re); if (m) max = Math.max(max, +m[1]); });
    return String(max + 1);
  };

  const get12 = (key) => {
    switch (key) {
      case 'cmi.core.student_id': return studentId;
      case 'cmi.core.student_name': return studentName;
      case 'cmi.core.lesson_status': return d[key] || 'not attempted';
      case 'cmi.core.entry': return resuming ? 'resume' : 'ab-initio';
      case 'cmi.core.credit': return 'credit';
      case 'cmi.core.lesson_mode': return 'normal';
      case 'cmi.core.total_time': return secondsToScorm12(state.total_s);
      case 'cmi.interactions._count': return count('cmi.interactions');
      case 'cmi.objectives._count': return count('cmi.objectives');
      case 'cmi.launch_data': return '';
      default: return d[key] ?? '';
    }
  };
  const get2004 = (key) => {
    switch (key) {
      case 'cmi._version': return '1.0';
      case 'cmi.learner_id': return studentId;
      case 'cmi.learner_name': return studentName;
      case 'cmi.completion_status': return d[key] || 'unknown';
      case 'cmi.success_status': return d[key] || 'unknown';
      case 'cmi.entry': return resuming ? 'resume' : 'ab-initio';
      case 'cmi.credit': return 'credit';
      case 'cmi.mode': return 'normal';
      case 'cmi.total_time': return secondsToIso(state.total_s);
      case 'cmi.interactions._count': return count('cmi.interactions');
      case 'cmi.objectives._count': return count('cmi.objectives');
      case 'cmi.launch_data': return '';
      default: return d[key] ?? '';
    }
  };
  const set = (key, value) => {
    if (typeof key !== 'string' || !key.startsWith('cmi.')) return 'false';
    d[key] = String(value ?? '');
    if (/score|status/.test(key)) commit(false);
    return 'true';
  };

  window.API = {
    LMSInitialize: () => 'true',
    LMSFinish: () => finish('cmi.core.session_time'),
    LMSCommit: () => commit(false),
    LMSGetValue: get12,
    LMSSetValue: set,
    LMSGetLastError: () => '0',
    LMSGetErrorString: () => '',
    LMSGetDiagnostic: () => '',
  };
  window.API_1484_11 = {
    Initialize: () => 'true',
    Terminate: () => finish('cmi.session_time'),
    Commit: () => commit(false),
    GetValue: get2004,
    SetValue: set,
    GetLastError: () => '0',
    GetErrorString: () => '',
    GetDiagnostic: () => '',
  };
  window._scormSession = { flush, state };
  updateLiveScoreLabel(scormScoreFromData(d), scormAppStatus(d));
};

window.teardownScormSession = function teardownScormSession() {
  // Lo que el paquete escribió y aún no se mandó a la nube se guarda antes de salir.
  window._scormSession?.flush();
  delete window.API;
  delete window.API_1484_11;
  delete window._scormSession;
};

// Si se cierra la pestaña o se pasa a otra app, se guarda lo pendiente.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') window._scormSession?.flush();
});

// ================================================
// RUNTIME H5P -- captura nota vía eventos xAPI
// ================================================
// h5p-standalone guarda TODO en globales compartidos (window.H5P,
// window.H5PIntegration) y está pensado para UNA actividad por carga de
// página: el segundo H5P fallaba y antes se "arreglaba" recargando la app
// entera. Ahora cada recurso H5P corre en su propio iframe
// (vendor/h5p-standalone/player.html) con globales limpios -- se puede
// pasar de un H5P a otro sin recargar. Notas y altura llegan por
// postMessage desde ese iframe (mismo origen).
function stopH5PSession() {
  if (window._h5pMessageHandler) window.removeEventListener('message', window._h5pMessageHandler);
  window._h5pMessageHandler = null;
  clearTimeout(window._h5pTimeout);
}
window.stopH5PSession = stopH5PSession;

window.initH5PSession = async function initH5PSession(lesson) {
  const container = document.getElementById('h5p-container');
  if (!container) return;
  stopH5PSession();

  // Un curso puede tener varios recursos H5P -- cada uno necesita su
  // propio acumulador de puntaje (algunos H5P, como Video Interactivo,
  // disparan VARIAS interacciones internas -- multi-choice con nota real,
  // preguntas abiertas sin nota, etc. -- y hay que sumarlas, no quedarnos
  // solo con la última que llegó, o una interacción sin nota pisa la nota
  // real de otra que sí tenía).
  const scoredInteractions = new Map();

  const frame = document.createElement('iframe');
  frame.src = `${h5pVendorUrl('player.html')}?json=${encodeURIComponent(lesson.content_url.replace(/\/$/, ''))}`;
  frame.title = lesson.title || 'Actividad interactiva (H5P)';
  frame.setAttribute('allow', 'fullscreen; autoplay');
  frame.allowFullscreen = true;
  frame.style.cssText = 'width:100%;border:0;display:block;min-height:320px;';
  container.querySelector('iframe')?.remove();
  container.appendChild(frame);

  const failOverlay = (msg) => {
    const overlay = document.getElementById('h5p-loading-overlay');
    if (!overlay) return;
    // El overlay nace con pointer-events-none (spinner decorativo) -- sin
    // sacarlo acá el botón Reintentar se ve pero los clicks lo atraviesan.
    overlay.classList.remove('pointer-events-none');
    overlay.innerHTML = `<p class="text-rose-500 text-sm mb-3 px-4 text-center">${msg}</p><button class="btn-secondary-tw h-9 px-4 text-xs uppercase font-bold" onclick="window.selectCourseResource(window._activeCourseIndex)"><i class="fas fa-rotate"></i> Reintentar</button>`;
  };

  // Si a los 15s el reproductor no avisó que cargó, se ofrece reintentar
  // (antes el spinner giraba para siempre).
  window._h5pTimeout = setTimeout(() => failOverlay('El contenido tardó demasiado en cargar.'), 15000);

  const handleStatement = (statement) => {
    const result = statement?.result;

    if (result && result.score != null && result.score.max) {
      // Cada sub-interacción tiene su propio id de objeto xAPI -- se
      // guarda la última nota de CADA una y se suma el total al final.
      const objectId = statement.object?.id || crypto.randomUUID();
      scoredInteractions.set(objectId, { raw: result.score.raw ?? 0, max: result.score.max });

      let totalRaw = 0, totalMax = 0;
      scoredInteractions.forEach(s => { totalRaw += s.raw; totalMax += s.max; });
      const pct = totalMax > 0 ? Math.round((totalRaw / totalMax) * 100) : 0;
      const status = result.completion ? 'completed' : 'incomplete';
      persistLessonScore(lesson.id, pct, status, statement);
      updateLiveScoreLabel(pct, status);
      return;
    }

    // Contenido H5P sin nota (ej. "Mensaje", texto libre, tarjetas
    // informativas) nunca dispara un result.score -- antes se ignoraba por
    // completo y el curso quedaba trabado en ese recurso. Si llega una
    // señal de "completado/respondido" y todavía no hay nada guardado, se
    // cuenta como visto (igual que video/PDF) para desbloquear el siguiente.
    const verb = statement?.verb?.id || '';
    const isCompletionSignal = /\/(completed|answered)$/.test(verb) || result?.completion;
    if (isCompletionSignal && !window._completionsCache?.has(lesson.id)) {
      persistLessonScore(lesson.id, null, 'completed', statement);
      updateLiveScoreLabel(null, 'completed');
    }
  };

  window._h5pMessageHandler = (event) => {
    // Solo mensajes de ESTE iframe, del mismo origen.
    if (event.origin !== window.location.origin || event.source !== frame.contentWindow) return;
    const msg = event.data;
    if (!msg || msg.source !== 'px-h5p') return;
    if (msg.type === 'ready') {
      clearTimeout(window._h5pTimeout);
      document.getElementById('h5p-loading-overlay')?.remove();
    } else if (msg.type === 'height' && msg.height > 0) {
      frame.style.height = `${Math.ceil(msg.height)}px`;
    } else if (msg.type === 'xapi') {
      handleStatement(msg.statement);
    } else if (msg.type === 'error') {
      clearTimeout(window._h5pTimeout);
      console.error('Error cargando H5P:', msg.message);
      failOverlay('No se pudo cargar el contenido H5P.');
    }
  };
  window.addEventListener('message', window._h5pMessageHandler);
}

// ================================================
// EXPORTAR NOTAS ESTILO SIRE/SIREEDUCA
// ================================================
// El SIRE no acepta subir archivos -- las notas se ingresan a mano, una por
// una, en su propia web. Esto genera una hoja de cálculo con el mismo orden
// (Código Personal, nombre, notas por unidad, nota final, resultado) para
// que el docente la tenga al lado mientras teclea en el SIRE, en vez de
// tener que calcular todo de memoria.
window.openExportSireModal = async function openExportSireModal() {
  const classOptions = await getClassOptionsForCurrentUser();
  if (!classOptions.length) return window.showToast('<i class="fas fa-circle-xmark"></i> No tienes clases asignadas todavía', 'error');

  const modal = document.createElement('div');
  modal.className = 'fixed inset-0 z-[200] flex items-center justify-center p-6 bg-slate-950/80 backdrop-blur-sm animate-fadeIn';
  modal.innerHTML = `
    <div class="glass-card w-full max-w-md p-8 shadow-2xl animate-slideUp">
      <h2 class="text-lg font-bold text-slate-800 dark:text-white uppercase tracking-tighter mb-2"><i class="fas fa-file-export text-primary mr-2"></i> Exportar Notas</h2>
      <p class="text-xs text-slate-400 mb-6">Genera una hoja con Código Personal, nombre y notas por unidad (bimestre) de todos los cursos de la clase, lista para copiar o archivar.</p>
      <label class="text-[0.6rem] font-bold uppercase text-slate-400 tracking-widest mb-1.5 block">Clase</label>
      <select id="sire-export-class" class="input-field-tw h-11 text-sm mb-6">
        ${classOptions.map((c, i) => `<option value="${i}">${window.sanitizeInput(c.schoolName)} · ${window.sanitizeInput(c.grade)} ${window.sanitizeInput(c.section)}</option>`).join('')}
      </select>
      <div class="flex gap-3">
        <button class="btn-secondary-tw flex-1 h-11 text-xs uppercase font-bold" onclick="this.closest('.fixed').remove()">Cancelar</button>
        <button class="btn-primary-tw flex-1 h-11 text-xs uppercase font-bold" id="btn-confirm-sire-export" onclick="window.confirmExportSire()"><i class="fas fa-download"></i> Descargar para Excel (CSV)</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  window._sireExportClassOptions = classOptions;
}

window.confirmExportSire = async function confirmExportSire() {
  const classIndex = document.getElementById('sire-export-class')?.value;
  const classOption = window._sireExportClassOptions?.[classIndex];
  if (!classOption) return;

  const btn = document.getElementById('btn-confirm-sire-export');
  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';

  try {
    const { school_code, grade, section } = classOption;
    const _supabase = window._supabase;

    const [{ data: students }, { data: courses }] = await Promise.all([
      _supabase.from('students').select('id, full_name').eq('school_code', school_code).eq('grade', grade).eq('section', section).order('full_name'),
      _supabase.from('courses').select('*').eq('school_code', school_code).eq('grade', grade).eq('section', section),
    ]);

    if (!students?.length) throw new Error('No hay alumnos en esa clase');
    // CUI y código personal (boleta CNB): solo admin/docente de la clase, vía función del servidor.
    await window.mergeStudentSecrets(students);

    const courseIds = (courses || []).map(c => c.id);
    const { data: allLessons } = courseIds.length
      ? await _supabase.from('lessons').select('*').in('course_id', courseIds)
      : { data: [] };
    const lessonIds = (allLessons || []).map(l => l.id);
    const allCompletions = await fetchCourseCompletions(lessonIds);

    const lessonsByCourse = new Map();
    (allLessons || []).forEach(l => {
      if (!lessonsByCourse.has(l.course_id)) lessonsByCourse.set(l.course_id, []);
      lessonsByCourse.get(l.course_id).push(l);
    });

    const completionsByStudentLesson = new Map();
    (allCompletions || []).forEach(c => {
      completionsByStudentLesson.set(`${c.student_id}|${c.lesson_id}`, c);
    });
    const weightingOf = memoWeighting(lessonsByCourse, allCompletions);

    // Puntos de cada estudiante por bimestre = suma de los puntos de todos
    // los cursos de ese bimestre asignados a su clase.
    const rows = students.map((s, idx) => {
      const unidadPoints = [0, 0, 0, 0];
      const unidadHasCourses = [false, false, false, false];

      (courses || []).forEach(course => {
        const items = lessonsByCourse.get(course.id) || [];
        const completionsMap = new Map(items.map(l => [l.id, completionsByStudentLesson.get(`${s.id}|${l.id}`)]).filter(([, v]) => v));
        const courseGrade = computeCourseGradeForStudent(course, items, completionsMap, weightingOf(course));
        const bIdx = Math.min(4, Math.max(1, course.bimestre || 1)) - 1;
        unidadPoints[bIdx] += courseGrade.points;
        unidadHasCourses[bIdx] = true;
      });

      // El SIRE no acepta más de 100 puntos por unidad -- si el docente
      // asignó varios cursos al mismo bimestre y sus ponderaciones suman
      // más de 100 entre todos, se limita acá (el tope real hay que
      // corregirlo repartiendo el peso entre esos cursos, esto es solo
      // para no romper la importación al SIRE).
      const cappedUnidadPoints = unidadPoints.map(v => Math.min(100, v));
      const unidadesConDatos = cappedUnidadPoints.filter((_, i) => unidadHasCourses[i]);
      const notaFinal = unidadesConDatos.length ? Math.round(unidadesConDatos.reduce((a, b) => a + b, 0) / unidadesConDatos.length) : 0;

      return {
        clave: idx + 1,
        codigoPersonal: s.codigo_personal || s.cui || '',
        nombre: s.full_name,
        unidades: cappedUnidadPoints.map((v, i) => unidadHasCourses[i] ? Math.round(v) : ''),
        notaFinal,
        resultado: notaFinal >= 60 ? 'Promovido' : 'No Promovido',
      };
    });

    let csv = 'Clave,Codigo Personal,Nombre del Estudiante,Unidad 1,Unidad 2,Unidad 3,Unidad 4,Nota Final,Resultado\n';
    rows.forEach(r => {
      const nombre = (r.nombre || '').replace(/"/g, '""');
      csv += `${r.clave},"${r.codigoPersonal}","${nombre}",${r.unidades.join(',')},${r.notaFinal},${r.resultado}\n`;
    });

    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `notas-sire-${grade}-${section}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);

    window.showToast('<i class="fas fa-circle-check"></i> Notas exportadas', 'success');
    document.querySelector('.fixed.z-\\[200\\]')?.remove();
  } catch (err) {
    window.showToast('<i class="fas fa-circle-xmark"></i> ' + err.message, 'error');
    btn.disabled = false;
    btn.innerHTML = '<i class="fas fa-download"></i> Descargar CSV';
  }
}

// ================================================
// CUADRO DE RESULTADOS FINALES (borrador para cargar en el SIRE)
// ================================================
// IMPORTANTE: esto es un BORRADOR de trabajo, no un documento oficial del
// MINEDUC -- ayuda a calcular notas por ÁREA CNB y quién promueve, para que
// el docente lo transcriba al sistema oficial (SIRE), igual que el CSV de
// arriba. No lleva sello/membrete del Ministerio para no confundirse con el
// documento real que el sistema oficial emite.
window.openCuadroFinalModal = async function openCuadroFinalModal() {
  const classOptions = await getClassOptionsForCurrentUser();
  if (!classOptions.length) return window.showToast('<i class="fas fa-circle-xmark"></i> No tienes clases asignadas todavía', 'error');

  const modal = document.createElement('div');
  modal.className = 'fixed inset-0 z-[200] flex items-center justify-center p-6 bg-slate-950/80 backdrop-blur-sm animate-fadeIn';
  modal.innerHTML = `
    <div class="glass-card w-full max-w-md p-8 shadow-2xl animate-slideUp">
      <h2 class="text-lg font-bold text-slate-800 dark:text-white uppercase tracking-tighter mb-2"><i class="fas fa-table-list text-primary mr-2"></i> Cuadro de Resultados Finales</h2>
      <p class="text-xs text-slate-400 mb-6">Borrador de trabajo con notas finales por área CNB y quién promueve -- para transcribir al SIRE. No es el documento oficial del MINEDUC.</p>
      <label class="text-[0.6rem] font-bold uppercase text-slate-400 tracking-widest mb-1.5 block">Clase</label>
      <select id="cuadro-final-class" class="input-field-tw h-11 text-sm mb-6">
        ${classOptions.map((c, i) => `<option value="${i}">${window.sanitizeInput(c.schoolName)} · ${window.sanitizeInput(c.grade)} ${window.sanitizeInput(c.section)}</option>`).join('')}
      </select>
      <div class="flex gap-3">
        <button class="btn-secondary-tw flex-1 h-11 text-xs uppercase font-bold" onclick="this.closest('.fixed').remove()">Cancelar</button>
        <button class="btn-primary-tw flex-1 h-11 text-xs uppercase font-bold" id="btn-confirm-cuadro-final" onclick="window.confirmCuadroFinal()"><i class="fas fa-print"></i> Generar</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  window._cuadroFinalClassOptions = classOptions;
}

window.confirmCuadroFinal = async function confirmCuadroFinal() {
  const classIndex = document.getElementById('cuadro-final-class')?.value;
  const classOption = window._cuadroFinalClassOptions?.[classIndex];
  if (!classOption) return;

  const btn = document.getElementById('btn-confirm-cuadro-final');
  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';

  try {
    const { school_code, grade, section } = classOption;
    const _supabase = window._supabase;

    const [{ data: school }, { data: students }, { data: courses }] = await Promise.all([
      _supabase.from('schools').select('*').eq('code', school_code).maybeSingle(),
      _supabase.from('students').select('id, full_name, gender').eq('school_code', school_code).eq('grade', grade).eq('section', section).order('full_name'),
      _supabase.from('courses').select('*').eq('school_code', school_code).eq('grade', grade).eq('section', section),
    ]);

    if (!students?.length) throw new Error('No hay alumnos en esa clase');
    // CUI y código personal (boleta CNB): solo admin/docente de la clase, vía función del servidor.
    await window.mergeStudentSecrets(students);
    const coursesWithArea = (courses || []).filter(c => c.cnb_area);
    if (!coursesWithArea.length) throw new Error('Ningún curso de esta clase tiene Área CNB asignada -- edita los cursos y elige su área');

    const courseIds = coursesWithArea.map(c => c.id);
    const { data: allLessons } = courseIds.length
      ? await _supabase.from('lessons').select('*').in('course_id', courseIds)
      : { data: [] };
    const lessonIds = (allLessons || []).map(l => l.id);
    const allCompletions = await fetchCourseCompletions(lessonIds);

    const lessonsByCourse = new Map();
    (allLessons || []).forEach(l => {
      if (!lessonsByCourse.has(l.course_id)) lessonsByCourse.set(l.course_id, []);
      lessonsByCourse.get(l.course_id).push(l);
    });
    const completionsByStudentLesson = new Map();
    (allCompletions || []).forEach(c => completionsByStudentLesson.set(`${c.student_id}|${c.lesson_id}`, c));
    const weightingOf = memoWeighting(lessonsByCourse, allCompletions);

    // Áreas presentes en esta clase, en el orden oficial del CNB para el
    // nivel de esta clase (no alfabético -- más fácil de leer/transcribir).
    const areaOrder = window.getCnbAreasForGrade(grade);
    const areasPresent = Array.from(new Set(coursesWithArea.map(c => c.cnb_area)))
      .sort((a, b) => areaOrder.indexOf(a) - areaOrder.indexOf(b));

    const coursesByArea = new Map();
    coursesWithArea.forEach(c => {
      if (!coursesByArea.has(c.cnb_area)) coursesByArea.set(c.cnb_area, []);
      coursesByArea.get(c.cnb_area).push(c);
    });

    // Nota final del área = suma de puntos ganados / suma de puntos
    // posibles de TODOS los cursos de esa área (sin importar en qué
    // bimestre estén) -- normalizado a 0-100 sin asumir que existan los
    // 4 bimestres completos.
    const rows = students.map((s, idx) => {
      const areaScores = areasPresent.map(area => {
        const areaCourses = coursesByArea.get(area) || [];
        let earned = 0, possible = 0;
        areaCourses.forEach(course => {
          const items = lessonsByCourse.get(course.id) || [];
          const completionsMap = new Map(items.map(l => [l.id, completionsByStudentLesson.get(`${s.id}|${l.id}`)]).filter(([, v]) => v));
          const courseGrade = computeCourseGradeForStudent(course, items, completionsMap, weightingOf(course));
          earned += courseGrade.points;
          possible += course.weight ?? 100;
        });
        return possible > 0 ? Math.round((earned / possible) * 100) : 0;
      });
      const promovido = areaScores.every(sc => sc >= 60);
      return {
        no: idx + 1,
        codigoPersonal: s.codigo_personal || s.cui || '',
        nombre: s.full_name,
        gender: s.gender || '',
        areaScores,
        promovido,
      };
    });

    const resumen = {
      promM: rows.filter(r => r.promovido && r.gender?.startsWith('m')).length,
      promF: rows.filter(r => r.promovido && r.gender?.startsWith('f')).length,
      noPromM: rows.filter(r => !r.promovido && r.gender?.startsWith('m')).length,
      noPromF: rows.filter(r => !r.promovido && r.gender?.startsWith('f')).length,
    };

    const sanitizeInput = window.sanitizeInput || ((v) => v);
    const printWindow = window.open('', '_blank');
    printWindow.document.write(`
      <html>
      <head>
        <title>Cuadro de Resultados Finales -- ${sanitizeInput(grade)} ${sanitizeInput(section)}</title>
        <style>
          body { font-family: Arial, sans-serif; font-size: 11px; color: #111; padding: 24px; }
          h1 { font-size: 15px; margin: 0 0 4px; }
          h2 { font-size: 12px; margin: 0 0 16px; font-weight: normal; color: #444; }
          .disclaimer { background: #fff8e1; border: 1px solid #f0c14b; padding: 8px 12px; margin-bottom: 16px; font-size: 10px; }
          .meta { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px 16px; margin-bottom: 16px; font-size: 10px; }
          .meta b { display: block; color: #555; font-size: 9px; text-transform: uppercase; }
          table { border-collapse: collapse; width: 100%; margin-bottom: 16px; }
          th, td { border: 1px solid #999; padding: 4px 6px; text-align: center; }
          th { background: #f0f0f0; font-size: 9px; text-transform: uppercase; }
          td.nombre { text-align: left; }
          .resumen-table { width: auto; }
          .no-promovido { color: #b91c1c; font-weight: bold; }
          .promovido { color: #15803d; font-weight: bold; }
          .firma { margin-top: 60px; text-align: center; font-size: 10px; }
          .firma div { border-top: 1px solid #333; width: 260px; margin: 0 auto; padding-top: 4px; }
          @media print { .no-print { display: none; } }
        </style>
      </head>
      <body>
        <button class="no-print" onclick="window.print()" style="margin-bottom:16px;padding:8px 16px;">Imprimir</button>
        <h1>BORRADOR -- Cuadro de Resultados Finales</h1>
        <h2>Uso interno para transcribir al SIRE -- NO es el documento oficial del MINEDUC</h2>
        <div class="disclaimer">Esta hoja se generó automáticamente a partir de las notas cargadas en el sistema. Verifica los datos antes de cargarlos al SIRE -- la responsabilidad del contenido final es del establecimiento.</div>
        <div class="meta">
          <div><b>Centro Educativo</b>${sanitizeInput(school?.name || school_code)}</div>
          <div><b>Código</b>${sanitizeInput(school_code)}</div>
          <div><b>Departamento</b>${sanitizeInput(school?.department || '')}</div>
          <div><b>Municipio</b>${sanitizeInput(school?.municipality || '')}</div>
          <div><b>Sector / Jornada</b>${sanitizeInput(school?.sector || '')} / ${sanitizeInput(school?.schedule || '')}</div>
          <div><b>Grado / Sección</b>${sanitizeInput(grade)} / ${sanitizeInput(section)}</div>
          <div><b>Docente</b>${sanitizeInput(window.userData?.full_name || '')}</div>
          <div><b>Fecha</b>${new Date().toLocaleDateString('es-GT')}</div>
        </div>
        <table class="resumen-table">
          <thead><tr><th rowspan="2">&nbsp;</th><th colspan="2">Promovidos(as)</th><th colspan="2">No Promovidos(as)</th></tr>
          <tr><th>M</th><th>F</th><th>M</th><th>F</th></tr></thead>
          <tbody><tr><td><b>Total</b></td><td>${resumen.promM}</td><td>${resumen.promF}</td><td>${resumen.noPromM}</td><td>${resumen.noPromF}</td></tr></tbody>
        </table>
        <table>
          <thead>
            <tr>
              <th rowspan="2">No.</th><th rowspan="2">Código Personal</th><th rowspan="2">Nombre del Estudiante</th>
              <th colspan="${areasPresent.length}">Áreas</th><th rowspan="2">Resultado</th>
            </tr>
            <tr>${areasPresent.map((a, i) => `<th>${i + 1}</th>`).join('')}</tr>
          </thead>
          <tbody>
            ${rows.map(r => `
              <tr>
                <td>${r.no}</td>
                <td>${sanitizeInput(r.codigoPersonal)}</td>
                <td class="nombre">${sanitizeInput(r.nombre)}</td>
                ${r.areaScores.map(sc => `<td class="${sc < 60 ? 'no-promovido' : ''}">${sc}</td>`).join('')}
                <td class="${r.promovido ? 'promovido' : 'no-promovido'}">${r.promovido ? 'PROMOVIDO(A)' : 'NO PROMOVIDO(A)'}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
        <p style="font-size:9px;color:#555;"><b>Áreas:</b> ${areasPresent.map((a, i) => `${i + 1}. ${sanitizeInput(a)}`).join(' &nbsp;·&nbsp; ')}</p>
        <div class="firma"><div>${sanitizeInput(window.userData?.full_name || 'Docente')}</div></div>
      </body>
      </html>
    `);
    printWindow.document.close();

    window.showToast('<i class="fas fa-circle-check"></i> Cuadro generado', 'success');
    document.querySelector('.fixed.z-\\[200\\]')?.remove();
  } catch (err) {
    window.showToast('<i class="fas fa-circle-xmark"></i> ' + err.message, 'error');
    btn.disabled = false;
    btn.innerHTML = '<i class="fas fa-print"></i> Generar';
  }
}

// ---- Pantalla completa para los recursos (video, PDF, imagen, SCORM, HTML5, H5P) ----
// El visor comparte la pantalla con el panel de comentarios y las notas, y a veces la información se ve saturada: un botón sobre el recurso lo pasa a pantalla
// completa. Usa la API del navegador y, donde no existe (iPhone/iPad no la dan para iframes), un modo que cubre toda la ventana, con botón para salir.
// No mueve el recurso de lugar (un iframe movido se recargaría), solo le cambia el estilo.
;(function () {
  if (window.addResourceFullscreenButton) return;
  const style = document.createElement('style');
  style.textContent = `
    .px-fs-bar { display:flex; justify-content:flex-end; margin-bottom:.5rem; }
    .px-fs-btn { display:inline-flex; align-items:center; gap:.4rem; height:2.25rem; padding:0 .8rem; border-radius:.75rem; border:0; cursor:pointer; font-size:.65rem; font-weight:800; text-transform:uppercase; letter-spacing:.05em; background:rgba(100,116,139,.15); color:#64748b; }
    .px-fs-btn:hover { color:#6366f1; }
    .px-fs-target:fullscreen { width:100% !important; height:100% !important; max-width:none !important; max-height:none !important; border-radius:0 !important; background:#0b1020; overflow:auto; }
    .px-fs-target:-webkit-full-screen { width:100% !important; height:100% !important; max-width:none !important; max-height:none !important; border-radius:0 !important; background:#0b1020; overflow:auto; }
    img.px-fs-target:fullscreen { object-fit:contain; }
    .px-fs-fake { position:fixed !important; inset:0 !important; border:0 !important; padding:0 !important; box-sizing:border-box !important; z-index:9998 !important; width:100vw !important; height:100vh !important; height:100dvh !important; max-width:none !important; max-height:none !important; border-radius:0 !important; background:#0b1020; margin:0 !important; overflow:auto; }
    img.px-fs-fake { object-fit:contain; }
    #px-fs-exit { margin:0; inset:auto; position:fixed; top:max(.75rem, env(safe-area-inset-top)); right:.75rem; z-index:9999; height:2.5rem; padding:0 1rem; border-radius:9999px; border:0; font-weight:800; font-size:.7rem; text-transform:uppercase; letter-spacing:.05em; background:rgba(15,23,42,.85); color:#fff; cursor:pointer; box-shadow:0 4px 18px rgba(0,0,0,.4); }
  `;
  document.head.appendChild(style);

  // Un ancestro con transform, filter o backdrop-filter (las animaciones y vidrios de los modales) vuelve «fixed» relativo a él y no cubriría la ventana: mientras dura
  // el modo se neutralizan con estilos en línea !important (no pierden contra ninguna hoja de estilos) y al salir se devuelven como estaban.
  const NEUTRAL = ['transform', 'filter', 'backdrop-filter', '-webkit-backdrop-filter', 'perspective', 'contain', 'will-change', 'container-type', 'content-visibility', 'translate', 'scale', 'rotate', 'clip-path', 'animation'];
  let fakeEl = null;
  let fakeAncestors = []; // [{ el, saved: [[prop, valor, prioridad]] }]
  const exitFake = () => {
    if (!fakeEl) return;
    if (fakeEl.hasAttribute('popover')) { try { fakeEl.hidePopover(); } catch { /* ya cerrado */ } fakeEl.removeAttribute('popover'); }
    fakeEl.classList.remove('px-fs-fake');
    fakeAncestors.forEach(({ el: a, saved, classes }) => { saved.forEach(([prop, value, priority]) => (value ? a.style.setProperty(prop, value, priority) : a.style.removeProperty(prop))); classes.forEach((c) => a.classList.add(c)); });
    fakeAncestors = [];
    fakeEl = null;
    document.getElementById('px-fs-exit')?.remove();
    document.documentElement.style.overflow = '';
  };
  const enterFake = (el) => {
    exitFake();
    fakeEl = el;
    // Capa superior del navegador (API popover): ignora transformaciones, vidrios y recortes de los ancestros, así que el recurso cubre de verdad toda la ventana.
    let topLayer = false;
    if (typeof el.showPopover === 'function') {
      try { el.setAttribute('popover', 'manual'); el.showPopover(); topLayer = true; } catch { el.removeAttribute('popover'); }
    }
    // Reserva para navegadores sin esa API: se neutralizan los ancestros que cambian el bloque de referencia de «fixed».
    if (!topLayer) {
      for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
        fakeAncestors.push({ el: a, classes: [], saved: NEUTRAL.map((prop) => [prop, a.style.getPropertyValue(prop), a.style.getPropertyPriority(prop)]) });
        NEUTRAL.forEach((prop) => a.style.setProperty(prop, prop === 'will-change' ? 'auto' : prop === 'content-visibility' ? 'visible' : 'none', 'important'));
        const glass = (getComputedStyle(a).backdropFilter || 'none') !== 'none' ? [...a.classList].filter((c) => /^(glass|backdrop|filter|blur)/.test(c)) : [];
        glass.forEach((c) => a.classList.remove(c));
        fakeAncestors[fakeAncestors.length - 1].classes = glass;
      }
    }
    el.classList.add('px-fs-fake');
    document.documentElement.style.overflow = 'hidden';
    const b = document.createElement('button');
    b.id = 'px-fs-exit';
    b.type = 'button';
    b.innerHTML = '<i class="fas fa-compress"></i> Salir';
    b.onclick = exitFake;
    document.body.appendChild(b);
    if (topLayer && typeof b.showPopover === 'function') { b.setAttribute('popover', 'manual'); try { b.showPopover(); } catch { b.removeAttribute('popover'); } }
  };
  // Esc sale del modo que cubre la ventana SIN cerrar además el reproductor del curso (por eso se atiende en la fase de captura y se detiene ahí).
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && fakeEl) { e.stopImmediatePropagation(); e.preventDefault(); exitFake(); } }, true);

  window.togglePxFullscreen = function togglePxFullscreen(el) {
    if (!el) return;
    if (fakeEl) return exitFake();
    const current = document.fullscreenElement || document.webkitFullscreenElement;
    if (current) return (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    const request = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!request || document.fullscreenEnabled === false) return enterFake(el);
    Promise.resolve(request.call(el)).catch(() => enterFake(el));
  };

  window.addResourceFullscreenButton = function addResourceFullscreenButton(container, contentType) {
    if (!container || contentType === 'quiz' || contentType === 'tinkercad') return;
    container.querySelector('.px-fs-bar')?.remove();
    const target = container.querySelector('iframe, video, img, #h5p-container, #h5p-preview-container');
    if (!target) return;
    target.classList.add('px-fs-target');
    const bar = document.createElement('div');
    bar.className = 'px-fs-bar';
    bar.innerHTML = '<button type="button" class="px-fs-btn" title="Ver el recurso en toda la pantalla"><i class="fas fa-expand"></i> Pantalla completa</button>';
    bar.firstElementChild.onclick = () => window.togglePxFullscreen(target);
    target.parentNode.insertBefore(bar, target);
  };
})();
