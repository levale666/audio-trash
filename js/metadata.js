const OrbitMetadata = (() => {
  'use strict';
  const syncSize = (bytes, at) => (bytes[at] & 127) * 2097152 + (bytes[at + 1] & 127) * 16384
    + (bytes[at + 2] & 127) * 128 + (bytes[at + 3] & 127);
  const resync = bytes => bytes.filter((value, i) => value !== 0 || bytes[i - 1] !== 255);
  function text(bytes) {
    if (!bytes.length) return '';
    const encoding = bytes[0];
    let data = bytes.subarray(1);
    let decoder = encoding === 0 ? 'windows-1252' : encoding === 3 ? 'utf-8' : 'utf-16be';
    if (encoding === 1) {
      decoder = data[0] === 255 && data[1] === 254 ? 'utf-16le' : 'utf-16be';
      if ((data[0] === 255 && data[1] === 254) || (data[0] === 254 && data[1] === 255)) data = data.subarray(2);
    }
    return new TextDecoder(decoder).decode(data).replace(/\0.*$/s, '').trim();
  }
  async function read(file) {
    try {
      const header = new Uint8Array(await file.slice(0, 10).arrayBuffer());
      if (header[0] === 73 && header[1] === 68 && header[2] === 51 && [2,3,4].includes(header[3])) {
        const version = header[3];
        const end = Math.min(file.size, 10 + syncSize(header, 6), 8 * 1024 * 1024);
        let bytes = new Uint8Array(await file.slice(10, end).arrayBuffer());
        if (version !== 4 && header[5] & 128) bytes = resync(bytes);
        let at = 0;
        if (header[5] & 64) {
          const size = version === 4 ? syncSize(bytes, 0) : new DataView(bytes.buffer).getUint32(0) + 4;
          at = size;
        }
        const result = {};
        const decoder = new TextDecoder('ascii');
        while (at + (version === 2 ? 6 : 10) <= bytes.length) {
          const name = decoder.decode(bytes.subarray(at, at + (version === 2 ? 3 : 4)));
          if (!/^[A-Z0-9]{3,4}$/.test(name)) break;
          const size = version === 2 ? bytes[at + 3] * 65536 + bytes[at + 4] * 256 + bytes[at + 5]
            : version === 4 ? syncSize(bytes, at + 4) : new DataView(bytes.buffer, bytes.byteOffset).getUint32(at + 4);
          const start = at + (version === 2 ? 6 : 10);
          if (size <= 0 || start + size > bytes.length) break;
          let payload = bytes.subarray(start, start + size);
          const flags = version === 2 ? 0 : bytes[at + 9];
          const unsupported = version === 4 ? flags & 12 : flags & 192;
          if (!unsupported) {
            // ID3v2.4 sizes describe encoded frame bytes: undo stuffing after slicing.
            if (version === 4 && ((header[5] & 128) || (flags & 2))) payload = resync(payload);
            if (version === 4 && flags & 64 || version === 3 && flags & 32) payload = payload.subarray(1);
            if (version === 4 && flags & 1) payload = payload.subarray(4);
            if (name === 'TIT2' || name === 'TT2') result.title = text(payload);
            if (name === 'TPE1' || name === 'TP1') result.artist = text(payload);
          }
          at = start + size;
        }
        if (result.title || result.artist) return result;
      }
      const tail = new Uint8Array(await file.slice(Math.max(0, file.size - 128)).arrayBuffer());
      if (tail[0] === 84 && tail[1] === 65 && tail[2] === 71) {
        const decode = bytes => new TextDecoder('windows-1252').decode(bytes).replace(/\0.*$/s, '').trim();
        return { title: decode(tail.subarray(3, 33)), artist: decode(tail.subarray(33, 63)) };
      }
    } catch {}
    return {};
  }
  return { read };
})();
