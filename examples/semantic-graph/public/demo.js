const fields = ['actor', 'root', 'direction', 'depth'].map(id => document.getElementById(id));
const graph = document.getElementById('graph');
const status = document.getElementById('status');
const output = document.getElementById('output');
const empty = document.getElementById('empty');
const download = document.getElementById('download');
let activeRequest;
let currentDocument;

function element(tag, attributes, text) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (text !== undefined) node.textContent = text;
  return node;
}

function render(nodes, startingIri) {
  const root = nodes.find(node => node['@id'] === startingIri);
  const firstRingType = root['@type'] === 'Person' ? 'Organization' : 'Person';
  const columns = [
    [root],
    nodes.filter(node => node !== root && node['@type'] === firstRingType),
    nodes.filter(node => node !== root && node['@type'] !== firstRingType),
  ];
  const positions = new Map();
  columns.forEach((column, i) => column.forEach((node, j) => {
    positions.set(node['@id'], { x: 24 + i * 234, y: (j + 1) * 312 / (column.length + 1) - 25 });
  }));

  const defs = element('defs', {});
  const arrow = element('marker', { id: 'arrow', markerWidth: 8, markerHeight: 8, refX: 7, refY: 4, orient: 'auto' });
  arrow.append(element('path', { d: 'M0 0 8 4 0 8z', fill: '#96adc7' }));
  defs.append(arrow);
  graph.replaceChildren(defs);
  for (const node of nodes) {
    for (const target of node.worksFor ?? []) {
      const a = positions.get(node['@id']);
      const b = positions.get(target);
      if (!b) continue;
      const forward = a.x < b.x;
      graph.append(element('line', {
        x1: a.x + (forward ? 164 : 0), y1: a.y + 25,
        x2: b.x + (forward ? 0 : 164), y2: b.y + 25,
        stroke: '#96adc7', 'stroke-width': 1.6, 'marker-end': 'url(#arrow)',
      }));
    }
  }
  for (const node of nodes) {
    const { x, y } = positions.get(node['@id']);
    const person = node['@type'] === 'Person';
    const color = person ? '#a9e7cc' : '#aabeea';
    const card = element('g', { transform: `translate(${x},${y})` });
    card.append(
      element('title', {}, `${node.name} — ${node['@id']}`),
      element('rect', { width: 164, height: 50, rx: 8, fill: person ? '#1b3638' : '#23324e', stroke: color }),
      element('text', { x: 10, y: 20, fill: '#edf4fc', 'font-size': 12, 'font-weight': 700 }, node.name),
      element('text', { x: 10, y: 37, fill: color, 'font-size': 10 }, node === root ? `START / ${node['@type']}` : node['@type']),
    );
    graph.append(card);
  }
}

async function refresh() {
  activeRequest?.abort();
  const controller = new AbortController();
  activeRequest = controller;
  const parameters = new URLSearchParams(fields.map(input => [input.id, input.value]));
  status.textContent = 'Querying PostgreSQL…';
  currentDocument = undefined;
  download.disabled = true;
  output.textContent = '{}';
  empty.hidden = true;
  graph.setAttribute('hidden', '');
  graph.replaceChildren();
  try {
    const response = await fetch(`api/graph?${parameters}`, { signal: controller.signal });
    const data = await response.json();
    if (controller.signal.aborted) return;
    if (!response.ok) {
      status.textContent = response.status === 404 ? 'No visible start' : 'Query failed';
      empty.textContent = data.error;
      empty.hidden = false;
      return;
    }
    const nodes = data['@graph'];
    const links = nodes.reduce((total, node) => total + (node.worksFor?.length ?? 0), 0);
    render(nodes, parameters.get('root'));
    graph.removeAttribute('hidden');
    const resources = nodes.length === 1 ? '1 resource' : `${nodes.length} resources`;
    const relationships = links === 1 ? '1 link' : `${links} links`;
    status.textContent = `${resources} · ${relationships}${response.headers.get('X-Graph-Truncated') === 'true' ? ' · limited' : ''}`;
    currentDocument = JSON.stringify(data, null, 2);
    output.textContent = currentDocument;
    download.disabled = false;
  } catch (error) {
    if (controller.signal.aborted) return;
    status.textContent = 'Query failed';
    empty.textContent = 'The graph could not be loaded.';
    empty.hidden = false;
  }
}

download.addEventListener('click', () => {
  if (!currentDocument) return;
  const url = URL.createObjectURL(new Blob([currentDocument], { type: 'application/ld+json' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'neighborhood.jsonld';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
for (const input of fields) input.addEventListener('change', refresh);
refresh();
