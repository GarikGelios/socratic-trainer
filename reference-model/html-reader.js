'use strict';

const ELEMENT = 1;
const TEXT = 3;
const COMMENT = 8;

class ConversionError extends Error {}

const tagOf = (element) => element.rawTagName.toLowerCase();
const classesOf = (element) => (element.getAttribute('class') || '').split(/\s+/).filter(Boolean);
const normalize = (text) => text.replace(/\s+/g, ' ').trim();

function locate(node) {
  const parts = [];
  for (let current = node.nodeType === ELEMENT ? node : node.parentNode; current && current.rawTagName; current = current.parentNode) {
    const siblings = current.parentNode ? current.parentNode.childNodes.filter((child) => child.nodeType === ELEMENT) : [];
    const id = current.getAttribute('id');
    parts.unshift(`${tagOf(current)}[${siblings.indexOf(current) + 1}]${id ? `#${id}` : ''}`);
  }
  return parts.join(' > ');
}

function fail(message, node) {
  throw new ConversionError(node ? `${message} (at ${locate(node)})` : message);
}

// Reads text only through methods that record every text node they use, so that
// assertConsumed can prove nothing in the source was silently dropped.
class Reader {
  constructor() {
    this.consumed = new Set();
  }

  // Child elements; comments and whitespace are skipped, any other text is an error.
  children(element) {
    const result = [];
    for (const node of element.childNodes) {
      if (node.nodeType === COMMENT) continue;
      if (node.nodeType === TEXT) {
        if (node.text.trim()) fail(`Unexpected text "${normalize(node.text).slice(0, 40)}" inside <${tagOf(element)}>`, node);
        continue;
      }
      result.push(node);
    }
    return result;
  }

  // Text of an element that may contain nothing but text.
  plain(element) {
    const parts = [];
    for (const node of element.childNodes) {
      if (node.nodeType === COMMENT) continue;
      if (node.nodeType !== TEXT) fail(`Unsupported element <${tagOf(node)}> inside <${tagOf(element)}>`, node);
      parts.push(node.text);
      this.consumed.add(node);
    }
    return normalize(parts.join(''));
  }

  // Text of a run of text nodes and <abbr> elements; abbreviation expansions are returned separately.
  inline(nodes, { leadingColon = false, at } = {}) {
    const parts = [];
    const abbreviations = [];
    for (const node of nodes) {
      if (node.nodeType === COMMENT) continue;
      if (node.nodeType === TEXT) {
        parts.push(node.text);
        this.consumed.add(node);
        continue;
      }
      if (tagOf(node) !== 'abbr') fail(`Unsupported inline element <${tagOf(node)}>`, node);
      const text = this.plain(node);
      const expansion = normalize(node.getAttribute('title') || '');
      if (!text || !expansion) fail('An abbreviation needs both text and a title', node);
      parts.push(text);
      if (!abbreviations.some((item) => item.text === text && item.expansion === expansion)) abbreviations.push({ text, expansion });
    }
    let text = normalize(parts.join(''));
    if (leadingColon) {
      if (!text.startsWith(':')) fail('Expected ":" after the item name', at || nodes[0]);
      text = text.slice(1).trim();
    }
    return { text, abbreviations };
  }

  assertConsumed(root) {
    const offenders = [];
    const visit = (node) => {
      if (node.nodeType === TEXT) {
        if (node.text.trim() && !this.consumed.has(node)) offenders.push(node);
      } else if (node.nodeType === ELEMENT && !classesOf(node).includes('arrow')) {
        node.childNodes.forEach(visit);
      }
    };
    visit(root);
    if (offenders.length) {
      const sample = offenders.slice(0, 3).map((node) => JSON.stringify(normalize(node.text).slice(0, 40))).join(', ');
      fail(`${offenders.length} text node(s) were not converted: ${sample}`, offenders[0]);
    }
  }
}

module.exports = { ELEMENT, TEXT, COMMENT, ConversionError, Reader, fail, normalize, tagOf, classesOf };
