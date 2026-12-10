/** One record of an ISO 8211 file: its fields in order, as raw bytes without the field terminator. */
export interface Iso8211Record {
  fields: Array<{ tag: string; data: Buffer }>;
}

const FIELD_TERMINATOR = 0x1e;
const LEADER_LENGTH = 24;

const digits = (buffer: Buffer, start: number, length: number): number => {
  const text = buffer.toString('latin1', start, start + length);
  if (!/^\d+$/.test(text)) throw new Error('Unsupported file: it is not an open S-57 chart (an encrypted S-63 chart cannot be read)');
  return Number(text);
};

/** Data records of an ISO 8211 file. The first record (the DDR) only describes the fields, which S-57 fixes. */
export function* readIso8211(file: Buffer): Generator<Iso8211Record> {
  let offset = 0;
  while (offset + LEADER_LENGTH <= file.length) {
    const declaredLength = digits(file, offset, 5);
    const base = digits(file, offset + 12, 5);
    const lengthSize = digits(file, offset + 20, 1);
    const positionSize = digits(file, offset + 21, 1);
    const tagSize = digits(file, offset + 23, 1);
    const entrySize = tagSize + lengthSize + positionSize;

    const fields: Iso8211Record['fields'] = [];
    let end = offset + base;
    for (let entry = offset + LEADER_LENGTH; file[entry] !== FIELD_TERMINATOR; entry += entrySize) {
      if (entry + entrySize > offset + base) throw new Error('Damaged S-57 file: a record has no end of directory');
      const length = digits(file, entry + tagSize, lengthSize);
      const start = offset + base + digits(file, entry + tagSize + lengthSize, positionSize);
      if (start + length > file.length) throw new Error('Damaged S-57 file: it ends in the middle of a record');
      fields.push({
        tag: file.toString('latin1', entry, entry + tagSize),
        data: file.subarray(start, file[start + length - 1] === FIELD_TERMINATOR ? start + length - 1 : start + length),
      });
      end = Math.max(end, start + length);
    }
    if (file[offset + 6] !== 0x4c /* L: the DDR */) yield { fields };
    // Records over 99999 bytes declare length 0.
    offset = declaredLength > 0 ? offset + declaredLength : end;
  }
}
