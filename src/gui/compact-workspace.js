// Use the same controls on both layouts. Never persist compact panel visibility
// into the user's resizable desktop layout.
export function initCompactWorkspace() {
  const media = window.matchMedia('(max-width: 800px)');
  const stage = document.getElementById('stage');
  const buttons = document.querySelectorAll('#compactNav button');
  const panels = [document.getElementById('leftPanel'), document.getElementById('layerPanel')];
  function update() {
    const compact = media.matches;
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(button.dataset.view === stage.dataset.view));
    }
    for (const panel of panels) {
      if (!compact && panel.classList.contains('is-collapsed')) panel.setAttribute('aria-hidden', 'true');
      else panel.removeAttribute('aria-hidden');
    }
  }
  for (const button of buttons) {
    button.addEventListener('click', () => {
      stage.dataset.view = button.dataset.view;
      for (const panel of panels) panel.scrollTop = 0;
      update();
    });
  }
  media.addEventListener('change', update);
  update();
}
