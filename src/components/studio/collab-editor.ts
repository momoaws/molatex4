import { StateEffect, StateField, type EditorState, type Range } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, type DecorationSet } from "@codemirror/view";

export type RemoteCursor = {
  id: string;
  name: string;
  color: string;
  line: number;
  col: number;
  toLine: number;
  toCol: number;
};
/** What other people are doing in the open file: their cursors and the lines that carry comments. */
export type RemoteMarks = { cursors: RemoteCursor[]; commentLines: number[] };

export const setRemoteMarks = StateEffect.define<RemoteMarks>();

class Caret extends WidgetType {
  constructor(
    readonly name: string,
    readonly color: string,
  ) {
    super();
  }
  override eq(other: Caret): boolean {
    return other.name === this.name && other.color === this.color;
  }
  toDOM(): HTMLElement {
    const caret = document.createElement("span");
    caret.className = "cm-peer-caret";
    caret.style.borderColor = this.color;
    caret.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.className = "cm-peer-name";
    label.style.backgroundColor = this.color;
    label.textContent = this.name;
    caret.appendChild(label);
    return caret;
  }
  override ignoreEvent(): boolean {
    return true;
  }
}

function position(state: EditorState, line: number, col: number): number {
  const target = state.doc.line(Math.max(1, Math.min(line, state.doc.lines)));
  return target.from + Math.max(0, Math.min(col, target.length));
}

function build(state: EditorState, marks: RemoteMarks): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  for (const line of new Set(marks.commentLines))
    if (line >= 1 && line <= state.doc.lines)
      ranges.push(Decoration.line({ class: "cm-comment-line" }).range(state.doc.line(line).from));
  for (const cursor of marks.cursors) {
    const anchor = position(state, cursor.line, cursor.col);
    const head = position(state, cursor.toLine, cursor.toCol);
    if (anchor !== head)
      ranges.push(
        Decoration.mark({ attributes: { style: `background-color: ${cursor.color}40` } }).range(
          Math.min(anchor, head),
          Math.max(anchor, head),
        ),
      );
    ranges.push(Decoration.widget({ widget: new Caret(cursor.name, cursor.color), side: 1 }).range(head));
  }
  return Decoration.set(ranges, true);
}

/** Draws the cursors of other people and marks commented lines; both follow the text while typing. */
export const remoteMarks = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    let next = value.map(transaction.changes);
    for (const effect of transaction.effects)
      if (effect.is(setRemoteMarks)) next = build(transaction.state, effect.value);
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});
