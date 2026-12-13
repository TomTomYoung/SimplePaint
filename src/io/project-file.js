// Portable files contain the artwork only. UI preferences and undo history stay local.
const FORMAT = 'SimplePaint';
const modes = new Set(['source-over', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color', 'difference']);
const types = new Set(['raster', 'vector', 'text']);
const pngPrefix = 'data:image/png;base64,';

function checkPng(url, width, height) {
  if (typeof url !== 'string' || !url.startsWith(pngPrefix)) return false;
  // Check the PNG signature and IHDR dimensions before allocating layer canvases.
  const header = atob(url.slice(pngPrefix.length, pngPrefix.length + 32));
  if (header.length !== 24 || !header.startsWith('\x89PNG\r\n\x1a\n') || header.slice(12, 16) !== 'IHDR') return false;
  const bytes = new DataView(Uint8Array.from(header, ch => ch.charCodeAt(0)).buffer);
  return bytes.getUint32(16) === width && bytes.getUint32(20) === height;
}

function artwork(data) {
  const { version, width, height, activeLayer, layers } = data;
  if (version !== 2 || !Array.isArray(layers) || !layers.length ||
      !Number.isInteger(activeLayer) || activeLayer < 0 || activeLayer >= layers.length) {
    throw new Error('対応していない作品形式です。');
  }
  if (![width, height].every(n => Number.isInteger(n) && n > 0 && n <= 16384) ||
      width * height * layers.length > 67108864) {
    throw new Error('作品の上限は一辺16,384px、全レイヤー合計約6,710万画素です。');
  }
  const ids = new Set();
  for (const layer of layers) {
    if (!layer || typeof layer.id !== 'string' || !layer.id || ids.has(layer.id) ||
        typeof layer.name !== 'string' || !types.has(layer.type) || !modes.has(layer.mode) ||
        typeof layer.visible !== 'boolean' || typeof layer.clip !== 'boolean' ||
        !Number.isFinite(layer.opacity) || layer.opacity < 0 || layer.opacity > 1 ||
        (layer.type === 'vector' && !Array.isArray(layer.vectorData?.curves)) ||
        !checkPng(layer.dataURL, width, height)) {
      throw new Error('レイヤー情報または画像を確認してください。');
    }
    ids.add(layer.id);
  }
  return { version, width, height, activeLayer, layers };
}

export function projectBlob(snapshot) {
  return new Blob([JSON.stringify({ format: FORMAT, ...artwork(snapshot) })], { type: 'application/json' });
}

export function parseProject(text) {
  const data = JSON.parse(text);
  if (data?.format !== FORMAT) throw new Error('SimplePaint の作品ファイルを選んでください。');
  return artwork(data);
}
