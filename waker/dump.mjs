function decodeXml(value) {
  const entities = { amp: '&', apos: "'", gt: '>', lt: '<', quot: '"' };
  return value.replace(/&(amp|apos|gt|lt|quot|#\d+|#x[\da-fA-F]+);/g, (entity, key) => {
    if (Object.hasOwn(entities, key)) return entities[key];
    const code = key.startsWith('#x') ? Number.parseInt(key.slice(2), 16) : Number(key.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  });
}

function readNodes(xml) {
  const hierarchy = xml.match(/^\s*(?:<\?xml[^?]*\?>\s*)?<hierarchy\b[^>]*>([\s\S]*)<\/hierarchy>\s*$/)?.[1];
  if (!hierarchy) return [];

  const nodes = [];
  const stack = [];
  const tags = /\s*(?:<node\b((?:"[^"]*"|'[^']*'|[^'"<>])*)>|(<\/node\s*>))/gy;
  const end = hierarchy.trimEnd().length;
  while (tags.lastIndex < end) {
    const tag = tags.exec(hierarchy);
    if (!tag) return [];
    if (tag[2]) {
      if (!stack.pop()) return [];
      continue;
    }
    const attributes = Object.fromEntries(Array.from(
      tag[1].matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g),
      ([, key, double, single]) => [key, decodeXml(double ?? single)],
    ));
    const bounds = attributes.bounds?.match(/^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/)?.slice(1).map(Number);
    const [left, top, right, bottom] = bounds ?? [];
    const rect = right > left && bottom > top ? { left, top, right, bottom } : undefined;
    const node = { ...attributes, rect, parent: stack.at(-1) };
    nodes.push(node);
    if (!tag[1].endsWith('/')) stack.push(node);
  }
  return stack.length ? [] : nodes;
}

function center({ left, top, right, bottom }) {
  return [Math.floor((left + right) / 2), Math.floor((top + bottom) / 2)];
}

export function readConversation(xml, { appPackage, conversationText, verifyText, sendLabel, sendResourceId }) {
  const tree = readNodes(xml);
  const root = tree[0];
  if (root?.package !== appPackage || !root.rect || tree.slice(1).some((node) => !node.parent)) return undefined;

  const { left, top, right, bottom } = root.rect;
  const nodes = tree.filter((node) => node.package === appPackage && node.rect &&
    node.rect.left >= left && node.rect.top >= top && node.rect.right <= right && node.rect.bottom <= bottom);
  const headerBottom = top + (bottom - top) / 4;
  const headers = nodes.filter((node) => node.class !== 'android.widget.EditText' &&
    node.rect.bottom <= headerBottom &&
    [node.text, node['content-desc']].some((label) => label?.trim() === conversationText));
  if (headers.length !== 1) return undefined;

  const verifyList = verifyText === undefined
    ? []
    : (Array.isArray(verifyText) ? verifyText : [verifyText]);
  if (verifyList.length) {
    const nonEditNodes = nodes.filter((node) => node.class !== 'android.widget.EditText');
    const verified = verifyList.every((expected) => nonEditNodes.some((node) =>
      (typeof node.text === 'string' && node.text.includes(expected)) ||
      (typeof node['content-desc'] === 'string' && node['content-desc'].includes(expected))));
    if (!verified) return undefined;
  }

  const fields = nodes.filter((node) => node.class === 'android.widget.EditText' && node.enabled === 'true');
  if (fields.length !== 1 || fields[0].text === undefined) return undefined;

  const [field] = fields;
  const sendButtons = new Set();
  for (const node of nodes) {
    const matches = sendResourceId ? node['resource-id'] === sendResourceId :
      [node.text, node['content-desc']].some((label) => label?.trim() === sendLabel);
    if (!matches) continue;
    for (let button = node; button?.package === appPackage; button = button.parent) {
      if (button.clickable !== 'true' || button.enabled !== 'true' || !button.rect) continue;
      const [x, y] = center(button.rect);
      if (x > field.rect.right && y >= field.rect.top && y < field.rect.bottom &&
          nodes.includes(button)) sendButtons.add(button);
      break;
    }
  }
  return {
    input: center(field.rect),
    focused: field.focused === 'true',
    text: field['showing-hint-text'] === 'true' || field.text === field.hint ? '' : (field.text ?? ''),
    send: sendButtons.size === 1 ? center([...sendButtons][0].rect) : undefined,
  };
}
