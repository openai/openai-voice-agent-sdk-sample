/**
 * Converts a Float32Array to an Int16Array
 */
export function floatTo16BitPCM(float32Array: Float32Array) {
  const buffer = new ArrayBuffer(float32Array.length * 2);
  const view = new DataView(buffer);
  let offset = 0;
  for (let i = 0; i < float32Array.length; i++, offset += 2) {
    const s = Math.max(-1, Math.min(1, float32Array[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buffer;
}

/**
 * Converts an ArrayBuffer to a Base64 string
 */
export function arrayBufferToBase64(
  arrayBuffer: ArrayBuffer | ArrayBufferLike | Float32Array | Int16Array
) {
  // A view created in another window has a different typed-array constructor.
  if (
    ArrayBuffer.isView(arrayBuffer) &&
    arrayBuffer.BYTES_PER_ELEMENT === Float32Array.BYTES_PER_ELEMENT
  ) {
    arrayBuffer = floatTo16BitPCM(arrayBuffer as Float32Array);
  }
  let binary = "";
  const bytes = ArrayBuffer.isView(arrayBuffer)
    ? new Uint8Array(
        arrayBuffer.buffer,
        arrayBuffer.byteOffset,
        arrayBuffer.byteLength
      )
    : new Uint8Array(arrayBuffer);
  const chunkSize = 0x8000; // 32KB chunk size
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, [...chunk]);
  }
  return btoa(binary);
}

/**
 * Converts a Base64 string to an ArrayBuffer
 */
export function base64ToArrayBuffer(base64: string) {
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes.buffer;
}

/**
 * Cache for normalized audio data
 */
const dataMap = new WeakMap<Float32Array, Map<string, number[]>>();

/**
 * Normalizes a Float32Array to Array(m): We use this to draw amplitudes on a graph
 * If we're rendering the same audio data, then we'll often be using
 * the same (data, m, downsamplePeaks) triplets so we give option to memoize
 */
export const normalizeArray = (
  data: Float32Array,
  m: number,
  downsamplePeaks: boolean = false,
  memoize: boolean = false
) => {
  if (!memoize) return resample(data, m, downsamplePeaks);

  const cache = dataMap.get(data) ?? new Map<string, number[]>();
  const key = `${m}:${downsamplePeaks}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const result = resample(data, m, downsamplePeaks);
  cache.set(key, result);
  dataMap.set(data, cache);
  return result;
};

function resample(data: Float32Array, m: number, downsamplePeaks: boolean) {
  const n = data.length;
  const result = new Array<number>(m);
  if (n === 0 || m === 0) return result.fill(0);
  if (m <= n) {
    // Downsampling
    result.fill(0);
    const count = new Array<number>(m).fill(0);
    for (let i = 0; i < n; i++) {
      const index = Math.floor(i * (m / n));
      if (downsamplePeaks) {
        // take highest result in the set
        result[index] = Math.max(result[index], Math.abs(data[i]));
      } else {
        result[index] += Math.abs(data[i]);
      }
      count[index]++;
    }
    if (!downsamplePeaks) {
      for (let i = 0; i < result.length; i++) {
        result[i] = result[i] / count[i];
      }
    }
  } else {
    for (let i = 0; i < m; i++) {
      const index = (i * (n - 1)) / (m - 1);
      const low = Math.floor(index);
      const high = Math.ceil(index);
      const t = index - low;
      if (high >= n) {
        result[i] = data[n - 1];
      } else {
        result[i] = data[low] * (1 - t) + data[high] * t;
      }
    }
  }
  return result;
}
