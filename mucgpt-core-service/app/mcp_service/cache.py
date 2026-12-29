"""Versioned MCP discovery cache and rollout-safe lock namespaces."""

# Payload namespaces change whenever the cloudpickle schema or its class module
# path changes. During rollout each version serves its own inventory, so refreshes
# are version-local until the old worker's cache expires. Old entries are left to
# expire by their TTL, which also makes rollback safe.
ORDINARY_CACHE_PREFIX = "mcp_tools_raw_v4"
ADMIN_CACHE_PREFIX = "mcp_admin_tools_raw_v2"

# Keep coordination on the previous namespaces during a rolling deployment so
# old and new workers do not refresh the same user/source inventory concurrently.
ORDINARY_LOCK_PREFIX = "mcp_tools_raw_v3"
ADMIN_LOCK_PREFIX = "mcp_admin_tools_raw_v1"
