import {
  updateLayerList as panelUpdateLayerList,
  updateLayerProperties as panelUpdateLayerProperties,
  refreshLayerPreview as panelRefreshLayerPreview,
  refreshAllLayerPreviews as panelRefreshAllLayerPreviews,
  getLayerPreviewSlot as panelGetLayerPreviewSlot,
  getLayerPreviewElement as panelGetLayerPreviewElement,
} from '../gui/panels.js';
import { cloneVectorLayer, createEmptyVectorLayer } from './vector-layer-state.js';

export const bmp = document.createElement('canvas');
export const bctx = bmp.getContext('2d', { willReadFrequently: true });
export const clipCanvas = document.createElement('canvas');
const clipCtx = clipCanvas.getContext('2d');

export const layers = [];
export let activeLayer = 0;

const dirtyLayerPreviewTargets = new Set();
let previewRefreshScheduled = false;

const schedulePreviewRefresh = callback => {
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(callback);
  } else {
    setTimeout(callback, 16);
  }
};

const flushLayerPreviewUpdates = () => {
  previewRefreshScheduled = false;
  const targets = Array.from(dirtyLayerPreviewTargets);
  dirtyLayerPreviewTargets.clear();
  targets.forEach(layer => {
    if (layer) {
      panelRefreshLayerPreview(layer);
    }
  });
};

function resolveLayerPreviewTarget(target) {
  if (typeof target === 'number') {
    if (!Number.isInteger(target)) return null;
    if (target < 0 || target >= layers.length) return null;
    return layers[target];
  }
  if (target && typeof target.getContext === 'function') {
    return target;
  }
  return null;
}

export function markLayerPreviewDirty(target) {
  const layer = resolveLayerPreviewTarget(target);
  if (!layer) return;
  dirtyLayerPreviewTargets.add(layer);
  if (!previewRefreshScheduled) {
    previewRefreshScheduled = true;
    schedulePreviewRefresh(flushLayerPreviewUpdates);
  }
}

export function getLayerPreviewAnchor(target, options = {}) {
  const layer = resolveLayerPreviewTarget(target);
  if (!layer) return null;
  const preferSlot = options && options.preferSlot === true;
  const previewEl = panelGetLayerPreviewElement(layer) ?? null;
  const slotEl = panelGetLayerPreviewSlot(layer) ?? null;
  if (preferSlot) {
    return slotEl ?? previewEl ?? null;
  }
  return previewEl ?? slotEl ?? null;
}

export function getLayerPreviewBounds(target) {
  const anchor = getLayerPreviewAnchor(target);
  if (!anchor || typeof anchor.getBoundingClientRect !== 'function') return null;
  try {
    return anchor.getBoundingClientRect();
  } catch (error) {
    return null;
  }
}

export function refreshAllLayerPreviews() {
  panelRefreshAllLayerPreviews(layers);
}

const ensureVectorMetadata = (layer, options = {}) => {
  if (!layer) return layer;
  const { type = 'raster', vectorData = null } = options;
  layer.layerType = type;
  if (type === 'vector') {
    layer.vectorData = vectorData ? cloneVectorLayer(vectorData) : createEmptyVectorLayer();
  } else {
    layer.vectorData = null;
  }
  return layer;
};

const syncStoreVectorState = (engine) => {
  if (!engine?.store?.set) return;
  const layer = layers[activeLayer];
  if (layer?.layerType === 'vector') {
    engine.store.set({ vectorLayer: cloneVectorLayer(layer.vectorData ?? null) });
  } else {
    engine.store.set({ vectorLayer: createEmptyVectorLayer() });
  }
};

export function flattenLayers(ctx) {
  ctx.clearRect(0, 0, bmp.width, bmp.height);
  for (let i = 0; i < layers.length; i++) {
    const l = layers[i];
    if (!l.visible) continue;
    ctx.save();
    ctx.globalAlpha = l.opacity ?? 1;
    ctx.globalCompositeOperation = l.mode || 'source-over';
    if (l.clip && i > 0) {
      clipCtx.clearRect(0, 0, bmp.width, bmp.height);
      clipCtx.globalCompositeOperation = 'source-over';
      clipCtx.drawImage(layers[i - 1], 0, 0);
      clipCtx.globalCompositeOperation = 'source-in';
      clipCtx.drawImage(l, 0, 0);
      ctx.drawImage(clipCanvas, 0, 0);
    } else {
      ctx.drawImage(l, 0, 0);
    }
    ctx.restore();
  }
}

export function renderLayers() {
  flattenLayers(bctx);
}

