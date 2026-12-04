import { buildAllDriveTextureBuffers } from './texture-gen';

self.onmessage = (event: MessageEvent<{ textureSize: number }>) => {
  const buffers = buildAllDriveTextureBuffers(event.data.textureSize);
  const transfer: Transferable[] = [
    buffers.road.albedo.buffer,
    buffers.road.normal.buffer,
    buffers.road.rough.buffer,
    buffers.road.grime.buffer,
    buffers.ground.albedo.buffer,
    buffers.ground.normal.buffer,
    buffers.gravel.albedo.buffer,
    buffers.gravel.normal.buffer,
    buffers.sand.albedo.buffer,
    buffers.sand.normal.buffer,
    buffers.water.normal.buffer,
  ];
  (self as unknown as Worker).postMessage(buffers, transfer);
};
