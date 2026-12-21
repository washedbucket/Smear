// Edits source text by character range while keeping the positions of the original, and writes a version 3 source
// map that points the edited code back at it.

const DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function vlq(value) {
  let rest = value < 0 ? (-value << 1) | 1 : value << 1;
  let text = "";
  do {
    const digit = rest & 31;
    rest >>>= 5;
    text += DIGITS[rest ? digit | 32 : digit];
  } while (rest);
  return text;
}

// The first index of a sorted list where `test` holds, given that it holds for everything after that too.
function first(list, test) {
  let low = 0;
  let high = list.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (test(list[mid])) high = mid;
    else low = mid + 1;
  }
  return low;
}

export class SourceEditor {
  constructor(source) {
    this.source = source;
    this.intro = "";
    this.outro = "";
    // Edits never overlap and insert positions are unique; both stay sorted, so a range is found by halving.
    this.edits = [];
    this.inserts = new Map();
    this.stops = [];
  }

  overwrite(start, end, text) {
    if (start >= end) throw new RangeError("Cannot overwrite an empty range");
    const from = first(this.edits, (edit) => edit.end > start);
    const to = first(this.edits, (edit) => edit.start >= end);
    for (let i = from; i < to; i += 1) {
      if (this.edits[i].start < start || this.edits[i].end > end) throw new RangeError("Cannot overwrite across an earlier edit");
    }
    this.edits.splice(from, to - from, { start, end, text });
    const low = first(this.stops, (at) => at > start);
    const high = first(this.stops, (at) => at >= end);
    for (const at of this.stops.splice(low, high - low)) this.inserts.delete(at);
  }

  appendLeft(index, text) {
    if (!this.inserts.has(index)) this.stops.splice(first(this.stops, (at) => at >= index), 0, index);
    this.inserts.set(index, (this.inserts.get(index) ?? "") + text);
  }

  prepend(text) {
    this.intro = text + this.intro;
  }

  append(text) {
    this.outro += text;
  }

  chunks(start, end) {
    const out = [];
    let at = start;
    // The unchanged text up to `to`, split where something was inserted.
    const keep = (to) => {
      for (let i = first(this.stops, (s) => s > at); i < this.stops.length && this.stops[i] <= to; i += 1) {
        const stop = this.stops[i];
        out.push({ from: at, text: this.source.slice(at, stop), original: true });
        out.push({ from: stop, text: this.inserts.get(stop), original: false });
        at = stop;
      }
      if (to > at) out.push({ from: at, text: this.source.slice(at, to), original: true });
      at = to;
    };
    for (let i = first(this.edits, (edit) => edit.start >= start); i < this.edits.length && this.edits[i].end <= end; i += 1) {
      const edit = this.edits[i];
      keep(edit.start);
      out.push({ from: edit.start, text: edit.text, original: false, replaced: true });
      at = edit.end;
      if (at > start && at <= end && this.inserts.has(at)) out.push({ from: at, text: this.inserts.get(at), original: false });
    }
    keep(end);
    return out;
  }

  /** The text that now stands for the original range, including edits made inside it. */
  slice(start, end) {
    const inside = this.chunks(start, end);
    return inside.map((chunk) => chunk.text).join("");
  }

  toString() {
    return this.intro + (this.inserts.get(0) ?? "") + this.slice(0, this.source.length) + this.outro;
  }

  generateMap({ source = "source.js", includeContent = false } = {}) {
    const starts = [0];
    for (let at = this.source.indexOf("\n"); at >= 0; at = this.source.indexOf("\n", at + 1)) starts.push(at + 1);
    const locate = (offset) => {
      let low = 0;
      let high = starts.length - 1;
      while (low < high) {
        const mid = (low + high + 1) >> 1;
        if (starts[mid] <= offset) low = mid;
        else high = mid - 1;
      }
      return [low, offset - starts[low]];
    };
    const lines = [[]];
    let column = 0;
    const emit = (text, from, original) => {
      let position = from;
      let mark = from !== null;
      for (let i = 0; i < text.length; i += 1) {
        if (mark && text[i] !== "\n") lines[lines.length - 1].push([column, ...locate(position)]);
        if (original) position += 1;
        else mark = false;
        if (text[i] === "\n") {
          lines.push([]);
          column = 0;
          mark = from !== null && original;
        } else column += 1;
      }
    };
    emit(this.intro + (this.inserts.get(0) ?? ""), null, false);
    for (const chunk of this.chunks(0, this.source.length)) {
      emit(chunk.text, chunk.original || chunk.replaced ? chunk.from : null, chunk.original);
    }
    emit(this.outro, null, false);
    let lastLine = 0;
    let lastColumn = 0;
    const mappings = lines
      .map((segments) => {
        let previous = 0;
        return segments
          .map(([generated, line, at]) => {
            const text = vlq(generated - previous) + vlq(0) + vlq(line - lastLine) + vlq(at - lastColumn);
            previous = generated;
            lastLine = line;
            lastColumn = at;
            return text;
          })
          .join(",");
      })
      .join(";");
    return { version: 3, sources: [source], sourcesContent: includeContent ? [this.source] : undefined, names: [], mappings };
  }
}
