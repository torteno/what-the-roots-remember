// Keyboard/gamepad navigation scrolls lists under a mouse that is not moving, and the browser then
// fires mouseenter on whatever row slid under the cursor, which would steal the focus back.
// Screens call markKeyNav() when they move focus with keys, and ignore hovers with isRealHover(e)
// until the mouse actually moves.
let mx = NaN;
let my = NaN;
let kx = NaN;
let ky = NaN;

window.addEventListener(
  'mousemove',
  (e) => {
    mx = e.clientX;
    my = e.clientY;
  },
  { passive: true, capture: true },
);

export function markKeyNav() {
  kx = mx;
  ky = my;
}

export function isRealHover(e: MouseEvent) {
  return !(e.clientX === kx && e.clientY === ky);
}
