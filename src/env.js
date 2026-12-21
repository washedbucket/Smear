// A small shared object that the runtime uses to hold process-wide state: the server rendering context, the current claim, the seed value and a map of style data. Other modules read and write these fields rather than receiving them as arguments.

// The shared object with the fields server, claim, seed and styles. server is null in the browser and is set during server-side rendering, where it is used to wait for lazy components.
export const env = { server: null, claim: null, seed: null, styles: new Map() };
