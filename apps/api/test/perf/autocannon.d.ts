/** Minimal types for the parts of autocannon (root devDependency, pinned 9.0.0) the load test uses. */
declare module 'autocannon' {
  interface Histogram {
    average: number;
    p50: number;
    p97_5: number;
    p99: number;
    max: number;
    total: number;
  }
  interface Result {
    requests: Histogram;
    latency: Histogram;
    non2xx: number;
    errors: number;
  }
  interface Options {
    url: string;
    headers?: Record<string, string>;
    connections?: number;
    duration?: number;
    amount?: number;
    overallRate?: number;
    requests?: { method: 'GET' | 'POST'; path: string }[];
  }
  function autocannon(options: Options): Promise<Result>;
  export default autocannon;
}
