import type { Layer } from './layer';

/** layerIndex 可写。只有外部改动打乱顺序时才重新排序，同级层保持原顺序。 */
export function orderedLayers(layers: Layer[]) {
  for (let i = 1; i < layers.length; i++) {
    if (layers[i - 1].layerIndex > layers[i].layerIndex) return layers.sort((a, b) => a.layerIndex - b.layerIndex);
  }
  return layers;
}
