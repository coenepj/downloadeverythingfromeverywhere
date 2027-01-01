"""Official releases of Creative Commons films published by Blender."""

import re

_FILES = {
    "big buck bunny": (2008, (
        ("180p MP4 (ZIP)", "https://download.blender.org/peach/bigbuckbunny_movies/BigBuckBunny_320x180.mp4.zip"),
        ("360p M4V (ZIP)", "https://download.blender.org/peach/bigbuckbunny_movies/BigBuckBunny_640x360.m4v.zip"),
    )),
    "sintel": (2010, (
        ("1080p MKV (ZIP)", "https://mirror.clarkson.edu/blender/demo/movies/Sintel.2010.1080p.mkv.zip"),
        ("720p MKV (ZIP)", "https://download.blender.org/demo/movies/Sintel.2010.720p.mkv.zip"),
    )),
    "tears of steel": (2012, (
        ("1080p WebM (ZIP)", "https://download.blender.org/demo/movies/ToS/tears_of_steel_1080p.webm.zip"),
    )),
}


def official_release(title, year=None):
    normalized = re.sub(r"[^a-z0-9]+", " ", title.casefold()).strip()
    release = _FILES.get(normalized)
    if release and (year is None or str(year) == str(release[0])):
        return release
    return None


def dlmovie(title, year=None, tmdb_id=None, imdb_id=None):
    release = official_release(title, year)
    if release is None:
        return []
    release_year, files = release
    return [
        {"url": url, "name": f"{title} ({release_year}) {version}", "tags": ["Blender Foundation"]}
        for version, url in files
    ]
