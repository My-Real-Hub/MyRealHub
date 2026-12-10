type Position = { top: number; height: number; bottom: boolean; anchor: string | null; offset: number };
export function captureReadingPosition(element: HTMLDivElement | null, attribute = "data-message-id"): Position | null {
  if (!element) return null;
  const box = element.getBoundingClientRect();
  const first = [...element.querySelectorAll<HTMLElement>("[" + attribute + "]")]
    .find(node => node.getBoundingClientRect().bottom > box.top);
  return { top: element.scrollTop, height: element.scrollHeight,
    bottom: element.scrollHeight - element.clientHeight - element.scrollTop <= 48,
    anchor: first?.getAttribute(attribute) ?? null, offset: first ? first.getBoundingClientRect().top - box.top : 0 };
}
export function restoreReadingPosition(element: HTMLDivElement | null, position: Position | null,
  stickToBottom = false, attribute = "data-message-id") {
  if (!element || !position) return;
  if (stickToBottom && position.bottom) { element.scrollTop = element.scrollHeight; return; }
  const first = position.anchor ? [...element.querySelectorAll<HTMLElement>("[" + attribute + "]")]
    .find(node => node.getAttribute(attribute) === position.anchor) : null;
  element.scrollTop = first ? element.scrollTop + first.getBoundingClientRect().top - element.getBoundingClientRect().top - position.offset
    : position.top + (attribute === "data-message-id" ? element.scrollHeight - position.height : 0);
}
