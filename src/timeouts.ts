/** Rejects if `promise` takes longer than `ms`. The timer is cleared either way. */
export async function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** A `fetch` that gives up when no data arrives for `ms`, however long the whole download takes. */
export function fetchWithStallLimit(ms: number): typeof fetch {
  return async (input, init) => {
    const controller = new AbortController();
    let timer: NodeJS.Timeout;
    const restart = () => {
      clearTimeout(timer);
      timer = setTimeout(() => controller.abort(new Error(`No data received for ${ms / 1000} seconds`)), ms);
      timer.unref();
    };

    restart();
    let response: Response;
    try {
      response = await fetch(input, { ...init, signal: controller.signal });
    } catch (err) {
      clearTimeout(timer!);
      throw err;
    }
    if (!response.body) {
      clearTimeout(timer!);
      return response;
    }

    const body = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, output) {
        restart();
        output.enqueue(chunk);
      },
      flush() {
        clearTimeout(timer);
      },
    }));
    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  };
}
