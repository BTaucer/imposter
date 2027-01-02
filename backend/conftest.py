import pytest
from django.core.cache import cache


@pytest.fixture(autouse=True)
def fresh_cache() -> None:
    """Request throttles count in the cache, which outlives a test."""
    cache.clear()
