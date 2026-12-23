// Arma un archivo .zip en el navegador, sin comprimir (las fotos ya vienen comprimidas).

const CRC = new Uint32Array(256).map((_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc32(d: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export type Archivo = { nombre: string; datos: Uint8Array };

export function armarZip(archivos: Archivo[], f = new Date()): Blob {
  const hora = (f.getHours() << 11) | (f.getMinutes() << 5) | (f.getSeconds() >> 1);
  const dia = ((f.getFullYear() - 1980) << 9) | ((f.getMonth() + 1) << 5) | f.getDate();
  const partes: BlobPart[] = [];
  const indice: BlobPart[] = [];
  let pos = 0;
  let largoIndice = 0;
  for (const a of archivos) {
    const nombre = new TextEncoder().encode(a.nombre);
    // Lo que se repite en las dos cabeceras: versión, nombres con tildes, sin comprimir, fecha, suma y peso
    const comun = (v: DataView, i: number) => {
      [20, 0x0800, 0, hora, dia].forEach((n, k) => v.setUint16(i + k * 2, n, true));
      [crc32(a.datos), a.datos.length, a.datos.length].forEach((n, k) => v.setUint32(i + 10 + k * 4, n, true));
      v.setUint16(i + 22, nombre.length, true);
    };
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    comun(local, 4);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, (3 << 8) | 20, true);
    comun(central, 6);
    central.setUint32(38, (0o100644 << 16) >>> 0, true);
    central.setUint32(42, pos, true);
    partes.push(local.buffer, nombre, a.datos as BlobPart);
    indice.push(central.buffer, nombre);
    pos += 30 + nombre.length + a.datos.length;
    largoIndice += 46 + nombre.length;
  }
  const fin = new DataView(new ArrayBuffer(22));
  fin.setUint32(0, 0x06054b50, true);
  fin.setUint16(8, archivos.length, true);
  fin.setUint16(10, archivos.length, true);
  fin.setUint32(12, largoIndice, true);
  fin.setUint32(16, pos, true);
  return new Blob([...partes, ...indice, fin.buffer], { type: "application/zip" });
}
