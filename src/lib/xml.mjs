// Tiny, dependency-free helpers for Salesforce metadata XML.
// Metadata XML is regular enough for this; nested same-name tags are not used
// by the elements this project reads.

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" };

export function decode(s) {
  return s.replace(/&(amp|lt|gt|quot|apos);/g, (m) => ENTITIES[m]);
}

/** All inner texts of <tag>...</tag>, decoded and trimmed. */
export function tagValues(xml, tag) {
  const re = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g');
  const out = [];
  let m;
  while ((m = re.exec(xml))) out.push(decode(m[1].trim()));
  return out;
}

/** First inner text of <tag>, or null. */
export function firstTag(xml, tag) {
  const v = tagValues(xml, tag);
  return v.length ? v[0] : null;
}

/** Raw inner XML of every <tag>...</tag> block. */
export function blocks(xml, tag) {
  return tagValues(xml, tag);
}

/** Strips one top-level element's block so its children are not read by later lookups. */
export function without(xml, tag) {
  return xml.replace(new RegExp(`<${tag}>[\\s\\S]*?</${tag}>`, 'g'), '');
}
