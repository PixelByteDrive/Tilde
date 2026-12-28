import { strings } from '@tilde/shared/strings';
export const DRAWER = { min: 240, max: 480, default: 304 };

const clamp = (width: number) => Math.round(Math.min(Math.max(width, DRAWER.min), DRAWER.max));

/** The divider on the drawer's right edge. Drag it, or focus it and use the arrow keys. */
export function ResizeHandle({
  width,
  onResize,
}: {
  width: number;
  onResize: (width: number) => void;
}) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={strings.sidebar.resize}
      aria-valuemin={DRAWER.min}
      aria-valuemax={DRAWER.max}
      aria-valuenow={width}
      tabIndex={0}
      className="absolute inset-y-0 -right-px z-20 hidden w-1.5 translate-x-1/2 cursor-col-resize touch-none outline-none hover:bg-ring/50 focus-visible:bg-ring active:bg-ring after:absolute after:top-1/2 after:left-1/2 after:h-8 after:w-[5px] after:-translate-1/2 after:rounded-full after:border after:bg-muted md:block"
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) onResize(clamp(event.clientX));
      }}
      onDoubleClick={() => onResize(DRAWER.default)}
      onKeyDown={(event) => {
        const by = { ArrowLeft: -16, ArrowRight: 16 }[event.key];
        if (by) onResize(clamp(width + by));
      }}
    />
  );
}
