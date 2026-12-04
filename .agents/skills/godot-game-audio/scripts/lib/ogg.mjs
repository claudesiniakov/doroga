// Ogg container helpers: keep only the Vorbis logical stream of a multiplexed Ogg file (Godot's Movie
// Maker writes .ogv = Theora + Vorbis). Pages are copied byte for byte (their CRCs stay valid), so the
// result is a standard Ogg Vorbis file Godot imports.
export function oggStreams(buf) {
  const pages = [];
  const kinds = new Map();
  let o = 0;
  while (o + 27 <= buf.length) {
    if (buf.toString('latin1', o, o + 4) !== 'OggS') throw new Error(`not an Ogg page at byte ${o}`);
    const flags = buf[o + 5];
    const granule = buf.readBigInt64LE(o + 6);
    const serial = buf.readUInt32LE(o + 14);
    const nseg = buf[o + 26];
    let body = 0;
    for (let i = 0; i < nseg; i++) body += buf[o + 27 + i];
    const start = o + 27 + nseg;
    if (flags & 2) kinds.set(serial, buf.toString('latin1', start + 1, start + 7));
    pages.push({ serial, flags, granule, data: buf.subarray(o, start + body) });
    o = start + body;
  }
  return { pages, kinds };
}

export function demuxVorbis(buf) {
  const { pages, kinds } = oggStreams(buf);
  const serial = [...kinds.entries()].find(([, k]) => k === 'vorbis')?.[0];
  if (serial === undefined) throw new Error(`no Vorbis stream (streams: ${[...kinds.values()].join(', ') || 'none'})`);
  const mine = pages.filter((p) => p.serial === serial);
  const last = mine[mine.length - 1];
  return { ogg: Buffer.concat(mine.map((p) => p.data)), samples: Number(last.granule), pages: mine.length };
}
