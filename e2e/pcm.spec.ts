import { expect, test } from "@playwright/test";
import {
  arrayBufferToBase64,
  base64ToArrayBuffer,
} from "../frontend/src/lib/utils.js";

test("PCM16 encoding only includes the selected samples", () => {
  const samples = new Int16Array([111, -32768, 0, 32767, 222]);
  const view = samples.subarray(1, 4);
  const roundTrip = base64ToArrayBuffer(arrayBufferToBase64(view));
  expect(new Int16Array(roundTrip)).toEqual(view);
  expect(arrayBufferToBase64(samples.subarray(2, 2))).toBe("");
});
