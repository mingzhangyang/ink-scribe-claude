/** Zustand treats an unavailable browser storage as an in-memory store. */
export function browserStorage(): Storage {
  // Some non-browser runtimes expose localStorage as undefined instead of
  // omitting the global; createJSONStorage only handles a thrown error.
  if (typeof window === "undefined" || typeof localStorage === "undefined") {
    throw new Error("Browser storage is unavailable");
  }
  return localStorage;
}
