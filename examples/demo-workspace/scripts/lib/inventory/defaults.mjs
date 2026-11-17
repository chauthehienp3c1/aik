/** Default limits for structural repo inventory (overridable in aik.config.yaml under `inventory:`). */
export const DEFAULT_INVENTORY = {
  max_file_bytes: 256_000,
  max_items_per_repo: 20_000,
  max_items_per_kind: 5_000,
  include_git_authors: false,
};

/** Bump when extractor output changes so workspaces rebuild inventories on sync. */
export const INVENTORY_EXTRACTOR_VERSION = 5;

export function resolveInventoryConfig(cfg) {
  const inv = cfg?.inventory ?? {};
  return {
    max_file_bytes: Number(inv.max_file_bytes ?? DEFAULT_INVENTORY.max_file_bytes),
    max_items_per_repo: Number(inv.max_items_per_repo ?? DEFAULT_INVENTORY.max_items_per_repo),
    max_items_per_kind: Number(inv.max_items_per_kind ?? DEFAULT_INVENTORY.max_items_per_kind),
    include_git_authors: Boolean(inv.include_git_authors ?? DEFAULT_INVENTORY.include_git_authors),
  };
}