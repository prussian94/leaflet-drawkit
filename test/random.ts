/** Random numbers from 0 to 1 that are the same every time, so that a failure can be repeated. */
export function random(seed: number): () => number {
	return () => {
		seed = seed * 16807 % 2147483647;
		return seed / 2147483647;
	};
}
