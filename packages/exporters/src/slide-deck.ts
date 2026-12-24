/**
 * Shared browser-side detection for single-active-slide decks (such as the
 * built-in 16:9 HTML scaffold where `.slide` defaults to `display: none` and
 * only the active slide carries `data-active="true"` or an `.active` class).
 *
 * Exported as an inline JS helper snippet so PNG, PDF, image-PPTX, and
 * native-PPTX exporters use the exact same active-mark detection rules inside
 * Puppeteer `page.evaluate(...)` calls.
 */
export const DETECT_ACTIVE_SLIDE_MARKS_HELPER_SRC = `
function detectActiveSlideMarks(slides) {
  const visible = slides.filter((el) => getComputedStyle(el).display !== 'none');
  if (slides.length < 2 || visible.length !== 1) return null;
  const active = visible[0];
  const display = getComputedStyle(active).display;
  const others = slides.filter((el) => el !== active);
  const hidesActive = (change) => {
    const saved = active.getAttributeNames().map((name) => [name, active.getAttribute(name)]);
    active.style.transition = 'none';
    change();
    const style = getComputedStyle(active);
    const hidden =
      style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0';
    for (const name of active.getAttributeNames()) active.removeAttribute(name);
    for (const [name, value] of saved) active.setAttribute(name, value);
    return hidden;
  };
  const activeClasses = Array.from(active.classList).filter(
    (name) =>
      others.every((el) => !el.classList.contains(name)) &&
      hidesActive(() => active.classList.remove(name)),
  );
  const otherClasses = Array.from(others[0].classList).filter(
    (name) =>
      !active.classList.contains(name) &&
      others.every((el) => el.classList.contains(name)) &&
      hidesActive(() => active.classList.add(name)),
  );
  const setMark = (el, name, value) => {
    if (value === null) el.removeAttribute(name);
    else el.setAttribute(name, value);
  };
  const marks = Array.from(new Set(slides.flatMap((el) => el.getAttributeNames())))
    .filter((name) => name !== 'class' && name !== 'style')
    .map((name) => ({
      name,
      shown: active.getAttribute(name),
      other: others[0].getAttribute(name),
    }))
    .filter(
      (mark) =>
        mark.shown !== mark.other &&
        others.every((el) => el.getAttribute(mark.name) === mark.other) &&
        hidesActive(() => setMark(active, mark.name, mark.other)),
    );
  return { active, display, activeClasses, otherClasses, marks };
}

function applySlideActivationState(el, shown, state, forceDisplay) {
  el.classList.remove(...(shown ? state.otherClasses : state.activeClasses));
  el.classList.add(...(shown ? state.activeClasses : state.otherClasses));
  for (const mark of state.marks) {
    const value = shown ? mark.shown : mark.other;
    if (value === null) el.removeAttribute(mark.name);
    else el.setAttribute(mark.name, value);
  }
  if (forceDisplay) {
    el.style.display = shown ? state.display : 'none';
  }
}

function findSingleActiveDeck() {
  const parents = new Set(
    Array.from(document.querySelectorAll('section'), (el) => el.parentElement),
  );
  for (const parent of parents) {
    if (!parent || parent === document.body) continue;
    const slides = Array.from(parent.children).filter((el) => el.tagName === 'SECTION');
    const state = detectActiveSlideMarks(slides);
    if (!state) continue;
    const rect = state.active.getBoundingClientRect();
    const ratio = rect.width / Math.max(1, rect.height);
    if (rect.width < 480 || rect.height < 270 || ratio < 1.5 || ratio > 1.95) continue;
    return { parent, slides, rect, state };
  }
  return null;
}
`;