export function replaceDocumentLayers(nextLayers, width, height, index, engine) {
  bmp.width = clipCanvas.width = width;
  bmp.height = clipCanvas.height = height;
  layers.splice(0, layers.length, ...nextLayers);
  engine?.clearSelection?.();
  setActiveLayer(Math.min(Math.max(index, 0), layers.length - 1), engine);
  if (engine?.vp) {
    engine.vp.imageWidth = width;
    engine.vp.imageHeight = height;
  }
}

export function updateLayerList(engine) {
  // Only record the small metadata delta, not an image snapshot per slider tick.
  function change(i, key, after, before = layers[i][key]) {
    const layer = layers[i];
    layer[key] = after;
    if (before !== after) {
      engine.history?.pushPatch({ type: 'layer-property', layerId: layer._id, key, before, after },
        { label: 'レイヤー設定' });
    }
    if (key === 'name') updateLayerList(engine);
    else {
      renderLayers();
      engine.requestRepaint();
    }
  }
  const callbacks = {
    onSelect: i => setActiveLayer(i, engine),
    onVisibility: (i, value) => change(i, 'visible', value),
    onOpacity: (i, opacity) => {
      layers[i].opacity = opacity;
      renderLayers();
      engine.requestRepaint();
    },
    onOpacityCommit: (i, value, before) => change(i, 'opacity', value, before),
    onBlendMode: (i, value) => change(i, 'mode', value),
    onClip: (i, value) => change(i, 'clip', value),
    onRename: (i, value) => change(i, 'name', value),
    onMove: (from, to) => moveLayer(from, to, engine)
  };
  panelUpdateLayerList(layers, activeLayer, callbacks);
  panelUpdateLayerProperties(layers[activeLayer] ?? null);
}

export function setActiveLayer(i, engine) {
  if (i < 0 || i >= layers.length) return;
  activeLayer = i;
  updateLayerList(engine);
  renderLayers();
  engine.requestRepaint();
  syncStoreVectorState(engine);
  engine.eventBus?.emit?.('layer:activeChanged', {
    index: activeLayer,
    layer: layers[activeLayer] ?? null,
  });
}

export function moveLayer(from, to, engine) {
  if (from !== to && from >= 0 && to >= 0 && from < layers.length && to < layers.length && engine?.performDocumentEdit && !engine._documentEdit) {
    return engine.performDocumentEdit('レイヤーの並べ替え', () => moveLayer(from, to, engine));
  }
  if (
    from === to ||
    from < 0 ||
    to < 0 ||
    from >= layers.length ||
    to >= layers.length
  ) return;
  const [l] = layers.splice(from, 1);
  layers.splice(to, 0, l);
  setActiveLayer(to, engine);
  renderLayers();
  updateLayerList(engine);
}

export function addLayer(engine) {
  if (layers.length > 0 && engine?.performDocumentEdit && !engine._documentEdit) {
    return engine.performDocumentEdit('レイヤー追加', () => addLayer(engine));
  }
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  c.visible = true;
  c.opacity = 1;
  c.mode = 'source-over';
  c.clip = false;
  ensureVectorMetadata(c, { type: 'raster' });
  if (c._id == null)
    c._id =
      crypto && crypto.randomUUID
        ? crypto.randomUUID()
        : 'L' + Date.now() + Math.random().toString(16).slice(2);
  if (typeof c.name !== 'string' || !c.name)
    c.name = `Layer ${layers.length + 1}`;
  const idx = Math.min(activeLayer + 1, layers.length);
  layers.splice(idx, 0, c);
  setActiveLayer(idx, engine);
}

export function addVectorLayer(engine) {
  if (layers.length > 0 && engine?.performDocumentEdit && !engine._documentEdit) {
    return engine.performDocumentEdit('ベクターレイヤー追加', () => addVectorLayer(engine));
  }
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  c.visible = true;
  c.opacity = 1;
  c.mode = 'source-over';
  c.clip = false;
  ensureVectorMetadata(c, { type: 'vector' });
  if (c._id == null)
    c._id =
      crypto && crypto.randomUUID
        ? crypto.randomUUID()
        : 'L' + Date.now() + Math.random().toString(16).slice(2);
  if (typeof c.name !== 'string' || !c.name)
    c.name = `Vector Layer ${layers.length + 1}`;
  const idx = Math.min(activeLayer + 1, layers.length);
  layers.splice(idx, 0, c);
  setActiveLayer(idx, engine);
}

export function deleteLayer(engine) {
  if (layers.length > 1 && engine?.performDocumentEdit && !engine._documentEdit) {
    return engine.performDocumentEdit('レイヤー削除', () => deleteLayer(engine));
  }
  if (layers.length <= 1) return;

  layers.splice(activeLayer, 1);
  if (activeLayer >= layers.length) activeLayer = layers.length - 1;
  setActiveLayer(activeLayer, engine);
}
