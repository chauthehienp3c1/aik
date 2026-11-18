// A deliberately small JSON Schema validator - just the keywords our schema files use:
// type, enum, const, pattern, minLength, maxLength, minimum, minItems, maxItems, items,
// required, properties, additionalProperties, oneOf, if/then/else, $ref ("#/definitions/x").
// Unknown keywords are ignored, so keep the schema files within this list.

function typeOf(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (Number.isInteger(v)) return 'integer';
  return typeof v;
}

function typeMatches(v, t) {
  const actual = typeOf(v);
  return actual === t || (t === 'number' && actual === 'integer');
}

export function validate(value, schema, root = schema, at = '') {
  const errors = [];
  const where = at || '(root)';
  if (schema.$ref) {
    const target = schema.$ref.replace(/^#\//, '').split('/').reduce((o, k) => o?.[k], root);
    if (!target) return [`${where}: unresolved schema reference ${schema.$ref}`];
    return validate(value, target, root, at);
  }
  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((t) => typeMatches(value, t))) {
      return [`${where}: expected ${types.join(' or ')}, got ${typeOf(value)}`];
    }
  }
  if (schema.enum && !schema.enum.includes(value)) {
    errors.push(`${where}: must be one of ${schema.enum.join(', ')} (got ${JSON.stringify(value)})`);
  }
  if ('const' in schema && value !== schema.const) errors.push(`${where}: must be ${JSON.stringify(schema.const)}`);
  if (typeof value === 'string') {
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) {
      errors.push(`${where}: "${value}" does not match ${schema.patternHint ?? schema.pattern}`);
    }
    if (schema.minLength !== undefined && value.length < schema.minLength) errors.push(`${where}: must not be empty`);
    if (schema.maxLength !== undefined && value.length > schema.maxLength) {
      errors.push(`${where}: too long (${value.length} > ${schema.maxLength} characters)`);
    }
  }
  if (typeof value === 'number' && schema.minimum !== undefined && value < schema.minimum) {
    errors.push(`${where}: must be >= ${schema.minimum}`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${where}: needs at least ${schema.minItems} item(s)`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(`${where}: at most ${schema.maxItems} item(s)`);
    if (schema.items) value.forEach((v, i) => errors.push(...validate(v, schema.items, root, `${at}[${i}]`)));
  }
  if (typeOf(value) === 'object') {
    for (const k of schema.required ?? []) {
      if (!(k in value)) errors.push(`${at ? at + '.' : ''}${k}: required field is missing`);
    }
    const props = schema.properties ?? {};
    for (const [k, v] of Object.entries(value)) {
      const sub = at ? `${at}.${k}` : k;
      if (props[k]) errors.push(...validate(v, props[k], root, sub));
      else if (schema.additionalProperties === false) errors.push(`${sub}: unknown field`);
      else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
        errors.push(...validate(v, schema.additionalProperties, root, sub));
      }
    }
  }
  if (schema.oneOf) {
    const matches = schema.oneOf.filter((s) => validate(value, s, root, at).length === 0).length;
    if (matches !== 1) errors.push(`${where}: ${schema.oneOfMessage ?? 'must match exactly one of the allowed shapes'}`);
  }
  if (schema.if) {
    const branch = validate(value, schema.if, root, at).length === 0 ? schema.then : schema.else;
    if (branch) errors.push(...validate(value, branch, root, at));
  }
  return errors;
}
