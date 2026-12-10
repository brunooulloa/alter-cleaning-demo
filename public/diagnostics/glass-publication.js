// Isolated public-Canvas-API fixture. No glassUI registration or app state access.
const backdrop = document.querySelector('#backdrop');
const host = document.querySelector('#panel');
const gpu = document.querySelector('#gpu-output');
const copy = document.querySelector('#copy-output');
const sourceContext = backdrop.getContext('2d');
const copyContext = copy.getContext('2d');
const scratch = document.createElement('canvas');
const scratchContext = scratch.getContext('2d');
const status = document.querySelector('#status');
const output = document.querySelector('#report');
const buttons = [...document.querySelectorAll('[data-mode]')];
const descriptions = { copy: 'Canvas WebGL → copia a un canvas 2D.', direct: 'El mismo canvas WebGL se presenta directamente.', compare: 'Izquierda: WebGL directo. Derecha: copia 2D del mismo cuadro.' };
let renderer = null, params = null, frame = 0, disposed = false, failed = false, mode = 'copy';
let sourceWidth = 0, sourceHeight = 0, lastGeometry = null, submissions = 0, copies = 0;
let records = [];
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const rectangle = element => { const r = element.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; };

function paintBackdrop() {
  const rect = rectangle(backdrop), width = Math.round(rect.width), height = Math.round(rect.height);
  if (width <= 0 || height <= 0 || (width === sourceWidth && height === sourceHeight)) return;
  sourceWidth = width; sourceHeight = height;
  if (backdrop.width !== width) backdrop.width = width;
  if (backdrop.height !== height) backdrop.height = height;
  const artHeight = Math.max(844, width * 1000 / 1440), ctx = sourceContext;
  ctx.fillStyle = '#f6f6f6'; ctx.fillRect(0, 0, width, height);
  const gradient = ctx.createRadialGradient(width * .65, 0, 0, width * .65, 0, width * .76);
  gradient.addColorStop(0, '#ececec'); gradient.addColorStop(.52, '#f6f6f6'); gradient.addColorStop(1, '#f4f4f4');
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#e8e8e8'; ctx.lineWidth = width * .11;
  ctx.beginPath(); ctx.ellipse(width * .9, artHeight * .05, width * .50, artHeight * .53, -.5, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = '#ffffff80'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(width * .9, artHeight * .05, width * .57, artHeight * .64, -.5, 0, Math.PI * 2); ctx.stroke();
}

function geometry() {
  const rect = rectangle(host), source = rectangle(backdrop), width = host.offsetWidth, height = host.offsetHeight;
  const style = getComputedStyle(host), m = clamp(Math.min(width, height) / 120, .45, .9);
  const halo = Math.max(48, Math.ceil(((params.shadow ? params.shadowDistance + params.shadowSoftness : 0) + params.feather + params.merge + 4) * m));
  let scale = Math.min(devicePixelRatio || 1, 1.5), pixelWidth = Math.round((width + 2 * halo) * scale), pixelHeight = Math.round((height + 2 * halo) * scale);
  if (pixelWidth * pixelHeight > 9000000) { scale *= Math.sqrt(9000000 / (pixelWidth * pixelHeight)); pixelWidth = Math.round((width + 2 * halo) * scale); pixelHeight = Math.round((height + 2 * halo) * scale); }
  let radius = parseFloat(style.borderTopLeftRadius) || 24;
  if (style.borderTopLeftRadius.includes('%')) radius = radius / 100 * Math.min(width, height);
  radius = Math.min(radius, width / 2, height / 2);
  return { rect, source, width, height, halo, scale, m, unit: scale * m, pixelWidth, pixelHeight, radius, borderLeft: parseFloat(style.borderLeftWidth) || 0, borderTop: parseFloat(style.borderTopWidth) || 0 };
}

function resizeOutput(g) {
  for (const canvas of [gpu, copy, scratch]) {
    if (canvas.width !== g.pixelWidth) canvas.width = g.pixelWidth;
    if (canvas.height !== g.pixelHeight) canvas.height = g.pixelHeight;
  }
  for (const canvas of [gpu, copy]) {
    const placement = { left: `${-(g.halo + g.borderLeft)}px`, top: `${-(g.halo + g.borderTop)}px`, width: `${g.pixelWidth / g.scale}px`, height: `${g.pixelHeight / g.scale}px` };
    for (const [property, value] of Object.entries(placement)) if (canvas.style[property] !== value) canvas.style[property] = value;
  }
}

function prepareSource(g) {
  const ctx = scratchContext, factor = g.rect.width / Math.max(1, g.width), sampleWidth = (g.width + 2 * g.halo) * factor, sampleHeight = (g.height + 2 * g.halo) * factor;
  const left = g.rect.x + g.rect.width / 2 - sampleWidth / 2, top = g.rect.y + g.rect.height / 2 - sampleHeight / 2;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.filter = 'none';
  ctx.fillStyle = '#f5f5f5'; ctx.fillRect(0, 0, g.pixelWidth, g.pixelHeight);
  const sx = g.pixelWidth / sampleWidth, sy = g.pixelHeight / sampleHeight;
  ctx.save(); ctx.setTransform(sx, 0, 0, sy, -left * sx, -top * sy);
  ctx.beginPath(); ctx.rect(g.source.x, g.source.y, g.source.width, g.source.height); ctx.clip();
  ctx.drawImage(backdrop, g.source.x, g.source.y, g.source.width, g.source.height); ctx.restore();
}

function fail(message) {
  failed = true; cancelAnimationFrame(frame); frame = 0; host.classList.remove('ready');
  gpu.style.visibility = 'hidden'; copy.style.visibility = 'hidden';
  status.textContent = `${message} Se muestra el fallback CSS.`;
  buttons.forEach(button => { button.disabled = true; });
}

function draw(timestamp) {
  frame = 0;
  if (disposed || failed || document.hidden) return;
  try {
    const start = performance.now(); paintBackdrop(); const g = geometry();
    if (!g.width || !g.height) return;
    resizeOutput(g);
    if (!renderer) renderer = new AgenticLiquidGlass.VPLiquidGlass(gpu, { unit: g.unit, preserveDrawingBuffer: true, alpha: true });
    renderer.unit = g.unit;
    prepareSource(g); const prepared = performance.now();
    renderer.setBackground(scratch); const uploaded = performance.now();
    renderer.render([{ shapes: [{ x: g.pixelWidth / 2, y: g.pixelHeight / 2, w: g.width * g.scale, h: g.height * g.scale, r: g.radius * g.scale, rot: 0 }], params }], { glassOnly: true });
    const rendered = performance.now();
    if (mode !== 'direct') { copyContext.clearRect(0, 0, g.pixelWidth, g.pixelHeight); copyContext.drawImage(gpu, 0, 0, g.pixelWidth, g.pixelHeight); copies++; }
    const completed = performance.now(); submissions++; lastGeometry = g;
    if (records.length === 2400) records.shift();
    records.push({ raf: timestamp, at: start, mode, prepare: prepared - start, upload: uploaded - prepared, render: rendered - uploaded, copy: mode === 'direct' ? 0 : completed - rendered, total: completed - start, scroll: scrollY });
    if (!host.classList.contains('ready')) { host.classList.add('ready'); status.textContent = 'Prism original listo. Desplazamiento y tamaño controlados por el navegador.'; }
  } catch (error) { console.error('Glass publication fixture:', error); fail('WebGL no está disponible.'); }
}

function invalidate() { if (!disposed && !failed && !frame && !document.hidden) frame = requestAnimationFrame(draw); }
function setMode(next) {
  if (!descriptions[next] || disposed || failed) return;
  mode = next; document.body.dataset.mode = mode;
  buttons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.mode === mode)));
  document.querySelector('#mode-description').textContent = descriptions[mode]; invalidate();
}
function distribution(values) { const sorted = values.slice().sort((a, b) => a - b); return { muestras: sorted.length, medianaMs: sorted[Math.floor(sorted.length / 2)] ?? null, p95Ms: sorted[Math.max(0, Math.ceil(sorted.length * .95) - 1)] ?? null, máximoMs: sorted.at(-1) ?? null }; }
function measurements() {
  const intervals = records.slice(1).map((entry, i) => entry.raf - records[i].raf), active = intervals.filter(value => value <= 250);
  return { aviso: 'Intervalos de callbacks y envíos; no son FPS de presentación.', modo: mode, envíos: submissions, copias2D: copies, bufferConservado: records.length, pausasMayores250ms: intervals.length - active.length,
    intervalosActividad: distribution(active), preparación: distribution(records.map(entry => entry.prepare)), subida: distribution(records.map(entry => entry.upload)), envíoShader: distribution(records.map(entry => entry.render)), copia: distribution(records.map(entry => entry.copy)),
    DPR: devicePixelRatio, escala: lastGeometry?.scale, unidad: lastGeometry?.unit, salida: lastGeometry ? [lastGeometry.pixelWidth, lastGeometry.pixelHeight] : null };
}
const modeHandlers = buttons.map(button => { const handler = () => setMode(button.dataset.mode); button.addEventListener('click', handler); return [button, handler]; });
const summarize = () => { output.textContent = JSON.stringify(measurements(), null, 2); };
const reset = () => { records = []; submissions = 0; copies = 0; output.textContent = 'Medición reiniciada. Desplazá la página para comparar.'; };
const instructions = document.querySelector('details');
document.querySelector('#summarize').addEventListener('click', summarize);
document.querySelector('#reset').addEventListener('click', reset);
const observer = new ResizeObserver(invalidate); observer.observe(host); observer.observe(backdrop);
window.addEventListener('scroll', invalidate, { passive: true }); window.addEventListener('resize', invalidate); document.addEventListener('visibilitychange', invalidate);
instructions.addEventListener('toggle', invalidate);
const onContextLost = () => { if (!disposed) fail('Se interrumpió el contexto WebGL.'); };
gpu.addEventListener('webglcontextlost', onContextLost);
function dispose() {
  if (disposed) return; disposed = true; cancelAnimationFrame(frame); frame = 0; observer.disconnect();
  window.removeEventListener('scroll', invalidate); window.removeEventListener('resize', invalidate); document.removeEventListener('visibilitychange', invalidate);
  instructions.removeEventListener('toggle', invalidate);
  window.removeEventListener('pagehide', dispose); gpu.removeEventListener('webglcontextlost', onContextLost);
  for (const [button, handler] of modeHandlers) button.removeEventListener('click', handler);
  document.querySelector('#summarize').removeEventListener('click', summarize); document.querySelector('#reset').removeEventListener('click', reset);
  renderer?.gl.getExtension('WEBGL_lose_context')?.loseContext();
}
window.addEventListener('pagehide', dispose);
Object.defineProperty(window, '__glassPublicationFixture', { value: Object.freeze({ get renderer() { return renderer; }, get params() { return params; }, get records() { return records.slice(); }, snapshot: () => ({ mode, submissions, copies, pending: !!frame, disposed, failed, geometry: lastGeometry, contextAttributes: renderer?.gl.getContextAttributes(), measurements: measurements() }), dispose }), configurable: true });
document.body.dataset.mode = mode;
if (!window.AgenticLiquidGlass?.VPLiquidGlass || !sourceContext || !scratchContext || !copyContext) fail('El diagnóstico necesita soporte Canvas y WebGL2.');
else { params = Object.freeze(AgenticLiquidGlass.resolvePreset('Prism')); invalidate(); }
