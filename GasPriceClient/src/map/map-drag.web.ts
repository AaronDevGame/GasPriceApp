const dragDistance = 5;

export function guardMapClicks(host: HTMLElement) {
  const document = host.ownerDocument;
  let press: { id: number; x: number; y: number; dragged: boolean; released: boolean } | undefined;

  const onDown = (event: PointerEvent) => {
    if (!event.isPrimary || event.button !== 0) return;
    press = { id: event.pointerId, x: event.clientX, y: event.clientY, dragged: false, released: false };
  };
  const onMove = (event: PointerEvent) => {
    if (!press || press.id !== event.pointerId || press.released || press.dragged) return;
    press.dragged = Math.hypot(event.clientX - press.x, event.clientY - press.y) >= dragDistance;
  };
  const onUp = (event: PointerEvent) => {
    if (!press || press.id !== event.pointerId) return;
    onMove(event);
    press.released = true;
  };
  const onCancel = (event: PointerEvent) => {
    if (!press || press.id !== event.pointerId) return;
    press.dragged = true;
    press.released = true;
  };
  const onClick = (event: MouseEvent) => {
    // Keyboard activation has no click count.
    if (!press || !event.detail || ('pointerId' in event && event.pointerId !== press.id)) return;
    const { dragged } = press;
    press = undefined;
    if (!dragged) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  host.addEventListener('pointerdown', onDown, true);
  host.addEventListener('click', onClick, true);
  // A drag can leave the map and return before the pointer is released.
  document.addEventListener('pointermove', onMove, true);
  document.addEventListener('pointerup', onUp, true);
  document.addEventListener('pointercancel', onCancel, true);
  return {
    dragStarted() {
      if (press && !press.released) press.dragged = true;
    },
    dispose() {
      host.removeEventListener('pointerdown', onDown, true);
      host.removeEventListener('click', onClick, true);
      document.removeEventListener('pointermove', onMove, true);
      document.removeEventListener('pointerup', onUp, true);
      document.removeEventListener('pointercancel', onCancel, true);
    },
  };
}
