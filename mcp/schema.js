// Small helpers for tool input: JSON Schema shorthands and a validator for the
// part of JSON Schema the tools use.
export const str = (description, extra = {}) => ({ type: 'string', description, ...extra });
export const int = (description, extra = {}) => ({ type: 'integer', description, ...extra });
export const bool = (description) => ({ type: 'boolean', description });
export const list = (items, description, extra = {}) => ({ type: 'array', items, description, ...extra });
export const obj = (properties, required = [], extra = {}) => ({ type: 'object', properties, required, additionalProperties: false, ...extra });

const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);

/** Returns the first problem as text, or '' when the value fits the schema. */
export function problem(schema, value, path = 'arguments') {
  const types = [schema.type].flat().filter(Boolean);
  const t = typeOf(value);
  if (types.length && !types.includes(t) && !(t === 'integer' && types.includes('number'))) return `${path} must be ${types.join(' or ')}`;
  if (schema.enum && !schema.enum.includes(value)) return `${path} must be one of: ${schema.enum.join(', ')}`;
  if (t === 'string') {
    if (schema.minLength && value.trim().length < schema.minLength) return `${path} cannot be empty`;
    if (schema.maxLength && value.length > schema.maxLength) return `${path} can be at most ${schema.maxLength} characters`;
  }
  if (t === 'integer' || t === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) return `${path} must be at least ${schema.minimum}`;
    if (schema.maximum !== undefined && value > schema.maximum) return `${path} can be at most ${schema.maximum}`;
  }
  if (t === 'array') {
    if (schema.minItems && value.length < schema.minItems) return `${path} needs at least ${schema.minItems} item(s)`;
    if (schema.maxItems && value.length > schema.maxItems) return `${path} can have at most ${schema.maxItems} items`;
    for (const [i, v] of value.entries()) {
      const p = schema.items ? problem(schema.items, v, `${path}[${i}]`) : '';
      if (p) return p;
    }
  }
  if (t === 'object') {
    for (const k of schema.required ?? []) if (value[k] === undefined) return `${path}.${k} is required`;
    for (const [k, v] of Object.entries(value)) {
      const known = Object.hasOwn(schema.properties ?? {}, k) ? schema.properties[k] : schema.additionalProperties;
      if (known === false) return `${path}.${k} is not a known field`;
      const p = known && typeof known === 'object' ? problem(known, v, `${path}.${k}`) : '';
      if (p) return p;
    }
  }
  return '';
}
