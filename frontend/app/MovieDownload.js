"use client";

import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { DlControl, MediaHero, ResultFold, SiteShell, huntIds, runDownloadStream, gateHunt } from "./dl.js";
import { loadMovie, loadPublicStreams } from "../lib/tmdb-client.js";
import { Playback, playbackRequest, rankedMovieSources } from "./Playback.js";
import StreamPanel from "./StreamPanel.js";

export default function MovieDownload(props) {
  return <SiteShell key={props.id}><MovieScreen {...props} /></SiteShell>;
}

function MovieScreen({ id, initial = null, error: initialError = null, load = loadMovie }) {
  const [movie, setMovie] = useState(initial);
  const [results, setResults] = useState([]);
  const [status, setStatus] = useState(null);
  const [err, setErr] = useState(initialError);
  const [showDownloads, setShowDownloads] = useState(false);
  const [publicLookup, setPublicLookup] = useState(null);
  const [playing, setPlaying] = useContext(Playback);
  const runId = useRef(0);
  const job = useRef(null);
  const autoSession = playing?.automatic ? playing.session : null;

  useEffect(() => {
    const my = ++runId.current;
    const ac = new AbortController();
    job.current?.abort();
    job.current = null;
    setResults([]);
    setStatus(null);
    setShowDownloads(false);

    (async () => {
      try {
        let data = initial && String(initial.id) === String(id) ? initial : null;
        if (!data) {
          setMovie(null);
          setErr(null);
          data = await load(id);
        } else {
          setMovie(data);
          setErr(initialError);
        }
        if (ac.signal.aborted || my !== runId.current) return;
        setMovie(data);
      } catch (e) {
        if (!ac.signal.aborted && my === runId.current) setErr(String(e.message || e));
      }
    })();
    return () => {
      ac.abort();
      job.current?.abort();
      job.current = null;
    };
  }, [id, initial, initialError, load]);

  useEffect(() => {
    if (autoSession == null || !movie) return;
    const controller = new AbortController();
    loadPublicStreams(movie, controller.signal).then(({ sources }) => {
      if (!controller.signal.aborted) setPublicLookup({ session: autoSession, sources });
    }).catch(() => {
      if (!controller.signal.aborted) setPublicLookup({ session: autoSession, sources: [] });
    });
    return () => controller.abort();
  }, [movie, autoSession]);

  useEffect(() => {
    if (autoSession != null || showDownloads || !job.current) return;
    job.current.abort();
    job.current = null;
    setStatus(null);
  }, [autoSession, showDownloads]);

  const publicComplete = publicLookup?.session === autoSession;
  const candidates = useMemo(() => autoSession != null && movie
    ? rankedMovieSources(results, movie, publicComplete ? publicLookup.sources : []) : [],
  [movie, results, autoSession, publicComplete, publicLookup]);

  async function findSources(refresh = false) {
    if (!movie || job.current) return;
    const my = runId.current;
    const ac = new AbortController();
    job.current = ac;
    setResults([]);
    setStatus({ phase: "start", done: 0, total: "?" });
    try {
      const token = await gateHunt();
      if (ac.signal.aborted || my !== runId.current) return;
      if (token === null) {
        setStatus({ phase: "done", msg: "The source search is unavailable. Try reloading the title." });
        return;
      }
      await runDownloadStream(
        { mode: "movie", title: movie.query || movie.name, year: movie.year, ...huntIds(movie), turnstile: token, refresh },
        {
          signal: ac.signal,
          setStatus: (st) => {
            if (!ac.signal.aborted && my === runId.current) setStatus(st);
          },
          setResults: (rows) => {
            if (!ac.signal.aborted && my === runId.current) setResults(rows);
          },
        },
      );
    } finally {
      if (job.current === ac) job.current = null;
    }
  }

  function findDownloads() {
    setShowDownloads(true);
    if (!showDownloads && status?.phase === "done" && results.length) return;
    findSources(showDownloads && status?.phase === "done");
  }

  function startStream(refresh = false) {
    if (!movie) return;
    setPlaying(playbackRequest([], true));
    if (refresh || status?.phase !== "done" || !results.length) findSources(refresh);
  }

  return (
    <>
      <MediaHero item={movie} />
      {movie && <StreamPanel candidates={candidates} finding={status?.phase !== "done" || !publicComplete} onRetry={() => startStream(true)} />}
      {err && <p className="status">{err}</p>}
      {movie ? (
        <div className="movie-actions">
          <button type="button" className="dl-btn dl-play" onClick={() => startStream()} disabled={autoSession != null}>
            <span aria-hidden="true">▶</span> Stream
          </button>
          <DlControl label="find downloads" status={showDownloads ? status : null} onClick={findDownloads} />
        </div>
      ) : null}
      {showDownloads && <ResultFold results={results} status={status} expect={movie && { title: movie.name, year: movie.year }} />}
    </>
  );
}
