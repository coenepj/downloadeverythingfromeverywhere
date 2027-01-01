import asyncio
import sys
import unittest
from pathlib import Path
from unittest.mock import AsyncMock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from scrapers._source_cache import SourceCache, search_sources


class SourceSearchTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.now = 100
        self.cache = SourceCache(clock=lambda: self.now)
        self.scrape = AsyncMock(return_value=["available", "removed"])
        self.validate = AsyncMock(return_value=["available"])

    async def search(self, refresh=False):
        return await search_sources(self.cache, ("provider", "title"), refresh=refresh,
                                    scrape=self.scrape, validate=self.validate,
                                    normalize=lambda rows: [row.upper() for row in rows])

    async def test_filtered_results_are_cached_not_raw_results(self):
        self.assertEqual(await self.search(), (["AVAILABLE"], "fresh"))
        self.assertEqual(await self.search(), (["AVAILABLE"], "cached"))
        self.scrape.assert_awaited_once()
        self.validate.assert_awaited_once()

    async def test_refresh_replaces_old_signed_links_and_expiry_fetches_again(self):
        await self.search()
        self.now += 20
        self.scrape.return_value = ["new"]
        self.validate.return_value = ["new"]
        self.assertEqual(await self.search(True), (["NEW"], "fresh"))
        self.now += 120
        self.assertEqual(await self.search(), (["NEW"], "fresh"))
        self.assertEqual(self.scrape.await_count, 3)

    async def test_scraper_timeout_does_not_resurrect_previous_results(self):
        await self.search()
        self.now += 20
        self.scrape.return_value = None
        self.assertEqual(await self.search(True), ([], "timeout"))
        self.assertEqual(await self.search(), ([], "timeout"))

    async def test_rapid_refresh_reuses_completed_search(self):
        await self.search()
        self.assertEqual(await self.search(True), (["AVAILABLE"], "cached"))
        self.scrape.assert_awaited_once()

    async def test_validation_timeout_is_not_cached(self):
        self.validate.side_effect = asyncio.TimeoutError
        self.assertEqual(await self.search(), (["AVAILABLE", "REMOVED"], "unchecked"))
        self.validate.side_effect = None
        self.assertEqual(await self.search(), (["AVAILABLE"], "fresh"))

    async def test_negative_cache_expires_earlier(self):
        self.scrape.return_value = []
        self.assertEqual(await self.search(), ([], "fresh"))
        self.assertEqual(await self.search(), ([], "cached"))
        self.now += 30
        self.assertEqual(await self.search(), ([], "fresh"))


if __name__ == "__main__":
    unittest.main()
