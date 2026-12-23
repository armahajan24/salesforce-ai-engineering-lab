'use strict';

/**
 * Minimal, dependency-free XML parser sufficient for Salesforce Flow metadata:
 * no namespaces beyond a root xmlns attribute, no mixed content, no CDATA/PI
 * beyond the leading <?xml ...?> declaration, and no entity definitions beyond
 * the standard XML predefined entities. Not a general-purpose XML parser.
 */

const PREDEFINED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  apos: "'",
  quot: '"'
};

function decodeEntities(text) {
  return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, body) => {
    if (body[0] === '#') {
      const codePoint =
        body[1] === 'x' || body[1] === 'X'
          ? parseInt(body.slice(2), 16)
          : parseInt(body.slice(1), 10);
      return Number.isNaN(codePoint) ? match : String.fromCodePoint(codePoint);
    }
    return PREDEFINED_ENTITIES[body] ?? match;
  });
}

/**
 * A parsed element: { name, attrs: {k:v}, children: Element[], text: string }
 * `text` is the concatenation of any direct text content (only meaningful for
 * leaf elements in this dialect of XML).
 */
function parseXML(source) {
  let i = 0;
  const len = source.length;

  function error(message) {
    const line = source.slice(0, i).split('\n').length;
    throw new Error(`XML parse error at line ${line}: ${message}`);
  }

  function skipMisc() {
    for (;;) {
      while (i < len && /\s/.test(source[i])) i++;
      if (source.startsWith('<?', i)) {
        const end = source.indexOf('?>', i);
        if (end === -1) error('unterminated processing instruction');
        i = end + 2;
        continue;
      }
      if (source.startsWith('<!--', i)) {
        const end = source.indexOf('-->', i);
        if (end === -1) error('unterminated comment');
        i = end + 3;
        continue;
      }
      break;
    }
  }

  function parseAttrs() {
    const attrs = {};
    for (;;) {
      while (i < len && /\s/.test(source[i])) i++;
      if (source[i] === '/' || source[i] === '>') break;
      const nameMatch = /^[^\s=/>]+/.exec(source.slice(i));
      if (!nameMatch) error('expected attribute name');
      const name = nameMatch[0];
      i += name.length;
      while (i < len && /\s/.test(source[i])) i++;
      if (source[i] !== '=') error(`expected '=' after attribute ${name}`);
      i++;
      while (i < len && /\s/.test(source[i])) i++;
      const quote = source[i];
      if (quote !== '"' && quote !== "'") error('expected quoted attribute value');
      i++;
      const end = source.indexOf(quote, i);
      if (end === -1) error('unterminated attribute value');
      attrs[name] = decodeEntities(source.slice(i, end));
      i = end + 1;
    }
    return attrs;
  }

  function parseElement() {
    if (source[i] !== '<') error("expected '<'");
    i++;
    const nameMatch = /^[^\s/>]+/.exec(source.slice(i));
    if (!nameMatch) error('expected element name');
    const name = nameMatch[0];
    i += name.length;
    const attrs = parseAttrs();

    if (source[i] === '/' && source[i + 1] === '>') {
      i += 2;
      return { name, attrs, children: [], text: '' };
    }
    if (source[i] !== '>') error(`expected '>' closing <${name}>`);
    i++;

    const children = [];
    let text = '';
    for (;;) {
      if (i >= len) error(`unexpected end of input inside <${name}>`);
      if (source.startsWith('<!--', i)) {
        const end = source.indexOf('-->', i);
        if (end === -1) error('unterminated comment');
        i = end + 3;
        continue;
      }
      if (source.startsWith('</', i)) {
        const closeMatch = /^<\/([^\s>]+)\s*>/.exec(source.slice(i));
        if (!closeMatch) error(`malformed closing tag near <${name}>`);
        if (closeMatch[1] !== name) {
          error(`mismatched closing tag: expected </${name}>, found </${closeMatch[1]}>`);
        }
        i += closeMatch[0].length;
        break;
      }
      if (source[i] === '<') {
        children.push(parseElement());
        continue;
      }
      const textEnd = source.indexOf('<', i);
      const chunk = textEnd === -1 ? source.slice(i) : source.slice(i, textEnd);
      text += chunk;
      i = textEnd === -1 ? len : textEnd;
    }
    return { name, attrs, children, text: decodeEntities(text).trim() };
  }

  skipMisc();
  const root = parseElement();
  skipMisc();
  return root;
}

/** All direct children with the given tag name. */
function childrenNamed(el, name) {
  return el.children.filter((c) => c.name === name);
}

/** First direct child with the given tag name, or undefined. */
function child(el, name) {
  return el.children.find((c) => c.name === name);
}

/** Text of the first direct child with the given tag name, or undefined. */
function childText(el, name) {
  const c = child(el, name);
  return c ? c.text : undefined;
}

module.exports = { parseXML, childrenNamed, child, childText };
