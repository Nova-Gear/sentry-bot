/**
 * Penulis YAML minimal untuk config yang kita kenali sendiri.
 *
 * Sengaja bukan parser umum: input-nya selalu objek polos dari kode kita,
 * sehingga bentuk keluaran bisa dijamin. Ini menghindari menambah dependency
 * hanya untuk menulis satu file config.
 */
type YamlValue = string | number | boolean | null | YamlObject | YamlValue[];
interface YamlObject {
  readonly [key: string]: YamlValue | undefined;
}

function isPlainObject(value: YamlValue): value is YamlObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function formatScalar(value: string | number | boolean | null): string {
  if (value === null) {
    return 'null';
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  // String kosong atau yang berpotensi ambigu ditulis sebagai kutip ganda.
  if (value.length === 0 || /[:#\-?&*!|>'"%@`{}[\],]/.test(value) || /\s/.test(value)) {
    return JSON.stringify(value);
  }
  return value;
}

function writeNode(value: YamlObject, indent: number): string {
  const padding = ' '.repeat(indent);
  let out = '';

  for (const [key, entry] of Object.entries(value)) {
    if (entry === undefined) {
      continue;
    }
    if (isPlainObject(entry)) {
      out += `${padding}${key}:\n${writeNode(entry, indent + 2)}`;
    } else if (Array.isArray(entry)) {
      out += `${padding}${key}:\n`;
      for (const item of entry) {
        out += `${padding}  - ${formatScalar(item as string | number | boolean | null)}\n`;
      }
    } else {
      out += `${padding}${key}: ${formatScalar(entry)}\n`;
    }
  }

  return out;
}

export function toYaml(value: YamlObject): string {
  return writeNode(value, 0);
}
