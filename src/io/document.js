import { applyLayeredSnapshot, isLayeredSnapshot } from './layered-snapshot.js';
import {
  bmp,
  clipCanvas,
  layers,
  activeLayer,
  renderLayers,
  updateLayerList,
  addLayer,
  markLayerPreviewDirty,
} from '../core/layer.js';
import { createEmptyVectorLayer, cloneVectorLayer } from '../core/vector-layer-state.js';

function configureLayerDimensions(width, height) {
  layers.forEach((layer) => {
    layer.width = width;
    layer.height = height;
    layer.getContext('2d').clearRect(0, 0, width, height);
  });
}

export function createDocument({
  engine,
  fitToScreen,
  width = 1280,
  height = 720,
  backgroundColor = '#ffffff',
  vectorLayer = null,
} = {}) {
  bmp.width = width;
  bmp.height = height;
  clipCanvas.width = width;
  clipCanvas.height = height;

  engine?.history?.clear();
  if (engine) { engine._preStrokeCanvas = null; engine._pendingRect = null; }
  layers.length = 0;
  addLayer(engine);
  configureLayerDimensions(width, height);

  const ctx = layers[0].getContext('2d');
  if (backgroundColor) {
    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, width, height);
  }

  if (engine?.store?.set) {
    const nextLayer = vectorLayer ? cloneVectorLayer(vectorLayer) : createEmptyVectorLayer();
    engine.store.set({ vectorLayer: nextLayer });
  }

  if (engine?.clearSelection) {
    engine.clearSelection();
  }

  renderLayers();
  if (typeof fitToScreen === 'function') {
    fitToScreen();
  }
  updateLayerList(engine);
}

export function applyCanvasToActiveLayer(canvas) {
  const ctx = layers[activeLayer].getContext('2d');
  ctx.drawImage(canvas, 0, 0);
  renderLayers();
  markLayerPreviewDirty(activeLayer);
}

// A pasted image must be part of the document even if saved before dragging.
// Keeping it on a separate layer allows moving it without cutting the drawing below.
export function pasteImageLayer(engine, canvas, width, height) {
  const x = Math.floor((bmp.width - width) / 2);
  const y = Math.floor((bmp.height - height) / 2);
  engine.performDocumentEdit('貼り付け', () => {
    addLayer(engine);
    const target = layers[activeLayer];
    target.name = '貼り付け';
    target.getContext('2d').drawImage(canvas, x, y);
    markLayerPreviewDirty(target);
    updateLayerList(engine);
    engine.selection = {
      rect: { x: Math.max(0, x), y: Math.max(0, y), w: Math.min(width, bmp.width), h: Math.min(height, bmp.height) },
    };
  });
  engine.requestRepaint();
}

export function applySnapshotToDocument({ engine, fitToScreen, snapshot }) {
  if (isLayeredSnapshot(snapshot)) return applyLayeredSnapshot({ engine, fitToScreen, snapshot });
  const { width, height, dataURL, vectorLayer } = snapshot;
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      createDocument({
        engine,
        fitToScreen,
        width,
        height,
        backgroundColor: null,
        vectorLayer,
      });
      applyCanvasToActiveLayer(img);
      engine.requestRepaint();
      resolve();
    };
    img.onerror = () => reject(new Error('Failed to restore snapshot image'));
    img.src = dataURL;
  });
}
