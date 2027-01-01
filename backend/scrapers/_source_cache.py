"""Short-lived, in-memory cache for completed source searches."""
from __future__ import annotations

import asyncio
import time


class SourceCache:
    def __init__(self, hit_ttl=120, miss_ttl=30, max_entries=1500, clock=time.monotonic, refresh_cooldown=20):
        self.hit_ttl = hit_ttl
        self.miss_ttl = miss_ttl
        self.max_entries = max_entries
        self.clock = clock
        self.refresh_cooldown = refresh_cooldown
        self.entries = {}

    def get(self, key):
        entry = self.entries.get(key)
        if entry is None:
            return None
        expiry, rows, stored = entry
        if expiry <= self.clock():
            self.entries.pop(key, None)
            return None
        return rows

    def recently_completed(self, key):
        entry = self.entries.get(key)
        return entry is not None and self.clock() - entry[2] < self.refresh_cooldown

    def discard(self, key):
        self.entries.pop(key, None)

    def put(self, key, rows):
        now = self.clock()
        self.discard(key)
        for old_key, (expiry, _, _) in list(self.entries.items()):
            if expiry <= now:
                self.discard(old_key)
        while len(self.entries) >= self.max_entries:
            self.discard(next(iter(self.entries)))
        ttl = self.hit_ttl if rows else self.miss_ttl
        self.entries[key] = (now + ttl, rows, now)


async def search_sources(cache, key, *, refresh, scrape, validate, normalize):
    """Return normalized candidates and a search outcome, never cache raw links."""
    cached = cache.get(key)
    if cached is not None and (not refresh or cache.recently_completed(key)):
        return cached, "cached"
    if refresh:
        cache.discard(key)

    raw = await scrape()
    if raw is None:
        return [], "timeout"
    if raw:
        try:
            raw = await validate(raw)
        except (asyncio.TimeoutError, OSError):
            # The source check did not finish. Keep candidates visible, but do not
            # imply that the check succeeded or reuse them in a later search.
            return normalize(raw), "unchecked"
    final = normalize(raw)
    cache.put(key, final)
    return final, "fresh"
