export const browseSorts = [
  ["popular", "Most popular", "popularity.desc"],
  ["rated", "Highest rated", "vote_average.desc"],
  ["newest", "Newest first", "primary_release_date.desc", "first_air_date.desc"],
  ["oldest", "Oldest first", "primary_release_date.asc", "first_air_date.asc"],
  ["title", "Title A–Z", "title.asc", "name.asc"],
];

const sharedGenres = [
  ["16", "Animation"], ["35", "Comedy"], ["80", "Crime"], ["99", "Documentary"],
  ["18", "Drama"], ["10751", "Family"], ["9648", "Mystery"], ["37", "Western"],
];

export const browseGenres = {
  movie: [["28", "Action"], ["12", "Adventure"], ...sharedGenres,
    ["14", "Fantasy"], ["36", "History"], ["27", "Horror"], ["10402", "Music"], ["10749", "Romance"],
    ["878", "Science Fiction"], ["10770", "TV Movie"], ["53", "Thriller"], ["10752", "War"]],
  tv: [["10759", "Action & Adventure"], ...sharedGenres,
    ["10762", "Kids"], ["10763", "News"], ["10764", "Reality"], ["10765", "Sci-Fi & Fantasy"],
    ["10766", "Soap"], ["10767", "Talk"], ["10768", "War & Politics"]],
};
for (const genres of Object.values(browseGenres)) genres.sort((a, b) => a[1].localeCompare(b[1], "en"));

export const browseLanguages = [
  ["ar", "Arabic"], ["zh", "Chinese"], ["en", "English"], ["fr", "French"], ["de", "German"],
  ["hi", "Hindi"], ["it", "Italian"], ["ja", "Japanese"], ["ko", "Korean"], ["pt", "Portuguese"],
  ["ru", "Russian"], ["es", "Spanish"], ["ta", "Tamil"], ["te", "Telugu"], ["tr", "Turkish"],
];

export const browseDefaults = { sort: "popular", genre: "", year: "", language: "", rating: "" };
export const browsePageLimit = 500;
export const browseFirstYear = 1870;

export function browseOptions(kind, values = {}) {
  const { sort, genre, year, language, rating } = values;
  const yearIsValid = typeof year === "string" && /^\d{4}$/.test(year) &&
    Number(year) >= browseFirstYear && Number(year) <= new Date().getFullYear();
  return {
    sort: browseSorts.some(([value]) => value === sort) ? sort : browseDefaults.sort,
    genre: browseGenres[kind]?.some(([value]) => value === genre) ? genre : "",
    year: yearIsValid ? year : "",
    language: browseLanguages.some(([value]) => value === language) ? language : "",
    rating: ["6", "7", "8"].includes(rating) ? rating : "",
  };
}

export function tmdbBrowseParams(kind, page, options) {
  const { sort, genre, year, language, rating } = options;
  const [, , movieSort, tvSort = movieSort] = browseSorts.find(([value]) => value === sort);
  const movie = kind === "movie";
  const dateField = movie ? "primary_release_date" : "first_air_date";
  const query = new URLSearchParams({
    page: String(page), include_adult: "false", sort_by: movie ? movieSort : tvSort,
    [`${dateField}.lte`]: new Date().toISOString().slice(0, 10),
  });
  if (year) query.set(movie ? "primary_release_year" : "first_air_date_year", year);
  if (genre) query.set("with_genres", genre);
  if (language) query.set("with_original_language", language);
  if (rating) query.set("vote_average.gte", rating);
  if (rating || sort === "rated") query.set("vote_count.gte", movie ? "50" : "20");
  return query;
}
