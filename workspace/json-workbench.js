export const MAX_JSON_LENGTH = 100_000;
const MAX_INDENT_DEPTH = 64;
const MAX_FORMATTED_LENGTH = 1_000_000;

const whitespace = (char) => char === " " || char === "\t" || char === "\r" || char === "\n";
const punctuation = "{}[],:";
const stop = (char) => whitespace(char) || punctuation.includes(char);

function* tokens(input) {
  for (let i = 0; i < input.length;) {
    const first = input[i];
    if (whitespace(first)) {
      i++;
      continue;
    }
    const start = i++;
    if (first === '"') {
      while (i < input.length) {
        const char = input[i++];
        if (char === "\\") i++;
        else if (char === '"') break;
      }
    } else if (!punctuation.includes(first)) {
      while (i < input.length && !stop(input[i])) i++;
    }
    yield input.slice(start, i);
  }
}

function isOpen(token) {
  return token === "{" || token === "[";
}

export function transformJson(input, mode = "pretty") {
  if (typeof input !== "string") throw new TypeError("JSON input must be text.");
  if (mode !== "pretty" && mode !== "minify") throw new RangeError("Choose formatting or minifying.");
  if (input.length > MAX_JSON_LENGTH) throw new RangeError("The input exceeds 100,000 characters.");
  if (/^[ \t\r\n]*$/.test(input)) throw new SyntaxError("Enter some JSON first.");
  try {
    JSON.parse(input);
  } catch (error) {
    // Position is optional and differs across browsers. Never include the source
    // excerpt from an engine error in the status or send it elsewhere.
    const position = /\bposition (\d+)\b/.exec(error.message)?.[1];
    const lines = position === undefined ? null : input.slice(0, Number(position)).split(/\r\n|\r|\n/);
    throw new SyntaxError(lines
      ? `Invalid JSON near line ${lines.length}, column ${lines.at(-1).length + 1}. Check the punctuation and quotes.`
      : "Invalid JSON. Check the punctuation and quotes.");
  }

  // Keep original tokens, rather than serializing the parsed value. That
  // preserves long numeric IDs, repeated keys, order, and escape sequences.
  if (mode === "minify") return Array.from(tokens(input)).join("");

  const parts = [];
  let length = 0;
  let depth = 0;
  let previous = "";
  const add = (part) => {
    length += part.length;
    if (length > MAX_FORMATTED_LENGTH) throw new RangeError("Formatted output is too large. Try minifying instead.");
    parts.push(part);
  };
  const indent = () => add("\n" + "  ".repeat(depth));
  for (const token of tokens(input)) {
    if (token === "}" || token === "]") {
      depth--;
      if (!isOpen(previous)) indent();
    } else if (isOpen(previous) || previous === ",") {
      indent();
    }
    add(token);
    if (token === ":") add(" ");
    if (isOpen(token) && ++depth > MAX_INDENT_DEPTH) {
      throw new RangeError("JSON is nested too deeply to format. Try minifying instead.");
    }
    previous = token;
  }
  return parts.join("");
}
