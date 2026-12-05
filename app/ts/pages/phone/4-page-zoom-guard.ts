
// manipulation permits pinching, so cancel iOS's zoom gesture defaults.
// Capture also covers gestures over controls that stop propagation. Ordinary
// touch and click events keep their existing scrolling and ticket-tap paths.
function preventPagePinch(event: Event){
  if (event.cancelable) event.preventDefault();
}
for (const type of ["gesturestart", "gesturechange"])
  document.addEventListener(type, preventPagePinch, { capture: true, passive: false });
