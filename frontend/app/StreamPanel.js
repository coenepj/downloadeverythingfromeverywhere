"use client";

import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { Playback, SourceAccess } from "./Playback.js";
import { downloadBlocked, nextPlayable, updateSourceStatus } from "../lib/source-access.js";

const STARTUP_TIMEOUT = 20000;
const QUICK_START_TIMEOUT = 10000;
const SOURCE_SELECTION_TIME = 650;
const MEDIA_ERRORS = {
  1: "Loading was interrupted.",
  2: "The connection to this source was interrupted.",
  3: "The player could not decode this file.",
  4: "This source did not provide a video the player could open.",
};

function advance(current, next, previousError = null) {
  return {
    ...current,
    sources: current.automatic ? [...current.sources, next] : current.sources,
    index: current.automatic ? current.sources.length : current.sources.indexOf(next),
    attempt: current.attempt + 1,
    previousError,
    failure: null,
    retryWhenFound: false,
  };
}

export default function StreamPanel({ candidates = [], finding = false, onRetry }) {
  const [playing, setPlaying] = useContext(Playback);
  const [access, setAccess] = useContext(SourceAccess);
  const [ready, setReady] = useState(null);
  const video = useRef(null);
  const volume = useRef(null);
  const player = useRef(null);
  const setVideo = useCallback((element) => {
    if (element) {
      volume.current ??= Number(document.documentElement.dataset.playerVolume ?? "100") / 100;
      element.volume = volume.current;
    }
    video.current = element;
  }, []);
  const session = playing?.session;
  const automatic = playing?.automatic;
  const source = playing?.sources[playing.index];
  const next = nextPlayable(access, playing, candidates);
  const latestNext = useRef(null);
  const quickFallback = automatic && Boolean(next);
  const autoSelect = quickFallback && (!source || (playing.failure && playing.retryWhenFound));
  const selectionDelay = !source && finding ? SOURCE_SELECTION_TIME : 0;

  useEffect(() => { latestNext.current = next; }, [next]);

  useEffect(() => {
    if (session == null) return;
    player.current?.scrollIntoView({ block: "center" });
    video.current?.focus({ preventScroll: true });
  }, [session]);

  const fail = useCallback((request, message, beforePlayback) => {
    const failedSource = request.sources[request.index];
    if (beforePlayback && failedSource) setAccess((states) => updateSourceStatus(states, failedSource.url, { playbackFailed: message }));
    setPlaying((current) => {
      if (current !== request) return current;
      const fallback = latestNext.current;
      return beforePlayback && fallback ? advance(current, fallback, message)
        : { ...current, failure: message, retryWhenFound: current.automatic && beforePlayback };
    });
  }, [setPlaying, setAccess]);

  useEffect(() => {
    if (!autoSelect) return;
    const timeout = setTimeout(() => {
      const candidate = latestNext.current;
      if (candidate) setPlaying((current) => current === playing ? advance(current, candidate, current.failure) : current);
    }, selectionDelay);
    return () => clearTimeout(timeout);
  }, [autoSelect, playing, selectionDelay, setPlaying]);

  const sourceDenied = source && downloadBlocked(access, source.url);
  useEffect(() => {
    if (sourceDenied && playing && !playing.failure && ready !== playing) {
      fail(playing, "The source refused a file request or is unavailable.", true);
    }
  }, [sourceDenied, playing, ready, fail]);

  useEffect(() => {
    const element = video.current;
    if (!playing || playing.failure || !element) return;
    const timeout = setTimeout(() => {
      if (!element.played.length && element.readyState < element.HAVE_FUTURE_DATA) {
        fail(playing, "This source took too long to start.", true);
      }
    }, quickFallback ? QUICK_START_TIMEOUT : STARTUP_TIMEOUT);
    return () => clearTimeout(timeout);
  }, [playing, fail, quickFallback]);

  if (!playing) return null;
  const looking = automatic && (!source || playing.retryWhenFound) && (finding || Boolean(next));
  const canRetry = !looking && (!source || playing.failure);

  function retry() {
    if (automatic) { onRetry?.(); return; }
    if (source && downloadBlocked(access, source.url)) return;
    if (source) setAccess((states) => updateSourceStatus(states, source.url, { playbackFailed: null }));
    setPlaying((current) => current === playing
      ? { ...current, attempt: current.attempt + 1, failure: null, previousError: null }
      : current);
  }

  return (
    <section className="panel stream-player" aria-label="Video player" ref={player}>
      {source && !playing.failure && (!sourceDenied || ready === playing) && <video ref={setVideo} key={`${session}:${playing.attempt}`} src={source.url} controls autoPlay playsInline preload="auto" tabIndex={0} referrerPolicy="no-referrer"
        onVolumeChange={(event) => { volume.current = event.currentTarget.volume; }}
        onCanPlay={() => setReady(playing)}
        onError={(event) => {
          const element = event.currentTarget;
          fail(playing, MEDIA_ERRORS[element.error?.code] || "This source could not be played.", !element.played.length);
        }} />}
      <div className="stream-caption">
        <span>{source?.label || "Stream"}{source && (automatic ? <> · Attempt {playing.attempt}</> : playing.sources.length > 1 && <> · Source {playing.index + 1} of {playing.sources.length}</>)}</span>
        <div className="stream-actions">
          {next && source && <button type="button" onClick={() => setPlaying((current) => current === playing ? advance(current, next) : current)}>Next source</button>}
          {canRetry && (automatic || !source || !downloadBlocked(access, source.url)) && <button type="button" onClick={retry}>{automatic ? "Search again" : "Retry"}</button>}
          <button type="button" onClick={() => setPlaying(null)}>Stop</button>
        </div>
      </div>
      <p className="status" role="status" hidden={!playing.failure && ready === playing}>
        {looking ? (source ? "Looking for another source…" : "Finding a stream…")
          : !source ? "No playable stream was found for this title."
          : playing.failure ? <>{playing.failure} {!next && "Choose another result or run the download search again for fresh links."}</>
          : <>{playing.previousError && `${playing.previousError} `}Opening {playing.previousError ? "the next source" : "video"}…</>}
      </p>
    </section>
  );
}
