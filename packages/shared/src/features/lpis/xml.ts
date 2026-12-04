/*
 * A small XML reader for the ARiMR files: elements, attributes, text and CDATA, nothing else. A document type
 * declaration is refused outright, so no entity can be declared, expanded or fetched (no XXE, no "billion laughs");
 * only the five predefined entities and character references are understood. Names keep their prefix but are matched
 * by local name, so a file is read the same whatever its namespaces are called.
 */

export interface XmlElement {
  /** The name without its prefix: `Polygon` for `gml:Polygon`. */
  name: string;
  /** Attributes by local name (`srsName`, `id` for `gml:id`); namespace declarations are left out. */
  attrs: Record<string, string>;
  children: XmlElement[];
  /** The element's own text (CDATA included), not its children's, trimmed. */
  text: string;
}

export type XmlErrorCode = "gml_not_xml" | "gml_doctype" | "gml_too_complex";

export class XmlError extends Error {
  constructor(
    readonly code: XmlErrorCode,
    message: string,
  ) {
    super(message);
  }
}

const MAX_DEPTH = 256;
const MAX_ELEMENTS = 2_000_000;

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

const localName = (qname: string) => qname.slice(qname.indexOf(":") + 1);

function decode(raw: string, at: number): string {
  if (!raw.includes("&")) return raw;
  return raw.replace(/&([^;&\s]{1,10});|&/g, (match, ref: string | undefined) => {
    if (ref === undefined) throw new XmlError("gml_not_xml", `A bare "&" at ${at}`);
    if (ref[0] === "#") {
      const code = ref[1] === "x" || ref[1] === "X" ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) throw new XmlError("gml_not_xml", `Bad character reference ${match}`);
      return String.fromCodePoint(code);
    }
    const value = ENTITIES[ref];
    if (value === undefined) throw new XmlError("gml_not_xml", `Unknown entity ${match}`);
    return value;
  });
}

const NAME_START = /[A-Za-z_:\u00C0-\uFFFF]/;
const NAME_CHAR = /[A-Za-z0-9_:.\-\u00B7\u00C0-\uFFFF]/;

/** Reads a whole document into its root element; throws `XmlError` for anything that is not well-formed XML. */
export function parseXml(source: string): XmlElement {
  const s = source.charCodeAt(0) === 0xfeff ? source.slice(1) : source;
  const len = s.length;
  let i = 0;
  let count = 0;
  const stack: { el: XmlElement; qname: string; text: string[] }[] = [];
  let root: XmlElement | null = null;

  const fail = (msg: string): never => {
    throw new XmlError("gml_not_xml", `${msg} at ${i}`);
  };
  const readName = () => {
    const start = i;
    if (i >= len || !NAME_START.test(s[i]!)) fail("A name was expected");
    while (i < len && NAME_CHAR.test(s[i]!)) i++;
    return s.slice(start, i);
  };
  const skipSpace = () => {
    while (i < len && (s[i] === " " || s[i] === "\n" || s[i] === "\r" || s[i] === "\t")) i++;
  };
  const addText = (text: string) => {
    const top = stack[stack.length - 1];
    if (top) top.text.push(text);
    else if (text.trim()) fail("Text outside the root element");
  };

  while (i < len) {
    const lt = s.indexOf("<", i);
    if (lt < 0) {
      addText(decode(s.slice(i), i));
      break;
    }
    if (lt > i) addText(decode(s.slice(i, lt), i));
    i = lt;
    if (s.startsWith("<!--", i)) {
      const end = s.indexOf("-->", i + 4);
      if (end < 0) fail("Unclosed comment");
      i = end + 3;
    } else if (s.startsWith("<![CDATA[", i)) {
      const end = s.indexOf("]]>", i + 9);
      if (end < 0) fail("Unclosed CDATA");
      if (!stack.length) fail("CDATA outside the root element");
      addText(s.slice(i + 9, end));
      i = end + 3;
    } else if (s.startsWith("<?", i)) {
      const end = s.indexOf("?>", i + 2);
      if (end < 0) fail("Unclosed processing instruction");
      i = end + 2;
    } else if (s.startsWith("<!", i)) {
      // <!DOCTYPE ...> and anything like it: the files never need one, and it is how entities get in.
      throw new XmlError("gml_doctype", "A document type declaration is not accepted");
    } else if (s[i + 1] === "/") {
      i += 2;
      const qname = readName();
      skipSpace();
      if (s[i] !== ">") fail("Bad closing tag");
      i++;
      const top = stack.pop();
      if (!top || top.qname !== qname) fail(`</${qname}> does not close ${top ? `<${top.qname}>` : "anything"}`);
      top!.el.text = top!.text.join("").trim();
    } else {
      i++;
      const qname = readName();
      const el: XmlElement = { name: localName(qname), attrs: {}, children: [], text: "" };
      if (++count > MAX_ELEMENTS) throw new XmlError("gml_too_complex", "Too many elements");
      for (;;) {
        const before = i;
        skipSpace();
        if (s[i] === ">" || s.startsWith("/>", i)) break;
        if (i === before) fail("A space was expected between attributes");
        const attr = readName();
        skipSpace();
        if (s[i] !== "=") fail("= was expected");
        i++;
        skipSpace();
        const quote = s[i];
        if (quote !== '"' && quote !== "'") fail("A quoted value was expected");
        const end = s.indexOf(quote!, i + 1);
        if (end < 0) fail("Unclosed attribute value");
        const raw = s.slice(i + 1, end);
        if (raw.includes("<")) fail("< in an attribute value");
        if (attr !== "xmlns" && !attr.startsWith("xmlns:")) el.attrs[localName(attr)] = decode(raw, i);
        i = end + 1;
      }
      const parent = stack[stack.length - 1];
      if (parent) parent.el.children.push(el);
      else if (root) fail("A second root element");
      else root = el;
      if (s[i] === "/") {
        i += 2;
      } else {
        i++;
        if (stack.length >= MAX_DEPTH) throw new XmlError("gml_too_complex", "Elements nested too deep");
        stack.push({ el, qname, text: [] });
      }
    }
  }
  if (stack.length) fail(`<${stack[stack.length - 1]!.qname}> is not closed`);
  if (!root) throw new XmlError("gml_not_xml", "No root element");
  return root;
}

/** Every element under `el` (itself included), depth first, in document order. */
export function* descendants(el: XmlElement): Generator<XmlElement> {
  const todo: XmlElement[] = [el];
  while (todo.length) {
    const next = todo.pop()!;
    yield next;
    for (let k = next.children.length - 1; k >= 0; k--) todo.push(next.children[k]!);
  }
}
