export function requestTmdb(path, credential, params = {}, signal) {
  const url = new URL(`https://api.themoviedb.org/3${path}`);
  url.search = new URLSearchParams(params);
  const headers = { Accept: "application/json" };
  if (/^[a-f\d]{32}$/i.test(credential)) url.searchParams.set("api_key", credential);
  else headers.Authorization = `Bearer ${credential}`;
  return fetch(url, { headers, redirect: "error", signal: signal || AbortSignal.timeout(6500) });
}
