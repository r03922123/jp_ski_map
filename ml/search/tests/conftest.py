"""Block even collection-time reads of registered sealed files."""

from hakuba_search import blindsets

blindsets.protect()
