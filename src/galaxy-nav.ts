export type Stop =
  | { kind: "home" }
  | { kind: "focus"; area: string }
  | { kind: "isolate"; area: string }
  | { kind: "inside" }
  | { kind: "collisions" }
  | { kind: "collision"; pair: string };

export const HOME: Stop = { kind: "home" };

const keyOf = (s: Stop) => ("area" in s ? s.area : "pair" in s ? s.pair : null);
const sameStop = (a: Stop, b: Stop) => a.kind === b.kind && keyOf(a) === keyOf(b);

export function createTrail() {
  const stops: Stop[] = [HOME];
  let index = 0;
  return {
    current: () => stops[index],
    canBack: () => index > 0,
    canForward: () => index < stops.length - 1,
    visit(stop: Stop) {
      if (sameStop(stop, stops[index])) return;
      stops.splice(index + 1, stops.length, stop);
      index = stops.length - 1;
    },
    back(): Stop | null {
      return index > 0 ? stops[--index] : null;
    },
    forward(): Stop | null {
      return index < stops.length - 1 ? stops[++index] : null;
    },
  };
}

export type Trail = ReturnType<typeof createTrail>;

export interface Control {
  verb: string;
  meaning: string;
  desktop: string;
  vision: string;
}

export const CONTROLS: Control[] = [
  { verb: "Focus", meaning: "Fly to an area", desktop: "Click its label", vision: "Look at a label and tap" },
  { verb: "Isolate", meaning: "Show only that area", desktop: "Click the focused label again", vision: "Tap the focused label again" },
  { verb: "Step inside", meaning: "Stand in the North Star", desktop: "Click North Star", vision: "Tap North Star" },
  { verb: "Select", meaning: "Show a note's card", desktop: "Hover a star", vision: "Tap a star" },
  { verb: "Open", meaning: "Open the note in Obsidian", desktop: "Click a star (⌘-click a label opens its area)", vision: "Tap the selected star again" },
  { verb: "Turn", meaning: "Rotate the view", desktop: "Drag", vision: "Pinch and drag" },
  { verb: "Push / pull", meaning: "Send it farther and bigger, or bring it closer and smaller", desktop: "Scroll", vision: "Pinch and push away or pull toward you" },
  { verb: "Resize", meaning: "Grow or shrink it where it is", desktop: "Scroll", vision: "Pinch with both hands, pull apart or together" },
  { verb: "Move", meaning: "Raise, lower or slide it", desktop: "Right-drag", vision: "Pinch with both hands and move them together" },
  { verb: "Back", meaning: "Previous view", desktop: "Esc, ⌫ or [", vision: "Dock ‹" },
  { verb: "Forward", meaning: "Undo a Back", desktop: "⇧⌫ or ]", vision: "Dock ›" },
  { verb: "Home", meaning: "Starting view", desktop: "H or double-click", vision: "Dock ⌂" },
  { verb: "Pause", meaning: "Freeze the swirl and spin", desktop: "Space", vision: "Dock ❚❚" },
  { verb: "Find", meaning: "Fly to a note and highlight it", desktop: "Type in Find a note…, Esc clears", vision: "Open it on the Mac with Follow on" },
  { verb: "Collisions", meaning: "Light the notes where two branches meet", desktop: "C or ✦ in the button bar", vision: "Dock ✦ Collisions" },
  { verb: "Collision", meaning: "Show one pair's notes and bridges", desktop: "Click a collision label", vision: "Tap a collision label" },
  { verb: "Follow", meaning: "Highlight the note open in Obsidian, dimming the rest", desktop: "◎ in the button bar", vision: "Dock ○ Follow" },
  { verb: "Menu", meaning: "Show or hide the controls", desktop: "Button bar, top right", vision: "Tap ☰ at the dock's left end" },
  { verb: "Help", meaning: "Show these controls", desktop: "?", vision: "Dock ?" },
];
