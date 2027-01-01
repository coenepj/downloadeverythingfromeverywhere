import json
import sys
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from api import main
from scrapers._source_cache import SourceCache


class SearchIntegrationTests(unittest.IsolatedAsyncioTestCase):
    async def test_live_refresh_and_filtered_cache_use_real_search_events(self):
        provider = {"name": "fixture"}
        request = AsyncMock()
        request.is_disconnected.return_value = False
        first = {"name": "Fixture 2027", "url": "https://example.test/first.zip"}
        dead = {"name": "Fixture 2027", "url": "https://example.test/removed.zip"}
        replacement = {"name": "Fixture 2027", "url": "https://example.test/new.zip"}
        scrape = AsyncMock(side_effect=[[first, dead], [replacement]])

        async def hunt(refresh):
            payload = main.Body(mode="movie", title="Fixture", year=2027, refresh=refresh)
            return [json.loads(line) async for line in main._hunt_events(payload, request)]

        with patch.object(main, "scrapers_for", return_value=[provider]), \
             patch.object(main, "_cache", SourceCache(refresh_cooldown=0)), \
             patch.object(main, "call_scraper_async", scrape), \
             patch.object(main, "drop_dead", side_effect=lambda rows: [row for row in rows if row != dead]):
            for refresh, expected in [(False, first), (False, first), (True, replacement)]:
                events = await hunt(refresh)
                hits = [event for event in events if event["t"] == "hit"]
                self.assertEqual([link["url"] for link in hits[0]["links"]], [expected["url"]])
                self.assertEqual(events[-1]["incomplete"], 0)
            self.assertEqual(scrape.await_count, 2)

    def test_unsupported_addresses_never_appear_as_download_candidates(self):
        urls = ["https://example.test/file.zip", "http://example.test/file.zip",
                "https://127.0.0.1/file.zip", "https://user:password@example.test/file.zip",
                "https://source.local/file.zip", "https://example.test:444/file.zip"]
        self.assertEqual([row["url"] for row in main.normalize_items(urls, "Movie")], urls[:1])


if __name__ == "__main__":
    unittest.main()
