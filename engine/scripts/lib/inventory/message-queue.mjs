/** Last YAML/properties segment names that hold a broker destination (not tuning keys). */
const DEST_LEAF = new Set([
  'topic', 'topics', 'queue', 'queues', 'exchange', 'routing-key', 'routingkey',
  'destination', 'subscription', 'stream',
]);

const BROKER_TUNING_LEAF = new Set([
  'bootstrap-servers', 'bootstrap.servers', 'group-id', 'group.id', 'client-id', 'client.id',
  'acks', 'retries', 'batch-size', 'linger-ms', 'enable-auto-commit', 'auto-offset-reset',
  'key-serializer', 'value-serializer', 'key-deserializer', 'value-deserializer',
  'serializer', 'deserializer', 'properties', 'trusted', 'packages', 'security', 'protocol',
  'sasl', 'mechanism', 'jaas', 'config', 'listener', 'listeners',
]);

function leafSegment(key) {
  const seg = String(key).split(/[._\-/]+/).filter(Boolean).pop() ?? '';
  return seg.toLowerCase().replace(/_/g, '-');
}

function looksLikeDestinationValue(val) {
  const v = String(val ?? '').trim();
  if (!v || v.length > 120) return false;
  if (/^(true|false|null|yes|no)$/i.test(v)) return false;
  if (/^-?\d+(\.\d+)?$/.test(v)) return false;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) return false;
  if (/^[\w.-]+:\d+$/.test(v)) return false;
  if (/^\$\{/.test(v) && !/\$\{[^}]+:[^}]+\}/.test(v)) return false;
  if (/^[A-Z][\w.$]*[A-Z]\w*$/.test(v) && v.includes('.')) return false;
  if (/^org\.|^java\.|^com\.sun\./.test(v)) return false;
  if (/^placeholder/i.test(v)) return false;
  return true;
}

/** True when a config key names a message destination and the value is a plain destination name. */
export function isMessageQueueDestinationKey(fullKey, rawValue) {
  const leaf = leafSegment(fullKey);
  if (BROKER_TUNING_LEAF.has(leaf)) return false;
  if (!DEST_LEAF.has(leaf)) return false;
  return looksLikeDestinationValue(rawValue);
}