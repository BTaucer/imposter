from typing import Any

import pytest
from django.core.cache import cache


@pytest.fixture(autouse=True)
def static_without_manifest(settings: Any) -> None:
    """Tests run without `collectstatic`, so admin pages cannot use the manifest."""
    settings.STORAGES = {
        **settings.STORAGES,
        "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
    }


@pytest.fixture(autouse=True)
def fresh_cache() -> None:
    """Request throttles count in the cache, which outlives a test."""
    cache.clear()
