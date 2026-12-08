// Pick the last section whose heading has reached the viewport's reading line.
export function activeSectionForScroll(sections, readingLine, atBottom = false) {
  if (sections.length === 0) return null;
  if (atBottom) return sections[sections.length - 1].id;
  let active = sections[0].id;
  for (const section of sections) {
    if (section.top > readingLine) break;
    active = section.id;
  }
  return active;
}

export function setupScrollAwareNavigation(doc, win) {
  const links = Array.from(doc.querySelectorAll('.section-nav a[href^="#"]'));
  const sections = links.map((link) => ({
    link,
    id: link.getAttribute('href').slice(1),
    element: doc.getElementById(link.getAttribute('href').slice(1)),
  })).filter((section) => section.element);

  const workspace = doc.getElementById('finance-view');
  function highlight(id) {
    for (const { link, id: sectionId } of sections) {
      const selected = sectionId === id;
      link.classList.toggle('active', selected);
      if (selected) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    }
  }

  function update() {
    if (!workspace || workspace.hidden) return;
    const visible = sections.filter(({ element }) => element.getClientRects().length > 0);
    const positions = visible.map(({ id, element }) => ({
      id,
      top: element.getBoundingClientRect().top,
    }));
    const atBottom = win.scrollY > 0 &&
      win.scrollY + win.innerHeight >= doc.documentElement.scrollHeight - 4;
    const current = activeSectionForScroll(
      positions,
      Math.min(win.innerHeight * 0.33, 260),
      atBottom,
    );
    if (current) highlight(current);
  }

  let scheduled = false;
  function scheduleUpdate() {
    if (scheduled) return;
    scheduled = true;
    win.requestAnimationFrame(() => {
      scheduled = false;
      update();
    });
  }

  for (const { link, id } of sections) {
    link.addEventListener('click', () => highlight(id));
  }
  win.addEventListener('scroll', scheduleUpdate, { passive: true });
  win.addEventListener('resize', scheduleUpdate);
  return scheduleUpdate;
}

// The script is loaded independently from app.js so navigation keeps working
// even if page content is refreshed without changing the current route.
if (typeof document !== "undefined" && typeof window !== "undefined") {
  setupScrollAwareNavigation(document, window);
}
