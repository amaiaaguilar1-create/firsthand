// Browser demo only: on-screen buttons for the stage keys, so the demo also works without a
// keyboard. Each button sends the same keydown that stage.js and app.js already listen for.
(() => {
  const bar = document.getElementById('demoBar');
  if (!bar) return;
  const press = (key) => document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-key]');
    if (b) press(b.dataset.key);
  });

  // Show the stage's sound state. stage.js flips it on M, but only while the stage is showing.
  const mute = bar.querySelector('button[data-key="m"]');
  let soundOn = true;
  document.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() !== 'm' || (location.hash && location.hash !== '#stage')) return;
    if (e.target.matches?.('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return;
    soundOn = !soundOn;
    mute.setAttribute('aria-pressed', String(!soundOn));
  });
})();
